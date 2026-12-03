-- ============================================================================
-- Migration: 20261129000700_rls_and_security_boundaries.sql
-- Purpose:   Implement trusted SECURITY DEFINER authorization helpers,
--            column/table privilege revocations, Row Level Security enablement
--            across all 23 public tables, and explicit SELECT/INSERT/UPDATE/DELETE
--            policies enforcing multi-event and team-level isolation.
-- Depends:   20261129000600_triggers_and_integrity.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Trusted SECURITY DEFINER Authorization Helpers (SET search_path = '')
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_platform_superadmin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT p.is_platform_superadmin
      FROM public.profiles p
      WHERE p.id = auth.uid()
    ),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.is_org_member(p_org_id uuid)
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
      WHERE om.organization_id = p_org_id
        AND om.user_id = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.is_org_admin(p_org_id uuid)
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
      WHERE om.organization_id = p_org_id
        AND om.user_id = auth.uid()
        AND om.role IN ('org_owner', 'org_admin')
    );
$$;

CREATE OR REPLACE FUNCTION public.is_org_owner(p_org_id uuid)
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
      WHERE om.organization_id = p_org_id
        AND om.user_id = auth.uid()
        AND om.role = 'org_owner'
    );
$$;

CREATE OR REPLACE FUNCTION public.has_event_role(
  p_event_id uuid,
  p_roles public.event_staff_role[]
)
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
      FROM public.events e
      JOIN public.organization_members om ON om.organization_id = e.organization_id
      WHERE e.id = p_event_id
        AND om.user_id = auth.uid()
        AND om.role IN ('org_owner', 'org_admin')
    )
    OR EXISTS (
      SELECT 1
      FROM public.event_staff es
      WHERE es.event_id = p_event_id
        AND es.user_id = auth.uid()
        AND es.role = ANY(p_roles)
    );
$$;

