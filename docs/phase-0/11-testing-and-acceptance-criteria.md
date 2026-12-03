# 11 — Testing Strategy, Security Test Cases & Acceptance Criteria

**Document ID:** `TEKACE-P0-11`  
**Phase:** Phase 0  
**Scope:** Test Pyramid, PostgreSQL/RLS Verification, Concurrency & Idempotency Tests, Security Penetration Matrix, and Requirement-to-Test Traceability  

---

## 1. Multi-Layer Testing Strategy

| Layer | Tools | Execution Target | Focus & Coverage Gate |
| :--- | :--- | :--- | :--- |
| **1. Database & RLS Tests** | `pgTAP` + SQL test harness (`supabase test db`) | Ephemeral local/CI PostgreSQL | Table constraints, composite FKs, RLS isolation (`anon`, participant, cross-event admin), trigger immutability (`score_events`, `audit_logs`), `SECURITY DEFINER` privilege checks. |
| **2. Pure Domain & Edge Unit Tests** | Vitest (TS) + Deno test (Edge) | In-memory / mocked | Zod schemas, timer countdown offset math, CSV validation/escaping, Markdown XSS sanitizer, client idempotency key preservation. |
| **3. RPC Concurrency & Scoring Integration Tests** | Vitest + real local Supabase PostgreSQL | Local Supabase DB | All 7 question graders, partial credit edge cases, zero-score hint-penalty exploit, pause/resume math, 20-way parallel submission lock serialization, idempotency replay, freeze window leaderboard reconstruction. |
| **4. End-to-End Browser Tests** | Playwright + `@axe-core/playwright` | Vite preview + local Supabase | Multi-actor flows (Admin builds/starts event -> Team joins/solves -> Dual teammates submit -> Pause/Resume -> Grader reviews -> Public frozen/unfrozen leaderboard), mobile/desktop responsive checks, WCAG AA a11y checks. |
| **5. Load & Spike Simulation** | `k6` or Node parallel client script | Staging Supabase project | `T=0` 300-user start spike, 150-team sustained submissions, `rpc_get_leaderboard` p95 < 80ms (`NFR-PERF-02`). |

---

## 2. Mandatory Security & Anti-Cheat Test Suite (`SEC-TC-*`)

| Test ID | Attack Scenario | Expected Outcome (PASS Gate) | Maps To |
| :--- | :--- | :--- | :--- |
| **SEC-TC-01** | Participant queries `GET /rest/v1/challenge_answer_configs?select=*` and `GET /rest/v1/team_secrets?select=*` with valid participant JWT. | PostgreSQL rejects with `permission denied for table` (`42501`) / 0 rows exposed. | `FR-CHG-03`, `NFR-SEC-01` |
| **SEC-TC-02** | Participant queries `GET /rest/v1/hint_contents?select=*` for a hint NOT yet unlocked by their team. | Returns empty array `[]` (0 rows). Only unlocked hints appear. | `FR-CHG-04`, `NFR-SEC-01` |
| **SEC-TC-03** | Participant calls `rpc_get_team_workspace` or queries `challenges` directly for a **locked** Level 2 or **unpublished** challenge. | Returns 0 Level 2 challenges; direct REST query returns `[]`. | `FR-LVL-04`, `FR-CHG-01` |
| **SEC-TC-04** | Participant calls `rpc_submit_answer` passing another team's `challenge` or tries to mutate `submissions`/`score_events` via direct `POST`/`PATCH`/`DELETE`. | Direct table writes fail with `42501`; RPC resolves caller's own team strictly from `auth.uid()`. | `FR-SUB-01`, `FR-SCR-01` |
| **SEC-TC-05** | Event Admin of Event A calls `rpc_admin_adjust_score` or `rpc_admin_get_challenge_secret` targeting Event B. | Rejected with `403 FORBIDDEN`. | `FR-EVT-05`, `NFR-SEC-02` |
| **SEC-TC-06** | Participant updates `profiles` via REST `PATCH` attempting `{"is_platform_superadmin": true}`. | Rejected at column privilege level (`42501`). | `FR-AUTH-04`, `NFR-SEC-02` |
| **SEC-TC-07** | Team at `0` points unlocks `-20` hint, then solves `+100` challenge (`allow_negative_team_score = false`). | Displayed score during penalty = `0`, `raw_ledger_sum = -20`; post-solve `effective_score = 80`. | `BD-03`, `FR-SCR-01` |
| **SEC-TC-08** | Two team members fire `rpc_submit_answer` simultaneously (via `Promise.all`) when `attempt_limit = 1` remains. | Exactly 1 submission succeeds (`attempt_number = limit`); second fails with `ATTEMPT_LIMIT_REACHED`. | `FR-SUB-03`, `NFR-CONC-01` |
| **SEC-TC-09** | Client replays identical `rpc_submit_answer` 5 times with same `idempotency_key`; replays with DIFFERENT `payload` and same key. | Same payload returns cached result (`idempotentReplay: true`, 1 attempt used); changed payload fails `IDEMPOTENCY_PAYLOAD_MISMATCH`. | `FR-SUB-02`, `NFR-REL-02` |
| **SEC-TC-10** | Participant submits 1ms after `scheduled_end_at`, during `paused` state, or after team `disqualified`. | Rejected deterministically with `TIME_EXPIRED`, `EVENT_PAUSED`, or `TEAM_DISQUALIFIED`. | `FR-TMR-02`, `FR-TMR-04` |
| **SEC-TC-11** | Spectator calls `rpc_get_leaderboard` anonymously when `leaderboard_visibility = 'participants_only'`, or during `leaderboard_freeze_at`. | `participants_only` returns `403 FORBIDDEN`; during freeze, public caller sees frozen pre-freeze scores while Admin sees live updates. | `FR-LDR-02`, `FR-LDR-03` |
| **SEC-TC-12** | Malicious user injects `<img src=x onerror=alert(1)>` in team name, announcement markdown, and `long_form` answer. | Rendered strictly as inert text / sanitized DOM without script execution. | `NFR-SEC-04` |
| **SEC-TC-13** | Automated bundle inspection scans `dist/assets/*.js` after `vite build`. | Zero occurrences of `service_role`, `SUPABASE_SERVICE_ROLE_KEY`, or DB passwords. | `NFR-SEC-01` |

