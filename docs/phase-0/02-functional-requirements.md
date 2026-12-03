# 02 — Functional Requirements

**Document ID:** `TEKACE-P0-02`  
**Phase:** Phase 0  
**Traceability Rule:** Every requirement ID (`FR-*`) maps to database tables (`06`), API contracts (`08`), implementation phase (`13`), and acceptance tests (`11`).

---

## 1. Authentication & Identity (`FR-AUTH`)

| ID | Requirement | Priority | Acceptance Summary |
| :--- | :--- | :--- | :--- |
| **FR-AUTH-01** | The platform MUST authenticate all non-public actors (participants, staff, admins) using Supabase Auth (`auth.users`) with server-verified JWT sessions. | P0 | Unauthenticated callers cannot invoke authenticated RPCs or read non-public tables. |
| **FR-AUTH-02** | The system MUST support self-service account registration/login (email + password, and optional magic link) mapped 1:1 to a `profiles` record created automatically on signup. | P0 | New signup creates `profiles` row without exposing privilege flags. |
| **FR-AUTH-03** | The system MUST support an admin-provisioned team credential mode (via trusted Edge Function) where organizers generate team login credentials (`username`/`email` + temporary passcode) for offline-registered teams. | P1 | Provisioned credentials authenticate through Supabase Auth and bind directly to the target `team_id`. |
| **FR-AUTH-04** | Users MUST NEVER be able to self-assign `is_platform_superadmin`, `organization_members`, `event_staff`, or cross-team memberships via client writes. | P0 | Direct client `INSERT`/`UPDATE` on role/privilege columns is rejected by RLS and column privileges. |
| **FR-AUTH-05** | Expired or revoked user sessions MUST immediately terminate access to team portals and admin consoles on next server verification or Realtime token refresh. | P0 | Revoked/signed-out tokens fail RPC authorization checks (`401 UNAUTHORIZED`). |

---

## 2. Organization & Multi-Event Management (`FR-ORG`, `FR-EVT`)

| ID | Requirement | Priority | Acceptance Summary |
| :--- | :--- | :--- | :--- |
| **FR-ORG-01** | The system MUST group all events under `organizations` (student associations) with strict organizational ownership via `organization_members`. | P0 | Org A admins cannot read or modify Org B's draft events, teams, or audit logs. |
| **FR-EVT-01** | Org Admins MUST be able to create independent events with unique `(organization_id, slug)`, configurable title, description, `event_type`, `visibility`, and `registration_mode`. | P0 | Creating Event X does not affect Event Y data, leaderboards, or timers. |
| **FR-EVT-02** | Each event MUST persist its dynamic configuration in the database: `timer_mode`, `scheduled_start_at`, `scheduled_end_at`, `team_duration_seconds`, `progression_mode`, `default_attempt_limit`, `default_cooldown_seconds`, `scoring_config`, `tie_breaker_config`, `leaderboard_visibility`, `leaderboard_freeze_at`, `min_team_size`, `max_team_size`, and negative score policies. | P0 | All rules render and execute strictly from persisted event configuration. |
| **FR-EVT-03** | Event lifecycle states MUST follow enforced server-side transitions: `draft` -> `published` -> `live` <-> `paused` -> `closed` -> `archived` (with `published` -> `closed` cancellation allowed). | P0 | Invalid transitions (e.g., `draft` -> `paused` or `archived` -> `live`) return `409 INVALID_STATE_TRANSITION`. |
| **FR-EVT-04** | Event Admins MUST be able to run a server-side pre-flight validation check before transitioning `draft` -> `published` or `published` -> `live` (verifying >=1 published level, >=1 published challenge, valid answer configs on all `auto` challenges). | P1 | Attempting to publish an unconfigured event returns actionable validation errors. |
| **FR-EVT-05** | Event Admins MUST be able to assign/remove scoped `event_staff` roles (`event_admin`, `grader`, `proctor`, `viewer`) strictly for that event. | P0 | An `event_admin` for Event 1 receives `403` when querying Event 2 admin RPCs. |

---

## 3. Team & Roster Management (`FR-TEAM`)

