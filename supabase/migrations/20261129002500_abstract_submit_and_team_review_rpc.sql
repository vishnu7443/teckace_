-- ============================================================================
-- TEKACE Event Engine — Abstract Submission Progression & Team Answer Review
-- 1. Upgrades rpc_complete_team_event to cleanly finalize attempted levels &
--    persist team completion even when some answers were incorrect.
-- 2. Adds rpc_advance_blind_level so multi-level blind assessments advance
--    once every required challenge in a level has been submitted.
-- 3. Adds rpc_get_team_review_summary returning full Correct / Incorrect /
--    Submitted / Official Expected Answer breakdown ONLY after team completion
--    or event closure (zero mid-event spoiler leakage).
-- 4. Appends reviewUnlocked flag to rpc_get_team_submissions_overview.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.fn_format_challenge_submitted_summary(
  p_question_type public.question_type,
  p_options_json jsonb,
  p_payload jsonb
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_selected_id text;
  v_labels text;
BEGIN
  IF p_payload IS NULL THEN
    RETURN NULL;
  END IF;

  CASE p_question_type
    WHEN 'numeric' THEN
      RETURN NULLIF(p_payload ->> 'value', '');
    WHEN 'text', 'code_output' THEN
      RETURN COALESCE(NULLIF(p_payload ->> 'text', ''), NULLIF(p_payload ->> 'output', ''));
    WHEN 'code_correction' THEN
      RETURN COALESCE(NULLIF(p_payload ->> 'code', ''), NULLIF(p_payload ->> 'text', ''));
    WHEN 'long_form' THEN
      RETURN COALESCE(NULLIF(p_payload ->> 'text', ''), NULLIF(p_payload ->> 'response', ''));
    WHEN 'final_password' THEN
      IF NULLIF(p_payload ->> 'password', '') IS NOT NULL THEN
        RETURN '•••• (Passphrase Submitted)';
      END IF;
      RETURN NULL;
    WHEN 'multiple_choice' THEN
      v_selected_id := NULLIF(p_payload ->> 'selectedOptionId', '');
      IF v_selected_id IS NULL THEN
        RETURN NULL;
      END IF;
      IF p_options_json IS NOT NULL AND jsonb_typeof(p_options_json) = 'array' THEN
        SELECT o ->> 'label'
        INTO v_labels
        FROM jsonb_array_elements(p_options_json) AS o
        WHERE o ->> 'id' = v_selected_id
        LIMIT 1;
        IF v_labels IS NOT NULL THEN
          RETURN v_labels;
        END IF;
      END IF;
      RETURN v_selected_id;
    WHEN 'multi_select' THEN
      IF p_payload ? 'selectedOptionIds' AND jsonb_typeof(p_payload -> 'selectedOptionIds') = 'array' THEN
        SELECT pg_catalog.string_agg(
          COALESCE(
            (
              SELECT o ->> 'label'
              FROM jsonb_array_elements(COALESCE(p_options_json, '[]'::jsonb)) AS o
              WHERE o ->> 'id' = sel_id
              LIMIT 1
            ),
            sel_id
          ),
          ', '
        )
        INTO v_labels
        FROM jsonb_array_elements_text(p_payload -> 'selectedOptionIds') AS sel_id;
        RETURN NULLIF(v_labels, '');
      END IF;
      RETURN NULL;
    ELSE
      RETURN NULL;
  END CASE;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_format_challenge_submitted_summary(public.question_type, jsonb, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_format_challenge_expected_summary(
  p_question_type public.question_type,
  p_evaluation_mode public.evaluation_mode,
  p_options_json jsonb,
  p_validation_config jsonb
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_labels text;
BEGIN
  IF p_evaluation_mode = 'manual' THEN
    RETURN 'Evaluated manually by organizer rubric';
  END IF;

  IF p_validation_config IS NULL THEN
    RETURN 'Configured on grading server';
  END IF;

  CASE p_question_type
    WHEN 'numeric' THEN
      RETURN NULLIF(p_validation_config ->> 'expected', '');
    WHEN 'text', 'code_output' THEN
      IF p_validation_config ? 'acceptedAnswers'
         AND jsonb_typeof(p_validation_config -> 'acceptedAnswers') = 'array' THEN
        SELECT pg_catalog.string_agg(val, ' / ')
        INTO v_labels
        FROM jsonb_array_elements_text(p_validation_config -> 'acceptedAnswers') AS val;
        IF NULLIF(v_labels, '') IS NOT NULL THEN
          RETURN v_labels;
        END IF;
      END IF;
      IF p_validation_config ? 'requiredKeywords'
         AND jsonb_typeof(p_validation_config -> 'requiredKeywords') = 'array' THEN
        SELECT pg_catalog.string_agg(val, ', ')
        INTO v_labels
        FROM jsonb_array_elements_text(p_validation_config -> 'requiredKeywords') AS val;
        IF NULLIF(v_labels, '') IS NOT NULL THEN
          RETURN 'Keywords: ' || v_labels;
        END IF;
      END IF;
      RETURN NULLIF(p_validation_config ->> 'expected', '');
    WHEN 'code_correction' THEN
      IF NULLIF(p_validation_config ->> 'expectedCode', '') IS NOT NULL THEN
        RETURN p_validation_config ->> 'expectedCode';
      END IF;
      IF p_validation_config ? 'acceptedCodes'
         AND jsonb_typeof(p_validation_config -> 'acceptedCodes') = 'array' THEN
        SELECT val
        INTO v_labels
        FROM jsonb_array_elements_text(p_validation_config -> 'acceptedCodes') AS val
        LIMIT 1;
        RETURN v_labels;
      END IF;
      RETURN NULL;
    WHEN 'multiple_choice' THEN
      v_labels := NULLIF(p_validation_config ->> 'correctOptionId', '');
      IF v_labels IS NOT NULL AND p_options_json IS NOT NULL AND jsonb_typeof(p_options_json) = 'array' THEN
        RETURN COALESCE(
          (
            SELECT o ->> 'label'
            FROM jsonb_array_elements(p_options_json) AS o
            WHERE o ->> 'id' = v_labels
            LIMIT 1
          ),
          v_labels
        );
      END IF;
      RETURN v_labels;
    WHEN 'multi_select' THEN
      IF p_validation_config ? 'correctOptionIds'
         AND jsonb_typeof(p_validation_config -> 'correctOptionIds') = 'array' THEN
        SELECT pg_catalog.string_agg(
          COALESCE(
            (
              SELECT o ->> 'label'
              FROM jsonb_array_elements(COALESCE(p_options_json, '[]'::jsonb)) AS o
              WHERE o ->> 'id' = cid
              LIMIT 1
            ),
            cid
          ),
          ', '
        )
        INTO v_labels
        FROM jsonb_array_elements_text(p_validation_config -> 'correctOptionIds') AS cid;
        RETURN NULLIF(v_labels, '');
      END IF;
      RETURN NULL;
    WHEN 'final_password' THEN
      RETURN COALESCE(NULLIF(p_validation_config ->> 'expectedPassword', ''), 'Verified team passphrase');
    ELSE
      RETURN NULL;
  END CASE;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_format_challenge_expected_summary(public.question_type, public.evaluation_mode, jsonb, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_advance_blind_level(
  p_event_id uuid,
  p_level_id uuid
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
  v_level public.levels;
  v_tls public.team_level_states;
  v_required_total int := 0;
  v_required_attempted int := 0;
  v_all_total int := 0;
  v_all_attempted int := 0;
  v_next_level public.levels;
  v_unlocked_ids uuid[] := ARRAY[]::uuid[];
  v_all_levels_completed boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  v_team_id := public.my_active_team_id(p_event_id);
  IF v_team_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: active team membership required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_level
  FROM public.levels
  WHERE id = p_level_id
    AND event_id = p_event_id
    AND is_published = true;

  IF v_level.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: published level not found for event' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_tls
  FROM public.team_level_states
  WHERE event_id = p_event_id
    AND team_id = v_team_id
    AND level_id = p_level_id;

  IF v_tls.id IS NULL OR v_tls.status = 'locked' THEN
    RAISE EXCEPTION 'LEVEL_LOCKED: level must be unlocked before advancing' USING ERRCODE = 'P0001';
  END IF;

  SELECT
    COUNT(*) FILTER (WHERE c.is_published = true AND c.is_required = true)::int,
    COUNT(*) FILTER (
      WHERE c.is_published = true
        AND c.is_required = true
        AND COALESCE(tcs.attempts_used, 0) >= 1
    )::int,
    COUNT(*) FILTER (WHERE c.is_published = true)::int,
    COUNT(*) FILTER (
      WHERE c.is_published = true
        AND COALESCE(tcs.attempts_used, 0) >= 1
    )::int
  INTO v_required_total, v_required_attempted, v_all_total, v_all_attempted
  FROM public.challenges c
  LEFT JOIN public.team_challenge_states tcs
    ON tcs.challenge_id = c.id
   AND tcs.team_id = v_team_id
   AND tcs.event_id = p_event_id
  WHERE c.event_id = p_event_id
    AND c.level_id = p_level_id;

  IF v_required_total > 0 AND v_required_attempted < v_required_total THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: submit all required challenges in this level before continuing' USING ERRCODE = 'P0001';
  END IF;

  IF v_required_total = 0 AND v_all_total > 0 AND v_all_attempted < v_all_total THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: submit all challenges in this level before continuing' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.team_level_states
  SET
    status = 'completed',
    completed_at = COALESCE(completed_at, v_now)
  WHERE event_id = p_event_id
    AND team_id = v_team_id
    AND level_id = p_level_id;

  SELECT l.*
  INTO v_next_level
  FROM public.levels l
  LEFT JOIN public.team_level_states nxt
    ON nxt.level_id = l.id
   AND nxt.team_id = v_team_id
   AND nxt.event_id = p_event_id
  WHERE l.event_id = p_event_id
    AND l.is_published = true
    AND l.sort_order > v_level.sort_order
    AND l.unlock_policy IN ('previous_level_completed', 'immediate')
    AND COALESCE(nxt.status, 'locked') = 'locked'
  ORDER BY l.sort_order ASC
  LIMIT 1;

  IF v_next_level.id IS NOT NULL THEN
    INSERT INTO public.team_level_states (
      event_id, team_id, level_id, status, unlocked_at, unlock_source
    )
    VALUES (
      p_event_id, v_team_id, v_next_level.id, 'unlocked', v_now, 'system_rule'::public.unlock_source
    )
    ON CONFLICT (team_id, level_id)
    DO UPDATE SET
      status = CASE
        WHEN public.team_level_states.status = 'locked' THEN 'unlocked'::public.team_level_status
        ELSE public.team_level_states.status
      END,
      unlocked_at = COALESCE(public.team_level_states.unlocked_at, EXCLUDED.unlocked_at);

    v_unlocked_ids := array_append(v_unlocked_ids, v_next_level.id);
  END IF;

  PERFORM public.fn_refresh_team_snapshot_metrics(p_event_id, v_team_id);

  SELECT NOT EXISTS (
    SELECT 1
    FROM public.levels l
    LEFT JOIN public.team_level_states tls
      ON tls.level_id = l.id
     AND tls.team_id = v_team_id
     AND tls.event_id = p_event_id
    WHERE l.event_id = p_event_id
      AND l.is_published = true
      AND COALESCE(tls.status, 'locked') <> 'completed'
  )
  INTO v_all_levels_completed;

  RETURN jsonb_build_object(
    'advanced', true,
    'completedLevelId', p_level_id,
    'unlockedLevelIds', to_jsonb(v_unlocked_ids),
    'allLevelsCompleted', v_all_levels_completed
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_advance_blind_level(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_advance_blind_level(uuid, uuid) TO authenticated;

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

  -- Finalize any published levels where required challenges have at least 1 submitted attempt
  INSERT INTO public.team_level_states (
    event_id, team_id, level_id, status, unlocked_at, completed_at, unlock_source
  )
  SELECT
    p_event_id,
    v_team_id,
    l.id,
    'completed'::public.team_level_status,
    v_now,
    v_now,
    'system_rule'::public.unlock_source
  FROM public.levels l
  WHERE l.event_id = p_event_id
    AND l.is_published = true
    AND (
      EXISTS (
        SELECT 1
        FROM public.team_level_states cur
        WHERE cur.team_id = v_team_id
          AND cur.level_id = l.id
          AND cur.status IN ('unlocked', 'completed')
      )
      OR l.unlock_policy = 'immediate'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.challenges c
      LEFT JOIN public.team_challenge_states tcs
        ON tcs.challenge_id = c.id
       AND tcs.team_id = v_team_id
       AND tcs.event_id = p_event_id
      WHERE c.event_id = p_event_id
        AND c.level_id = l.id
        AND c.is_published = true
        AND c.is_required = true
        AND COALESCE(tcs.attempts_used, 0) < 1
    )
  ON CONFLICT (team_id, level_id)
  DO UPDATE SET
    status = 'completed'::public.team_level_status,
    completed_at = COALESCE(public.team_level_states.completed_at, EXCLUDED.completed_at);

  UPDATE public.teams
  SET
    completed_at = COALESCE(completed_at, v_now),
    completion_elapsed_ms = COALESCE(completion_elapsed_ms, v_elapsed_ms)
  WHERE id = v_team_id;

  PERFORM public.fn_refresh_team_snapshot_metrics(p_event_id, v_team_id);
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

CREATE OR REPLACE FUNCTION public.rpc_get_team_submissions_overview(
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
  v_team_id uuid;
  v_event_id uuid;
  v_team_status public.team_status;
  v_team_completed_at timestamptz;
  v_event_status public.event_status;
  v_review_unlocked boolean := false;
  v_items jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required'
      USING ERRCODE = '42501';
  END IF;

  SELECT tm.team_id, tm.event_id, t.status, t.completed_at, e.status
  INTO v_team_id, v_event_id, v_team_status, v_team_completed_at, v_event_status
  FROM public.team_members tm
  JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
  JOIN public.events e ON e.id = tm.event_id
  JOIN public.organizations o ON o.id = e.organization_id
  WHERE tm.user_id = v_user_id
    AND tm.status = 'active'
    AND o.status = 'active'
    AND (p_event_id IS NULL OR tm.event_id = p_event_id)
  ORDER BY
    CASE e.status
      WHEN 'live' THEN 1
      WHEN 'paused' THEN 2
      WHEN 'published' THEN 3
      WHEN 'closed' THEN 4
      ELSE 5
    END,
    tm.joined_at DESC
  LIMIT 1;

  IF v_team_id IS NULL THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'reason', 'No active team registration found.',
      'reviewUnlocked', false,
      'submissions', '[]'::jsonb
    );
  END IF;

  IF v_team_status IN ('disqualified', 'withdrawn') THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'reason', 'Team account is disabled or disqualified.',
      'reviewUnlocked', false,
      'submissions', '[]'::jsonb
    );
  END IF;

  v_review_unlocked := (
    v_team_completed_at IS NOT NULL
    OR v_event_status IN ('closed', 'archived')
    OR (
      EXISTS (
        SELECT 1 FROM public.levels l
        WHERE l.event_id = v_event_id AND l.is_published = true
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.levels l
        LEFT JOIN public.team_level_states tls
          ON tls.level_id = l.id
         AND tls.team_id = v_team_id
         AND tls.event_id = v_event_id
        WHERE l.event_id = v_event_id
          AND l.is_published = true
          AND COALESCE(tls.status, 'locked') <> 'completed'
      )
    )
  );

  SELECT COALESCE(jsonb_agg(sub_row), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT jsonb_build_object(
      'id', s.id,
      'challengeId', s.challenge_id,
      'challengeTitle', c.title,
      'attemptNumber', s.attempt_number,
      'evaluationStatus', s.evaluation_status,
      'rawScore', s.raw_score,
      'awardedDelta', s.awarded_delta,
      'feedback', s.feedback,
      'submittedAt', s.submitted_at
    ) AS sub_row
    FROM public.submissions s
    JOIN public.challenges c ON c.id = s.challenge_id AND c.event_id = s.event_id
    WHERE s.team_id = v_team_id
      AND s.event_id = v_event_id
    ORDER BY s.submitted_at DESC
    LIMIT 50
  ) q;

  RETURN jsonb_build_object(
    'authorized', true,
    'eventId', v_event_id,
    'teamId', v_team_id,
    'reviewUnlocked', v_review_unlocked,
    'submissions', v_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_team_submissions_overview(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_team_submissions_overview(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_get_team_review_summary(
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
  v_team_id uuid;
  v_event_id uuid;
  v_team public.teams;
  v_event public.events;
  v_review_unlocked boolean := false;
  v_total_earned numeric(10, 2) := 0.00;
  v_total_max numeric(10, 2) := 0.00;
  v_correct_count int := 0;
  v_incorrect_count int := 0;
  v_partial_count int := 0;
  v_pending_count int := 0;
  v_unattempted_count int := 0;
  v_total_challenges int := 0;
  v_items jsonb := '[]'::jsonb;
  v_rec record;
  v_attempt_status text;
  v_earned numeric(10, 2);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT tm.team_id, tm.event_id
  INTO v_team_id, v_event_id
  FROM public.team_members tm
  JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
  JOIN public.events e ON e.id = tm.event_id
  JOIN public.organizations o ON o.id = e.organization_id
  WHERE tm.user_id = v_user_id
    AND tm.status = 'active'
    AND o.status = 'active'
    AND (p_event_id IS NULL OR tm.event_id = p_event_id)
  ORDER BY
    CASE e.status
      WHEN 'live' THEN 1
      WHEN 'paused' THEN 2
      WHEN 'published' THEN 3
      WHEN 'closed' THEN 4
      ELSE 5
    END,
    tm.joined_at DESC
  LIMIT 1;

  IF v_team_id IS NULL THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'reviewUnlocked', false,
      'reason', 'No active team registration found.',
      'items', '[]'::jsonb
    );
  END IF;

  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id AND event_id = v_event_id;
  SELECT * INTO v_event FROM public.events WHERE id = v_event_id;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'reviewUnlocked', false,
      'reason', 'Team account is disabled or disqualified.',
      'items', '[]'::jsonb
    );
  END IF;

  v_review_unlocked := (
    v_team.completed_at IS NOT NULL
    OR v_event.status IN ('closed', 'archived')
    OR (
      EXISTS (
        SELECT 1 FROM public.levels l
        WHERE l.event_id = v_event_id AND l.is_published = true
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.levels l
        LEFT JOIN public.team_level_states tls
          ON tls.level_id = l.id
         AND tls.team_id = v_team_id
         AND tls.event_id = v_event_id
        WHERE l.event_id = v_event_id
          AND l.is_published = true
          AND COALESCE(tls.status, 'locked') <> 'completed'
      )
    )
  );

  SELECT COALESCE(s.effective_score, 0.00)
  INTO v_total_earned
  FROM public.team_score_snapshots s
  WHERE s.event_id = v_event_id
    AND s.team_id = v_team_id;

  SELECT
    COALESCE(SUM(c.max_points), 0.00),
    COUNT(*)::int
  INTO v_total_max, v_total_challenges
  FROM public.challenges c
  JOIN public.levels l ON l.id = c.level_id
  WHERE c.event_id = v_event_id
    AND c.is_published = true
    AND l.is_published = true;

  IF NOT v_review_unlocked THEN
    RETURN jsonb_build_object(
      'authorized', true,
      'reviewUnlocked', false,
      'reason', 'Complete and finish the event to unlock your full Answer Review.',
      'event', jsonb_build_object(
        'id', v_event.id,
        'slug', v_event.slug,
        'title', v_event.title,
        'eventType', v_event.event_type
      ),
      'team', jsonb_build_object(
        'id', v_team.id,
        'name', v_team.name
      ),
      'summary', jsonb_build_object(
        'totalEarnedPoints', COALESCE(v_total_earned, 0.00),
        'totalMaxPoints', COALESCE(v_total_max, 0.00),
        'correctCount', 0,
        'incorrectCount', 0,
        'partialCount', 0,
        'pendingCount', 0,
        'unattemptedCount', v_total_challenges,
        'totalChallenges', v_total_challenges
      ),
      'items', '[]'::jsonb
    );
  END IF;

  FOR v_rec IN
    SELECT
      c.id AS challenge_id,
      c.level_id,
      l.sort_order AS level_sort,
      l.code AS level_code,
      l.title AS level_title,
      c.sort_order,
      c.title,
      c.prompt_markdown,
      c.question_type,
      c.options_json,
      c.evaluation_mode,
      c.max_points,
      COALESCE(tcs.attempts_used, 0) AS attempts_used,
      COALESCE(tcs.best_awarded_points, 0.00) AS best_awarded_points,
      tcs.status AS challenge_status,
      latest_sub.evaluation_status AS latest_eval_status,
      latest_sub.payload AS latest_payload,
      latest_sub.feedback AS latest_feedback,
      latest_sub.submitted_at AS latest_submitted_at,
      cac.validation_config
    FROM public.challenges c
    JOIN public.levels l
      ON l.id = c.level_id
     AND l.event_id = c.event_id
    LEFT JOIN public.team_challenge_states tcs
      ON tcs.challenge_id = c.id
     AND tcs.team_id = v_team_id
     AND tcs.event_id = v_event_id
    LEFT JOIN public.challenge_answer_configs cac
      ON cac.challenge_id = c.id
     AND cac.event_id = v_event_id
    LEFT JOIN LATERAL (
      SELECT s.evaluation_status, s.payload, s.feedback, s.submitted_at
      FROM public.submissions s
      WHERE s.challenge_id = c.id
        AND s.team_id = v_team_id
        AND s.event_id = v_event_id
      ORDER BY s.attempt_number DESC
      LIMIT 1
    ) latest_sub ON true
    WHERE c.event_id = v_event_id
      AND c.is_published = true
      AND l.is_published = true
    ORDER BY l.sort_order ASC, c.sort_order ASC
  LOOP
    v_earned := COALESCE(v_rec.best_awarded_points, 0.00);
    IF v_rec.attempts_used = 0 OR v_rec.latest_eval_status IS NULL THEN
      v_attempt_status := 'unattempted';
      v_unattempted_count := v_unattempted_count + 1;
    ELSIF v_rec.challenge_status = 'solved' OR v_rec.latest_eval_status = 'correct' THEN
      v_attempt_status := 'correct';
      v_correct_count := v_correct_count + 1;
    ELSIF v_rec.latest_eval_status = 'partial' THEN
      v_attempt_status := 'partial';
      v_partial_count := v_partial_count + 1;
    ELSIF v_rec.latest_eval_status = 'pending_manual' THEN
      v_attempt_status := 'pending_manual';
      v_pending_count := v_pending_count + 1;
    ELSE
      v_attempt_status := 'incorrect';
      v_incorrect_count := v_incorrect_count + 1;
    END IF;

    v_items := v_items || jsonb_build_array(
      jsonb_build_object(
        'challengeId', v_rec.challenge_id,
        'levelId', v_rec.level_id,
        'levelCode', v_rec.level_code,
        'levelTitle', v_rec.level_title,
        'sortOrder', v_rec.sort_order,
        'title', v_rec.title,
        'questionType', v_rec.question_type,
        'evaluationMode', v_rec.evaluation_mode,
        'maxPoints', v_rec.max_points,
        'earnedPoints', v_earned,
        'attemptsUsed', v_rec.attempts_used,
        'attemptStatus', v_attempt_status,
        'submittedAnswerSummary', public.fn_format_challenge_submitted_summary(
          v_rec.question_type, v_rec.options_json, v_rec.latest_payload
        ),
        'expectedAnswerSummary', public.fn_format_challenge_expected_summary(
          v_rec.question_type, v_rec.evaluation_mode, v_rec.options_json, v_rec.validation_config
        ),
        'feedback', v_rec.latest_feedback,
        'submittedAt', v_rec.latest_submitted_at
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'authorized', true,
    'reviewUnlocked', true,
    'reason', NULL,
    'event', jsonb_build_object(
      'id', v_event.id,
      'slug', v_event.slug,
      'title', v_event.title,
      'eventType', v_event.event_type
    ),
    'team', jsonb_build_object(
      'id', v_team.id,
      'name', v_team.name
    ),
    'summary', jsonb_build_object(
      'totalEarnedPoints', COALESCE(v_total_earned, 0.00),
      'totalMaxPoints', COALESCE(v_total_max, 0.00),
      'correctCount', v_correct_count,
      'incorrectCount', v_incorrect_count,
      'partialCount', v_partial_count,
      'pendingCount', v_pending_count,
      'unattemptedCount', v_unattempted_count,
      'totalChallenges', v_total_challenges
    ),
    'items', v_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_team_review_summary(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_team_review_summary(uuid) TO authenticated;
