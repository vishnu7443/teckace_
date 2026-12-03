# 02 — Schema, Relationships & Integrity Constraints

**Document ID:** `TEKACE-P2-02`  
**Phase:** Phase 2 — Database Architecture & Security Foundation  

---

## 1. Multi-Event Tenant Isolation via Composite Foreign Keys

To guarantee at the PostgreSQL storage engine level that cross-event corruption is physically impossible (even by trusted backend code):
- `teams`, `levels`, `challenges`, and `hints` expose composite unique keys `UNIQUE (id, event_id)`.
- Child tables (`team_secrets`, `team_members`, `challenges`, `challenge_answer_configs`, `hints`, `hint_contents`, `team_level_states`, `team_challenge_states`, `team_hint_unlocks`, `submissions`, `score_events`, `team_score_snapshots`, `announcements`) enforce composite foreign keys `(parent_id, event_id) REFERENCES parent(id, event_id)`.
- **Result**: A submission, challenge, or membership row cannot link a level/team/challenge from Event A to Event B (`SQLSTATE 23503`).

---

## 2. Key Structural & Integrity Constraints

| Table | Constraint / Trigger | Guarantee |
| :--- | :--- | :--- |
| `organizations` | `UNIQUE (slug)`, `slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'` | Clean URL-safe association slugs. |
| `organization_members` | `UNIQUE (organization_id, user_id)` | One explicit role per user per organization. |
| `events` | `UNIQUE (organization_id, slug)`, `chk_events_paused_at_invariant`, `chk_events_timer_duration`, `trg_events_state_transition`, `trg_events_prevent_org_reassignment` | Enforces valid event lifecycle transitions, `paused_at` parity, timer requirements, and immutable owning organization. |
| `teams` | `normalized_name` generated column + `UNIQUE (event_id, normalized_name)`, `chk_teams_disqualified_reason` | Case-insensitive whitespace-collapsed team name uniqueness per event; mandatory disqualification reason. |
| `team_members` | Partial index `uq_team_members_active_per_event ON (event_id, user_id) WHERE status = 'active'`, `chk_team_members_removed_at` | User can belong to at most one active team per event while remaining free to join teams in other events or rejoin after removal. |
| `levels` | `UNIQUE (event_id, sort_order) DEFERRABLE INITIALLY DEFERRED`, `UNIQUE (event_id, code)`, `trg_levels_prevent_delete_with_submissions` | Safe multi-row reordering inside transactions; blocks deleting levels once submissions exist. |
| `challenges` | `UNIQUE (level_id, sort_order) DEFERRABLE INITIALLY DEFERRED`, `chk_challenges_no_answer_leak`, `chk_challenges_long_form_manual`, `chk_challenges_options_array` | Prevents `"is_correct"` keys inside participant-visible `options_json`; enforces `long_form -> manual`. |
| `submissions` | `UNIQUE (team_id, challenge_id, idempotency_key)`, `UNIQUE (team_id, challenge_id, attempt_number)`, `chk_submissions_payload_size` (`<= 32768` bytes) | Prevents duplicate retry attempts, race duplicate attempt numbers, and oversized JSON payloads. |
| `score_events` | `UNIQUE (event_id, team_id, source_type, idempotency_key)`, `trg_score_events_immutable` (`BEFORE UPDATE OR DELETE`), `trg_score_events_sync_snapshot` | Append-only ledger guaranteeing zero duplicate awards and real-time snapshot consistency. |
| `audit_logs` | `trg_audit_logs_immutable` (`BEFORE UPDATE OR DELETE`) | Tamper-resistant administrative and security audit trail. |