| ID | Requirement | Priority | Acceptance Summary |
| :--- | :--- | :--- | :--- |
| **FR-TEAM-01** | In `open_join_code` or `hybrid` registration mode, authenticated users MUST be able to create a team for a `published` (or optionally `live` if configured) event and receive a unique team join code. | P0 | Team creation atomically creates `teams`, `team_secrets`, and `team_members` (`captain`). |
| **FR-TEAM-02** | Authenticated users MUST be able to join an existing team via valid join code, enforced server-side against `max_team_size`, team status (`registered`/`active`), and roster lock rules. | P0 | Joining with wrong code returns `403 INVALID_JOIN_CODE`; exceeding `max_team_size` returns `409 TEAM_FULL`. |
| **FR-TEAM-03** | A user MUST NOT belong to more than one active team within the same event, but MAY belong to different teams across different events. | P0 | Database partial unique index blocks joining a second team in the same `event_id`. |
| **FR-TEAM-04** | Team names MUST be unique (case-insensitive, trimmed) per event. | P0 | Creating `" Alpha "` when `"alpha"` exists in the same event returns `409 DUPLICATE_TEAM_NAME`. |
| **FR-TEAM-05** | Event Admins MUST be able to create teams, add/remove members, bulk-import teams via CSV, rotate join codes/credentials, disqualify, and reinstate teams with mandatory audit reasons. | P0 | Disqualified teams are blocked from submitting (`403 TEAM_DISQUALIFIED`) and excluded/flagged on leaderboard per config. |
| **FR-TEAM-06** | Team Captain (or Admin) MUST be able to leave or adjust roster ONLY while roster modifications are unlocked (`status IN ('draft', 'published')` or `lock_roster_on_start = false`). | P1 | Member switching mid-live event is blocked for participants (`403 ROSTER_LOCKED`). |

---

## 4. Levels, Progression & Unlocking (`FR-LVL`)

| ID | Requirement | Priority | Acceptance Summary |
| :--- | :--- | :--- | :--- |
| **FR-LVL-01** | Event Admins MUST be able to create, reorder (`sort_order`), edit, publish/unpublish, and delete (only if zero submissions exist) levels within an event. | P0 | Level ordering updates deterministically without duplicate `sort_order` in an event. |
| **FR-LVL-02** | Each level MUST support configurable `unlock_policy`: `immediate`, `previous_level_completed`, `previous_level_min_solves`, `min_event_score`, `scheduled_time`, or `manual_only`. | P0 | Level visibility and challenge access derive solely from server-evaluated `team_level_states`. |
| **FR-LVL-03** | Each level MUST support configurable `completion_rule` (`all_required`, `min_required_count`, `all_challenges`) and optional `level_bonus_points` awarded once upon level completion. | P0 | Completing Level N atomically awards bonus points once and evaluates Level N+1 unlock. |
| **FR-LVL-04** | Challenges inside a `locked` or unpublished level MUST NOT be returned to team clients (neither prompt, snippet, nor hint metadata). | P0 | Inspecting network responses for a locked level yields zero challenge payloads. |
| **FR-LVL-05** | Event Admins MUST be able to force-unlock a level for a specific team (or all teams) with an audited reason. | P1 | Force-unlock updates `team_level_states` (`unlock_source = 'admin_override'`) and logs audit entry. |

---

## 5. Challenges, Question Types & Hints (`FR-CHG`)

| ID | Requirement | Priority | Acceptance Summary |
| :--- | :--- | :--- | :--- |
| **FR-CHG-01** | Event Admins MUST be able to create, reorder, edit, and publish/unpublish challenges within any level of their event. | P0 | Unpublished challenges never appear in `rpc_get_team_workspace`. |
| **FR-CHG-02** | The platform MUST support 7 configurable `question_type` values: `numeric`, `text`, `multiple_choice`, `multi_select`, `code_output`, `code_correction`, and `long_form`. | P0 | All 7 types render dedicated UI inputs and validate against typed server schemas. |
| **FR-CHG-03** | Correct answers, accepted patterns, tolerances, and grading rubrics MUST be stored in an isolated secret table (`challenge_answer_configs`) inaccessible to participant or public clients. | P0 | Direct PostgREST `GET /rest/v1/challenge_answer_configs` returns empty/permission denied for participants. |
| **FR-CHG-04** | Event Admins MUST be able to attach ordered `hints` to any challenge, configuring `title`, `content_markdown` (stored in isolated `hint_contents`), `penalty_points`, `unlock_after_attempts`, and `unlock_after_seconds`. | P0 | Un-unlocked hint bodies are strictly inaccessible to team clients. |
| **FR-CHG-05** | Team members MUST be able to unlock an eligible hint via an atomic RPC that checks preconditions (`attempts_used`, elapsed time, not already solved) and records `team_hint_unlocks` + negative `score_events` entry once. | P0 | Clicking unlock twice concurrently only charges the penalty once (idempotent). |

