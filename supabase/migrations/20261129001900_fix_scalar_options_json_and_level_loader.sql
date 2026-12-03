-- ============================================================================
-- Migration: 20261129001900_fix_scalar_options_json_and_level_loader.sql
-- Purpose:   Fix PostgreSQL "cannot extract elements from a scalar" error when
--            challenges store JSON `'null'::jsonb` instead of SQL NULL in
--            `public.challenges.options_json`, normalize existing rows safely
--            without losing any records, and harden upsert/detail RPCs.
-- Depends:   20261129001800_reopen_closed_event_to_live.sql
-- ============================================================================

-- 1. Normalize any existing scalar/jsonb-null options_json or challenge_config rows safely
UPDATE public.challenges
SET
  options_json = CASE
    WHEN options_json IS NOT NULL AND jsonb_typeof(options_json) = 'array' THEN options_json
    ELSE NULL
  END,
  challenge_config = CASE
    WHEN challenge_config IS NOT NULL AND jsonb_typeof(challenge_config) = 'object' THEN challenge_config
    ELSE '{}'::jsonb
  END
WHERE (options_json IS NOT NULL AND jsonb_typeof(options_json) <> 'array')
   OR (challenge_config IS NULL OR jsonb_typeof(challenge_config) <> 'object');

-- 2. Harden rpc_get_team_level_detail against non-array options_json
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

-- 3. Prevent rpc_admin_upsert_challenge from storing JSON 'null'::jsonb as options_json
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
  v_options jsonb := CASE
    WHEN p_challenge_meta ? 'optionsJson' AND jsonb_typeof(p_challenge_meta -> 'optionsJson') = 'array'
      THEN p_challenge_meta -> 'optionsJson'
    ELSE NULL
  END;
  v_config jsonb := CASE
    WHEN p_challenge_meta ? 'challengeConfig' AND jsonb_typeof(p_challenge_meta -> 'challengeConfig') = 'object'
      THEN p_challenge_meta -> 'challengeConfig'
    ELSE '{}'::jsonb
  END;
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
      v_config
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
      challenge_config = CASE
        WHEN p_challenge_meta ? 'challengeConfig' THEN v_config
        ELSE challenge_config
      END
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
    CASE
      WHEN p_answer_config IS NOT NULL AND jsonb_typeof(p_answer_config) = 'object' THEN p_answer_config
      ELSE '{}'::jsonb
    END,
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
