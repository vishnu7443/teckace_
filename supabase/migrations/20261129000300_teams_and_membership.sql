-- ============================================================================
-- Migration: 20261129000300_teams_and_membership.sql
-- Purpose:   Create event-scoped teams, isolated team secrets, single-team
--            per-event memberships, and join attempt throttling storage.
-- Depends:   20261129000200_identity_org_and_events.sql
-- ============================================================================

CREATE TABLE public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  normalized_name text GENERATED ALWAYS AS (
    lower(btrim(regexp_replace(name, '\s+', ' ', 'g')))
  ) STORED,
  status public.team_status NOT NULL DEFAULT 'registered',
  disqualification_reason text NULL,
  started_at timestamptz NULL,
  pause_baseline_ms bigint NOT NULL DEFAULT 0 CHECK (pause_baseline_ms >= 0),
  bonus_time_ms bigint NOT NULL DEFAULT 0,
  completed_at timestamptz NULL,
  completion_elapsed_ms bigint NULL CHECK (completion_elapsed_ms IS NULL OR completion_elapsed_ms >= 0),
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_teams_id_event UNIQUE (id, event_id),
  CONSTRAINT uq_teams_event_normalized_name UNIQUE (event_id, normalized_name),
  CONSTRAINT chk_teams_disqualified_reason CHECK (
    status <> 'disqualified' OR (disqualification_reason IS NOT NULL AND char_length(btrim(disqualification_reason)) >= 3)
  )
);

CREATE INDEX idx_teams_event_status ON public.teams (event_id, status);

CREATE TABLE public.team_secrets (
  team_id uuid PRIMARY KEY,
  event_id uuid NOT NULL,
  join_code_hash text NULL,
  provisioned_auth_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  rotated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_team_secrets_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_team_secrets_event ON public.team_secrets (event_id);

CREATE TABLE public.team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  team_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_role public.team_member_role NOT NULL DEFAULT 'member',
  status public.team_member_status NOT NULL DEFAULT 'active',
  joined_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz NULL,
  CONSTRAINT fk_team_members_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_team_members_removed_at CHECK (
    (status = 'removed' AND removed_at IS NOT NULL) OR (status = 'active' AND removed_at IS NULL)
  )
);

-- Enforces that one user can only hold one active team membership per event.
CREATE UNIQUE INDEX uq_team_members_active_per_event
  ON public.team_members (event_id, user_id)
  WHERE status = 'active';

CREATE INDEX idx_team_members_team_active
  ON public.team_members (team_id)
  WHERE status = 'active';

CREATE INDEX idx_team_members_user_active
  ON public.team_members (user_id, event_id)
  WHERE status = 'active';

CREATE TABLE public.team_join_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  succeeded boolean NOT NULL DEFAULT false,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_join_attempts_user_time
  ON public.team_join_attempts (user_id, event_id, attempted_at DESC);
