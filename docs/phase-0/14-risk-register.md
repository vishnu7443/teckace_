# 14 — Risk Register & Unresolved Business Decisions

**Document ID:** `TEKACE-P0-14`  
**Phase:** Phase 0  
**Scope:** Technical, Security, Concurrency & Operational Risks + Open Business Decisions Tracker  

---

## 1. Risk Register

| Risk ID | Category | Risk Description | Likelihood | Impact | Mitigation Strategy & Controls | Owner |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| **RSK-01** | Security | **Answer Key or Hint Leakage via PostgREST / Realtime**: Accidental `SELECT *` or missing RLS exposes solutions or hint bodies to participants. | Medium | Critical | Isolate secrets in `challenge_answer_configs` and `team_secrets` with `REVOKE ALL FROM anon, authenticated`. Split `hint_contents` behind unlock-checked RLS. Enforce `SEC-TC-01..03` in CI. | Security / DB Lead |
| **RSK-02** | Concurrency | **Thundering Herd at Event Start (`T=0`)**: 300+ participants simultaneously open Level 1 and subscribe to Realtime, spiking DB connections. | High | High | Use Supavisor transaction pooling; lazy-initialize `team_level_states` via idempotent upsert; replace fan-out WAL `postgres_changes` on `score_events` with 1-row `event_leaderboard_signals` + 1.5s client debounce + jitter. | System Architect |
| **RSK-03** | Campus Ops | **Shared College Wi-Fi NAT False Rate Limiting**: All 300 competitors share 1 external campus IPv4 address; aggressive IP rate limiting locks out entire venue. | High | High | Never apply strict IP throttling to `rpc_submit_answer` or `rpc_get_team_workspace`. Throttle per-`(team_id, challenge_id)` cooldown in DB and per-`user_id` on join-code guessing. | Security Architect |
| **RSK-04** | Correctness | **Concurrent Teammate Race Condition**: Two teammates submit simultaneously, causing double attempt deductions, lost partial upgrades, or deadlock. | Medium | High | Acquire `SELECT ... FOR UPDATE` on `team_challenge_states` in consistent canonical lock order; enforce unique `(team_id, challenge_id, attempt_number)` and `idempotency_key`. | Backend/DB Lead |
| **RSK-05** | Scoring | **Zero-Point Free Hint Exploit**: Team at `0` points unlocks penalty hints before solving, hoping floor clamping erases the penalty. | Medium | Medium | Store signed negative deltas in `score_events`; clamp `GREATEST(0, sum)` only at `effective_score` aggregation (`BD-03`, `SEC-TC-07`). | Scoring Lead |
| **RSK-06** | Product / UX | **Manual Grading Bottleneck in Linear Escape Room**: A `long_form` challenge stalls Level N+1 unlock while graders fall behind. | Medium | High | Support `challenges.advance_on_manual_submit` and `levels.completion_rule = 'min_required_count'` (`BD-08`) so events don't stall behind manual queues unless intentionally gated. | Product / Event Lead |
| **RSK-07** | Operations | **Flawed Live Challenge Question or Answer Key**: Typo discovered mid-competition causes unfair rejections. | Medium | High | Provide live Admin `challenge_answer_configs` editor + `rpc_admin_regrade_challenge` emitting compensating `submission_regrade` ledger deltas with full `audit_logs`. | Event Admin / Ops |
| **RSK-08** | Tooling / Env | **Local Supabase / Docker Unavailable on Windows Dev Machine**: Inspected workstation currently has Docker Desktop stopped and `supabase`/`deno` absent globally. | High | Medium | Pin `supabase` CLI in `package.json` `devDependencies`; document Docker startup and remote Supabase dev-branch fallback in Phase 1 setup docs. | Tech Lead |
| **RSK-09** | Security | **Regex DoS (ReDoS) on Custom Admin Patterns**: Complex regex configured by organizer stalls validation worker on crafted input. | Low | Medium | Execute regex matching inside PostgreSQL (`~`/`~*` Thompson NFA engine, linear-time immune to backtracking ReDoS) and cap submission payload size (`<= 32 KB`). | DB Architect |
| **RSK-10** | Data Integrity | **Clock Skew Between Participant Devices & Server**: Client device clock is minutes ahead/behind, displaying wrong countdown or triggering premature UI lockouts. | High | Low | Synchronize offset via `rpc_get_server_time()` on mount and Realtime reconnect; enforce all submission time gates exclusively against Postgres `now()`. | Frontend Lead |

---

## 2. Unresolved Business Decisions & Sign-Off Tracker

None of these items block Phase 0 completion because safe configurable defaults are architected in. Stakeholder sign-off is requested prior to Phase 1 Sprint 2 UI customization:

| ID | Question for Event Organizers / Stakeholders | Default Adopted in Phase 0 Blueprint | Sign-Off Deadline |
| :--- | :--- | :--- | :--- |
| **BD-01** | Primary check-in UX for the flagship Digital Escape Room: self-service sign-up + join code, or pre-printed admin-issued Team IDs + Passcodes? | Support both via `events.registration_mode` (`open_join_code`, `admin_provisioned`, `hybrid`); default UX emphasizes `hybrid`. | Before Phase 1 Sprint 2 |
| **BD-02** | Will any event require live arbitrary code compilation/test-runner execution (e.g., Python/C++ unit tests), or are `code_output` and deterministic/manual `code_correction` sufficient for v1.0? | Deterministic pattern/token/regex validation + optional `manual` grading (`v1.0` zero remote execution). | Before Phase 1 Sprint 3 |
| **BD-07** | Should public spectators see team member names alongside team names on public leaderboards? | Hidden by default (`public_show_members = false`) to protect student PII. | Before Phase 1 Sprint 4 |
| **BD-08** | When a linear escape room level contains a `long_form` manual question, should solving unlock the next level immediately upon submit or wait for grader approval? | Configurable per challenge (`advance_on_manual_submit`, default `false`). | Before Phase 1 Sprint 3 |
