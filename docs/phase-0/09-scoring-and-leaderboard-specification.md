# 09 — Submission Lifecycle, Scoring Engine & Leaderboard Specification

**Document ID:** `TEKACE-P0-09`  
**Phase:** Phase 0  
**Scope:** Submission State Machine, Deterministic Grading Algorithms, Atomic Ledger Execution, Leaderboard Ranking, Pause/Resume & Concurrency Failure Handling  

---

## 1. Submission & Challenge State Machines

### 1.1 Submission Evaluation Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Validating : rpc_submit_answer(idempotency_key)
    Validating --> Rejected : Auth / Timer / Lock / Attempt / Cooldown fail
    Validating --> AutoGraded : evaluation_mode = 'auto'
    Validating --> PendingManual : evaluation_mode = 'manual' or long_form
    AutoGraded --> Correct : raw_score = max_points
    AutoGraded --> Partial : 0 < raw_score < max_points
    AutoGraded --> Incorrect : raw_score = 0
    PendingManual --> Correct : Grader awards max_points
    PendingManual --> Partial : Grader awards 0 < g < max_points
    PendingManual --> Incorrect : Grader awards 0
    Correct --> Regraded : Admin regrade / key fix
    Partial --> Regraded : Admin regrade
    Incorrect --> Regraded : Admin regrade
    PendingManual --> Invalidated : Admin invalidates attempt
    Correct --> Invalidated : Admin invalidates attempt
