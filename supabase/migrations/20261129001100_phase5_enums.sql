-- ============================================================================
-- Migration: 20261129001100_phase5_enums.sql
-- Purpose:   Extend score_source_type cleanly and create Phase 5 enumerations
--            for universal multi-format activities, submissions, secure
--            storage buckets, and bulk content import batches.
-- Depends:   20261129001000_phase4_challenge_engine.sql
-- ============================================================================

ALTER TYPE public.score_source_type ADD VALUE IF NOT EXISTS 'activity_solve';
ALTER TYPE public.score_source_type ADD VALUE IF NOT EXISTS 'activity_upgrade';
ALTER TYPE public.score_source_type ADD VALUE IF NOT EXISTS 'activity_regrade';

CREATE TYPE public.activity_type AS ENUM (
  'interactive_quiz',
  'puzzle_escape_room',
  'coding_activity',
  'document_task',
  'research_case_study',
  'presentation_project',
  'custom_activity'
);

CREATE TYPE public.activity_submission_status AS ENUM (
  'not_started',
  'in_progress',
  'submitted',
  'under_review',
  'evaluated',
  'accepted',
  'rejected',
  'revision_requested'
);

CREATE TYPE public.storage_bucket_kind AS ENUM (
  'event_task_assets',
  'team_submissions'
);

CREATE TYPE public.storage_retention_status AS ENUM (
  'active',
  'pending_delete',
  'deleted'
);

CREATE TYPE public.import_source_format AS ENUM (
  'json',
  'csv',
  'xlsx',
  'docx',
  'pdf',
  'ai_draft'
);
