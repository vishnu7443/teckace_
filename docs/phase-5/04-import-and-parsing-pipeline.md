# 04 — Bulk Import & Document Parsing Pipeline

**Document ID:** `TEKACE-P5-04`  
**Phase:** Phase 5 — Universal Activity & Submission Engine

---

## 1. Server-Side Parsing Implementation (`server/importParser.ts`)

Authorised `event_admin` users upload source files to `POST /api/admin/import/parse?eventId=...` (max 10 MB, validated binary headers via `validateUploadedFileBinary`):

| Format | Parser Implementation | Extraction Capabilities | Known Limitations |
| :--- | :--- | :--- | :--- |
| **JSON** | Strict `JSON.parse` schema mapper | Extracts `activityTitle`, `activityType`, `questions[]`, options, and answer configs | Requires UTF-8 JSON payload |
| **CSV** | RFC-4180 compliant state-machine CSV parser | Maps `title`, `type`, `prompt`, `options` (`\|` or `;` delimited), `answer`, `points`, `instructions` | Assumes first row contains column headers |
| **XLSX** | Pure Node OOXML ZIP reader (`node:zlib.inflateRawSync`) + XML parser | Reads `xl/sharedStrings.xml` and `xl/worksheets/sheet1.xml` into tabular question drafts | Parses first worksheet (`sheet1.xml`); complex formulas/macros ignored safely |
| **DOCX** | Pure Node OOXML ZIP reader + XML paragraph extractor | Reads `word/document.xml` `<w:t>` runs, splits `Q1.`/`1.` boundaries, `A)` options, `Answer:` markers | Nested tables/embedded drawings ignored cleanly |
| **PDF** | `BT...ET` operator & `FlateDecode` (`node:zlib.inflateSync`) text parser | Extracts literal `(text) Tj` / `TJ` text blocks into draft tasks or numbered questions | Scanned/image-only PDFs or non-standard font encodings yield empty text with explicit warning |

---

## 2. Optional AI Drafting Helper (`server/aiDraftHelper.ts`)

- Exposed cleanly at `GET /api/admin/import/ai-status` and `POST /api/admin/import/ai-draft` (`event_admin`-gated).
- Uses `process.env.GEMINI_API_KEY` on the server if configured; never required for manual creation or file import.
- When unconfigured, transparently returns `configured: false` with deterministic editable template drafts.
- **Unverified Warning Guarantee**: All generated drafts carry explicit warning flags and never overwrite verified answer keys without manual confirmation.
