-- ============================================================================
-- Migration 0026: Admin User Cleanup & Leaderboard Cleanup RPCs
-- 1. rpc_admin_list_cleanup_directory() lists non-admin participant accounts
--    and aggregate scoring/submission counts for authorized admins.
-- 2. rpc_admin_cleanup_leaderboard(p_event_id uuid DEFAULT NULL) safely resets
--    leaderboard rankings, score_events, team/individual scores, peer votes,
--    and submissions for one event or all admin-managed events.
-- 3. rpc_admin_cleanup_users(p_mode text, p_user_ids uuid[]) cleanly removes
--    non-admin participant accounts, sessions, credentials, and orphaned empty
--    teams while never touching platform/org/event admin or staff accounts.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.tg_reject_immutable_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'score_events' AND TG_OP IN ('DELETE', 'UPDATE') THEN
    IF EXISTS (SELECT 1 FROM auth.event_purge_locks l WHERE l.event_id = OLD.event_id) THEN
      IF TG_OP = 'DELETE' THEN
        RETURN OLD;
      END IF;
      RETURN NEW;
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

CREATE OR REPLACE FUNCTION public.fn_is_any_admin_caller()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    public.is_platform_superadmin()
    OR EXISTS (
      SELECT 1
      FROM public.organization_members om
      WHERE om.user_id = auth.uid()
        AND om.role IN ('org_owner', 'org_admin')
    )
    OR EXISTS (
      SELECT 1
      FROM public.event_staff es
      WHERE es.user_id = auth.uid()
        AND es.role = 'event_admin'
    );
$$;

