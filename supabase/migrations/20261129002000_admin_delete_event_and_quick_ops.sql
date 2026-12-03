-- ============================================================================
-- Migration 0020: Admin On-the-Spot Event Deletion & Quick Management Controls
-- ============================================================================
-- 1. Provides an internal un-granted lock table (auth.event_purge_locks) used
--    strictly inside SECURITY DEFINER rpc_admin_delete_event so whole-event
--    deletion cascades cleanly while preserving append-only protection against
--    all direct UPDATE/DELETE calls on score_events and audit_logs.
-- 2. Updates rpc_admin_list_manageable_events so org_owner/org_admin accounts
--    stay authorized even when 0 events exist (after fresh deploy or deleting
--    their last event) and includes team counts & team size bounds.
-- ============================================================================

CREATE TABLE IF NOT EXISTS auth.event_purge_locks (
  event_id uuid PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE auth.event_purge_locks FROM PUBLIC, anon, authenticated;

-- Preserve strict append-only guarantees while allowing authorized whole-event purge
CREATE OR REPLACE FUNCTION public.tg_reject_immutable_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'score_events' AND TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM auth.event_purge_locks l WHERE l.event_id = OLD.event_id) THEN
      RETURN OLD;
    END IF;
  END IF;

  IF TG_TABLE_NAME = 'audit_logs' AND TG_OP = 'UPDATE' THEN
    IF NEW.event_id IS NULL
       AND OLD.event_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM auth.event_purge_locks l WHERE l.event_id = OLD.event_id) THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Table %.% is immutable and append-only (% is forbidden)',
    TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.tg_reject_immutable_mutation() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tg_prevent_level_delete_with_submissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM auth.event_purge_locks l WHERE l.event_id = OLD.event_id) THEN
    RETURN OLD;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.submissions s
    JOIN public.challenges c ON c.id = s.challenge_id
    WHERE c.level_id = OLD.id
  ) THEN
    RAISE EXCEPTION 'Cannot delete level % because submissions already exist', OLD.id
      USING ERRCODE = '23503';
  END IF;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_prevent_level_delete_with_submissions() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tg_audit_record_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
  v_actor_role text;
  v_org_id uuid := NULL;
  v_event_id uuid := NULL;
  v_target_id uuid := NULL;
  v_before jsonb := NULL;
  v_after jsonb := NULL;
  v_action text;
