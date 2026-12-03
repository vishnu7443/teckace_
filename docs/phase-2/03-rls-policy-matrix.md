# 03 — Row Level Security (RLS) Policy Matrix

**Document ID:** `TEKACE-P2-03`  
**Phase:** Phase 2 — Database Architecture & Security Foundation  

Every table in `public` enables RLS (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`). Base privileges are stripped via `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;` and selectively re-granted only where RLS policies require client access.

---

## 1. Access & Policy Matrix Across All 23 Tables

| Table | `anon` | Participant (`authenticated`) | `event_staff` (`grader`/`proctor`/`viewer`) | `event_admin` / `org_admin` | Direct Writes (`INSERT`/`UPDATE`/`DELETE`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `profiles` | Denied | `SELECT` own & active teammates; `UPDATE (display_name)` own row only | `SELECT` event participants & own row | `SELECT` event participants/staff | `UPDATE (display_name)` on `id = auth.uid()` ONLY; `is_platform_superadmin` column revoked + trigger-guarded |
| `organizations` | `SELECT` active orgs with `public_listed` non-draft events | Same as `anon` + orgs where member | Same | `SELECT`/`UPDATE` (`org_owner`) | `INSERT`: `platform_superadmin` only; `UPDATE`: `org_owner` only |
| `organization_members` | Denied | `SELECT` own rows | `SELECT` own rows | `SELECT` (`org_admin`); `INSERT`/`UPDATE`/`DELETE` (`org_owner`) | Strictly `org_owner` / `platform_superadmin` |
| `events` | `SELECT` `public_listed` AND `status <> 'draft'` | Same + events where active team member | `SELECT` assigned event | Full CRUD within scoped org (`INSERT` requires `status = 'draft'`) | `org_admin` (`INSERT`/`DELETE` draft); `event_admin` (`UPDATE` non-org columns) |
| `event_staff` | Denied | `SELECT` own rows (if any) | `SELECT` own rows | Full CRUD for scoped `event_id` | `event_admin` / `org_admin` only |
| `event_leaderboard_signals` | `SELECT` if `can_read_event_leaderboard` | Same | Same | `SELECT` | Revoked from clients (trigger/RPC only) |
| `teams` | Denied | `SELECT` own active team (`id = my_active_team_id(event_id)`) | `SELECT` scoped event teams | Full CRUD scoped to `event_id` | `event_admin` / `org_admin` via RLS (participant self-join via Phase 3 RPCs) |
| `team_secrets` | **REVOKED** | **REVOKED** | **REVOKED** | **REVOKED** | Backend/RPC/Edge Function (`service_role`) only |
| `team_members` | Denied | `SELECT` active teammates in same team | `SELECT` scoped event rosters | Full CRUD scoped to `event_id` | `event_admin` / `org_admin` via RLS (participant roster via Phase 3 RPCs) |
| `team_join_attempts` | **REVOKED** | **REVOKED** | **REVOKED** | **REVOKED** | Backend/RPC only |
| `levels` | Denied | `SELECT` `is_published = true` in active team's `live`/`paused`/`closed` event | `SELECT` scoped event | Full CRUD scoped to `event_id` | `event_admin` / `org_admin` only |
| `challenges` | Denied | `SELECT` `is_published = true` in **unlocked** level of active non-DQ team (`live`/`paused`/`closed`) | `SELECT` scoped event | Full CRUD scoped to `event_id` | `event_admin` / `org_admin` only |
| `challenge_answer_configs` | **REVOKED** | **REVOKED** | **REVOKED** | **REVOKED** (accessed in Phase 3 via privileged RPC) | Backend/RPC only |
| `hints` | Denied | `SELECT` `is_published = true` ONLY when parent challenge `is_published = true` AND level unlocked | `SELECT` scoped event | Full CRUD scoped to `event_id` | `event_admin` / `org_admin` only |
| `hint_contents` | Denied | `SELECT` ONLY when `team_hint_unlocks` exists for caller's active team | `grader`: `SELECT`; `proctor`/`viewer`: Denied | Full CRUD scoped to `event_id` | `event_admin` / `org_admin` only |
| `team_level_states` | Denied | `SELECT` own team | `SELECT` scoped event | `SELECT` scoped event | Revoked from clients (Phase 3 RPCs) |
| `team_challenge_states` | Denied | `SELECT` own team | `SELECT` scoped event | `SELECT` scoped event | Revoked from clients (Phase 3 RPCs) |
| `team_hint_unlocks` | Denied | `SELECT` own team | `SELECT` scoped event | `SELECT` scoped event | Revoked from clients (Phase 3 RPCs) |
| `submissions` | Denied | `SELECT` own team | `SELECT` scoped event | `SELECT` scoped event | Revoked from clients (Phase 3 RPCs) |
| `score_events` | Denied | `SELECT` own team | `SELECT` scoped event | `SELECT` scoped event | Revoked from clients + immutable trigger |
| `team_score_snapshots` | Denied | `SELECT` own team | `SELECT` scoped event | `SELECT` scoped event | Revoked from clients (trigger-synced) |
| `announcements` | Denied | `SELECT` `all_participants` or own `specific_team` | `SELECT` scoped event | Full CRUD scoped to `event_id` | `event_admin` / `org_admin` only |
| `audit_logs` | Denied | Denied | Denied | `SELECT` scoped `event_admin` / `org_admin` | Revoked from clients + immutable trigger |
