# 15 — Architecture Decision Records (ADRs)

**Document ID:** `TEKACE-P0-15`  
**Phase:** Phase 0  
**Format:** Lightweight Architectural Decision Records (`Context`, `Decision`, `Alternatives Considered`, `Consequences`)  

---

## ADR-001: Adopt Proposed Stack Without Auxiliary Microservices
- **Status:** Accepted
- **Context:** TEKACE Event Engine must support 150–500 concurrent participants with real-time updates, strict security, and fast hackathon/student-association maintainability.
- **Decision:** Use **React + Vite + TypeScript (strict) + Tailwind CSS** on the client and **Supabase (PostgreSQL 15+, Auth, Realtime, RPC, Edge Functions)** on the backend, adding only essential lightweight frontend libraries (`react-router-dom`, `@tanstack/react-query`, `zod`, `lucide-react`).
- **Alternatives Considered:** Separate NestJS/Express API + Redis + self-hosted Socket.io cluster. Rejected due to operational overhead, split-brain state risks, and unnecessary infrastructure complexity.
- **Consequences:** Single unified data platform, minimal hosting footprint, fast CI migration testing; relies on PostgreSQL connection pooling (Supavisor) and clean RPC design to absorb start spikes.

## ADR-002: Execute Core Gameplay Mutations in PostgreSQL RPCs Rather Than Edge Functions
- **Status:** Accepted
- **Context:** `submit_answer`, `unlock_hint`, `grade_manual_submission`, and `transition_event_state` require strict row-level locks (`FOR UPDATE`), cross-table transactions, and zero network round-trip races.
- **Decision:** Place all core transactional state mutations and grading inside `SECURITY DEFINER` PostgreSQL PL/pgSQL RPCs (`SET search_path = ''`), reserving Deno Edge Functions strictly for Auth Admin credential provisioning (`auth.admin`), CSV import parsing, and file exports.
- **Alternatives Considered:** Writing grading and scoring logic in Deno Edge Functions using multiple REST queries. Rejected because multi-request HTTP sequences outside one DB transaction introduce TOCTOU race conditions under simultaneous teammate clicks.
- **Consequences:** 100% ACID consistency and sub-millisecond row locking; requires disciplined SQL migration management and `pgTAP` unit testing.

## ADR-003: Physically Separate Secret Tables (`challenge_answer_configs`, `hint_contents`, `team_secrets`)
- **Status:** Accepted
- **Context:** PostgREST exposes table columns based on RLS row access; storing `correct_answer` on `challenges` or `content_markdown` on `hints` risks column-leakage via `select=*`.
- **Decision:** Separate secret validation data into `challenge_answer_configs` and `team_secrets` with `REVOKE ALL FROM anon, authenticated`, and separate `hint_contents` behind unlock-verified RLS.
- **Alternatives Considered:** Relying solely on frontend column selection lists (`select('id, title')`). Rejected as catastrophic security flaw—anyone can curl PostgREST directly with `select=*`.
- **Consequences:** Even a misconfigured frontend query cannot leak correct answers, join-code hashes, or un-unlocked hints.

## ADR-004: Append-Only `score_events` Ledger + Trigger-Synced `team_score_snapshots`
- **Status:** Accepted
- **Context:** Live competitions require both full score auditability/regrading and fast O(1) leaderboard queries without summing thousands of rows repeatedly.
- **Decision:** Record every point award, hint penalty, level bonus, manual adjustment, and regrade delta as immutable rows in `score_events` (blocking `UPDATE`/`DELETE` via trigger), maintaining `team_score_snapshots` synchronously within the same transaction.
- **Alternatives Considered:** Mutating a single `teams.score` integer column directly. Rejected because concurrent updates risk drift and leave no verifiable ledger when disputes occur.
- **Consequences:** Exact historical reconstructability (including frozen leaderboards at `leaderboard_freeze_at`) and zero score drift.

## ADR-005: Unified Supabase Auth Supporting Both Individual Join-Code Teams and Admin-Provisioned Credentials
- **Status:** Accepted
- **Context:** Different student competitions prefer either self-service team registration or pre-printed desk credentials distributed at check-in (`BD-01`).
- **Decision:** Keep all sessions authenticated via standard Supabase Auth JWTs and `team_members`. Support `open_join_code` via `rpc_create_team`/`rpc_join_team`, and `admin_provisioned` via Edge Function calling `supabase.auth.admin.createUser` to bind a provisioned team account to `team_members`.
- **Alternatives Considered:** Building custom unauthenticated passcode/cookie auth alongside Supabase Auth. Rejected because dual auth models complicate RLS (`auth.uid()`) and create session-forgery attack surface.
- **Consequences:** One unified `auth.uid()` RLS security model across both registration workflows.

## ADR-006: Deterministic Pattern/Token Grading for `code_output` and `code_correction` in v1.0
- **Status:** Accepted (Reversible in Phase 2+)
- **Context:** Competitions need `code_output` and `code_correction` question types without running untrusted participant code inside database or serverless runtimes.
- **Decision:** Validate `code_output` against normalized expected stdout/regex and validate `code_correction` against deterministic normalized pattern lists (whitespace/token/regex) or `manual` grader evaluation (`BD-02`). Execute regexes inside PostgreSQL's NFA engine to prevent ReDoS.
- **Alternatives Considered:** Provisioning a sandboxed Docker/Judge0 execution cluster. Rejected for v1.0 as unnecessary external infrastructure and security surface (`"Do not introduce unnecessary services"`).
- **Consequences:** Zero remote-code-execution risk and <10ms grading; an optional Edge Function webhook adapter can be added in v2.0 if full compiler unit-test suites become mandatory.

## ADR-007: Pause-Compensated Event Clock & Immutable Freeze Reconstruction
- **Status:** Accepted
- **Context:** Live venue events require clean Pause/Resume handling without penalizing active teams or breaking `per_team_duration` timers, plus dramatic `leaderboard_freeze_at` finales.
- **Decision:** Store `paused_at`, `accumulated_pause_ms`, and per-team `pause_baseline_ms`; advance `scheduled_end_at` atomically on resume; reconstruct frozen standings for non-staff directly from `score_events`/`submissions` `<= leaderboard_freeze_at` inside `rpc_get_leaderboard`.
- **Alternatives Considered:** Running background cron jobs to freeze/unfreeze timers and materialize freeze tables. Rejected due to timer drift and stale cron failure modes.
- **Consequences:** Exact millisecond accuracy across pauses and zero race windows at `leaderboard_freeze_at`.

## ADR-008: Single-Row `event_leaderboard_signals` Over Global `score_events` Realtime Streaming
- **Status:** Accepted
- **Context:** Subscribing 300+ spectators/participants directly to `postgres_changes` on `score_events` causes 300+ RLS evaluations per write and risks leaking post-freeze activity.
- **Decision:** Broadcast leaderboard invalidations via a single-row-per-event `event_leaderboard_signals(version)` table combined with client-side 1.5s debounce + jitter calling `rpc_get_leaderboard`, while keeping direct `postgres_changes` scoped to `events`, `announcements`, and team-filtered `team_*_states`.
- **Alternatives Considered:** Polling every 3s unconditionally OR broadcasting raw `score_events` to all clients. Rejected due to wasted DB load (polling) and RLS amplification / freeze leaks (`score_events` broadcast).
- **Consequences:** Near-instant live updates with predictable, flat database load even under 500 concurrent spectators.
