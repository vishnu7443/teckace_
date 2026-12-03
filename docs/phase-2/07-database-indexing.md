# 07 — Database Indexing & Performance Strategy

**Document ID:** `TEKACE-P2-07`  
**Phase:** Phase 2 — Database Architecture & Security Foundation  

Every index implemented in migrations `000200`–`000500` directly serves an authorization lookup, uniqueness invariant, or high-frequency query pattern without redundant single-column index bloat.

---

## 1. Index Inventory & Rationale

| Index Name | Table | Definition | Query Pattern / Invariant Served |
| :--- | :--- | :--- | :--- |
| `idx_org_members_user_id` | `organization_members` | `(user_id)` | Fast `is_org_admin` / `has_event_role` lookups per `auth.uid()`. |
| `idx_events_org_status` | `events` | `(organization_id, status)` | Org admin dashboard event listing filtered by lifecycle state. |
| `idx_events_public_listed` | `events` | `(visibility, status) WHERE visibility = 'public_listed'` | Partial index for public event directory (`/` and `/events`). |
| `idx_event_staff_user` | `event_staff` | `(user_id, event_id)` | Fast `has_event_role(event_id, roles)` evaluation inside RLS policies. |
| `idx_teams_event_status` | `teams` | `(event_id, status)` | Admin team roster filtering and active competition counts. |
| `uq_team_members_active_per_event` | `team_members` | `UNIQUE (event_id, user_id) WHERE status = 'active'` | Enforces max 1 active team per user per event while preserving removal history. |
| `idx_team_members_team_active` | `team_members` | `(team_id) WHERE status = 'active'` | Fast roster display and team size checks (`max_team_size`). |
| `idx_team_members_user_active` | `team_members` | `(user_id, event_id) WHERE status = 'active'` | Powers `my_active_team_id(event_id)` in <1ms across RLS checks. |
| `idx_join_attempts_user_time` | `team_join_attempts` | `(user_id, event_id, attempted_at DESC)` | Sliding 5-minute join-code brute-force throttling lookup. |
| `idx_levels_event_published_order` | `levels` | `(event_id, is_published, sort_order)` | Ordered workspace rendering for published event levels. |
| `idx_challenges_event_level_order` | `challenges` | `(event_id, level_id, is_published, sort_order)` | Ordered published challenge retrieval per unlocked level. |
| `idx_hints_challenge_order` | `hints` | `(challenge_id, is_published, sort_order)` | Ordered hint list per challenge. |
| `idx_tls_event_team` | `team_level_states` | `(event_id, team_id, status)` | Level unlock & completion evaluation per team. |
| `idx_tcs_event_team` | `team_challenge_states` | `(event_id, team_id, status)` | Challenge attempt/solve status aggregation per team. |
| `idx_thu_event_team` | `team_hint_unlocks` | `(event_id, team_id)` | Unlocked hint hydration and `hint_contents` RLS check. |
| `idx_submissions_event_pending` | `submissions` | `(event_id, evaluation_status, submitted_at) WHERE evaluation_status = 'pending_manual'` | Partial index isolating grader manual review queue without scanning auto-graded history. |
| `idx_submissions_team_challenge` | `submissions` | `(team_id, challenge_id, attempt_number DESC)` | Recent team attempt history and cooldown checks. |
| `idx_submissions_event_submitted_at` | `submissions` | `(event_id, submitted_at DESC)` | Admin live submission stream ordered newest-first. |
| `idx_score_events_event_team_time` | `score_events` | `(event_id, team_id, created_at)` | Ledger summation and frozen leaderboard reconstruction (`<= leaderboard_freeze_at`). |
| `idx_snapshots_leaderboard` | `team_score_snapshots` | `(event_id, effective_score DESC, solved_count DESC, last_scoring_elapsed_ms ASC NULLS LAST, wrong_attempts_count ASC, hints_used_count ASC)` | Pre-sorted index matching default competition tie-breaker rank query (`NFR-PERF-02`). |
| `idx_announcements_event_time` | `announcements` | `(event_id, is_pinned DESC, published_at DESC)` | Pinned-first live announcement feed. |
| `idx_audit_event_time`, `idx_audit_org_time`, `idx_audit_actor_time` | `audit_logs` | `(event_id, created_at DESC)`, `(organization_id, created_at DESC)`, `(actor_user_id, created_at DESC)` | Scoped admin audit log inspection filters. |
