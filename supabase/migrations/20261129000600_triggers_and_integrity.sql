-- ============================================================================
-- Migration: 20261129000600_triggers_and_integrity.sql
-- Purpose:   Implement deterministic timestamp/version triggers, immutable
--            ledger/audit enforcement, event state-machine guards, auth user
--            profile provisioning, privilege escalation protection, snapshot
--            synchronization, and automatic audit trail capture.
-- Depends:   20261129000500_progression_submissions_ledger_and_audit.sql
-- ============================================================================

-- 1. Generic updated_at maintenance
CREATE OR REPLACE FUNCTION public.tg_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TRIGGER trg_teams_updated_at
  BEFORE UPDATE ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TRIGGER trg_challenge_answer_configs_updated_at
  BEFORE UPDATE ON public.challenge_answer_configs
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TRIGGER trg_hint_contents_updated_at
  BEFORE UPDATE ON public.hint_contents
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 2. Optimistic version + updated_at maintenance for versioned configuration entities
CREATE OR REPLACE FUNCTION public.tg_bump_version_and_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.version := OLD.version + 1;
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_events_version_updated_at
  BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.tg_bump_version_and_updated_at();

CREATE TRIGGER trg_levels_version_updated_at
  BEFORE UPDATE ON public.levels
  FOR EACH ROW EXECUTE FUNCTION public.tg_bump_version_and_updated_at();

CREATE TRIGGER trg_challenges_version_updated_at
  BEFORE UPDATE ON public.challenges
  FOR EACH ROW EXECUTE FUNCTION public.tg_bump_version_and_updated_at();

-- 3. Immutable append-only enforcement for score_events and audit_logs
CREATE OR REPLACE FUNCTION public.tg_reject_immutable_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Table %.% is immutable and append-only (% is forbidden)',
    TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER trg_score_events_immutable
  BEFORE UPDATE OR DELETE ON public.score_events
  FOR EACH ROW EXECUTE FUNCTION public.tg_reject_immutable_mutation();

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.tg_reject_immutable_mutation();

-- 4. Event lifecycle state-machine & pause/resume clock compensation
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
      v_allowed := NEW.status = 'archived';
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

CREATE TRIGGER trg_events_state_transition
  BEFORE UPDATE OF status ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.tg_enforce_event_state_transition();

-- 4b. Prevent moving an existing event across organizations
CREATE OR REPLACE FUNCTION public.tg_prevent_event_org_reassignment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    IF current_user NOT IN ('postgres', 'supabase_admin')
       AND COALESCE(pg_catalog.current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
      RAISE EXCEPTION 'Cannot reassign event % to a different organization', OLD.id
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_events_prevent_org_reassignment
  BEFORE UPDATE OF organization_id ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.tg_prevent_event_org_reassignment();

-- 5. Prevent deleting levels once submissions exist against any challenge in that level
CREATE OR REPLACE FUNCTION public.tg_prevent_level_delete_with_submissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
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

CREATE TRIGGER trg_levels_prevent_delete_with_submissions
  BEFORE DELETE ON public.levels
  FOR EACH ROW EXECUTE FUNCTION public.tg_prevent_level_delete_with_submissions();

-- 6. Bootstrap auxiliary rows safely under SECURITY DEFINER
CREATE OR REPLACE FUNCTION public.tg_bootstrap_event_signal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.event_leaderboard_signals (event_id, version, updated_at)
  VALUES (NEW.id, 0, pg_catalog.now())
  ON CONFLICT (event_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_events_bootstrap_signal
  AFTER INSERT ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.tg_bootstrap_event_signal();

CREATE OR REPLACE FUNCTION public.tg_bootstrap_team_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.team_score_snapshots (team_id, event_id)
  VALUES (NEW.id, NEW.event_id)
  ON CONFLICT (team_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_teams_bootstrap_snapshot
  AFTER INSERT ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.tg_bootstrap_team_snapshot();

-- 7. Synchronize team_score_snapshots atomically on every score_events insert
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

  -- Lock snapshot row in deterministic transaction order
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
      'submission_regrade'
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

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_score_events_sync_snapshot
  AFTER INSERT ON public.score_events
  FOR EACH ROW EXECUTE FUNCTION public.tg_sync_score_snapshot();

-- 8. Auth user provisioning & privilege escalation defense
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw_name text;
  v_display_name text;
BEGIN
  v_raw_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'display_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'Participant'
  );

  v_display_name := left(v_raw_name, 80);
  IF char_length(btrim(v_display_name)) < 2 THEN
    v_display_name := 'Participant';
  END IF;

  INSERT INTO public.profiles (id, display_name, email, is_platform_superadmin)
  VALUES (NEW.id, v_display_name, NEW.email, false)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_auth_users_create_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

CREATE OR REPLACE FUNCTION public.tg_prevent_profile_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.is_platform_superadmin IS DISTINCT FROM OLD.is_platform_superadmin THEN
    IF current_user NOT IN ('postgres', 'supabase_admin')
       AND COALESCE(pg_catalog.current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
      RAISE EXCEPTION 'Unauthorized modification of is_platform_superadmin'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_guard_superadmin
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.tg_prevent_profile_privilege_escalation();

-- 9. Automatic immutable audit logging for administrative & security-critical tables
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

  -- Never write secret answer validation configs into audit_logs
  IF TG_TABLE_NAME = 'challenge_answer_configs' THEN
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
    v_event_id := COALESCE(NEW.id, OLD.id);
    v_target_id := v_event_id;
  ELSIF TG_TABLE_NAME IN ('event_staff', 'teams', 'challenges', 'levels', 'announcements') THEN
    v_event_id := COALESCE(NEW.event_id, OLD.event_id);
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

CREATE TRIGGER trg_audit_events
  AFTER INSERT OR UPDATE OR DELETE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_record_change();

CREATE TRIGGER trg_audit_event_staff
  AFTER INSERT OR UPDATE OR DELETE ON public.event_staff
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_record_change();

CREATE TRIGGER trg_audit_org_members
  AFTER INSERT OR UPDATE OR DELETE ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_record_change();

CREATE TRIGGER trg_audit_teams
  AFTER INSERT OR UPDATE OR DELETE ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_record_change();

CREATE TRIGGER trg_audit_challenges
  AFTER INSERT OR UPDATE OR DELETE ON public.challenges
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_record_change();

CREATE TRIGGER trg_audit_answer_configs
  AFTER INSERT OR UPDATE OR DELETE ON public.challenge_answer_configs
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_record_change();

CREATE TRIGGER trg_audit_levels
  AFTER INSERT OR UPDATE OR DELETE ON public.levels
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_record_change();

CREATE TRIGGER trg_audit_announcements
  AFTER INSERT OR UPDATE OR DELETE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_record_change();

-- Lock down internal trigger functions from direct client invocation
REVOKE ALL ON FUNCTION public.tg_set_updated_at() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tg_bump_version_and_updated_at() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tg_reject_immutable_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tg_enforce_event_state_transition() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tg_prevent_event_org_reassignment() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tg_prevent_level_delete_with_submissions() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tg_bootstrap_event_signal() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tg_bootstrap_team_snapshot() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tg_sync_score_snapshot() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tg_prevent_profile_privilege_escalation() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tg_audit_record_change() FROM PUBLIC;
