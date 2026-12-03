-- ============================================================================
-- TEKACE Event Engine — EventType / Duration RPC Parameters + Interactive Simulations
-- 1. Updates rpc_get_team_levels, rpc_get_team_level_detail, rpc_get_team_activities,
--    rpc_get_team_activity_detail, and rpc_admin_get_builder_workspace to include
--    accurate 'eventType' and 'teamDurationSeconds' parameters from public.events.
-- 2. Idempotently enriches existing starter challenges lacking challenge_config.simulation
--    and upgrades un-attempted Minute-to-Win-It Big-O rounds to interactive tile sorting.
-- ============================================================================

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
      'eventType', v_event.event_type,
      'status', v_event.status,
      'timerMode', v_event.timer_mode,
      'teamDurationSeconds', v_event.team_duration_seconds,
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
        'eventType', v_event.event_type,
        'status', v_event.status,
        'timerMode', v_event.timer_mode,
        'teamDurationSeconds', v_event.team_duration_seconds,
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
        WHEN c.options_json IS NULL OR jsonb_typeof(c.options_json) <> 'array' THEN NULL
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
      'challengeConfig', CASE
        WHEN c.challenge_config IS NOT NULL AND jsonb_typeof(c.challenge_config) = 'object' THEN c.challenge_config
        ELSE '{}'::jsonb
      END,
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
      'eventType', v_event.event_type,
      'status', v_event.status,
      'timerMode', v_event.timer_mode,
      'teamDurationSeconds', v_event.team_duration_seconds,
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

