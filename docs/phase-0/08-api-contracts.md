# 08 — API, RPC & Edge Function Contracts

**Document ID:** `TEKACE-P0-08`  
**Phase:** Phase 0  
**Scope:** Complete Typed Contracts for PostgreSQL RPCs, Edge Functions, Error Envelope, and Realtime Channels  

---

## 1. Standard Error Envelope & Canonical Error Codes

All PostgreSQL RPCs return typed JSONB or throw standardized SQLSTATE `P0001` error payloads formatted as `{"code": "<ERROR_CODE>", "message": "...", "details": {...}}` (parsed cleanly by the frontend data client). Edge Functions return HTTP status codes paired with the identical JSON envelope:

```typescript
export interface ApiErrorEnvelope {
  code: ApiErrorCode;
  message: string;
  details?: {
    retryAfterSeconds?: number;
    currentStatus?: string;
    expectedVersion?: number;
    fieldErrors?: Record<string, string>;
  };
}

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'EVENT_NOT_LIVE'
  | 'EVENT_PAUSED'
  | 'TIME_EXPIRED'
  | 'TEAM_DISQUALIFIED'
  | 'ROSTER_LOCKED'
  | 'TEAM_FULL'
  | 'DUPLICATE_TEAM_NAME'
  | 'ALREADY_IN_EVENT_TEAM'
  | 'INVALID_JOIN_CODE'
  | 'JOIN_RATE_LIMITED'
  | 'LEVEL_LOCKED'
  | 'CHALLENGE_UNPUBLISHED'
  | 'ALREADY_SOLVED'
  | 'PENDING_MANUAL_EXISTS'
  | 'ATTEMPT_LIMIT_REACHED'
  | 'COOLDOWN_ACTIVE'
  | 'HINT_ALREADY_UNLOCKED'
  | 'HINT_PRECONDITION_NOT_MET'
  | 'HINT_NOT_ALLOWED_AFTER_SOLVE'
  | 'INVALID_STATE_TRANSITION'
  | 'CONCURRENT_MODIFICATION'
  | 'PREFLIGHT_FAILED'
  | 'IDEMPOTENCY_PAYLOAD_MISMATCH';
```

---

## 2. Public & Clock Utility RPCs

### 2.1 `rpc_get_server_time()`
- **Caller Auth**: `anon`, `authenticated`
- **Output**: `{ serverNow: string (ISO-8601 UTC) }`
- **Purpose**: Computes client clock offset (`serverNow - Date.now()`) with RTT midpoint correction.

### 2.2 `rpc_get_leaderboard(p_event_id uuid)`
- **Caller Auth**: `anon`, `authenticated`
- **Authorization Rules**:
  - Load `events`. If not found -> `NOT_FOUND`.
  - Check `events.leaderboard_visibility`:
    - `'hidden'` -> `FORBIDDEN` for everyone except `org_admin`/`event_admin` viewing preview? Even for `hidden`, return `FORBIDDEN` unless `has_event_role(p_event_id, {'event_admin'})`.
    - `'admins_only'` -> require `has_event_role(p_event_id, ALL)`.
    - `'participants_only'` -> require `my_active_team_id(p_event_id) IS NOT NULL OR has_event_role(p_event_id, ALL)`.
    - `'public'` -> permitted if `events.status != 'draft'`.
- **Freeze Handling**:
  - If `events.leaderboard_freeze_at IS NOT NULL AND now() >= events.leaderboard_freeze_at AND NOT has_event_role(p_event_id, ALL)`:
    - Reconstruct standings using `score_events WHERE created_at <= leaderboard_freeze_at` and `submissions WHERE submitted_at <= leaderboard_freeze_at`, setting `isFrozen: true`.
  - Otherwise query `team_score_snapshots` joined with `teams`, setting `isFrozen: false`.
- **Output**:
```typescript
export interface LeaderboardResponse {
  eventId: string;
  isFrozen: boolean;
  frozenAt: string | null;
  generatedAt: string;
  entries: Array<{
    rank: number | null; // null if disqualified
    teamId: string;
    teamName: string;
    status: 'registered' | 'active' | 'disqualified' | 'withdrawn';
    effectiveScore: number;
    solvedCount: number;
    levelsCompletedCount: number;
    wrongAttemptsCount: number;
    hintsUsedCount: number;
    lastScoringElapsedMs: number | null;
    completedAt: string | null;
    memberDisplayNames?: string[]; // ONLY populated if events.public_show_members === true
  }>;
}
```

---

## 3. Team Lifecycle RPCs (Authenticated Participants)