BEGIN
  BEGIN
    v_actor_id := COALESCE(
      auth.uid(),
      NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid
    );
  EXCEPTION WHEN OTHERS THEN
    v_actor_id := NULL;
  END;

  v_actor_role := COALESCE(
    NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
    NULLIF(auth.role(), ''),
    current_user
  );

  v_action := TG_TABLE_NAME || '.' || lower(TG_OP);

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_before := to_jsonb(OLD);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_after := to_jsonb(NEW);
  END IF;

  IF TG_TABLE_NAME = 'challenge_answer_configs' THEN
    IF TG_OP = 'DELETE'
       AND EXISTS (SELECT 1 FROM auth.event_purge_locks l WHERE l.event_id = OLD.event_id) THEN
      RETURN OLD;
    END IF;
    IF v_before IS NOT NULL THEN
      v_before := jsonb_build_object(
        'challenge_id', OLD.challenge_id,
        'answer_schema_version', OLD.answer_schema_version,
        'secret_redacted', true
      );
    END IF;
    IF v_after IS NOT NULL THEN
      v_after := jsonb_build_object(
        'challenge_id', NEW.challenge_id,
        'answer_schema_version', NEW.answer_schema_version,
        'secret_redacted', true
      );
    END IF;
    v_event_id := COALESCE(NEW.event_id, OLD.event_id);
    v_target_id := COALESCE(NEW.challenge_id, OLD.challenge_id);
  ELSIF TG_TABLE_NAME = 'events' THEN
    v_org_id := COALESCE(NEW.organization_id, OLD.organization_id);
    v_target_id := COALESCE(NEW.id, OLD.id);
    IF TG_OP = 'DELETE'
       AND EXISTS (SELECT 1 FROM auth.event_purge_locks l WHERE l.event_id = OLD.id) THEN
      v_event_id := NULL;
    ELSE
      v_event_id := v_target_id;
    END IF;
  ELSIF TG_TABLE_NAME IN ('event_staff', 'teams', 'challenges', 'levels', 'announcements') THEN
    v_event_id := COALESCE(NEW.event_id, OLD.event_id);
    IF TG_OP = 'DELETE'
       AND v_event_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM auth.event_purge_locks l WHERE l.event_id = v_event_id) THEN
      RETURN OLD;
    END IF;
    v_target_id := COALESCE(NEW.id, OLD.id);
    SELECT e.organization_id INTO v_org_id
    FROM public.events e
    WHERE e.id = v_event_id;
  ELSIF TG_TABLE_NAME = 'organization_members' THEN
    v_org_id := COALESCE(NEW.organization_id, OLD.organization_id);
    v_target_id := COALESCE(NEW.id, OLD.id);
  END IF;

  INSERT INTO public.audit_logs (
    organization_id,
    event_id,
    actor_user_id,
    actor_role,
    action,
    target_type,
    target_id,
    before_state,
    after_state
  ) VALUES (
    v_org_id,
    v_event_id,
    v_actor_id,
    v_actor_role,
    v_action,
    TG_TABLE_NAME,
    v_target_id,
    v_before,
    v_after
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.tg_audit_record_change() FROM PUBLIC, anon, authenticated;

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
  v_is_org_admin boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.organization_members om
    WHERE om.user_id = v_user_id AND om.role IN ('org_owner', 'org_admin')
  )
  INTO v_is_org_admin;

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
      'minTeamSize', e.min_team_size,
      'maxTeamSize', e.max_team_size,
      'peerVotingOpen', e.peer_voting_open,
      'teamCount', (SELECT COUNT(*)::int FROM public.teams t WHERE t.event_id = e.id),
      'levelCount', (SELECT COUNT(*)::int FROM public.levels l WHERE l.event_id = e.id),
      'challengeCount', (SELECT COUNT(*)::int FROM public.challenges c WHERE c.event_id = e.id)
    ) AS ev_row
    FROM public.events e
    JOIN public.organizations o ON o.id = e.organization_id
    WHERE public.has_event_role(e.id, ARRAY['event_admin']::public.event_staff_role[])
    ORDER BY e.created_at DESC
  ) q;

  RETURN jsonb_build_object(
    'authorized', (jsonb_array_length(v_events) > 0 OR v_is_org_admin OR public.is_platform_superadmin()),
    'events', v_events
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_list_manageable_events() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_list_manageable_events() TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_delete_event(
  p_event_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_event public.events;
  v_is_allowed boolean := false;
  v_impacted_users uuid[] := ARRAY[]::uuid[];
  v_uid uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF v_event.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: event not found' USING ERRCODE = 'P0001';
  END IF;

  v_is_allowed :=
    public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[])
    OR public.is_platform_superadmin()
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = v_event.organization_id
        AND om.user_id = v_user_id
        AND om.role IN ('org_owner', 'org_admin')
    );

  IF NOT v_is_allowed THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin authorization required to delete event' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(ARRAY_AGG(DISTINCT tm.user_id), ARRAY[]::uuid[])
  INTO v_impacted_users
  FROM public.team_members tm
  WHERE tm.event_id = p_event_id;

  INSERT INTO auth.event_purge_locks (event_id)
  VALUES (p_event_id)
  ON CONFLICT (event_id) DO NOTHING;

  DELETE FROM public.events WHERE id = p_event_id;

  DELETE FROM auth.event_purge_locks WHERE event_id = p_event_id;

  FOREACH v_uid IN ARRAY v_impacted_users
  LOOP
    UPDATE public.profiles p
    SET
      career_individual_score = COALESCE((
        SELECT SUM(ies.individual_score)
        FROM public.individual_event_scores ies
        WHERE ies.user_id = v_uid
      ), 0.00),
      events_participated_count = COALESCE((
        SELECT COUNT(DISTINCT tm_all.event_id)::int
        FROM public.team_members tm_all
        WHERE tm_all.user_id = v_uid AND tm_all.status = 'active'
      ), 0)
    WHERE p.id = v_uid;
  END LOOP;

  RETURN jsonb_build_object(
    'deleted', true,
    'eventId', v_event.id,
    'title', v_event.title,
    'slug', v_event.slug
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_delete_event(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_delete_event(uuid) TO authenticated;
