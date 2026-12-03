-- ============================================================================
-- Migration: 20261129001800_reopen_closed_event_to_live.sql
-- Purpose:   Allow organizers to safely reopen a mistakenly closed event back
--            to live/published/paused without losing any existing event,
--            level, challenge, team, submission, or score records.
--            Preserves archived immutability and draft transition rules.
-- Depends:   20261129001700_join_by_code_and_captain_code.sql
-- ============================================================================

CREATE OR REPLACE FUNCTION public.tg_enforce_event_state_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.now();
  v_pause_delta_ms bigint;
  v_allowed boolean := false;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  CASE OLD.status
    WHEN 'draft' THEN
      v_allowed := NEW.status IN ('published', 'closed');
    WHEN 'published' THEN
      v_allowed := NEW.status IN ('live', 'closed', 'draft');
    WHEN 'live' THEN
      v_allowed := NEW.status IN ('paused', 'closed');
    WHEN 'paused' THEN
      v_allowed := NEW.status IN ('live', 'closed');
    WHEN 'closed' THEN
      v_allowed := NEW.status IN ('live', 'published', 'paused', 'archived');
    WHEN 'archived' THEN
      v_allowed := false;
    ELSE
      v_allowed := false;
  END CASE;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'INVALID_STATE_TRANSITION: cannot transition event from % to %',
      OLD.status, NEW.status
      USING ERRCODE = 'P0001';
  END IF;

  -- Starting event (published -> live)
  IF OLD.status = 'published' AND NEW.status = 'live' THEN
    IF NEW.actual_start_at IS NULL THEN
      NEW.actual_start_at := v_now;
    END IF;
    NEW.paused_at := NULL;
    NEW.actual_end_at := NULL;
  END IF;

  -- Reopening a mistakenly closed event (closed -> published | paused | live)
  IF OLD.status = 'closed' AND NEW.status IN ('live', 'published', 'paused') THEN
    NEW.actual_end_at := NULL;
    IF NEW.status = 'live' THEN
      IF NEW.actual_start_at IS NULL THEN
        NEW.actual_start_at := v_now;
      END IF;
      NEW.paused_at := NULL;
    ELSIF NEW.status = 'paused' AND NEW.paused_at IS NULL THEN
      NEW.paused_at := v_now;
    END IF;
  END IF;

  -- Pausing event (live -> paused)
  IF OLD.status = 'live' AND NEW.status = 'paused' THEN
    IF NEW.paused_at IS NULL THEN
      NEW.paused_at := v_now;
    END IF;
  END IF;

  -- Resuming event (paused -> live)
  IF OLD.status = 'paused' AND NEW.status = 'live' THEN
    v_pause_delta_ms := GREATEST(
      0,
      FLOOR(EXTRACT(EPOCH FROM (v_now - OLD.paused_at)) * 1000)::bigint
    );
    NEW.accumulated_pause_ms := OLD.accumulated_pause_ms + v_pause_delta_ms;
    NEW.paused_at := NULL;
    NEW.actual_end_at := NULL;
    IF OLD.scheduled_end_at IS NOT NULL THEN
      NEW.scheduled_end_at := OLD.scheduled_end_at + (v_pause_delta_ms * interval '1 millisecond');
    END IF;
  END IF;

  -- Closing event (published|live|paused -> closed)
  IF NEW.status = 'closed' THEN
    IF OLD.status = 'paused' AND OLD.paused_at IS NOT NULL THEN
      v_pause_delta_ms := GREATEST(
        0,
        FLOOR(EXTRACT(EPOCH FROM (v_now - OLD.paused_at)) * 1000)::bigint
      );
      NEW.accumulated_pause_ms := OLD.accumulated_pause_ms + v_pause_delta_ms;
      NEW.paused_at := NULL;
    END IF;
    IF NEW.actual_end_at IS NULL THEN
      NEW.actual_end_at := v_now;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Also update rpc_admin_create_or_update_event so draft -> live takes two clean steps
-- automatically (draft -> published -> live) when organizers click "Go Live" anytime.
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

    -- Apply metadata fields first
    UPDATE public.events
    SET
      title = CASE WHEN char_length(v_title) >= 3 THEN v_title ELSE title END,
      description = COALESCE(NULLIF(p_event_data ->> 'description', ''), description),
      min_team_size = CASE WHEN p_event_data ? 'minTeamSize' THEN v_min_size ELSE min_team_size END,
      max_team_size = CASE WHEN p_event_data ? 'maxTeamSize' THEN GREATEST(CASE WHEN p_event_data ? 'minTeamSize' THEN v_min_size ELSE min_team_size END, v_max_size) ELSE max_team_size END,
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