REVOKE ALL ON FUNCTION public.fn_is_any_admin_caller() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_list_cleanup_directory()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_users jsonb := '[]'::jsonb;
  v_total_teams int := 0;
  v_total_score_events int := 0;
  v_total_submissions int := 0;
  v_participant_count int := 0;
  v_unenrolled_count int := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.fn_is_any_admin_caller() THEN
    RAISE EXCEPTION 'FORBIDDEN: admin authorization required' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(u_row), '[]'::jsonb)
  INTO v_users
  FROM (
    SELECT jsonb_build_object(
      'userId', p.id,
      'displayName', p.display_name,
      'email', p.email,
      'rollNumber', p.roll_number,
      'careerIndividualScore', COALESCE(p.career_individual_score, 0.00),
      'eventsParticipatedCount', COALESCE(p.events_participated_count, 0),
      'activeTeamCount', (
        SELECT COUNT(*)::int
        FROM public.team_members tm
        WHERE tm.user_id = p.id
          AND tm.status = 'active'
      ),
      'submissionCount', (
        (SELECT COUNT(*)::int FROM public.submissions s WHERE s.submitted_by_user_id = p.id)
        + (SELECT COUNT(*)::int FROM public.activity_submissions a WHERE a.submitted_by_user_id = p.id)
      ),
      'createdAt', p.created_at
    ) AS u_row
    FROM public.profiles p
    WHERE p.id <> v_user_id
      AND p.is_platform_superadmin = false
      AND NOT EXISTS (
        SELECT 1 FROM public.organization_members om WHERE om.user_id = p.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.event_staff es WHERE es.user_id = p.id
      )
    ORDER BY p.created_at DESC, lower(COALESCE(p.email, p.display_name)) ASC
  ) sub;

  SELECT
    COUNT(*)::int,
    COUNT(*) FILTER (
      WHERE NOT EXISTS (
        SELECT 1 FROM public.team_members tm
        WHERE tm.user_id = p.id AND tm.status = 'active'
      )
    )::int
  INTO v_participant_count, v_unenrolled_count
  FROM public.profiles p
  WHERE p.id <> v_user_id
    AND p.is_platform_superadmin = false
    AND NOT EXISTS (
      SELECT 1 FROM public.organization_members om WHERE om.user_id = p.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.event_staff es WHERE es.user_id = p.id
    );

  SELECT COUNT(*)::int INTO v_total_teams
  FROM public.teams t
  WHERE public.has_event_role(t.event_id, ARRAY['event_admin']::public.event_staff_role[])
     OR public.is_platform_superadmin();

  SELECT COUNT(*)::int INTO v_total_score_events
  FROM public.score_events se
  WHERE public.has_event_role(se.event_id, ARRAY['event_admin']::public.event_staff_role[])
     OR public.is_platform_superadmin();

  SELECT (
    (
      SELECT COUNT(*)::int FROM public.submissions s
      WHERE public.has_event_role(s.event_id, ARRAY['event_admin']::public.event_staff_role[])
         OR public.is_platform_superadmin()
    )
    + (
      SELECT COUNT(*)::int FROM public.activity_submissions a
      WHERE public.has_event_role(a.event_id, ARRAY['event_admin']::public.event_staff_role[])
         OR public.is_platform_superadmin()
    )
  ) INTO v_total_submissions;

  RETURN jsonb_build_object(
    'authorized', true,
    'users', v_users,
    'summary', jsonb_build_object(
      'participantCount', v_participant_count,
      'unenrolledCount', v_unenrolled_count,
      'totalTeams', v_total_teams,
      'totalScoreEvents', v_total_score_events,
      'totalSubmissions', v_total_submissions
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_list_cleanup_directory() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_list_cleanup_directory() TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_cleanup_leaderboard(
  p_event_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_target_event_ids uuid[] := ARRAY[]::uuid[];
  v_impacted_users uuid[] := ARRAY[]::uuid[];
  v_eid uuid;
  v_uid uuid;
  v_deleted_score_events int := 0;
  v_deleted_submissions int := 0;
  v_step_count int := 0;
  v_events_count int := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_event_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.events WHERE id = p_event_id) THEN
      RAISE EXCEPTION 'NOT_FOUND: event not found' USING ERRCODE = 'P0001';
    END IF;
    IF NOT (
      public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[])
      OR public.is_platform_superadmin()
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: event_admin authorization required' USING ERRCODE = '42501';
    END IF;
    v_target_event_ids := ARRAY[p_event_id];
  ELSE
    IF NOT public.fn_is_any_admin_caller() THEN
      RAISE EXCEPTION 'FORBIDDEN: admin authorization required' USING ERRCODE = '42501';
    END IF;
    SELECT COALESCE(ARRAY_AGG(e.id), ARRAY[]::uuid[])
    INTO v_target_event_ids
    FROM public.events e
    WHERE public.has_event_role(e.id, ARRAY['event_admin']::public.event_staff_role[])
       OR public.is_platform_superadmin();
  END IF;

  v_events_count := COALESCE(pg_catalog.array_length(v_target_event_ids, 1), 0);
  IF v_events_count = 0 THEN
    RETURN jsonb_build_object(
      'cleaned', true,
      'clearedEventsCount', 0,
      'clearedScoreEventsCount', 0,
      'clearedSubmissionsCount', 0
    );
  END IF;

  SELECT COALESCE(ARRAY_AGG(DISTINCT tm.user_id), ARRAY[]::uuid[])
  INTO v_impacted_users
  FROM public.team_members tm
  WHERE tm.event_id = ANY(v_target_event_ids);

  FOREACH v_eid IN ARRAY v_target_event_ids
  LOOP
    INSERT INTO auth.event_purge_locks (event_id)
    VALUES (v_eid)
    ON CONFLICT (event_id) DO NOTHING;

    DELETE FROM public.individual_event_scores WHERE event_id = v_eid;
    DELETE FROM public.team_peer_votes WHERE event_id = v_eid;

    DELETE FROM public.submissions WHERE event_id = v_eid;
    GET DIAGNOSTICS v_step_count = ROW_COUNT;
    v_deleted_submissions := v_deleted_submissions + v_step_count;

    DELETE FROM public.activity_submissions WHERE event_id = v_eid;
    GET DIAGNOSTICS v_step_count = ROW_COUNT;
    v_deleted_submissions := v_deleted_submissions + v_step_count;

    DELETE FROM public.team_hint_unlocks WHERE event_id = v_eid;

    DELETE FROM public.score_events WHERE event_id = v_eid;
    GET DIAGNOSTICS v_step_count = ROW_COUNT;
    v_deleted_score_events := v_deleted_score_events + v_step_count;

    DELETE FROM public.team_challenge_states WHERE event_id = v_eid;
    DELETE FROM public.team_activity_states WHERE event_id = v_eid;
    DELETE FROM public.team_level_states WHERE event_id = v_eid;

    UPDATE public.teams
    SET
      completed_at = NULL,
      completion_elapsed_ms = NULL,
      started_at = NULL,
      pause_baseline_ms = 0,
      status = CASE WHEN status IN ('disqualified', 'withdrawn') THEN status ELSE 'registered'::public.team_status END
    WHERE event_id = v_eid;

    UPDATE public.team_score_snapshots
    SET
      raw_ledger_sum = 0.00,
      effective_score = 0.00,
      solved_count = 0,
      levels_completed_count = 0,
      hints_used_count = 0,
      wrong_attempts_count = 0,
      last_scoring_at = NULL,
      last_scoring_elapsed_ms = NULL
    WHERE event_id = v_eid;

    DELETE FROM auth.event_purge_locks WHERE event_id = v_eid;

    INSERT INTO public.audit_logs (
      event_id, actor_user_id, actor_role, action, target_type, target_id, metadata
    ) VALUES (
      v_eid,
      v_user_id,
      'event_admin',
      'leaderboard.cleanup',
      'event',
      v_eid,
      jsonb_build_object('clearedBy', v_user_id)
    );
  END LOOP;

  FOREACH v_uid IN ARRAY v_impacted_users
  LOOP
    UPDATE public.profiles p
    SET career_individual_score = COALESCE((
      SELECT SUM(ies.individual_score)
      FROM public.individual_event_scores ies
      WHERE ies.user_id = v_uid
    ), 0.00)
    WHERE p.id = v_uid;
  END LOOP;

  RETURN jsonb_build_object(
    'cleaned', true,
    'clearedEventsCount', v_events_count,
    'clearedScoreEventsCount', v_deleted_score_events,
    'clearedSubmissionsCount', v_deleted_submissions
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_cleanup_leaderboard(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_cleanup_leaderboard(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_cleanup_users(
  p_mode text DEFAULT 'unenrolled',
  p_user_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_mode text := lower(btrim(COALESCE(p_mode, 'unenrolled')));
  v_target_uids uuid[] := ARRAY[]::uuid[];
  v_lock_event_ids uuid[] := ARRAY[]::uuid[];
  v_touched_team_rows record;
  v_empty_team_ids uuid[] := ARRAY[]::uuid[];
  v_deleted_users_count int := 0;
  v_deleted_teams_count int := 0;
  v_eid uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.fn_is_any_admin_caller() THEN
    RAISE EXCEPTION 'FORBIDDEN: admin authorization required' USING ERRCODE = '42501';
  END IF;

  IF v_mode NOT IN ('selected', 'unenrolled', 'all_participants') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: cleanup mode must be selected, unenrolled, or all_participants'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_mode = 'selected' THEN
    IF p_user_ids IS NULL OR COALESCE(pg_catalog.array_length(p_user_ids, 1), 0) = 0 THEN
      RETURN jsonb_build_object('cleaned', true, 'deletedUsersCount', 0, 'deletedTeamsCount', 0);
    END IF;
    SELECT COALESCE(ARRAY_AGG(DISTINCT p.id), ARRAY[]::uuid[])
    INTO v_target_uids
    FROM public.profiles p
    WHERE p.id = ANY(p_user_ids)
      AND p.id <> v_user_id
      AND p.is_platform_superadmin = false
      AND NOT EXISTS (SELECT 1 FROM public.organization_members om WHERE om.user_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM public.event_staff es WHERE es.user_id = p.id);
  ELSIF v_mode = 'unenrolled' THEN
    SELECT COALESCE(ARRAY_AGG(DISTINCT p.id), ARRAY[]::uuid[])
    INTO v_target_uids
    FROM public.profiles p
    WHERE p.id <> v_user_id
      AND p.is_platform_superadmin = false
      AND NOT EXISTS (SELECT 1 FROM public.organization_members om WHERE om.user_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM public.event_staff es WHERE es.user_id = p.id)
      AND NOT EXISTS (
        SELECT 1 FROM public.team_members tm WHERE tm.user_id = p.id AND tm.status = 'active'
      );
  ELSE
    SELECT COALESCE(ARRAY_AGG(DISTINCT p.id), ARRAY[]::uuid[])
    INTO v_target_uids
    FROM public.profiles p
    WHERE p.id <> v_user_id
      AND p.is_platform_superadmin = false
      AND NOT EXISTS (SELECT 1 FROM public.organization_members om WHERE om.user_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM public.event_staff es WHERE es.user_id = p.id);
  END IF;

  IF COALESCE(pg_catalog.array_length(v_target_uids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('cleaned', true, 'deletedUsersCount', 0, 'deletedTeamsCount', 0);
  END IF;

  SELECT COALESCE(ARRAY_AGG(DISTINCT eid), ARRAY[]::uuid[])
  INTO v_lock_event_ids
  FROM (
    SELECT se.event_id AS eid FROM public.score_events se WHERE se.actor_user_id = ANY(v_target_uids)
    UNION
    SELECT tm.event_id AS eid FROM public.team_members tm WHERE tm.user_id = ANY(v_target_uids)
    UNION
    SELECT s.event_id AS eid FROM public.submissions s WHERE s.submitted_by_user_id = ANY(v_target_uids)
    UNION
    SELECT a.event_id AS eid FROM public.activity_submissions a WHERE a.submitted_by_user_id = ANY(v_target_uids)
    UNION
    SELECT t.event_id AS eid FROM public.teams t
    WHERE NOT EXISTS (
      SELECT 1 FROM public.team_members tm2 WHERE tm2.team_id = t.id AND tm2.status = 'active'
    )
  ) evs
  WHERE eid IS NOT NULL;

  FOREACH v_eid IN ARRAY v_lock_event_ids
  LOOP
    INSERT INTO auth.event_purge_locks (event_id)
    VALUES (v_eid)
    ON CONFLICT (event_id) DO NOTHING;
  END LOOP;

  -- Clean tables with ON DELETE RESTRICT referencing profiles
  DELETE FROM public.team_hint_unlocks WHERE unlocked_by_user_id = ANY(v_target_uids);
  DELETE FROM public.submissions WHERE submitted_by_user_id = ANY(v_target_uids);
  DELETE FROM public.activity_submissions WHERE submitted_by_user_id = ANY(v_target_uids);
  DELETE FROM public.storage_objects WHERE uploaded_by_user_id = ANY(v_target_uids);
  DELETE FROM public.activity_import_batches WHERE imported_by_user_id = ANY(v_target_uids);

  -- Detach user from teams
  DELETE FROM public.team_members WHERE user_id = ANY(v_target_uids);

  -- Identify orphaned empty teams that no longer have active members
  SELECT COALESCE(ARRAY_AGG(t.id), ARRAY[]::uuid[])
  INTO v_empty_team_ids
  FROM public.teams t
  WHERE NOT EXISTS (
    SELECT 1 FROM public.team_members tm
    WHERE tm.team_id = t.id AND tm.status = 'active'
  );

  IF COALESCE(pg_catalog.array_length(v_empty_team_ids, 1), 0) > 0 THEN
    DELETE FROM public.score_events WHERE team_id = ANY(v_empty_team_ids);
    DELETE FROM public.teams WHERE id = ANY(v_empty_team_ids);
    GET DIAGNOSTICS v_deleted_teams_count = ROW_COUNT;
  END IF;

  -- Nullify optional score_event actors for any multi-member teams that survived
  UPDATE public.score_events
  SET actor_user_id = NULL
  WHERE actor_user_id = ANY(v_target_uids);

  -- Clean auth sessions/credentials when running standalone PostgreSQL auth schema
  IF pg_catalog.to_regclass('auth.sessions') IS NOT NULL THEN
    EXECUTE 'DELETE FROM auth.sessions WHERE user_id = ANY($1)' USING v_target_uids;
  END IF;
  IF pg_catalog.to_regclass('auth.credentials') IS NOT NULL THEN
    EXECUTE 'DELETE FROM auth.credentials WHERE user_id = ANY($1)' USING v_target_uids;
  END IF;

  DELETE FROM public.profiles WHERE id = ANY(v_target_uids);
  DELETE FROM auth.users WHERE id = ANY(v_target_uids);
  GET DIAGNOSTICS v_deleted_users_count = ROW_COUNT;

  -- Recalculate metrics for surviving teams affected by cleanup
  FOR v_touched_team_rows IN
    SELECT DISTINCT t.id AS team_id, t.event_id
    FROM public.teams t
    WHERE t.event_id = ANY(v_lock_event_ids)
  LOOP
    PERFORM public.fn_refresh_team_snapshot_metrics(v_touched_team_rows.event_id, v_touched_team_rows.team_id);
    PERFORM public.fn_recalculate_team_individual_scores(v_touched_team_rows.event_id, v_touched_team_rows.team_id);
  END LOOP;

  FOREACH v_eid IN ARRAY v_lock_event_ids
  LOOP
    DELETE FROM auth.event_purge_locks WHERE event_id = v_eid;
  END LOOP;

  INSERT INTO public.audit_logs (
    actor_user_id, actor_role, action, target_type, metadata
  ) VALUES (
    v_user_id,
    'admin',
    'users.cleanup',
    'profiles',
    jsonb_build_object(
      'mode', v_mode,
      'deletedUsersCount', v_deleted_users_count,
      'deletedTeamsCount', v_deleted_teams_count
    )
  );

  RETURN jsonb_build_object(
    'cleaned', true,
    'deletedUsersCount', v_deleted_users_count,
    'deletedTeamsCount', v_deleted_teams_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_cleanup_users(text, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_cleanup_users(text, uuid[]) TO authenticated;
