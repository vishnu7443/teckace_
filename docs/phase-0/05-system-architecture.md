# 05 — System Architecture

**Document ID:** `TEKACE-P0-05`  
**Phase:** Phase 0  
**Scope:** Stack Evaluation, Trust Boundaries, Component Responsibilities, Realtime Topology, and Tenant Isolation  

---

## 1. Proposed Stack Evaluation

| Layer | Proposed Technology | Verdict | Architectural Rationale & Conditions |
| :--- | :--- | :--- | :--- |
| **Frontend SPA** | React + Vite + TypeScript (strict) + Tailwind CSS | **Adopt** | Fast builds, strict compile-time typing, clean separation of public/team/admin routes with code-splitting (`React.lazy` on Admin Console). Supplement minimally with `react-router-dom`, `@tanstack/react-query` (cache/retry/dedup), `zod` (form/payload schemas), and `lucide-react`. |
| **Relational Database** | Supabase PostgreSQL 15+ | **Adopt** | ACID transactions, `SELECT ... FOR UPDATE` row locks, composite foreign keys for tenant integrity, NFA-based (ReDoS-safe) regex engine, window functions (`RANK()`), and Row Level Security. |
| **Authentication** | Supabase Auth (GoTrue) | **Adopt** | Standard JWT issuance, refresh rotation, email/password + magic link, and Admin Auth API for offline team credential provisioning—avoiding custom password-hashing/JWT crypto. |
| **Transactional Backend** | PostgreSQL RPCs (`SECURITY DEFINER` PL/pgSQL) | **Adopt (Primary Mutation Layer)** | Executing `submit_answer`, `unlock_hint`, `grade_manual`, and `transition_event` inside single PostgreSQL transactions eliminates multi-hop network latency and guarantees atomic locking + ledger consistency. |
| **Serverless Runtime** | Supabase Edge Functions (Deno/TS) | **Adopt (Targeted Use Only)** | Strictly reserved for operations PostgreSQL cannot do natively: calling `supabase.auth.admin` (team provisioning), streaming CSV bulk imports/exports, and optional webhook integrations. Never holds client-side secrets. |
| **Live Updates** | Supabase Realtime (`postgres_changes` + Broadcast) | **Adopt with Controlled Scoping** | Direct `postgres_changes` subscribed only to low-churn/team-scoped tables (`events`, `announcements`, `team_challenge_states`, `team_level_states`) plus a single-row `event_leaderboard_signals` table to trigger debounced `rpc_get_leaderboard` refreshes without WAL RLS bottlenecks or freeze-window leaks. |

### 1.1 Unnecessary Services Explicitly Rejected
- **No external Redis cache**: PostgreSQL indexed reads on `team_score_snapshots` handle <=500 teams in <5 ms (`NFR-PERF-02`). Adding Redis creates cache invalidation split-brain with the score ledger.
- **No standalone Node/Express/NestJS API server**: Supabase PostgREST + PostgreSQL RPC + Edge Functions provide full REST/RPC capability without maintaining separate servers or connection managers.
- **No Dockerized code-execution microservice (Judge0/Piston) in v1.0**: `code_output` and `code_correction` evaluate safely via deterministic matching or manual grading (`BD-02`, ADR-006).

---

## 2. High-Level System Architecture & Trust Boundaries

