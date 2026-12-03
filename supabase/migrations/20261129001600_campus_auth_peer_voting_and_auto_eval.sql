-- ============================================================================
-- Migration: 20261129001600_campus_auth_peer_voting_and_auto_eval.sql
-- Purpose:   Campus SRIT CBE identity profiles & cumulative individual scores,
--            4-to-5 student event team formation, instant spot auto-evaluation
--            with immediate score release, centered order-wise peer voting,
--            past teams history across events, and dual teamwise + individual
--            leaderboard standings.
-- Depends:   20261129001500_phase5_grading_queue_teams_and_cleanup.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Profile Extensions, Event Defaults (4-5 Member Teams), & Voting Tables
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS roll_number text NULL,
  ADD COLUMN IF NOT EXISTS career_individual_score numeric(12, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS events_participated_count int NOT NULL DEFAULT 0;

ALTER TABLE public.events
  ALTER COLUMN min_team_size SET DEFAULT 4,
  ALTER COLUMN max_team_size SET DEFAULT 5;

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS peer_voting_open boolean NOT NULL DEFAULT false;

CREATE TABLE public.team_peer_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  team_id uuid NOT NULL,
  voter_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rating int NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 500),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_peer_vote_no_self CHECK (voter_user_id <> recipient_user_id),
  CONSTRAINT uq_peer_vote_pair UNIQUE (event_id, team_id, voter_user_id, recipient_user_id),
  CONSTRAINT fk_peer_votes_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_peer_votes_event_team ON public.team_peer_votes (event_id, team_id);
CREATE INDEX idx_peer_votes_recipient ON public.team_peer_votes (recipient_user_id, event_id);

CREATE TRIGGER trg_team_peer_votes_updated_at
  BEFORE UPDATE ON public.team_peer_votes
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TABLE public.individual_event_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  team_id uuid NOT NULL,
  team_score numeric(12, 2) NOT NULL DEFAULT 0.00,
  peer_rating_avg numeric(6, 3) NOT NULL DEFAULT 3.000,
  peer_multiplier numeric(8, 4) NOT NULL DEFAULT 1.0000,
  individual_score numeric(12, 2) NOT NULL DEFAULT 0.00,
  votes_received_count int NOT NULL DEFAULT 0 CHECK (votes_received_count >= 0),
  votes_cast_count int NOT NULL DEFAULT 0 CHECK (votes_cast_count >= 0),
  calculated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_individual_event_scores_event_user UNIQUE (event_id, user_id),
  CONSTRAINT fk_ies_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_ies_event_rank ON public.individual_event_scores (event_id, individual_score DESC, peer_rating_avg DESC);
CREATE INDEX idx_ies_user_history ON public.individual_event_scores (user_id, calculated_at DESC);

-- Strict RLS & Privileges
ALTER TABLE public.team_peer_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.individual_event_scores ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.team_peer_votes, public.individual_event_scores FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.team_peer_votes, public.individual_event_scores TO authenticated;

CREATE POLICY team_peer_votes_select ON public.team_peer_votes
  FOR SELECT TO authenticated
  USING (
    voter_user_id = auth.uid()
    OR recipient_user_id = auth.uid()
    OR public.has_event_role(event_id, ARRAY['event_admin','grader','proctor','viewer']::public.event_staff_role[])
  );

CREATE POLICY individual_event_scores_select ON public.individual_event_scores
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR team_id = public.my_active_team_id(event_id)
    OR public.has_event_role(event_id, ARRAY['event_admin','grader','proctor','viewer']::public.event_staff_role[])
  );

