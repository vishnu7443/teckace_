-- ============================================================================
-- Migration: 20261129000800_team_identity_and_clock_rpc.sql
-- Purpose:   Server-authoritative clock sync and team identity/dashboard
--            context resolution RPCs for Phase 3 Team Authentication Portal.
--            Strictly derives team identity from auth.uid() and never accepts
--            client-supplied team IDs or writes gameplay/scoring state.
-- Depends:   20261129000700_rls_and_security_boundaries.sql
-- ============================================================================

-- 1. Authoritative server timestamp for client clock-skew calibration
CREATE OR REPLACE FUNCTION public.rpc_get_server_time()
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT pg_catalog.now();
$$;

REVOKE ALL ON FUNCTION public.rpc_get_server_time() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_server_time() TO anon, authenticated;

-- 2. Server-derived team identity, event eligibility & dashboard summary
CREATE OR REPLACE FUNCTION public.rpc_resolve_team_portal_context(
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
  v_now timestamptz := pg_catalog.now();
  v_profile jsonb;
  v_registrations jsonb := '[]'::jsonb;
  v_target record;
  v_effective_now timestamptz;
  v_global_remaining_ms bigint := NULL;
  v_team_elapsed_ms bigint := 0;
  v_team_remaining_ms bigint := NULL;
  v_remaining_ms bigint := NULL;
  v_available_levels int := 0;
  v_completed_levels int := 0;
  v_progress_pct numeric(5, 2) := 0.00;
  v_effective_score numeric(12, 2) := 0.00;
  v_announcements jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required'
      USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'userId', p.id,
    'displayName', p.display_name,
    'email', p.email
  )
  INTO v_profile
  FROM public.profiles p
  WHERE p.id = v_user_id;

  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: user profile missing'
      USING ERRCODE = '42501';
  END IF;

  -- Collect all active team registrations for the authenticated user
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'eventId', e.id,
        'eventSlug', e.slug,
        'eventTitle', e.title,
        'eventStatus', e.status,
        'organizationName', o.name,
        'teamId', t.id,
        'teamName', t.name,
        'teamStatus', t.status,
        'memberRole', tm.member_role
      )
      ORDER BY
        CASE e.status
          WHEN 'live' THEN 1
          WHEN 'paused' THEN 2
          WHEN 'published' THEN 3
          WHEN 'closed' THEN 4
          ELSE 5
        END,
        tm.joined_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_registrations
  FROM public.team_members tm
  JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
  JOIN public.events e ON e.id = tm.event_id
  JOIN public.organizations o ON o.id = e.organization_id
  WHERE tm.user_id = v_user_id
    AND tm.status = 'active'
    AND o.status = 'active';

  IF jsonb_array_length(v_registrations) = 0 THEN
    RETURN jsonb_build_object(
      'resolutionStatus', 'no_team_membership',
      'serverNow', v_now,
      'profile', v_profile,
      'registrations', v_registrations,
      'activeContext', NULL,
      'statusDetail', NULL
    );
  END IF;

  -- Resolve target registration strictly for auth.uid()
  IF p_event_id IS NOT NULL THEN
    SELECT
      tm.member_role,
      tm.joined_at,
      t.id AS team_id,
      t.name AS team_name,
      t.status AS team_status,
      t.disqualification_reason,
      t.started_at AS team_started_at,
      t.pause_baseline_ms,
      t.bonus_time_ms,
      e.id AS event_id,
      e.slug AS event_slug,
      e.title AS event_title,
      e.status AS event_status,
      e.event_type,
      e.timer_mode,
      e.scheduled_start_at,
      e.scheduled_end_at,
      e.actual_start_at,
      e.actual_end_at,
      e.paused_at,
      e.accumulated_pause_ms,
      e.team_duration_seconds,
      o.name AS organization_name,
      o.status AS organization_status
    INTO v_target
    FROM public.team_members tm
    JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
    JOIN public.events e ON e.id = tm.event_id
    JOIN public.organizations o ON o.id = e.organization_id
    WHERE tm.user_id = v_user_id
      AND tm.status = 'active'
      AND tm.event_id = p_event_id
      AND o.status = 'active'
    LIMIT 1;

    IF v_target IS NULL THEN
      RETURN jsonb_build_object(
        'resolutionStatus', 'unauthorized_event',
        'serverNow', v_now,
        'profile', v_profile,
        'registrations', v_registrations,
        'activeContext', NULL,
        'statusDetail', jsonb_build_object(
          'requestedEventId', p_event_id,
          'reason', 'Your account does not hold an active team registration for the requested event.'
        )
      );
    END IF;
  ELSE
    SELECT
      tm.member_role,
      tm.joined_at,
      t.id AS team_id,
      t.name AS team_name,
      t.status AS team_status,
      t.disqualification_reason,
      t.started_at AS team_started_at,
      t.pause_baseline_ms,
      t.bonus_time_ms,
      e.id AS event_id,
      e.slug AS event_slug,
      e.title AS event_title,
      e.status AS event_status,
      e.event_type,
      e.timer_mode,
      e.scheduled_start_at,
      e.scheduled_end_at,
      e.actual_start_at,
      e.actual_end_at,
      e.paused_at,
      e.accumulated_pause_ms,
      e.team_duration_seconds,
      o.name AS organization_name,
      o.status AS organization_status
    INTO v_target
    FROM public.team_members tm
    JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
    JOIN public.events e ON e.id = tm.event_id
    JOIN public.organizations o ON o.id = e.organization_id
    WHERE tm.user_id = v_user_id
      AND tm.status = 'active'
      AND o.status = 'active'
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
  END IF;

  -- Check team account eligibility
  IF v_target.team_status IN ('disqualified', 'withdrawn') THEN
    RETURN jsonb_build_object(
      'resolutionStatus', 'team_disabled',
      'serverNow', v_now,
      'profile', v_profile,
      'registrations', v_registrations,
      'activeContext', NULL,
      'statusDetail', jsonb_build_object(
        'eventId', v_target.event_id,
        'eventTitle', v_target.event_title,
        'teamName', v_target.team_name,
        'teamStatus', v_target.team_status,
        'reason', COALESCE(
          v_target.disqualification_reason,
          'This team registration is no longer active for this competition.'
        )
      )
    );
  END IF;

  -- Check event lifecycle eligibility
  IF v_target.event_status IN ('draft', 'archived') THEN
    RETURN jsonb_build_object(
      'resolutionStatus', 'event_unavailable',
      'serverNow', v_now,
      'profile', v_profile,
      'registrations', v_registrations,
      'activeContext', NULL,
      'statusDetail', jsonb_build_object(
        'eventId', v_target.event_id,
        'eventTitle', v_target.event_title,
        'eventStatus', v_target.event_status,
        'teamName', v_target.team_name,
        'reason', 'This event is currently unavailable to participants.'
      )
    );
  END IF;

  -- Compute dynamic level counts from persisted schema
  IF v_target.event_status IN ('live', 'paused', 'closed') THEN
    SELECT COUNT(*)::int
    INTO v_available_levels
    FROM public.levels l
    WHERE l.event_id = v_target.event_id
      AND l.is_published = true;
  ELSE
    v_available_levels := 0;
  END IF;

  SELECT COUNT(*)::int
  INTO v_completed_levels
  FROM public.team_level_states tls
  JOIN public.levels l ON l.id = tls.level_id AND l.event_id = tls.event_id
  WHERE tls.event_id = v_target.event_id
    AND tls.team_id = v_target.team_id
    AND tls.status = 'completed'
    AND l.is_published = true;

  v_progress_pct := CASE
    WHEN v_available_levels = 0 THEN 0.00
    ELSE ROUND((v_completed_levels::numeric / v_available_levels::numeric) * 100.00, 2)
  END;

  SELECT COALESCE(s.effective_score, 0.00)
  INTO v_effective_score
  FROM public.team_score_snapshots s
  WHERE s.team_id = v_target.team_id
    AND s.event_id = v_target.event_id;

  -- Compute pause-aware server remaining time (ms)
  IF v_target.event_status = 'closed' THEN
    v_remaining_ms := 0;
  ELSIF v_target.event_status IN ('live', 'paused') THEN
    v_effective_now := CASE
      WHEN v_target.event_status = 'paused' THEN v_target.paused_at
      ELSE v_now
    END;

    IF v_target.scheduled_end_at IS NOT NULL THEN
      v_global_remaining_ms := GREATEST(
        0,
        FLOOR(EXTRACT(EPOCH FROM (v_target.scheduled_end_at - v_effective_now)) * 1000)::bigint
      );
    END IF;

    IF v_target.timer_mode IN ('per_team_duration', 'hybrid')
       AND v_target.team_duration_seconds IS NOT NULL THEN
      IF v_target.team_started_at IS NULL THEN
        v_team_remaining_ms := GREATEST(
          0,
          (v_target.team_duration_seconds::bigint * 1000) + v_target.bonus_time_ms
        );
      ELSE
        v_team_elapsed_ms := GREATEST(
          0,
          FLOOR(EXTRACT(EPOCH FROM (v_effective_now - v_target.team_started_at)) * 1000)::bigint
          - GREATEST(0, v_target.accumulated_pause_ms - v_target.pause_baseline_ms)
        );
        v_team_remaining_ms := GREATEST(
          0,
          (v_target.team_duration_seconds::bigint * 1000) + v_target.bonus_time_ms - v_team_elapsed_ms
        );
      END IF;
    END IF;

    IF v_target.timer_mode = 'global_window' THEN
      v_remaining_ms := v_global_remaining_ms;
    ELSIF v_target.timer_mode = 'per_team_duration' THEN
      v_remaining_ms := v_team_remaining_ms;
    ELSE
      v_remaining_ms := CASE
        WHEN v_global_remaining_ms IS NULL THEN v_team_remaining_ms
        WHEN v_team_remaining_ms IS NULL THEN v_global_remaining_ms
        ELSE LEAST(v_global_remaining_ms, v_team_remaining_ms)
      END;
    END IF;
  END IF;

  -- Fetch team-scoped & global announcements
  SELECT COALESCE(
    jsonb_agg(ann_row),
    '[]'::jsonb
  )
  INTO v_announcements
  FROM (
    SELECT jsonb_build_object(
      'id', a.id,
      'title', a.title,
      'bodyMarkdown', a.body_markdown,
      'severity', a.severity,
      'targetAudience', a.target_audience,
      'isPinned', a.is_pinned,
      'publishedAt', a.published_at
    ) AS ann_row
    FROM public.announcements a
    WHERE a.event_id = v_target.event_id
      AND (
        a.target_audience = 'all_participants'
        OR (a.target_audience = 'specific_team' AND a.target_team_id = v_target.team_id)
      )
    ORDER BY a.is_pinned DESC, a.published_at DESC
    LIMIT 20
  ) sub;

  RETURN jsonb_build_object(
    'resolutionStatus', 'eligible',
    'serverNow', v_now,
    'profile', v_profile,
    'registrations', v_registrations,
    'statusDetail', NULL,
    'activeContext', jsonb_build_object(
      'team', jsonb_build_object(
        'id', v_target.team_id,
        'name', v_target.team_name,
        'status', v_target.team_status,
        'memberRole', v_target.member_role,
        'joinedAt', v_target.joined_at
      ),
      'event', jsonb_build_object(
        'id', v_target.event_id,
        'slug', v_target.event_slug,
        'title', v_target.event_title,
        'organizationName', v_target.organization_name,
        'eventType', v_target.event_type,
        'status', v_target.event_status,
        'timerMode', v_target.timer_mode,
        'scheduledStartAt', v_target.scheduled_start_at,
        'scheduledEndAt', v_target.scheduled_end_at,
        'teamDurationSeconds', v_target.team_duration_seconds
      ),
      'metrics', jsonb_build_object(
        'availableLevelsCount', v_available_levels,
        'completedLevelsCount', v_completed_levels,
        'progressPct', v_progress_pct,
        'totalEarnedPoints', COALESCE(v_effective_score, 0.00),
        'remainingMs', v_remaining_ms
      ),
      'announcements', v_announcements
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_resolve_team_portal_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_resolve_team_portal_context(uuid) TO authenticated;

-- 3. Read-only team submission summary (for Phase 3 /team/submissions view)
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
  v_items jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required'
      USING ERRCODE = '42501';
  END IF;

  SELECT tm.team_id, tm.event_id, t.status
  INTO v_team_id, v_event_id, v_team_status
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
      'submissions', '[]'::jsonb
    );
  END IF;

  IF v_team_status IN ('disqualified', 'withdrawn') THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'reason', 'Team account is disabled or disqualified.',
      'submissions', '[]'::jsonb
    );
  END IF;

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
    'submissions', v_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_team_submissions_overview(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_team_submissions_overview(uuid) TO authenticated;