CREATE OR REPLACE FUNCTION public.rpc_get_team_activities(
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
  v_snap public.team_score_snapshots;
  v_remaining_ms bigint;
  v_activities jsonb := '[]'::jsonb;
  v_act public.activities;
  v_tas public.team_activity_states;
  v_latest public.activity_submissions;
  v_avail jsonb;
  v_asset_count int;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_event_id IS NOT NULL THEN
    SELECT tm.team_id, tm.event_id, tm.member_role
    INTO v_target
    FROM public.team_members tm
    JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
    WHERE tm.user_id = v_user_id
      AND tm.status = 'active'
      AND tm.event_id = p_event_id
    LIMIT 1;
  ELSE
    SELECT tm.team_id, tm.event_id, tm.member_role
    INTO v_target
    FROM public.team_members tm
    JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
    JOIN public.events e ON e.id = t.event_id
    WHERE tm.user_id = v_user_id
      AND tm.status = 'active'
      AND e.status IN ('published', 'live', 'paused', 'closed')
    ORDER BY
      CASE e.status WHEN 'live' THEN 1 WHEN 'paused' THEN 2 WHEN 'published' THEN 3 ELSE 4 END,
      tm.joined_at DESC
    LIMIT 1;
  END IF;

  IF v_target.team_id IS NULL THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', CASE WHEN p_event_id IS NOT NULL THEN 'FORBIDDEN' ELSE 'NO_TEAM' END,
      'reason', 'No active team membership found for the selected event.',
      'serverNow', v_now,
      'activities', '[]'::jsonb
    );
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = v_target.event_id;
  SELECT * INTO v_team FROM public.teams WHERE id = v_target.team_id AND event_id = v_target.event_id;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'TEAM_DISQUALIFIED',
      'reason', COALESCE(v_team.disqualification_reason, 'Team access disabled by organizers.'),
      'serverNow', v_now,
      'activities', '[]'::jsonb
    );
  END IF;

  v_remaining_ms := public.fn_compute_event_remaining_ms(v_event, v_team, v_now);

  SELECT *
  INTO v_snap
  FROM public.team_score_snapshots s
  WHERE s.team_id = v_team.id AND s.event_id = v_event.id;

  FOR v_act IN
    SELECT *
    FROM public.activities a
    WHERE a.event_id = v_event.id
      AND a.is_published = true
    ORDER BY a.display_order ASC, a.created_at ASC
  LOOP
    SELECT *
    INTO v_tas
    FROM public.team_activity_states tas
    WHERE tas.event_id = v_event.id
      AND tas.team_id = v_team.id
      AND tas.activity_id = v_act.id;

    v_latest := NULL;
    IF v_tas.latest_submission_id IS NOT NULL THEN
      SELECT *
      INTO v_latest
      FROM public.activity_submissions s
      WHERE s.id = v_tas.latest_submission_id;
    END IF;

    SELECT COUNT(*)::int
    INTO v_asset_count
    FROM public.storage_objects so
    WHERE so.event_id = v_event.id
      AND so.activity_id = v_act.id
      AND so.bucket_kind = 'event_task_assets'
      AND so.retention_status = 'active';

    v_avail := public.fn_compute_activity_availability(v_act, v_event, v_team.id, v_now);

    v_activities := v_activities || jsonb_build_array(
      jsonb_build_object(
        'id', v_act.id,
        'eventId', v_act.event_id,
        'code', v_act.code,
        'title', v_act.title,
        'description', v_act.description,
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
        'taskAssetCount', v_asset_count,
        'teamState', jsonb_build_object(
          'currentStatus', COALESCE(v_tas.current_status, 'not_started'::public.activity_submission_status),
          'submissionCount', COALESCE(v_tas.submission_count, 0),
          'bestAwardedPoints', COALESCE(v_tas.best_awarded_points, 0.00),
          'lastSubmittedAt', v_tas.last_submitted_at,
          'isResultReleased', COALESCE(v_latest.is_result_released, false),
          'releasedAwardedScore', CASE WHEN COALESCE(v_latest.is_result_released, false) THEN v_latest.awarded_score ELSE NULL END
        )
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
      'memberRole', v_target.member_role
    ),
    'event', jsonb_build_object(
      'id', v_event.id,
      'slug', v_event.slug,
      'title', v_event.title,
      'eventType', v_event.event_type,
      'status', v_event.status,
      'timerMode', v_event.timer_mode,
      'teamDurationSeconds', v_event.team_duration_seconds,
      'remainingMs', v_remaining_ms
    ),
    'scoreSnapshot', jsonb_build_object(
      'effectiveScore', COALESCE(v_snap.effective_score, 0.00),
      'rawLedgerSum', COALESCE(v_snap.raw_ledger_sum, 0.00),
      'solvedCount', COALESCE(v_snap.solved_count, 0),
      'levelsCompletedCount', COALESCE(v_snap.levels_completed_count, 0)
    ),
    'activities', v_activities
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_team_activities(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_team_activities(uuid) TO authenticated;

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
      'eventType', v_event.event_type,
      'status', v_event.status,
      'timerMode', v_event.timer_mode,
      'teamDurationSeconds', v_event.team_duration_seconds,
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
    JOIN public.levels l
      ON l.id = c.level_id
    LEFT JOIN public.challenge_answer_configs cac
      ON cac.challenge_id = c.id AND cac.event_id = c.event_id
    WHERE c.event_id = p_event_id
    ORDER BY l.sort_order ASC, c.sort_order ASC
  ) q2;

  RETURN jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event.id,
      'slug', v_event.slug,
      'title', v_event.title,
      'eventType', v_event.event_type,
      'status', v_event.status,
      'progressionMode', v_event.progression_mode,
      'timerMode', v_event.timer_mode,
      'teamDurationSeconds', v_event.team_duration_seconds
    ),
    'levels', v_levels,
    'challenges', v_challenges
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_get_builder_workspace(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_get_builder_workspace(uuid) TO authenticated;

-- Idempotent simulation backfill for existing starter challenges lacking challenge_config.simulation
UPDATE public.challenges
SET challenge_config = jsonb_set(
  COALESCE(challenge_config, '{}'::jsonb),
  '{simulation}',
  jsonb_build_object(
    'kind', 'connection_board',
    'title', 'Interactive Clue Synthesis Board',
    'categoryHint', 'Operating System Architecture'
  ),
  true
)
WHERE title = 'Clue Quartet #1 · Operating System Kernel'
  AND NOT (COALESCE(challenge_config, '{}'::jsonb) ? 'simulation');

UPDATE public.challenges
SET challenge_config = jsonb_set(
  COALESCE(challenge_config, '{}'::jsonb),
  '{simulation}',
  jsonb_build_object(
    'kind', 'connection_board',
    'title', 'Network Stack Synthesis Board',
    'categoryHint', 'Internet & Transport Protocols'
  ),
  true
)
WHERE title = 'Clue Quartet #2 · Network Backbone'
  AND NOT (COALESCE(challenge_config, '{}'::jsonb) ? 'simulation');

UPDATE public.challenges
SET challenge_config = jsonb_set(
  COALESCE(challenge_config, '{}'::jsonb),
  '{simulation}',
  jsonb_build_object(
    'kind', 'logo_spotlight',
    'title', 'Brand Focus Spotlight',
    'clueTag', 'Container Orchestration',
    'effectMode', 'spotlight'
  ),
  true
)
WHERE title LIKE 'Logo #%'
  AND NOT (COALESCE(challenge_config, '{}'::jsonb) ? 'simulation');

UPDATE public.challenges
SET challenge_config = jsonb_set(
  COALESCE(challenge_config, '{}'::jsonb),
  '{simulation}',
  jsonb_build_object(
    'kind', 'forensic_terminal',
    'hostname', 'node-404.campus.internal',
    'caseId', 'CASE-404',
    'logs', jsonb_build_array(
      jsonb_build_object('ts', '02:13:58', 'level', 'INFO', 'line', 'systemd[1]: Daily telemetry rotation ok.'),
      jsonb_build_object('ts', '02:14:04', 'level', 'WARN', 'line', 'audit: pid=4049 binary=/memfd:phantom (deleted) opened AF_INET'),
      jsonb_build_object('ts', '02:14:07', 'level', 'ALERT', 'line', 'netstat: tcp LISTEN 0100007F:7A69 fd=7 inode=918204 uid=0')
    ),
    'processTree', jsonb_build_array(
      jsonb_build_object('pid', 1, 'ppid', 0, 'cmd', '/sbin/init (systemd)', 'state', 'normal'),
      jsonb_build_object('pid', 812, 'ppid', 1, 'cmd', '/usr/sbin/crond -n', 'state', 'normal'),
      jsonb_build_object('pid', 4049, 'ppid', 812, 'cmd', '/memfd:phantom (deleted)', 'state', 'phantom')
    ),
    'hexRows', jsonb_build_array(
      jsonb_build_object('offset', '0x0040', 'hex', '01 00 00 7F  7A 69', 'ascii', '....zi', 'note', 'Loopback 127.0.0.1 + TCP port bytes')
    )
  ),
  true
)
WHERE title LIKE 'Anomaly Evidence%'
  AND NOT (COALESCE(challenge_config, '{}'::jsonb) ? 'simulation');

UPDATE public.challenges
SET challenge_config = jsonb_set(
  COALESCE(challenge_config, '{}'::jsonb),
  '{simulation}',
  jsonb_build_object(
    'kind', 'soc_code_red',
    'incidentId', 'CODE-RED-60 · AUTH BREACH',
    'exfilSeries', jsonb_build_array(14, 29, 47, 68, 91),
    'attackVectors', jsonb_build_array(
      jsonb_build_object('id', 'vec_raw', 'label', 'Run Unpatched: ${input}', 'querySample', 'SELECT * FROM users WHERE email = '''' OR ''1''=''1''', 'safePatch', false, 'simulationOutput', 'CRITICAL BREACH: WHERE clause evaluates TRUE -> admin row leaked!'),
      jsonb_build_object('id', 'vec_param', 'label', 'Test Parameterized Prepared Statement ($1)', 'querySample', 'SELECT * FROM users WHERE email = $1', 'safePatch', true, 'simulationOutput', 'CONTAINED: Input bound strictly as literal string. Zero unauthorized rows.')
    )
  ),
  true
)
WHERE title LIKE 'Incident #1 · Stop SQL Injection Bypass%'
  AND NOT (COALESCE(challenge_config, '{}'::jsonb) ? 'simulation');
