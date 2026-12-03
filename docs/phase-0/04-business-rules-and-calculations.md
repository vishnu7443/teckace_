# 04 — Business Rules & Dynamic Calculation Specification

**Document ID:** `TEKACE-P0-04`  
**Phase:** Phase 0  
**Principle:** Zero hardcoded values. Every threshold, weight, decay factor, timer limit, progression condition, completion percentage, and rank tie-breaker MUST derive dynamically from persisted DB state and deterministic formulas executed on the trusted backend.

---

## 1. Numeric Precision & Rounding Standard

- **Monetary/Point Storage Type**: `NUMERIC(12, 2)` for aggregates (`team_score_snapshots`), `NUMERIC(10, 2)` for points, bonuses, penalties, and ledger deltas (`score_events`).
- **Intermediate Calculation Precision**: Floating-point ratios (`time_ratio`, `overlap_ratio`, `completion_pct`) are computed in `DOUBLE PRECISION` / high-precision `NUMERIC` and rounded **HALF UP** (`ROUND(val, 2)`) ONLY at final credit/display assignment, preventing cumulative rounding drift.
- **Timestamp Precision**: All duration calculations operate at **millisecond (`bigint`) granularity** derived from `timestamptz` (`EXTRACT(EPOCH FROM interval) * 1000`), ensuring tie-breakers remain deterministic under sub-second concurrent submissions.

---

## 2. Dynamic Event & Team Timer Formulas

### 2.1 Global Event Effective Elapsed Time
Let:
- $T_{\text{start}} = \text{events.actual\_start\_at}$ (null if never started)
- $T_{\text{pause}} = \text{events.paused\_at}$ (non-null iff `events.status = 'paused'`)
- $T_{\text{end}} = \text{events.actual\_end\_at}$ (non-null iff `events.status IN ('closed', 'archived')`)
- $P_{\text{acc}} = \text{events.accumulated\_pause\_ms}$ ($\ge 0$)
- $T_{\text{now}} = \text{PostgreSQL transaction } \text{now()}$

Define the effective evaluation anchor $T_{\text{eff}}$:
$$
T_{\text{eff}} = \begin{cases}
\text{NULL} & \text{if } T_{\text{start}} \text{ IS NULL} \\
T_{\text{pause}} & \text{if } \text{status} = \text{'paused'} \\
T_{\text{end}} & \text{if } \text{status} \in \{\text{'closed'}, \text{'archived'}\} \\
T_{\text{now}} & \text{if } \text{status} = \text{'live'}
\end{cases}
$$

Then **Global Event Elapsed Milliseconds** $E_{\text{global}}$ is:
$$
E_{\text{global}} = \max\!\Big(0,\ \lfloor (T_{\text{eff}} - T_{\text{start}})_{\text{ms}} \rfloor - P_{\text{acc}}\Big)
$$

Define **Total Effective Pause Milliseconds** $P_{\text{total}}$ (used when paused and during transitions):
$$
P_{\text{total}} = \begin{cases}
P_{\text{acc}} + \max(0,\ \lfloor (T_{\text{now}} - T_{\text{pause}})_{\text{ms}} \rfloor) & \text{if } \text{status} = \text{'paused'} \\
P_{\text{acc}} & \text{otherwise}
\end{cases}
$$

> **Pause/Resume Rule (BD-04):** When an admin resumes a paused event, the backend atomically calculates $\Delta P = \lfloor (T_{\text{now}} - T_{\text{pause}})_{\text{ms}} \rfloor$, sets `accumulated_pause_ms = accumulated_pause_ms + ΔP`, clears `paused_at = NULL`, and (if `scheduled_end_at IS NOT NULL`) advances `scheduled_end_at = scheduled_end_at + (ΔP * interval '1 millisecond')`. Thus, `scheduled_end_at` ALWAYS represents the true active deadline when `status = 'live'`.