---

## 6. Submissions & Server-Side Validation (`FR-SUB`)

| ID | Requirement | Priority | Acceptance Summary |
| :--- | :--- | :--- | :--- |
| **FR-SUB-01** | Every submission MUST flow through an authoritative server transaction (`rpc_submit_answer`) verifying: authenticated user -> active team membership -> active team status -> event `live` status -> within timer bounds -> level `unlocked` -> challenge `published` -> attempt limit & cooldown remaining. | P0 | Spoofing `team_id`, bypassing cooldown, or submitting to a paused event or locked level fails cleanly. |
| **FR-SUB-02** | Submissions MUST require a client-generated UUID `idempotency_key` so retries after network timeouts return the original submission outcome without consuming an extra attempt or awarding duplicate points. | P0 | Replaying the exact request with the same `idempotency_key` returns `idempotent_replay: true` and unchanged DB state. |
| **FR-SUB-03** | Concurrent submissions from multiple members of the same team to the same challenge MUST serialize cleanly via database row locks (`FOR UPDATE`), preserving strict sequential `attempt_number` and accurate `attempt_limit` enforcement. | P0 | Two simultaneous requests when `1` attempt remains result in 1 evaluated submission and 1 `ATTEMPT_LIMIT_REACHED`. |
| **FR-SUB-04** | Server-side auto-validation MUST grade: `numeric` (exact or absolute/relative tolerance), `text` (exact/case-insensitive/trimmed/regex), `multiple_choice` (option ID match), `multi_select` (all-or-nothing or partial credit), `code_output` (normalized stdout/regex), and `code_correction` (normalized token/whitespace/regex patterns when `evaluation_mode = 'auto'`). | P0 | All deterministic graders produce reproducible scores without exposing answer keys in responses or errors. |
| **FR-SUB-05** | `long_form` (and `manual` `code_correction`) submissions MUST enter `pending_manual` status without awarding points until reviewed by an authorized `grader` or `event_admin`. | P0 | Graders see pending submissions queue; teams see `"Awaiting Grader Review"` status. |
| **FR-SUB-06** | Submission feedback returned to team clients MUST NEVER leak expected answers, regex rules, or which specific options were wrong unless explicitly configured (`show_partial_count` flag). | P0 | Error/incorrect response contains only status, remaining attempts, cooldown, and safe custom message. |

---

## 7. Scoring Engine & Atomic Ledger (`FR-SCR`)

| ID | Requirement | Priority | Acceptance Summary |
| :--- | :--- | :--- | :--- |
| **FR-SCR-01** | Every point change MUST be written as an immutable row in `score_events` with `source_type`, `source_ref_id`, `idempotency_key`, `points_delta`, `reason`, and `actor_user_id`. | P0 | `UPDATE` and `DELETE` on `score_events` are blocked at the PostgreSQL trigger level. |
| **FR-SCR-02** | The system MUST compute challenge scores dynamically from persisted configuration across modes: `fixed`, `attempt_decay`, `time_decay`, `partial_credit`, and `manual_graded`. | P0 | Score calculation matches mathematical specification in `04-business-rules-and-calculations.md`. |
| **FR-SCR-03** | When a team improves their partial credit score on a subsequent attempt, only the positive incremental difference (`new_raw_score - best_awarded_points`) MUST be credited to `score_events`. | P0 | Earning 40 then 80 yields a net total of +80, never +120. |
| **FR-SCR-04** | Event Admins MUST be able to apply manual score adjustments (bonus or penalty) with a mandatory non-empty `reason` and `idempotency_key`. | P0 | Adjustment appends to `score_events`, updates `team_score_snapshots`, and writes `audit_logs`. |
| **FR-SCR-05** | Event Admins and Graders MUST be able to regrade an individual submission or trigger challenge-wide regrading if an answer key was corrected, recording compensating `submission_regrade` ledger deltas. | P1 | Regrade creates compensating delta (e.g., `+50` or `-50`) without mutating historical `score_events` rows. |