```mermaid
flowchart TB
    subgraph TB0["Trust Boundary 0: Untrusted Clients (Browser SPA)"]
        PublicUI["Public Portal<br/>(Events List, Public Leaderboard)"]
        TeamUI["Team Escape Room Portal<br/>(Levels, Challenges, Hints, Timer)"]
        AdminUI["Admin & Grader Console<br/>(Builder, Controls, Grading, Audit)"]
    end

    subgraph TB1["Trust Boundary 1: Supabase Edge / API Gateway (TLS 1.2+)"]
        Auth["Supabase Auth (GoTrue)<br/>JWT Issuance & Verification"]
        PostgREST["PostgREST API<br/>RLS-Enforced Queries & RPC Entry"]
        Realtime["Supabase Realtime<br/>Scoped WebSocket Subscriptions"]
        EdgeFn["Supabase Edge Functions (Deno)<br/>Service-Role Admin Tasks & CSV I/O"]
    end

    subgraph TB2["Trust Boundary 2: Authoritative Data & Logic Core (PostgreSQL)"]
        RLSLayer["RLS Policies + REVOKE Grants<br/>(Enforces Tenant/Team/Role Scope)"]
        RPCEngine["SECURITY DEFINER RPCs<br/>(Locking, Grading, Timer, Ledger, Progression)"]
        PublicTables["Client-Readable Tables (via RLS)<br/>events, levels, challenges, submissions, snapshots"]
        SecretTables["Isolated Secret Tables (ZERO Client SELECT)<br/>challenge_answer_configs, hint_contents, team_secrets"]
        Ledgers["Immutable Append-Only Ledgers<br/>score_events, audit_logs"]
    end

    PublicUI -->|anon key| PostgREST
    TeamUI -->|JWT + anon key| PostgREST
    AdminUI -->|JWT + anon key| PostgREST
    AdminUI -->|JWT + Admin Action| EdgeFn
    PublicUI & TeamUI & AdminUI -->|Auth Flows| Auth
    TeamUI & AdminUI & PublicUI <-->|WSS Filtered Channels| Realtime

    PostgREST --> RLSLayer
    PostgREST --> RPCEngine
    EdgeFn -->|Service Role (Auth Admin / Bulk Ops)| Auth
    EdgeFn -->|Service Role / Caller JWT| RPCEngine

    RLSLayer --> PublicTables
    RPCEngine --> PublicTables
    RPCEngine --> SecretTables
    RPCEngine --> Ledgers
    Ledgers -->|Trigger Sync| PublicTables
    PublicTables -.->|WAL Changes| Realtime
```

---

## 3. Component Responsibilities

### 3.1 Frontend SPA (`React + Vite + TypeScript`)
- **Permitted Responsibilities**:
  - Render dynamic event themes, level cards, challenge types, countdown clocks (offset-adjusted to server time), and leaderboards.
  - Validate user form inputs syntactically via Zod before dispatch (UX feedback only).
  - Attach client-generated `idempotency_key` (UUID v4) per user action attempt and keep transient retry state on network hiccups.
  - Manage Supabase Auth session lifecycle and Realtime channel subscriptions.
- **Strictly Forbidden on Frontend**:
  - Computing official scores, checking answer correctness, deciding level unlocks, asserting authorization without backend verification, caching hidden answers, or embedding `SUPABASE_SERVICE_ROLE_KEY`.

### 3.2 PostgreSQL RLS Layer
- Guards every direct `SELECT` query executed via `@supabase/supabase-js` (`PostgREST`).
- Ensures cross-organization and cross-event isolation (`event_id` membership check).
- Completely revokes direct `INSERT`/`UPDATE`/`DELETE` from `anon` and `authenticated` roles on authoritative gameplay tables (`submissions`, `score_events`, `team_score_snapshots`, `team_level_states`, `team_challenge_states`, `team_hint_unlocks`, `audit_logs`), forcing all mutations through validated RPCs.
- Completely revokes `SELECT` from participants and `anon` on `challenge_answer_configs`, `hint_contents` (unless unlocked), and `team_secrets`.

### 3.3 Transactional RPC Engine (`PL/pgSQL`)
- Serves as the authoritative **State Machine & Rules Engine**:
  - **`rpc_get_server_time()`**: Returns `now()` for client clock-skew calibration.
  - **`rpc_get_team_workspace(event_id)`**: Evaluates current level states, hides locked/unpublished challenges, merges unlocked hints and team progress, and computes authoritative elapsed/remaining clocks.
  - **`rpc_submit_answer(...)`**: Acquires `FOR UPDATE` lock on `team_challenge_states`, checks auth, event status, time gate, level unlock, cooldown, and attempts, reads `challenge_answer_configs`, grades deterministically, inserts `submissions`, appends `score_events`, updates `team_challenge_states`, evaluates level completion & next-level unlocks, bumps `event_leaderboard_signals`, and returns safe feedback.
  - **`rpc_unlock_hint(...)`**: Acquires row lock, validates eligibility, writes `team_hint_unlocks` + negative `score_events`, returns `hint_contents`.
  - **`rpc_get_leaderboard(...)`**: Checks `leaderboard_visibility` and `leaderboard_freeze_at`, returns deterministic ranked rows (from `team_score_snapshots` when live/unfrozen, or reconstructed deterministically from `score_events`/`submissions` `<= leaderboard_freeze_at` when frozen for non-staff).
  - **Admin RPCs**: `rpc_transition_event_state`, `rpc_admin_grade_submission`, `rpc_admin_adjust_score`, `rpc_admin_regrade_challenge`, `rpc_admin_unlock_level`, `rpc_admin_manage_team_status`, `rpc_admin_adjust_timer`.