CREATE OR REPLACE FUNCTION public.my_active_team_id(p_event_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT tm.team_id
  FROM public.team_members tm
  WHERE tm.event_id = p_event_id
    AND tm.user_id = auth.uid()
    AND tm.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_level_unlocked_for_user(
  p_event_id uuid,
  p_level_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.team_level_states tls
    JOIN public.teams t ON t.id = tls.team_id AND t.event_id = tls.event_id
    WHERE tls.event_id = p_event_id
      AND tls.level_id = p_level_id
      AND tls.team_id = public.my_active_team_id(p_event_id)
      AND t.status IN ('registered', 'active')
      AND tls.status IN ('unlocked', 'completed')
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_profile(p_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    p_profile_id = auth.uid()
    OR public.is_platform_superadmin()
    OR EXISTS (
      SELECT 1
      FROM public.team_members tm_self
      JOIN public.team_members tm_other
        ON tm_other.team_id = tm_self.team_id
       AND tm_other.event_id = tm_self.event_id
      WHERE tm_self.user_id = auth.uid()
        AND tm_self.status = 'active'
        AND tm_other.user_id = p_profile_id
        AND tm_other.status = 'active'
    )
    OR EXISTS (
      SELECT 1
      FROM public.team_members tm
      WHERE tm.user_id = p_profile_id
        AND public.has_event_role(
          tm.event_id,
          ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.event_staff es
      WHERE es.user_id = p_profile_id
        AND public.has_event_role(
          es.event_id,
          ARRAY['event_admin']::public.event_staff_role[]
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_read_event_leaderboard(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.events e
    WHERE e.id = p_event_id
      AND (
        (e.leaderboard_visibility = 'public' AND e.status <> 'draft')
        OR (
          e.leaderboard_visibility = 'participants_only'
          AND (
            public.my_active_team_id(e.id) IS NOT NULL
            OR public.has_event_role(
              e.id,
              ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
            )
          )
        )
        OR (
          e.leaderboard_visibility = 'admins_only'
          AND public.has_event_role(
            e.id,
            ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
          )
        )
        OR (
          e.leaderboard_visibility = 'hidden'
          AND public.has_event_role(
            e.id,
            ARRAY['event_admin']::public.event_staff_role[]
          )
        )
      )
  );
$$;

-- Restrict helper execute permissions strictly
REVOKE ALL ON FUNCTION public.is_platform_superadmin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_org_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_org_admin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_org_owner(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_event_role(uuid, public.event_staff_role[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_active_team_id(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_level_unlocked_for_user(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_profile(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_read_event_leaderboard(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_platform_superadmin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_org_member(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_org_admin(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_org_owner(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_event_role(uuid, public.event_staff_role[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_active_team_id(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_level_unlocked_for_user(uuid, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_profile(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_event_leaderboard(uuid) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Enable RLS Across All 23 Tables & Lock Down Base Table Privileges
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_leaderboard_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_join_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.challenge_answer_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hint_contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_level_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_challenge_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_hint_unlocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_score_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Baseline least-privilege reset for client roles
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- Re-grant strictly scoped table privileges (RLS enforces row-level authorization)
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (display_name) ON public.profiles TO authenticated;

GRANT SELECT ON public.organizations TO anon, authenticated;
GRANT INSERT, UPDATE ON public.organizations TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_members TO authenticated;

GRANT SELECT ON public.events TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.events TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_staff TO authenticated;
GRANT SELECT ON public.event_leaderboard_signals TO anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.teams TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_members TO authenticated;

-- team_secrets, team_join_attempts, and challenge_answer_configs remain 100% REVOKED from anon/authenticated

GRANT SELECT, INSERT, UPDATE, DELETE ON public.levels TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.challenges TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.hints TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.hint_contents TO authenticated;

-- Authoritative gameplay state, submissions, and ledgers: read-only via RLS; writes via Phase 3 RPCs
GRANT SELECT ON public.team_level_states TO authenticated;
GRANT SELECT ON public.team_challenge_states TO authenticated;
GRANT SELECT ON public.team_hint_unlocks TO authenticated;
GRANT SELECT ON public.submissions TO authenticated;
GRANT SELECT ON public.score_events TO authenticated;
GRANT SELECT ON public.team_score_snapshots TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.announcements TO authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Explicit Row-Level Security Policies
-- ----------------------------------------------------------------------------

-- [1] profiles
CREATE POLICY profiles_select_scoped
  ON public.profiles FOR SELECT TO authenticated
  USING (public.can_view_profile(id));

CREATE POLICY profiles_update_own
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- [2] organizations
CREATE POLICY organizations_select_anon
  ON public.organizations FOR SELECT TO anon
  USING (
    status = 'active'
    AND EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.organization_id = organizations.id
        AND e.visibility = 'public_listed'
        AND e.status <> 'draft'
    )
  );

CREATE POLICY organizations_select_auth
  ON public.organizations FOR SELECT TO authenticated
  USING (
    public.is_org_member(id)
    OR (
      status = 'active'
      AND EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.organization_id = organizations.id
          AND e.visibility = 'public_listed'
          AND e.status <> 'draft'
      )
    )
  );

CREATE POLICY organizations_insert_superadmin
  ON public.organizations FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_superadmin());

CREATE POLICY organizations_update_owner
  ON public.organizations FOR UPDATE TO authenticated
  USING (public.is_org_owner(id))
  WITH CHECK (public.is_org_owner(id));

-- [3] organization_members
CREATE POLICY org_members_select
  ON public.organization_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_org_admin(organization_id));

CREATE POLICY org_members_insert_owner
  ON public.organization_members FOR INSERT TO authenticated
  WITH CHECK (public.is_org_owner(organization_id));

CREATE POLICY org_members_update_owner
  ON public.organization_members FOR UPDATE TO authenticated
  USING (public.is_org_owner(organization_id))
  WITH CHECK (public.is_org_owner(organization_id));

CREATE POLICY org_members_delete_owner
  ON public.organization_members FOR DELETE TO authenticated
  USING (public.is_org_owner(organization_id));

-- [4] events
CREATE POLICY events_select_anon
  ON public.events FOR SELECT TO anon
  USING (visibility = 'public_listed' AND status <> 'draft');

CREATE POLICY events_select_auth
  ON public.events FOR SELECT TO authenticated
  USING (
    (visibility = 'public_listed' AND status <> 'draft')
    OR public.my_active_team_id(id) IS NOT NULL
    OR public.has_event_role(
      id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
  );

CREATE POLICY events_insert_org_admin
  ON public.events FOR INSERT TO authenticated
  WITH CHECK (public.is_org_admin(organization_id) AND status = 'draft');

CREATE POLICY events_update_admin
  ON public.events FOR UPDATE TO authenticated
  USING (public.has_event_role(id, ARRAY['event_admin']::public.event_staff_role[]))
  WITH CHECK (public.has_event_role(id, ARRAY['event_admin']::public.event_staff_role[]));

CREATE POLICY events_delete_draft_org_admin
  ON public.events FOR DELETE TO authenticated
  USING (public.is_org_admin(organization_id) AND status = 'draft');

-- [5] event_staff
CREATE POLICY event_staff_select
  ON public.event_staff FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY event_staff_insert_admin
  ON public.event_staff FOR INSERT TO authenticated
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY event_staff_update_admin
  ON public.event_staff FOR UPDATE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  )
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY event_staff_delete_admin
  ON public.event_staff FOR DELETE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

-- [6] event_leaderboard_signals
CREATE POLICY leaderboard_signals_select_anon
  ON public.event_leaderboard_signals FOR SELECT TO anon
  USING (public.can_read_event_leaderboard(event_id));

CREATE POLICY leaderboard_signals_select_auth
  ON public.event_leaderboard_signals FOR SELECT TO authenticated
  USING (public.can_read_event_leaderboard(event_id));

-- [7] teams
CREATE POLICY teams_select
  ON public.teams FOR SELECT TO authenticated
  USING (
    id = public.my_active_team_id(event_id)
    OR public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
  );

CREATE POLICY teams_insert_admin
  ON public.teams FOR INSERT TO authenticated
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY teams_update_admin
  ON public.teams FOR UPDATE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  )
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY teams_delete_admin
  ON public.teams FOR DELETE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

-- [8] team_members
CREATE POLICY team_members_select
  ON public.team_members FOR SELECT TO authenticated
  USING (
    team_id = public.my_active_team_id(event_id)
    OR public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
  );

CREATE POLICY team_members_insert_admin
  ON public.team_members FOR INSERT TO authenticated
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY team_members_update_admin
  ON public.team_members FOR UPDATE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  )
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY team_members_delete_admin
  ON public.team_members FOR DELETE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

-- [9] levels
CREATE POLICY levels_select
  ON public.levels FOR SELECT TO authenticated
  USING (
    public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
    OR (
      is_published = true
      AND public.my_active_team_id(event_id) IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id = levels.event_id
          AND e.status IN ('live', 'paused', 'closed')
      )
    )
  );

CREATE POLICY levels_insert_admin
  ON public.levels FOR INSERT TO authenticated
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY levels_update_admin
  ON public.levels FOR UPDATE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  )
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY levels_delete_admin
  ON public.levels FOR DELETE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

-- [10] challenges
CREATE POLICY challenges_select
  ON public.challenges FOR SELECT TO authenticated
  USING (
    public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
    OR (
      is_published = true
      AND public.is_level_unlocked_for_user(event_id, level_id)
      AND EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id = challenges.event_id
          AND e.status IN ('live', 'paused', 'closed')
      )
    )
  );

CREATE POLICY challenges_insert_admin
  ON public.challenges FOR INSERT TO authenticated
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY challenges_update_admin
  ON public.challenges FOR UPDATE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  )
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY challenges_delete_admin
  ON public.challenges FOR DELETE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

-- [11] hints
CREATE POLICY hints_select
  ON public.hints FOR SELECT TO authenticated
  USING (
    public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
    OR (
      is_published = true
      AND EXISTS (
        SELECT 1
        FROM public.challenges c
        JOIN public.events e ON e.id = c.event_id
        WHERE c.id = hints.challenge_id
          AND c.event_id = hints.event_id
          AND c.is_published = true
          AND e.status IN ('live', 'paused', 'closed')
          AND public.is_level_unlocked_for_user(c.event_id, c.level_id)
      )
    )
  );

CREATE POLICY hints_insert_admin
  ON public.hints FOR INSERT TO authenticated
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY hints_update_admin
  ON public.hints FOR UPDATE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  )
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY hints_delete_admin
  ON public.hints FOR DELETE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

-- [12] hint_contents
CREATE POLICY hint_contents_select
  ON public.hint_contents FOR SELECT TO authenticated
  USING (
    public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader']::public.event_staff_role[]
    )
    OR EXISTS (
      SELECT 1
      FROM public.team_hint_unlocks thu
      WHERE thu.hint_id = hint_contents.hint_id
        AND thu.event_id = hint_contents.event_id
        AND thu.team_id = public.my_active_team_id(hint_contents.event_id)
    )
  );

CREATE POLICY hint_contents_insert_admin
  ON public.hint_contents FOR INSERT TO authenticated
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY hint_contents_update_admin
  ON public.hint_contents FOR UPDATE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  )
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY hint_contents_delete_admin
  ON public.hint_contents FOR DELETE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

-- [13] team_level_states (read-only for own team or staff)
CREATE POLICY tls_select
  ON public.team_level_states FOR SELECT TO authenticated
  USING (
    team_id = public.my_active_team_id(event_id)
    OR public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
  );

-- [14] team_challenge_states (read-only for own team or staff)
CREATE POLICY tcs_select
  ON public.team_challenge_states FOR SELECT TO authenticated
  USING (
    team_id = public.my_active_team_id(event_id)
    OR public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
  );

-- [15] team_hint_unlocks (read-only for own team or staff)
CREATE POLICY thu_select
  ON public.team_hint_unlocks FOR SELECT TO authenticated
  USING (
    team_id = public.my_active_team_id(event_id)
    OR public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
  );

-- [16] submissions (read-only for own team or staff)
CREATE POLICY submissions_select
  ON public.submissions FOR SELECT TO authenticated
  USING (
    team_id = public.my_active_team_id(event_id)
    OR public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
  );

-- [17] score_events (read-only for own team or staff)
CREATE POLICY score_events_select
  ON public.score_events FOR SELECT TO authenticated
  USING (
    team_id = public.my_active_team_id(event_id)
    OR public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
  );

-- [18] team_score_snapshots (read-only for own team or staff)
CREATE POLICY team_score_snapshots_select
  ON public.team_score_snapshots FOR SELECT TO authenticated
  USING (
    team_id = public.my_active_team_id(event_id)
    OR public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
  );

-- [19] announcements
CREATE POLICY announcements_select
  ON public.announcements FOR SELECT TO authenticated
  USING (
    public.has_event_role(
      event_id,
      ARRAY['event_admin', 'grader', 'proctor', 'viewer']::public.event_staff_role[]
    )
    OR (
      public.my_active_team_id(event_id) IS NOT NULL
      AND (
        target_audience = 'all_participants'
        OR (
          target_audience = 'specific_team'
          AND target_team_id = public.my_active_team_id(event_id)
        )
      )
    )
  );

CREATE POLICY announcements_insert_admin
  ON public.announcements FOR INSERT TO authenticated
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY announcements_update_admin
  ON public.announcements FOR UPDATE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  )
  WITH CHECK (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

CREATE POLICY announcements_delete_admin
  ON public.announcements FOR DELETE TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
  );

-- [20] audit_logs (read-only for event_admin / org_admin / platform_superadmin)
CREATE POLICY audit_logs_select_admin
  ON public.audit_logs FOR SELECT TO authenticated
  USING (
    public.is_platform_superadmin()
    OR (organization_id IS NOT NULL AND public.is_org_admin(organization_id))
    OR (
      event_id IS NOT NULL
      AND public.has_event_role(event_id, ARRAY['event_admin']::public.event_staff_role[])
    )
  );
