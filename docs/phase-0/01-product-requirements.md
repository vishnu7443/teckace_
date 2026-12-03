# 01 — Product Requirements & Repository Assessment

**Document ID:** `TEKACE-P0-01`  
**Phase:** Phase 0 (Requirements, Architecture & Governance)  
**Status:** Draft for Review  
**Scope:** TEKACE Event Engine Platform Blueprint  

---

## 1. Repository & Environment Assessment (Deliverable 1)

An automated inspection of the active workspace (`D:\mac\teckace`) and host toolchain was conducted prior to producing this blueprint.

### 1.1 Workspace Inspection Findings

| Check Item | Observed Status | Architectural & Phase 1 Implication |
| :--- | :--- | :--- |
| Workspace Directory (`D:\mac\teckace`) | **Empty** (0 files, 0 subdirectories) | Pure greenfield build. No legacy code, configuration, or database schema exists to preserve or migrate. |
| Git Repository (`.git`) | **Not initialized** | Phase 1 must initialize Git (`main` branch, `.gitignore`, PR/commit conventions) before scaffolding code. |
| `package.json` / `node_modules` | **Absent** | All dependencies, strict TypeScript configuration, and ESLint/Vitest tooling will be bootstrapped cleanly in Phase 1. |
| `supabase/` Directory & Migrations | **Absent** | Local Supabase project layout (`supabase/config.toml`, `migrations/`, `functions/`, `seed.sql`) must be scaffolded in Phase 1. |
| `.env` / Secret Configuration | **Absent** | Environment contract (`.env.example`) must be created in Phase 1 with strict separation of public anon keys vs backend service keys. |

### 1.2 Host Environment & Toolchain Findings

| Tool / Runtime | Observed Status | Impact & Phase 1 Action Required |
| :--- | :--- | :--- |
| **Operating System** | Microsoft Windows NT 10.0.26200.0 | Ensure npm scripts, path handling, and line endings (`.gitattributes` LF for `.sql`/`.ts`) work cleanly across Windows and CI Linux runners. |
| **Node.js & npm** | `v22.14.0` / `11.11.0` installed | Meets Vite, React, TypeScript, and modern tooling LTS requirements. `npm` is the available package manager (`pnpm`, `yarn`, `bun` not installed). |
| **Git** | `2.49.0.windows.1` installed | Ready for repository initialization. |
| **Supabase CLI** | Not globally installed (`npx supabase@3.4.0` resolved dynamically) | Add `supabase` as a project `devDependency` in Phase 1 so CLI invocations are version-pinned and reproducible without interactive `npx` prompts. |
| **Deno CLI** | Not installed | Required only if running/unit-testing Edge Functions outside the Supabase container runtime; optional if using Dockerized `supabase functions serve`. |
| **Docker** | CLI `29.8.0` installed, **Daemon NOT running** (`dockerDesktopLinuxEngine` pipe unreachable) | Local `supabase start` requires Docker Desktop running. Phase 1 developers must either start Docker Desktop or link to a dedicated hosted Supabase dev project. |

---

## 2. Product Vision & Strategic Objectives

### 2.1 Vision Statement
**TEKACE Event Engine** is a reusable, database-driven, multi-event team competition platform built for student associations and technical organizations. Its flagship configuration powers the **Digital Escape Room**—where competing teams collaborate across progressive levels of technical, logical, and code-based challenges under authoritative timing, attempt, hint, and scoring rules—while remaining configurable enough to host future competitions (technical treasure hunts, coding sprints, puzzle relays, and evaluated hackathons) without code changes.

### 2.2 Core Design Mandates
1. **Zero Hardcoding Principle**: No team names, event IDs, level labels, question types, maximum points, scoring decay factors, attempt limits, hint penalties, tie-breakers, completion percentages, or progression rules may be hardcoded in application code or UI components.
2. **Server-Authoritative Truth**: Every timer, unlock state, submission grade, hint deduction, score ledger entry, and leaderboard rank is computed and persisted on the trusted backend (PostgreSQL + RPC + Edge Functions). The frontend renders server-provided state and client-side presentation projections only.
3. **Zero Secret Leakage**: Correct answers, acceptance regexes, grading rubrics (when hidden), hidden hint contents, and unpublished challenges must never reach unprivileged client payloads, network responses, Realtime streams, or browser storage.
4. **Multi-Event Tenant Isolation**: An organization can run multiple concurrent or historical events. Event staff, teams, challenges, submissions, scores, and audit trails are strictly scoped to their owning event and organization.
5. **Auditability & Recoverability**: Every score mutation is an immutable append-only ledger entry; every administrative override (pause, resume, force-unlock, regrade, manual score adjustment, disqualification) produces an immutable audit trail entry.

