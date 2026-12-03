-- ============================================================================
-- Migration: 20261129000400_levels_challenges_and_secrets.sql
-- Purpose:   Create ordered escape-room levels, participant-safe challenges,
--            strictly isolated answer validation secrets, hints, and isolated
--            hint contents.
-- Depends:   20261129000200_identity_org_and_events.sql
-- ============================================================================

CREATE TABLE public.levels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  sort_order int NOT NULL CHECK (sort_order >= 1),
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9_-]{1,32}$'),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  story_narrative text NOT NULL DEFAULT '',
  is_published boolean NOT NULL DEFAULT false,
  unlock_policy public.unlock_policy NOT NULL DEFAULT 'previous_level_completed',
  unlock_threshold jsonb NOT NULL DEFAULT '{}'::jsonb,
  completion_rule public.level_completion_rule NOT NULL DEFAULT 'all_required',
  required_solve_count int NULL CHECK (required_solve_count IS NULL OR required_solve_count >= 1),
  level_bonus_points numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (level_bonus_points >= 0),
  time_limit_seconds int NULL CHECK (time_limit_seconds IS NULL OR time_limit_seconds > 0),
  version int NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_levels_id_event UNIQUE (id, event_id),
  CONSTRAINT uq_levels_event_sort_order UNIQUE (event_id, sort_order) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT uq_levels_event_code UNIQUE (event_id, code),
  CONSTRAINT chk_levels_required_count CHECK (
    completion_rule <> 'min_required_count' OR required_solve_count IS NOT NULL
  ),
  CONSTRAINT chk_levels_unlock_threshold_object CHECK (jsonb_typeof(unlock_threshold) = 'object')
);

CREATE INDEX idx_levels_event_published_order
  ON public.levels (event_id, is_published, sort_order);

CREATE TABLE public.challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  level_id uuid NOT NULL,
  sort_order int NOT NULL CHECK (sort_order >= 1),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  prompt_markdown text NOT NULL,
  code_snippet text NULL,
  code_language text NULL,
  question_type public.question_type NOT NULL,
  options_json jsonb NULL,
  evaluation_mode public.evaluation_mode NOT NULL DEFAULT 'auto',
  is_required boolean NOT NULL DEFAULT true,
  is_published boolean NOT NULL DEFAULT false,
  advance_on_manual_submit boolean NOT NULL DEFAULT false,
  show_partial_count boolean NOT NULL DEFAULT false,
  max_points numeric(10, 2) NOT NULL CHECK (max_points >= 0),
  scoring_mode public.scoring_mode NOT NULL DEFAULT 'fixed',
  scoring_params jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempt_limit int NULL CHECK (attempt_limit IS NULL OR attempt_limit > 0),
  cooldown_seconds int NULL CHECK (cooldown_seconds IS NULL OR cooldown_seconds >= 0),
  allow_resubmit_after_solve boolean NOT NULL DEFAULT false,
  version int NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_challenges_id_event UNIQUE (id, event_id),
  CONSTRAINT uq_challenges_level_sort_order UNIQUE (level_id, sort_order) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT fk_challenges_level_event
    FOREIGN KEY (level_id, event_id)
    REFERENCES public.levels(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_challenges_options_array CHECK (
    question_type NOT IN ('multiple_choice', 'multi_select') OR jsonb_typeof(options_json) = 'array'
  ),
  CONSTRAINT chk_challenges_no_answer_leak CHECK (
    options_json IS NULL OR options_json::text !~* '"is_correct"'
  ),
  CONSTRAINT chk_challenges_long_form_manual CHECK (
    question_type <> 'long_form' OR evaluation_mode = 'manual'
  ),
  CONSTRAINT chk_challenges_scoring_params_object CHECK (jsonb_typeof(scoring_params) = 'object')
);

CREATE INDEX idx_challenges_event_level_order
  ON public.challenges (event_id, level_id, is_published, sort_order);

-- Isolated secret validation table: ZERO direct anon/authenticated access.
CREATE TABLE public.challenge_answer_configs (
  challenge_id uuid PRIMARY KEY,
  event_id uuid NOT NULL,
  answer_schema_version int NOT NULL DEFAULT 1 CHECK (answer_schema_version >= 1),
  validation_config jsonb NOT NULL,
  updated_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_answer_configs_challenge_event
    FOREIGN KEY (challenge_id, event_id)
    REFERENCES public.challenges(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_answer_configs_object CHECK (jsonb_typeof(validation_config) = 'object')
);

CREATE INDEX idx_answer_configs_event ON public.challenge_answer_configs (event_id);

CREATE TABLE public.hints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  challenge_id uuid NOT NULL,
  sort_order int NOT NULL CHECK (sort_order >= 1),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  penalty_points numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (penalty_points >= 0),
  unlock_after_attempts int NOT NULL DEFAULT 0 CHECK (unlock_after_attempts >= 0),
  unlock_after_seconds int NOT NULL DEFAULT 0 CHECK (unlock_after_seconds >= 0),
  is_published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_hints_id_event UNIQUE (id, event_id),
  CONSTRAINT uq_hints_challenge_sort_order UNIQUE (challenge_id, sort_order) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT fk_hints_challenge_event
    FOREIGN KEY (challenge_id, event_id)
    REFERENCES public.challenges(id, event_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_hints_challenge_order ON public.hints (challenge_id, is_published, sort_order);

-- Isolated hint body table: readable only by authorized staff or teams that unlocked the hint.
CREATE TABLE public.hint_contents (
  hint_id uuid PRIMARY KEY,
  event_id uuid NOT NULL,
  content_markdown text NOT NULL CHECK (char_length(btrim(content_markdown)) >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_hint_contents_hint_event
    FOREIGN KEY (hint_id, event_id)
    REFERENCES public.hints(id, event_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_hint_contents_event ON public.hint_contents (event_id);
