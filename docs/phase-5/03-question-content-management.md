# 03 — Question & Activity Content Management Workflow

**Document ID:** `TEKACE-P5-03`  
**Phase:** Phase 5 — Universal Activity & Submission Engine

---

## 1. Supported Authoring Paths

1. **Manual Activity & Task Creation (`AdminActivityManager`)**: Event admins configure format, evaluation mode (`auto`, `manual`, `hybrid`), max score, availability, deadlines, allowed file extensions, size caps, resubmission policies, and upload downloadable task resources directly via `rpc_admin_upsert_activity`.
2. **Manual Escape Room / Quiz Questions (`ChallengeBuilderEditor`)**: Admins add/edit individual questions with private answer configs isolated inside `public.challenge_answer_configs` (blocked by `chk_activities_no_secrets` and `chk_challenges_config_no_secrets` on public tables).
3. **Document-Based Task Creation**: Organizers attach reference templates (`.pdf`, `.docx`, `.zip`, datasets) to any activity via private `event_task_assets` storage.
4. **Structured Bulk Import & Optional AI-Assisted Drafting (`AdminImportPanel`)**: Organizers upload JSON, CSV, XLSX, DOCX, or PDF files for preview and optional drafting before explicit confirmation.

---

## 2. Draft Safety & Secret Protection

- `rpc_admin_import_activity_drafts` unconditionally inserts imported activities, levels, and challenges with `is_published = false` and `availability_mode = 'locked'`.
- Client payloads cannot auto-publish bulk imports.
- Every imported batch is audited inside `public.activity_import_batches` (`source_format`, `source_filename`, `ai_assisted`, `total_items`, `warning_count`).
