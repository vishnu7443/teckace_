# 08 — Authoritative Scoring & Ledger Integration

**Document ID:** `TEKACE-P5-08`  
**Phase:** Phase 5 — Universal Activity & Submission Engine

---

## 1. Single Source of Truth (`public.score_events` & `public.team_score_snapshots`)

Phase 5 unifies both Challenge Engine and Universal Activity Engine scoring into the append-only `public.score_events` ledger (`supabase/migrations/20261129001200_phase5_universal_activity_and_scoring.sql`):

- `score_source_type` enum includes:
  - Challenges: `challenge_solve`, `partial_upgrade`, `level_bonus`, `hint_penalty`, `submission_regrade`.
  - Universal Activities (Phase 5): `activity_solve`, `activity_upgrade`, `activity_regrade`.
  - Admin Adjustments: `manual_adjustment`.
- Trigger `tg_sync_score_snapshot` maintains `raw_ledger_sum`, `effective_score` (respecting `events.allow_negative_team_score`), and tie-breaker timestamps (`last_scoring_at`, `last_scoring_elapsed_ms` updated strictly on positive achievement deltas).
- `fn_refresh_team_snapshot_metrics` counts both solved challenges (`team_challenge_states.status = 'solved'`) and positively evaluated activities (`team_activity_states.current_status IN ('accepted', 'evaluated') AND best_awarded_points > 0`) into `solved_count`.

---

## 2. Deterministic Challenge & Activity Scoring Formulas

`public.fn_compute_challenge_raw_score` implements the Phase 0 scoring formulas server-side:

1. **`fixed`**: `ROUND(max_points, 2)` on solve.
2. **`attempt_decay`**: Deducts `decayValue` linearly or by percentage per prior wrong/partial attempt (`attempts`), clamped by `minPoints`.
3. **`time_decay`**: Supports `event_elapsed`, `level_elapsed`, and `team_elapsed` pause-adjusted clocks with linear window decay or ordered `stepTiers` multipliers clamped by `minPoints`.
4. **`partial_credit`** (`multi_select` / `partial`): Supports `net_accuracy`, `proportional_penalized`, and `all_or_nothing` ratio calculations clamped to `[0, 1]`.
5. **Hint Penalties (`rpc_unlock_challenge_hint`)**: Supports both `global_ledger` (immediate negative `hint_penalty` row on unlock) and `cap_to_challenge_award` (accumulated on `team_challenge_states.total_hint_penalty` and deducted up to earned points).
6. **Level Bonuses (`fn_sync_team_level_progression`)**: Credits `levels.level_bonus_points` once via idempotent `level_bonus:{level_id}` keys upon level completion.

---

## 3. Incremental Delta & Re-Evaluation Safety

- Both `rpc_validate_challenge_response`, `rpc_admin_grade_challenge_submission`, and `rpc_admin_evaluate_activity_submission` lock the per-team state row (`FOR UPDATE`), compute `v_new_best = MAX(awarded_score)` across valid submissions, and insert ONLY `delta = v_new_best - prior_best_awarded_points` into `score_events`.
- Resubmitting an activity and improving from `70` to `95` credits strictly `+25` (`activity_upgrade`), preventing duplicate full-score farming. Regrades that reduce points append negative `submission_regrade` or `activity_regrade` deltas without deleting historical rows.
- Manual adjustments via `rpc_admin_adjust_team_score` strictly require `event_admin`, a non-zero delta, a `>= 3` character audit reason, and an idempotency key, writing both `score_events` and `audit_logs`.
