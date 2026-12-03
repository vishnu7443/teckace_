-- ============================================================================
-- Migration: 20261129000100_extensions_and_enums.sql
-- Purpose:   Initialize required PostgreSQL schemas/extensions and all
--            domain enumerations for TEKACE Event Engine.
-- Phase:     Phase 2 — Database Architecture & Security Foundation
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- Organization & Identity Enums
CREATE TYPE public.org_status AS ENUM ('active', 'archived');
CREATE TYPE public.org_role AS ENUM ('org_owner', 'org_admin');

-- Event Configuration & Lifecycle Enums
CREATE TYPE public.event_type AS ENUM ('escape_room', 'quiz', 'hackathon_challenge', 'mixed');
CREATE TYPE public.event_status AS ENUM ('draft', 'published', 'live', 'paused', 'closed', 'archived');
CREATE TYPE public.event_visibility AS ENUM ('public_listed', 'invite_only');
CREATE TYPE public.leaderboard_visibility AS ENUM ('hidden', 'admins_only', 'participants_only', 'public');
CREATE TYPE public.registration_mode AS ENUM ('open_join_code', 'admin_provisioned', 'hybrid');
CREATE TYPE public.timer_mode AS ENUM ('global_window', 'per_team_duration', 'hybrid');
CREATE TYPE public.progression_mode AS ENUM ('linear', 'free', 'custom_rules');
CREATE TYPE public.hint_penalty_mode AS ENUM ('global_ledger', 'cap_to_challenge_award');
CREATE TYPE public.event_staff_role AS ENUM ('event_admin', 'grader', 'proctor', 'viewer');

-- Team & Membership Enums
CREATE TYPE public.team_status AS ENUM ('registered', 'active', 'disqualified', 'withdrawn');
CREATE TYPE public.team_member_role AS ENUM ('captain', 'member');
CREATE TYPE public.team_member_status AS ENUM ('active', 'removed');

-- Escape Room Levels & Progression Enums
CREATE TYPE public.unlock_policy AS ENUM (
  'immediate',
  'previous_level_completed',
  'previous_level_min_solves',
  'min_event_score',
  'scheduled_time',
  'manual_only'
);
CREATE TYPE public.level_completion_rule AS ENUM ('all_required', 'min_required_count', 'all_challenges');
CREATE TYPE public.team_level_status AS ENUM ('locked', 'unlocked', 'completed');
CREATE TYPE public.unlock_source AS ENUM ('system_rule', 'admin_override');

-- Challenge, Submission & Ledger Enums
CREATE TYPE public.question_type AS ENUM (
  'numeric',
  'text',
  'multiple_choice',
  'multi_select',
  'code_output',
  'code_correction',
  'long_form'
);
CREATE TYPE public.evaluation_mode AS ENUM ('auto', 'manual', 'hybrid');
CREATE TYPE public.scoring_mode AS ENUM (
  'fixed',
  'attempt_decay',
  'time_decay',
  'partial_credit',
  'manual_graded'
);
CREATE TYPE public.team_challenge_status AS ENUM (
  'unattempted',
  'in_progress',
  'pending_manual_review',
  'solved',
  'exhausted'
);
CREATE TYPE public.submission_eval_status AS ENUM (
  'pending_manual',
  'correct',
  'partial',
  'incorrect',
  'invalidated'
);
CREATE TYPE public.score_source_type AS ENUM (
  'challenge_solve',
  'partial_upgrade',
  'hint_penalty',
  'level_bonus',
  'manual_adjustment',
  'submission_regrade',
  'penalty_reversal'
);

-- Announcements Enums
CREATE TYPE public.announcement_severity AS ENUM ('info', 'warning', 'urgent');
CREATE TYPE public.announcement_audience AS ENUM ('all_participants', 'admins_only', 'specific_team');
