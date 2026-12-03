# 02 — Extensible Activity Type Registry

**Document ID:** `TEKACE-P5-02`  
**Phase:** Phase 5 — Universal Activity & Submission Engine

---

## 1. Supported Formats (`public.activity_type`)

Defined in `src/features/activity-engine/registry.tsx` (`ACTIVITY_RENDERER_REGISTRY`) and modularized renderers under `src/features/activity-engine/renderers/`:

| Activity Type | Renderer / Surface | Primary Submission Channels |
| :--- | :--- | :--- |
| `interactive_quiz` | `LinkedChallengeRoomSurface` | Linked `levels` & Challenge Engine structured questions (`numeric`, `text`, `multiple_choice`, `multi_select`, `code_output`) |
| `puzzle_escape_room` | `LinkedChallengeRoomSurface` | Sequential unlocked rooms, hints, and `final_password` validation |
| `coding_activity` | `CodingWorkspaceSurface` | Constraints/sample I/O display, language selector, code editor, archive uploads (no browser/app-server execution) |
| `document_task` | `WrittenResponseSurface` + `FileUploadZone` | Admin downloadable PDF/DOCX/starter attachments + verified team deliverable uploads |
| `research_case_study` | `WrittenResponseSurface` + files/links | Research synthesis textarea + reference downloads + document upload & HTTPS citations |
| `presentation_project` | `WrittenResponseSurface` + `FileUploadZone` + `ExternalLinksEditor` | PPT/PPTX/PDF decks, MP4/WEBM videos, source ZIPs, HTTPS repo/demo/video links |
| `custom_activity` | `CustomSchemaSurface` | Schema-driven `customFields` (`text`, `textarea`, `url`) configured via JSON without code edits |

---

## 2. Fail-Safe Unknown Format Isolation

`renderRegisteredActivitySurface()` checks `Object.hasOwn(ACTIVITY_RENDERER_REGISTRY, props.activityType)`. Any unrecognized future type renders `UnsupportedActivityRenderer` cleanly without throwing or exposing raw forms.
