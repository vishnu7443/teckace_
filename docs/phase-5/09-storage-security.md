# Phase 5 — Private Storage & File Security Architecture

## 1. Security Model & Storage Boundaries

TEKACE Event Engine implements a strict private-storage architecture under `data/storage/` indexed by `public.storage_objects` (`supabase/migrations/20261129001200_phase5_universal_activity_and_scoring.sql`).

Two private storage buckets are enforced via `public.storage_bucket_kind`:

1. **`event_task_assets`** (`event_task_assets/{eventId}/{activityId|"general"}/{uuid}.{ext}`):
   - Write access: Strictly `event_admin` via `rpc_storage_register_object`.
   - Read access: Event staff (`event_admin`, `grader`, `proctor`, `viewer`) OR active authenticated teams enrolled in the same event **only when** `activity_id IS NULL` or the referenced activity has `is_published = true`.
2. **`team_submissions`** (`team_submissions/{eventId}/{activityId|"general"}/{teamId}/{uuid}.{ext}`):
   - Write access: Active authenticated team members only during `events.status = 'live'`, and never for `disqualified` or `withdrawn` teams. Target activity must be published.
   - Read access: Owning team (`team_id = public.my_active_team_id(event_id)`) and event staff (`event_admin`, `grader`, `proctor`, `viewer`). Teams can **never** list, read, attach, or download another team's files or another event's files.

## 2. Server-Generated Keys, Path Confinement & Filename Sanitization

- Client-supplied paths are never trusted (`server/fileSecurity.ts`):
  - `sanitizeOriginalFilename()` strips directory separators, coerces unsafe characters to `_`, collapses consecutive dots, and limits display filenames to 120 characters.
  - `buildServerStoragePath()` generates UUID filenames scoped strictly to `{bucketKind}/{eventId}/{activityId}/{teamId}/{uuid}.{extension}`.
  - Database `CHECK` constraint on `storage_objects` (`storage_path !~ '(\.\.|^/|\\)'`) and server `assertConfinedPath()` using `path.resolve()` + prefix confinement block path traversal.

## 3. Binary Magic-Byte Verification & Allowlist

Every uploaded stream passes through `readBinaryStream()` (26 MB hard ceiling before disk write) and `validateUploadedFileBinary()` (`server/fileSecurity.ts`):

- **Allowed extensions** (`EXTENSION_MIME_ALLOWLIST`): `pdf`, `docx`, `xlsx`, `pptx`, `ppt`, `zip`, `png`, `jpg`, `jpeg`, `webp`, `mp4`, `webm`, `csv`, `json`, `txt`, `md`, `py`, `js`, `ts`, `c`, `cpp`, `java`.
- **Blocked executable signatures** (`hasExecutableMagic`): PE/MZ (`0x4D 0x5A`), ELF (`0x7F E L F`), and Mach-O headers are rejected with `MIME_SPOOFING_DETECTED`, along with executable declared MIME headers (`/x-msdownload|x-dosexec|x-sh|x-elf/i`).
- **Format-specific verification**:
  - `.pdf` requires `%PDF-`.
  - `.png`, `.jpg`/`.jpeg`, `.webp` require exact image magic headers (`89 50 4E 47 0D 0A 1A 0A`, `FF D8 FF`, `RIFF....WEBP`).
  - `.zip`, `.docx`, `.xlsx`, `.pptx` require ZIP local header (`50 4B 03 04`); `.ppt` requires OLE header (`D0 CF 11 E0`).
  - `.mp4` requires `ftyp` header at bytes 4–8; `.webm` requires EBML header (`1A 45 DF A3`).
  - Text/source extensions (`csv`, `json`, `txt`, `md`, `py`, `js`, `ts`, `c`, `cpp`, `java`) reject NUL bytes and disallowed binary control characters (`0x00`–`0x08`, `0x0E`–`0x1F`) via `isSafeTextPayload()`.
- Computes lowercase SHA-256 checksum (`sha256_hex`) before database registration.
- If `rpc_storage_register_object` rejects an upload (e.g. unpublished activity, disallowed extension for that activity, quota exceeded), `handleStorageUpload()` deletes the temporary file from disk in its `catch` block (`unlinkSync`) so no orphaned binary remains.

## 4. Size Limits & Quotas Enforced Server-Side

- **Per-stream stream cap**: 26 MB (`MAX_BINARY_UPLOAD_BYTES` in `server/storageHandler.ts`).
- **Per-activity file size limit**: Enforced inside `rpc_storage_register_object` from `submission_config.maxFileSizeMb` (default **25 MB**).
- **Per-team quota**: **100 MB** aggregate active storage per team per event (`QUOTA_EXCEEDED`).
- **Per-event quota**: **500 MB** aggregate active storage per event (`QUOTA_EXCEEDED`).
- **Retention**: `retention_expires_at` initialized to `now() + interval '180 days'`, audited on every state change (`trg_audit_storage_objects`).

## 5. Short-Lived Signed Downloads & Safe Deletion

1. Client calls `POST /api/storage/signed-url` -> executes `public.rpc_storage_authorize_download(fileId)`.
2. Server generates a **120-second** HMAC-SHA256 URL scoped to `(fileId, userId, expiresEpochSec)` verified with `crypto.timingSafeEqual` (`/api/storage/download/:fileId`). Signed URLs cannot be replayed by another authenticated user or after expiry (`410 Gone`).
3. Before streaming bytes, `handleSignedStorageDownload` re-runs `rpc_storage_authorize_download` inside the caller's Postgres role so mid-session team disqualification or file soft-deletion immediately revokes download access.
4. Response headers enforce `Content-Disposition: attachment; filename="..."`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store` to prevent inline browser script execution.
5. `rpc_storage_soft_delete_object` blocks students from deleting files referenced by finalized (`status <> 'in_progress'`) `activity_submissions` (`IMMUTABLE_SUBMISSION_FILE`).

## 6. Known Limitations (Operational Disclosure)

- **Antivirus / Malware Scanning**: Phase 5 enforces extension allowlists, magic-byte inspection, executable-header rejection, control-byte scanning, and SHA-256 hashing, **but does not yet integrate an external AV daemon (e.g., ClamAV)** to scan inside arbitrary ZIP/OOXML or document macros. Operational deployments accepting public submissions at scale should integrate asynchronous AV quarantine before admin download.
