-- ============================================================================
-- Migration: 20261129001000_phase4_challenge_engine.sql
-- Purpose:   Phase 4 Dynamic Challenge Engine schema extensions, database-driven
--            progression evaluator, team challenge retrieval, server-authoritative
--            answer validation, hint unlocking, and admin challenge builder RPCs.
--            Strictly enforces team isolation, answer protection, and zero
--            premature scoring ledger mutations (score deltas remain deferred).
-- Depends:   20261129000900_phase4_challenge_enum.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Non-Breaking Challenge Metadata Extensions
-- ----------------------------------------------------------------------------

ALTER TABLE public.challenges
  ADD COLUMN IF NOT EXISTS difficulty text NOT NULL DEFAULT 'standard',
  ADD COLUMN IF NOT EXISTS instructions text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS time_limit_seconds int NULL,
  ADD COLUMN IF NOT EXISTS challenge_config jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_challenges_difficulty'
  ) THEN
    ALTER TABLE public.challenges
      ADD CONSTRAINT chk_challenges_difficulty
      CHECK (difficulty IN ('introductory', 'standard', 'challenging', 'expert'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_challenges_time_limit'
  ) THEN
    ALTER TABLE public.challenges
      ADD CONSTRAINT chk_challenges_time_limit
      CHECK (time_limit_seconds IS NULL OR time_limit_seconds > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_challenges_config_object'
  ) THEN
    ALTER TABLE public.challenges
      ADD CONSTRAINT chk_challenges_config_object
      CHECK (jsonb_typeof(challenge_config) = 'object');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_challenges_config_no_secrets'
  ) THEN
    ALTER TABLE public.challenges
      ADD CONSTRAINT chk_challenges_config_no_secrets
      CHECK (
        challenge_config::text !~* '"(expected|expected_answer|expectedAnswer|expected_password|expectedPassword|expected_hash|expectedHash|expected_output|expectedOutput|expected_code|expectedCode|correct_option_id|correctOptionId|correct_option_ids|correctOptionIds|accepted_answers|acceptedAnswers|accepted_codes|acceptedCodes|answer_key|answerKey)"'
      );
  END IF;
END
$$;

-- ----------------------------------------------------------------------------
-- 2. Private Internal Helpers (never directly callable by client roles)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_compute_event_remaining_ms(
  p_event public.events,
  p_team public.teams,
  p_now timestamptz
)
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_effective_now timestamptz;
  v_global_remaining_ms bigint := NULL;
  v_team_elapsed_ms bigint := 0;
  v_team_remaining_ms bigint := NULL;
