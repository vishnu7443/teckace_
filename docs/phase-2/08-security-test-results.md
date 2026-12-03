# 08 — Phase 2 Security Test Results

**Document ID:** `TEKACE-P2-08`  
**Phase:** Phase 2 — Database Architecture & Security Foundation  

---

## 1. Test Execution Environment & Honest Limitation Disclosure

- **Executed PostgreSQL Engine**: `@electric-sql/pglite@0.6.1` (genuine compiled PostgreSQL 19.0 WASM runtime with `pgcrypto` contrib extension enabled), simulating Supabase `auth.users`, `auth.uid()`, `auth.role()`, `anon`, `authenticated`, and `service_role` in `tests/helpers/pglite-supabase.ts`, executing all 7 production files in `supabase/migrations/` verbatim.
- **Local Docker Limitation**: `supabase start` / `supabase db reset` / `supabase test db` (`supabase/tests/rls_security.pgtap.sql`) were **not executed locally** because Docker Desktop's engine daemon is stopped on this Windows host (`//./pipe/dockerDesktopLinuxEngine` unreachable) and `supabase` CLI is not globally installed. The `pgTAP` test file is staged and ready for CI/Docker execution.

---

## 2. Executed Migration & Metadata Verification (`tests/db-migrations.test.ts` — 6 Passed)

| Test Case | Outcome | Verified Assertion |
| :--- | :---: | :--- |
| Fresh migration execution | **PASS** | All 7 migrations (`000100`–`000700`) create all 23 expected `public` tables from an empty database. |
| 100% RLS coverage | **PASS** | `pg_class.relrowsecurity = true` verified on every table in `public` (`unprotected = []`). |
| `SECURITY DEFINER` search path hygiene | **PASS** | Every `SECURITY DEFINER` function (`>= 10` functions) carries `proconfig` `search_path=""`. |
| Internal trigger permission lockdown | **PASS** | All 12 `tg_*` and `handle_new_auth_user()` functions return `anon_exec = false, auth_exec = false`. |
| Index & uniqueness verification | **PASS** | Confirmed `uq_team_members_active_per_event`, `idx_snapshots_leaderboard`, `idx_submissions_event_pending`, `idx_audit_event_time`, `uq_levels_event_sort_order`, `uq_challenges_level_sort_order`. |
| Typed client integration | **PASS** | `createSupabaseBrowserClient()` accepts `Database` contract (`src/types/database.ts`), omitting revoked secret tables. |

---

## 3. Executed Database Security & Isolation Suite (`tests/db-security.test.ts` — 7 Passed)

| Security Area | Permitted Operations Verified | Denied / Attack Operations Verified | Outcome |
| :--- | :--- | :--- | :---: |
| **Signup & Privilege Escalation** | User updates own `profiles.display_name`. | Signup metadata `"is_platform_superadmin": true` forced `false`; `UPDATE (is_platform_superadmin)` rejected (`permission denied`); self-insert into `event_staff` rejected (`row-level security`). | **PASS** |
| **Team & Cross-Event FKs** | Removed member (`removed_at` set) frees slot; same user joins separate teams in Event 1 and Event 2. | `status='removed'` without `removed_at` rejected; `status='disqualified'` without reason rejected; duplicate active team in same event rejected (`23505`); duplicate normalized team name rejected (`23505`); cross-event `team_members` FK rejected (`23503`). | **PASS** |
| **Answers, Locked Levels & Hints** | Team A reads unlocked published `chg1Pub` and `hint1Pub`; Team A reads `hint_contents` only after `team_hint_unlocks`. | `"is_correct"` in `options_json` rejected (`23514`); cross-event `challenges` FK rejected (`23503`); `challenge_answer_configs` & `team_secrets` return `permission denied` for BOTH participant and `event_admin`; locked Level 2, unpublished challenges, unpublished-challenge hints, and un-unlocked `hint_contents` return `0` rows (and Team B sees `0` rows after Team A unlocks). | **PASS** |
| **Cross-Team & Cross-Event Isolation** | Team A reads own submissions/teams/`specific_team` announcements; Event 1 Admin updates Event 1. | Team A sees `0` Team B rows; removed member immediately sees `0` Team A submissions; Event 1 Admin blocked from moving Event 1 to Org B (`42501`) and updates `0` rows on Event 2. | **PASS** |
| **Ledger Immutability & Clamp Math** | Backend `score_events` (`-20` hint -> `+100` solve) syncs `team_score_snapshots` (`raw=-20->80`, `effective=0->80`). | Participant writes to `score_events`, `team_score_snapshots`, `audit_logs` rejected (`permission denied`); `UPDATE` on `score_events` & `DELETE` on `audit_logs` blocked by append-only trigger; `challenge_answer_configs` audit rows log `secret_redacted: true` without leaking answers. | **PASS** |
| **State Machine & `anon` Isolation** | `published -> live -> paused -> live -> closed -> archived` updates `paused_at`; `anon` reads `public_listed` non-draft `event1`. | `draft -> paused`, `draft -> live`, `archived -> live` rejected (`INVALID_STATE_TRANSITION`); `anon` denied (`permission denied`) on `teams`, `profiles`, `submissions`, `audit_logs`, `challenges`; `0` draft/private events leaked. | **PASS** |
| **Staff Granularity & DQ Cutoff** | `grader` reads submissions + `hint_contents`; `proctor` reads submissions. | Disqualified team member receives `0` challenges even with unlocked `team_level_states`; `grader` sees `0` `audit_logs` and updates `0` events; `proctor` sees `0` `hint_contents` and `0` `audit_logs`. | **PASS** |