### 2.2 Global Remaining Time
When `events.status = 'paused'`, remaining time freezes at the exact instant of pause:
$$
R_{\text{global}} = \begin{cases}
\text{NULL} & \text{if } \text{scheduled\_end\_at IS NULL} \\
\max\!\Big(0,\ \lfloor (\text{scheduled\_end\_at} - T_{\text{pause}})_{\text{ms}} \rfloor\Big) & \text{if } \text{status} = \text{'paused'} \\
0 & \text{if } \text{status} \in \{\text{'closed'}, \text{'archived'}\} \\
\max\!\Big(0,\ \lfloor (\text{scheduled\_end\_at} - T_{\text{now}})_{\text{ms}} \rfloor\Big) & \text{if } \text{status} = \text{'live'}
\end{cases}
$$

### 2.3 Per-Team Effective Elapsed & Remaining Time
Used when `timer_mode IN ('per_team_duration', 'hybrid')` (or for challenge `time_decay` relative to team start).  
When a team begins play (`teams.started_at` initialized on first workspace open while event is `live`, or at global start):
- Record `teams.started_at = T_now`
- Record `teams.pause_baseline_ms = events.accumulated_pause_ms` (snapshot of event pauses that occurred *before* this team started).

Then for that team at any moment while event is `live`, `paused`, or `closed`:
$$
P_{\text{team}} = \max(0,\ P_{\text{acc}} - \text{teams.pause\_baseline\_ms})
$$
$$
E_{\text{team}} = \begin{cases}
0 & \text{if } \text{teams.started\_at IS NULL} \\
\max\!\Big(0,\ \lfloor (T_{\text{eff}} - \text{teams.started\_at})_{\text{ms}} \rfloor - P_{\text{team}}\Big) & \text{otherwise}
\end{cases}
$$
*(Notice: Using $T_{\text{eff}}$ excludes active pause duration automatically without subtracting `pause_baseline_ms` double-counted! Proof: when paused, $T_{\text{eff}} = T_{\text{pause}}$ stays frozen while $P_{\text{acc}}$ hasn't incremented yet; on resume, $T_{\text{eff}}$ jumps forward by $\Delta P$ AND $P_{\text{acc}}$ increments by $\Delta P$, leaving $E_{\text{team}}$ continuous to the exact millisecond!)*

Edge case: What if a team starts *while* the event is somehow started later, after a prior pause happened? `teams.pause_baseline_ms` already equals $P_{\text{acc}}$ at their start time, so prior pauses do NOT shrink their elapsed time ($P_{\text{team}} = 0$).

**Team Remaining Time** (when `events.team_duration_seconds IS NOT NULL`):
$$
L_{\text{team}} = (\text{events.team\_duration\_seconds} \times 1000) + \text{teams.bonus\_time\_ms}
$$
$$
R_{\text{team}} = \max(0,\ L_{\text{team}} - E_{\text{team}})
$$

**Authoritative Submission Time Gate (`is_within_time_window`)**:
A submission or hint unlock is permitted if and only if:
1. `events.status = 'live'`
2. If `timer_mode = 'global_window'`: `scheduled_end_at IS NULL OR T_now <= scheduled_end_at`
3. If `timer_mode = 'per_team_duration'`: `team_duration_seconds IS NULL OR R_team > 0`
4. If `timer_mode = 'hybrid'`: BOTH global window AND per-team duration checks pass (`(scheduled_end_at IS NULL OR T_now <= scheduled_end_at) AND (team_duration_seconds IS NULL OR R_team > 0)`).
5. Optional level limit: if `levels.time_limit_seconds IS NOT NULL`, check `team_level_elapsed_ms <= levels.time_limit_seconds * 1000` (computed using the same `level_pause_baseline_ms` formula).

---

## 3. Dynamic Scoring Formulas

### 3.1 Challenge Base Raw Score ($S_{\text{raw}}$)
For a submission on challenge $C$ with `max_points = M` ($\ge 0$), prior wrong/evaluated non-full attempts $w$, and attempt index $a = w + 1$:

#### Case A: `scoring_mode = 'fixed'`
$$
S_{\text{raw}} = \begin{cases}
M & \text{if graded } \text{correct} \\
0 & \text{otherwise}
\end{cases}
$$

#### Case B: `scoring_mode = 'attempt_decay'`
Configured by `scoring_params`:
- `decay_type`: `'linear'` (default) or `'percentage'`
- `decay_value`: numeric $\ge 0$ (points per prior failed attempt, or % per prior failed attempt)
- `min_points`: numeric floor $\ge 0$ ($\le M$, default `0`)

$$
S_{\text{raw}} = \begin{cases}
0 & \text{if not } \text{correct} \\
\max\!\big(\text{min\_points},\ \text{ROUND}(M - w \cdot \text{decay\_value},\ 2)\big) & \text{if } \text{decay\_type} = \text{'linear'} \\
\max\!\big(\text{min\_points},\ \text{ROUND}(M \cdot \max(0,\ 1 - w \cdot \frac{\text{decay\_value}}{100}),\ 2)\big) & \text{if } \text{decay\_type} = \text{'percentage'}
\end{cases}
$$

*Example:* $M=100$, `decay_type='linear'`, `decay_value=15`, `min_points=25`. Solve on Attempt 1 ($w=0$): $100$. Attempt 2 ($w=1$): $85$. Attempt 6 ($w=5$): $\max(25, 25) = 25$.

#### Case C: `scoring_mode = 'time_decay'`
Configured by `scoring_params`:
- `reference_clock`: `'event_elapsed'` (default) or `'level_elapsed'` or `'team_elapsed'`
- `decay_window_seconds`: positive integer $W > 0$ (defaults to event total duration if omitted)
- `min_points`: numeric floor $\ge 0$ ($\le M$, default `0.30 * M` or configured `0`)
- `decay_curve`: `'linear'` (default) or `'step_tiers'`

For `linear`: let $e = \frac{\text{elapsed\_ms}}{1000}$, ratio $u = \min\!\big(1,\ \max(0,\ \frac{e}{W})\big)$:
$$
S_{\text{raw}} = \begin{cases}
0 & \text{if not } \text{correct} \\
\max\!\big(\text{min\_points},\ \text{ROUND}(\text{min\_points} + (M - \text{min\_points}) \cdot (1 - u),\ 2)\big) & \text{if } \text{correct}
\end{cases}
$$
For `step_tiers` (array of `{ within_seconds, multiplier }`, sorted ascending by `within_seconds`): pick first tier where $e \le \text{within\_seconds}$, else fallback multiplier `min_points / M`; $S_{\text{raw}} = \text{ROUND}(M \cdot \text{multiplier},\ 2)$.

#### Case D: `scoring_mode = 'partial_credit'` (primarily `multi_select`, or numeric banded / manual)
For `multi_select`, let:
- $G$ = set of ground-truth correct option IDs ($|G| \ge 1$)
- $P$ = set of participant-selected option IDs ($|P| \ge 0$)
- $N_{\text{total}}$ = total available options in challenge ($N_{\text{total}} \ge |G|$)
- $c = |P \cap G|$ (true positives)
- $f = |P \setminus G|$ (false positives / wrong selections)

Supported configurable `partial_formula` variants in `validation_config`:
1. **`net_accuracy` (Recommended Default — prevents "select-all" gaming!)**:
   $$
   r = \max\!\left(0,\ \frac{c - f}{|G|}\right)
   $$
   *Verify exploit resistance:* If $|G|=2, N_{\text{total}}=4$, and user selects all 4 options: $c=2, f=2 \implies r = \frac{2-2}{2} = 0$! Selecting 1 right and 0 wrong gives $r = 0.50$. Selecting both right and 0 wrong gives $r = 1.00$.
2. **`proportional_penalized`**:
   $$
   r = \max\!\left(0,\ \frac{c}{|G|} - \frac{f}{\max(1,\ N_{\text{total}} - |G|)}\right)
   $$
3. **`all_or_nothing`**:
   $$
   r = \begin{cases} 1 & \text{if } P = G \\ 0 & \text{otherwise} \end{cases}
   $$

Optional attempt decay multiplier $d$ (if configured alongside partial credit): $S_{\text{raw}} = \text{ROUND}(M \cdot r \cdot d,\ 2)$.
- `evaluation_status` becomes:
  - `'correct'` if $r = 1$ (or $S_{\text{raw}} = M$)
  - `'partial'` if $0 < r < 1$
  - `'incorrect'` if $r = 0$

#### Case E: `scoring_mode = 'manual_graded'` (used by `long_form` and manual `code_correction`)
- On submission: `evaluation_status = 'pending_manual'`, `raw_score = 0`, `awarded_delta = 0`.
- When Grader assigns score $g \in [0, M]$ (`CHECK (g >= 0 AND g <= max_points)`):
  - `evaluation_status = 'correct'` if $g = M$, `'partial'` if $0 < g < M$, `'incorrect'` if $g = 0$.
  - `raw_score = ROUND(g, 2)`.

---

### 3.2 Incremental Award Delta Rule (Prevents Duplicate & Partial Double-Counting)
Let $B_{\text{prev}} = \text{team\_challenge\_states.best\_awarded\_points}$ (initialized to `0.00`).
When a submission evaluates to $S_{\text{raw}}$:
$$
\Delta_{\text{award}} = \max\!\big(0,\ S_{\text{raw}} - B_{\text{prev}}\big)
$$
- If $\Delta_{\text{award}} > 0$:
  - Append `score_events` row with `points_delta = +Δ_award` and `source_type = 'challenge_solve'` (if $B_{\text{prev}} = 0$) or `'partial_upgrade'` (if $B_{\text{prev}} > 0$).
  - Update `best_awarded_points = B_prev + Δ_award`.
- If a challenge has `allow_resubmit_after_solve = false` (default) and `status = 'solved'`, subsequent submissions are blocked (`ALREADY_SOLVED`). If `allow_resubmit_after_solve = true` (e.g., improving a partial `multi_select`), teams may retry until `r = 1` OR `attempts_used = attempt_limit`.

### 3.3 Hint Penalty Rules & Zero-Score Clamp Edge Case (BD-03)
When a team unlocks hint $H$ on challenge $C$:
1. Preconditions verified atomically:
   - Challenge $C$ is in an `unlocked` level and `is_published = true`.
   - Hint $H$ belongs to $C$ and `H.is_published = true`.
   - Hint $H$ not already unlocked by team (`team_hint_unlocks` unique check; if same `idempotency_key`, return existing hint cleanly).
   - `team_challenge_states.status != 'solved'` (cannot waste points unlocking hints on already-fully-solved challenges).
   - `team_challenge_states.attempts_used >= H.unlock_after_attempts`.
   - Challenge/level/event elapsed seconds $\ge H.\text{unlock\_after\_seconds}$.
2. Deduction calculation:
   - Let `penalty = H.penalty_points` ($\ge 0$).
   - **Standard Global Ledger Model (`events.hint_penalty_mode = 'global_ledger'`, default)**:
     - Immediately append `score_events` row with `points_delta = -penalty`, `source_type = 'hint_penalty'`.
     - Increment `team_challenge_states.total_hint_penalty += penalty`.
   - **Per-Challenge Cap Model (`events.hint_penalty_mode = 'cap_to_challenge_award'`)**:
     - Hint penalty is recorded on `team_hint_unlocks` and increments `team_challenge_states.total_hint_penalty += penalty`.
     - If `best_awarded_points > 0` already exists (e.g., partial solve), deduct `min(penalty, max(0, best_awarded_points - already_applied_penalty))` immediately into `score_events`. Otherwise, defer deduction until points are awarded on that challenge: net challenge credit is `GREATEST(0, raw_score - total_hint_penalty)` so `SUM(score_events)` ALWAYS remains 100% authoritative without allowing penalties on an unsolved challenge to drag down unrelated challenge points. *Default is `global_ledger` because it discourages free hint-fishing on unsolvable challenges.*
3. **Team Effective Score Aggregation Formula**:
   Let:
   $$
   S_{\text{ledger}}(\text{team}) = \sum_{e \in \text{score\_events}(\text{team})} e.\text{points\_delta}
   $$
   $$
   S_{\text{effective}}(\text{team}) = \begin{cases}
   S_{\text{ledger}}(\text{team}) & \text{if } \text{events.allow\_negative\_team\_score} = \text{true} \\
   \max\!\big(0.00,\ S_{\text{ledger}}(\text{team})\big) & \text{if } \text{events.allow\_negative\_team\_score} = \text{false}
   \end{cases}
   $$
   > **Security Verification:** Because `S_ledger` preserves negative balances (e.g., `-20.00`) while `S_effective` clamps only at readout (`0.00`), a team starting at `0` cannot unlock a `20`-pt hint "for free" and then receive full `+100` instead of net `+80`.

### 3.4 Attempt Limits & Cooldown Rules
Effective limits resolve dynamically with challenge-level override falling back to event default:
- $\text{eff\_attempt\_limit} = \text{COALESCE}(C.\text{attempt\_limit},\ \text{events.default\_attempt\_limit})$ (`NULL` = unlimited)
- $\text{eff\_cooldown\_sec} = \text{COALESCE}(C.\text{cooldown\_seconds},\ \text{events.default\_cooldown\_seconds},\ 0)$

Checks inside `rpc_submit_answer`:
1. If $\text{eff\_attempt\_limit IS NOT NULL}$ AND `attempts_used >= eff_attempt_limit` $\implies$ reject `409 ATTEMPT_LIMIT_REACHED`.
2. If $\text{eff\_cooldown\_sec} > 0$ AND `last_submitted_at IS NOT NULL` AND `T_now < last_submitted_at + (eff_cooldown_sec * interval '1 second')` $\implies$ reject `429 COOLDOWN_ACTIVE` with exact `retry_after_seconds`.
3. Wait: Does a `pending_manual` submission count against `attempts_used`? **Yes** (unless `invalidated` by admin), and if `allow_resubmit_after_solve = false`, a team with `status = 'pending_manual'` cannot spam duplicates unless configured (`max_pending = 1` per challenge while awaiting grading).

---

## 4. Dynamic Level Progression & Completion Rules

### 4.1 Level Completion Predicate
A level $L$ is evaluated for completion for team $T$ at the end of every submission evaluation (or manual grade / admin override) inside the same transaction:
Let $C_{\text{pub}}(L)$ be all challenges in level $L$ with `is_published = true`.
Let `is_challenge_progressed(c)` be:
- `team_challenge_states.status = 'solved'` OR (`c.advance_on_manual_submit = true` AND `team_challenge_states.status = 'pending_manual'`).

Level $L$ becomes `completed` iff ALL of:
- `team_level_states.status = 'unlocked'` (not already completed/locked)
- According to `L.completion_rule`:
  - `'all_required'`: Count of `c IN C_pub(L) WHERE c.is_required = true` is $> 0$ AND every required challenge satisfies `is_challenge_progressed(c)` (edge case: if a level has 0 required challenges, fall back to requiring at least 1 published challenge solved, or all published challenges).
  - `'all_challenges'`: Every $c \in C_{\text{pub}}(L)$ satisfies `is_challenge_progressed(c)` ($|C_{\text{pub}}(L)| > 0$).
  - `'min_required_count'`: Count of progressed challenges in $C_{\text{pub}}(L)$ $\ge L.\text{required\_solve\_count}$.

When Level $L$ transitions `unlocked` -> `completed`:
- Set `team_level_states.status = 'completed'`, `completed_at = T_now`.
- If `L.level_bonus_points > 0` AND `bonus_awarded = false`:
  - Append `score_events` (`source_type = 'level_bonus'`, `source_ref_id = L.id`, `points_delta = +L.level_bonus_points`, `idempotency_key = 'level_bonus:' || L.id`).
  - Set `bonus_awarded = true`.
- Re-evaluate ALL subsequent locked published levels $L'$ in `event_id` (ordered by `sort_order ASC`) for unlock!

### 4.2 Level Unlock Policies (`unlock_policy`)
For each published level $L'$ currently in `locked` state (or lacking a `team_level_states` row):
1. `'immediate'`: Unlocked immediately when event is `live` (and team session active).
2. `'previous_level_completed'`: Unlocked when the immediately preceding published level (`MAX(sort_order) < L'.sort_order`) has `team_level_states.status = 'completed'`. (Edge case: if $L'$ is the first published level, it unlocks immediately!).
3. `'previous_level_min_solves'`: Unlocked when preceding published level has $\ge (\text{unlock\_threshold}->>'\text{min\_solves}')::\text{int}$ solved challenges.
4. `'min_event_score'`: Unlocked when team's `effective_score >= (unlock_threshold->>'min_score')::numeric`.
5. `'scheduled_time'`: Unlocked when `T_now >= (unlock_threshold->>'unlock_at')::timestamptz` (while event is `live`).
6. `'manual_only'`: Unlocked ONLY via admin RPC `rpc_admin_unlock_level`.

### 4.3 Dynamic Completion Percentage Formulas (Zero Hardcoded Counts)
- **Team Challenge Completion %**:
  $$
  \text{challenge\_completion\_pct} = \begin{cases}
  0.00 & \text{if } |C_{\text{pub}}(\text{event})| = 0 \\
  \text{ROUND}\!\left(\frac{|\text{solved\_challenges}(T)|}{|C_{\text{pub}}(\text{event})|} \times 100,\ 2\right) & \text{otherwise}
  \end{cases}
  $$
- **Team Required-Path Completion %** (used for Escape Room progress bar & full event completion):
  Let $C_{\text{req}}(\text{event})$ be published challenges with `is_required = true` inside published levels.
  A team's **Event Completion Timestamp (`teams.completed_at`)** is recorded at the exact moment ALL published levels satisfying the event's escape goal (or all levels with `completion_rule` met) are `completed`, and cleared only if a new required level is added/published or an admin reverts state.
- **Level Progress %**:
  Denominator is dynamic per level according to `completion_rule`:
  - `'min_required_count'` -> `LEAST(required_solve_count, |C_pub(L)|)`
  - `'all_required'` -> `COUNT(c IN C_pub(L) WHERE is_required)`
  - `'all_challenges'` -> `|C_pub(L)|`
  Division by zero is explicitly guarded (`CASE WHEN denom = 0 THEN 0 ELSE ... END`).

---

## 5. Deterministic Leaderboard Tie-Breaking Specification

Default `events.tie_breaker_config` (configurable ordered array):
```json
[
  { "field": "effective_score", "direction": "desc" },
  { "field": "solved_count", "direction": "desc" },
  { "field": "last_scoring_elapsed_ms", "direction": "asc", "nulls": "last" },
  { "field": "wrong_attempts_count", "direction": "asc" },
  { "field": "hints_used_count", "direction": "asc" }
]
```

**Tie-Breaker Semantics & Edge Cases:**
1. **`last_scoring_elapsed_ms`**: Captures the effective competition elapsed milliseconds at the time of the team's most recent *net-positive scoring achievement* (challenge solve, partial upgrade, level bonus, or positive manual/regrade award). A wrong attempt or hint penalty does NOT grant a faster tie-break timestamp; wait — what if a team has `0` points? Then `last_scoring_elapsed_ms` is `NULL` (`NULLS LAST`), so two 0-point teams tie evenly rather than favoring whoever registered earlier!
2. **Competition Rank vs Display Order**:
   - Rank uses SQL `RANK() OVER (ORDER BY <configured tie-breakers>)`. Two teams identical on ALL configured tie-breakers share the exact same competition rank (e.g., both Rank `1` before game starts, or tied Rank `3`).
   - Secondary display sort appends `teams.created_at ASC, teams.id ASC` purely to keep UI row ordering deterministic across page refreshes without altering the displayed `rank` integer.
3. **Disqualified Teams (`teams.status = 'disqualified'`)**:
   - Excluded from active competition ranking (`rank = NULL`) and displayed either hidden from public view or pinned at bottom under a `"Disqualified"` badge in Admin view (configurable via `events.show_disqualified_on_board`, default `false`).