---

## 8. Timers, Pause/Resume & Event Control (`FR-TMR`)

| ID | Requirement | Priority | Acceptance Summary |
| :--- | :--- | :--- | :--- |
| **FR-TMR-01** | All countdowns and elapsed times MUST anchor to server timestamps (`now()`, `actual_start_at`, `paused_at`, `accumulated_pause_ms`, `scheduled_end_at`) with client clock-skew synchronization. | P0 | Changing the participant's device system clock does not grant extra submission time or affect tie-breaking. |
| **FR-TMR-02** | Event Admins MUST be able to pause a `live` event at any moment, freezing competition timers and blocking submissions/hint unlocks until resumed. | P0 | Pausing stops effective elapsed clock accumulation; resume shifts end deadline by exact pause duration. |
| **FR-TMR-03** | Event Admins MUST be able to extend or reduce global event time (`scheduled_end_at`) or individual team bonus time (`bonus_time_ms`) during a live/paused event with audit logging. | P0 | Connected clients receive updated deadline via Realtime within 2 seconds. |
| **FR-TMR-04** | When an event reaches `effective_end_at` (or per-team time expires), submissions MUST be automatically rejected server-side (`TIME_EXPIRED`) even if an admin has not clicked Close yet. | P0 | Submitting 1ms past expiry fails deterministically in PostgreSQL. |

---

## 9. Real-Time Leaderboard & Announcements (`FR-LDR`, `FR-ANN`)

| ID | Requirement | Priority | Acceptance Summary |
| :--- | :--- | :--- | :--- |
| **FR-LDR-01** | Leaderboards MUST derive solely from authoritative persisted score snapshots and submission/completion timestamps using configurable deterministic tie-breakers (`04` & `09`). | P0 | Recomputing leaderboard from `score_events` matches `team_score_snapshots` identically. |
| **FR-LDR-02** | Leaderboards MUST enforce `events.leaderboard_visibility`: `hidden` (nobody), `admins_only` (event staff), `participants_only` (active team members + staff), `public` (anyone). | P0 | Calling `rpc_get_leaderboard` anonymously when visibility is `participants_only` returns `403`. |
| **FR-LDR-03** | If `leaderboard_freeze_at` is configured and `now() >= leaderboard_freeze_at`, non-staff callers MUST receive standings computed strictly up to `leaderboard_freeze_at` while Event Staff still see live standings. | P0 | Submissions made after freeze timestamp do not alter public/participant rank until unfreeze/close. |
| **FR-LDR-04** | Live UI updates MUST propagate score/rank changes, event pause/resume transitions, and announcements in near real-time without forcing manual browser refresh. | P0 | Score update reflects on connected leaderboard within target latency (`NFR-PERF-03`). |
| **FR-ANN-01** | Event Admins MUST be able to publish, pin, and delete event announcements (`info`, `warning`, `urgent`) targeted to all participants, admins only, or a specific team. | P0 | Team-targeted announcements are readable only by that team and event staff. |

---

## 10. Administration & Audit Trail (`FR-ADM`, `FR-AUD`)

| ID | Requirement | Priority | Acceptance Summary |
| :--- | :--- | :--- | :--- |
| **FR-ADM-01** | Admin Console MUST provide real-time views of: event state & timer controls, team progress matrix (level-by-level status), submission stream with filters, manual grading queue, leaderboard (live + freeze toggle), and announcement composer. | P0 | Admin performs end-to-end event operations without touching SQL or Supabase dashboard. |
| **FR-ADM-02** | Admin Console MUST support exporting final event results (teams, scores, rank, solve times, submission log) as CSV/JSON. | P1 | Export matches authoritative leaderboard and excludes secret validation rules. |
| **FR-AUD-01** | All administrative, security-sensitive, and state-changing actions MUST record immutable entries in `audit_logs` containing actor ID, role, action, target, before/after state snapshots, and timestamp. | P0 | Audit logs cannot be edited or deleted even by Event Admins via client API. |
