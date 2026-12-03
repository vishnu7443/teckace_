# 03 — Non-Functional Requirements

**Document ID:** `TEKACE-P0-03`  
**Phase:** Phase 0  
**Scope:** Performance, Security, Reliability, Concurrency, Observability, Accessibility, Maintainability, and Portability  

---

## 1. Performance & Scalability (`NFR-PERF`)

| ID | Requirement | Target Metric | Verification Method |
| :--- | :--- | :--- | :--- |
| **NFR-PERF-01** | Answer submission RPC (`rpc_submit_answer`) execution latency under normal event load (up to 500 concurrent participants / 150 teams). | p95 <= 250 ms server time; p99 <= 600 ms | k6 / pgbench load simulation against staging DB. |
| **NFR-PERF-02** | Leaderboard retrieval RPC (`rpc_get_leaderboard`) query time for up to 500 teams per event. | p95 <= 80 ms | `EXPLAIN ANALYZE` & benchmark query plan using indexed `team_score_snapshots`. |
| **NFR-PERF-03** | Real-time propagation latency for score changes, level unlocks, event pause/resume, and urgent announcements. | <= 2.0 s p95 from DB commit to subscribed client UI update | Playwright multi-context latency test + Realtime subscription telemetry. |
| **NFR-PERF-04** | Initial SPA bundle load (excluding large optional admin CSV tools, lazy-loaded). | Initial JS payload <= 250 KB gzipped; First Contentful Paint <= 1.8 s on 4G/campus Wi-Fi | Vite rollup visualizer + Lighthouse CI. |
| **NFR-PERF-05** | Concurrent burst handling at event start (`T=0` "thundering herd" when 300 users load Level 1 simultaneously). | Zero HTTP 5xx errors and < 2% retryable transient errors at 300 concurrent active sockets | Start-spike load test with connection pooling (Supavisor). |

---

## 2. Security & Privacy (`NFR-SEC`)