---

## 3. Product Scope & Non-Goals

### 3.1 In-Scope Capabilities (MVP / Production v1.0)
- **Multi-Organization & Multi-Event Management**: Create, configure, publish, start, pause, resume, close, and archive independent competitions.
- **Flexible Team Lifecycle & Auth**: Individual account sign-in + team join/creation, plus optional admin-provisioned team credentials; strict single-team-per-event enforcement.
- **Dynamic Escape Room Builder**: Unlimited ordered levels, configurable unlock policies, required vs optional challenges, and 7 question types (`numeric`, `text`, `multiple_choice`, `multi_select`, `code_output`, `code_correction`, `long_form`).
- **Authoritative Submission & Scoring Engine**: Server-side deterministic validation, manual evaluation workflow for `long_form` (and `hybrid` `code_correction`), partial credit, attempt decay, time decay, hint penalties, attempt limits, cooldowns, and level completion bonuses.
- **Authoritative Clock & Emergency Controls**: Global event timer and per-team duration support, pause/resume time compensation, server-time offset synchronization, and live announcements.
- **Live & Public Leaderboards**: Real-time rank computation with deterministic tie-breaking, configurable visibility (`hidden`, `admins_only`, `participants_only`, `public`), and dramatic finale freeze windows.
- **Comprehensive Admin Console**: Live monitoring, manual grading queue, score adjustments, force-unlocks, team disqualification/reinstatement, submission inspection, and full audit log viewer.

### 3.2 Explicit Out-of-Scope / Non-Goals (Phase 1–5)
- Arbitrary untrusted user code compilation/execution sandbox (e.g., Dockerized Judge0/Piston cluster) — deferred to future ADR option; `code_output` and `code_correction` use deterministic server-side matching or manual review in v1.0.
- Built-in payment gateway / ticket checkout (student fests handle registration fees externally and import or invite approved teams).
- Real-time voice/video chat or collaborative shared whiteboard between teammates.
- Native iOS/Android mobile apps (responsive web PWA/SPA covers mobile/tablet/desktop).
- AI auto-grading via external LLM APIs (optional future extension; all v1.0 auto-grading is 100% deterministic and explainable).

---

## 4. Actors, Personas & Roles

| Actor / Role | Scope | Authentication | Primary Goals & Permissions |
| :--- | :--- | :--- | :--- |
| **Public Spectator** | Public routes (`/`, `/events`, `/leaderboard/:slug`) | Unauthenticated (`anon`) | Browse `public_listed` events; view public leaderboards where `leaderboard_visibility = 'public'`. Zero access to challenges, answers, or member PII. |
| **Participant (Team Member)** | Assigned `team_id` in `event_id` | Supabase Auth (`authenticated`) | Join/register a team (if allowed), view unlocked levels & published challenges, unlock hints, submit answers, view team history/score, view event leaderboard (if permitted). |
| **Team Captain** | Assigned `team_id` in `event_id` | Supabase Auth (`authenticated`) | All Participant permissions, plus manage team roster/invite code rotation prior to event lock (subject to event config). |
| **Proctor / Viewer (Event Staff)** | Assigned `event_id` | Supabase Auth + `event_staff` | Read-only live monitoring of team progress, timers, submissions (without altering scores or seeing secret configs unless permitted). |
| **Grader (Event Staff)** | Assigned `event_id` | Supabase Auth + `event_staff` | Review and grade `pending_manual` submissions (`long_form`, manual `code_correction`), regrade with justification. Cannot alter event config or delete teams. |
| **Event Admin** | Assigned `event_id` | Supabase Auth + `event_staff` | Full operational control of an event: challenges, answer configs, hints, teams, credentials, start/pause/resume/close, announcements, manual score adjustments, audit viewer. |
| **Organization Admin / Owner** | Assigned `organization_id` | Supabase Auth + `organization_members` | Create/archive events under their student association, assign Event Admins/staff, view cross-event analytics for their org. |
| **Platform Superadmin** | Platform-wide | Supabase Auth + `profiles.is_platform_superadmin` | Bootstrap organizations, assign initial Org Owners, perform emergency operational recovery. |

