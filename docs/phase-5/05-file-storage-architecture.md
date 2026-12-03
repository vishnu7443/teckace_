# 05 — File Storage Architecture

**Document ID:** `TEKACE-P5-05`  
**Phase:** Phase 5 — Universal Activity & Submission Engine

---

## 1. Private Bucket Topology

Because the runtime operates on our standalone Node + PostgreSQL backend (`server/`), storage persists privately under `data/storage/` indexed authoritatively inside `public.storage_objects` (structured identically to private Supabase Storage bucket separation):

1. **`event_task_assets`** (Admin Task Files): Task briefs (`.pdf`, `.docx`), datasets (`.csv`, `.json`), images (`.png`, `.jpg`, `.jpeg`, `.webp`), slide templates (`.ppt`, `.pptx`), starter code/archives (`.zip`, source files). `team_id` MUST be `NULL`. Upload restricted strictly to `event_admin`.
2. **`team_submissions`** (Team Deliverables): Completed PDFs, DOCX reports, PPTX decks, source archives (`.zip`, `.py`, `.ts`, `.cpp`, `.c`, `.java`), images, and videos (`.mp4`, `.webm`). `team_id` MUST match server-derived `my_active_team_id(event_id)`.

---

## 2. Lifecycle & Retention Controls

- Physical uploads flow through `POST /api/storage/upload` -> binary magic validation (`server/fileSecurity.ts`) -> private UUID disk write (`buildServerStoragePath`) -> atomic PostgreSQL `rpc_storage_register_object` (quota + ownership + activity extension checks).
- If PostgreSQL rejects the upload (wrong team, disqualified team, file limit, quota), the physical file is unlinked immediately.
- `rpc_storage_soft_delete_object` prevents deleting files already attached to finalized team submissions and marks removed drafts `retention_status = 'deleted'`. Default `retention_expires_at` is set to `180 days`.
- **Quotas**: 100 MB active cumulative cap per team per event; 500 MB active cap per event; per-activity `maxFileSizeMb` (26 MB HTTP transport ceiling).
