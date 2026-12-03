# 11 — Phase 5 Independent QA & Security Audit Report

**Document ID:** `TEKACE-P5-11`  
**Phase:** Phase 5 — Universal Activity & Submission Engine

---

## 1. Architecture & Security Checklist

| Control Area | Verification Outcome | Evidence |
| --- | --- | --- |
| Universal multi-format activities (`activities`) | Verified | `20261129001200`, `src/features/activity-engine/registry.tsx` (7 formats + `UnsupportedActivityRenderer`) |
| Team identity derived strictly in DB | Verified | All student RPCs resolve team via `public.my_active_team_id(p_event_id)` from `auth.uid()` |
| Private storage & magic-byte spoof blocking | Verified | `server/fileSecurity.ts`, `server/storageHandler.ts`, `phase5-backend-security.test.ts` (blocks PE/MZ spoofed `.pdf`, size limit > 1 MB, path traversal) |
| Signed downloads (120s TTL + live re-auth) | Verified | `handleSignedStorageDownload` validates HMAC + re-runs `rpc_storage_authorize_download`; returns `410` after expiry |
| Concurrency mutex & versioned submissions | Verified | Parallel submit calls serialize on `team_activity_states FOR UPDATE`; single-submit rejects 2nd (`400`); resubmissions preserve version history |
| Controlled result release | Verified | `rpc_get_team_activity_detail` masks marks & reviewer comments until `is_result_released = true` |
| Incremental delta scoring ledger | Verified | Re-grading from 70 -> 95 appends `+25` (`activity_upgrade`) to `score_events`; syncs `team_score_snapshots` |
| Multi-format bulk import draft guarantee | Verified | `rpc_admin_import_activity_drafts` forces `is_published = false`; verified invisible to students in `rpc_get_team_activities` |
| Zero untrusted code execution | Verified | `coding_activity` persists payloads passively (`sandboxExecuted: false`) |
| Privilege & cross-event / cross-team isolation | Verified | Student cannot access unpublished activity (`ACTIVITY_UNPUBLISHED`), create activities (`403`), grade submissions (`403`), sign/attach Team A files (`403`), or query Event B |

---

## 2. Explicit Scope & Operational Boundaries

1. **Antivirus Scanning**: Magic-byte headers, executable header rejection, extension allowlists, byte size caps, and team/event quotas (`100 MB` / `500 MB`) are enforced. Deep AV scanning (e.g., ClamAV) is not bundled and must be integrated externally prior to internet-wide public untrusted file intake.
2. **Code Execution Sandbox**: Coding submissions are stored securely for manual or hybrid rubric grading without executing submitted code on the Node API host or PostgreSQL container.
3. **Optional AI Draft Parsing**: Disabled safely unless server `GEMINI_API_KEY` is configured (`aiDraftHelper.ts`); always produces `is_published = false` drafts marked unverified.
4. **Phase 6 Not Started**: Dedicated spectator leaderboard telemetry, broadcast ticker, and live command-center controls remain scoped to Phase 6.