| ID | Requirement | Target Standard | Verification Method |
| :--- | :--- | :--- | :--- |
| **NFR-SEC-01** | **Zero Secret Exposure**: Correct answers, acceptance regexes, un-unlocked hint bodies, team join-code hashes, and service role keys MUST never exist in frontend builds, client memory, or participant/anon API payloads. | 0 exposures across static build scan and API fuzzing | Vite bundle grep (`SERVICE_ROLE`), PostgREST schema/RLS penetration tests. |
| **NFR-SEC-02** | **Default-Deny RLS**: Every table in the `public` schema MUST enable Row Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`) with explicit `FORCE ROW LEVEL SECURITY` where applicable, and zero `USING (true)` policies on sensitive tables. | 100% RLS coverage verified by automated catalog audit | SQL migration test checking `pg_class.relrowsecurity = true` on all `public` tables. |
| **NFR-SEC-03** | **Least-Privilege Functions**: All `SECURITY DEFINER` PostgreSQL RPCs MUST specify `SET search_path = ''`, validate `auth.uid()` and role scope explicitly, and qualify all objects (`public.*`). | 100% compliance on linter/SQL audit | Static SQL review + pgTAP privilege escalation test suite. |
| **NFR-SEC-04** | **XSS & Markdown Injection Defense**: User-supplied text (team names, announcements, challenge markdown, code snippets, `long_form` answers) MUST be safely sanitized/escaped before rendering (`rehype-sanitize` or strict React text nodes). Raw HTML execution MUST be forbidden. | 0 XSS vectors (`<script>`, `onerror=`, `javascript:` URLs) | Security unit/E2E tests with OWASP XSS payloads. |
| **NFR-SEC-05** | **Transport & Session Security**: All traffic MUST traverse TLS 1.2+ (HTTPS/WSS). Auth tokens follow Supabase short-lived JWT + rotating refresh token security; sensitive admin Edge Functions verify JWT signature and role claims server-side. | 100% HTTPS in deployed environments | Deployment smoke test & header inspection. |
| **NFR-SEC-06** | **Abuse & Brute-Force Throttling**: Submissions MUST enforce per-team/challenge `cooldown_seconds` and `attempt_limit` atomically inside DB transactions rather than relying solely on IP rate limiting (to avoid blocking shared campus Wi-Fi NATs). | Brute-force attempts > 1 per cooldown rejected deterministically (`429 COOLDOWN_ACTIVE`) | Concurrent submission abuse test. |

---

## 3. Reliability, Consistency & Data Integrity (`NFR-REL`)

| ID | Requirement | Target Standard | Verification Method |
| :--- | :--- | :--- | :--- |
| **NFR-REL-01** | **Transactional Atomicity**: Submission insert, state increment, ledger `score_events` write, snapshot update, and level unlock evaluation MUST commit or roll back as a single ACID transaction. | 0 partial state corruptions on simulated fault injection | Transaction failure & pgTAP tests. |
| **NFR-REL-02** | **Idempotent Mutations**: Submission, hint unlock, manual score adjustment, and admin regrade endpoints MUST accept an `idempotency_key` and prevent duplicate effects across retries. | 0 duplicate scores or attempts on 10x replay | Integration idempotency test suite. |
| **NFR-REL-03** | **Ledger Reconcilability**: At any point in time, `team_score_snapshots.raw_ledger_sum` MUST equal `SUM(score_events.points_delta)` for that team. | 0 drift across all teams | Automated reconciliation check query + DB trigger guarantee. |
| **NFR-REL-04** | **Graceful Offline / Disconnect Recovery**: If a participant loses campus Wi-Fi briefly, the UI MUST display a non-destructive connectivity banner, preserve unsaved form input in local component/session draft (non-sensitive input only), and automatically resynchronize state and timer offset upon reconnect. | 100% state recovery without browser reload | Playwright network offline -> online toggle test. |

---

## 4. Concurrency & Race-Condition Resistance (`NFR-CONC`)

| ID | Requirement | Target Standard | Verification Method |
| :--- | :--- | :--- | :--- |
| **NFR-CONC-01** | **Team Serialization**: Concurrent submissions by multiple teammates to the same `(team_id, challenge_id)` MUST serialize via row-level `FOR UPDATE` locking without deadlocks or lost updates. | Exact `attempts_used` count under 20 parallel requests | Parallel Promise.all / pgbench concurrency test. |
| **NFR-CONC-02** | **Deadlock Avoidance**: Transactions touching multiple tables MUST acquire locks in a consistent canonical order: `events` (shared) -> `teams` -> `team_level_states` -> `team_challenge_states` -> `submissions` -> `score_events` -> `team_score_snapshots`. | 0 deadlocks (`40P01`) under heavy concurrent multi-level load | Load test + SQL code review. |
| **NFR-CONC-03** | **Optimistic UI Conflict Safety**: Admin edits on live event/challenge configs MUST carry version/timestamp (`updated_at` or `version`) checks to prevent silent overwrite by two concurrent admins. | Stale admin edit rejected with `409 CONCURRENT_MODIFICATION` | Dual-admin integration test. |

---

## 5. Observability & Auditability (`NFR-OBS`)

| ID | Requirement | Target Standard | Verification Method |
| :--- | :--- | :--- | :--- |
| **NFR-OBS-01** | **Structured Logging**: Edge Functions MUST emit JSON structured logs with `request_id`, `event_id`, `actor_user_id` (UUID, no PII/answers), `action`, `duration_ms`, and `outcome`. | 100% of Edge Function invocations logged without secret payloads | Log output inspection in local/staging runs. |
| **NFR-OBS-02** | **Immutable Audit Trail**: Every administrative action, security rejection pattern (e.g. repeated invalid join codes), and score mutation MUST persist in `audit_logs` with `before_state` / `after_state`. | 100% admin action coverage; `UPDATE`/`DELETE` triggers blocked | pgTAP trigger test + Admin Audit UI check. |

---

## 6. Usability & Accessibility (`NFR-ACC`)

| ID | Requirement | Target Standard | Verification Method |
| :--- | :--- | :--- | :--- |
| **NFR-ACC-01** | **WCAG 2.1 AA Compliance**: All participant portal and public leaderboard views MUST support keyboard navigation, ARIA live regions for timer/pause/announcement updates, and >= 4.5:1 text contrast. | 0 critical/serious axe-core accessibility violations | Automated `@axe-core/playwright` check in CI. |
| **NFR-ACC-02** | **Responsive Multi-Device Layout**: Team portal, challenge solver (including code blocks), and public leaderboard MUST function cleanly from 360px mobile viewports to 1920px projector displays. | 0 horizontal overflow or clipped interactive buttons | Playwright viewport matrix (`375x812`, `1280x800`, `1920x1080`). |

---

## 7. Maintainability & Portability (`NFR-MAINT`, `NFR-PORT`)

| ID | Requirement | Target Standard | Verification Method |
| :--- | :--- | :--- | :--- |
| **NFR-MAINT-01** | **Strict TypeScript & Schema Validation**: `tsconfig.json` MUST enable `"strict": true`, `"noUncheckedIndexedAccess": true`, and `"noImplicitAny": true`. All API inputs/outputs MUST validate via shared Zod schemas and generated Supabase DB types. | 0 TypeScript errors and 0 `any` bypasses in PR CI | `tsc --noEmit` + ESLint rule enforcement. |
| **NFR-MAINT-02** | **Reproducible Schema Migrations**: All database objects, policies, indexes, and functions MUST live in version-controlled SQL migrations (`supabase/migrations/`) rather than manual UI edits. | Clean `supabase db reset` passes end-to-end from empty DB | CI migration reset job on every commit. |
| **NFR-PORT-01** | **No Vendor Lock-In on Core Domain Rules**: Core grading, timer, ledger, and ranking logic resides in standard PostgreSQL SQL/PLpgSQL and pure TypeScript modules, portable to any PostgreSQL 15+ host. | All domain math testable in isolation without proprietary SaaS APIs | Pure unit tests + local Docker PostgreSQL verification. |
