# 06 — Database Design & Data Model

**Document ID:** `TEKACE-P0-06`  
**Phase:** Phase 0  
**Engine:** PostgreSQL 15+ (Supabase Managed)  

---

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    organizations ||--o{ organization_members : has
    organizations ||--o{ events : owns
    profiles ||--o{ organization_members : holds
    profiles ||--o{ event_staff : assigned
    profiles ||--o{ team_members : joins

    events ||--o{ event_staff : scoped_to
    events ||--o{ teams : hosts
    events ||--o{ levels : structures
    events ||--o{ announcements : broadcasts
    events ||--|| event_leaderboard_signals : tracks

    teams ||--|| team_secrets : protected_by
    teams ||--o{ team_members : contains
    teams ||--o{ team_level_states : progresses
    teams ||--o{ team_challenge_states : attempts
    teams ||--o{ team_hint_unlocks : unlocks
    teams ||--o{ submissions : submits
    teams ||--o{ score_events : earns
    teams ||--|| team_score_snapshots : aggregates

    levels ||--o{ challenges : groups
    levels ||--o{ team_level_states : tracks

    challenges ||--|| challenge_answer_configs : validated_by
    challenges ||--o{ hints : offers
    challenges ||--o{ team_challenge_states : tracks
    challenges ||--o{ submissions : receives

    hints ||--|| hint_contents : hides_body
    hints ||--o{ team_hint_unlocks : unlocked_via

    submissions ||--o{ score_events : generates
```

---

## 2. PostgreSQL Domain Enumerations

```sql
CREATE TYPE public.org_status AS ENUM ('active', 'archived');
CREATE TYPE public.org_role AS ENUM ('org_owner', 'org_admin');
CREATE TYPE public.event_type AS ENUM ('escape_room', 'quiz', 'hackathon_challenge', 'mixed');
CREATE TYPE public.event_status AS ENUM ('draft', 'published', 'live', 'paused', 'closed', 'archived');
CREATE TYPE public.event_visibility AS ENUM ('public_listed', 'invite_only');
CREATE TYPE public.leaderboard_visibility AS ENUM ('hidden', 'admins_only', 'participants_only', 'public');
CREATE TYPE public.registration_mode AS ENUM ('open_join_code', 'admin_provisioned', 'hybrid');
CREATE TYPE public.timer_mode AS ENUM ('global_window', 'per_team_duration', 'hybrid');
CREATE TYPE public.progression_mode AS ENUM ('linear', 'free', 'custom_rules');
CREATE TYPE public.hint_penalty_mode AS ENUM ('global_ledger', 'cap_to_challenge_award');

CREATE TYPE public.event_staff_role AS ENUM ('event_admin', 'grader', 'proctor', 'viewer');
CREATE TYPE public.team_status AS ENUM ('registered', 'active', 'disqualified', 'withdrawn');
CREATE TYPE public.team_member_role AS ENUM ('captain', 'member');
CREATE TYPE public.team_member_status AS ENUM ('active', 'removed');

CREATE TYPE public.unlock_policy AS ENUM (
  'immediate', 'previous_level_completed', 'previous_level_min_solves',
  'min_event_score', 'scheduled_time', 'manual_only'
);
CREATE TYPE public.level_completion_rule AS ENUM ('all_required', 'min_required_count', 'all_challenges');
CREATE TYPE public.team_level_status AS ENUM ('locked', 'unlocked', 'completed');
CREATE TYPE public.unlock_source AS ENUM ('system_rule', 'admin_override');

CREATE TYPE public.question_type AS ENUM (
  'numeric', 'text', 'multiple_choice', 'multi_select',
  'code_output', 'code_correction', 'long_form'
);
CREATE TYPE public.evaluation_mode AS ENUM ('auto', 'manual', 'hybrid');
CREATE TYPE public.scoring_mode AS ENUM (
  'fixed', 'attempt_decay', 'time_decay', 'partial_credit', 'manual_graded'
);
CREATE TYPE public.team_challenge_status AS ENUM (
  'unattempted', 'in_progress', 'pending_manual_review', 'solved', 'exhausted'
);
CREATE TYPE public.submission_eval_status AS ENUM (
  'pending_manual', 'correct', 'partial', 'incorrect', 'invalidated'
);
CREATE TYPE public.score_source_type AS ENUM (
  'challenge_solve', 'partial_upgrade', 'hint_penalty',
  'level_bonus', 'manual_adjustment', 'submission_regrade', 'penalty_reversal'
);
CREATE TYPE public.announcement_severity AS ENUM ('info', 'warning', 'urgent');
CREATE TYPE public.announcement_audience AS ENUM ('all_participants', 'admins_only', 'specific_team');
```

---

## 3. Table Definitions, Constraints & Indexes

### 3.1 Identity & Organization Layer

1. **`public.profiles`** (1:1 with `auth.users`)
   - `id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
   - `display_name text NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 2 AND 80)`
   - `email text NULL`
   - `is_platform_superadmin boolean NOT NULL DEFAULT false` *(column-update restricted from `authenticated`)*
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - `updated_at timestamptz NOT NULL DEFAULT now()`

2. **`public.organizations`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$')`
   - `name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120)`
   - `status public.org_status NOT NULL DEFAULT 'active'`
   - `created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`

3. **`public.organization_members`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE`
   - `user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE`
   - `role public.org_role NOT NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - Constraints: `UNIQUE (organization_id, user_id)`
   - Indexes: `idx_org_members_user_id ON (user_id)`

---

### 3.2 Multi-Event Configuration & Staff Layer

4. **`public.events`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT`
   - `slug text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$')`
   - `title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 160)`
   - `description text NOT NULL DEFAULT ''`
   - `event_type public.event_type NOT NULL DEFAULT 'escape_room'`
   - `status public.event_status NOT NULL DEFAULT 'draft'`
   - `visibility public.event_visibility NOT NULL DEFAULT 'public_listed'`
   - `leaderboard_visibility public.leaderboard_visibility NOT NULL DEFAULT 'participants_only'`
   - `leaderboard_freeze_at timestamptz NULL`
   - `show_disqualified_on_board boolean NOT NULL DEFAULT false`
   - `public_show_members boolean NOT NULL DEFAULT false`
   - `registration_mode public.registration_mode NOT NULL DEFAULT 'open_join_code'`
   - `lock_roster_on_start boolean NOT NULL DEFAULT true`
   - `min_team_size int NOT NULL DEFAULT 1 CHECK (min_team_size >= 1)`
   - `max_team_size int NOT NULL DEFAULT 4 CHECK (max_team_size >= min_team_size AND max_team_size <= 20)`
   - `timer_mode public.timer_mode NOT NULL DEFAULT 'global_window'`
   - `scheduled_start_at timestamptz NULL`
   - `scheduled_end_at timestamptz NULL CHECK (scheduled_end_at IS NULL OR scheduled_start_at IS NULL OR status != 'draft' OR scheduled_end_at > scheduled_start_at)`
   - `actual_start_at timestamptz NULL`
   - `actual_end_at timestamptz NULL`
   - `paused_at timestamptz NULL`
   - `accumulated_pause_ms bigint NOT NULL DEFAULT 0 CHECK (accumulated_pause_ms >= 0)`
   - `team_duration_seconds int NULL CHECK (team_duration_seconds IS NULL OR team_duration_seconds > 0)`
   - `progression_mode public.progression_mode NOT NULL DEFAULT 'linear'`
   - `default_attempt_limit int NULL CHECK (default_attempt_limit IS NULL OR default_attempt_limit > 0)`
   - `default_cooldown_seconds int NOT NULL DEFAULT 0 CHECK (default_cooldown_seconds >= 0)`
   - `hint_penalty_mode public.hint_penalty_mode NOT NULL DEFAULT 'global_ledger'`
   - `allow_negative_team_score boolean NOT NULL DEFAULT false`
   - `tie_breaker_config jsonb NOT NULL` *(default ordered tie-breaker array defined in `04`)*
   - `scoring_config jsonb NOT NULL DEFAULT '{}'::jsonb`
   - `version int NOT NULL DEFAULT 1` *(optimistic concurrency control for admin edits)*
   - `created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
   - Constraints:
     - `UNIQUE (organization_id, slug)`
     - `CHECK ((status = 'paused') = (paused_at IS NOT NULL))` *(invariant: `paused_at` exists iff status is `paused`)*
     - `CHECK (timer_mode = 'global_window' OR team_duration_seconds IS NOT NULL)` *(per-team/hybrid modes require team duration)*
     - `CHECK (scheduled_end_at IS NULL OR actual_start_at IS NULL OR scheduled_end_at > actual_start_at)` *(allows starting an event early and adjusting end time dynamically without conflicting with original `scheduled_start_at`)*
   - Indexes: `idx_events_org_status ON (organization_id, status)`, `idx_events_public_listed ON (visibility, status) WHERE visibility = 'public_listed'`

5. **`public.event_staff`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE`
   - `user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE`
   - `role public.event_staff_role NOT NULL`
   - `assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - Constraints: `UNIQUE (event_id, user_id)`
   - Indexes: `idx_event_staff_user ON (user_id, event_id)`

---

### 3.3 Team & Credential Layer

6. **`public.teams`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE`
   - `name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 80)`
   - `normalized_name text GENERATED ALWAYS AS (lower(btrim(regexp_replace(name, '\s+', ' ', 'g')))) STORED`
   - `status public.team_status NOT NULL DEFAULT 'registered'`
   - `disqualification_reason text NULL`
   - `started_at timestamptz NULL`
   - `pause_baseline_ms bigint NOT NULL DEFAULT 0 CHECK (pause_baseline_ms >= 0)`
   - `bonus_time_ms bigint NOT NULL DEFAULT 0` *(can be +/- for admin time adjustments)*
   - `completed_at timestamptz NULL`
   - `completion_elapsed_ms bigint NULL`
   - `created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
   - Constraints:
     - `UNIQUE (id, event_id)` *(composite key target for tenant integrity)*
     - `UNIQUE (event_id, normalized_name)`
   - Indexes: `idx_teams_event_status ON (event_id, status)`

7. **`public.team_secrets`** *(Admin/RPC-only; ZERO client SELECT access)*
   - `team_id uuid PRIMARY KEY REFERENCES public.teams(id) ON DELETE CASCADE`
   - `event_id uuid NOT NULL`
   - `join_code_hash text NULL` *(SHA-256 or bcrypt/scrypt via pgcrypto `crypt`)*
   - `provisioned_auth_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL`
   - `rotated_at timestamptz NOT NULL DEFAULT now()`
   - Constraints: `FOREIGN KEY (team_id, event_id) REFERENCES public.teams(id, event_id) ON DELETE CASCADE`

8. **`public.team_members`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `event_id uuid NOT NULL`
   - `team_id uuid NOT NULL`
   - `user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE`
   - `member_role public.team_member_role NOT NULL DEFAULT 'member'`
   - `status public.team_member_status NOT NULL DEFAULT 'active'`
   - `joined_at timestamptz NOT NULL DEFAULT now()`
   - `removed_at timestamptz NULL`
   - Constraints:
     - `FOREIGN KEY (team_id, event_id) REFERENCES public.teams(id, event_id) ON DELETE CASCADE`
     - Partial Unique Index: `UNIQUE (event_id, user_id) WHERE status = 'active'` *(enforces 1 active team per user per event)*
   - Indexes: `idx_team_members_team_active ON (team_id) WHERE status = 'active'`, `idx_team_members_user_active ON (user_id, event_id) WHERE status = 'active'`

---

### 3.4 Escape Room Levels, Challenges & Secrets

9. **`public.levels`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE`
   - `sort_order int NOT NULL CHECK (sort_order >= 1)`
   - `code text NOT NULL CHECK (code ~ '^[A-Za-z0-9_-]{1,32}$')`
   - `title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120)`
   - `description text NOT NULL DEFAULT ''`
   - `story_narrative text NOT NULL DEFAULT ''`
   - `is_published boolean NOT NULL DEFAULT false`
   - `unlock_policy public.unlock_policy NOT NULL DEFAULT 'previous_level_completed'`
   - `unlock_threshold jsonb NOT NULL DEFAULT '{}'::jsonb`
   - `completion_rule public.level_completion_rule NOT NULL DEFAULT 'all_required'`
   - `required_solve_count int NULL CHECK (required_solve_count IS NULL OR required_solve_count >= 1)`
   - `level_bonus_points numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (level_bonus_points >= 0)`
   - `time_limit_seconds int NULL CHECK (time_limit_seconds IS NULL OR time_limit_seconds > 0)`
   - `version int NOT NULL DEFAULT 1`
   - `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
   - Constraints:
     - `UNIQUE (id, event_id)`
     - `UNIQUE (event_id, sort_order) DEFERRABLE INITIALLY DEFERRED` *(supports atomic multi-row reordering via `rpc_admin_reorder_levels`)*
     - `UNIQUE (event_id, code)`
     - `CHECK (completion_rule != 'min_required_count' OR required_solve_count IS NOT NULL)`

10. **`public.challenges`** *(Participant-safe metadata only; ZERO answer keys)*
    - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
    - `event_id uuid NOT NULL`
    - `level_id uuid NOT NULL`
    - `sort_order int NOT NULL CHECK (sort_order >= 1)`
    - `title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160)`
    - `prompt_markdown text NOT NULL`
    - `code_snippet text NULL`
    - `code_language text NULL`
    - `question_type public.question_type NOT NULL`
    - `options_json jsonb NULL` *(strictly `[{id, label, sort_order}]` — NO `is_correct` keys)*
    - `evaluation_mode public.evaluation_mode NOT NULL DEFAULT 'auto'`
    - `is_required boolean NOT NULL DEFAULT true`
    - `is_published boolean NOT NULL DEFAULT false`
    - `advance_on_manual_submit boolean NOT NULL DEFAULT false`
    - `show_partial_count boolean NOT NULL DEFAULT false`
    - `max_points numeric(10, 2) NOT NULL CHECK (max_points >= 0)`
    - `scoring_mode public.scoring_mode NOT NULL DEFAULT 'fixed'`
    - `scoring_params jsonb NOT NULL DEFAULT '{}'::jsonb`
    - `attempt_limit int NULL CHECK (attempt_limit IS NULL OR attempt_limit > 0)`
    - `cooldown_seconds int NULL CHECK (cooldown_seconds IS NULL OR cooldown_seconds >= 0)`
    - `allow_resubmit_after_solve boolean NOT NULL DEFAULT false`
    - `version int NOT NULL DEFAULT 1`
    - `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
    - Constraints:
      - `UNIQUE (id, event_id)`
      - `UNIQUE (level_id, sort_order) DEFERRABLE INITIALLY DEFERRED` *(supports atomic reordering via `rpc_admin_reorder_challenges`)*
      - `FOREIGN KEY (level_id, event_id) REFERENCES public.levels(id, event_id) ON DELETE CASCADE`
      - `CHECK (question_type NOT IN ('multiple_choice', 'multi_select') OR jsonb_typeof(options_json) = 'array')`
      - `CHECK (question_type != 'long_form' OR evaluation_mode = 'manual')`

11. **`public.challenge_answer_configs`** *(STRICT SECRET TABLE — `REVOKE ALL` from `anon, authenticated`)*
    - `challenge_id uuid PRIMARY KEY`
    - `event_id uuid NOT NULL`
    - `answer_schema_version int NOT NULL DEFAULT 1`
    - `validation_config jsonb NOT NULL`
    - `updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL`
    - `updated_at timestamptz NOT NULL DEFAULT now()`
    - Constraints: `FOREIGN KEY (challenge_id, event_id) REFERENCES public.challenges(id, event_id) ON DELETE CASCADE`

12. **`public.hints`** *(Participant-visible metadata ONLY)*
    - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
    - `event_id uuid NOT NULL`
    - `challenge_id uuid NOT NULL`
    - `sort_order int NOT NULL CHECK (sort_order >= 1)`
    - `title text NOT NULL`
    - `penalty_points numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (penalty_points >= 0)`
    - `unlock_after_attempts int NOT NULL DEFAULT 0 CHECK (unlock_after_attempts >= 0)`
    - `unlock_after_seconds int NOT NULL DEFAULT 0 CHECK (unlock_after_seconds >= 0)`
    - `is_published boolean NOT NULL DEFAULT true`
    - `created_at timestamptz NOT NULL DEFAULT now()`
    - Constraints:
      - `UNIQUE (id, event_id)`
      - `UNIQUE (challenge_id, sort_order)`
      - `FOREIGN KEY (challenge_id, event_id) REFERENCES public.challenges(id, event_id) ON DELETE CASCADE`

13. **`public.hint_contents`** *(Isolated hint body — readable only after unlock or by event staff)*
    - `hint_id uuid PRIMARY KEY`
    - `event_id uuid NOT NULL`
    - `content_markdown text NOT NULL`
    - `updated_at timestamptz NOT NULL DEFAULT now()`
    - Constraints: `FOREIGN KEY (hint_id, event_id) REFERENCES public.hints(id, event_id) ON DELETE CASCADE`

---

### 3.5 Team Progression, Submissions & Ledger Layer

14. **`public.team_level_states`**
    - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
    - `event_id uuid NOT NULL`
    - `team_id uuid NOT NULL`
    - `level_id uuid NOT NULL`
    - `status public.team_level_status NOT NULL DEFAULT 'locked'`
    - `unlocked_at timestamptz NULL`
    - `pause_baseline_ms bigint NOT NULL DEFAULT 0`
    - `unlock_source public.unlock_source NULL`
    - `unlocked_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL`
    - `completed_at timestamptz NULL`
    - `bonus_awarded boolean NOT NULL DEFAULT false`
    - Constraints:
      - `UNIQUE (team_id, level_id)`
      - `FOREIGN KEY (team_id, event_id) REFERENCES public.teams(id, event_id) ON DELETE CASCADE`
      - `FOREIGN KEY (level_id, event_id) REFERENCES public.levels(id, event_id) ON DELETE CASCADE`
    - Indexes: `idx_tls_event_team ON (event_id, team_id, status)`

15. **`public.team_challenge_states`** *(Concurrency Mutex Target via `SELECT ... FOR UPDATE`)*
    - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
    - `event_id uuid NOT NULL`
    - `team_id uuid NOT NULL`
    - `challenge_id uuid NOT NULL`
    - `attempts_used int NOT NULL DEFAULT 0 CHECK (attempts_used >= 0)`
    - `status public.team_challenge_status NOT NULL DEFAULT 'unattempted'`
    - `best_awarded_points numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (best_awarded_points >= 0)`
    - `total_hint_penalty numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (total_hint_penalty >= 0)`
    - `first_attempted_at timestamptz NULL`
    - `last_submitted_at timestamptz NULL`
    - `solved_at timestamptz NULL`
    - `solved_submission_id uuid NULL`
    - Constraints:
      - `UNIQUE (team_id, challenge_id)`
      - `FOREIGN KEY (team_id, event_id) REFERENCES public.teams(id, event_id) ON DELETE CASCADE`
      - `FOREIGN KEY (challenge_id, event_id) REFERENCES public.challenges(id, event_id) ON DELETE CASCADE`
    - Indexes: `idx_tcs_event_team ON (event_id, team_id, status)`

16. **`public.team_hint_unlocks`**
    - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
    - `event_id uuid NOT NULL`
    - `team_id uuid NOT NULL`
    - `hint_id uuid NOT NULL`
    - `idempotency_key uuid NOT NULL`
    - `unlocked_by_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT`
    - `penalty_applied numeric(10, 2) NOT NULL CHECK (penalty_applied >= 0)`
    - `unlocked_at timestamptz NOT NULL DEFAULT now()`
    - Constraints:
      - `UNIQUE (team_id, hint_id)`
      - `UNIQUE (team_id, idempotency_key)`
      - `FOREIGN KEY (team_id, event_id) REFERENCES public.teams(id, event_id) ON DELETE CASCADE`
      - `FOREIGN KEY (hint_id, event_id) REFERENCES public.hints(id, event_id) ON DELETE CASCADE`

17. **`public.submissions`**
    - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
    - `event_id uuid NOT NULL`
    - `team_id uuid NOT NULL`
    - `challenge_id uuid NOT NULL`
    - `submitted_by_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT`
    - `idempotency_key uuid NOT NULL`
    - `attempt_number int NOT NULL CHECK (attempt_number >= 1)`
    - `payload jsonb NOT NULL`
    - `evaluation_status public.submission_eval_status NOT NULL`
    - `raw_score numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (raw_score >= 0)`
    - `awarded_delta numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (awarded_delta >= 0)`
    - `feedback text NULL`
    - `graded_by_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL`
    - `graded_at timestamptz NULL`
    - `effective_elapsed_ms bigint NOT NULL CHECK (effective_elapsed_ms >= 0)`
    - `submitted_at timestamptz NOT NULL DEFAULT now()`
    - Constraints:
      - `UNIQUE (team_id, challenge_id, idempotency_key)`
      - `UNIQUE (team_id, challenge_id, attempt_number)`
      - `FOREIGN KEY (team_id, event_id) REFERENCES public.teams(id, event_id) ON DELETE CASCADE`
      - `FOREIGN KEY (challenge_id, event_id) REFERENCES public.challenges(id, event_id) ON DELETE CASCADE`
    - Indexes:
      - `idx_submissions_event_pending ON (event_id, evaluation_status, submitted_at) WHERE evaluation_status = 'pending_manual'` *(fast manual grading queue)*
      - `idx_submissions_team_challenge ON (team_id, challenge_id, attempt_number DESC)`
      - `idx_submissions_event_submitted_at ON (event_id, submitted_at DESC)`

18. **`public.score_events`** *(IMMUTABLE APPEND-ONLY LEDGER)*
    - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
    - `event_id uuid NOT NULL`
    - `team_id uuid NOT NULL`
    - `source_type public.score_source_type NOT NULL`
    - `source_ref_id uuid NULL`
    - `idempotency_key text NOT NULL`
    - `points_delta numeric(10, 2) NOT NULL`
    - `effective_elapsed_ms bigint NOT NULL DEFAULT 0 CHECK (effective_elapsed_ms >= 0)`
    - `reason text NOT NULL CHECK (char_length(btrim(reason)) >= 1)`
    - `actor_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL`
    - `created_at timestamptz NOT NULL DEFAULT now()`
    - Constraints:
      - `UNIQUE (event_id, team_id, source_type, idempotency_key)`
      - `FOREIGN KEY (team_id, event_id) REFERENCES public.teams(id, event_id) ON DELETE CASCADE`
    - Indexes: `idx_score_events_event_team_time ON (event_id, team_id, created_at)`
    - Trigger: `trg_score_events_immutable` (`BEFORE UPDATE OR DELETE` raises `EXCEPTION 'score_events ledger is append-only'`).

19. **`public.team_score_snapshots`** *(Authoritative trigger-maintained leaderboard read model)*
    - `team_id uuid PRIMARY KEY`
    - `event_id uuid NOT NULL`
    - `raw_ledger_sum numeric(12, 2) NOT NULL DEFAULT 0.00`
    - `effective_score numeric(12, 2) NOT NULL DEFAULT 0.00`
    - `solved_count int NOT NULL DEFAULT 0`
    - `levels_completed_count int NOT NULL DEFAULT 0`
    - `hints_used_count int NOT NULL DEFAULT 0`
    - `wrong_attempts_count int NOT NULL DEFAULT 0`
    - `last_scoring_at timestamptz NULL`
    - `last_scoring_elapsed_ms bigint NULL`
    - `updated_at timestamptz NOT NULL DEFAULT now()`
    - Constraints: `FOREIGN KEY (team_id, event_id) REFERENCES public.teams(id, event_id) ON DELETE CASCADE`
    - Indexes: `idx_snapshots_leaderboard ON (event_id, effective_score DESC, solved_count DESC, last_scoring_elapsed_ms ASC NULLS LAST, wrong_attempts_count ASC, hints_used_count ASC)`

---

### 3.6 Operations, Realtime Signal & Audit Layer

20. **`public.announcements`**
    - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
    - `event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE`
    - `title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160)`
    - `body_markdown text NOT NULL`
    - `severity public.announcement_severity NOT NULL DEFAULT 'info'`
    - `target_audience public.announcement_audience NOT NULL DEFAULT 'all_participants'`
    - `target_team_id uuid NULL`
    - `is_pinned boolean NOT NULL DEFAULT false`
    - `created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL`
    - `published_at timestamptz NOT NULL DEFAULT now()`
    - Constraints:
      - `CHECK (target_audience != 'specific_team' OR target_team_id IS NOT NULL)`
      - `FOREIGN KEY (target_team_id, event_id) REFERENCES public.teams(id, event_id) ON DELETE CASCADE`
    - Indexes: `idx_announcements_event_time ON (event_id, is_pinned DESC, published_at DESC)`

21. **`public.event_leaderboard_signals`** *(Single-row Realtime change emitter per event; updated ONLY when leaderboard is NOT frozen to avoid timing side-channels)*
    - `event_id uuid PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE`
    - `version bigint NOT NULL DEFAULT 0`
    - `updated_at timestamptz NOT NULL DEFAULT now()`

22. **`public.team_join_attempts`** *(Per-user brute-force join throttling without IP false positives on campus Wi-Fi)*
    - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
    - `event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE`
    - `user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE`
    - `succeeded boolean NOT NULL DEFAULT false`
    - `attempted_at timestamptz NOT NULL DEFAULT now()`
    - Indexes: `idx_join_attempts_user_time ON (user_id, event_id, attempted_at DESC)`

23. **`public.audit_logs`** *(IMMUTABLE APPEND-ONLY AUDIT TRAIL)*
    - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
    - `organization_id uuid NULL REFERENCES public.organizations(id) ON DELETE SET NULL`
    - `event_id uuid NULL REFERENCES public.events(id) ON DELETE SET NULL`
    - `actor_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL`
    - `actor_role text NOT NULL`
    - `action text NOT NULL`
    - `target_type text NOT NULL`
    - `target_id uuid NULL`
    - `before_state jsonb NULL`
    - `after_state jsonb NULL`
    - `metadata jsonb NOT NULL DEFAULT '{}'::jsonb`
    - `created_at timestamptz NOT NULL DEFAULT now()`
    - Indexes: `idx_audit_event_time ON (event_id, created_at DESC)`, `idx_audit_org_time ON (organization_id, created_at DESC)`
    - Trigger: `trg_audit_logs_immutable` (`BEFORE UPDATE OR DELETE` raises `EXCEPTION 'audit_logs is append-only'`).

---

## 4. Database Trigger & Consistency Invariants

1. **Append-Only Enforcement**: `score_events` and `audit_logs` reject `UPDATE` and `DELETE` unconditionally.
2. **Snapshot Synchronization**: An `AFTER INSERT` trigger on `score_events` (or deterministic helper executed inside the score-mutating RPC) updates `team_score_snapshots` within the same transaction, clamping `effective_score` using `events.allow_negative_team_score` and recording `last_scoring_elapsed_ms` when `points_delta > 0` and `source_type IN ('challenge_solve', 'partial_upgrade', 'level_bonus', 'manual_adjustment', 'submission_regrade')`.
3. **Automatic `team_score_snapshots` & `event_leaderboard_signals` Bootstrap**: Creating a row in `teams` automatically creates its `0`-score row in `team_score_snapshots`; creating an `events` row automatically creates its `event_leaderboard_signals` row.
4. **Updated-At Maintenance**: Standard `BEFORE UPDATE` trigger updates `updated_at` and increments `version` on `events`, `levels`, and `challenges` when configuration columns change.
5. **No Orphaned Cross-Event Entities**: Composite `(id, event_id)` foreign keys make cross-event corruption impossible even for buggy admin SQL scripts.