### 3.1 `rpc_create_team(p_event_id uuid, p_team_name text)`
- **Caller Auth**: `authenticated`
- **Preconditions**:
  - `events.status IN ('published', 'live')` (if `live`, permitted only if `lock_roster_on_start = false` or admin config allows late team creation).
  - `events.registration_mode IN ('open_join_code', 'hybrid')`.
  - Caller has NO active membership in `p_event_id` (`ALREADY_IN_EVENT_TEAM`).
  - Normalized `p_team_name` does not exist in `p_event_id` (`DUPLICATE_TEAM_NAME`).
- **Behavior**:
  - Generates cryptographically random 8-char uppercase alphanumeric `joinCode` (excluding ambiguous `0/O, 1/I`).
  - Inserts `teams`, `team_secrets` (`crypt(joinCode, gen_salt('bf'))`), `team_members` (`captain`), `team_score_snapshots` (`0`).
  - If event is already `live`, initializes `team_level_states` for any `immediate` / first `previous_level_completed` levels.
- **Output**: `{ teamId: string, teamName: string, joinCode: string }` *(Join code returned once at creation; captain/admin can rotate later via `rpc_rotate_team_join_code`)*.

### 3.2 `rpc_join_team(p_event_id uuid, p_team_name_or_id text, p_join_code text)`
- **Caller Auth**: `authenticated`
- **Preconditions**:
  - `events.registration_mode IN ('open_join_code', 'hybrid')`.
  - Roster unlocked (`events.status = 'published' OR events.lock_roster_on_start = false`).
  - Caller not in any active team in `p_event_id` (`ALREADY_IN_EVENT_TEAM`).
  - Per-user failed join throttling: queries `team_join_attempts` for failed attempts in last 5 minutes; >= 5 failures rejects `JOIN_RATE_LIMITED` (every failed/succeeded attempt inserts a row into `team_join_attempts`).
  - Acquires `FOR UPDATE` on `teams` row to prevent concurrent `max_team_size` race!
  - Verifies `team.status IN ('registered', 'active')` and active member count `< events.max_team_size` (`TEAM_FULL`).
  - Verifies `crypt(p_join_code, team_secrets.join_code_hash) = team_secrets.join_code_hash` (`INVALID_JOIN_CODE`).
- **Output**: `{ teamId: string, teamName: string, memberRole: 'member' }`.

### 3.3 `rpc_leave_team(p_event_id uuid)`
- **Caller Auth**: `authenticated`
- **Preconditions**: Roster unlocked (`ROSTER_LOCKED` otherwise). If caller is last captain and other members exist, auto-promotes earliest active member to `captain` or requires captain transfer; if sole member and 0 submissions, marks team `withdrawn`.

---

## 4. Participant Gameplay RPCs

### 4.1 `rpc_get_team_workspace(p_event_id uuid)`
- **Caller Auth**: `authenticated` (active member of a non-disqualified team in `p_event_id`)
- **Behavior**:
  - Derives `v_team_id = my_active_team_id(p_event_id)`.
  - If `events.status = 'live'` and `teams.started_at IS NULL`, initializes `teams.started_at = now()`, `teams.pause_baseline_ms = events.accumulated_pause_ms`, sets `teams.status = 'active'`, and initializes `team_level_states` for eligible initial levels (`immediate` / first published level).
  - Evaluates any `scheduled_time` level unlocks whose `unlock_at <= now()`.
  - Returns event timer snapshot, team progress metrics, ALL published levels (with locked levels containing **metadata only—zero challenges**), challenges for `unlocked`/`completed` levels (excluding `challenge_answer_configs`), challenge state (`attempts_used`, `status`, `best_awarded_points`, `cooldown_until`), hints (with `contentMarkdown: null` unless unlocked in `team_hint_unlocks`), and recent team submissions.
- **Output**: `TeamWorkspaceSnapshot` (fully typed in `10`).

### 4.2 `rpc_submit_answer(p_event_id uuid, p_challenge_id uuid, p_idempotency_key uuid, p_payload jsonb)`
- **Caller Auth**: `authenticated`
- **Payload Contracts by `question_type`**:
  - `numeric`: `{ value: number }`
  - `text`: `{ text: string }`
  - `multiple_choice`: `{ optionId: string }`
  - `multi_select`: `{ optionIds: string[] }`
  - `code_output`: `{ output: string }`
  - `code_correction`: `{ code: string }`
  - `long_form`: `{ text: string }`
