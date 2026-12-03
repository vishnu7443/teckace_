# 05 — Team Dashboard Specification

**Document ID:** `TEKACE-P3-05`  
**Phase:** Phase 3 — Team Identity & Authentication Portal  

---

## 1. Authoritative Data Sources (`src/features/team/pages/TeamDashboardPage.tsx`)

Every displayed value originates dynamically from PostgreSQL via `rpc_resolve_team_portal_context`:

| Dashboard Field | Database Source | Calculation / Edge Case |
| :--- | :--- | :--- |
| **Team Name & Role** | `teams.name`, `team_members.member_role` | Derived strictly for `auth.uid()` active membership. |
| **Team & Event Status** | `teams.status`, `events.status`, `organizations.name` | Disqualified/withdrawn teams or draft/archived events render restricted state views instead of dashboard metrics. |
| **Available Levels Count** | `levels` (`is_published = true`) | Returns `0` when `events.status = 'published'` (before start); returns dynamic published count once `live`/`paused`/`closed`. |
| **Completed Levels Count** | `team_level_states` (`status = 'completed'`) | Joined to `levels` (`is_published = true`). |
| **Current Progress %** | Derived in SQL | `ROUND((completed / available) * 100, 2)` guarded against division by zero (`0.00` when `available = 0`). |
| **Total Earned Points** | `team_score_snapshots.effective_score` | Reflects trigger-synced ledger total (`score_events`), defaulting to `0.00` if no ledger rows exist. |
| **Remaining Event Time** | `events` (`timer_mode`, `scheduled_end_at`, `paused_at`, `accumulated_pause_ms`, `team_duration_seconds`) + `teams` (`started_at`, `pause_baseline_ms`, `bonus_time_ms`) | Server computes exact remaining ms; `useCountdownClock` ticks locally using arrival offset when `event.status === 'live'` and freezes cleanly on `paused`/`closed`. |
| **Announcements** | `announcements` | Filtered strictly to `all_participants` or `specific_team` (`target_team_id = caller's team`), ordered pinned-first. |

---

## 2. Explicit Scope & Upcoming Placeholders

- **Zero Hardcoded Data**: No fallback demo teams, hardcoded points, or synthetic leaderboard ranks exist.
- **Intentional Phase 4+ Cards**: Interactive challenge solving and live leaderboard views are clearly presented as upcoming Phase 4+ modules.
- **Read-Only Submissions (`/team/submissions`)**: Displays persisted rows returned by `rpc_get_team_submissions_overview` (or a clear empty state + Phase 4 interactive submission notice).
