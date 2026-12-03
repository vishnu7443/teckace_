# 04 — Authentication & Authorization Architecture

**Document ID:** `TEKACE-P2-04`  
**Phase:** Phase 2 — Database Architecture & Security Foundation  

---

## 1. Identity & Account Provisioning (`auth.users` -> `public.profiles`)

- All authenticated actors rely on Supabase Auth JWTs (`auth.uid()`).
- On signup (`AFTER INSERT ON auth.users`), `public.handle_new_auth_user()` creates the corresponding `public.profiles` row cleanly:
  - Extracts `display_name` from metadata or email prefix (validated `2..80` chars, fallback `'Participant'`).
  - **Hardcodes `is_platform_superadmin = false`** regardless of any client-supplied metadata flags.
- Column-level grants restrict `authenticated` updates strictly to `profiles.display_name`, reinforced by `tg_prevent_profile_privilege_escalation()`.

---

## 2. Role Hierarchy & Scope Isolation

1. **Platform Superadmin (`profiles.is_platform_superadmin = true`)**:
   - Can bootstrap `organizations` and assign initial `org_owner` rows.
   - Modifiable strictly by DB owner (`postgres`/`supabase_admin`) or `service_role`.
2. **Organization Owner & Admin (`organization_members.role IN ('org_owner', 'org_admin')`)**:
   - Scoped strictly to their `organization_id`.
   - `org_owner` manages `organization_members` (`org_owner`/`org_admin`); `org_admin` creates/deletes draft events and inherits `event_admin` authority exclusively for events owned by their organization.
3. **Event Staff (`event_staff.role IN ('event_admin', 'grader', 'proctor', 'viewer')`)**:
   - Scoped strictly to a single `event_id`.
   - `event_admin` manages event settings (excluding reassigning `organization_id`, blocked by trigger), staff, teams, levels, challenges, hints, announcements, and reads event `audit_logs`.
   - `grader` reads event submissions/challenges/`hint_contents` (in Phase 3 grades manual submissions via RPC).
   - `proctor` and `viewer` have read-only live observation rights (without `hint_contents`, `challenge_answer_configs`, or `audit_logs`).
4. **Team Accounts (`team_members` with `status = 'active'`)**:
   - Unified model supporting both individual participants and admin-provisioned team accounts.
   - `my_active_team_id(event_id)` evaluates strictly against `auth.uid()` and `status = 'active'`; marking a member `removed` or disqualifying a team revokes challenge/team visibility immediately without waiting for JWT expiry.
5. **Public / Anonymous (`anon`)**:
   - Can read ONLY `public_listed` non-draft `events`, owning active `organizations`, and visibility-permitted `event_leaderboard_signals`. Zero access to teams, profiles, challenges, or submissions.
