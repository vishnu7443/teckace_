# 06 — Versioned Submission Engine

**Document ID:** `TEKACE-P5-06`  
**Phase:** Phase 5 — Universal Activity & Submission Engine

---

## 1. Concurrency & Integrity Model

- **`public.team_activity_states`**: Concurrency mutex row locked via `SELECT ... FOR UPDATE` inside `rpc_save_or_submit_activity`. Concurrent submissions serialize cleanly inside PostgreSQL transactions.
- **`public.activity_submissions`**: Immutable historical versions linked via `UNIQUE (team_id, activity_id, version_number)` and `UNIQUE (team_id, activity_id, idempotency_key)`. Previous versions flip `is_latest = false` while retaining full files, payloads, and evaluation state.

---

## 2. Submission Status Transitions & Policies

Supported `activity_submission_status` states:
`not_started` -> `in_progress` (Draft) -> `submitted` -> `under_review` -> `evaluated` / `accepted` / `rejected` / `revision_requested`.

- **Identity Derivation**: `team_id` is ALWAYS resolved from `auth.uid()` via `public.my_active_team_id(p_event_id)` inside `SECURITY DEFINER` RPCs; client-supplied team identifiers are neither requested nor accepted.
- **Resubmission Policies**: If `allow_resubmission = false`, once any finalized (`status <> 'in_progress'`) submission exists and status is not `revision_requested`, duplicate submissions reject atomically with `DUPLICATE_SUBMISSION_NOT_ALLOWED`. `max_submissions` caps total finalized attempts.
- **Attachment & Link Validation**: Attached `file_ids` are verified against `public.storage_objects` (`team_id = caller team`, `activity_id = activity`, `upload_status = 'verified'`); external links must match `^https://`.