- **Transactional Validation & Locking Order**:
  1. Verify `v_team_id = my_active_team_id(p_event_id)` (`FORBIDDEN` if none).
  2. Read `events` (`FOR SHARE`) and `teams` (`FOR UPDATE` only if initializing start, else `FOR SHARE`). Verify `teams.status IN ('registered', 'active')` (`TEAM_DISQUALIFIED`), `events.status = 'live'` (`EVENT_PAUSED` if `'paused'`, `EVENT_NOT_LIVE` otherwise), and `is_within_time_window` (`TIME_EXPIRED`).
  3. Lock or upsert-then-lock `team_challenge_states` (`SELECT ... FOR UPDATE`) for `(v_team_id, p_challenge_id)`.
  4. **Idempotency Check**: Query `submissions` for `(v_team_id, p_challenge_id, p_idempotency_key)`.
     - If found and `payload = p_payload`: return cached submission outcome (`idempotentReplay: true`) immediately!
     - If found and `payload != p_payload`: raise `IDEMPOTENCY_PAYLOAD_MISMATCH`.
  5. Verify challenge exists in `p_event_id`, `is_published = true` (`CHALLENGE_UNPUBLISHED`), and its `level_id` is in `team_level_states` with `status IN ('unlocked', 'completed')` (`LEVEL_LOCKED`).
  6. Verify challenge status:
     - If `status = 'solved'` and `allow_resubmit_after_solve = false` -> `ALREADY_SOLVED`.
     - If `status = 'pending_manual_review'` -> `PENDING_MANUAL_EXISTS`.
     - Check effective `attempt_limit` -> `ATTEMPT_LIMIT_REACHED`.
     - Check effective `cooldown_seconds` against `last_submitted_at` -> `COOLDOWN_ACTIVE` with `retryAfterSeconds`.
  7. Validate `p_payload` shape against `challenges.question_type` (`VALIDATION_ERROR`).
  8. Compute `effective_elapsed_ms`, read `challenge_answer_configs`, grade deterministically (or queue `pending_manual`), calculate `raw_score` & `awarded_delta`, insert `submissions`, append `score_events` (if `awarded_delta > 0`), update `team_challenge_states`, evaluate level completion + `level_bonus_points` + next-level unlocks, check overall event completion, and bump `event_leaderboard_signals`.
- **Output**:
```typescript
export interface SubmitAnswerResponse {
  idempotentReplay: boolean;
  submissionId: string;
  challengeId: string;
  attemptNumber: number;
  evaluationStatus: 'pending_manual' | 'correct' | 'partial' | 'incorrect';
  rawScore: number;
  awardedDelta: number;
  teamEffectiveScore: number;
  attemptsRemaining: number | null;
  cooldownUntil: string | null;
  challengeStatus: 'unattempted' | 'in_progress' | 'pending_manual_review' | 'solved' | 'exhausted';
  feedback: string | null; // NEVER leaks answer key
  newlyCompletedLevelIds: string[];
  newlyUnlockedLevelIds: string[];
  eventCompleted: boolean;
}
```

### 4.3 `rpc_unlock_hint(p_event_id uuid, p_hint_id uuid, p_idempotency_key uuid)`
- **Caller Auth**: `authenticated`
- **Behavior**: Acquires `FOR UPDATE` on `team_challenge_states`, checks `events.status = 'live'` & time gate, verifies level unlocked, checks idempotency (`team_hint_unlocks`), verifies challenge not `'solved'`, checks `attempts_used >= hint.unlock_after_attempts` and elapsed seconds `>= hint.unlock_after_seconds` (`HINT_PRECONDITION_NOT_MET`), inserts `team_hint_unlocks`, appends `score_events` (`points_delta = -penalty`), bumps `event_leaderboard_signals`, and returns `{ hintId, contentMarkdown, penaltyApplied, teamEffectiveScore, idempotentReplay }`.

---

## 5. Admin & Grader RPCs