---

## 5. End-to-End User Journeys

### Journey J1: Association Organizer Sets Up Digital Escape Room
1. Org Admin creates event *"TEKACE Cyber Vault 2026"* with `event_type = 'escape_room'`, `progression_mode = 'linear'`, `timer_mode = 'global_window'`, and `leaderboard_visibility = 'participants_only'`.
2. Event Admin creates 4 ordered levels (`Level 1: The Firewall` through `Level 4: The Core`), configuring `unlock_policy = 'previous_level_completed'` for Levels 2–4.
3. Under each level, Admin creates challenges of mixed types (`numeric`, `code_output`, `code_correction`, `multi_select`, `long_form`), sets `max_points`, `scoring_mode`, `attempt_limit`, `cooldown_seconds`, and writes validation secrets into `challenge_answer_configs` + hints with `penalty_points`.
4. Admin toggles `is_published` on levels/challenges and runs a Pre-Flight Dry Run check (verifying every auto-graded challenge has a valid answer config and sum of weights/rules is consistent).
5. Admin transitions event `draft` -> `published`.

### Journey J2: Team Onboarding & Authentication
- **Path A (Self-Service with Join Code)**: Student A registers via Email/Password or Magic Link, selects the published event, creates team *"ByteBreakers"*, receives an auto-generated 8-character join code (stored hashed), and shares it with Teammates B and C. Teammates authenticate and join *"ByteBreakers"* using the join code (validated against `max_team_size` and single-team-per-event constraint).
- **Path B (Admin-Provisioned Team Credentials)**: For offline-registered fest teams, Event Admin runs Bulk Import (CSV of team names & roster metadata) via an Edge Function, which provisions dedicated team credentials (username/login ID + one-time or assigned passcode) and exports a printable credential sheet for distribution at check-in.

### Journey J3: Live Competition Gameplay (Think -> Submit -> Unlock -> Progress)
1. Event Admin transitions event from `published` -> `live`. Connected team portals receive Realtime event status update and immediately synchronize server clock offset.
2. Team Portal queries `rpc_get_team_workspace(event_id)`: Level 1 is `unlocked`; Levels 2–4 show `locked` with explicit unlock requirement metadata (no challenge content exposed for locked levels).
3. Teammate A opens Challenge 1.1 (`code_output`) and unlocks Hint 1 (`-15 pts`) after confirming the penalty dialog; `score_events` appends `-15`, Hint 1 content becomes readable to all teammates simultaneously via Realtime.
4. Teammate B submits an answer (`idempotency_key` attached). Server acquires row lock on `team_challenge_states`, verifies event is `live`, team is `active`, level is `unlocked`, cooldown elapsed, and attempts remain.
5. Server validates answer against `challenge_answer_configs`, grades `correct` (`+100 pts`), records `submissions` + `score_events` + updates `team_challenge_states`, evaluates Level 1 completion rule -> marks Level 1 `completed`, awards `level_bonus_points`, unlocks Level 2 (`team_level_states`), and bumps `event_leaderboard_signals`.
6. Both Teammate A and Teammate B immediately see Level 2 unlock and updated team score; public/participant leaderboards refresh automatically.

### Journey J4: Emergency Pause, Manual Grading & Tie-Break Finale
1. A venue network interruption occurs. Event Admin clicks **Pause Event** with reason *"Hall B Wi-Fi reset"*. Event status transitions to `paused`, `paused_at = now()`, team submission UI freezes cleanly with a live Pause Banner, and `rpc_submit_answer` rejects any in-flight/rogue submissions with `EVENT_PAUSED`.
2. Admin posts an Urgent Announcement (`"Event paused for 5 mins; timers frozen"`).
3. Five minutes later, Admin clicks **Resume Event**. `accumulated_pause_ms` increments by exact pause duration, `scheduled_end_at` extends automatically by pause duration, and play resumes cleanly.
4. Meanwhile, Graders open the **Manual Review Queue** for Level 4's `long_form` architecture justification challenge, inspect submissions blind or by team, assign `raw_score` (0 to `max_points`) + feedback, which atomically posts `score_events` and updates leaderboard standings.
5. In the final 15 minutes (`now() >= leaderboard_freeze_at`), public/participant leaderboards display the frozen standings banner while Admins still view the live leaderboard. Upon event close, Admin lifts freeze / closes event (`closed`) to reveal final verified rankings.

---

