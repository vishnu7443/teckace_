-- ============================================================================
-- Migration: 20261129002200_event_format_presets_auto_eval_and_perf_indexes.sql
-- Purpose:   1) Add high-value B-Tree indexes for fast DB queries in live prod
--            2) Extend sanitizer + activity auto-evaluation (requiredKeywords
--               multi-item identification for Mystery Box & Connection clues)
--            3) Upgrade rpc_admin_create_or_update_event for all 17 event types,
--               timerMode / teamDurationSeconds / progressionMode
--            4) Add atomic rpc_admin_provision_event_template for instant
--               1-click creation of ready-to-play events & auto-eval rounds.
-- Depends:   20261129002100_event_format_enums.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Production Performance Indexes
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  IF to_regclass('auth.sessions') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at
      ON auth.sessions (expires_at);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_submissions_team_challenge_time
  ON public.submissions (team_id, challenge_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_events_vis_status_created
  ON public.events (visibility, status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. Sanitizer & Enhanced Auto-Evaluation (including requiredKeywords)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_sanitize_activity_eval_config_for_team(p_cfg jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean jsonb := COALESCE(p_cfg, '{}'::jsonb);
  v_qs jsonb := '[]'::jsonb;
  v_q jsonb;
BEGIN
  v_clean := v_clean
    - 'expectedAnswer'
    - 'acceptedAnswers'
    - 'expectedCode'
    - 'regexMatch'
    - 'requiredKeywords'
    - 'expected'
    - 'correctOptionId'
    - 'correctOptionIds';
  IF v_clean ? 'questions' AND jsonb_typeof(v_clean -> 'questions') = 'array' THEN
    FOR v_q IN SELECT elem FROM jsonb_array_elements(v_clean -> 'questions') AS elem
    LOOP
      v_qs := v_qs || jsonb_build_array(
        v_q
          - 'expected'
          - 'expectedAnswer'
          - 'acceptedAnswers'
          - 'correctOptionId'
          - 'correctOptionIds'
          - 'expectedCode'
          - 'regexMatch'
          - 'requiredKeywords'
      );
    END LOOP;
    v_clean := jsonb_set(v_clean, '{questions}', v_qs);
  END IF;
  RETURN v_clean;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_sanitize_activity_eval_config_for_team(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_save_or_submit_activity(
  p_event_id uuid,
  p_activity_id uuid,
  p_idempotency_key uuid,
  p_mode text,
  p_response_data jsonb,
  p_external_links jsonb,
  p_attached_file_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_team_id uuid;
  v_event public.events;
  v_team public.teams;
  v_act public.activities;
  v_tas public.team_activity_states;
  v_existing public.activity_submissions;
  v_avail jsonb;
  v_remaining_ms bigint;
  v_elapsed_ms bigint := 0;
  v_member_cnt int := 0;
  v_valid_file_cnt int := 0;
  v_req_file_cnt int := COALESCE(array_length(p_attached_file_ids, 1), 0);
  v_link_item jsonb;
  v_link_url text;
  v_next_ver int;
  v_next_status public.activity_submission_status;
  v_sub_id uuid;
  v_submitted_count int := 0;
  v_lang text;
  v_min_chars int;
  v_auto_score numeric(10, 2) := 0.00;
  v_awarded_score numeric(10, 2) := 0.00;
  v_is_released boolean := false;
  v_auto_details jsonb;
  v_eval_q jsonb;
  v_q_id text;
  v_q_type text;
  v_q_max numeric;
  v_q_ans text;
  v_q_expected text;
  v_q_ok boolean;
  v_q_breakdown jsonb := '[]'::jsonb;
  v_sel_ids text[];
  v_exp_ids text[];
  v_trim boolean;
  v_case_sens boolean;
  v_raw_resp text;
  v_kw_haystack text := '';
  v_kw_total int := 0;
  v_kw_matched int := 0;
  v_new_best numeric(10, 2);
  v_delta numeric(10, 2) := 0.00;
  v_item text;
  v_effective_score numeric(12, 2) := 0.00;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_mode NOT IN ('draft', 'submit') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: submission mode must be draft or submit' USING ERRCODE = 'P0001';
  END IF;

  IF p_idempotency_key IS NULL OR jsonb_typeof(COALESCE(p_response_data, '{}'::jsonb)) <> 'object'
     OR jsonb_typeof(COALESCE(p_external_links, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: invalid payload structure' USING ERRCODE = 'P0001';
  END IF;

  v_team_id := public.my_active_team_id(p_event_id);
  IF v_team_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: active team membership required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR SHARE;
  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id AND event_id = p_event_id FOR UPDATE;
  SELECT * INTO v_act FROM public.activities WHERE id = p_activity_id AND event_id = p_event_id FOR SHARE;

  IF v_event.id IS NULL OR v_team.id IS NULL OR v_act.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: activity, event, or team not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RAISE EXCEPTION 'TEAM_DISQUALIFIED: team is disabled' USING ERRCODE = '42501';
  END IF;

  IF v_act.is_published = false THEN
    RAISE EXCEPTION 'ACTIVITY_UNPUBLISHED: activity is not published' USING ERRCODE = 'P0001';
  END IF;

  IF v_event.status = 'paused' THEN
    RAISE EXCEPTION 'EVENT_PAUSED: competition is paused by administrators' USING ERRCODE = 'P0001';
  END IF;

  IF v_event.status <> 'live' THEN
    RAISE EXCEPTION 'EVENT_NOT_LIVE: activity work requires live competition status' USING ERRCODE = 'P0001';
  END IF;

  IF p_mode = 'submit' THEN
    SELECT COUNT(*)::int INTO v_member_cnt
    FROM public.team_members tm
    WHERE tm.event_id = p_event_id AND tm.team_id = v_team_id AND tm.status = 'active';
    IF v_member_cnt < v_event.min_team_size THEN
      RAISE EXCEPTION 'TEAM_TOO_SMALL: team requires at least % active member(s) before final submission (currently %)',
        v_event.min_team_size, v_member_cnt USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_remaining_ms := public.fn_compute_event_remaining_ms(v_event, v_team, v_now);
  IF v_remaining_ms IS NOT NULL AND v_remaining_ms <= 0 THEN
    RAISE EXCEPTION 'TIME_EXPIRED: competition time window has ended' USING ERRCODE = 'P0001';
  END IF;

  v_avail := public.fn_compute_activity_availability(v_act, v_event, v_team_id, v_now);
  IF (v_avail ->> 'status') <> 'open' THEN
    RAISE EXCEPTION 'ACTIVITY_LOCKED: %', COALESCE(v_avail ->> 'reason', 'Activity unavailable')
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.team_activity_states (event_id, team_id, activity_id, first_started_at)
  VALUES (p_event_id, v_team_id, p_activity_id, v_now)
  ON CONFLICT (team_id, activity_id) DO NOTHING;

  SELECT *
  INTO v_tas
  FROM public.team_activity_states tas
  WHERE tas.event_id = p_event_id
    AND tas.team_id = v_team_id
    AND tas.activity_id = p_activity_id
  FOR UPDATE;

  SELECT *
  INTO v_existing
  FROM public.activity_submissions s
  WHERE s.team_id = v_team_id
    AND s.activity_id = p_activity_id
    AND s.idempotency_key = p_idempotency_key;

  IF v_existing.id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'idempotentReplay', true,
      'submissionId', v_existing.id,
      'versionNumber', v_existing.version_number,
      'status', v_existing.status,
      'submittedAt', v_existing.submitted_at,
      'awardedScore', CASE WHEN v_existing.is_result_released THEN v_existing.awarded_score ELSE NULL END,
      'isResultReleased', v_existing.is_result_released
    );
  END IF;

  IF v_req_file_cnt > 0 THEN
    SELECT COUNT(*)::int
    INTO v_valid_file_cnt
    FROM public.storage_objects so
    WHERE so.id = ANY(p_attached_file_ids)
      AND so.bucket_kind = 'team_submissions'
      AND so.event_id = p_event_id
      AND so.activity_id = p_activity_id
      AND so.team_id = v_team_id
      AND so.upload_status = 'verified'
      AND so.retention_status = 'active';

    IF v_valid_file_cnt <> v_req_file_cnt THEN
      RAISE EXCEPTION 'FORBIDDEN: one or more attached files are unauthorized, quarantined, or invalid'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  FOR v_link_item IN SELECT elem FROM jsonb_array_elements(COALESCE(p_external_links, '[]'::jsonb)) AS elem
  LOOP
    v_link_url := COALESCE(btrim(v_link_item ->> 'url'), '');
    IF v_link_url = '' OR v_link_url !~* '^https://[A-Za-z0-9.-]+' THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: external links must use valid https:// URLs'
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  IF p_mode = 'submit' THEN
    SELECT COUNT(*)::int
    INTO v_submitted_count
    FROM public.activity_submissions s
    WHERE s.event_id = p_event_id
      AND s.team_id = v_team_id
      AND s.activity_id = p_activity_id
      AND s.status <> 'in_progress';

    IF v_submitted_count > 0
       AND v_act.allow_resubmission = false
       AND v_tas.current_status <> 'revision_requested' THEN
      RAISE EXCEPTION 'DUPLICATE_SUBMISSION_NOT_ALLOWED: final submission already recorded and resubmissions are disabled'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_act.max_submissions IS NOT NULL AND v_submitted_count >= v_act.max_submissions THEN
      RAISE EXCEPTION 'SUBMISSION_LIMIT_REACHED: maximum submissions (%) reached', v_act.max_submissions
        USING ERRCODE = 'P0001';
    END IF;

    IF COALESCE((v_act.submission_config ->> 'requireFileUpload')::boolean, false) AND v_req_file_cnt = 0 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: at least one valid file attachment is required'
        USING ERRCODE = 'P0001';
    END IF;

    IF COALESCE((v_act.submission_config ->> 'requireExternalLink')::boolean, false)
       AND jsonb_array_length(COALESCE(p_external_links, '[]'::jsonb)) = 0 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: at least one external HTTPS link is required'
        USING ERRCODE = 'P0001';
    END IF;

    v_min_chars := COALESCE((v_act.submission_config ->> 'minResponseChars')::int, 0);
    IF v_min_chars > 0 AND char_length(btrim(COALESCE(p_response_data ->> 'responseText', p_response_data ->> 'sourceCode', ''))) < v_min_chars THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: written/code response must be at least % characters', v_min_chars
        USING ERRCODE = 'P0001';
    END IF;

    IF v_act.activity_type = 'coding_activity'
       AND v_act.submission_config ? 'allowedLanguages'
       AND jsonb_typeof(v_act.submission_config -> 'allowedLanguages') = 'array' THEN
      v_lang := NULLIF(btrim(p_response_data ->> 'language'), '');
      IF v_lang IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(v_act.submission_config -> 'allowedLanguages') AS l
        WHERE lower(l) = lower(v_lang)
      ) THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: language % is not in allowed languages list', v_lang
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  SELECT COALESCE(MAX(s.version_number), 0) + 1
  INTO v_next_ver
  FROM public.activity_submissions s
  WHERE s.team_id = v_team_id
    AND s.activity_id = p_activity_id;

  IF v_event.actual_start_at IS NOT NULL THEN
    v_elapsed_ms := GREATEST(
      0,
      FLOOR(EXTRACT(EPOCH FROM (v_now - v_event.actual_start_at)) * 1000)::bigint - v_event.accumulated_pause_ms
    );
  END IF;

  v_auto_details := jsonb_build_object(
    'evaluationMode', v_act.evaluation_mode,
    'sandboxExecuted', false,
    'note', 'Submitted safely without executing untrusted uploaded code.'
  );

  v_next_status := CASE
    WHEN p_mode = 'draft' THEN 'in_progress'::public.activity_submission_status
    ELSE 'submitted'::public.activity_submission_status
  END;

  IF p_mode = 'submit' AND v_act.evaluation_mode = 'auto' THEN
    IF v_act.evaluation_config ? 'questions'
       AND jsonb_typeof(v_act.evaluation_config -> 'questions') = 'array'
       AND jsonb_array_length(v_act.evaluation_config -> 'questions') > 0 THEN
      FOR v_eval_q IN SELECT elem FROM jsonb_array_elements(v_act.evaluation_config -> 'questions') AS elem
      LOOP
        v_q_id := COALESCE(v_eval_q ->> 'id', '');
        v_q_type := COALESCE(v_eval_q ->> 'questionType', 'text');
        v_q_max := GREATEST(0, COALESCE((v_eval_q ->> 'maxPoints')::numeric, 0));
        v_q_ok := false;

        IF v_q_type = 'numeric' AND v_eval_q ? 'expected' THEN
          BEGIN
            v_q_ok := ABS(((p_response_data -> 'answers' ->> v_q_id)::numeric) - ((v_eval_q ->> 'expected')::numeric))
                      <= COALESCE((v_eval_q ->> 'tolerance')::numeric, 0);
          EXCEPTION WHEN OTHERS THEN
            v_q_ok := false;
          END;
        ELSIF v_q_type = 'multiple_choice' THEN
          v_q_ok := COALESCE(btrim(p_response_data -> 'answers' ->> v_q_id), '') = COALESCE(v_eval_q ->> 'correctOptionId', '__none__');
        ELSIF v_q_type = 'multi_select' THEN
          IF jsonb_typeof(p_response_data -> 'answers' -> v_q_id) = 'array'
             AND jsonb_typeof(v_eval_q -> 'correctOptionIds') = 'array' THEN
            SELECT COALESCE(ARRAY_AGG(DISTINCT x ORDER BY x), ARRAY[]::text[]) INTO v_sel_ids
            FROM jsonb_array_elements_text(p_response_data -> 'answers' -> v_q_id) AS x;
            SELECT COALESCE(ARRAY_AGG(DISTINCT x ORDER BY x), ARRAY[]::text[]) INTO v_exp_ids
            FROM jsonb_array_elements_text(v_eval_q -> 'correctOptionIds') AS x;
            v_q_ok := (v_sel_ids = v_exp_ids AND array_length(v_exp_ids, 1) > 0);
          END IF;
        ELSE
          v_q_ans := COALESCE(p_response_data -> 'answers' ->> v_q_id, '');
          v_trim := COALESCE((v_eval_q ->> 'trimWhitespace')::boolean, true);
          v_case_sens := COALESCE((v_eval_q ->> 'caseSensitive')::boolean, v_q_type = 'code_correction');
          v_q_ans := public.fn_normalize_text_for_compare(v_q_ans, v_trim, v_case_sens, v_q_type = 'code_correction');

          IF v_eval_q ? 'acceptedAnswers' AND jsonb_typeof(v_eval_q -> 'acceptedAnswers') = 'array' THEN
            FOR v_item IN SELECT val FROM jsonb_array_elements_text(v_eval_q -> 'acceptedAnswers') AS val
            LOOP
              IF v_q_ans = public.fn_normalize_text_for_compare(v_item, v_trim, v_case_sens, v_q_type = 'code_correction') THEN
                v_q_ok := true;
                EXIT;
              END IF;
            END LOOP;
          ELSIF v_eval_q ? 'expectedAnswer' OR v_eval_q ? 'expectedCode' OR v_eval_q ? 'expected' THEN
            v_q_expected := COALESCE(v_eval_q ->> 'expectedAnswer', v_eval_q ->> 'expectedCode', v_eval_q ->> 'expected', '');
            v_q_ok := (v_q_ans = public.fn_normalize_text_for_compare(v_q_expected, v_trim, v_case_sens, v_q_type = 'code_correction'));
          END IF;
        END IF;

        IF v_q_ok THEN
          v_auto_score := v_auto_score + v_q_max;
        END IF;
        v_q_breakdown := v_q_breakdown || jsonb_build_array(
          jsonb_build_object(
            'questionId', v_q_id,
            'correct', v_q_ok,
            'earnedPoints', CASE WHEN v_q_ok THEN v_q_max ELSE 0 END,
            'maxPoints', v_q_max
          )
        );
      END LOOP;

      v_auto_score := LEAST(v_act.max_score, ROUND(v_auto_score, 2));
      v_awarded_score := v_auto_score;
      v_is_released := true;
      v_next_status := CASE
        WHEN v_awarded_score >= v_act.max_score AND v_act.max_score > 0 THEN 'accepted'::public.activity_submission_status
        ELSE 'evaluated'::public.activity_submission_status
      END;
      v_auto_details := v_auto_details || jsonb_build_object('autoGraded', true, 'breakdown', v_q_breakdown);

    ELSIF v_act.evaluation_config ? 'requiredKeywords'
       AND jsonb_typeof(v_act.evaluation_config -> 'requiredKeywords') = 'array'
       AND jsonb_array_length(v_act.evaluation_config -> 'requiredKeywords') > 0 THEN
      SELECT lower(COALESCE(string_agg(val, ' '), ''))
      INTO v_kw_haystack
      FROM jsonb_each_text(COALESCE(p_response_data, '{}'::jsonb)) AS kv(k, val);

      v_kw_total := jsonb_array_length(v_act.evaluation_config -> 'requiredKeywords');
      FOR v_item IN SELECT val FROM jsonb_array_elements_text(v_act.evaluation_config -> 'requiredKeywords') AS val
      LOOP
        IF char_length(btrim(v_item)) > 0 AND strpos(v_kw_haystack, lower(btrim(v_item))) > 0 THEN
          v_kw_matched := v_kw_matched + 1;
        END IF;
      END LOOP;

      v_auto_score := LEAST(
        v_act.max_score,
        ROUND((v_kw_matched::numeric / GREATEST(1, v_kw_total)::numeric) * v_act.max_score, 2)
      );
      v_awarded_score := v_auto_score;
      v_is_released := true;
      v_next_status := CASE
        WHEN v_kw_matched >= v_kw_total AND v_act.max_score > 0 THEN 'accepted'::public.activity_submission_status
        ELSE 'evaluated'::public.activity_submission_status
      END;
      v_auto_details := v_auto_details || jsonb_build_object(
        'autoGraded', true,
        'matchedKeywords', v_kw_matched,
        'totalKeywords', v_kw_total
      );

    ELSIF v_act.evaluation_config ? 'expectedAnswer'
       OR v_act.evaluation_config ? 'acceptedAnswers'
       OR v_act.evaluation_config ? 'expectedCode'
       OR v_act.evaluation_config ? 'expected' THEN
      v_raw_resp := COALESCE(
        p_response_data ->> 'responseText',
        p_response_data ->> 'sourceCode',
        p_response_data ->> 'answer',
        ''
      );
      v_trim := COALESCE((v_act.evaluation_config ->> 'trimWhitespace')::boolean, true);
      v_case_sens := COALESCE((v_act.evaluation_config ->> 'caseSensitive')::boolean, v_act.activity_type = 'coding_activity');
      v_q_ans := public.fn_normalize_text_for_compare(v_raw_resp, v_trim, v_case_sens, v_act.activity_type = 'coding_activity');
      v_q_ok := false;

      IF v_act.evaluation_config ? 'acceptedAnswers' AND jsonb_typeof(v_act.evaluation_config -> 'acceptedAnswers') = 'array' THEN
        FOR v_item IN SELECT val FROM jsonb_array_elements_text(v_act.evaluation_config -> 'acceptedAnswers') AS val
        LOOP
          IF v_q_ans = public.fn_normalize_text_for_compare(v_item, v_trim, v_case_sens, v_act.activity_type = 'coding_activity') THEN
            v_q_ok := true;
            EXIT;
          END IF;
        END LOOP;
      ELSE
        v_q_expected := COALESCE(
          v_act.evaluation_config ->> 'expectedAnswer',
          v_act.evaluation_config ->> 'expectedCode',
          v_act.evaluation_config ->> 'expected',
          ''
        );
        v_q_ok := (v_q_ans = public.fn_normalize_text_for_compare(v_q_expected, v_trim, v_case_sens, v_act.activity_type = 'coding_activity'));
      END IF;

      v_auto_score := CASE WHEN v_q_ok THEN v_act.max_score ELSE 0.00 END;
      v_awarded_score := v_auto_score;
      v_is_released := true;
      v_next_status := CASE
        WHEN v_q_ok THEN 'accepted'::public.activity_submission_status
        ELSE 'evaluated'::public.activity_submission_status
      END;
      v_auto_details := v_auto_details || jsonb_build_object('autoGraded', true, 'matched', v_q_ok);
    END IF;
  END IF;

  UPDATE public.activity_submissions
  SET is_latest = false
  WHERE team_id = v_team_id
    AND activity_id = p_activity_id
    AND is_latest = true;

  INSERT INTO public.activity_submissions (
    event_id,
    activity_id,
    team_id,
    submitted_by_user_id,
    idempotency_key,
    version_number,
    is_latest,
    status,
    response_data,
    external_links,
    attached_file_ids,
    auto_score,
    awarded_score,
    auto_evaluation_details,
    is_result_released,
    evaluated_at,
    released_at,
    effective_elapsed_ms,
    submitted_at
  )
  VALUES (
    p_event_id,
    p_activity_id,
    v_team_id,
    v_user_id,
    p_idempotency_key,
    v_next_ver,
    true,
    v_next_status,
    COALESCE(p_response_data, '{}'::jsonb),
    COALESCE(p_external_links, '[]'::jsonb),
    COALESCE(p_attached_file_ids, ARRAY[]::uuid[]),
    v_auto_score,
    v_awarded_score,
    v_auto_details,
    v_is_released,
    CASE WHEN v_is_released THEN v_now ELSE NULL END,
    CASE WHEN v_is_released THEN v_now ELSE NULL END,
    v_elapsed_ms,
    CASE WHEN p_mode = 'submit' THEN v_now ELSE NULL END
  )
  RETURNING id INTO v_sub_id;

  IF p_mode = 'submit' AND v_is_released THEN
    v_new_best := GREATEST(COALESCE(v_tas.best_awarded_points, 0.00), v_awarded_score);
    v_delta := ROUND(v_new_best - COALESCE(v_tas.best_awarded_points, 0.00), 2);
    IF v_delta > 0 THEN
      INSERT INTO public.score_events (
        event_id, team_id, source_type, source_ref_id, idempotency_key,
        points_delta, effective_elapsed_ms, reason, actor_user_id
      )
      VALUES (
        p_event_id,
        v_team_id,
        CASE WHEN COALESCE(v_tas.best_awarded_points, 0.00) = 0 THEN 'activity_solve'::public.score_source_type ELSE 'activity_upgrade'::public.score_source_type END,
        v_sub_id,
        p_idempotency_key::text,
        v_delta,
        v_elapsed_ms,
        'Auto-evaluated activity on spot: ' || v_act.title,
        v_user_id
      )
      ON CONFLICT (event_id, team_id, source_type, idempotency_key) DO NOTHING;
    END IF;
  END IF;

  UPDATE public.team_activity_states
  SET
    current_status = CASE
      WHEN p_mode = 'submit' THEN v_next_status
      WHEN current_status = 'not_started' THEN 'in_progress'::public.activity_submission_status
      ELSE current_status
    END,
    submission_count = CASE WHEN p_mode = 'submit' THEN submission_count + 1 ELSE submission_count END,
    best_awarded_points = GREATEST(best_awarded_points, v_awarded_score),
    latest_submission_id = v_sub_id,
    last_submitted_at = CASE WHEN p_mode = 'submit' THEN v_now ELSE last_submitted_at END
  WHERE id = v_tas.id;

  PERFORM public.fn_refresh_team_snapshot_metrics(p_event_id, v_team_id);

  SELECT COALESCE(s.effective_score, 0.00)
  INTO v_effective_score
  FROM public.team_score_snapshots s
  WHERE s.team_id = v_team_id AND s.event_id = p_event_id;

  RETURN jsonb_build_object(
    'idempotentReplay', false,
    'submissionId', v_sub_id,
    'versionNumber', v_next_ver,
    'status', v_next_status,
    'submittedAt', CASE WHEN p_mode = 'submit' THEN v_now ELSE NULL END,
    'awardedScore', CASE WHEN v_is_released THEN v_awarded_score ELSE NULL END,
    'isResultReleased', v_is_released,
    'effectiveTeamScore', v_effective_score
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_save_or_submit_activity(uuid, uuid, uuid, text, jsonb, jsonb, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_save_or_submit_activity(uuid, uuid, uuid, text, jsonb, jsonb, uuid[]) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Upgrade rpc_admin_create_or_update_event (Format + Timer + Progression)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_admin_create_or_update_event(
  p_event_id uuid DEFAULT NULL,
  p_event_data jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_org_id uuid;
  v_evt public.events;
  v_title text := btrim(COALESCE(p_event_data ->> 'title', ''));
  v_slug text := lower(btrim(COALESCE(p_event_data ->> 'slug', '')));
  v_min_size int := GREATEST(1, COALESCE((p_event_data ->> 'minTeamSize')::int, 4));
  v_max_size int := GREATEST(v_min_size, COALESCE((p_event_data ->> 'maxTeamSize')::int, 5));
  v_new_status text := NULLIF(btrim(COALESCE(p_event_data ->> 'status', '')), '');
  v_voting_open boolean := (p_event_data ->> 'peerVotingOpen')::boolean;
  v_event_type_txt text := NULLIF(btrim(COALESCE(p_event_data ->> 'eventType', '')), '');
  v_timer_mode_txt text := NULLIF(btrim(COALESCE(p_event_data ->> 'timerMode', '')), '');
  v_prog_mode_txt text := NULLIF(btrim(COALESCE(p_event_data ->> 'progressionMode', '')), '');
  v_duration_sec int := NULLIF(btrim(COALESCE(p_event_data ->> 'teamDurationSeconds', '')), '')::int;
  v_eff_timer public.timer_mode;
  v_eff_duration int;
  v_evt_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_event_id IS NULL THEN
    SELECT om.organization_id INTO v_org_id
    FROM public.organization_members om
    WHERE om.user_id = v_user_id AND om.role IN ('org_owner', 'org_admin')
    LIMIT 1;

    IF v_org_id IS NULL THEN
      SELECT e.organization_id INTO v_org_id
      FROM public.event_staff es
      JOIN public.events e ON e.id = es.event_id
      WHERE es.user_id = v_user_id AND es.role = 'event_admin'
      LIMIT 1;
    END IF;

    IF v_org_id IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN: organizer permission required to create events' USING ERRCODE = '42501';
    END IF;

    IF char_length(v_title) < 3 OR v_slug !~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$' THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: provide valid title and kebab-case slug (3-64 chars)' USING ERRCODE = 'P0001';
    END IF;

    v_eff_timer := COALESCE(v_timer_mode_txt, 'global_window')::public.timer_mode;
    v_eff_duration := CASE
      WHEN v_eff_timer = 'global_window' THEN v_duration_sec
      ELSE GREATEST(60, COALESCE(v_duration_sec, 3600))
    END;

    INSERT INTO public.events (
      organization_id, slug, title, description, event_type,
      status, visibility, leaderboard_visibility, registration_mode,
      min_team_size, max_team_size, timer_mode, team_duration_seconds,
      progression_mode, peer_voting_open, created_by
    )
    VALUES (
      v_org_id,
      v_slug,
      v_title,
      COALESCE(p_event_data ->> 'description', ''),
      COALESCE(v_event_type_txt, 'mixed')::public.event_type,
      'draft'::public.event_status,
      'public_listed',
      COALESCE(NULLIF(p_event_data ->> 'leaderboardVisibility', ''), 'public')::public.leaderboard_visibility,
      'open_join_code',
      v_min_size,
      v_max_size,
      v_eff_timer,
      v_eff_duration,
      COALESCE(v_prog_mode_txt, 'linear')::public.progression_mode,
      COALESCE(v_voting_open, false),
      v_user_id
    )
    RETURNING id INTO v_evt_id;

    INSERT INTO public.event_staff (event_id, user_id, role, assigned_by)
    VALUES (v_evt_id, v_user_id, 'event_admin', v_user_id)
    ON CONFLICT (event_id, user_id) DO NOTHING;

    IF v_new_status IN ('published', 'live') THEN
      UPDATE public.events SET status = 'published' WHERE id = v_evt_id;
      IF v_new_status = 'live' THEN
        UPDATE public.events SET status = 'live' WHERE id = v_evt_id;
      END IF;
    END IF;

    SELECT * INTO v_evt FROM public.events WHERE id = v_evt_id;
  ELSE
    IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
      RAISE EXCEPTION 'FORBIDDEN: event_admin authorization required' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_evt FROM public.events WHERE id = p_event_id FOR UPDATE;
    IF v_evt.id IS NULL THEN
      RAISE EXCEPTION 'NOT_FOUND: event not found' USING ERRCODE = 'P0001';
    END IF;

    v_eff_timer := COALESCE(v_timer_mode_txt::public.timer_mode, v_evt.timer_mode);
    v_eff_duration := CASE
      WHEN p_event_data ? 'teamDurationSeconds' THEN v_duration_sec
      ELSE v_evt.team_duration_seconds
    END;
    IF v_eff_timer <> 'global_window' AND v_eff_duration IS NULL THEN
      v_eff_duration := 3600;
    END IF;

    UPDATE public.events
    SET
      title = CASE WHEN char_length(v_title) >= 3 THEN v_title ELSE title END,
      description = CASE WHEN p_event_data ? 'description' THEN COALESCE(p_event_data ->> 'description', '') ELSE description END,
      event_type = COALESCE(v_event_type_txt::public.event_type, event_type),
      min_team_size = CASE WHEN p_event_data ? 'minTeamSize' THEN v_min_size ELSE min_team_size END,
      max_team_size = CASE WHEN p_event_data ? 'maxTeamSize' THEN GREATEST(CASE WHEN p_event_data ? 'minTeamSize' THEN v_min_size ELSE min_team_size END, v_max_size) ELSE max_team_size END,
      timer_mode = v_eff_timer,
      team_duration_seconds = v_eff_duration,
      progression_mode = COALESCE(v_prog_mode_txt::public.progression_mode, progression_mode),
      peer_voting_open = CASE WHEN p_event_data ? 'peerVotingOpen' THEN COALESCE(v_voting_open, false) ELSE peer_voting_open END,
      leaderboard_visibility = CASE WHEN p_event_data ? 'leaderboardVisibility' THEN (p_event_data ->> 'leaderboardVisibility')::public.leaderboard_visibility ELSE leaderboard_visibility END
    WHERE id = p_event_id;

    IF v_new_status IS NOT NULL AND v_new_status <> v_evt.status::text THEN
      IF v_evt.status = 'draft' AND v_new_status = 'live' THEN
        UPDATE public.events SET status = 'published' WHERE id = p_event_id;
        UPDATE public.events SET status = 'live' WHERE id = p_event_id;
      ELSE
        UPDATE public.events SET status = v_new_status::public.event_status WHERE id = p_event_id;
      END IF;
    END IF;

    SELECT * INTO v_evt FROM public.events WHERE id = p_event_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_evt.id,
    'slug', v_evt.slug,
    'title', v_evt.title,
    'eventType', v_evt.event_type,
    'status', v_evt.status,
    'timerMode', v_evt.timer_mode,
    'teamDurationSeconds', v_evt.team_duration_seconds,
    'progressionMode', v_evt.progression_mode,
    'minTeamSize', v_evt.min_team_size,
    'maxTeamSize', v_evt.max_team_size,
    'peerVotingOpen', v_evt.peer_voting_open,
    'leaderboardVisibility', v_evt.leaderboard_visibility
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_create_or_update_event(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_create_or_update_event(uuid, jsonb) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Atomic Preset Template Provisioning RPC (1 DB Call -> Ready Event)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_admin_provision_event_template(
  p_event_id uuid,
  p_template jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_evt public.events;
  v_lvl_elem jsonb;
  v_chg_elem jsonb;
  v_act_elem jsonb;
  v_lvl_id uuid;
  v_chg_id uuid;
  v_hint_id uuid;
  v_next_lvl_sort int := 0;
  v_next_chg_sort int := 0;
  v_next_act_order int := 0;
  v_lvl_code text;
  v_act_code text;
  v_qtype public.question_type;
  v_eval_mode public.evaluation_mode;
  v_levels_count int := 0;
  v_challenges_count int := 0;
  v_activities_count int := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin role required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_evt FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF v_evt.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: target event not found' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(MAX(l.sort_order), 0) INTO v_next_lvl_sort
  FROM public.levels l
  WHERE l.event_id = p_event_id;

  IF p_template ? 'levels' AND jsonb_typeof(p_template -> 'levels') = 'array' THEN
    FOR v_lvl_elem IN SELECT elem FROM jsonb_array_elements(p_template -> 'levels') AS elem
    LOOP
      v_lvl_code := NULLIF(btrim(COALESCE(v_lvl_elem ->> 'code', '')), '');
      IF v_lvl_code IS NULL THEN
        CONTINUE;
      END IF;

      SELECT l.id INTO v_lvl_id
      FROM public.levels l
      WHERE l.event_id = p_event_id AND l.code = v_lvl_code
      LIMIT 1;

      IF v_lvl_id IS NULL THEN
        v_next_lvl_sort := v_next_lvl_sort + 1;
        INSERT INTO public.levels (
          event_id,
          sort_order,
          code,
          title,
          description,
          story_narrative,
          is_published,
          unlock_policy,
          completion_rule,
          level_bonus_points,
          time_limit_seconds
        )
        VALUES (
          p_event_id,
          v_next_lvl_sort,
          v_lvl_code,
          COALESCE(NULLIF(btrim(v_lvl_elem ->> 'title'), ''), v_lvl_code),
          COALESCE(v_lvl_elem ->> 'description', ''),
          COALESCE(v_lvl_elem ->> 'storyNarrative', ''),
          true,
          COALESCE(NULLIF(v_lvl_elem ->> 'unlockPolicy', ''), 'previous_level_completed')::public.unlock_policy,
          COALESCE(NULLIF(v_lvl_elem ->> 'completionRule', ''), 'all_challenges')::public.level_completion_rule,
          COALESCE(NULLIF(v_lvl_elem ->> 'levelBonusPoints', '')::numeric, 0.00),
          NULLIF(v_lvl_elem ->> 'timeLimitSeconds', '')::int
        )
        RETURNING id INTO v_lvl_id;
        v_levels_count := v_levels_count + 1;

        IF v_lvl_elem ? 'challenges' AND jsonb_typeof(v_lvl_elem -> 'challenges') = 'array' THEN
          v_next_chg_sort := 0;
          FOR v_chg_elem IN SELECT elem FROM jsonb_array_elements(v_lvl_elem -> 'challenges') AS elem
          LOOP
            v_next_chg_sort := v_next_chg_sort + 1;
            v_qtype := COALESCE(NULLIF(v_chg_elem ->> 'questionType', ''), 'text')::public.question_type;
            v_eval_mode := COALESCE(
              NULLIF(v_chg_elem ->> 'evaluationMode', '')::public.evaluation_mode,
              CASE WHEN v_qtype = 'long_form' THEN 'manual'::public.evaluation_mode ELSE 'auto'::public.evaluation_mode END
            );

            INSERT INTO public.challenges (
              event_id,
              level_id,
              sort_order,
              title,
              instructions,
              prompt_markdown,
              code_snippet,
              code_language,
              question_type,
              options_json,
              evaluation_mode,
              difficulty,
              is_required,
              is_published,
              advance_on_manual_submit,
              max_points,
              time_limit_seconds,
              challenge_config
            )
            VALUES (
              p_event_id,
              v_lvl_id,
              v_next_chg_sort,
              COALESCE(NULLIF(btrim(v_chg_elem ->> 'title'), ''), 'Challenge #' || v_next_chg_sort),
              COALESCE(v_chg_elem ->> 'instructions', ''),
              COALESCE(NULLIF(v_chg_elem ->> 'promptMarkdown', ''), 'Submit your solution.'),
              NULLIF(v_chg_elem ->> 'codeSnippet', ''),
              NULLIF(v_chg_elem ->> 'codeLanguage', ''),
              v_qtype,
              CASE
                WHEN v_chg_elem ? 'options' AND jsonb_typeof(v_chg_elem -> 'options') = 'array'
                THEN v_chg_elem -> 'options'
                ELSE NULL
              END,
              v_eval_mode,
              COALESCE(NULLIF(v_chg_elem ->> 'difficulty', ''), 'standard'),
              true,
              true,
              false,
              GREATEST(0, COALESCE(NULLIF(v_chg_elem ->> 'maxPoints', '')::numeric, 100.00)),
              NULLIF(v_chg_elem ->> 'timeLimitSeconds', '')::int,
              COALESCE(v_chg_elem -> 'questionConfig', '{}'::jsonb)
            )
            RETURNING id INTO v_chg_id;
            v_challenges_count := v_challenges_count + 1;

            INSERT INTO public.challenge_answer_configs (
              challenge_id,
              event_id,
              validation_config,
              updated_by
            )
            VALUES (
              v_chg_id,
              p_event_id,
              COALESCE(v_chg_elem -> 'answerConfig', '{}'::jsonb),
              v_user_id
            );

            IF v_chg_elem ? 'hint' AND jsonb_typeof(v_chg_elem -> 'hint') = 'object' THEN
              INSERT INTO public.hints (
                event_id,
                challenge_id,
                sort_order,
                title,
                penalty_points,
                is_published
              )
              VALUES (
                p_event_id,
                v_chg_id,
                1,
                COALESCE(NULLIF(btrim(v_chg_elem -> 'hint' ->> 'title'), ''), 'Hint 1'),
                GREATEST(0, COALESCE(NULLIF(v_chg_elem -> 'hint' ->> 'penaltyPoints', '')::numeric, 10.00)),
                true
              )
              RETURNING id INTO v_hint_id;

              INSERT INTO public.hint_contents (hint_id, event_id, content_markdown)
              VALUES (
                v_hint_id,
                p_event_id,
                COALESCE(NULLIF(btrim(v_chg_elem -> 'hint' ->> 'contentMarkdown'), ''), 'Check the clues carefully.')
              );
            END IF;
          END LOOP;
        END IF;
      END IF;
    END LOOP;
  END IF;

  SELECT COALESCE(MAX(a.display_order), 0) INTO v_next_act_order
  FROM public.activities a
  WHERE a.event_id = p_event_id;

  IF p_template ? 'activities' AND jsonb_typeof(p_template -> 'activities') = 'array' THEN
    FOR v_act_elem IN SELECT elem FROM jsonb_array_elements(p_template -> 'activities') AS elem
    LOOP
      v_act_code := NULLIF(btrim(COALESCE(v_act_elem ->> 'code', '')), '');
      IF v_act_code IS NULL THEN
        CONTINUE;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM public.activities a WHERE a.event_id = p_event_id AND a.code = v_act_code
      ) THEN
        v_next_act_order := v_next_act_order + 1;
        INSERT INTO public.activities (
          event_id,
          code,
          title,
          description,
          instructions_markdown,
          activity_type,
          custom_type_key,
          display_order,
          is_published,
          availability_mode,
          evaluation_mode,
          max_score,
          allow_resubmission,
          submission_config,
          evaluation_config,
          rubric_config,
          created_by
        )
        VALUES (
          p_event_id,
          v_act_code,
          COALESCE(NULLIF(btrim(v_act_elem ->> 'title'), ''), v_act_code),
          COALESCE(v_act_elem ->> 'description', ''),
          COALESCE(v_act_elem ->> 'instructionsMarkdown', ''),
          COALESCE(NULLIF(v_act_elem ->> 'activityType', ''), 'custom_activity')::public.activity_type,
          NULLIF(v_act_elem ->> 'customTypeKey', ''),
          v_next_act_order,
          true,
          COALESCE(NULLIF(v_act_elem ->> 'availabilityMode', ''), 'always_open'),
          COALESCE(NULLIF(v_act_elem ->> 'evaluationMode', ''), 'manual')::public.evaluation_mode,
          GREATEST(0, COALESCE(NULLIF(v_act_elem ->> 'maxScore', '')::numeric, 100.00)),
          COALESCE((v_act_elem ->> 'allowResubmission')::boolean, false),
          COALESCE(v_act_elem -> 'submissionConfig', '{}'::jsonb),
          COALESCE(v_act_elem -> 'evaluationConfig', '{}'::jsonb),
          COALESCE(v_act_elem -> 'rubricConfig', '[]'::jsonb),
          v_user_id
        );
        v_activities_count := v_activities_count + 1;
      END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'eventId', p_event_id,
    'seededLevelsCount', v_levels_count,
    'seededChallengesCount', v_challenges_count,
    'seededActivitiesCount', v_activities_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_provision_event_template(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_provision_event_template(uuid, jsonb) TO authenticated;