| RPC Signature | Allowed Roles | Purpose, Preconditions & Audit Action |
| :--- | :--- | :--- |
| `rpc_admin_upsert_event(p_org_id, p_event_data, p_expected_version)` | `org_owner`, `org_admin`, `event_admin` (update only) | Creates or updates event config with optimistic `version` check (`CONCURRENT_MODIFICATION`). Writes `audit_logs`. |
| `rpc_admin_run_preflight(p_event_id)` | `event_admin`, `org_admin` | Non-mutating validation returning `{ ok, checks[], errors[] }` (published levels, published challenges, valid answer configs, valid unlock graph). |
| `rpc_admin_transition_event_state(p_event_id, p_target_status, p_reason)` | `event_admin`, `org_admin` | Enforces state machine (`draft->published->live<->paused->closed->archived`), adjusts pause timestamps & `scheduled_end_at` on resume, initializes initial `team_level_states` on start, writes `audit_logs`. |
| `rpc_admin_adjust_timer(p_event_id, p_target_team_id?, p_delta_seconds, p_reason)` | `event_admin`, `org_admin` | Adjusts `events.scheduled_end_at` (global) or `teams.bonus_time_ms` (single team). Mandatory non-empty `p_reason`. Writes `audit_logs`. |
| `rpc_admin_upsert_challenge(p_event_id, p_level_id, p_challenge_meta, p_answer_config, p_expected_version?)` | `event_admin`, `org_admin` | Atomically saves `challenges` + `challenge_answer_configs` (cross-validating that MCQ/multi-select `correct_option_id(s)` exist inside `options_json`). Logs `before_state` / `after_state` (marking secret updated without exposing answer payload to lower roles) to `audit_logs`. |
| `rpc_admin_reorder_levels(p_event_id, p_ordered_level_ids)` | `event_admin`, `org_admin` | Atomically updates `levels.sort_order` inside a single deferred-constraint transaction; writes `audit_logs`. |
| `rpc_admin_reorder_challenges(p_event_id, p_level_id, p_ordered_challenge_ids)` | `event_admin`, `org_admin` | Atomically updates `challenges.sort_order` inside a single deferred-constraint transaction; writes `audit_logs`. |
| `rpc_admin_get_challenge_secret(p_challenge_id)` | `event_admin`, `grader`, `org_admin` | Returns `validation_config` + `hint_contents` exclusively to authorized builder/grader roles. |
| `rpc_admin_grade_submission(p_submission_id, p_raw_score, p_feedback, p_idempotency_key, p_reason)` | `grader`, `event_admin`, `org_admin` | Validates `0 <= p_raw_score <= max_points`; locks `team_challenge_states`, updates submission `raw_score`, recomputes `new_best = MAX(raw_score)` across all valid non-invalidated submissions for `(team_id, challenge_id)` so multi-attempt regrades never over-award, appends compensating `score_events` delta `new_best - prev_best`, recomputes snapshot counts, evaluates level progression, writes `audit_logs`, bumps leaderboard signal. |
| `rpc_admin_regrade_challenge(p_event_id, p_challenge_id, p_reason)` | `event_admin`, `org_admin` | Re-evaluates existing auto-gradable submissions against updated `challenge_answer_configs`, emitting compensating `submission_regrade` `score_events` entries atomically + `audit_logs`. |
| `rpc_admin_adjust_score(p_event_id, p_team_id, p_points_delta, p_reason, p_idempotency_key)` | `event_admin`, `org_admin` | Appends `manual_adjustment` to `score_events` with mandatory `p_reason` (min 5 chars), writes `audit_logs`, bumps leaderboard signal. |
| `rpc_admin_unlock_level(p_event_id, p_level_id, p_team_id?, p_reason)` | `event_admin`, `org_admin` | Force-unlocks level for one team or all active teams (`unlock_source = 'admin_override'`), writes `audit_logs`. |
| `rpc_admin_manage_team_status(p_event_id, p_team_id, p_status, p_reason)` | `event_admin`, `org_admin` | Disqualifies, withdraws, or reinstates team; bumps leaderboard signal; writes `audit_logs`. |

---

## 6. Edge Function Contracts (Deno + `SUPABASE_SERVICE_ROLE_KEY`)

### 6.1 `POST /functions/v1/admin-provision-team-credentials`
- **Auth Header**: `Authorization: Bearer <user_jwt>`
- **Server Verification**: Uses caller JWT to verify `has_event_role(event_id, {'event_admin'})` before elevating to service client.
- **Input**: `{ eventId: string, teams: Array<{ teamName: string, contactEmail?: string, memberNames?: string[] }> }` (max 100 teams per batch).
- **Output**: `{ provisioned: Array<{ teamId, teamName, loginEmail, temporaryPassword, joinCode }>, warnings: string[] }`.
- **Security**: Passwords are CSPRNG-generated (12+ chars), never logged to stdout/stderr, and returned once in the TLS response.

### 6.2 `POST /functions/v1/admin-bulk-import-teams`
- **Input**: `{ eventId: string, csvContent: string, mode: 'join_codes' | 'provisioned_accounts' }` (max 1 MB CSV, max 500 rows).
- **Behavior**: Parses & validates team names cleanly, skips or rejects duplicates per request option, persists teams + secrets, writes summary `audit_logs`.

### 6.3 `GET /functions/v1/admin-export-results?eventId=<uuid>&format=csv|json`
- **Auth**: Verifies `has_event_role(eventId, {'event_admin', 'grader'})` or `is_org_admin`.
- **Behavior**: Streams sanitized standings, level timestamps, and submission metadata (explicitly excluding `challenge_answer_configs` and password hashes) with `Content-Disposition: attachment`.
