-- ============================================================================
-- Migration: 20261129000200_identity_org_and_events.sql
-- Purpose:   Create identity profiles, multi-tenant organizations,
--            organization memberships, independent events, event staff,
--            and leaderboard invalidation signals.
-- Depends:   20261129000100_extensions_and_enums.sql
-- ============================================================================

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 2 AND 80),
  email text NULL,
  is_platform_superadmin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  status public.org_status NOT NULL DEFAULT 'active',
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.org_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_organization_members_org_user UNIQUE (organization_id, user_id)
);

CREATE INDEX idx_org_members_user_id ON public.organization_members (user_id);

CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 160),
  description text NOT NULL DEFAULT '',
  event_type public.event_type NOT NULL DEFAULT 'escape_room',
  status public.event_status NOT NULL DEFAULT 'draft',
  visibility public.event_visibility NOT NULL DEFAULT 'public_listed',
  leaderboard_visibility public.leaderboard_visibility NOT NULL DEFAULT 'participants_only',
  leaderboard_freeze_at timestamptz NULL,
  show_disqualified_on_board boolean NOT NULL DEFAULT false,
  public_show_members boolean NOT NULL DEFAULT false,
  registration_mode public.registration_mode NOT NULL DEFAULT 'open_join_code',
  lock_roster_on_start boolean NOT NULL DEFAULT true,
  min_team_size int NOT NULL DEFAULT 1 CHECK (min_team_size >= 1),
  max_team_size int NOT NULL DEFAULT 4 CHECK (max_team_size >= min_team_size AND max_team_size <= 20),
  timer_mode public.timer_mode NOT NULL DEFAULT 'global_window',
  scheduled_start_at timestamptz NULL,
  scheduled_end_at timestamptz NULL,
  actual_start_at timestamptz NULL,
  actual_end_at timestamptz NULL,
  paused_at timestamptz NULL,
  accumulated_pause_ms bigint NOT NULL DEFAULT 0 CHECK (accumulated_pause_ms >= 0),
  team_duration_seconds int NULL CHECK (team_duration_seconds IS NULL OR team_duration_seconds > 0),
  progression_mode public.progression_mode NOT NULL DEFAULT 'linear',
  default_attempt_limit int NULL CHECK (default_attempt_limit IS NULL OR default_attempt_limit > 0),
  default_cooldown_seconds int NOT NULL DEFAULT 0 CHECK (default_cooldown_seconds >= 0),
  hint_penalty_mode public.hint_penalty_mode NOT NULL DEFAULT 'global_ledger',
  allow_negative_team_score boolean NOT NULL DEFAULT false,
  tie_breaker_config jsonb NOT NULL DEFAULT '[
    {"field":"effective_score","direction":"desc"},
    {"field":"solved_count","direction":"desc"},
    {"field":"last_scoring_elapsed_ms","direction":"asc","nulls":"last"},
    {"field":"wrong_attempts_count","direction":"asc"},
    {"field":"hints_used_count","direction":"asc"}
  ]'::jsonb,
  scoring_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  version int NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_events_org_slug UNIQUE (organization_id, slug),
  CONSTRAINT chk_events_paused_at_invariant CHECK ((status = 'paused') = (paused_at IS NOT NULL)),
  CONSTRAINT chk_events_timer_duration CHECK (
    timer_mode = 'global_window' OR team_duration_seconds IS NOT NULL
  ),
  CONSTRAINT chk_events_draft_schedule CHECK (
    scheduled_end_at IS NULL OR scheduled_start_at IS NULL OR status <> 'draft' OR scheduled_end_at > scheduled_start_at
  ),
  CONSTRAINT chk_events_live_schedule CHECK (
    scheduled_end_at IS NULL OR actual_start_at IS NULL OR scheduled_end_at > actual_start_at
  ),
  CONSTRAINT chk_events_tie_breaker_array CHECK (jsonb_typeof(tie_breaker_config) = 'array'),
  CONSTRAINT chk_events_scoring_config_object CHECK (jsonb_typeof(scoring_config) = 'object')
);

CREATE INDEX idx_events_org_status ON public.events (organization_id, status);
CREATE INDEX idx_events_public_listed
  ON public.events (visibility, status)
  WHERE visibility = 'public_listed';

CREATE TABLE public.event_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.event_staff_role NOT NULL,
  assigned_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_event_staff_event_user UNIQUE (event_id, user_id)
);

CREATE INDEX idx_event_staff_user ON public.event_staff (user_id, event_id);

CREATE TABLE public.event_leaderboard_signals (
  event_id uuid PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
