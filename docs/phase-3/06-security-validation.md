# 06 — Phase 3 Security Validation

**Document ID:** `TEKACE-P3-06`  
**Phase:** Phase 3 — Team Identity & Authentication Portal  

---

## 1. Threat Scenarios Tested Against Real Database & Portal Guards

| # | Attack / Failure Scenario | Enforcement Layer Verified | Verified Result |
| :---: | :--- | :--- | :--- |
| **1** | Team A attempts to read Team B's records | PostgreSQL RLS (`20261129000700`) + `rpc_resolve_team_portal_context` (`20261129000800`) | Team A receives only Team A's context, announcements, and submission (`0` Team B rows). |
| **2** | Team A modifies `team_id` in URL (`/team/dashboard?team_id=tampered-team-b`) | `TeamDashboardPage` ignores `team_id` query params; RPC takes NO `team_id` argument | Backend resolves Team A strictly from `auth.uid()`; RPC called with `{}`. |
| **3** | Team A modifies client-side state / requests unauthorized event ID | `rpc_resolve_team_portal_context(p_event_id)` checks `team_members.user_id = auth.uid()` | Returns `resolutionStatus: 'unauthorized_event'` and `activeContext: null`. |
| **4** | Unauthenticated user opens `/team/dashboard` or `/team/submissions` | `RequireTeamAuth` + `REVOKE ALL FROM anon` on RPCs & tables | Frontend redirects to `/team/login` without flashing dashboard; PostgreSQL rejects `anon` (`permission denied`). |
| **5** | Disabled / disqualified account attempts to log in or access dashboard | GoTrue banned error handling + `rpc_resolve_team_portal_context` `team_disabled` gate | Login surfaces disabled account error; disqualified team receives `team_disabled` with `activeContext: null` and `authorized: false` on submissions. |
| **6** | Session expires or is revoked mid-session or across refresh | `restoreValidatedSession()` (`getUser`) + `onAuthStateChange('SIGNED_OUT')` | Clears `QueryClient` cache, purges local session, redirects to `/team/login` with expiry banner. |
| **7** | Removed team member attempts to query team data | `my_active_team_id` filters `status = 'active'`; RPC returns `'no_team_membership'` | Removed member receives `0` rows from RLS and `activeContext: null` from RPC. |
| **8** | User attempts manual role escalation (`is_platform_superadmin`, `event_staff`) | Phase 2 column revokes, triggers & RLS | Rejected with `42501 permission denied` / RLS violation. |
| **9** | Refreshing protected routes (`/team/dashboard`, `/team/submissions`) | `AuthProvider` `initializing` gate + `restoreValidatedSession()` | Valid session restores dashboard cleanly; invalid/expired session redirects safely. |
| **10** | Direct Supabase API (`PostgREST`) query to private tables | Phase 2 `REVOKE` + RLS | `challenge_answer_configs`, `team_secrets`, and `team_join_attempts` deny all client reads; `submissions`/`score_events` filter strictly by `my_active_team_id`. |
