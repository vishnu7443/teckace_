# 05 — Trusted Backend Boundaries & Function Permissions

**Document ID:** `TEKACE-P2-05`  
**Phase:** Phase 2 — Database Architecture & Security Foundation  

---

## 1. Security Boundary Principles Enforced in Database

1. **Untrusted Client Rule**: Client roles (`anon`, `authenticated`) have zero write access to `score_events`, `team_score_snapshots`, `submissions`, `team_level_states`, `team_challenge_states`, `team_hint_unlocks`, `audit_logs`, `event_leaderboard_signals`, `team_secrets`, `team_join_attempts`, and `challenge_answer_configs`.
2. **Zero Answer Exposure**: `challenge_answer_configs` and `team_secrets` revoke ALL privileges from `PUBLIC`, `anon`, and `authenticated`. Additionally, `chk_challenges_no_answer_leak` rejects storing `"is_correct"` inside participant-visible `challenges.options_json`, and `tg_audit_record_change()` redacts `challenge_answer_configs` payloads (`{"secret_redacted": true}`) before writing `audit_logs`.
3. **Server-Resolved Identity**: Every RLS helper reads `auth.uid()` directly inside PostgreSQL rather than accepting client-supplied user or team identifiers.

---

## 2. Database Function Inventory & Execution Permissions

### 2.1 Authorization Helpers (`SECURITY DEFINER`, `STABLE`, `SET search_path = ''`)

| Function | Executable By | Purpose |
| :--- | :--- | :--- |
| `public.is_platform_superadmin()` | `anon`, `authenticated` | Returns `true` iff `auth.uid()` has `profiles.is_platform_superadmin = true`. |
| `public.is_org_member(uuid)` | `anon`, `authenticated` | Checks `organization_members` membership for `auth.uid()`. |
| `public.is_org_admin(uuid)` | `anon`, `authenticated` | Checks `org_owner` or `org_admin` membership for `auth.uid()`. |
| `public.is_org_owner(uuid)` | `anon`, `authenticated` | Checks `org_owner` membership for `auth.uid()`. |
| `public.has_event_role(uuid, event_staff_role[])` | `anon`, `authenticated` | Checks owning `org_owner`/`org_admin` or scoped `event_staff.role` for `auth.uid()`. |
| `public.my_active_team_id(uuid)` | `anon`, `authenticated` | Resolves caller's single active `team_id` in `p_event_id`. |
| `public.is_level_unlocked_for_user(uuid, uuid)` | `anon`, `authenticated` | Verifies active non-disqualified team + `unlocked`/`completed` level state. |
| `public.can_view_profile(uuid)` | `authenticated` | Scopes `profiles` reads to self, active teammates, event staff, or superadmin. |
| `public.can_read_event_leaderboard(uuid)` | `anon`, `authenticated` | Evaluates `events.leaderboard_visibility` against caller's role/membership. |

### 2.2 Internal Trigger Functions (`REVOKE ALL FROM PUBLIC`)

All 12 internal trigger functions (`tg_set_updated_at`, `tg_bump_version_and_updated_at`, `tg_reject_immutable_mutation`, `tg_enforce_event_state_transition`, `tg_prevent_event_org_reassignment`, `tg_prevent_level_delete_with_submissions`, `tg_bootstrap_event_signal`, `tg_bootstrap_team_snapshot`, `tg_sync_score_snapshot`, `handle_new_auth_user`, `tg_prevent_profile_privilege_escalation`, `tg_audit_record_change`) enforce `SET search_path = ''`, fully qualify object names (`public.*`, `pg_catalog.*`, `auth.*`), and explicitly revoke `EXECUTE` from `PUBLIC`, `anon`, and `authenticated`.