BEGIN
  IF p_event.status = 'closed' OR p_event.status = 'archived' THEN
    RETURN 0;
  END IF;

  IF p_event.status NOT IN ('live', 'paused') THEN
    RETURN NULL;
  END IF;

  v_effective_now := CASE
    WHEN p_event.status = 'paused' THEN p_event.paused_at
    ELSE p_now
  END;

  IF p_event.scheduled_end_at IS NOT NULL THEN
    v_global_remaining_ms := GREATEST(
      0,
      FLOOR(EXTRACT(EPOCH FROM (p_event.scheduled_end_at - v_effective_now)) * 1000)::bigint
    );
  END IF;

  IF p_event.timer_mode IN ('per_team_duration', 'hybrid')
     AND p_event.team_duration_seconds IS NOT NULL THEN
    IF p_team.started_at IS NULL THEN
      v_team_remaining_ms := GREATEST(
        0,
        (p_event.team_duration_seconds::bigint * 1000) + p_team.bonus_time_ms
      );
    ELSE
      v_team_elapsed_ms := GREATEST(
        0,
        FLOOR(EXTRACT(EPOCH FROM (v_effective_now - p_team.started_at)) * 1000)::bigint
        - GREATEST(0, p_event.accumulated_pause_ms - p_team.pause_baseline_ms)
      );
      v_team_remaining_ms := GREATEST(
        0,
        (p_event.team_duration_seconds::bigint * 1000) + p_team.bonus_time_ms - v_team_elapsed_ms
      );
    END IF;
  END IF;

  IF p_event.timer_mode = 'global_window' THEN
    RETURN v_global_remaining_ms;
  ELSIF p_event.timer_mode = 'per_team_duration' THEN
    RETURN v_team_remaining_ms;
  ELSE
    RETURN CASE
      WHEN v_global_remaining_ms IS NULL THEN v_team_remaining_ms
      WHEN v_team_remaining_ms IS NULL THEN v_global_remaining_ms
      ELSE LEAST(v_global_remaining_ms, v_team_remaining_ms)
    END;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_compute_event_remaining_ms(public.events, public.teams, timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_format_unlock_explanation(
  p_level public.levels,
  p_progression_mode public.progression_mode
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_min_solves text;
  v_min_score text;
  v_unlock_at text;
BEGIN
  IF p_progression_mode = 'free' AND p_level.unlock_policy NOT IN ('manual_only', 'scheduled_time') THEN
    RETURN 'Available in open-access mode once the event is live.';
  END IF;

  CASE p_level.unlock_policy
    WHEN 'immediate' THEN
      RETURN 'Available immediately when the event goes live.';
    WHEN 'previous_level_completed' THEN
      IF p_level.unlock_threshold ? 'requiredLevelIds'
         AND jsonb_typeof(p_level.unlock_threshold -> 'requiredLevelIds') = 'array' THEN
        RETURN 'Complete all configured prerequisite level(s) to unlock.';
      END IF;
      RETURN 'Complete the previous level in sequence to unlock.';
    WHEN 'previous_level_min_solves' THEN
      v_min_solves := COALESCE(NULLIF(p_level.unlock_threshold ->> 'minSolves', ''), '1');
      RETURN 'Solve at least ' || v_min_solves || ' challenge(s) in the prerequisite level.';
    WHEN 'min_event_score' THEN
      v_min_score := COALESCE(NULLIF(p_level.unlock_threshold ->> 'minScore', ''), '0');
      RETURN 'Reach an event score of at least ' || v_min_score || ' points.';
    WHEN 'scheduled_time' THEN
      v_unlock_at := NULLIF(p_level.unlock_threshold ->> 'unlockAt', '');
      IF v_unlock_at IS NOT NULL THEN
        RETURN 'Unlocks automatically on schedule at ' || v_unlock_at || '.';
      END IF;
      RETURN 'Unlocks according to scheduled level release time.';
    WHEN 'manual_only' THEN
      RETURN 'Requires explicit administrator release to unlock.';
    ELSE
      RETURN 'Locked by event progression policy.';
  END CASE;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_format_unlock_explanation(public.levels, public.progression_mode) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_sync_team_level_progression(
  p_event_id uuid,
  p_team_id uuid
)
RETURNS uuid[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.now();
  v_event public.events;
  v_team public.teams;
  v_lvl public.levels;
  v_prev_level_id uuid;
  v_state_status public.team_level_status;
  v_should_unlock boolean;
  v_should_complete boolean;
  v_changed boolean := true;
  v_newly_unlocked uuid[] := ARRAY[]::uuid[];
  v_team_score numeric(12, 2) := 0.00;
  v_min_solves int;
  v_min_score numeric(12, 2);
  v_prereq_id uuid;
  v_prereq_solves int;
  v_required_total int;
  v_required_solved int;
  v_all_total int;
  v_all_solved int;
  v_unlock_at timestamptz;
BEGIN
  SELECT * INTO v_event FROM public.events e WHERE e.id = p_event_id;
  SELECT * INTO v_team FROM public.teams t WHERE t.id = p_team_id AND t.event_id = p_event_id;

  IF v_event.id IS NULL OR v_team.id IS NULL THEN
    RETURN v_newly_unlocked;
  END IF;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RETURN v_newly_unlocked;
  END IF;

  SELECT COALESCE(s.effective_score, 0.00)
  INTO v_team_score
  FROM public.team_score_snapshots s
  WHERE s.team_id = p_team_id AND s.event_id = p_event_id;

  -- Fixed-point loop evaluates completion first then cascades dependent unlocks
  WHILE v_changed LOOP
    v_changed := false;
    v_prev_level_id := NULL;

    FOR v_lvl IN
      SELECT *
      FROM public.levels l
      WHERE l.event_id = p_event_id
        AND l.is_published = true
      ORDER BY l.sort_order ASC
    LOOP
      SELECT tls.status
      INTO v_state_status
      FROM public.team_level_states tls
      WHERE tls.event_id = p_event_id
        AND tls.team_id = p_team_id
        AND tls.level_id = v_lvl.id;

      -- 1) Evaluate unlock if currently locked / absent and event is live
      IF COALESCE(v_state_status, 'locked') = 'locked' AND v_event.status = 'live' THEN
        v_should_unlock := false;

        IF v_event.progression_mode = 'free'
           AND v_lvl.unlock_policy NOT IN ('manual_only', 'scheduled_time') THEN
          v_should_unlock := true;
        ELSE
          CASE v_lvl.unlock_policy
            WHEN 'immediate' THEN
              v_should_unlock := true;

            WHEN 'previous_level_completed' THEN
              IF v_lvl.unlock_threshold ? 'requiredLevelIds'
                 AND jsonb_typeof(v_lvl.unlock_threshold -> 'requiredLevelIds') = 'array'
                 AND jsonb_array_length(v_lvl.unlock_threshold -> 'requiredLevelIds') > 0 THEN
                SELECT NOT EXISTS (
                  SELECT 1
                  FROM jsonb_array_elements_text(v_lvl.unlock_threshold -> 'requiredLevelIds') AS req(lid)
                  WHERE NOT EXISTS (
                    SELECT 1
                    FROM public.team_level_states tls2
                    WHERE tls2.event_id = p_event_id
                      AND tls2.team_id = p_team_id
                      AND tls2.level_id = req.lid::uuid
                      AND tls2.status = 'completed'
                  )
                )
                INTO v_should_unlock;
              ELSIF v_prev_level_id IS NULL THEN
                v_should_unlock := true;
              ELSE
                SELECT EXISTS (
                  SELECT 1
                  FROM public.team_level_states tls2
                  WHERE tls2.event_id = p_event_id
                    AND tls2.team_id = p_team_id
                    AND tls2.level_id = v_prev_level_id
                    AND tls2.status = 'completed'
                )
                INTO v_should_unlock;
              END IF;

            WHEN 'previous_level_min_solves' THEN
              v_min_solves := GREATEST(
                1,
                COALESCE(NULLIF(v_lvl.unlock_threshold ->> 'minSolves', '')::int, 1)
              );
              v_prereq_id := COALESCE(
                NULLIF(v_lvl.unlock_threshold ->> 'prerequisiteLevelId', '')::uuid,
                v_prev_level_id
              );
              IF v_prereq_id IS NULL THEN
                v_should_unlock := true;
              ELSE
                SELECT COUNT(*)::int
                INTO v_prereq_solves
                FROM public.team_challenge_states tcs
                JOIN public.challenges c ON c.id = tcs.challenge_id AND c.event_id = tcs.event_id
                WHERE tcs.event_id = p_event_id
                  AND tcs.team_id = p_team_id
                  AND c.level_id = v_prereq_id
                  AND c.is_published = true
                  AND (
                    tcs.status = 'solved'
                    OR (c.advance_on_manual_submit = true AND tcs.status = 'pending_manual_review')
                  );
                v_should_unlock := (v_prereq_solves >= v_min_solves);
              END IF;

            WHEN 'min_event_score' THEN
              v_min_score := COALESCE(NULLIF(v_lvl.unlock_threshold ->> 'minScore', '')::numeric, 0);
              v_should_unlock := (v_team_score >= v_min_score);

            WHEN 'scheduled_time' THEN
              v_unlock_at := NULLIF(v_lvl.unlock_threshold ->> 'unlockAt', '')::timestamptz;
              v_should_unlock := (v_unlock_at IS NOT NULL AND v_now >= v_unlock_at);

            WHEN 'manual_only' THEN
              v_should_unlock := false;
          END CASE;
        END IF;

        IF v_should_unlock THEN
          INSERT INTO public.team_level_states (
            event_id,
            team_id,
            level_id,
            status,
            unlocked_at,
            pause_baseline_ms,
            unlock_source
          )
          VALUES (
            p_event_id,
            p_team_id,
            v_lvl.id,
            'unlocked',
            v_now,
            v_event.accumulated_pause_ms,
            'system_rule'
          )
          ON CONFLICT (team_id, level_id)
          DO UPDATE SET
            status = CASE
              WHEN public.team_level_states.status = 'locked' THEN 'unlocked'::public.team_level_status
              ELSE public.team_level_states.status
            END,
            unlocked_at = COALESCE(public.team_level_states.unlocked_at, EXCLUDED.unlocked_at),
            unlock_source = COALESCE(public.team_level_states.unlock_source, 'system_rule');

          v_state_status := 'unlocked';
          v_newly_unlocked := array_append(v_newly_unlocked, v_lvl.id);
          v_changed := true;
        END IF;
      END IF;

      -- 2) Evaluate completion if unlocked
      IF v_state_status = 'unlocked' THEN
        v_should_complete := false;

        SELECT
          COUNT(*) FILTER (WHERE c.is_published = true AND c.is_required = true)::int,
          COUNT(*) FILTER (
            WHERE c.is_published = true
              AND c.is_required = true
              AND (
                tcs.status = 'solved'
                OR (c.advance_on_manual_submit = true AND tcs.status = 'pending_manual_review')
              )
          )::int,
          COUNT(*) FILTER (WHERE c.is_published = true)::int,
          COUNT(*) FILTER (
            WHERE c.is_published = true
              AND (
                tcs.status = 'solved'
                OR (c.advance_on_manual_submit = true AND tcs.status = 'pending_manual_review')
              )
          )::int
        INTO v_required_total, v_required_solved, v_all_total, v_all_solved
        FROM public.challenges c
        LEFT JOIN public.team_challenge_states tcs
          ON tcs.challenge_id = c.id
         AND tcs.team_id = p_team_id
         AND tcs.event_id = c.event_id
        WHERE c.event_id = p_event_id
          AND c.level_id = v_lvl.id;

        IF v_lvl.completion_rule = 'all_required' THEN
          IF v_required_total > 0 AND v_required_solved >= v_required_total THEN
            v_should_complete := true;
          ELSIF v_required_total = 0 AND v_all_total > 0 AND v_all_solved >= v_all_total THEN
            v_should_complete := true;
          END IF;
        ELSIF v_lvl.completion_rule = 'all_challenges' THEN
          IF v_all_total > 0 AND v_all_solved >= v_all_total THEN
            v_should_complete := true;
          END IF;
        ELSIF v_lvl.completion_rule = 'min_required_count' THEN
          IF v_all_solved >= GREATEST(1, COALESCE(v_lvl.required_solve_count, 1)) THEN
            v_should_complete := true;
          END IF;
        END IF;

        IF v_should_complete THEN
          UPDATE public.team_level_states
          SET
            status = 'completed',
            completed_at = COALESCE(completed_at, v_now)
          WHERE event_id = p_event_id
            AND team_id = p_team_id
            AND level_id = v_lvl.id
            AND status = 'unlocked';

          v_changed := true;
        END IF;
      END IF;

      v_prev_level_id := v_lvl.id;
    END LOOP;
  END LOOP;

  RETURN v_newly_unlocked;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_sync_team_level_progression(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_normalize_text_for_compare(
  p_input text,
  p_trim boolean,
  p_case_sensitive boolean,
  p_collapse_ws boolean
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_out text := COALESCE(p_input, '');
BEGIN
  v_out := replace(replace(v_out, E'\r\n', E'\n'), E'\r', E'\n');
  IF p_trim THEN
    v_out := btrim(v_out);
  END IF;
  IF p_collapse_ws THEN
    v_out := regexp_replace(v_out, '[[:space:]]+', ' ', 'g');
    IF p_trim THEN
      v_out := btrim(v_out);
    END IF;
  END IF;
  IF NOT p_case_sensitive THEN
    v_out := lower(v_out);
  END IF;
  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_normalize_text_for_compare(text, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Participant Challenge Engine RPCs (strict auth.uid() identity isolation)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_get_team_levels(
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
  v_target record;
  v_event public.events;
  v_team public.teams;
  v_remaining_ms bigint := NULL;
  v_levels jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT
    tm.event_id,
    tm.team_id,
    tm.member_role,
    t.status AS team_status,
    e.status AS event_status
  INTO v_target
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

  IF v_target IS NULL THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', CASE WHEN p_event_id IS NOT NULL THEN 'FORBIDDEN' ELSE 'NO_TEAM_MEMBERSHIP' END,
      'reason', 'Your account does not have an active team registration for this event.',
      'serverNow', v_now,
      'levels', '[]'::jsonb
    );
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = v_target.event_id FOR SHARE;
  SELECT * INTO v_team FROM public.teams WHERE id = v_target.team_id FOR SHARE;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'TEAM_DISQUALIFIED',
      'reason', COALESCE(v_team.disqualification_reason, 'This team registration is no longer active.'),
      'serverNow', v_now,
      'levels', '[]'::jsonb
    );
  END IF;

  IF v_event.status IN ('draft', 'archived') THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'EVENT_NOT_LIVE',
      'reason', 'This event is currently unavailable to participants.',
      'serverNow', v_now,
      'levels', '[]'::jsonb
    );
  END IF;

  -- Initialize team start clock & initial level unlocks on first live access
  IF v_event.status = 'live' THEN
    IF v_team.started_at IS NULL THEN
      UPDATE public.teams
      SET
        started_at = v_now,
        pause_baseline_ms = v_event.accumulated_pause_ms,
        status = 'active'
      WHERE id = v_team.id AND started_at IS NULL;
      SELECT * INTO v_team FROM public.teams WHERE id = v_target.team_id;
    END IF;

    PERFORM public.fn_sync_team_level_progression(v_event.id, v_team.id);
  END IF;

  v_remaining_ms := public.fn_compute_event_remaining_ms(v_event, v_team, v_now);

  -- Only expose published levels when event is published/live/paused/closed; lock challenges cleanly
  SELECT COALESCE(jsonb_agg(lvl_row), '[]'::jsonb)
  INTO v_levels
  FROM (
    SELECT jsonb_build_object(
      'id', l.id,
      'eventId', l.event_id,
      'sortOrder', l.sort_order,
      'code', l.code,
      'title', l.title,
      'description', l.description,
      'storyNarrative', CASE
        WHEN COALESCE(tls.status, 'locked') IN ('unlocked', 'completed') THEN l.story_narrative
        ELSE NULL
      END,
      'lockStatus', COALESCE(tls.status, 'locked'::public.team_level_status),
      'unlockPolicy', l.unlock_policy,
      'unlockExplanation', public.fn_format_unlock_explanation(l, v_event.progression_mode),
      'completionRule', l.completion_rule,
      'requiredSolveCount', l.required_solve_count,
      'timeLimitSeconds', l.time_limit_seconds,
      'unlockedAt', tls.unlocked_at,
      'completedAt', tls.completed_at,
      'challengeCount', (
        SELECT COUNT(*)::int
        FROM public.challenges c
        WHERE c.level_id = l.id
          AND c.event_id = l.event_id
          AND c.is_published = true
      ),
      'solvedCount', (
        SELECT COUNT(*)::int
        FROM public.challenges c
        JOIN public.team_challenge_states tcs
          ON tcs.challenge_id = c.id
         AND tcs.team_id = v_team.id
         AND tcs.event_id = c.event_id
        WHERE c.level_id = l.id
          AND c.event_id = l.event_id
          AND c.is_published = true
          AND tcs.status = 'solved'
      ),
      'totalPointsAvailable', COALESCE((
        SELECT SUM(c.max_points)::numeric(12, 2)
        FROM public.challenges c
        WHERE c.level_id = l.id
          AND c.event_id = l.event_id
          AND c.is_published = true
      ), 0.00)
    ) AS lvl_row
    FROM public.levels l
    LEFT JOIN public.team_level_states tls
      ON tls.level_id = l.id
     AND tls.event_id = l.event_id
     AND tls.team_id = v_team.id
    WHERE l.event_id = v_event.id
      AND l.is_published = true
      AND v_event.status IN ('live', 'paused', 'closed')
    ORDER BY l.sort_order ASC
  ) q;

  RETURN jsonb_build_object(
    'authorized', true,
    'errorCode', NULL,
    'reason', NULL,
    'serverNow', v_now,
    'team', jsonb_build_object(
      'id', v_team.id,
      'name', v_team.name,
      'status', v_team.status,
      'memberRole', v_target.member_role
    ),
    'event', jsonb_build_object(
      'id', v_event.id,
      'slug', v_event.slug,
      'title', v_event.title,
      'status', v_event.status,
      'timerMode', v_event.timer_mode,
      'progressionMode', v_event.progression_mode,
      'remainingMs', v_remaining_ms
    ),
    'levels', v_levels
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_team_levels(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_team_levels(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_get_team_level_detail(
  p_level_id uuid,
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
  v_level public.levels;
  v_event public.events;
  v_team_id uuid;
  v_team public.teams;
  v_member_role public.team_member_role;
  v_tls public.team_level_states;
  v_lock_status public.team_level_status := 'locked';
  v_remaining_ms bigint := NULL;
  v_challenges jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_level
  FROM public.levels l
  WHERE l.id = p_level_id;

  IF v_level.id IS NULL THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'NOT_FOUND',
      'reason', 'The requested level does not exist or you do not have permission to view it.',
      'serverNow', v_now
    );
  END IF;

  IF p_event_id IS NOT NULL AND v_level.event_id <> p_event_id THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'FORBIDDEN',
      'reason', 'Level does not belong to the selected event.',
      'serverNow', v_now
    );
  END IF;

  SELECT tm.team_id, tm.member_role
  INTO v_team_id, v_member_role
  FROM public.team_members tm
  JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
  WHERE tm.user_id = v_user_id
    AND tm.event_id = v_level.event_id
    AND tm.status = 'active'
  LIMIT 1;

  IF v_team_id IS NULL THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'FORBIDDEN',
      'reason', 'Your account is not registered on an active team for this event.',
      'serverNow', v_now
    );
  END IF;

  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id FOR SHARE;
  SELECT * INTO v_event FROM public.events WHERE id = v_level.event_id FOR SHARE;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'TEAM_DISQUALIFIED',
      'reason', COALESCE(v_team.disqualification_reason, 'This team registration is no longer active.'),
      'serverNow', v_now
    );
  END IF;

  IF v_event.status NOT IN ('live', 'paused', 'closed') THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'EVENT_NOT_LIVE',
      'reason', 'Levels are only accessible once the event is live.',
      'serverNow', v_now
    );
  END IF;

  IF v_level.is_published = false THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'CHALLENGE_UNPUBLISHED',
      'reason', 'This level is not currently published.',
      'serverNow', v_now
    );
  END IF;

  IF v_event.status = 'live' THEN
    IF v_team.started_at IS NULL THEN
      UPDATE public.teams
      SET
        started_at = v_now,
        pause_baseline_ms = v_event.accumulated_pause_ms,
        status = 'active'
      WHERE id = v_team.id AND started_at IS NULL;
      SELECT * INTO v_team FROM public.teams WHERE id = v_team.id;
    END IF;
    PERFORM public.fn_sync_team_level_progression(v_event.id, v_team.id);
  END IF;

  SELECT *
  INTO v_tls
  FROM public.team_level_states tls
  WHERE tls.event_id = v_event.id
    AND tls.team_id = v_team.id
    AND tls.level_id = v_level.id;

  v_lock_status := COALESCE(v_tls.status, 'locked'::public.team_level_status);
  v_remaining_ms := public.fn_compute_event_remaining_ms(v_event, v_team, v_now);

  -- CRITICAL ANSWER & CHALLENGE PROTECTION:
  -- Locked levels return ZERO challenges, ZERO prompts, ZERO options, ZERO hints.
  IF v_lock_status = 'locked' THEN
    RETURN jsonb_build_object(
      'authorized', true,
      'levelStatus', 'locked',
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
        'progressionMode', v_event.progression_mode,
        'remainingMs', v_remaining_ms
      ),
      'level', jsonb_build_object(
        'id', v_level.id,
        'eventId', v_level.event_id,
        'sortOrder', v_level.sort_order,
        'code', v_level.code,
        'title', v_level.title,
        'description', v_level.description,
        'storyNarrative', NULL,
        'lockStatus', 'locked',
        'unlockPolicy', v_level.unlock_policy,
        'unlockExplanation', public.fn_format_unlock_explanation(v_level, v_event.progression_mode),
        'completionRule', v_level.completion_rule,
        'requiredSolveCount', v_level.required_solve_count,
        'timeLimitSeconds', v_level.time_limit_seconds,
        'unlockedAt', NULL,
        'completedAt', NULL
      ),
      'challenges', '[]'::jsonb
    );
  END IF;

  -- Unlocked / completed level: return strictly public fields of published challenges only
  SELECT COALESCE(jsonb_agg(chg_row), '[]'::jsonb)
  INTO v_challenges
  FROM (
    SELECT jsonb_build_object(
      'id', c.id,
      'eventId', c.event_id,
      'levelId', c.level_id,
      'sortOrder', c.sort_order,
      'title', c.title,
      'instructions', c.instructions,
      'promptMarkdown', c.prompt_markdown,
      'codeSnippet', c.code_snippet,
      'codeLanguage', c.code_language,
      'questionType', c.question_type,
      'optionsJson', CASE
        WHEN c.options_json IS NULL THEN NULL
        ELSE (
          SELECT COALESCE(
            jsonb_agg(
              jsonb_build_object(
                'id', opt ->> 'id',
                'label', opt ->> 'label',
                'description', opt -> 'description',
                'sortOrder', COALESCE((opt ->> 'sortOrder')::int, ord::int)
              )
              ORDER BY COALESCE((opt ->> 'sortOrder')::int, ord::int)
            ),
            '[]'::jsonb
          )
          FROM jsonb_array_elements(c.options_json) WITH ORDINALITY AS t(opt, ord)
        )
      END,
      'evaluationMode', c.evaluation_mode,
      'difficulty', c.difficulty,
      'isRequired', c.is_required,
      'advanceOnManualSubmit', c.advance_on_manual_submit,
      'maxPoints', c.max_points,
      'attemptLimit', COALESCE(c.attempt_limit, v_event.default_attempt_limit),
      'cooldownSeconds', COALESCE(c.cooldown_seconds, v_event.default_cooldown_seconds),
      'timeLimitSeconds', c.time_limit_seconds,
      'allowResubmitAfterSolve', c.allow_resubmit_after_solve,
      'challengeConfig', c.challenge_config,
      'teamState', jsonb_build_object(
        'attemptsUsed', COALESCE(tcs.attempts_used, 0),
        'attemptsRemaining', CASE
          WHEN COALESCE(c.attempt_limit, v_event.default_attempt_limit) IS NULL THEN NULL
          ELSE GREATEST(
            0,
            COALESCE(c.attempt_limit, v_event.default_attempt_limit) - COALESCE(tcs.attempts_used, 0)
          )
        END,
        'status', COALESCE(tcs.status, 'unattempted'::public.team_challenge_status),
        'lastSubmittedAt', tcs.last_submitted_at,
        'solvedAt', tcs.solved_at,
        'cooldownUntil', CASE
          WHEN tcs.last_submitted_at IS NOT NULL
           AND COALESCE(c.cooldown_seconds, v_event.default_cooldown_seconds, 0) > 0
           AND (
             tcs.last_submitted_at
             + (COALESCE(c.cooldown_seconds, v_event.default_cooldown_seconds) * interval '1 second')
           ) > v_now
          THEN (
            tcs.last_submitted_at
            + (COALESCE(c.cooldown_seconds, v_event.default_cooldown_seconds) * interval '1 second')
          )
          ELSE NULL
        END,
        'latestSubmission', (
          SELECT jsonb_build_object(
            'id', s.id,
            'attemptNumber', s.attempt_number,
            'evaluationStatus', s.evaluation_status,
            'feedback', s.feedback,
            'submittedAt', s.submitted_at
          )
          FROM public.submissions s
          WHERE s.team_id = v_team.id
            AND s.challenge_id = c.id
          ORDER BY s.attempt_number DESC
          LIMIT 1
        )
      ),
      'hints', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', h.id,
            'sortOrder', h.sort_order,
            'title', h.title,
            'penaltyPoints', h.penalty_points,
            'unlockAfterAttempts', h.unlock_after_attempts,
            'unlockAfterSeconds', h.unlock_after_seconds,
            'unlocked', (thu.id IS NOT NULL),
            'unlockedAt', thu.unlocked_at,
            'contentMarkdown', CASE
              WHEN thu.id IS NOT NULL THEN hc.content_markdown
              ELSE NULL
            END
          )
          ORDER BY h.sort_order ASC
        )
        FROM public.hints h
        LEFT JOIN public.team_hint_unlocks thu
          ON thu.hint_id = h.id
         AND thu.team_id = v_team.id
         AND thu.event_id = h.event_id
        LEFT JOIN public.hint_contents hc
          ON hc.hint_id = h.id
         AND thu.id IS NOT NULL
        WHERE h.challenge_id = c.id
          AND h.event_id = c.event_id
          AND h.is_published = true
      ), '[]'::jsonb)
    ) AS chg_row
    FROM public.challenges c
    LEFT JOIN public.team_challenge_states tcs
      ON tcs.challenge_id = c.id
     AND tcs.team_id = v_team.id
     AND tcs.event_id = c.event_id
    WHERE c.level_id = v_level.id
      AND c.event_id = v_event.id
      AND c.is_published = true
    ORDER BY c.sort_order ASC
  ) q;

  RETURN jsonb_build_object(
    'authorized', true,
    'levelStatus', v_lock_status,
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
      'progressionMode', v_event.progression_mode,
      'remainingMs', v_remaining_ms
    ),
    'level', jsonb_build_object(
      'id', v_level.id,
      'eventId', v_level.event_id,
      'sortOrder', v_level.sort_order,
      'code', v_level.code,
      'title', v_level.title,
      'description', v_level.description,
      'storyNarrative', v_level.story_narrative,
      'lockStatus', v_lock_status,
      'unlockPolicy', v_level.unlock_policy,
      'unlockExplanation', public.fn_format_unlock_explanation(v_level, v_event.progression_mode),
      'completionRule', v_level.completion_rule,
      'requiredSolveCount', v_level.required_solve_count,
      'timeLimitSeconds', v_level.time_limit_seconds,
      'unlockedAt', v_tls.unlocked_at,
      'completedAt', v_tls.completed_at
    ),
    'challenges', v_challenges
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_team_level_detail(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_team_level_detail(uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Server-Side Challenge Response Validation (No Premature Scoring Deltas)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_validate_challenge_response(
  p_event_id uuid,
  p_challenge_id uuid,
  p_idempotency_key uuid,
  p_payload jsonb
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
  v_challenge public.challenges;
  v_level public.levels;
  v_tls public.team_level_states;
  v_tcs public.team_challenge_states;
  v_existing public.submissions;
  v_cfg public.challenge_answer_configs;
  v_remaining_ms bigint;
  v_effective_attempt_limit int;
  v_effective_cooldown int;
  v_elapsed_ms bigint := 0;
  v_attempt_no int;
  v_eval public.submission_eval_status := 'incorrect';
  v_next_chg_status public.team_challenge_status := 'in_progress';
  v_feedback text := '';
  v_sub_id uuid;
  v_newly_unlocked uuid[];
  v_num_val numeric;
  v_expected_num numeric;
  v_tol numeric;
  v_submitted_text text;
  v_expected_text text;
  v_accepted boolean := false;
  v_trim boolean;
  v_case_sensitive boolean;
  v_collapse_ws boolean;
  v_item text;
  v_selected_ids text[];
  v_expected_ids text[];
  v_req_id uuid;
  v_prereq_ok boolean := true;
  v_expected_hash text;
  v_min_chars int;
  v_max_chars int;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_idempotency_key IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: idempotency key and object payload are required' USING ERRCODE = 'P0001';
  END IF;

  v_team_id := public.my_active_team_id(p_event_id);
  IF v_team_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: active team membership required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR SHARE;
  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id AND event_id = p_event_id FOR UPDATE;

  IF v_event.id IS NULL OR v_team.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: event or team unavailable' USING ERRCODE = 'P0001';
  END IF;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RAISE EXCEPTION 'TEAM_DISQUALIFIED: team is disabled or disqualified' USING ERRCODE = '42501';
  END IF;

  IF v_event.status = 'paused' THEN
    RAISE EXCEPTION 'EVENT_PAUSED: competition is paused by administrators' USING ERRCODE = 'P0001';
  END IF;

  IF v_event.status <> 'live' THEN
    RAISE EXCEPTION 'EVENT_NOT_LIVE: submissions are only accepted while live' USING ERRCODE = 'P0001';
  END IF;

  IF v_team.started_at IS NULL THEN
    UPDATE public.teams
    SET
      started_at = v_now,
      pause_baseline_ms = v_event.accumulated_pause_ms,
      status = 'active'
    WHERE id = v_team.id;
    SELECT * INTO v_team FROM public.teams WHERE id = v_team.id;
  END IF;

  v_remaining_ms := public.fn_compute_event_remaining_ms(v_event, v_team, v_now);
  IF v_remaining_ms IS NOT NULL AND v_remaining_ms <= 0 THEN
    RAISE EXCEPTION 'TIME_EXPIRED: remaining competition time has elapsed' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_challenge
  FROM public.challenges c
  WHERE c.id = p_challenge_id
    AND c.event_id = p_event_id;

  IF v_challenge.id IS NULL OR v_challenge.is_published = false THEN
    RAISE EXCEPTION 'CHALLENGE_UNPUBLISHED: challenge is unavailable' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_level FROM public.levels l WHERE l.id = v_challenge.level_id AND l.event_id = p_event_id;
  IF v_level.id IS NULL OR v_level.is_published = false THEN
    RAISE EXCEPTION 'CHALLENGE_UNPUBLISHED: level is not published' USING ERRCODE = 'P0001';
  END IF;

  PERFORM public.fn_sync_team_level_progression(p_event_id, v_team_id);

  SELECT *
  INTO v_tls
  FROM public.team_level_states tls
  WHERE tls.event_id = p_event_id
    AND tls.team_id = v_team_id
    AND tls.level_id = v_level.id;

  IF v_tls.id IS NULL OR v_tls.status = 'locked' THEN
    RAISE EXCEPTION 'LEVEL_LOCKED: level must be unlocked before submitting' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.team_challenge_states (event_id, team_id, challenge_id)
  VALUES (p_event_id, v_team_id, p_challenge_id)
  ON CONFLICT (team_id, challenge_id) DO NOTHING;

  SELECT *
  INTO v_tcs
  FROM public.team_challenge_states tcs
  WHERE tcs.event_id = p_event_id
    AND tcs.team_id = v_team_id
    AND tcs.challenge_id = p_challenge_id
  FOR UPDATE;

  -- Idempotency replay check
  SELECT *
  INTO v_existing
  FROM public.submissions s
  WHERE s.team_id = v_team_id
    AND s.challenge_id = p_challenge_id
    AND s.idempotency_key = p_idempotency_key;

  v_effective_attempt_limit := COALESCE(v_challenge.attempt_limit, v_event.default_attempt_limit);
  v_effective_cooldown := COALESCE(v_challenge.cooldown_seconds, v_event.default_cooldown_seconds, 0);

  IF v_existing.id IS NOT NULL THEN
    IF v_existing.payload IS DISTINCT FROM p_payload THEN
      RAISE EXCEPTION 'IDEMPOTENCY_PAYLOAD_MISMATCH: idempotency key already used with a different payload'
        USING ERRCODE = 'P0001';
    END IF;

    RETURN jsonb_build_object(
      'idempotentReplay', true,
      'submissionId', v_existing.id,
      'challengeId', p_challenge_id,
      'attemptNumber', v_existing.attempt_number,
      'evaluationStatus', v_existing.evaluation_status,
      'challengeStatus', v_tcs.status,
      'attemptsUsed', v_tcs.attempts_used,
      'attemptsRemaining', CASE
        WHEN v_effective_attempt_limit IS NULL THEN NULL
        ELSE GREATEST(0, v_effective_attempt_limit - v_tcs.attempts_used)
      END,
      'cooldownUntil', NULL,
      'feedback', v_existing.feedback,
      'newlyUnlockedLevelIds', '[]'::jsonb
    );
  END IF;

  IF v_tcs.status = 'solved' AND v_challenge.allow_resubmit_after_solve = false THEN
    RAISE EXCEPTION 'ALREADY_SOLVED: challenge has already been solved' USING ERRCODE = 'P0001';
  END IF;

  IF v_tcs.status = 'pending_manual_review' THEN
    RAISE EXCEPTION 'PENDING_MANUAL_EXISTS: a submission is already awaiting manual review' USING ERRCODE = 'P0001';
  END IF;

  IF v_effective_attempt_limit IS NOT NULL AND v_tcs.attempts_used >= v_effective_attempt_limit THEN
    RAISE EXCEPTION 'ATTEMPT_LIMIT_REACHED: no remaining attempts for this challenge' USING ERRCODE = 'P0001';
  END IF;

  IF v_tcs.last_submitted_at IS NOT NULL
     AND v_effective_cooldown > 0
     AND (v_tcs.last_submitted_at + (v_effective_cooldown * interval '1 second')) > v_now THEN
    RAISE EXCEPTION 'COOLDOWN_ACTIVE: please wait before submitting another attempt' USING ERRCODE = 'P0001';
  END IF;

  -- Load isolated validation config strictly inside SECURITY DEFINER
  SELECT *
  INTO v_cfg
  FROM public.challenge_answer_configs cac
  WHERE cac.challenge_id = p_challenge_id
    AND cac.event_id = p_event_id;

  -- Evaluate response by approved question_type (zero scoring ledger calculations in Phase 4)
  CASE v_challenge.question_type
    WHEN 'numeric' THEN
      BEGIN
        v_num_val := (p_payload ->> 'value')::numeric;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: numeric value is required' USING ERRCODE = 'P0001';
      END;
      IF v_cfg.validation_config IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: answer configuration missing for challenge' USING ERRCODE = 'P0001';
      END IF;
      v_expected_num := (v_cfg.validation_config ->> 'expected')::numeric;
      v_tol := COALESCE((v_cfg.validation_config ->> 'tolerance')::numeric, 0);
      IF ABS(v_num_val - v_expected_num) <= v_tol THEN
        v_eval := 'correct';
        v_feedback := 'Answer verified.';
      ELSE
        v_eval := 'incorrect';
        v_feedback := 'Submitted numeric value does not match expected criteria.';
      END IF;

    WHEN 'text', 'code_output' THEN
      v_submitted_text := NULLIF(p_payload ->> 'text', '');
      IF v_submitted_text IS NULL AND v_challenge.question_type = 'code_output' THEN
        v_submitted_text := NULLIF(p_payload ->> 'output', '');
      END IF;
      IF v_submitted_text IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: non-empty response text is required' USING ERRCODE = 'P0001';
      END IF;
      v_trim := COALESCE((v_cfg.validation_config ->> 'trimWhitespace')::boolean, true);
      v_case_sensitive := COALESCE((v_cfg.validation_config ->> 'caseSensitive')::boolean, false);
      v_collapse_ws := COALESCE((v_cfg.validation_config ->> 'collapseWhitespace')::boolean, false);
      v_submitted_text := public.fn_normalize_text_for_compare(
        v_submitted_text, v_trim, v_case_sensitive, v_collapse_ws
      );

      IF v_cfg.validation_config ? 'acceptedAnswers'
         AND jsonb_typeof(v_cfg.validation_config -> 'acceptedAnswers') = 'array' THEN
        FOR v_item IN
          SELECT val FROM jsonb_array_elements_text(v_cfg.validation_config -> 'acceptedAnswers') AS val
        LOOP
          IF v_submitted_text = public.fn_normalize_text_for_compare(
            v_item, v_trim, v_case_sensitive, v_collapse_ws
          ) THEN
            v_accepted := true;
            EXIT;
          END IF;
        END LOOP;
      ELSIF v_cfg.validation_config ? 'expected' THEN
        v_expected_text := public.fn_normalize_text_for_compare(
          v_cfg.validation_config ->> 'expected', v_trim, v_case_sensitive, v_collapse_ws
        );
        v_accepted := (v_submitted_text = v_expected_text);
      END IF;

      IF v_accepted THEN
        v_eval := 'correct';
        v_feedback := 'Response verified.';
      ELSE
        v_eval := 'incorrect';
        v_feedback := 'Submitted response does not match expected output.';
      END IF;

    WHEN 'code_correction' THEN
      v_submitted_text := NULLIF(p_payload ->> 'code', '');
      IF v_submitted_text IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: corrected code snippet is required' USING ERRCODE = 'P0001';
      END IF;

      IF v_challenge.evaluation_mode = 'manual' THEN
        v_eval := 'pending_manual';
        v_feedback := 'Submitted for manual review.';
      ELSE
        v_trim := COALESCE((v_cfg.validation_config ->> 'trimWhitespace')::boolean, true);
        v_case_sensitive := COALESCE((v_cfg.validation_config ->> 'caseSensitive')::boolean, true);
        v_collapse_ws := COALESCE((v_cfg.validation_config ->> 'collapseWhitespace')::boolean, true);
        v_submitted_text := public.fn_normalize_text_for_compare(
          v_submitted_text, v_trim, v_case_sensitive, v_collapse_ws
        );
        IF v_cfg.validation_config ? 'acceptedCodes'
           AND jsonb_typeof(v_cfg.validation_config -> 'acceptedCodes') = 'array' THEN
          FOR v_item IN
            SELECT val FROM jsonb_array_elements_text(v_cfg.validation_config -> 'acceptedCodes') AS val
          LOOP
            IF v_submitted_text = public.fn_normalize_text_for_compare(
              v_item, v_trim, v_case_sensitive, v_collapse_ws
            ) THEN
              v_accepted := true;
              EXIT;
            END IF;
          END LOOP;
        ELSIF v_cfg.validation_config ? 'expectedCode' THEN
          v_accepted := (
            v_submitted_text = public.fn_normalize_text_for_compare(
              v_cfg.validation_config ->> 'expectedCode', v_trim, v_case_sensitive, v_collapse_ws
            )
          );
        END IF;

        IF v_accepted THEN
          v_eval := 'correct';
          v_feedback := 'Code correction verified.';
        ELSIF v_challenge.evaluation_mode = 'hybrid' THEN
          v_eval := 'pending_manual';
          v_feedback := 'Queued for organizer review.';
        ELSE
          v_eval := 'incorrect';
          v_feedback := 'Submitted correction did not satisfy automated checks.';
        END IF;
      END IF;

    WHEN 'multiple_choice' THEN
      v_submitted_text := NULLIF(btrim(p_payload ->> 'optionId'), '');
      IF v_submitted_text IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: an option must be selected' USING ERRCODE = 'P0001';
      END IF;
      IF v_submitted_text = COALESCE(v_cfg.validation_config ->> 'correctOptionId', '') THEN
        v_eval := 'correct';
        v_feedback := 'Selection verified.';
      ELSE
        v_eval := 'incorrect';
        v_feedback := 'Selected option is incorrect.';
      END IF;

    WHEN 'multi_select' THEN
      IF jsonb_typeof(p_payload -> 'optionIds') <> 'array' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: optionIds array is required' USING ERRCODE = 'P0001';
      END IF;

      SELECT COALESCE(ARRAY_AGG(DISTINCT x ORDER BY x), ARRAY[]::text[])
      INTO v_selected_ids
      FROM jsonb_array_elements_text(p_payload -> 'optionIds') AS x;

      IF array_length(v_selected_ids, 1) IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: select at least one option' USING ERRCODE = 'P0001';
      END IF;

      SELECT COALESCE(ARRAY_AGG(DISTINCT x ORDER BY x), ARRAY[]::text[])
      INTO v_expected_ids
      FROM jsonb_array_elements_text(v_cfg.validation_config -> 'correctOptionIds') AS x;

      IF v_selected_ids = v_expected_ids THEN
        v_eval := 'correct';
        v_feedback := 'All selections verified.';
      ELSE
        v_eval := 'incorrect';
        v_feedback := 'Selection set does not match expected findings.';
      END IF;

    WHEN 'long_form' THEN
      v_submitted_text := COALESCE(p_payload ->> 'text', '');
      v_min_chars := COALESCE((v_challenge.challenge_config ->> 'minChars')::int, 1);
      v_max_chars := COALESCE((v_challenge.challenge_config ->> 'maxChars')::int, 20000);
      IF char_length(btrim(v_submitted_text)) < v_min_chars THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: response must be at least % character(s)', v_min_chars USING ERRCODE = 'P0001';
      END IF;
      IF char_length(v_submitted_text) > v_max_chars THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: response exceeds % character limit', v_max_chars USING ERRCODE = 'P0001';
      END IF;
      v_eval := 'pending_manual';
      v_feedback := 'Submitted for manual evaluation.';

    WHEN 'final_password' THEN
      v_submitted_text := NULLIF(p_payload ->> 'password', '');
      IF v_submitted_text IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: final passcode is required' USING ERRCODE = 'P0001';
      END IF;

      -- Server-side dependency verification (never leaks prerequisite secret internals)
      IF v_cfg.validation_config ? 'requiredLevelIds'
         AND jsonb_typeof(v_cfg.validation_config -> 'requiredLevelIds') = 'array' THEN
        FOR v_req_id IN
          SELECT val::uuid FROM jsonb_array_elements_text(v_cfg.validation_config -> 'requiredLevelIds') AS val
        LOOP
          IF NOT EXISTS (
            SELECT 1
            FROM public.team_level_states dep_lvl
            WHERE dep_lvl.event_id = p_event_id
              AND dep_lvl.team_id = v_team_id
              AND dep_lvl.level_id = v_req_id
              AND dep_lvl.status = 'completed'
          ) THEN
            v_prereq_ok := false;
            EXIT;
          END IF;
        END LOOP;
      END IF;

      IF v_prereq_ok
         AND v_cfg.validation_config ? 'requiredChallengeIds'
         AND jsonb_typeof(v_cfg.validation_config -> 'requiredChallengeIds') = 'array' THEN
        FOR v_req_id IN
          SELECT val::uuid FROM jsonb_array_elements_text(v_cfg.validation_config -> 'requiredChallengeIds') AS val
        LOOP
          IF NOT EXISTS (
            SELECT 1
            FROM public.team_challenge_states dep
            WHERE dep.event_id = p_event_id
              AND dep.team_id = v_team_id
              AND dep.challenge_id = v_req_id
              AND dep.status = 'solved'
          ) THEN
            v_prereq_ok := false;
            EXIT;
          END IF;
        END LOOP;
      END IF;

      IF NOT v_prereq_ok THEN
        v_eval := 'incorrect';
        v_feedback := 'Final challenge dependencies are incomplete. Solve prerequisite challenges first.';
      ELSE
        v_trim := COALESCE((v_cfg.validation_config ->> 'trimWhitespace')::boolean, true);
        v_case_sensitive := COALESCE((v_cfg.validation_config ->> 'caseSensitive')::boolean, true);
        v_submitted_text := public.fn_normalize_text_for_compare(
          v_submitted_text, v_trim, v_case_sensitive, false
        );

        v_expected_hash := NULLIF(v_cfg.validation_config ->> 'expectedHash', '');
        IF v_expected_hash IS NOT NULL THEN
          v_accepted := (extensions.crypt(v_submitted_text, v_expected_hash) = v_expected_hash);
        ELSIF v_cfg.validation_config ? 'expectedPassword' THEN
          v_accepted := (
            v_submitted_text = public.fn_normalize_text_for_compare(
              v_cfg.validation_config ->> 'expectedPassword', v_trim, v_case_sensitive, false
            )
          );
        END IF;

        IF v_accepted THEN
          v_eval := 'correct';
          v_feedback := 'Final challenge passphrase verified.';
        ELSE
          v_eval := 'incorrect';
          v_feedback := 'Invalid final challenge passphrase.';
        END IF;
      END IF;

    ELSE
      RAISE EXCEPTION 'VALIDATION_ERROR: unsupported challenge question type %', v_challenge.question_type USING ERRCODE = 'P0001';
  END CASE;

  v_attempt_no := v_tcs.attempts_used + 1;

  IF v_event.actual_start_at IS NOT NULL THEN
    v_elapsed_ms := GREATEST(
      0,
      FLOOR(EXTRACT(EPOCH FROM (v_now - v_event.actual_start_at)) * 1000)::bigint - v_event.accumulated_pause_ms
    );
  END IF;

  INSERT INTO public.submissions (
    event_id,
    team_id,
    challenge_id,
    submitted_by_user_id,
    idempotency_key,
    attempt_number,
    payload,
    evaluation_status,
    raw_score,
    awarded_delta,
    feedback,
    effective_elapsed_ms,
    submitted_at
  )
  VALUES (
    p_event_id,
    v_team_id,
    p_challenge_id,
    v_user_id,
    p_idempotency_key,
    v_attempt_no,
    p_payload,
    v_eval,
    0.00,
    0.00,
    v_feedback,
    v_elapsed_ms,
    v_now
  )
  RETURNING id INTO v_sub_id;

  IF v_eval = 'correct' THEN
    v_next_chg_status := 'solved';
  ELSIF v_eval = 'pending_manual' THEN
    v_next_chg_status := 'pending_manual_review';
  ELSIF v_effective_attempt_limit IS NOT NULL AND v_attempt_no >= v_effective_attempt_limit THEN
    v_next_chg_status := 'exhausted';
  ELSE
    v_next_chg_status := 'in_progress';
  END IF;

  UPDATE public.team_challenge_states
  SET
    attempts_used = v_attempt_no,
    status = v_next_chg_status,
    first_attempted_at = COALESCE(first_attempted_at, v_now),
    last_submitted_at = v_now,
    solved_at = CASE WHEN v_eval = 'correct' THEN COALESCE(solved_at, v_now) ELSE solved_at END,
    solved_submission_id = CASE WHEN v_eval = 'correct' THEN v_sub_id ELSE solved_submission_id END
  WHERE id = v_tcs.id;

  v_newly_unlocked := public.fn_sync_team_level_progression(p_event_id, v_team_id);

  RETURN jsonb_build_object(
    'idempotentReplay', false,
    'submissionId', v_sub_id,
    'challengeId', p_challenge_id,
    'attemptNumber', v_attempt_no,
    'evaluationStatus', v_eval,
    'challengeStatus', v_next_chg_status,
    'attemptsUsed', v_attempt_no,
    'attemptsRemaining', CASE
      WHEN v_effective_attempt_limit IS NULL THEN NULL
      ELSE GREATEST(0, v_effective_attempt_limit - v_attempt_no)
    END,
    'cooldownUntil', CASE
      WHEN v_effective_cooldown > 0 AND v_next_chg_status = 'in_progress'
      THEN (v_now + (v_effective_cooldown * interval '1 second'))
      ELSE NULL
    END,
    'feedback', v_feedback,
    'newlyUnlockedLevelIds', to_jsonb(COALESCE(v_newly_unlocked, ARRAY[]::uuid[]))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_validate_challenge_response(uuid, uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_validate_challenge_response(uuid, uuid, uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_unlock_challenge_hint(
  p_event_id uuid,
  p_hint_id uuid,
  p_idempotency_key uuid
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
  v_hint public.hints;
  v_challenge public.challenges;
  v_content text;
  v_tls public.team_level_states;
  v_tcs public.team_challenge_states;
  v_existing public.team_hint_unlocks;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: idempotency key is required' USING ERRCODE = 'P0001';
  END IF;

  v_team_id := public.my_active_team_id(p_event_id);
  IF v_team_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: active team membership required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR SHARE;
  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id AND event_id = p_event_id FOR SHARE;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RAISE EXCEPTION 'TEAM_DISQUALIFIED: team account is disabled' USING ERRCODE = '42501';
  END IF;

  IF v_event.status = 'paused' THEN
    RAISE EXCEPTION 'EVENT_PAUSED: event is paused' USING ERRCODE = 'P0001';
  END IF;

  IF v_event.status <> 'live' THEN
    RAISE EXCEPTION 'EVENT_NOT_LIVE: hints can only be unlocked when live' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_hint FROM public.hints WHERE id = p_hint_id AND event_id = p_event_id;
  IF v_hint.id IS NULL OR v_hint.is_published = false THEN
    RAISE EXCEPTION 'NOT_FOUND: hint is unavailable' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_challenge FROM public.challenges WHERE id = v_hint.challenge_id AND event_id = p_event_id;
  IF v_challenge.id IS NULL OR v_challenge.is_published = false THEN
    RAISE EXCEPTION 'CHALLENGE_UNPUBLISHED: parent challenge is unavailable' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_tls
  FROM public.team_level_states tls
  WHERE tls.event_id = p_event_id
    AND tls.team_id = v_team_id
    AND tls.level_id = v_challenge.level_id;

  IF v_tls.id IS NULL OR v_tls.status = 'locked' THEN
    RAISE EXCEPTION 'LEVEL_LOCKED: parent level is locked' USING ERRCODE = '42501';
  END IF;

  SELECT hc.content_markdown
  INTO v_content
  FROM public.hint_contents hc
  WHERE hc.hint_id = v_hint.id
    AND hc.event_id = p_event_id;

  SELECT *
  INTO v_existing
  FROM public.team_hint_unlocks thu
  WHERE thu.team_id = v_team_id
    AND thu.hint_id = v_hint.id;

  IF v_existing.id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'idempotentReplay', true,
      'hintId', v_hint.id,
      'contentMarkdown', COALESCE(v_content, ''),
      'penaltyPointsConfigured', v_hint.penalty_points
    );
  END IF;

  SELECT *
  INTO v_tcs
  FROM public.team_challenge_states tcs
  WHERE tcs.event_id = p_event_id
    AND tcs.team_id = v_team_id
    AND tcs.challenge_id = v_challenge.id;

  IF COALESCE(v_tcs.attempts_used, 0) < v_hint.unlock_after_attempts THEN
    RAISE EXCEPTION 'HINT_PRECONDITION_NOT_MET: requires at least % attempt(s) before unlocking',
      v_hint.unlock_after_attempts
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.team_hint_unlocks (
    event_id,
    team_id,
    hint_id,
    idempotency_key,
    unlocked_by_user_id,
    penalty_applied,
    unlocked_at
  )
  VALUES (
    p_event_id,
    v_team_id,
    v_hint.id,
    p_idempotency_key,
    v_user_id,
    0.00,
    v_now
  )
  ON CONFLICT (team_id, hint_id) DO NOTHING;

  RETURN jsonb_build_object(
    'idempotentReplay', false,
    'hintId', v_hint.id,
    'contentMarkdown', COALESCE(v_content, ''),
    'penaltyPointsConfigured', v_hint.penalty_points
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_unlock_challenge_hint(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_unlock_challenge_hint(uuid, uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Admin Challenge Builder RPCs (Strictly gated by has_event_role event_admin)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_admin_list_manageable_events()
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
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(ev_row), '[]'::jsonb)
  INTO v_events
  FROM (
    SELECT jsonb_build_object(
      'id', e.id,
      'slug', e.slug,
      'title', e.title,
      'status', e.status,
      'eventType', e.event_type,
      'progressionMode', e.progression_mode,
      'organizationName', o.name,
      'levelCount', (SELECT COUNT(*)::int FROM public.levels l WHERE l.event_id = e.id),
      'challengeCount', (SELECT COUNT(*)::int FROM public.challenges c WHERE c.event_id = e.id)
    ) AS ev_row
    FROM public.events e
    JOIN public.organizations o ON o.id = e.organization_id
    WHERE public.has_event_role(e.id, ARRAY['event_admin']::public.event_staff_role[])
    ORDER BY e.created_at DESC
  ) q;

  RETURN jsonb_build_object(
    'authorized', (jsonb_array_length(v_events) > 0 OR public.is_platform_superadmin()),
    'events', v_events
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_list_manageable_events() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_list_manageable_events() TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_get_builder_workspace(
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
  v_event public.events;
  v_levels jsonb := '[]'::jsonb;
  v_challenges jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin or org_admin authorization required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id;
  IF v_event.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: event not found' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(jsonb_agg(lvl_row), '[]'::jsonb)
  INTO v_levels
  FROM (
    SELECT jsonb_build_object(
      'id', l.id,
      'eventId', l.event_id,
      'sortOrder', l.sort_order,
      'code', l.code,
      'title', l.title,
      'description', l.description,
      'storyNarrative', l.story_narrative,
      'isPublished', l.is_published,
      'unlockPolicy', l.unlock_policy,
      'unlockThreshold', l.unlock_threshold,
      'completionRule', l.completion_rule,
      'requiredSolveCount', l.required_solve_count,
      'levelBonusPoints', l.level_bonus_points,
      'timeLimitSeconds', l.time_limit_seconds,
      'version', l.version
    ) AS lvl_row
    FROM public.levels l
    WHERE l.event_id = p_event_id
    ORDER BY l.sort_order ASC
  ) q;

  SELECT COALESCE(jsonb_agg(chg_row), '[]'::jsonb)
  INTO v_challenges
  FROM (
    SELECT jsonb_build_object(
      'id', c.id,
      'eventId', c.event_id,
      'levelId', c.level_id,
      'sortOrder', c.sort_order,
      'title', c.title,
      'instructions', c.instructions,
      'promptMarkdown', c.prompt_markdown,
      'codeSnippet', c.code_snippet,
      'codeLanguage', c.code_language,
      'questionType', c.question_type,
      'optionsJson', c.options_json,
      'evaluationMode', c.evaluation_mode,
      'difficulty', c.difficulty,
      'isRequired', c.is_required,
      'isPublished', c.is_published,
      'advanceOnManualSubmit', c.advance_on_manual_submit,
      'maxPoints', c.max_points,
      'attemptLimit', c.attempt_limit,
      'cooldownSeconds', c.cooldown_seconds,
      'timeLimitSeconds', c.time_limit_seconds,
      'allowResubmitAfterSolve', c.allow_resubmit_after_solve,
      'challengeConfig', c.challenge_config,
      'validationConfig', COALESCE(cac.validation_config, '{}'::jsonb),
      'version', c.version,
      'hints', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', h.id,
            'sortOrder', h.sort_order,
            'title', h.title,
            'penaltyPoints', h.penalty_points,
            'unlockAfterAttempts', h.unlock_after_attempts,
            'unlockAfterSeconds', h.unlock_after_seconds,
            'isPublished', h.is_published,
            'contentMarkdown', COALESCE(hc.content_markdown, '')
          )
          ORDER BY h.sort_order ASC
        )
        FROM public.hints h
        LEFT JOIN public.hint_contents hc ON hc.hint_id = h.id
        WHERE h.challenge_id = c.id
      ), '[]'::jsonb)
    ) AS chg_row
    FROM public.challenges c
    LEFT JOIN public.challenge_answer_configs cac
      ON cac.challenge_id = c.id AND cac.event_id = c.event_id
    WHERE c.event_id = p_event_id
    ORDER BY c.sort_order ASC
  ) q2;

  RETURN jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event.id,
      'slug', v_event.slug,
      'title', v_event.title,
      'status', v_event.status,
      'progressionMode', v_event.progression_mode,
      'timerMode', v_event.timer_mode
    ),
    'levels', v_levels,
    'challenges', v_challenges
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_get_builder_workspace(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_get_builder_workspace(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_upsert_level(
  p_event_id uuid,
  p_level_data jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_id uuid := NULLIF(p_level_data ->> 'id', '')::uuid;
  v_sort_order int;
  v_code text;
  v_title text;
  v_result public.levels;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin role required' USING ERRCODE = '42501';
  END IF;

  v_code := NULLIF(btrim(p_level_data ->> 'code'), '');
  v_title := NULLIF(btrim(p_level_data ->> 'title'), '');

  IF v_code IS NULL OR v_title IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: level code and title are required' USING ERRCODE = 'P0001';
  END IF;

  IF v_id IS NULL THEN
    SELECT COALESCE(MAX(l.sort_order), 0) + 1
    INTO v_sort_order
    FROM public.levels l
    WHERE l.event_id = p_event_id;

    INSERT INTO public.levels (
      event_id,
      sort_order,
      code,
      title,
      description,
      story_narrative,
      is_published,
      unlock_policy,
      unlock_threshold,
      completion_rule,
      required_solve_count,
      level_bonus_points,
      time_limit_seconds
    )
    VALUES (
      p_event_id,
      COALESCE(NULLIF(p_level_data ->> 'sortOrder', '')::int, v_sort_order),
      v_code,
      v_title,
      COALESCE(p_level_data ->> 'description', ''),
      COALESCE(p_level_data ->> 'storyNarrative', ''),
      COALESCE((p_level_data ->> 'isPublished')::boolean, false),
      COALESCE(NULLIF(p_level_data ->> 'unlockPolicy', ''), 'previous_level_completed')::public.unlock_policy,
      COALESCE(p_level_data -> 'unlockThreshold', '{}'::jsonb),
      COALESCE(NULLIF(p_level_data ->> 'completionRule', ''), 'all_required')::public.level_completion_rule,
      NULLIF(p_level_data ->> 'requiredSolveCount', '')::int,
      COALESCE(NULLIF(p_level_data ->> 'levelBonusPoints', '')::numeric, 0.00),
      NULLIF(p_level_data ->> 'timeLimitSeconds', '')::int
    )
    RETURNING * INTO v_result;
  ELSE
    UPDATE public.levels
    SET
      code = v_code,
      title = v_title,
      description = COALESCE(p_level_data ->> 'description', description),
      story_narrative = COALESCE(p_level_data ->> 'storyNarrative', story_narrative),
      is_published = COALESCE((p_level_data ->> 'isPublished')::boolean, is_published),
      unlock_policy = COALESCE(
        NULLIF(p_level_data ->> 'unlockPolicy', '')::public.unlock_policy,
        unlock_policy
      ),
      unlock_threshold = COALESCE(p_level_data -> 'unlockThreshold', unlock_threshold),
      completion_rule = COALESCE(
        NULLIF(p_level_data ->> 'completionRule', '')::public.level_completion_rule,
        completion_rule
      ),
      required_solve_count = CASE
        WHEN p_level_data ? 'requiredSolveCount' THEN NULLIF(p_level_data ->> 'requiredSolveCount', '')::int
        ELSE required_solve_count
      END,
      level_bonus_points = COALESCE(NULLIF(p_level_data ->> 'levelBonusPoints', '')::numeric, level_bonus_points),
      time_limit_seconds = CASE
        WHEN p_level_data ? 'timeLimitSeconds' THEN NULLIF(p_level_data ->> 'timeLimitSeconds', '')::int
        ELSE time_limit_seconds
      END
    WHERE id = v_id
      AND event_id = p_event_id
    RETURNING * INTO v_result;

    IF v_result.id IS NULL THEN
      RAISE EXCEPTION 'NOT_FOUND: level does not belong to event' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'id', v_result.id,
    'sortOrder', v_result.sort_order,
    'version', v_result.version
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_upsert_level(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_upsert_level(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_reorder_levels(
  p_event_id uuid,
  p_ordered_level_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_idx int := 1;
  v_lvl_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin role required' USING ERRCODE = '42501';
  END IF;

  FOREACH v_lvl_id IN ARRAY p_ordered_level_ids
  LOOP
    UPDATE public.levels
    SET sort_order = v_idx
    WHERE id = v_lvl_id AND event_id = p_event_id;
    v_idx := v_idx + 1;
  END LOOP;

  RETURN jsonb_build_object('reorderedCount', array_length(p_ordered_level_ids, 1));
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_reorder_levels(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_reorder_levels(uuid, uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_upsert_challenge(
  p_event_id uuid,
  p_level_id uuid,
  p_challenge_meta jsonb,
  p_answer_config jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_id uuid := NULLIF(p_challenge_meta ->> 'id', '')::uuid;
  v_qtype public.question_type := (p_challenge_meta ->> 'questionType')::public.question_type;
  v_eval_mode public.evaluation_mode := COALESCE(
    NULLIF(p_challenge_meta ->> 'evaluationMode', '')::public.evaluation_mode,
    CASE WHEN v_qtype = 'long_form' THEN 'manual'::public.evaluation_mode ELSE 'auto'::public.evaluation_mode END
  );
  v_title text := NULLIF(btrim(p_challenge_meta ->> 'title'), '');
  v_prompt text := COALESCE(p_challenge_meta ->> 'promptMarkdown', '');
  v_sort_order int;
  v_res public.challenges;
  v_options jsonb := p_challenge_meta -> 'optionsJson';
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin role required' USING ERRCODE = '42501';
  END IF;

  IF v_title IS NULL OR char_length(btrim(v_prompt)) < 1 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: challenge title and promptMarkdown are required' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.levels l WHERE l.id = p_level_id AND l.event_id = p_event_id) THEN
    RAISE EXCEPTION 'NOT_FOUND: target level does not belong to event' USING ERRCODE = 'P0001';
  END IF;

  IF v_options IS NOT NULL AND v_options::text ~* '"is_correct"' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: optionsJson must never include is_correct markers' USING ERRCODE = 'P0001';
  END IF;

  IF v_qtype IN ('multiple_choice', 'multi_select') THEN
    IF v_options IS NULL OR jsonb_typeof(v_options) <> 'array' OR jsonb_array_length(v_options) < 2 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: choice challenges require at least 2 options' USING ERRCODE = 'P0001';
    END IF;
    IF v_qtype = 'multiple_choice' AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(v_options) AS opt
      WHERE (opt ->> 'id') = (p_answer_config ->> 'correctOptionId')
    ) THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: correctOptionId must match a configured choice option id' USING ERRCODE = 'P0001';
    END IF;
    IF v_qtype = 'multi_select' AND (
      jsonb_typeof(p_answer_config -> 'correctOptionIds') <> 'array'
      OR jsonb_array_length(p_answer_config -> 'correctOptionIds') < 1
      OR EXISTS (
        SELECT 1
        FROM jsonb_array_elements_text(p_answer_config -> 'correctOptionIds') AS cid
        WHERE NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(v_options) AS opt WHERE (opt ->> 'id') = cid
        )
      )
    ) THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: correctOptionIds must contain valid configured option ids' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF v_qtype = 'numeric' AND v_eval_mode = 'auto' THEN
    BEGIN
      PERFORM (p_answer_config ->> 'expected')::numeric;
      IF NULLIF(btrim(p_answer_config ->> 'expected'), '') IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: expected numeric value is required' USING ERRCODE = 'P0001';
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: expected answer must be numeric' USING ERRCODE = 'P0001';
    END;
  END IF;

  IF v_id IS NULL THEN
    SELECT COALESCE(MAX(c.sort_order), 0) + 1
    INTO v_sort_order
    FROM public.challenges c
    WHERE c.level_id = p_level_id AND c.event_id = p_event_id;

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
      attempt_limit,
      cooldown_seconds,
      time_limit_seconds,
      allow_resubmit_after_solve,
      challenge_config
    )
    VALUES (
      p_event_id,
      p_level_id,
      COALESCE(NULLIF(p_challenge_meta ->> 'sortOrder', '')::int, v_sort_order),
      v_title,
      COALESCE(p_challenge_meta ->> 'instructions', ''),
      v_prompt,
      NULLIF(p_challenge_meta ->> 'codeSnippet', ''),
      NULLIF(p_challenge_meta ->> 'codeLanguage', ''),
      v_qtype,
      v_options,
      v_eval_mode,
      COALESCE(NULLIF(p_challenge_meta ->> 'difficulty', ''), 'standard'),
      COALESCE((p_challenge_meta ->> 'isRequired')::boolean, true),
      COALESCE((p_challenge_meta ->> 'isPublished')::boolean, false),
      COALESCE((p_challenge_meta ->> 'advanceOnManualSubmit')::boolean, false),
      COALESCE(NULLIF(p_challenge_meta ->> 'maxPoints', '')::numeric, 100.00),
      NULLIF(p_challenge_meta ->> 'attemptLimit', '')::int,
      NULLIF(p_challenge_meta ->> 'cooldownSeconds', '')::int,
      NULLIF(p_challenge_meta ->> 'timeLimitSeconds', '')::int,
      COALESCE((p_challenge_meta ->> 'allowResubmitAfterSolve')::boolean, false),
      COALESCE(p_challenge_meta -> 'challengeConfig', '{}'::jsonb)
    )
    RETURNING * INTO v_res;
  ELSE
    UPDATE public.challenges
    SET
      level_id = p_level_id,
      title = v_title,
      instructions = COALESCE(p_challenge_meta ->> 'instructions', instructions),
      prompt_markdown = v_prompt,
      code_snippet = CASE
        WHEN p_challenge_meta ? 'codeSnippet' THEN NULLIF(p_challenge_meta ->> 'codeSnippet', '')
        ELSE code_snippet
      END,
      code_language = CASE
        WHEN p_challenge_meta ? 'codeLanguage' THEN NULLIF(p_challenge_meta ->> 'codeLanguage', '')
        ELSE code_language
      END,
      question_type = v_qtype,
      options_json = v_options,
      evaluation_mode = v_eval_mode,
      difficulty = COALESCE(NULLIF(p_challenge_meta ->> 'difficulty', ''), difficulty),
      is_required = COALESCE((p_challenge_meta ->> 'isRequired')::boolean, is_required),
      is_published = COALESCE((p_challenge_meta ->> 'isPublished')::boolean, is_published),
      advance_on_manual_submit = COALESCE(
        (p_challenge_meta ->> 'advanceOnManualSubmit')::boolean,
        advance_on_manual_submit
      ),
      max_points = COALESCE(NULLIF(p_challenge_meta ->> 'maxPoints', '')::numeric, max_points),
      attempt_limit = CASE
        WHEN p_challenge_meta ? 'attemptLimit' THEN NULLIF(p_challenge_meta ->> 'attemptLimit', '')::int
        ELSE attempt_limit
      END,
      cooldown_seconds = CASE
        WHEN p_challenge_meta ? 'cooldownSeconds' THEN NULLIF(p_challenge_meta ->> 'cooldownSeconds', '')::int
        ELSE cooldown_seconds
      END,
      time_limit_seconds = CASE
        WHEN p_challenge_meta ? 'timeLimitSeconds' THEN NULLIF(p_challenge_meta ->> 'timeLimitSeconds', '')::int
        ELSE time_limit_seconds
      END,
      allow_resubmit_after_solve = COALESCE(
        (p_challenge_meta ->> 'allowResubmitAfterSolve')::boolean,
        allow_resubmit_after_solve
      ),
      challenge_config = COALESCE(p_challenge_meta -> 'challengeConfig', challenge_config)
    WHERE id = v_id
      AND event_id = p_event_id
    RETURNING * INTO v_res;

    IF v_res.id IS NULL THEN
      RAISE EXCEPTION 'NOT_FOUND: challenge not found in event' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  INSERT INTO public.challenge_answer_configs (
    challenge_id,
    event_id,
    validation_config,
    updated_by
  )
  VALUES (
    v_res.id,
    p_event_id,
    COALESCE(p_answer_config, '{}'::jsonb),
    v_user_id
  )
  ON CONFLICT (challenge_id)
  DO UPDATE SET
    validation_config = EXCLUDED.validation_config,
    updated_by = v_user_id,
    answer_schema_version = public.challenge_answer_configs.answer_schema_version + 1;

  RETURN jsonb_build_object(
    'id', v_res.id,
    'version', v_res.version,
    'sortOrder', v_res.sort_order
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_upsert_challenge(uuid, uuid, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_upsert_challenge(uuid, uuid, jsonb, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_reorder_challenges(
  p_event_id uuid,
  p_level_id uuid,
  p_ordered_challenge_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_idx int := 1;
  v_chg_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin role required' USING ERRCODE = '42501';
  END IF;

  FOREACH v_chg_id IN ARRAY p_ordered_challenge_ids
  LOOP
    UPDATE public.challenges
    SET sort_order = v_idx
    WHERE id = v_chg_id
      AND event_id = p_event_id
      AND level_id = p_level_id;
    v_idx := v_idx + 1;
  END LOOP;

  RETURN jsonb_build_object('reorderedCount', array_length(p_ordered_challenge_ids, 1));
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_reorder_challenges(uuid, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_reorder_challenges(uuid, uuid, uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_set_challenge_published(
  p_event_id uuid,
  p_challenge_id uuid,
  p_is_published boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_res public.challenges;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin role required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.challenges
  SET is_published = p_is_published
  WHERE id = p_challenge_id
    AND event_id = p_event_id
  RETURNING * INTO v_res;

  IF v_res.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: challenge not found' USING ERRCODE = 'P0001';
  END IF;

  RETURN jsonb_build_object(
    'id', v_res.id,
    'isPublished', v_res.is_published,
    'version', v_res.version
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_set_challenge_published(uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_set_challenge_published(uuid, uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_upsert_hint(
  p_event_id uuid,
  p_challenge_id uuid,
  p_hint_meta jsonb,
  p_content_markdown text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_hint_id uuid := NULLIF(p_hint_meta ->> 'id', '')::uuid;
  v_title text := NULLIF(btrim(p_hint_meta ->> 'title'), '');
  v_sort_order int;
  v_res public.hints;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin role required' USING ERRCODE = '42501';
  END IF;

  IF v_title IS NULL OR char_length(btrim(COALESCE(p_content_markdown, ''))) < 1 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: hint title and content markdown are required' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.challenges c WHERE c.id = p_challenge_id AND c.event_id = p_event_id
  ) THEN
    RAISE EXCEPTION 'NOT_FOUND: challenge not found in event' USING ERRCODE = 'P0001';
  END IF;

  IF v_hint_id IS NULL THEN
    SELECT COALESCE(MAX(h.sort_order), 0) + 1
    INTO v_sort_order
    FROM public.hints h
    WHERE h.challenge_id = p_challenge_id AND h.event_id = p_event_id;

    INSERT INTO public.hints (
      event_id,
      challenge_id,
      sort_order,
      title,
      penalty_points,
      unlock_after_attempts,
      unlock_after_seconds,
      is_published
    )
    VALUES (
      p_event_id,
      p_challenge_id,
      COALESCE(NULLIF(p_hint_meta ->> 'sortOrder', '')::int, v_sort_order),
      v_title,
      COALESCE(NULLIF(p_hint_meta ->> 'penaltyPoints', '')::numeric, 0.00),
      COALESCE(NULLIF(p_hint_meta ->> 'unlockAfterAttempts', '')::int, 0),
      COALESCE(NULLIF(p_hint_meta ->> 'unlockAfterSeconds', '')::int, 0),
      COALESCE((p_hint_meta ->> 'isPublished')::boolean, true)
    )
    RETURNING * INTO v_res;
  ELSE
    UPDATE public.hints
    SET
      title = v_title,
      penalty_points = COALESCE(NULLIF(p_hint_meta ->> 'penaltyPoints', '')::numeric, penalty_points),
      unlock_after_attempts = COALESCE(
        NULLIF(p_hint_meta ->> 'unlockAfterAttempts', '')::int,
        unlock_after_attempts
      ),
      unlock_after_seconds = COALESCE(
        NULLIF(p_hint_meta ->> 'unlockAfterSeconds', '')::int,
        unlock_after_seconds
      ),
      is_published = COALESCE((p_hint_meta ->> 'isPublished')::boolean, is_published)
    WHERE id = v_hint_id
      AND challenge_id = p_challenge_id
      AND event_id = p_event_id
    RETURNING * INTO v_res;

    IF v_res.id IS NULL THEN
      RAISE EXCEPTION 'NOT_FOUND: hint not found for challenge' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  INSERT INTO public.hint_contents (hint_id, event_id, content_markdown)
  VALUES (v_res.id, p_event_id, p_content_markdown)
  ON CONFLICT (hint_id)
  DO UPDATE SET content_markdown = EXCLUDED.content_markdown;

  RETURN jsonb_build_object(
    'id', v_res.id,
    'sortOrder', v_res.sort_order
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_upsert_hint(uuid, uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_upsert_hint(uuid, uuid, jsonb, text) TO authenticated;