---

## 3. Requirement-to-Architecture-to-Test Traceability Matrix (Step 4 Cross-Check)

| Requirement Group | DB Tables (`06`) | Security / RLS (`07`) | API / RPC (`08`) | UI Routes (`10`) | Phase (`13`) | Primary Verification Tests |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `FR-AUTH-01..05` | `profiles`, `team_secrets` | JWT + Column revoke | `Auth`, `admin-provision-team-credentials` | `/auth/*` | P1, P2 | `SEC-TC-06`, Playwright Auth E2E |
| `FR-ORG-01`, `FR-EVT-01..05` | `organizations`, `organization_members`, `events`, `event_staff` | `is_org_admin`, `has_event_role` | `rpc_admin_upsert_event`, `rpc_admin_transition_event_state`, `rpc_admin_run_preflight` | `/admin`, `/admin/events/:id` | P1, P2, P4 | `SEC-TC-05`, State-machine unit tests |
| `FR-TEAM-01..06` | `teams`, `team_secrets`, `team_members` | Partial unique active index, `FOR UPDATE` join | `rpc_create_team`, `rpc_join_team`, `rpc_leave_team`, `admin-bulk-import-teams` | `/events/:slug/join`, `/admin/events/:id/teams` | P1, P2 | Unique-team pgTAP, Roster-lock E2E |
| `FR-LVL-01..05` | `levels`, `team_level_states` | `is_level_unlocked_for_user` | `rpc_get_team_workspace`, `rpc_admin_unlock_level` | `/play`, `/play/levels/:id`, `/admin/.../builder` | P1, P3, P4 | `SEC-TC-03`, Unlock policy matrix test |
| `FR-CHG-01..05` | `challenges`, `challenge_answer_configs`, `hints`, `hint_contents`, `team_hint_unlocks` | Zero client SELECT on secrets & locked hint bodies | `rpc_admin_upsert_challenge`, `rpc_unlock_hint` | `/play/challenges/:id`, `/admin/.../builder` | P1, P3, P4 | `SEC-TC-01`, `SEC-TC-02`, Hint idempotency |
| `FR-SUB-01..06` | `submissions`, `team_challenge_states` | Derived `team_id`, `FOR UPDATE` row lock | `rpc_submit_answer` | `/play/challenges/:id`, `/play/submissions` | P1, P3 | `SEC-TC-04`, `SEC-TC-08`, `SEC-TC-09`, All 7 grader suites |
| `FR-SCR-01..05` | `score_events`, `team_score_snapshots` | Append-only trigger blocking `UPDATE`/`DELETE` | `rpc_submit_answer`, `rpc_admin_grade_submission`, `rpc_admin_adjust_score`, `rpc_admin_regrade_challenge` | `/admin/.../grading`, `/admin/.../scores` | P1, P3, P4 | `SEC-TC-07`, Ledger sum reconciliation check |
| `FR-TMR-01..04` | `events`, `teams` | Server `now()` authority | `rpc_get_server_time`, `rpc_admin_adjust_timer` | Global Timer Bar, Paused Overlay | P1, P3, P4 | `SEC-TC-10`, Pause/Resume drift math test |
| `FR-LDR-01..04`, `FR-ANN-01` | `team_score_snapshots`, `event_leaderboard_signals`, `announcements` | Visibility + freeze window enforcement | `rpc_get_leaderboard`, Realtime channels | `/events/:slug/leaderboard`, Banners | P1, P3, P4 | `SEC-TC-11`, Tie-break determinism test |
| `FR-ADM-01..02`, `FR-AUD-01` | `audit_logs`, `submissions` | Append-only trigger, `event_admin` scope | `admin-export-results`, Admin RPCs | `/admin/events/:id/*` | P4, P5 | Audit completeness check, CSV export verification |
| `NFR-PERF-01..05` | Composite & partial indexes | Helper function `STABLE` optimization | Indexed RPCs, debounced leaderboard | Lazy Admin bundle | P5 | `k6` 300-user spike & Lighthouse budget |

---

## 4. Phase Exit & Release Acceptance Criteria (Measurable Gates)

Before releasing v1.0 for a live student competition:
1. **100% Pass** on all `pgTAP` RLS/constraint tests and all 13 `SEC-TC-*` tests.
2. **Zero Ledger Drift**: Reconciliation query `SELECT COUNT(*) FROM team_score_snapshots s WHERE s.raw_ledger_sum != (SELECT COALESCE(SUM(points_delta), 0) FROM score_events se WHERE se.team_id = s.team_id)` returns `0`.
3. **All 7 Question Types Verified** end-to-end (including partial credit upgrade and manual grading queue transition).
4. **300-User Load Simulation Passed**: `rpc_submit_answer` p95 <= 250ms, `rpc_get_leaderboard` p95 <= 80ms, zero `5xx` errors, zero deadlocks (`40P01`).
5. **Offline & Reconnect Verified**: Browser offline during active challenge preserves draft, handles retry without double attempt consumption, and resyncs timer cleanly.
6. **Bundle Audit Clean**: Production JS initial chunk <= 250 KB gzipped and zero secret keys present.
