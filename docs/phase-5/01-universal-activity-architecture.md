# 01 — Universal Activity Architecture

**Document ID:** `TEKACE-P5-01`  
**Phase:** Phase 5 — Universal Activity & Submission Engine

---

## 1. Design Principle

TEKACE Event Engine decouples **event formats** from frontend source code by modeling every competition deliverable as a database-configured `public.activities` record scoped cleanly under `public.events(id)`. Events may combine interactive quizzes, multi-level escape rooms, coding tasks, document briefs, research case studies, project presentations, and extensible custom schemas inside a single event without code changes.

---

## 2. Relational Model & Integrations

- **`public.activities`**: Stores activity code, title, description, Markdown instructions, `activity_type`, optional `custom_type_key`, `display_order`, `is_published`, `availability_mode` (`scheduled`, `always_open`, `locked`, `closed`), `starts_at`, `ends_at`, `prerequisite_activity_ids`, nullable `linked_level_id`, `max_score`, `evaluation_mode` (`auto`, `manual`, `hybrid`), `allow_resubmission`, `max_submissions`, `submission_config`, `evaluation_config`, `rubric_config`, and optimistic `version`.
- **Non-Breaking Challenge Engine Bridge**: Activities of type `interactive_quiz` or `puzzle_escape_room` link optionally to `public.levels(id, event_id)` via `linked_level_id`, while standalone deliverables (`document_task`, `coding_activity`, `research_case_study`, `presentation_project`, `custom_activity`) operate directly through `team_activity_states` and `activity_submissions` without forcing tasks into artificial quiz rows.
- **Composite Tenant Integrity**: Every foreign key references `(id, event_id)` composite keys so cross-event references fail at the PostgreSQL constraint layer.
- **Database Migration Files**:
  - `supabase/migrations/20261129001100_phase5_enums.sql`
  - `supabase/migrations/20261129001200_phase5_universal_activity_and_scoring.sql`
  - `supabase/migrations/20261129001300_phase5_activity_rpcs.sql`
  - `supabase/migrations/20261129001400_phase5_admin_eval_and_import_rpcs.sql`

---

## 3. Participant & Admin Entry Points

- Team Workspace: `/team/activities` (`TeamActivitiesPage`) and `/team/activities/:activityId` (`TeamActivityDetailPage`)
- Organizer Activity & Import Studio: `/admin/events/:eventId/builder` (`AdminBuilderPage` -> `Universal Activities Studio` & `Bulk Import & AI Drafts`)
- Grader Evaluation Queue: `/admin/events/:eventId/grading` (`AdminGradingPage`)
- Authoritative Score Ledger: `/admin/events/:eventId/scores` (`AdminScoresPage`)
