-- ============================================================================
-- Migration: 20261129000500_progression_submissions_ledger_and_audit.sql
-- Purpose:   Create team progression states, submissions, append-only score
--            ledger, authoritative score snapshots, announcements, and
--            immutable audit trail.
-- Depends:   20261129000300_teams_and_membership.sql,
--            20261129000400_levels_challenges_and_secrets.sql
-- ============================================================================

CREATE TABLE public.team_level_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  team_id uuid NOT NULL,
  level_id uuid NOT NULL,
  status public.team_level_status NOT NULL DEFAULT 'locked',
  unlocked_at timestamptz NULL,
  pause_baseline_ms bigint NOT NULL DEFAULT 0 CHECK (pause_baseline_ms >= 0),
  unlock_source public.unlock_source NULL,
  unlocked_by_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  completed_at timestamptz NULL,
  bonus_awarded boolean NOT NULL DEFAULT false,
  CONSTRAINT uq_team_level_states_team_level UNIQUE (team_id, level_id),
  CONSTRAINT fk_tls_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_tls_level_event
    FOREIGN KEY (level_id, event_id)
    REFERENCES public.levels(id, event_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_tls_event_team ON public.team_level_states (event_id, team_id, status);

CREATE TABLE public.team_challenge_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  team_id uuid NOT NULL,
  challenge_id uuid NOT NULL,
  attempts_used int NOT NULL DEFAULT 0 CHECK (attempts_used >= 0),
  status public.team_challenge_status NOT NULL DEFAULT 'unattempted',
  best_awarded_points numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (best_awarded_points >= 0),
  total_hint_penalty numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (total_hint_penalty >= 0),
  first_attempted_at timestamptz NULL,
  last_submitted_at timestamptz NULL,
  solved_at timestamptz NULL,
  solved_submission_id uuid NULL,
  CONSTRAINT uq_team_challenge_states_team_challenge UNIQUE (team_id, challenge_id),
  CONSTRAINT fk_tcs_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_tcs_challenge_event
    FOREIGN KEY (challenge_id, event_id)
    REFERENCES public.challenges(id, event_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_tcs_event_team ON public.team_challenge_states (event_id, team_id, status);

CREATE TABLE public.team_hint_unlocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  team_id uuid NOT NULL,
  hint_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  unlocked_by_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  penalty_applied numeric(10, 2) NOT NULL CHECK (penalty_applied >= 0),
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_thu_team_hint UNIQUE (team_id, hint_id),
  CONSTRAINT uq_thu_team_idempotency UNIQUE (team_id, idempotency_key),
  CONSTRAINT fk_thu_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_thu_hint_event
    FOREIGN KEY (hint_id, event_id)
    REFERENCES public.hints(id, event_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_thu_event_team ON public.team_hint_unlocks (event_id, team_id);

CREATE TABLE public.submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  team_id uuid NOT NULL,
  challenge_id uuid NOT NULL,
  submitted_by_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL,
  attempt_number int NOT NULL CHECK (attempt_number >= 1),
  payload jsonb NOT NULL,
  evaluation_status public.submission_eval_status NOT NULL,
  raw_score numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (raw_score >= 0),
  awarded_delta numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (awarded_delta >= 0),
  feedback text NULL,
  graded_by_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  graded_at timestamptz NULL,
  effective_elapsed_ms bigint NOT NULL CHECK (effective_elapsed_ms >= 0),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_submissions_idempotency UNIQUE (team_id, challenge_id, idempotency_key),
  CONSTRAINT uq_submissions_attempt UNIQUE (team_id, challenge_id, attempt_number),
  CONSTRAINT fk_submissions_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_submissions_challenge_event
    FOREIGN KEY (challenge_id, event_id)
    REFERENCES public.challenges(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_submissions_payload_object CHECK (jsonb_typeof(payload) = 'object'),
  CONSTRAINT chk_submissions_payload_size CHECK (octet_length(payload::text) <= 32768)
);

ALTER TABLE public.team_challenge_states
  ADD CONSTRAINT fk_tcs_solved_submission
  FOREIGN KEY (solved_submission_id)
  REFERENCES public.submissions(id)
  ON DELETE SET NULL;

CREATE INDEX idx_submissions_event_pending
  ON public.submissions (event_id, evaluation_status, submitted_at)
  WHERE evaluation_status = 'pending_manual';

CREATE INDEX idx_submissions_team_challenge
  ON public.submissions (team_id, challenge_id, attempt_number DESC);

CREATE INDEX idx_submissions_event_submitted_at
  ON public.submissions (event_id, submitted_at DESC);

CREATE TABLE public.score_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  team_id uuid NOT NULL,
  source_type public.score_source_type NOT NULL,
  source_ref_id uuid NULL,
  idempotency_key text NOT NULL CHECK (char_length(btrim(idempotency_key)) >= 1),
  points_delta numeric(10, 2) NOT NULL,
  effective_elapsed_ms bigint NOT NULL DEFAULT 0 CHECK (effective_elapsed_ms >= 0),
  reason text NOT NULL CHECK (char_length(btrim(reason)) >= 1),
  actor_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_score_events_idempotency UNIQUE (event_id, team_id, source_type, idempotency_key),
  CONSTRAINT fk_score_events_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_score_events_event_team_time
  ON public.score_events (event_id, team_id, created_at);

CREATE TABLE public.team_score_snapshots (
  team_id uuid PRIMARY KEY,
  event_id uuid NOT NULL,
  raw_ledger_sum numeric(12, 2) NOT NULL DEFAULT 0.00,
  effective_score numeric(12, 2) NOT NULL DEFAULT 0.00,
  solved_count int NOT NULL DEFAULT 0 CHECK (solved_count >= 0),
  levels_completed_count int NOT NULL DEFAULT 0 CHECK (levels_completed_count >= 0),
  hints_used_count int NOT NULL DEFAULT 0 CHECK (hints_used_count >= 0),
  wrong_attempts_count int NOT NULL DEFAULT 0 CHECK (wrong_attempts_count >= 0),
  last_scoring_at timestamptz NULL,
  last_scoring_elapsed_ms bigint NULL CHECK (last_scoring_elapsed_ms IS NULL OR last_scoring_elapsed_ms >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_snapshots_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_snapshots_leaderboard
  ON public.team_score_snapshots (
    event_id,
    effective_score DESC,
    solved_count DESC,
    last_scoring_elapsed_ms ASC NULLS LAST,
    wrong_attempts_count ASC,
    hints_used_count ASC
  );

CREATE TABLE public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  body_markdown text NOT NULL CHECK (char_length(btrim(body_markdown)) >= 1),
  severity public.announcement_severity NOT NULL DEFAULT 'info',
  target_audience public.announcement_audience NOT NULL DEFAULT 'all_participants',
  target_team_id uuid NULL,
  is_pinned boolean NOT NULL DEFAULT false,
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_announcements_target_team CHECK (
    target_audience <> 'specific_team' OR target_team_id IS NOT NULL
  ),
  CONSTRAINT fk_announcements_team_event
    FOREIGN KEY (target_team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_announcements_event_time
  ON public.announcements (event_id, is_pinned DESC, published_at DESC);

CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NULL REFERENCES public.organizations(id) ON DELETE SET NULL,
  event_id uuid NULL REFERENCES public.events(id) ON DELETE SET NULL,
  actor_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role text NOT NULL CHECK (char_length(btrim(actor_role)) >= 1),
  action text NOT NULL CHECK (char_length(btrim(action)) >= 1),
  target_type text NOT NULL CHECK (char_length(btrim(target_type)) >= 1),
  target_id uuid NULL,
  before_state jsonb NULL,
  after_state jsonb NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_event_time ON public.audit_logs (event_id, created_at DESC);
CREATE INDEX idx_audit_org_time ON public.audit_logs (organization_id, created_at DESC);
CREATE INDEX idx_audit_actor_time ON public.audit_logs (actor_user_id, created_at DESC);