### 3.4 Supabase Edge Functions (`Deno/TypeScript`)
1. `admin-provision-team-credentials`: Validates caller is `event_admin` / `org_admin` for target `event_id`; creates/updates Supabase Auth users via `auth.admin` (`service_role`), inserts `teams`, `team_secrets`, `team_members`, and writes `audit_logs`.
2. `admin-bulk-import-teams`: Parses uploaded CSV (size/row-bounded), validates duplicate names, provisions teams/join codes in batches, returns downloadable credential manifest once (passcodes never stored in plaintext!).
3. `admin-export-results`: Generates sanitized CSV/JSON final event summary and submission history for `event_admin`.

### 3.5 Supabase Realtime Architecture (Avoiding Broadcast Amplification & Leaks)
1. **Event Control Channel** (`postgres_changes` on `events` filtered by `id=eq.<event_id>`): Propagates `status` (`live`, `paused`, `closed`), `paused_at`, `scheduled_end_at`, `accumulated_pause_ms`, and `leaderboard_freeze_at` instantly to all connected participants & spectators.
2. **Announcement Channel** (`postgres_changes` on `announcements` filtered by `event_id=eq.<event_id>`): Delivers live alerts (RLS ensures `admins_only` and `specific_team` announcements only push to eligible sockets).
3. **Team Collaboration Channel** (`postgres_changes` filtered by `team_id=eq.<team_id>` on `team_challenge_states`, `team_level_states`, `team_hint_unlocks`, `submissions`): Synchronizes multi-member team activity within seconds; RLS restricts delivery exclusively to active members of that `team_id` (2–5 clients).
4. **Leaderboard Signal Channel** (`postgres_changes` on `event_leaderboard_signals` filtered by `event_id=eq.<event_id>`): Single 1-row-per-event counter (`version bigint`) bumped whenever scores change **and** `leaderboard_freeze_at` has not passed (preventing freeze-timing side-channel inference). Admin consoles subscribe directly to `team_score_snapshots` (allowed via staff RLS) for live updates during freeze; public/participant clients debounce `rpc_get_leaderboard(event_id)` refreshes (1,500 ms debounce + 0–500 ms jitter).

---

## 4. Strict Tenant & Event Isolation Model

Isolation operates at **three redundant defense layers**:
1. **Structural Database Integrity (Composite Foreign Keys)**:
   - Tables `teams`, `levels`, `challenges`, `submissions`, `team_level_states`, `team_challenge_states`, and `team_hint_unlocks` carry explicit `event_id` columns paired with composite foreign keys `(parent_id, event_id) REFERENCES parent(id, event_id)`.
   - It is physically impossible at the storage level for a submission in Event A to reference a challenge in Event B or a team in Event C.
2. **Row-Level Security (`RLS`)**:
   - Helper SQL functions (`public.is_org_admin(org_id)`, `public.has_event_role(event_id, roles[])`, `public.is_active_team_member(team_id)`) evaluate `auth.uid()` against `organization_members`, `event_staff`, and `team_members`.
   - Every table enforces isolation per `event_id` / `organization_id`.
3. **RPC Argument Verification**:
   - Team RPCs accept `(p_event_id, ...)` and **derive `v_team_id` internally from `(auth.uid(), p_event_id)` via `team_members`**, NEVER trusting a client-supplied `p_team_id`!
   - Admin RPCs derive/verify `event_id` ownership from `event_staff` or `organization_members` before mutating any row.
