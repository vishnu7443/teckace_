# 05 — Dynamic Level Progression

**Document ID:** `TEKACE-P4-05`  
**Phase:** Phase 4 — Dynamic Challenge Engine  
**Source:** `fn_sync_team_level_progression` in `supabase/migrations/20261129001000_phase4_challenge_engine.sql`

---

## 1. Database-Driven Progression Rules

All progression state resides in `public.levels`, `public.team_level_states`, and `public.team_challenge_states`. Neither the number of levels nor level 1's identifier is assumed or hardcoded.

Supported `levels.unlock_policy` strategies evaluated server-side in sorted `sort_order ASC` sequence:

| `unlock_policy` | Evaluation Rule Inside `fn_sync_team_level_progression` |
| :--- | :--- |
| `immediate` | Unlocked automatically when event status transitions to `live` (supports event-wide / independent room availability). |
| `previous_level_completed` | Unlocks first published level (`prev_level_id IS NULL`) or checks that the previous published level (or optional `unlockThreshold.requiredLevelIds[]` DAG prerequisites) is `'completed'`. |
| `previous_level_min_solves` | Checks that solved challenge count on the previous or `prerequisiteLevelId` level meets `unlockThreshold.minSolves`. |
| `min_event_score` | Unlocks once team snapshot `effective_score >= unlockThreshold.minScore`. |
| `scheduled_time` | Unlocks automatically once server `now() >= unlockThreshold.unlockAt`. |
| `manual_only` | Remains `'locked'` unless explicitly overridden by admin policy. |

Events configured with `events.progression_mode = 'free'` automatically open all published levels except those explicitly restricted by `'manual_only'` or `'scheduled_time'`.

---

## 2. Dynamic Level Completion Evaluation

Completion checks run immediately inside `rpc_validate_challenge_response` and `rpc_get_team_levels` according to `levels.completion_rule`:

- **`all_required`**: Completed when every published required challenge in the level is `'solved'` (or `'pending_manual_review'` if `advance_on_manual_submit = true`).
- **`all_challenges`**: Completed when every published challenge in the level satisfies completion.
- **`min_required_count`**: Completed when solved count reaches `GREATEST(1, COALESCE(required_solve_count, 1))`.

Fixed-point cascading inside `fn_sync_team_level_progression` unlocks downstream levels immediately upon completion and returns `newlyUnlockedLevelIds` to the participant UI.