## 6. Missing Business Decisions, Safe Recommendations & Assumptions (Step 2)

During Phase 0 analysis, the following ambiguous business rules were identified. To avoid blocking architecture while guaranteeing explicit decision ownership, **safe industry-standard defaults** are adopted across this blueprint and tracked for stakeholder sign-off prior to Phase 1 coding.

| Decision ID | Ambiguity / Missing Business Decision | Safe Recommendation Adopted in Blueprint | Configurable Override? | Blocking? |
| :--- | :--- | :--- | :--- | :--- |
| **BD-01** | **Team Authentication Model**: Should participants log in individually and join teams, or share a single admin-issued Team ID + Passcode? | Support **both** over standard Supabase Auth: default **Individual Auth + Join Code**, plus optional **Admin-Provisioned Team Seat Accounts** created via Edge Function (`admin-provision-team-credentials`). Both map through `team_members` so RLS and audit trails remain unified. | Yes (`events.registration_mode`) | **No** (confirm preferred default UI emphasis before Phase 1 Sprint 2) |
| **BD-02** | **Code Validation Execution**: Do `code_output` and `code_correction` require live untrusted code execution (Docker/Judge0)? | **No untrusted execution in v1.0.** `code_output` validates predicted output deterministically (`exact`/`trimmed`/`regex`). `code_correction` supports deterministic canonical pattern/token matching OR `manual` grader evaluation. External sandbox execution is documented as ADR-006 extension. | Yes (`evaluation_mode`: `auto` \| `manual`) | **No** (unless fest explicitly demands arbitrary compiler test suites in v1.0) |
| **BD-03** | **Hint Penalty at Zero Score**: Can a team with `0` points unlock a `20`-pt hint, and does their score go negative or stay `0`? | Store signed net deltas in `score_events` (`-20`) so `raw_ledger_sum = -20`; apply clamping `GREATEST(0, raw_ledger_sum)` only at `effective_score` aggregation when `allow_negative_team_score = false`. Eliminates the "0-point free hint" exploit while keeping displayed score non-negative if desired. | Yes (`events.allow_negative_team_score`) | **No** |
| **BD-04** | **Paused Event End-Time Shift**: When an event is paused for 10 minutes, does `scheduled_end_at` shift out by 10 minutes? | **Yes.** Resuming atomically extends `scheduled_end_at` by the pause duration and records `accumulated_pause_ms`, preserving total playable duration unless admin manually overrides `scheduled_end_at`. | Yes (Admin timer override RPC) | **No** |
| **BD-05** | **Multiple Team Members Submitting Concurrently**: Can two members submit the same challenge simultaneously, or should one block/serialize? | Serialize inside PostgreSQL using `SELECT ... FOR UPDATE` on `team_challenge_states` + client `idempotency_key`. First request evaluates and increments `attempts_used`; second concurrent request either returns idempotent result (same key) or evaluates sequentially against updated state (`ALREADY_SOLVED` / `COOLDOWN_ACTIVE` / next attempt). | Built-in invariant | **No** |
| **BD-06** | **Roster Lock After Event Starts**: Can players join/switch teams after an event goes `live`? | **No switching once `live`** (`teams` roster mutations locked when `events.status IN ('live', 'paused', 'closed')` unless Event Admin performs an audited override). Prevents account hopping / sharing solutions across teams. | Yes (`events.lock_roster_on_start`, default `true`) | **No** |
| **BD-07** | **Public Leaderboard PII**: Should public leaderboards display student emails or individual member names? | **Never expose emails or auth IDs.** Public leaderboard exposes only `rank`, `team_name`, `effective_score`, `solved_count`, `levels_completed_count`, `last_scoring_elapsed_ms`, `completed_at`, and `status`. Optional `show_member_display_names` flag defaults to `false`. | Yes (`events.public_show_members`, default `false`) | **No** |
| **BD-08** | **Manual Review Blocking Level Unlock**: In a linear escape room, if Level 2 ends with a `long_form` (manual) challenge, is Level 3 blocked until a human grader approves it? | Allow challenge `is_required` + level `completion_rule` configuration (`all_required`, `min_required_count`), plus optional challenge flag `unlocks_progression_on_submit` (default `false`; if `true` for manual challenges, submitting moves progression forward while score awaits grading). Prevents manual grading bottlenecks from stalling live escape rooms. | Yes (`challenges.advance_on_manual_submit`) | **No** |