```

### 1.2 `team_challenge_states.status` Transitions
- Initial: `'unattempted'`
- Wrong auto-graded attempt with attempts remaining -> `'in_progress'`
- Wrong attempt exhausting `attempt_limit` -> `'exhausted'`
- `long_form` / manual attempt awaiting review -> `'pending_manual_review'`
- `raw_score = max_points` OR (`raw_score > 0` and `allow_resubmit_after_solve = false`) -> `'solved'`
- Partial credit when `allow_resubmit_after_solve = true`: remains `'in_progress'` until full `max_points` (`'solved'`) or `attempts_used >= attempt_limit` (`'exhausted'` if 0 pts, `'solved'` if `best_awarded_points > 0` and out of attempts).

---

## 2. Deterministic Validation Algorithms (All 7 Question Types)

Every validator runs server-side inside PostgreSQL using `challenge_answer_configs.validation_config`:

1. **`numeric`**:
   - Parse submitted `payload.value` as `NUMERIC`. Reject non-finite (`NaN`/`Infinity`) as `VALIDATION_ERROR`.
   - `tolerance_type = 'absolute'`: `ABS(submitted - expected) <= tolerance`.
   - `tolerance_type = 'relative'`: `ABS(submitted - expected) <= ABS(expected) * tolerance`.
   - Default `tolerance = 0` (exact numeric equality, e.g., `42.0` matches `42`).

2. **`text` and `code_output`**:
   - Normalization pipeline before compare: normalize CRLF (`\r\n`) -> LF (`\n`), apply `match_mode`:
     - `'exact'`: direct string equality against any entry in `accepted_answers[]`.
     - `'case_insensitive'`: `lower(btrim(submitted)) = lower(btrim(expected))`.
     - `'trimmed_collapsed'`: trim outer whitespace, strip trailing spaces per line, collapse internal consecutive spaces/tabs to single space (`regexp_replace(btrim(s), '[ \t]+', ' ', 'g')`), case-insensitive optional (`ignore_case` boolean).
     - `'regex'`: PostgreSQL NFA match (`submitted ~ pattern` or `~*` if `ignore_case`). Guaranteed linear-time (no catastrophic backtracking).

3. **`multiple_choice`**:
   - Validate `payload.optionId` exists in `challenges.options_json[*].id` (`VALIDATION_ERROR` if fabricated ID).
   - Compare `payload.optionId = validation_config.correct_option_id`.

4. **`multi_select`**:
   - Deduplicate `payload.optionIds` into set $P$; validate every ID in $P$ exists in `challenges.options_json[*].id`.
   - Compare $P$ against $G = \text{correct\_option\_ids}$ using the configured `partial_formula` (`04-business-rules-and-calculations.md` §3.1 Case D).

5. **`code_correction`**:
   - When `evaluation_mode = 'auto'`: normalize submitted `payload.code` (normalize line endings `\r\n -> \n`, strip leading/trailing blank lines, optional `strip_comments` if configured, and either `'whitespace_normalized'`—collapsing whitespace runs to single space—or `'token_normalized'`—collapsing non-string-literal whitespace around punctuation—or `'regex'`) and match against `accepted_patterns[]`.
   - When `evaluation_mode = 'manual'`: transitions to `'pending_manual'` for grader inspection.

6. **`long_form`**:
   - Enforce `char_length(payload.text) BETWEEN 1 AND COALESCE(validation_config.max_length, 10000)`.
   - Always inserts with `evaluation_status = 'pending_manual'`.

---

## 3. Atomic Scoring & Progression Transaction Walkthrough

Inside `rpc_submit_answer`, all steps execute in **one PostgreSQL transaction**:
1. **Lock Hierarchy**: Read `events` -> Lock `team_challenge_states` row (`INSERT ... ON CONFLICT DO NOTHING` followed by `SELECT ... FOR UPDATE`).
2. **Gate Checks**: Verify auth, team active, event `live`, time gate, level unlocked, idempotency, attempt limit, cooldown.
3. **Grade & Score**: Evaluate payload -> compute `raw_score` -> compute `awarded_delta = GREATEST(0, raw_score - best_awarded_points)`.
4. **Persist Submission**: `INSERT INTO submissions (...)` with `attempt_number = prev_attempts + 1`.
5. **Ledger Write**: If `awarded_delta > 0`, `INSERT INTO score_events (...)` (`points_delta = awarded_delta`, `source_type = CASE WHEN prev_best = 0 THEN 'challenge_solve' ELSE 'partial_upgrade' END`).
6. **Trigger-Synced Snapshot**: `AFTER INSERT ON score_events` trigger atomically updates `team_score_snapshots` (`raw_ledger_sum`, `effective_score`, `last_scoring_elapsed_ms`), while the mutating RPC deterministically recomputes `solved_count`, `levels_completed_count`, `hints_used_count`, and `wrong_attempts_count` from authoritative state tables (preventing counter drift across regrades or invalidations).
7. **Level Completion & Cascade Unlocks**:
   - Check level completion predicate (`04` §4.1).
   - If newly completed: update `team_level_states`, award `level_bonus_points` (if `> 0`) to `score_events`.
   - Loop through locked published levels in `sort_order ASC`: unlock any level whose `unlock_policy` is now satisfied (supports multi-level cascade if `min_event_score` jumped over two thresholds!).
8. **Event Completion Check**: If all required levels are now `'completed'` and `teams.completed_at IS NULL`, set `teams.completed_at = T_now`, `teams.completion_elapsed_ms = E_team`.
9. **Signal Broadcast**: Increment `event_leaderboard_signals.version` ONLY when `events.leaderboard_freeze_at IS NULL OR T_now < events.leaderboard_freeze_at` (suppressing freeze-window side-channel ticks; Admin consoles subscribe directly to `team_score_snapshots`).

---

## 4. Leaderboard Ranking & Freeze Reconstruction SQL Algorithm

### 4.1 Live Standings Query (Unfrozen or Admin Caller)
```sql
SELECT
  CASE
    WHEN t.status = 'disqualified' THEN NULL
    ELSE RANK() OVER (
      PARTITION BY (t.status = 'disqualified')
      ORDER BY
        s.effective_score DESC,
        s.solved_count DESC,
        s.last_scoring_elapsed_ms ASC NULLS LAST,
        s.wrong_attempts_count ASC,
        s.hints_used_count ASC
    )
  END AS rank,
  t.id AS team_id,
  t.name AS team_name,
  t.status,
  s.effective_score,
  s.solved_count,
  s.levels_completed_count,
  s.wrong_attempts_count,
  s.hints_used_count,
  s.last_scoring_elapsed_ms,
  t.completed_at
FROM public.teams t
JOIN public.team_score_snapshots s ON s.team_id = t.id
WHERE t.event_id = p_event_id
  AND t.status != 'withdrawn'
  AND (v_show_disqualified OR t.status != 'disqualified')