-- ----------------------------------------------------------------------------
-- 2. Individual Score Calculation (Team Score * Peer Multiplier) & Profile Sync
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_recalculate_team_individual_scores(
  p_event_id uuid,
  p_team_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_team_score numeric(12, 2) := 0.00;
  v_team_mean numeric := 3.0;
  v_voted_cnt int := 0;
  v_member record;
  v_avg_rating numeric;
  v_multiplier numeric;
  v_indiv_score numeric(12, 2);
  v_recv_cnt int;
  v_cast_cnt int;
  v_now timestamptz := pg_catalog.now();
BEGIN
  SELECT COALESCE(s.effective_score, 0.00)
  INTO v_team_score
  FROM public.team_score_snapshots s
  WHERE s.event_id = p_event_id AND s.team_id = p_team_id;

  SELECT COUNT(*)::int
  INTO v_voted_cnt
  FROM public.team_peer_votes v
  WHERE v.event_id = p_event_id AND v.team_id = p_team_id;

  IF v_voted_cnt > 0 THEN
    SELECT GREATEST(1.0, COALESCE(AVG(member_avg), 3.0))
    INTO v_team_mean
    FROM (
      SELECT COALESCE(AVG(v.rating)::numeric, 3.0) AS member_avg
      FROM public.team_members tm
      LEFT JOIN public.team_peer_votes v
        ON v.event_id = tm.event_id
       AND v.team_id = tm.team_id
       AND v.recipient_user_id = tm.user_id
      WHERE tm.event_id = p_event_id
        AND tm.team_id = p_team_id
        AND tm.status = 'active'
      GROUP BY tm.user_id
    ) sub;
  ELSE
    v_team_mean := 3.0;
  END IF;

  FOR v_member IN
    SELECT tm.user_id
    FROM public.team_members tm
    WHERE tm.event_id = p_event_id
      AND tm.team_id = p_team_id
      AND tm.status = 'active'
  LOOP
    SELECT COALESCE(AVG(v.rating)::numeric, v_team_mean), COUNT(v.id)::int
    INTO v_avg_rating, v_recv_cnt
    FROM public.team_peer_votes v
    WHERE v.event_id = p_event_id
      AND v.team_id = p_team_id
      AND v.recipient_user_id = v_member.user_id;

    SELECT COUNT(*)::int
    INTO v_cast_cnt
    FROM public.team_peer_votes v
    WHERE v.event_id = p_event_id
      AND v.team_id = p_team_id
      AND v.voter_user_id = v_member.user_id;

    IF v_voted_cnt = 0 OR v_recv_cnt = 0 THEN
      v_multiplier := 1.0000;
    ELSE
      v_multiplier := LEAST(1.5000, GREATEST(0.4000, ROUND(v_avg_rating / GREATEST(1.0, v_team_mean), 4)));
    END IF;

    v_indiv_score := ROUND(GREATEST(0.00, v_team_score * v_multiplier), 2);

    INSERT INTO public.individual_event_scores (
      event_id, user_id, team_id, team_score, peer_rating_avg, peer_multiplier,
      individual_score, votes_received_count, votes_cast_count, calculated_at
    )
    VALUES (
      p_event_id, v_member.user_id, p_team_id, v_team_score,
      ROUND(COALESCE(v_avg_rating, 3.0), 3),
      v_multiplier, v_indiv_score, v_recv_cnt, v_cast_cnt, v_now
    )
    ON CONFLICT (event_id, user_id)
    DO UPDATE SET
      team_id = EXCLUDED.team_id,
      team_score = EXCLUDED.team_score,
      peer_rating_avg = EXCLUDED.peer_rating_avg,
      peer_multiplier = EXCLUDED.peer_multiplier,
      individual_score = EXCLUDED.individual_score,
      votes_received_count = EXCLUDED.votes_received_count,
      votes_cast_count = EXCLUDED.votes_cast_count,
      calculated_at = EXCLUDED.calculated_at;

    UPDATE public.profiles p
    SET
      career_individual_score = COALESCE((
        SELECT SUM(ies.individual_score)
        FROM public.individual_event_scores ies
        WHERE ies.user_id = v_member.user_id
      ), 0.00),
      events_participated_count = COALESCE((
        SELECT COUNT(DISTINCT tm_all.event_id)::int
        FROM public.team_members tm_all
        WHERE tm_all.user_id = v_member.user_id AND tm_all.status = 'active'
      ), 0)
    WHERE p.id = v_member.user_id;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_recalculate_team_individual_scores(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Sync individual event scores immediately whenever team snapshot updates
CREATE OR REPLACE FUNCTION public.tg_sync_score_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw_sum numeric(12, 2);
  v_allow_negative boolean;
  v_effective numeric(12, 2);
  v_is_positive_achievement boolean;
BEGIN
  SELECT e.allow_negative_team_score
  INTO v_allow_negative
  FROM public.events e
  WHERE e.id = NEW.event_id;

  INSERT INTO public.team_score_snapshots (team_id, event_id)
  VALUES (NEW.team_id, NEW.event_id)
  ON CONFLICT (team_id) DO NOTHING;

  PERFORM 1
  FROM public.team_score_snapshots s
  WHERE s.team_id = NEW.team_id
  FOR UPDATE;

  SELECT COALESCE(SUM(se.points_delta), 0.00)
  INTO v_raw_sum
  FROM public.score_events se
  WHERE se.team_id = NEW.team_id
    AND se.event_id = NEW.event_id;

  v_effective := CASE
    WHEN COALESCE(v_allow_negative, false) THEN v_raw_sum
    ELSE GREATEST(0.00, v_raw_sum)
  END;

  v_is_positive_achievement := (
    NEW.points_delta > 0
    AND NEW.source_type IN (
      'challenge_solve',
      'partial_upgrade',
      'level_bonus',
      'manual_adjustment',
      'submission_regrade',
      'activity_solve',
      'activity_upgrade',
      'activity_regrade'
    )
  );

  UPDATE public.team_score_snapshots
  SET
    raw_ledger_sum = v_raw_sum,
    effective_score = v_effective,
    last_scoring_at = CASE
      WHEN v_is_positive_achievement THEN NEW.created_at
      ELSE last_scoring_at
    END,
    last_scoring_elapsed_ms = CASE
      WHEN v_is_positive_achievement THEN NEW.effective_elapsed_ms
      ELSE last_scoring_elapsed_ms
    END,
    updated_at = pg_catalog.now()
  WHERE team_id = NEW.team_id;

  PERFORM public.fn_recalculate_team_individual_scores(NEW.event_id, NEW.team_id);

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_sync_score_snapshot() FROM PUBLIC;

-- ----------------------------------------------------------------------------
-- 3. Sanitize Activity Secrets + Spot Auto-Evaluation & Instant Score Release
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
  v_clean := v_clean - 'expectedAnswer' - 'acceptedAnswers' - 'expectedCode' - 'regexMatch' - 'expected' - 'correctOptionId' - 'correctOptionIds';
  IF v_clean ? 'questions' AND jsonb_typeof(v_clean -> 'questions') = 'array' THEN
    FOR v_q IN SELECT elem FROM jsonb_array_elements(v_clean -> 'questions') AS elem
    LOOP
      v_qs := v_qs || jsonb_build_array(
        v_q - 'expected' - 'expectedAnswer' - 'acceptedAnswers' - 'correctOptionId' - 'correctOptionIds' - 'expectedCode'
      );
    END LOOP;
    v_clean := jsonb_set(v_clean, '{questions}', v_qs);
  END IF;
  RETURN v_clean;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_sanitize_activity_eval_config_for_team(jsonb) FROM PUBLIC, anon, authenticated;

-- Upgrade rpc_get_team_activity_detail so answer keys inside evaluationConfig are NEVER sent to teams
CREATE OR REPLACE FUNCTION public.rpc_get_team_activity_detail(
  p_activity_id uuid,
  p_event_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_act public.activities;
  v_event public.events;
  v_team_id uuid;
  v_team public.teams;
  v_member_role public.team_member_role;
  v_tas public.team_activity_states;
  v_avail jsonb;
  v_remaining_ms bigint;
  v_assets jsonb := '[]'::jsonb;
  v_subs jsonb := '[]'::jsonb;
  v_sub record;
  v_sub_files jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_act FROM public.activities a WHERE a.id = p_activity_id;
  IF v_act.id IS NULL THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'NOT_FOUND',
      'reason', 'The requested activity does not exist.',
      'serverNow', v_now
    );
  END IF;

  IF p_event_id IS NOT NULL AND v_act.event_id <> p_event_id THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'FORBIDDEN',
      'reason', 'Activity does not belong to the selected event.',
      'serverNow', v_now
    );
  END IF;

  SELECT tm.team_id, tm.member_role
  INTO v_team_id, v_member_role
  FROM public.team_members tm
  JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
  WHERE tm.user_id = v_user_id
    AND tm.event_id = v_act.event_id
    AND tm.status = 'active'
  LIMIT 1;

  IF v_team_id IS NULL THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'FORBIDDEN',
      'reason', 'Your team does not have access to this event activity.',
      'serverNow', v_now
    );
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = v_act.event_id;
  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id AND event_id = v_act.event_id;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'TEAM_DISQUALIFIED',
      'reason', COALESCE(v_team.disqualification_reason, 'Team access disabled.'),
      'serverNow', v_now
    );
  END IF;

  IF v_act.is_published = false OR v_event.status = 'draft' THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'ACTIVITY_UNPUBLISHED',
      'reason', 'This activity is not published for participants.',
      'serverNow', v_now
    );
  END IF;

  v_remaining_ms := public.fn_compute_event_remaining_ms(v_event, v_team, v_now);
  v_avail := public.fn_compute_activity_availability(v_act, v_event, v_team_id, v_now);

  SELECT *
  INTO v_tas
  FROM public.team_activity_states tas
  WHERE tas.event_id = v_act.event_id
    AND tas.team_id = v_team_id
    AND tas.activity_id = v_act.id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', so.id,
      'bucketKind', so.bucket_kind,
      'originalFilename', so.original_filename,
      'verifiedMime', so.verified_mime,
      'fileExtension', so.file_extension,
      'byteSize', so.byte_size,
      'createdAt', so.created_at
    ) ORDER BY so.created_at ASC
  ), '[]'::jsonb)
  INTO v_assets
  FROM public.storage_objects so
  WHERE so.event_id = v_act.event_id
    AND so.activity_id = v_act.id
    AND so.bucket_kind = 'event_task_assets'
    AND so.retention_status = 'active';

  FOR v_sub IN
    SELECT s.*
    FROM public.activity_submissions s
    WHERE s.event_id = v_act.event_id
      AND s.activity_id = v_act.id
      AND s.team_id = v_team_id
    ORDER BY s.version_number DESC
  LOOP
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'id', f.id,
        'bucketKind', f.bucket_kind,
        'originalFilename', f.original_filename,
        'verifiedMime', f.verified_mime,
        'fileExtension', f.file_extension,
        'byteSize', f.byte_size,
        'createdAt', f.created_at
      ) ORDER BY f.created_at ASC
    ), '[]'::jsonb)
    INTO v_sub_files
    FROM public.storage_objects f
    WHERE f.id = ANY(v_sub.attached_file_ids)
      AND f.team_id = v_team_id
      AND f.retention_status = 'active';

    v_subs := v_subs || jsonb_build_array(
      jsonb_build_object(
        'id', v_sub.id,
        'versionNumber', v_sub.version_number,
        'isLatest', v_sub.is_latest,
        'status', v_sub.status,
        'responseData', v_sub.response_data,
        'externalLinks', v_sub.external_links,
        'files', v_sub_files,
        'isResultReleased', v_sub.is_result_released,
        'autoScore', CASE WHEN v_sub.is_result_released THEN v_sub.auto_score ELSE NULL END,
        'manualScore', CASE WHEN v_sub.is_result_released THEN v_sub.manual_score ELSE NULL END,
        'awardedScore', CASE WHEN v_sub.is_result_released THEN v_sub.awarded_score ELSE NULL END,
        'rubricScores', CASE WHEN v_sub.is_result_released THEN v_sub.rubric_scores ELSE '{}'::jsonb END,
        'reviewerComments', CASE WHEN v_sub.is_result_released THEN v_sub.reviewer_comments ELSE NULL END,
        'evaluatedAt', CASE WHEN v_sub.is_result_released THEN v_sub.evaluated_at ELSE NULL END,
        'releasedAt', v_sub.released_at,
        'submittedAt', v_sub.submitted_at,
        'updatedAt', v_sub.updated_at
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'authorized', true,
    'errorCode', NULL,
    'reason', NULL,
    'serverNow', v_now,
    'team', jsonb_build_object(
      'id', v_team.id,
      'name', v_team.name,
      'status', v_team.status,
      'memberRole', v_member_role
    ),
    'event', jsonb_build_object(
      'id', v_event.id,
      'slug', v_event.slug,
      'title', v_event.title,
      'status', v_event.status,
      'timerMode', v_event.timer_mode,
      'remainingMs', v_remaining_ms
    ),
    'activity', jsonb_build_object(
      'id', v_act.id,
      'eventId', v_act.event_id,
      'code', v_act.code,
      'title', v_act.title,
      'description', v_act.description,
      'instructionsMarkdown', v_act.instructions_markdown,
      'activityType', v_act.activity_type,
      'customTypeKey', v_act.custom_type_key,
      'displayOrder', v_act.display_order,
      'availabilityMode', v_act.availability_mode,
      'availabilityStatus', v_avail ->> 'status',
      'availabilityReason', v_avail ->> 'reason',
      'startsAt', v_act.starts_at,
      'endsAt', v_act.ends_at,
      'prerequisiteActivityIds', to_jsonb(COALESCE(v_act.prerequisite_activity_ids, ARRAY[]::uuid[])),
      'linkedLevelId', v_act.linked_level_id,
      'maxScore', v_act.max_score,
      'evaluationMode', v_act.evaluation_mode,
      'allowResubmission', v_act.allow_resubmission,
      'maxSubmissions', v_act.max_submissions,
      'submissionConfig', v_act.submission_config,
      'evaluationConfig', public.fn_sanitize_activity_eval_config_for_team(v_act.evaluation_config),
      'rubricConfig', v_act.rubric_config
    ),
    'taskAssets', v_assets,
    'teamState', jsonb_build_object(
      'currentStatus', COALESCE(v_tas.current_status, 'not_started'::public.activity_submission_status),
      'submissionCount', COALESCE(v_tas.submission_count, 0),
      'bestAwardedPoints', COALESCE(v_tas.best_awarded_points, 0.00),
      'lastSubmittedAt', v_tas.last_submitted_at
    ),
    'submissions', v_subs
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_team_activity_detail(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_team_activity_detail(uuid, uuid) TO authenticated;

-- Upgrade rpc_save_or_submit_activity with min_team_size guard + spot auto-grading & immediate score release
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

  -- Instant deterministic auto-evaluation & spot score release when answer key exists in evaluation_config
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
-- 4. Public Events Catalog, Team Creation & 4-5 Member Join RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_list_public_events()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_events jsonb := '[]'::jsonb;
BEGIN
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', e.id,
      'slug', e.slug,
      'title', e.title,
      'description', e.description,
      'eventType', e.event_type,
      'status', e.status,
      'leaderboardVisibility', e.leaderboard_visibility,
      'minTeamSize', e.min_team_size,
      'maxTeamSize', e.max_team_size,
      'peerVotingOpen', e.peer_voting_open,
      'scheduledStartAt', e.scheduled_start_at,
      'scheduledEndAt', e.scheduled_end_at,
      'organizationName', o.name,
      'teamCount', (SELECT COUNT(*)::int FROM public.teams t WHERE t.event_id = e.id),
      'myTeamId', (
        SELECT tm.team_id
        FROM public.team_members tm
        WHERE v_user_id IS NOT NULL AND tm.event_id = e.id AND tm.user_id = v_user_id AND tm.status = 'active'
        LIMIT 1
      ),
      'myTeamName', (
        SELECT t.name
        FROM public.team_members tm
        JOIN public.teams t ON t.id = tm.team_id
        WHERE v_user_id IS NOT NULL AND tm.event_id = e.id AND tm.user_id = v_user_id AND tm.status = 'active'
        LIMIT 1
      )
    ) ORDER BY (e.status = 'live') DESC, (e.status = 'published') DESC, e.created_at DESC
  ), '[]'::jsonb)
  INTO v_events
  FROM public.events e
  JOIN public.organizations o ON o.id = e.organization_id
  WHERE e.visibility = 'public_listed'
    AND e.status <> 'draft'
    AND e.status <> 'archived';

  RETURN jsonb_build_object('events', v_events);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_list_public_events() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_list_public_events() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_create_team_with_join_code(
  p_event_slug text,
  p_team_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_event public.events;
  v_team_id uuid;
  v_clean_name text := btrim(COALESCE(p_team_name, ''));
  v_join_code text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required to create a team' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_name) < 2 OR char_length(v_clean_name) > 80 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: team name must be 2 to 80 characters' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE slug = btrim(COALESCE(p_event_slug, ''));
  IF v_event.id IS NULL OR v_event.status NOT IN ('published', 'live') THEN
    RAISE EXCEPTION 'EVENT_NOT_OPEN: team registration is closed for this event' USING ERRCODE = 'P0001';
  END IF;

  IF public.my_active_team_id(v_event.id) IS NOT NULL THEN
    RAISE EXCEPTION 'ALREADY_IN_TEAM: you are already registered in a team for this event' USING ERRCODE = 'P0001';
  END IF;

  v_join_code := upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  BEGIN
    INSERT INTO public.teams (event_id, name, status, created_by)
    VALUES (
      v_event.id,
      v_clean_name,
      CASE WHEN v_event.status = 'live' THEN 'active'::public.team_status ELSE 'registered'::public.team_status END,
      v_user_id
    )
    RETURNING id INTO v_team_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'TEAM_NAME_TAKEN: a team with that name already exists in this event' USING ERRCODE = 'P0001';
  END;

  INSERT INTO public.team_secrets (team_id, event_id, join_code_hash)
  VALUES (v_team_id, v_event.id, extensions.crypt(v_join_code, extensions.gen_salt('bf')));

  INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status)
  VALUES (v_event.id, v_team_id, v_user_id, 'captain', 'active');

  PERFORM public.fn_recalculate_team_individual_scores(v_event.id, v_team_id);

  RETURN jsonb_build_object(
    'eventId', v_event.id,
    'teamId', v_team_id,
    'teamName', v_clean_name,
    'joinCode', v_join_code,
    'minTeamSize', v_event.min_team_size,
    'maxTeamSize', v_event.max_team_size
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_create_team_with_join_code(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_create_team_with_join_code(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_join_team_with_code(
  p_event_slug text,
  p_team_name text,
  p_join_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_event public.events;
  v_team public.teams;
  v_secret public.team_secrets;
  v_member_cnt int := 0;
  v_fail_cnt int := 0;
  v_clean_code text := upper(btrim(COALESCE(p_join_code, '')));
  v_norm_name text := lower(btrim(regexp_replace(COALESCE(p_team_name, ''), '\s+', ' ', 'g')));
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required to join a team' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE slug = btrim(COALESCE(p_event_slug, ''));
  IF v_event.id IS NULL OR v_event.status NOT IN ('published', 'live') THEN
    RAISE EXCEPTION 'EVENT_NOT_OPEN: team joining is not open' USING ERRCODE = 'P0001';
  END IF;

  IF public.my_active_team_id(v_event.id) IS NOT NULL THEN
    RAISE EXCEPTION 'ALREADY_IN_TEAM: you already belong to an active team in this event' USING ERRCODE = 'P0001';
  END IF;

  SELECT COUNT(*)::int INTO v_fail_cnt
  FROM public.team_join_attempts tja
  WHERE tja.event_id = v_event.id
    AND tja.user_id = v_user_id
    AND tja.succeeded = false
    AND tja.attempted_at > (pg_catalog.now() - interval '10 minutes');

  IF v_fail_cnt >= 10 THEN
    RAISE EXCEPTION 'RATE_LIMITED: too many invalid join code attempts; wait a few minutes' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_team
  FROM public.teams t
  WHERE t.event_id = v_event.id AND t.normalized_name = v_norm_name
  FOR UPDATE;

  IF v_team.id IS NULL THEN
    INSERT INTO public.team_join_attempts (event_id, user_id, succeeded) VALUES (v_event.id, v_user_id, false);
    RAISE EXCEPTION 'NOT_FOUND: team name not found in this event' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_secret FROM public.team_secrets WHERE team_id = v_team.id AND event_id = v_event.id;
  IF v_secret.join_code_hash IS NULL OR extensions.crypt(v_clean_code, v_secret.join_code_hash) <> v_secret.join_code_hash THEN
    INSERT INTO public.team_join_attempts (event_id, user_id, succeeded) VALUES (v_event.id, v_user_id, false);
    RAISE EXCEPTION 'FORBIDDEN: invalid team join code' USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*)::int INTO v_member_cnt
  FROM public.team_members tm
  WHERE tm.event_id = v_event.id AND tm.team_id = v_team.id AND tm.status = 'active';

  IF v_member_cnt >= v_event.max_team_size THEN
    RAISE EXCEPTION 'TEAM_FULL: team has reached maximum size of % members', v_event.max_team_size USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.team_join_attempts (event_id, user_id, succeeded) VALUES (v_event.id, v_user_id, true);
  INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status)
  VALUES (v_event.id, v_team.id, v_user_id, 'member', 'active');

  PERFORM public.fn_recalculate_team_individual_scores(v_event.id, v_team.id);

  RETURN jsonb_build_object(
    'joined', true,
    'eventId', v_event.id,
    'teamId', v_team.id,
    'teamName', v_team.name,
    'memberCount', v_member_cnt + 1,
    'minTeamSize', v_event.min_team_size,
    'maxTeamSize', v_event.max_team_size
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_join_team_with_code(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_join_team_with_code(text, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Centered Order-Wise Team Peer Voting, Profile History & Dual Leaderboard
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_complete_team_event(
  p_event_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_team_id uuid;
  v_event public.events;
  v_team public.teams;
  v_now timestamptz := pg_catalog.now();
  v_elapsed_ms bigint := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  v_team_id := public.my_active_team_id(p_event_id);
  IF v_team_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: active team membership required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id;
  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id AND event_id = p_event_id FOR UPDATE;

  IF v_event.actual_start_at IS NOT NULL THEN
    v_elapsed_ms := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - v_event.actual_start_at)) * 1000)::bigint - v_event.accumulated_pause_ms);
  END IF;

  UPDATE public.teams
  SET
    completed_at = COALESCE(completed_at, v_now),
    completion_elapsed_ms = COALESCE(completion_elapsed_ms, v_elapsed_ms)
  WHERE id = v_team_id;

  PERFORM public.fn_recalculate_team_individual_scores(p_event_id, v_team_id);

  RETURN jsonb_build_object(
    'completed', true,
    'teamId', v_team_id,
    'completedAt', COALESCE(v_team.completed_at, v_now)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_complete_team_event(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_complete_team_event(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_get_team_voting_state(
  p_event_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_event_id uuid := p_event_id;
  v_team_id uuid;
  v_event public.events;
  v_team public.teams;
  v_team_score numeric(12, 2) := 0.00;
  v_has_submissions boolean := false;
  v_voting_open boolean := false;
  v_members jsonb := '[]'::jsonb;
  v_order int := 0;
  v_m record;
  v_my_vote record;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF v_event_id IS NULL THEN
    SELECT tm.event_id, tm.team_id
    INTO v_event_id, v_team_id
    FROM public.team_members tm
    JOIN public.events e ON e.id = tm.event_id
    WHERE tm.user_id = v_user_id AND tm.status = 'active'
    ORDER BY (e.status = 'live') DESC, tm.joined_at DESC
    LIMIT 1;
  ELSE
    v_team_id := public.my_active_team_id(v_event_id);
  END IF;

  IF v_event_id IS NULL OR v_team_id IS NULL THEN
    RETURN jsonb_build_object('authorized', false, 'reason', 'No active team registration found for voting.', 'members', '[]'::jsonb);
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = v_event_id;
  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id;

  SELECT COALESCE(s.effective_score, 0.00)
  INTO v_team_score
  FROM public.team_score_snapshots s
  WHERE s.event_id = v_event_id AND s.team_id = v_team_id;

  SELECT (
    EXISTS (SELECT 1 FROM public.submissions s WHERE s.event_id = v_event_id AND s.team_id = v_team_id)
    OR EXISTS (SELECT 1 FROM public.activity_submissions a WHERE a.event_id = v_event_id AND a.team_id = v_team_id AND a.status <> 'in_progress')
  ) INTO v_has_submissions;

  v_voting_open := (
    v_event.peer_voting_open = true
    OR v_event.status = 'closed'
    OR v_team.completed_at IS NOT NULL
    OR v_has_submissions = true
  );

  FOR v_m IN
    SELECT
      tm.user_id,
      tm.member_role,
      tm.joined_at,
      p.display_name,
      p.email,
      p.roll_number,
      COALESCE(ies.peer_rating_avg, 3.000) AS peer_rating_avg,
      COALESCE(ies.peer_multiplier, 1.0000) AS peer_multiplier,
      COALESCE(ies.individual_score, v_team_score) AS individual_score,
      COALESCE(ies.votes_received_count, 0) AS votes_received_count,
      COALESCE(ies.votes_cast_count, 0) AS votes_cast_count
    FROM public.team_members tm
    JOIN public.profiles p ON p.id = tm.user_id
    LEFT JOIN public.individual_event_scores ies
      ON ies.event_id = tm.event_id AND ies.user_id = tm.user_id
    WHERE tm.event_id = v_event_id
      AND tm.team_id = v_team_id
      AND tm.status = 'active'
    ORDER BY tm.joined_at ASC, p.display_name ASC, tm.user_id ASC
  LOOP
    v_order := v_order + 1;

    SELECT rating, comment
    INTO v_my_vote
    FROM public.team_peer_votes pv
    WHERE pv.event_id = v_event_id
      AND pv.team_id = v_team_id
      AND pv.voter_user_id = v_user_id
      AND pv.recipient_user_id = v_m.user_id;

    v_members := v_members || jsonb_build_array(
      jsonb_build_object(
        'orderIndex', v_order,
        'userId', v_m.user_id,
        'displayName', v_m.display_name,
        'email', v_m.email,
        'rollNumber', v_m.roll_number,
        'memberRole', v_m.member_role,
        'isSelf', (v_m.user_id = v_user_id),
        'myVoteRating', v_my_vote.rating,
        'myVoteComment', COALESCE(v_my_vote.comment, ''),
        'peerRatingAvg', v_m.peer_rating_avg,
        'peerMultiplier', v_m.peer_multiplier,
        'individualScore', v_m.individual_score,
        'votesReceivedCount', v_m.votes_received_count,
        'votesCastCount', v_m.votes_cast_count
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'authorized', true,
    'votingOpen', v_voting_open,
    'teamCompleted', (v_team.completed_at IS NOT NULL),
    'hasSubmissions', v_has_submissions,
    'event', jsonb_build_object(
      'id', v_event.id,
      'slug', v_event.slug,
      'title', v_event.title,
      'status', v_event.status,
      'peerVotingOpen', v_event.peer_voting_open,
      'minTeamSize', v_event.min_team_size,
      'maxTeamSize', v_event.max_team_size
    ),
    'team', jsonb_build_object(
      'id', v_team.id,
      'name', v_team.name,
      'effectiveScore', v_team_score,
      'completedAt', v_team.completed_at
    ),
    'members', v_members
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_team_voting_state(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_team_voting_state(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_submit_peer_votes(
  p_event_id uuid,
  p_votes jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_team_id uuid;
  v_event public.events;
  v_team public.teams;
  v_has_submissions boolean := false;
  v_v jsonb;
  v_recipient uuid;
  v_rating int;
  v_comment text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_votes IS NULL OR jsonb_typeof(p_votes) <> 'array' OR jsonb_array_length(p_votes) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: at least one teammate rating must be submitted' USING ERRCODE = 'P0001';
  END IF;

  v_team_id := public.my_active_team_id(p_event_id);
  IF v_team_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: active team membership required to vote' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR SHARE;
  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id AND event_id = p_event_id FOR UPDATE;

  SELECT (
    EXISTS (SELECT 1 FROM public.submissions s WHERE s.event_id = p_event_id AND s.team_id = v_team_id)
    OR EXISTS (SELECT 1 FROM public.activity_submissions a WHERE a.event_id = p_event_id AND a.team_id = v_team_id AND a.status <> 'in_progress')
  ) INTO v_has_submissions;

  IF NOT (v_event.peer_voting_open OR v_event.status = 'closed' OR v_team.completed_at IS NOT NULL OR v_has_submissions) THEN
    RAISE EXCEPTION 'VOTING_LOCKED: peer voting opens once team work is submitted/completed or opened by organizers'
      USING ERRCODE = '42501';
  END IF;

  FOR v_v IN SELECT elem FROM jsonb_array_elements(p_votes) AS elem
  LOOP
    v_recipient := (v_v ->> 'recipientUserId')::uuid;
    v_rating := (v_v ->> 'rating')::int;
    v_comment := btrim(COALESCE(v_v ->> 'comment', ''));

    IF v_recipient = v_user_id THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: cannot cast a peer vote for yourself' USING ERRCODE = 'P0001';
    END IF;

    IF v_rating < 1 OR v_rating > 5 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: star rating must be between 1 and 5' USING ERRCODE = 'P0001';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.team_members tm
      WHERE tm.event_id = p_event_id
        AND tm.team_id = v_team_id
        AND tm.user_id = v_recipient
        AND tm.status = 'active'
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: recipient is not an active member of your team' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.team_peer_votes (
      event_id, team_id, voter_user_id, recipient_user_id, rating, comment
    )
    VALUES (
      p_event_id, v_team_id, v_user_id, v_recipient, v_rating, left(v_comment, 500)
    )
    ON CONFLICT (event_id, team_id, voter_user_id, recipient_user_id)
    DO UPDATE SET
      rating = EXCLUDED.rating,
      comment = EXCLUDED.comment,
      updated_at = pg_catalog.now();
  END LOOP;

  PERFORM public.fn_recalculate_team_individual_scores(p_event_id, v_team_id);

  RETURN public.rpc_get_team_voting_state(p_event_id);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_submit_peer_votes(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_submit_peer_votes(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_get_student_profile()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_prof public.profiles;
  v_history jsonb := '[]'::jsonb;
  v_avg_mult numeric := 1.0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = v_user_id;

  SELECT COALESCE(AVG(ies.peer_multiplier), 1.0)
  INTO v_avg_mult
  FROM public.individual_event_scores ies
  WHERE ies.user_id = v_user_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'eventId', e.id,
      'eventSlug', e.slug,
      'eventTitle', e.title,
      'eventStatus', e.status,
      'teamId', t.id,
      'teamName', t.name,
      'teamStatus', t.status,
      'memberRole', tm.member_role,
      'joinedAt', tm.joined_at,
      'memberCount', (
        SELECT COUNT(*)::int FROM public.team_members tm_c
        WHERE tm_c.event_id = e.id AND tm_c.team_id = t.id AND tm_c.status = 'active'
      ),
      'teamScore', COALESCE(snap.effective_score, 0.00),
      'peerRatingAvg', COALESCE(ies.peer_rating_avg, 3.000),
      'peerMultiplier', COALESCE(ies.peer_multiplier, 1.0000),
      'individualScore', COALESCE(ies.individual_score, COALESCE(snap.effective_score, 0.00)),
      'votesReceivedCount', COALESCE(ies.votes_received_count, 0),
      'teammates', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'displayName', p2.display_name,
            'email', p2.email,
            'memberRole', tm2.member_role
          ) ORDER BY tm2.joined_at ASC, p2.display_name ASC
        )
        FROM public.team_members tm2
        JOIN public.profiles p2 ON p2.id = tm2.user_id
        WHERE tm2.event_id = e.id AND tm2.team_id = t.id AND tm2.status = 'active'
      ), '[]'::jsonb)
    ) ORDER BY tm.joined_at DESC
  ), '[]'::jsonb)
  INTO v_history
  FROM public.team_members tm
  JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
  JOIN public.events e ON e.id = tm.event_id
  LEFT JOIN public.team_score_snapshots snap ON snap.team_id = t.id AND snap.event_id = e.id
  LEFT JOIN public.individual_event_scores ies ON ies.event_id = e.id AND ies.user_id = v_user_id
  WHERE tm.user_id = v_user_id AND tm.status = 'active';

  RETURN jsonb_build_object(
    'profile', jsonb_build_object(
      'userId', v_prof.id,
      'displayName', v_prof.display_name,
      'email', v_prof.email,
      'rollNumber', v_prof.roll_number,
      'careerIndividualScore', COALESCE(v_prof.career_individual_score, 0.00),
      'eventsParticipatedCount', COALESCE(v_prof.events_participated_count, 0),
      'averagePeerMultiplier', ROUND(v_avg_mult, 4)
    ),
    'teamHistory', v_history
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_student_profile() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_student_profile() TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_get_event_leaderboard(
  p_event_slug text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_event public.events;
  v_is_staff boolean := false;
  v_is_participant boolean := false;
  v_teams jsonb := '[]'::jsonb;
  v_individuals jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO v_event FROM public.events WHERE slug = btrim(COALESCE(p_event_slug, ''));
  IF v_event.id IS NULL OR v_event.status = 'draft' THEN
    RETURN jsonb_build_object('authorized', false, 'reason', 'Leaderboard event not found.');
  END IF;

  IF v_user_id IS NOT NULL THEN
    v_is_staff := public.has_event_role(v_event.id, ARRAY['event_admin','grader','proctor','viewer']::public.event_staff_role[]);
    v_is_participant := (public.my_active_team_id(v_event.id) IS NOT NULL);
  END IF;

  IF NOT v_is_staff THEN
    IF v_event.leaderboard_visibility = 'admins_only' THEN
      RETURN jsonb_build_object('authorized', false, 'reason', 'Leaderboard is restricted to event organizers.');
    END IF;
    IF v_event.leaderboard_visibility = 'participants_only' AND NOT v_is_participant THEN
      RETURN jsonb_build_object('authorized', false, 'reason', 'Sign in with an enrolled event team account to view standings.');
    END IF;
  END IF;

  SELECT COALESCE(jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_teams
  FROM (
    SELECT jsonb_build_object(
      'rank', ROW_NUMBER() OVER (
        ORDER BY COALESCE(s.effective_score, 0.00) DESC,
                 COALESCE(s.solved_count, 0) DESC,
                 s.last_scoring_elapsed_ms ASC NULLS LAST,
                 t.name ASC
      ),
      'teamId', t.id,
      'teamName', t.name,
      'teamStatus', t.status,
      'memberCount', (
        SELECT COUNT(*)::int FROM public.team_members tm
        WHERE tm.event_id = v_event.id AND tm.team_id = t.id AND tm.status = 'active'
      ),
      'effectiveScore', COALESCE(s.effective_score, 0.00),
      'solvedCount', COALESCE(s.solved_count, 0),
      'levelsCompletedCount', COALESCE(s.levels_completed_count, 0),
      'completedAt', t.completed_at,
      'lastScoringElapsedMs', s.last_scoring_elapsed_ms
    ) AS row_obj
    FROM public.teams t
    LEFT JOIN public.team_score_snapshots s ON s.team_id = t.id AND s.event_id = t.event_id
    WHERE t.event_id = v_event.id
      AND (v_event.show_disqualified_on_board OR t.status <> 'disqualified')
  ) q_t;

  SELECT COALESCE(jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_individuals
  FROM (
    SELECT jsonb_build_object(
      'rank', ROW_NUMBER() OVER (
        ORDER BY COALESCE(ies.individual_score, COALESCE(s.effective_score, 0.00)) DESC,
                 COALESCE(ies.peer_rating_avg, 3.000) DESC,
                 COALESCE(p.career_individual_score, 0.00) DESC,
                 p.display_name ASC
      ),
      'userId', p.id,
      'displayName', p.display_name,
      'email', p.email,
      'rollNumber', p.roll_number,
      'teamId', t.id,
      'teamName', t.name,
      'teamScore', COALESCE(s.effective_score, 0.00),
      'peerRatingAvg', COALESCE(ies.peer_rating_avg, 3.000),
      'peerMultiplier', COALESCE(ies.peer_multiplier, 1.0000),
      'individualScore', COALESCE(ies.individual_score, COALESCE(s.effective_score, 0.00)),
      'careerIndividualScore', COALESCE(p.career_individual_score, 0.00),
      'votesReceivedCount', COALESCE(ies.votes_received_count, 0)
    ) AS row_obj
    FROM public.team_members tm
    JOIN public.profiles p ON p.id = tm.user_id
    JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
    LEFT JOIN public.team_score_snapshots s ON s.team_id = t.id AND s.event_id = t.event_id
    LEFT JOIN public.individual_event_scores ies ON ies.event_id = v_event.id AND ies.user_id = p.id
    WHERE tm.event_id = v_event.id
      AND tm.status = 'active'
      AND (v_event.show_disqualified_on_board OR t.status <> 'disqualified')
  ) q_i;

  RETURN jsonb_build_object(
    'authorized', true,
    'event', jsonb_build_object(
      'id', v_event.id,
      'slug', v_event.slug,
      'title', v_event.title,
      'status', v_event.status,
      'minTeamSize', v_event.min_team_size,
      'maxTeamSize', v_event.max_team_size,
      'peerVotingOpen', v_event.peer_voting_open
    ),
    'teamStandings', v_teams,
    'individualStandings', v_individuals
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_event_leaderboard(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_event_leaderboard(text) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. Admin Event Creation & Command Center Controls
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

    INSERT INTO public.events (
      organization_id, slug, title, description, event_type,
      status, visibility, leaderboard_visibility, registration_mode,
      min_team_size, max_team_size, timer_mode, progression_mode, peer_voting_open, created_by
    )
    VALUES (
      v_org_id,
      v_slug,
      v_title,
      COALESCE(p_event_data ->> 'description', ''),
      COALESCE(NULLIF(p_event_data ->> 'eventType', '')::public.event_type, 'mixed'::public.event_type),
      'draft'::public.event_status,
      'public_listed',
      COALESCE(NULLIF(p_event_data ->> 'leaderboardVisibility', '')::public.leaderboard_visibility, 'public'::public.leaderboard_visibility),
      'open_join_code',
      v_min_size,
      v_max_size,
      'global_window',
      'linear',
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

    UPDATE public.events
    SET
      title = CASE WHEN char_length(v_title) >= 3 THEN v_title ELSE title END,
      description = COALESCE(NULLIF(p_event_data ->> 'description', ''), description),
      min_team_size = CASE WHEN p_event_data ? 'minTeamSize' THEN v_min_size ELSE min_team_size END,
      max_team_size = CASE WHEN p_event_data ? 'maxTeamSize' THEN GREATEST(CASE WHEN p_event_data ? 'minTeamSize' THEN v_min_size ELSE min_team_size END, v_max_size) ELSE max_team_size END,
      peer_voting_open = CASE WHEN p_event_data ? 'peerVotingOpen' THEN COALESCE(v_voting_open, false) ELSE peer_voting_open END,
      leaderboard_visibility = CASE WHEN p_event_data ? 'leaderboardVisibility' THEN (p_event_data ->> 'leaderboardVisibility')::public.leaderboard_visibility ELSE leaderboard_visibility END,
      status = CASE WHEN v_new_status IS NOT NULL AND v_new_status <> v_evt.status::text THEN v_new_status::public.event_status ELSE status END
    WHERE id = p_event_id;

    SELECT * INTO v_evt FROM public.events WHERE id = p_event_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_evt.id,
    'slug', v_evt.slug,
    'title', v_evt.title,
    'status', v_evt.status,
    'minTeamSize', v_evt.min_team_size,
    'maxTeamSize', v_evt.max_team_size,
    'peerVotingOpen', v_evt.peer_voting_open,
    'leaderboardVisibility', v_evt.leaderboard_visibility
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_create_or_update_event(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_create_or_update_event(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_get_event_overview(
  p_event_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_evt public.events;
  v_teams jsonb := '[]'::jsonb;
  v_students jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin','grader','proctor','viewer']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event staff authorization required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_evt FROM public.events WHERE id = p_event_id;
  IF v_evt.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: event unavailable' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'teamId', t.id,
      'teamName', t.name,
      'status', t.status,
      'memberCount', (
        SELECT COUNT(*)::int FROM public.team_members tm
        WHERE tm.event_id = p_event_id AND tm.team_id = t.id AND tm.status = 'active'
      ),
      'effectiveScore', COALESCE(snap.effective_score, 0.00),
      'completedAt', t.completed_at,
      'votesCastCount', (
        SELECT COUNT(*)::int FROM public.team_peer_votes pv
        WHERE pv.event_id = p_event_id AND pv.team_id = t.id
      )
    ) ORDER BY COALESCE(snap.effective_score, 0.00) DESC, t.name ASC
  ), '[]'::jsonb)
  INTO v_teams
  FROM public.teams t
  LEFT JOIN public.team_score_snapshots snap ON snap.team_id = t.id AND snap.event_id = t.event_id
  WHERE t.event_id = p_event_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'userId', p.id,
      'displayName', p.display_name,
      'email', p.email,
      'rollNumber', p.roll_number,
      'careerIndividualScore', p.career_individual_score,
      'eventsParticipatedCount', p.events_participated_count
    ) ORDER BY p.career_individual_score DESC, p.email ASC
  ), '[]'::jsonb)
  INTO v_students
  FROM public.profiles p
  WHERE p.email ~* '@sritcbe\.ac\.in$';

  RETURN jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_evt.id,
      'slug', v_evt.slug,
      'title', v_evt.title,
      'description', v_evt.description,
      'status', v_evt.status,
      'leaderboardVisibility', v_evt.leaderboard_visibility,
      'minTeamSize', v_evt.min_team_size,
      'maxTeamSize', v_evt.max_team_size,
      'peerVotingOpen', v_evt.peer_voting_open
    ),
    'teams', v_teams,
    'campusRoster', v_students
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_get_event_overview(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_get_event_overview(uuid) TO authenticated;