ORDER BY
  (t.status = 'disqualified') ASC,
  rank ASC NULLS LAST,
  t.created_at ASC,
  t.id ASC;
```
*(Dynamic `tie_breaker_config` ordering is resolved cleanly via mapped `CASE`/dynamic sort keys or explicit config branches inside `rpc_get_leaderboard`.)*

### 4.2 Frozen Standings Reconstruction (When `now() >= leaderboard_freeze_at` for Non-Staff)
Instead of trusting mutable snapshot values that continued changing after `T_freeze = events.leaderboard_freeze_at`, `rpc_get_leaderboard` computes exact frozen aggregates directly from immutable time-stamped tables:
- `raw_sum`: `COALESCE(SUM(se.points_delta) FILTER (WHERE se.created_at <= T_freeze), 0)` from `score_events`
- `effective_score`: `CASE WHEN allow_negative_team_score THEN raw_sum ELSE GREATEST(0, raw_sum) END`
- `solved_count`: count distinct `challenge_id` in `submissions` WHERE `submitted_at <= T_freeze` AND (`evaluation_status = 'correct'` OR (`evaluation_status = 'partial'` AND `NOT allow_resubmit_after_solve`)) AND (`graded_at IS NULL OR graded_at <= T_freeze`)
- `levels_completed_count`: count `team_level_states` WHERE `completed_at <= T_freeze`
- `last_scoring_elapsed_ms`: `MAX(se.effective_elapsed_ms) FILTER (WHERE se.created_at <= T_freeze AND se.points_delta > 0 AND ...)`
- **Result**: 100% deterministic, zero-drift frozen leaderboard without background snapshot cron jobs!

---

## 5. Event Pause/Resume, Concurrency & Failure Recovery

### 5.1 Event Lifecycle & Pause/Resume State Machine

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> published : Admin Publish (Preflight OK)
    published --> live : Admin Start Event (sets actual_start_at)
    published --> closed : Admin Cancel
    live --> paused : Admin Pause (sets paused_at = now())
    paused --> live : Admin Resume (accumulated_pause_ms += Δ, scheduled_end_at += Δ)
    live --> closed : Admin Close / Expiry (sets actual_end_at)
    paused --> closed : Admin Close (adds final pause Δ, sets actual_end_at)
    closed --> archived : Org Admin Archive
```

### 5.2 Concurrency & Failure Handling Matrix

| Failure / Race Scenario | System Behavior & Recovery Mechanism |
| :--- | :--- |
| **Dual Teammate Simultaneous Submit** | Request 1 acquires `FOR UPDATE` on `team_challenge_states` and commits `attempt #k`. Request 2 blocks cleanly for <50ms, reads updated state, and either evaluates `attempt #k+1`, returns `ALREADY_SOLVED`, or returns `COOLDOWN_ACTIVE`. Zero lost updates. |
| **Participant Network Drop During Submit** | Client retains generated `idempotency_key` for that unsent/unconfirmed submission draft. Clicking "Retry" sends identical `(team_id, challenge_id, idempotency_key, payload)`: if Request 1 actually reached DB and committed before Wi-Fi dropped, RPC returns exact cached response (`idempotentReplay: true`) without consuming another attempt! |
| **Realtime WebSocket Disconnect** | Frontend displays subtle `"Reconnecting live sync..."` badge; on Realtime `SUBSCRIBED` recovery, client immediately runs `rpc_get_server_time`, `rpc_get_team_workspace`, and `rpc_get_leaderboard` to reconcile any missed messages. Fallback 30-second background staleness check when tab is visible. |
| **Admin Accidentally Pauses Event** | Immediate click of Resume adds exact `ΔP` (e.g., 8 seconds) to `accumulated_pause_ms` and extends `scheduled_end_at` by 8 seconds; both actions logged in `audit_logs`. |
| **Admin Discovers Typo in Answer Key Mid-Event** | Admin updates `challenge_answer_configs` via `rpc_admin_upsert_challenge`, then triggers `rpc_admin_regrade_challenge(event_id, challenge_id, reason)`. All prior submissions re-evaluate inside one transaction and emit compensating `score_events` (`submission_regrade`). |
