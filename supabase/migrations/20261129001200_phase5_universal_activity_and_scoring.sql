-- ============================================================================
-- Migration: 20261129001200_phase5_universal_activity_and_scoring.sql
-- Purpose:   Create Phase 5 universal activity, attachment storage metadata,
--            versioned submission, and import batch tables with full RLS,
--            audit triggers, immutable history, and authoritative Phase 0
--            scoring ledger integration across challenges, hints, and levels.
-- Depends:   20261129001100_phase5_enums.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Universal Activities & File Storage Schema
-- ----------------------------------------------------------------------------

CREATE TABLE public.activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9_-]{1,36}$'),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 160),
  description text NOT NULL DEFAULT '',
  instructions_markdown text NOT NULL DEFAULT '',
  activity_type public.activity_type NOT NULL,
  custom_type_key text NULL CHECK (custom_type_key IS NULL OR custom_type_key ~ '^[a-z0-9_-]{2,48}$'),
  display_order int NOT NULL CHECK (display_order >= 1),
  is_published boolean NOT NULL DEFAULT false,
  availability_mode text NOT NULL DEFAULT 'scheduled'
    CHECK (availability_mode IN ('scheduled', 'always_open', 'locked', 'closed')),
  starts_at timestamptz NULL,
  ends_at timestamptz NULL,
  prerequisite_activity_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  linked_level_id uuid NULL,
  max_score numeric(10, 2) NOT NULL DEFAULT 100.00 CHECK (max_score >= 0),
  evaluation_mode public.evaluation_mode NOT NULL DEFAULT 'manual',
  allow_resubmission boolean NOT NULL DEFAULT false,
  max_submissions int NULL CHECK (max_submissions IS NULL OR max_submissions >= 1),
  submission_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  evaluation_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  rubric_config jsonb NOT NULL DEFAULT '[]'::jsonb,
  version int NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_activities_id_event UNIQUE (id, event_id),
  CONSTRAINT uq_activities_event_code UNIQUE (event_id, code),
  CONSTRAINT uq_activities_event_order UNIQUE (event_id, display_order) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT fk_activities_linked_level
    FOREIGN KEY (linked_level_id, event_id)
    REFERENCES public.levels(id, event_id)
    ON DELETE SET NULL,
  CONSTRAINT chk_activities_time_window CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at),
  CONSTRAINT chk_activities_sub_cfg_obj CHECK (jsonb_typeof(submission_config) = 'object'),
  CONSTRAINT chk_activities_eval_cfg_obj CHECK (jsonb_typeof(evaluation_config) = 'object'),
  CONSTRAINT chk_activities_rubric_arr CHECK (jsonb_typeof(rubric_config) = 'array'),
  CONSTRAINT chk_activities_no_secrets CHECK (
    submission_config::text !~* '"(expected|expectedAnswer|expectedPassword|expectedHash|correctOptionId|correctOptionIds|acceptedAnswers|answerKey)"'
  )
);

CREATE INDEX idx_activities_event_order
  ON public.activities (event_id, is_published, display_order);

CREATE TABLE public.storage_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_kind public.storage_bucket_kind NOT NULL,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  activity_id uuid NULL,
  team_id uuid NULL,
  storage_path text NOT NULL UNIQUE CHECK (storage_path !~ '(\.\.|^/|\\)'),
  original_filename text NOT NULL CHECK (char_length(btrim(original_filename)) BETWEEN 1 AND 255),
  declared_mime text NOT NULL CHECK (char_length(btrim(declared_mime)) BETWEEN 1 AND 128),
  verified_mime text NOT NULL CHECK (char_length(btrim(verified_mime)) BETWEEN 1 AND 128),
  file_extension text NOT NULL CHECK (file_extension ~ '^[a-z0-9]{1,16}$'),
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  sha256_hex text NOT NULL CHECK (sha256_hex ~ '^[0-9a-f]{64}$'),
  upload_status text NOT NULL DEFAULT 'verified' CHECK (upload_status IN ('pending', 'verified', 'rejected')),
  retention_status public.storage_retention_status NOT NULL DEFAULT 'active',
  retention_expires_at timestamptz NULL,
  uploaded_by_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_storage_objects_id_event UNIQUE (id, event_id),
  CONSTRAINT fk_storage_activity_event
    FOREIGN KEY (activity_id, event_id)
    REFERENCES public.activities(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_storage_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_storage_bucket_team_owner CHECK (
    (bucket_kind = 'event_task_assets' AND team_id IS NULL)
    OR (bucket_kind = 'team_submissions' AND team_id IS NOT NULL)
  )
);

CREATE INDEX idx_storage_objects_event_bucket
  ON public.storage_objects (event_id, bucket_kind, activity_id, team_id, retention_status);

CREATE TABLE public.team_activity_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  team_id uuid NOT NULL,
  activity_id uuid NOT NULL,
  current_status public.activity_submission_status NOT NULL DEFAULT 'not_started',
  submission_count int NOT NULL DEFAULT 0 CHECK (submission_count >= 0),
  best_awarded_points numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (best_awarded_points >= 0),
  latest_submission_id uuid NULL,
  first_started_at timestamptz NULL,
  last_submitted_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_tas_team_activity UNIQUE (team_id, activity_id),
  CONSTRAINT fk_tas_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_tas_activity_event
    FOREIGN KEY (activity_id, event_id)
    REFERENCES public.activities(id, event_id)
    ON DELETE CASCADE
);

CREATE INDEX idx_tas_event_team
  ON public.team_activity_states (event_id, team_id, current_status);

CREATE TABLE public.activity_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  activity_id uuid NOT NULL,
  team_id uuid NOT NULL,
  submitted_by_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL,
  version_number int NOT NULL CHECK (version_number >= 1),
  is_latest boolean NOT NULL DEFAULT true,
  status public.activity_submission_status NOT NULL,
  response_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  external_links jsonb NOT NULL DEFAULT '[]'::jsonb,
  attached_file_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  auto_score numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (auto_score >= 0),
  manual_score numeric(10, 2) NULL CHECK (manual_score IS NULL OR manual_score >= 0),
  awarded_score numeric(10, 2) NOT NULL DEFAULT 0.00 CHECK (awarded_score >= 0),
  rubric_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
  auto_evaluation_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  reviewer_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewer_comments text NULL,
  evaluated_at timestamptz NULL,
  is_result_released boolean NOT NULL DEFAULT false,
  released_at timestamptz NULL,
  effective_elapsed_ms bigint NOT NULL DEFAULT 0 CHECK (effective_elapsed_ms >= 0),
  submitted_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_act_subs_version UNIQUE (team_id, activity_id, version_number),
  CONSTRAINT uq_act_subs_idempotency UNIQUE (team_id, activity_id, idempotency_key),
  CONSTRAINT fk_act_subs_team_event
    FOREIGN KEY (team_id, event_id)
    REFERENCES public.teams(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_act_subs_activity_event
    FOREIGN KEY (activity_id, event_id)
    REFERENCES public.activities(id, event_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_act_subs_response_obj CHECK (jsonb_typeof(response_data) = 'object'),
  CONSTRAINT chk_act_subs_links_arr CHECK (jsonb_typeof(external_links) = 'array'),
  CONSTRAINT chk_act_subs_rubric_obj CHECK (jsonb_typeof(rubric_scores) = 'object'),
  CONSTRAINT chk_act_subs_auto_obj CHECK (jsonb_typeof(auto_evaluation_details) = 'object'),
  CONSTRAINT chk_act_subs_payload_size CHECK (octet_length(response_data::text) <= 262144)
);

ALTER TABLE public.team_activity_states
  ADD CONSTRAINT fk_tas_latest_submission
  FOREIGN KEY (latest_submission_id)
  REFERENCES public.activity_submissions(id)
  ON DELETE SET NULL;

CREATE INDEX idx_act_subs_event_team_latest
  ON public.activity_submissions (event_id, team_id, is_latest, created_at DESC);

CREATE INDEX idx_act_subs_grading_queue
  ON public.activity_submissions (event_id, status, submitted_at DESC)
  WHERE status IN ('submitted', 'under_review', 'revision_requested');

CREATE TABLE public.activity_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  activity_id uuid NULL,
  source_format public.import_source_format NOT NULL,
  source_filename text NOT NULL CHECK (char_length(btrim(source_filename)) BETWEEN 1 AND 255),
  ai_assisted boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'saved_as_draft'
    CHECK (status IN ('previewed', 'saved_as_draft', 'cancelled')),
  total_items int NOT NULL DEFAULT 0 CHECK (total_items >= 0),
  warning_count int NOT NULL DEFAULT 0 CHECK (warning_count >= 0),
  import_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  imported_by_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_import_batches_activity_event
    FOREIGN KEY (activity_id, event_id)
    REFERENCES public.activities(id, event_id)
    ON DELETE SET NULL
);

CREATE INDEX idx_import_batches_event
  ON public.activity_import_batches (event_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. Triggers, Updated-At & Audit Integration
-- ----------------------------------------------------------------------------

CREATE TRIGGER trg_activities_version_updated_at
  BEFORE UPDATE ON public.activities
  FOR EACH ROW EXECUTE FUNCTION public.tg_bump_version_and_updated_at();

CREATE TRIGGER trg_storage_objects_updated_at
  BEFORE UPDATE ON public.storage_objects
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TRIGGER trg_team_activity_states_updated_at
  BEFORE UPDATE ON public.team_activity_states
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE TRIGGER trg_activity_submissions_updated_at
  BEFORE UPDATE ON public.activity_submissions
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- Extend audit_record_change cleanly to support Phase 5 entities
CREATE OR REPLACE FUNCTION public.tg_audit_record_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
  v_actor_role text;
  v_org_id uuid := NULL;
  v_event_id uuid := NULL;
  v_target_id uuid := NULL;
  v_before jsonb := NULL;
  v_after jsonb := NULL;
  v_action text;
BEGIN
  BEGIN
    v_actor_id := COALESCE(
      auth.uid(),
      NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid
    );
  EXCEPTION WHEN OTHERS THEN
    v_actor_id := NULL;
  END;

  v_actor_role := COALESCE(
    NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), ''),
    NULLIF(auth.role(), ''),
    current_user
  );

  v_action := TG_TABLE_NAME || '.' || lower(TG_OP);

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_before := to_jsonb(OLD);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_after := to_jsonb(NEW);
  END IF;

  IF TG_TABLE_NAME = 'challenge_answer_configs' THEN
    IF v_before IS NOT NULL THEN
      v_before := jsonb_build_object(
        'challenge_id', OLD.challenge_id,
        'answer_schema_version', OLD.answer_schema_version,
        'secret_redacted', true
      );
    END IF;
    IF v_after IS NOT NULL THEN
      v_after := jsonb_build_object(
        'challenge_id', NEW.challenge_id,
        'answer_schema_version', NEW.answer_schema_version,
        'secret_redacted', true
      );
    END IF;
    v_event_id := COALESCE(NEW.event_id, OLD.event_id);
    v_target_id := COALESCE(NEW.challenge_id, OLD.challenge_id);
  ELSIF TG_TABLE_NAME = 'events' THEN
    v_org_id := COALESCE(NEW.organization_id, OLD.organization_id);
    v_event_id := COALESCE(NEW.id, OLD.id);
    v_target_id := v_event_id;
  ELSIF TG_TABLE_NAME IN (
    'event_staff',
    'teams',
    'challenges',
    'levels',
    'announcements',
    'activities',
    'storage_objects',
    'activity_submissions',
    'activity_import_batches'
  ) THEN
    v_event_id := COALESCE(NEW.event_id, OLD.event_id);
    v_target_id := COALESCE(NEW.id, OLD.id);
    SELECT e.organization_id INTO v_org_id
    FROM public.events e
    WHERE e.id = v_event_id;
  ELSIF TG_TABLE_NAME = 'organization_members' THEN
    v_org_id := COALESCE(NEW.organization_id, OLD.organization_id);
    v_target_id := COALESCE(NEW.id, OLD.id);
  END IF;

  INSERT INTO public.audit_logs (
    organization_id,
    event_id,
    actor_user_id,
    actor_role,
    action,
    target_type,
    target_id,
    before_state,
    after_state
  ) VALUES (
    v_org_id,
    v_event_id,
    v_actor_id,
    v_actor_role,
    v_action,
    TG_TABLE_NAME,
    v_target_id,
    v_before,
    v_after
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.tg_audit_record_change() FROM PUBLIC;

CREATE TRIGGER trg_audit_activities
  AFTER INSERT OR UPDATE OR DELETE ON public.activities
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_record_change();

CREATE TRIGGER trg_audit_storage_objects
  AFTER INSERT OR UPDATE OR DELETE ON public.storage_objects
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_record_change();

CREATE TRIGGER trg_audit_activity_submissions
  AFTER UPDATE OF status, manual_score, awarded_score, is_result_released ON public.activity_submissions
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_record_change();

CREATE TRIGGER trg_audit_import_batches
  AFTER INSERT ON public.activity_import_batches
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_record_change();

-- ----------------------------------------------------------------------------
-- 3. Row-Level Security & Privilege Isolation on All Phase 5 Tables
-- ----------------------------------------------------------------------------

ALTER TABLE public.activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.storage_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_activity_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_import_batches ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.activities,
  public.storage_objects,
  public.team_activity_states,
  public.activity_submissions,
  public.activity_import_batches
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.activities,
  public.storage_objects,
  public.team_activity_states,
  public.activity_submissions,
  public.activity_import_batches
TO authenticated;

CREATE POLICY activities_select ON public.activities
  FOR SELECT TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin','grader','proctor','viewer']::public.event_staff_role[])
    OR (
      is_published = true
      AND public.my_active_team_id(event_id) IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.id = activities.event_id
          AND e.status IN ('published', 'live', 'paused', 'closed')
      )
    )
  );

CREATE POLICY storage_objects_select ON public.storage_objects
  FOR SELECT TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin','grader','proctor','viewer']::public.event_staff_role[])
    OR (
      retention_status = 'active'
      AND bucket_kind = 'team_submissions'
      AND team_id = public.my_active_team_id(event_id)
    )
    OR (
      retention_status = 'active'
      AND bucket_kind = 'event_task_assets'
      AND public.my_active_team_id(event_id) IS NOT NULL
      AND (
        activity_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.activities a
          WHERE a.id = storage_objects.activity_id
            AND a.event_id = storage_objects.event_id
            AND a.is_published = true
        )
      )
    )
  );

CREATE POLICY team_activity_states_select ON public.team_activity_states
  FOR SELECT TO authenticated
  USING (
    team_id = public.my_active_team_id(event_id)
    OR public.has_event_role(event_id, ARRAY['event_admin','grader','proctor','viewer']::public.event_staff_role[])
  );

CREATE POLICY activity_submissions_select ON public.activity_submissions
  FOR SELECT TO authenticated
  USING (
    team_id = public.my_active_team_id(event_id)
    OR public.has_event_role(event_id, ARRAY['event_admin','grader','proctor','viewer']::public.event_staff_role[])
  );

CREATE POLICY activity_import_batches_select ON public.activity_import_batches
  FOR SELECT TO authenticated
  USING (
    public.has_event_role(event_id, ARRAY['event_admin','grader']::public.event_staff_role[])
  );

-- ----------------------------------------------------------------------------
-- 4. Authoritative Phase 0 Scoring Engine & Snapshot Sync Upgrade
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.tg_sync_score_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw_sum numeric(12, 2);
  v_allow_negative boolean;
  v_effective numeric(12, 2);
  v_is_positive_achievement boolean;
BEGIN
  SELECT e.allow_negative_team_score
  INTO v_allow_negative
  FROM public.events e
  WHERE e.id = NEW.event_id;

  INSERT INTO public.team_score_snapshots (team_id, event_id)
  VALUES (NEW.team_id, NEW.event_id)
  ON CONFLICT (team_id) DO NOTHING;

  PERFORM 1
  FROM public.team_score_snapshots s
  WHERE s.team_id = NEW.team_id
  FOR UPDATE;

  SELECT COALESCE(SUM(se.points_delta), 0.00)
  INTO v_raw_sum
  FROM public.score_events se
  WHERE se.team_id = NEW.team_id
    AND se.event_id = NEW.event_id;

  v_effective := CASE
    WHEN COALESCE(v_allow_negative, false) THEN v_raw_sum
    ELSE GREATEST(0.00, v_raw_sum)
  END;

  v_is_positive_achievement := (
    NEW.points_delta > 0
    AND NEW.source_type IN (
      'challenge_solve',
      'partial_upgrade',
      'level_bonus',
      'manual_adjustment',
      'submission_regrade',
      'activity_solve',
      'activity_upgrade',
      'activity_regrade'
    )
  );

  UPDATE public.team_score_snapshots
  SET
    raw_ledger_sum = v_raw_sum,
    effective_score = v_effective,
    last_scoring_at = CASE
      WHEN v_is_positive_achievement THEN NEW.created_at
      ELSE last_scoring_at
    END,
    last_scoring_elapsed_ms = CASE
      WHEN v_is_positive_achievement THEN NEW.effective_elapsed_ms
      ELSE last_scoring_elapsed_ms
    END,
    updated_at = pg_catalog.now()
  WHERE team_id = NEW.team_id;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_sync_score_snapshot() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.fn_refresh_team_snapshot_metrics(
  p_event_id uuid,
  p_team_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_solved_challenges int := 0;
  v_solved_activities int := 0;
  v_levels_completed int := 0;
  v_hints_used int := 0;
  v_wrong_attempts int := 0;
  v_raw_sum numeric(12, 2) := 0.00;
  v_allow_negative boolean := false;
BEGIN
  SELECT COALESCE(e.allow_negative_team_score, false)
  INTO v_allow_negative
  FROM public.events e
  WHERE e.id = p_event_id;

  SELECT COUNT(*)::int
  INTO v_solved_challenges
  FROM public.team_challenge_states tcs
  WHERE tcs.event_id = p_event_id
    AND tcs.team_id = p_team_id
    AND tcs.status = 'solved';

  SELECT COUNT(*)::int
  INTO v_solved_activities
  FROM public.team_activity_states tas
  WHERE tas.event_id = p_event_id
    AND tas.team_id = p_team_id
    AND tas.current_status IN ('accepted', 'evaluated')
    AND tas.best_awarded_points > 0;

  SELECT COUNT(*)::int
  INTO v_levels_completed
  FROM public.team_level_states tls
  WHERE tls.event_id = p_event_id
    AND tls.team_id = p_team_id
    AND tls.status = 'completed';

  SELECT COUNT(*)::int
  INTO v_hints_used
  FROM public.team_hint_unlocks thu
  WHERE thu.event_id = p_event_id
    AND thu.team_id = p_team_id;

  SELECT COUNT(*)::int
  INTO v_wrong_attempts
  FROM public.submissions s
  WHERE s.event_id = p_event_id
    AND s.team_id = p_team_id
    AND s.evaluation_status = 'incorrect';

  SELECT COALESCE(SUM(se.points_delta), 0.00)
  INTO v_raw_sum
  FROM public.score_events se
  WHERE se.event_id = p_event_id
    AND se.team_id = p_team_id;

  INSERT INTO public.team_score_snapshots (team_id, event_id)
  VALUES (p_team_id, p_event_id)
  ON CONFLICT (team_id) DO NOTHING;

  UPDATE public.team_score_snapshots
  SET
    raw_ledger_sum = v_raw_sum,
    effective_score = CASE WHEN v_allow_negative THEN v_raw_sum ELSE GREATEST(0.00, v_raw_sum) END,
    solved_count = v_solved_challenges + v_solved_activities,
    levels_completed_count = v_levels_completed,
    hints_used_count = v_hints_used,
    wrong_attempts_count = v_wrong_attempts,
    updated_at = pg_catalog.now()
  WHERE team_id = p_team_id AND event_id = p_event_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_refresh_team_snapshot_metrics(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Deterministic Phase 0 scoring formulas helper (`docs/phase-0/04-business-rules-and-calculations.md` §3.1)
CREATE OR REPLACE FUNCTION public.fn_compute_challenge_raw_score(
  p_challenge public.challenges,
  p_event public.events,
  p_team public.teams,
  p_eval public.submission_eval_status,
  p_partial_ratio numeric,
  p_prior_wrong int,
  p_event_elapsed_ms bigint,
  p_level_unlocked_at timestamptz,
  p_now timestamptz
)
RETURNS numeric(10, 2)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_max numeric(10, 2) := COALESCE(p_challenge.max_points, 0.00);
  v_params jsonb := COALESCE(p_challenge.scoring_params, '{}'::jsonb);
  v_decay_type text;
  v_decay_val numeric;
  v_min_pts numeric;
  v_window_sec numeric;
  v_ref_clock text;
  v_elapsed_sec numeric := 0;
  v_ratio numeric;
  v_tier jsonb;
  v_tier_mult numeric := NULL;
BEGIN
  IF p_eval IN ('incorrect', 'pending_manual', 'invalidated') OR v_max <= 0 THEN
    RETURN 0.00;
  END IF;

  IF p_challenge.scoring_mode = 'partial_credit' THEN
    v_ratio := GREATEST(0.0, LEAST(1.0, COALESCE(p_partial_ratio, CASE WHEN p_eval = 'correct' THEN 1.0 ELSE 0.0 END)));
    RETURN LEAST(v_max, GREATEST(0.00, ROUND(v_max * v_ratio, 2)));
  END IF;

  IF p_eval = 'partial' THEN
    v_ratio := GREATEST(0.0, LEAST(1.0, COALESCE(p_partial_ratio, 0.5)));
    RETURN LEAST(v_max, GREATEST(0.00, ROUND(v_max * v_ratio, 2)));
  END IF;

  CASE p_challenge.scoring_mode
    WHEN 'fixed' THEN
      RETURN ROUND(v_max, 2);

    WHEN 'attempt_decay' THEN
      v_decay_type := COALESCE(NULLIF(v_params ->> 'decayType', ''), NULLIF(v_params ->> 'decay_type', ''), 'linear');
      v_decay_val := COALESCE(NULLIF(v_params ->> 'decayValue', '')::numeric, NULLIF(v_params ->> 'decay_value', '')::numeric, 10);
      v_min_pts := COALESCE(NULLIF(v_params ->> 'minPoints', '')::numeric, NULLIF(v_params ->> 'min_points', '')::numeric, 0);
      v_min_pts := LEAST(v_max, GREATEST(0, v_min_pts));
      IF v_decay_type = 'percentage' THEN
        RETURN GREATEST(v_min_pts, ROUND(v_max * GREATEST(0, 1 - (GREATEST(0, p_prior_wrong) * v_decay_val / 100.0)), 2));
      ELSE
        RETURN GREATEST(v_min_pts, ROUND(v_max - (GREATEST(0, p_prior_wrong) * v_decay_val), 2));
      END IF;

    WHEN 'time_decay' THEN
      v_ref_clock := COALESCE(NULLIF(v_params ->> 'referenceClock', ''), NULLIF(v_params ->> 'reference_clock', ''), 'event_elapsed');
      IF v_ref_clock = 'level_elapsed' AND p_level_unlocked_at IS NOT NULL THEN
        v_elapsed_sec := GREATEST(0, EXTRACT(EPOCH FROM (p_now - p_level_unlocked_at)));
      ELSIF v_ref_clock = 'team_elapsed' AND p_team.started_at IS NOT NULL THEN
        v_elapsed_sec := GREATEST(0, EXTRACT(EPOCH FROM (p_now - p_team.started_at)) - (GREATEST(0, p_event.accumulated_pause_ms - p_team.pause_baseline_ms) / 1000.0));
      ELSE
        v_elapsed_sec := GREATEST(0, COALESCE(p_event_elapsed_ms, 0) / 1000.0);
      END IF;

      v_window_sec := COALESCE(
        NULLIF(v_params ->> 'decayWindowSeconds', '')::numeric,
        NULLIF(v_params ->> 'decay_window_seconds', '')::numeric,
        NULLIF(p_event.team_duration_seconds, 0)::numeric,
        3600
      );
      v_window_sec := GREATEST(1, v_window_sec);
      v_min_pts := COALESCE(NULLIF(v_params ->> 'minPoints', '')::numeric, NULLIF(v_params ->> 'min_points', '')::numeric, ROUND(v_max * 0.30, 2));
      v_min_pts := LEAST(v_max, GREATEST(0, v_min_pts));

      IF COALESCE(v_params ->> 'decayCurve', v_params ->> 'decay_curve') = 'step_tiers'
         AND jsonb_typeof(COALESCE(v_params -> 'stepTiers', v_params -> 'step_tiers')) = 'array' THEN
        FOR v_tier IN
          SELECT elem FROM jsonb_array_elements(COALESCE(v_params -> 'stepTiers', v_params -> 'step_tiers')) AS elem
          ORDER BY COALESCE((elem ->> 'withinSeconds')::numeric, (elem ->> 'within_seconds')::numeric, 999999) ASC
        LOOP
          IF v_elapsed_sec <= COALESCE((v_tier ->> 'withinSeconds')::numeric, (v_tier ->> 'within_seconds')::numeric, 0) THEN
            v_tier_mult := COALESCE((v_tier ->> 'multiplier')::numeric, 1);
            EXIT;
          END IF;
        END LOOP;
        IF v_tier_mult IS NOT NULL THEN
          RETURN LEAST(v_max, GREATEST(v_min_pts, ROUND(v_max * v_tier_mult, 2)));
        END IF;
        RETURN v_min_pts;
      END IF;

      v_ratio := LEAST(1.0, GREATEST(0.0, v_elapsed_sec / v_window_sec));
      RETURN LEAST(v_max, GREATEST(v_min_pts, ROUND(v_min_pts + (v_max - v_min_pts) * (1.0 - v_ratio), 2)));

    ELSE
      RETURN ROUND(v_max, 2);
  END CASE;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_compute_challenge_raw_score(
  public.challenges, public.events, public.teams, public.submission_eval_status, numeric, int, bigint, timestamptz, timestamptz
) FROM PUBLIC, anon, authenticated;

-- Upgrade fn_sync_team_level_progression to credit authoritative level_bonus_points cleanly once
CREATE OR REPLACE FUNCTION public.fn_sync_team_level_progression(
  p_event_id uuid,
  p_team_id uuid
)
RETURNS uuid[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := pg_catalog.now();
  v_event public.events;
  v_team public.teams;
  v_lvl public.levels;
  v_prev_level_id uuid;
  v_state_status public.team_level_status;
  v_bonus_awarded boolean := false;
  v_should_unlock boolean;
  v_should_complete boolean;
  v_changed boolean := true;
  v_newly_unlocked uuid[] := ARRAY[]::uuid[];
  v_team_score numeric(12, 2) := 0.00;
  v_min_solves int;
  v_min_score numeric(12, 2);
  v_prereq_id uuid;
  v_prereq_solves int;
  v_required_total int;
  v_required_solved int;
  v_all_total int;
  v_all_solved int;
  v_unlock_at timestamptz;
  v_elapsed_ms bigint := 0;
BEGIN
  SELECT * INTO v_event FROM public.events e WHERE e.id = p_event_id;
  SELECT * INTO v_team FROM public.teams t WHERE t.id = p_team_id AND t.event_id = p_event_id;

  IF v_event.id IS NULL OR v_team.id IS NULL THEN
    RETURN v_newly_unlocked;
  END IF;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RETURN v_newly_unlocked;
  END IF;

  IF v_event.actual_start_at IS NOT NULL THEN
    v_elapsed_ms := GREATEST(
      0,
      FLOOR(EXTRACT(EPOCH FROM (v_now - v_event.actual_start_at)) * 1000)::bigint - v_event.accumulated_pause_ms
    );
  END IF;

  WHILE v_changed LOOP
    v_changed := false;
    v_prev_level_id := NULL;

    SELECT COALESCE(s.effective_score, 0.00)
    INTO v_team_score
    FROM public.team_score_snapshots s
    WHERE s.team_id = p_team_id AND s.event_id = p_event_id;

    FOR v_lvl IN
      SELECT *
      FROM public.levels l
      WHERE l.event_id = p_event_id
        AND l.is_published = true
      ORDER BY l.sort_order ASC
    LOOP
      SELECT tls.status, tls.bonus_awarded
      INTO v_state_status, v_bonus_awarded
      FROM public.team_level_states tls
      WHERE tls.event_id = p_event_id
        AND tls.team_id = p_team_id
        AND tls.level_id = v_lvl.id;

      IF COALESCE(v_state_status, 'locked') = 'locked' AND v_event.status = 'live' THEN
        v_should_unlock := false;

        IF v_event.progression_mode = 'free'
           AND v_lvl.unlock_policy NOT IN ('manual_only', 'scheduled_time') THEN
          v_should_unlock := true;
        ELSE
          CASE v_lvl.unlock_policy
            WHEN 'immediate' THEN
              v_should_unlock := true;
            WHEN 'previous_level_completed' THEN
              IF v_lvl.unlock_threshold ? 'requiredLevelIds'
                 AND jsonb_typeof(v_lvl.unlock_threshold -> 'requiredLevelIds') = 'array'
                 AND jsonb_array_length(v_lvl.unlock_threshold -> 'requiredLevelIds') > 0 THEN
                SELECT NOT EXISTS (
                  SELECT 1
                  FROM jsonb_array_elements_text(v_lvl.unlock_threshold -> 'requiredLevelIds') AS req(lid)
                  WHERE NOT EXISTS (
                    SELECT 1
                    FROM public.team_level_states tls2
                    WHERE tls2.event_id = p_event_id
                      AND tls2.team_id = p_team_id
                      AND tls2.level_id = req.lid::uuid
                      AND tls2.status = 'completed'
                  )
                )
                INTO v_should_unlock;
              ELSIF v_prev_level_id IS NULL THEN
                v_should_unlock := true;
              ELSE
                SELECT EXISTS (
                  SELECT 1
                  FROM public.team_level_states tls2
                  WHERE tls2.event_id = p_event_id
                    AND tls2.team_id = p_team_id
                    AND tls2.level_id = v_prev_level_id
                    AND tls2.status = 'completed'
                )
                INTO v_should_unlock;
              END IF;
            WHEN 'previous_level_min_solves' THEN
              v_min_solves := GREATEST(
                1,
                COALESCE(NULLIF(v_lvl.unlock_threshold ->> 'minSolves', '')::int, 1)
              );
              v_prereq_id := COALESCE(
                NULLIF(v_lvl.unlock_threshold ->> 'prerequisiteLevelId', '')::uuid,
                v_prev_level_id
              );
              IF v_prereq_id IS NULL THEN
                v_should_unlock := true;
              ELSE
                SELECT COUNT(*)::int
                INTO v_prereq_solves
                FROM public.team_challenge_states tcs
                JOIN public.challenges c ON c.id = tcs.challenge_id AND c.event_id = tcs.event_id
                WHERE tcs.event_id = p_event_id
                  AND tcs.team_id = p_team_id
                  AND c.level_id = v_prereq_id
                  AND c.is_published = true
                  AND (
                    tcs.status = 'solved'
                    OR (c.advance_on_manual_submit = true AND tcs.status = 'pending_manual_review')
                  );
                v_should_unlock := (v_prereq_solves >= v_min_solves);
              END IF;
            WHEN 'min_event_score' THEN
              v_min_score := COALESCE(NULLIF(v_lvl.unlock_threshold ->> 'minScore', '')::numeric, 0);
              v_should_unlock := (v_team_score >= v_min_score);
            WHEN 'scheduled_time' THEN
              v_unlock_at := NULLIF(v_lvl.unlock_threshold ->> 'unlockAt', '')::timestamptz;
              v_should_unlock := (v_unlock_at IS NOT NULL AND v_now >= v_unlock_at);
            WHEN 'manual_only' THEN
              v_should_unlock := false;
          END CASE;
        END IF;

        IF v_should_unlock THEN
          INSERT INTO public.team_level_states (
            event_id, team_id, level_id, status, unlocked_at, pause_baseline_ms, unlock_source
          )
          VALUES (
            p_event_id, p_team_id, v_lvl.id, 'unlocked', v_now, v_event.accumulated_pause_ms, 'system_rule'
          )
          ON CONFLICT (team_id, level_id)
          DO UPDATE SET
            status = CASE
              WHEN public.team_level_states.status = 'locked' THEN 'unlocked'::public.team_level_status
              ELSE public.team_level_states.status
            END,
            unlocked_at = COALESCE(public.team_level_states.unlocked_at, EXCLUDED.unlocked_at),
            unlock_source = COALESCE(public.team_level_states.unlock_source, 'system_rule');

          v_state_status := 'unlocked';
          v_newly_unlocked := array_append(v_newly_unlocked, v_lvl.id);
          v_changed := true;
        END IF;
      END IF;

      IF v_state_status = 'unlocked' THEN
        v_should_complete := false;

        SELECT
          COUNT(*) FILTER (WHERE c.is_published = true AND c.is_required = true)::int,
          COUNT(*) FILTER (
            WHERE c.is_published = true
              AND c.is_required = true
              AND (
                tcs.status = 'solved'
                OR (c.advance_on_manual_submit = true AND tcs.status = 'pending_manual_review')
              )
          )::int,
          COUNT(*) FILTER (WHERE c.is_published = true)::int,
          COUNT(*) FILTER (
            WHERE c.is_published = true
              AND (
                tcs.status = 'solved'
                OR (c.advance_on_manual_submit = true AND tcs.status = 'pending_manual_review')
              )
          )::int
        INTO v_required_total, v_required_solved, v_all_total, v_all_solved
        FROM public.challenges c
        LEFT JOIN public.team_challenge_states tcs
          ON tcs.challenge_id = c.id
         AND tcs.team_id = p_team_id
         AND tcs.event_id = c.event_id
        WHERE c.event_id = p_event_id
          AND c.level_id = v_lvl.id;

        IF v_lvl.completion_rule = 'all_required' THEN
          IF v_required_total > 0 AND v_required_solved >= v_required_total THEN
            v_should_complete := true;
          ELSIF v_required_total = 0 AND v_all_total > 0 AND v_all_solved >= v_all_total THEN
            v_should_complete := true;
          END IF;
        ELSIF v_lvl.completion_rule = 'all_challenges' THEN
          IF v_all_total > 0 AND v_all_solved >= v_all_total THEN
            v_should_complete := true;
          END IF;
        ELSIF v_lvl.completion_rule = 'min_required_count' THEN
          IF v_all_solved >= GREATEST(1, COALESCE(v_lvl.required_solve_count, 1)) THEN
            v_should_complete := true;
          END IF;
        END IF;

        IF v_should_complete THEN
          UPDATE public.team_level_states
          SET
            status = 'completed',
            completed_at = COALESCE(completed_at, v_now),
            bonus_awarded = CASE WHEN v_lvl.level_bonus_points > 0 THEN true ELSE bonus_awarded END
          WHERE event_id = p_event_id
            AND team_id = p_team_id
            AND level_id = v_lvl.id
            AND status = 'unlocked';

          IF v_lvl.level_bonus_points > 0 AND NOT COALESCE(v_bonus_awarded, false) THEN
            INSERT INTO public.score_events (
              event_id,
              team_id,
              source_type,
              source_ref_id,
              idempotency_key,
              points_delta,
              effective_elapsed_ms,
              reason
            )
            VALUES (
              p_event_id,
              p_team_id,
              'level_bonus',
              v_lvl.id,
              'level_bonus:' || v_lvl.id::text,
              v_lvl.level_bonus_points,
              v_elapsed_ms,
              'Completed level ' || v_lvl.code || ' (' || v_lvl.title || ')'
            )
            ON CONFLICT (event_id, team_id, source_type, idempotency_key) DO NOTHING;
          END IF;

          v_changed := true;
        END IF;
      END IF;

      v_prev_level_id := v_lvl.id;
    END LOOP;
  END LOOP;

  RETURN v_newly_unlocked;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_sync_team_level_progression(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Upgrade rpc_validate_challenge_response with full authoritative Phase 0 scoring & ledger integration
CREATE OR REPLACE FUNCTION public.rpc_validate_challenge_response(
  p_event_id uuid,
  p_challenge_id uuid,
  p_idempotency_key uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_team_id uuid;
  v_event public.events;
  v_team public.teams;
  v_challenge public.challenges;
  v_level public.levels;
  v_tls public.team_level_states;
  v_tcs public.team_challenge_states;
  v_existing public.submissions;
  v_cfg public.challenge_answer_configs;
  v_remaining_ms bigint;
  v_effective_attempt_limit int;
  v_effective_cooldown int;
  v_elapsed_ms bigint := 0;
  v_attempt_no int;
  v_eval public.submission_eval_status := 'incorrect';
  v_next_chg_status public.team_challenge_status := 'in_progress';
  v_feedback text := '';
  v_sub_id uuid;
  v_newly_unlocked uuid[];
  v_num_val numeric;
  v_expected_num numeric;
  v_tol numeric;
  v_tol_type text;
  v_submitted_text text;
  v_expected_text text;
  v_accepted boolean := false;
  v_trim boolean;
  v_case_sensitive boolean;
  v_collapse_ws boolean;
  v_item text;
  v_selected_ids text[];
  v_expected_ids text[];
  v_req_id uuid;
  v_prereq_ok boolean := true;
  v_expected_hash text;
  v_min_chars int;
  v_max_chars int;
  v_true_pos int := 0;
  v_false_pos int := 0;
  v_opt_total int := 0;
  v_partial_formula text;
  v_partial_ratio numeric := NULL;
  v_raw_score numeric(10, 2) := 0.00;
  v_effective_raw numeric(10, 2) := 0.00;
  v_awarded_delta numeric(10, 2) := 0.00;
  v_prior_wrong int := 0;
  v_effective_score numeric(12, 2) := 0.00;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_idempotency_key IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: idempotency key and object payload are required' USING ERRCODE = 'P0001';
  END IF;

  v_team_id := public.my_active_team_id(p_event_id);
  IF v_team_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: active team membership required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR SHARE;
  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id AND event_id = p_event_id FOR UPDATE;

  IF v_event.id IS NULL OR v_team.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: event or team unavailable' USING ERRCODE = 'P0001';
  END IF;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RAISE EXCEPTION 'TEAM_DISQUALIFIED: team is disabled or disqualified' USING ERRCODE = '42501';
  END IF;

  IF v_event.status = 'paused' THEN
    RAISE EXCEPTION 'EVENT_PAUSED: competition is paused by administrators' USING ERRCODE = 'P0001';
  END IF;

  IF v_event.status <> 'live' THEN
    RAISE EXCEPTION 'EVENT_NOT_LIVE: submissions are only accepted while live' USING ERRCODE = 'P0001';
  END IF;

  IF v_team.started_at IS NULL THEN
    UPDATE public.teams
    SET
      started_at = v_now,
      pause_baseline_ms = v_event.accumulated_pause_ms,
      status = 'active'
    WHERE id = v_team.id;
    SELECT * INTO v_team FROM public.teams WHERE id = v_team.id;
  END IF;

  v_remaining_ms := public.fn_compute_event_remaining_ms(v_event, v_team, v_now);
  IF v_remaining_ms IS NOT NULL AND v_remaining_ms <= 0 THEN
    RAISE EXCEPTION 'TIME_EXPIRED: remaining competition time has elapsed' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_challenge
  FROM public.challenges c
  WHERE c.id = p_challenge_id
    AND c.event_id = p_event_id;

  IF v_challenge.id IS NULL OR v_challenge.is_published = false THEN
    RAISE EXCEPTION 'CHALLENGE_UNPUBLISHED: challenge is unavailable' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_level FROM public.levels l WHERE l.id = v_challenge.level_id AND l.event_id = p_event_id;
  IF v_level.id IS NULL OR v_level.is_published = false THEN
    RAISE EXCEPTION 'CHALLENGE_UNPUBLISHED: level is not published' USING ERRCODE = 'P0001';
  END IF;

  PERFORM public.fn_sync_team_level_progression(p_event_id, v_team_id);

  SELECT *
  INTO v_tls
  FROM public.team_level_states tls
  WHERE tls.event_id = p_event_id
    AND tls.team_id = v_team_id
    AND tls.level_id = v_level.id;

  IF v_tls.id IS NULL OR v_tls.status = 'locked' THEN
    RAISE EXCEPTION 'LEVEL_LOCKED: level must be unlocked before submitting' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.team_challenge_states (event_id, team_id, challenge_id)
  VALUES (p_event_id, v_team_id, p_challenge_id)
  ON CONFLICT (team_id, challenge_id) DO NOTHING;

  SELECT *
  INTO v_tcs
  FROM public.team_challenge_states tcs
  WHERE tcs.event_id = p_event_id
    AND tcs.team_id = v_team_id
    AND tcs.challenge_id = p_challenge_id
  FOR UPDATE;

  SELECT *
  INTO v_existing
  FROM public.submissions s
  WHERE s.team_id = v_team_id
    AND s.challenge_id = p_challenge_id
    AND s.idempotency_key = p_idempotency_key;

  v_effective_attempt_limit := COALESCE(v_challenge.attempt_limit, v_event.default_attempt_limit);
  v_effective_cooldown := COALESCE(v_challenge.cooldown_seconds, v_event.default_cooldown_seconds, 0);

  IF v_existing.id IS NOT NULL THEN
    IF v_existing.payload IS DISTINCT FROM p_payload THEN
      RAISE EXCEPTION 'IDEMPOTENCY_PAYLOAD_MISMATCH: idempotency key already used with a different payload'
        USING ERRCODE = 'P0001';
    END IF;

    SELECT COALESCE(s.effective_score, 0.00)
    INTO v_effective_score
    FROM public.team_score_snapshots s
    WHERE s.team_id = v_team_id AND s.event_id = p_event_id;

    RETURN jsonb_build_object(
      'idempotentReplay', true,
      'submissionId', v_existing.id,
      'challengeId', p_challenge_id,
      'attemptNumber', v_existing.attempt_number,
      'evaluationStatus', v_existing.evaluation_status,
      'challengeStatus', v_tcs.status,
      'attemptsUsed', v_tcs.attempts_used,
      'attemptsRemaining', CASE
        WHEN v_effective_attempt_limit IS NULL THEN NULL
        ELSE GREATEST(0, v_effective_attempt_limit - v_tcs.attempts_used)
      END,
      'cooldownUntil', NULL,
      'feedback', v_existing.feedback,
      'rawScore', v_existing.raw_score,
      'awardedDelta', v_existing.awarded_delta,
      'effectiveTeamScore', v_effective_score,
      'newlyUnlockedLevelIds', '[]'::jsonb
    );
  END IF;

  IF v_tcs.status = 'solved' AND v_challenge.allow_resubmit_after_solve = false THEN
    RAISE EXCEPTION 'ALREADY_SOLVED: challenge has already been solved' USING ERRCODE = 'P0001';
  END IF;

  IF v_tcs.status = 'pending_manual_review' THEN
    RAISE EXCEPTION 'PENDING_MANUAL_EXISTS: a submission is already awaiting manual review' USING ERRCODE = 'P0001';
  END IF;

  IF v_effective_attempt_limit IS NOT NULL AND v_tcs.attempts_used >= v_effective_attempt_limit THEN
    RAISE EXCEPTION 'ATTEMPT_LIMIT_REACHED: no remaining attempts for this challenge' USING ERRCODE = 'P0001';
  END IF;

  IF v_tcs.last_submitted_at IS NOT NULL
     AND v_effective_cooldown > 0
     AND (v_tcs.last_submitted_at + (v_effective_cooldown * interval '1 second')) > v_now THEN
    RAISE EXCEPTION 'COOLDOWN_ACTIVE: please wait before submitting another attempt' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_cfg
  FROM public.challenge_answer_configs cac
  WHERE cac.challenge_id = p_challenge_id
    AND cac.event_id = p_event_id;

  CASE v_challenge.question_type
    WHEN 'numeric' THEN
      BEGIN
        v_num_val := (p_payload ->> 'value')::numeric;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: numeric value is required' USING ERRCODE = 'P0001';
      END;
      IF v_cfg.validation_config IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: answer configuration missing for challenge' USING ERRCODE = 'P0001';
      END IF;
      v_expected_num := (v_cfg.validation_config ->> 'expected')::numeric;
      v_tol := COALESCE((v_cfg.validation_config ->> 'tolerance')::numeric, 0);
      v_tol_type := COALESCE(v_cfg.validation_config ->> 'toleranceType', 'absolute');
      IF v_tol_type = 'relative' THEN
        v_accepted := (ABS(v_num_val - v_expected_num) <= (ABS(v_expected_num) * v_tol));
      ELSE
        v_accepted := (ABS(v_num_val - v_expected_num) <= v_tol);
      END IF;
      IF v_accepted THEN
        v_eval := 'correct';
        v_feedback := 'Answer verified.';
      ELSE
        v_eval := 'incorrect';
        v_feedback := 'Submitted numeric value does not match expected criteria.';
      END IF;

    WHEN 'text', 'code_output' THEN
      v_submitted_text := NULLIF(p_payload ->> 'text', '');
      IF v_submitted_text IS NULL AND v_challenge.question_type = 'code_output' THEN
        v_submitted_text := NULLIF(p_payload ->> 'output', '');
      END IF;
      IF v_submitted_text IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: non-empty response text is required' USING ERRCODE = 'P0001';
      END IF;
      v_trim := COALESCE((v_cfg.validation_config ->> 'trimWhitespace')::boolean, true);
      v_case_sensitive := COALESCE((v_cfg.validation_config ->> 'caseSensitive')::boolean, false);
      v_collapse_ws := COALESCE((v_cfg.validation_config ->> 'collapseWhitespace')::boolean, false);
      v_submitted_text := public.fn_normalize_text_for_compare(
        v_submitted_text, v_trim, v_case_sensitive, v_collapse_ws
      );

      IF v_cfg.validation_config ? 'acceptedAnswers'
         AND jsonb_typeof(v_cfg.validation_config -> 'acceptedAnswers') = 'array' THEN
        FOR v_item IN
          SELECT val FROM jsonb_array_elements_text(v_cfg.validation_config -> 'acceptedAnswers') AS val
        LOOP
          IF v_submitted_text = public.fn_normalize_text_for_compare(
            v_item, v_trim, v_case_sensitive, v_collapse_ws
          ) THEN
            v_accepted := true;
            EXIT;
          END IF;
        END LOOP;
      ELSIF v_cfg.validation_config ? 'expected' THEN
        v_expected_text := public.fn_normalize_text_for_compare(
          v_cfg.validation_config ->> 'expected', v_trim, v_case_sensitive, v_collapse_ws
        );
        v_accepted := (v_submitted_text = v_expected_text);
      END IF;

      IF v_accepted THEN
        v_eval := 'correct';
        v_feedback := 'Response verified.';
      ELSE
        v_eval := 'incorrect';
        v_feedback := 'Submitted response does not match expected output.';
      END IF;

    WHEN 'code_correction' THEN
      v_submitted_text := NULLIF(p_payload ->> 'code', '');
      IF v_submitted_text IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: corrected code snippet is required' USING ERRCODE = 'P0001';
      END IF;

      IF v_challenge.evaluation_mode = 'manual' THEN
        v_eval := 'pending_manual';
        v_feedback := 'Submitted for manual review.';
      ELSE
        v_trim := COALESCE((v_cfg.validation_config ->> 'trimWhitespace')::boolean, true);
        v_case_sensitive := COALESCE((v_cfg.validation_config ->> 'caseSensitive')::boolean, true);
        v_collapse_ws := COALESCE((v_cfg.validation_config ->> 'collapseWhitespace')::boolean, true);
        v_submitted_text := public.fn_normalize_text_for_compare(
          v_submitted_text, v_trim, v_case_sensitive, v_collapse_ws
        );
        IF v_cfg.validation_config ? 'acceptedCodes'
           AND jsonb_typeof(v_cfg.validation_config -> 'acceptedCodes') = 'array' THEN
          FOR v_item IN
            SELECT val FROM jsonb_array_elements_text(v_cfg.validation_config -> 'acceptedCodes') AS val
          LOOP
            IF v_submitted_text = public.fn_normalize_text_for_compare(
              v_item, v_trim, v_case_sensitive, v_collapse_ws
            ) THEN
              v_accepted := true;
              EXIT;
            END IF;
          END LOOP;
        ELSIF v_cfg.validation_config ? 'expectedCode' THEN
          v_accepted := (
            v_submitted_text = public.fn_normalize_text_for_compare(
              v_cfg.validation_config ->> 'expectedCode', v_trim, v_case_sensitive, v_collapse_ws
            )
          );
        END IF;

        IF v_accepted THEN
          v_eval := 'correct';
          v_feedback := 'Code correction verified.';
        ELSIF v_challenge.evaluation_mode = 'hybrid' THEN
          v_eval := 'pending_manual';
          v_feedback := 'Queued for organizer review.';
        ELSE
          v_eval := 'incorrect';
          v_feedback := 'Submitted correction did not satisfy automated checks.';
        END IF;
      END IF;

    WHEN 'multiple_choice' THEN
      v_submitted_text := NULLIF(btrim(p_payload ->> 'optionId'), '');
      IF v_submitted_text IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: an option must be selected' USING ERRCODE = 'P0001';
      END IF;
      IF v_submitted_text = COALESCE(v_cfg.validation_config ->> 'correctOptionId', '') THEN
        v_eval := 'correct';
        v_feedback := 'Selection verified.';
      ELSE
        v_eval := 'incorrect';
        v_feedback := 'Selected option is incorrect.';
      END IF;

    WHEN 'multi_select' THEN
      IF jsonb_typeof(p_payload -> 'optionIds') <> 'array' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: optionIds array is required' USING ERRCODE = 'P0001';
      END IF;

      SELECT COALESCE(ARRAY_AGG(DISTINCT x ORDER BY x), ARRAY[]::text[])
      INTO v_selected_ids
      FROM jsonb_array_elements_text(p_payload -> 'optionIds') AS x;

      IF array_length(v_selected_ids, 1) IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: select at least one option' USING ERRCODE = 'P0001';
      END IF;

      SELECT COALESCE(ARRAY_AGG(DISTINCT x ORDER BY x), ARRAY[]::text[])
      INTO v_expected_ids
      FROM jsonb_array_elements_text(v_cfg.validation_config -> 'correctOptionIds') AS x;

      IF v_selected_ids = v_expected_ids THEN
        v_eval := 'correct';
        v_partial_ratio := 1.0;
        v_feedback := 'All selections verified.';
      ELSIF v_challenge.scoring_mode = 'partial_credit' AND COALESCE(array_length(v_expected_ids, 1), 0) > 0 THEN
        SELECT COUNT(*)::int INTO v_true_pos
        FROM unnest(v_selected_ids) AS sel
        WHERE sel = ANY(v_expected_ids);

        SELECT COUNT(*)::int INTO v_false_pos
        FROM unnest(v_selected_ids) AS sel
        WHERE NOT (sel = ANY(v_expected_ids));

        v_opt_total := COALESCE(jsonb_array_length(v_challenge.options_json), array_length(v_expected_ids, 1));
        v_partial_formula := COALESCE(v_cfg.validation_config ->> 'partialFormula', 'net_accuracy');

        IF v_partial_formula = 'proportional_penalized' THEN
          v_partial_ratio := GREATEST(
            0.0,
            (v_true_pos::numeric / array_length(v_expected_ids, 1))
            - (v_false_pos::numeric / GREATEST(1, v_opt_total - array_length(v_expected_ids, 1)))
          );
        ELSIF v_partial_formula = 'all_or_nothing' THEN
          v_partial_ratio := 0.0;
        ELSE
          v_partial_ratio := GREATEST(0.0, (v_true_pos - v_false_pos)::numeric / array_length(v_expected_ids, 1));
        END IF;

        IF v_partial_ratio >= 1.0 THEN
          v_eval := 'correct';
          v_feedback := 'All selections verified.';
        ELSIF v_partial_ratio > 0.0 THEN
          v_eval := 'partial';
          v_feedback := 'Partial findings verified.';
        ELSE
          v_eval := 'incorrect';
          v_feedback := 'Selection set does not match expected findings.';
        END IF;
      ELSE
        v_eval := 'incorrect';
        v_feedback := 'Selection set does not match expected findings.';
      END IF;

    WHEN 'long_form' THEN
      v_submitted_text := COALESCE(p_payload ->> 'text', '');
      v_min_chars := COALESCE((v_challenge.challenge_config ->> 'minChars')::int, 1);
      v_max_chars := COALESCE((v_challenge.challenge_config ->> 'maxChars')::int, 20000);
      IF char_length(btrim(v_submitted_text)) < v_min_chars THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: response must be at least % character(s)', v_min_chars USING ERRCODE = 'P0001';
      END IF;
      IF char_length(v_submitted_text) > v_max_chars THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: response exceeds % character limit', v_max_chars USING ERRCODE = 'P0001';
      END IF;
      v_eval := 'pending_manual';
      v_feedback := 'Submitted for manual evaluation.';

    WHEN 'final_password' THEN
      v_submitted_text := NULLIF(p_payload ->> 'password', '');
      IF v_submitted_text IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: final passcode is required' USING ERRCODE = 'P0001';
      END IF;

      IF v_cfg.validation_config ? 'requiredLevelIds'
         AND jsonb_typeof(v_cfg.validation_config -> 'requiredLevelIds') = 'array' THEN
        FOR v_req_id IN
          SELECT val::uuid FROM jsonb_array_elements_text(v_cfg.validation_config -> 'requiredLevelIds') AS val
        LOOP
          IF NOT EXISTS (
            SELECT 1 FROM public.team_level_states dep_lvl
            WHERE dep_lvl.event_id = p_event_id AND dep_lvl.team_id = v_team_id
              AND dep_lvl.level_id = v_req_id AND dep_lvl.status = 'completed'
          ) THEN
            v_prereq_ok := false;
            EXIT;
          END IF;
        END LOOP;
      END IF;

      IF v_prereq_ok
         AND v_cfg.validation_config ? 'requiredChallengeIds'
         AND jsonb_typeof(v_cfg.validation_config -> 'requiredChallengeIds') = 'array' THEN
        FOR v_req_id IN
          SELECT val::uuid FROM jsonb_array_elements_text(v_cfg.validation_config -> 'requiredChallengeIds') AS val
        LOOP
          IF NOT EXISTS (
            SELECT 1 FROM public.team_challenge_states dep
            WHERE dep.event_id = p_event_id AND dep.team_id = v_team_id
              AND dep.challenge_id = v_req_id AND dep.status = 'solved'
          ) THEN
            v_prereq_ok := false;
            EXIT;
          END IF;
        END LOOP;
      END IF;

      IF NOT v_prereq_ok THEN
        v_eval := 'incorrect';
        v_feedback := 'Final challenge dependencies are incomplete. Solve prerequisite challenges first.';
      ELSE
        v_trim := COALESCE((v_cfg.validation_config ->> 'trimWhitespace')::boolean, true);
        v_case_sensitive := COALESCE((v_cfg.validation_config ->> 'caseSensitive')::boolean, true);
        v_submitted_text := public.fn_normalize_text_for_compare(
          v_submitted_text, v_trim, v_case_sensitive, false
        );

        v_expected_hash := NULLIF(v_cfg.validation_config ->> 'expectedHash', '');
        IF v_expected_hash IS NOT NULL THEN
          v_accepted := (extensions.crypt(v_submitted_text, v_expected_hash) = v_expected_hash);
        ELSIF v_cfg.validation_config ? 'expectedPassword' THEN
          v_accepted := (
            v_submitted_text = public.fn_normalize_text_for_compare(
              v_cfg.validation_config ->> 'expectedPassword', v_trim, v_case_sensitive, false
            )
          );
        END IF;

        IF v_accepted THEN
          v_eval := 'correct';
          v_feedback := 'Final challenge passphrase verified.';
        ELSE
          v_eval := 'incorrect';
          v_feedback := 'Invalid final challenge passphrase.';
        END IF;
      END IF;

    ELSE
      RAISE EXCEPTION 'VALIDATION_ERROR: unsupported challenge question type %', v_challenge.question_type USING ERRCODE = 'P0001';
  END CASE;

  v_attempt_no := v_tcs.attempts_used + 1;

  IF v_event.actual_start_at IS NOT NULL THEN
    v_elapsed_ms := GREATEST(
      0,
      FLOOR(EXTRACT(EPOCH FROM (v_now - v_event.actual_start_at)) * 1000)::bigint - v_event.accumulated_pause_ms
    );
  END IF;

  SELECT COUNT(*)::int
  INTO v_prior_wrong
  FROM public.submissions s
  WHERE s.event_id = p_event_id
    AND s.team_id = v_team_id
    AND s.challenge_id = p_challenge_id
    AND s.evaluation_status IN ('incorrect', 'partial');

  v_raw_score := public.fn_compute_challenge_raw_score(
    v_challenge,
    v_event,
    v_team,
    v_eval,
    v_partial_ratio,
    v_prior_wrong,
    v_elapsed_ms,
    v_tls.unlocked_at,
    v_now
  );

  -- Apply per-challenge hint cap when event configures cap_to_challenge_award
  IF v_event.hint_penalty_mode = 'cap_to_challenge_award' AND v_raw_score > 0 THEN
    v_effective_raw := GREATEST(0.00, v_raw_score - COALESCE(v_tcs.total_hint_penalty, 0.00));
  ELSE
    v_effective_raw := v_raw_score;
  END IF;

  v_awarded_delta := GREATEST(0.00, v_effective_raw - COALESCE(v_tcs.best_awarded_points, 0.00));

  INSERT INTO public.submissions (
    event_id, team_id, challenge_id, submitted_by_user_id, idempotency_key,
    attempt_number, payload, evaluation_status, raw_score, awarded_delta,
    feedback, effective_elapsed_ms, submitted_at
  )
  VALUES (
    p_event_id, v_team_id, p_challenge_id, v_user_id, p_idempotency_key,
    v_attempt_no, p_payload, v_eval, v_effective_raw, v_awarded_delta,
    v_feedback, v_elapsed_ms, v_now
  )
  RETURNING id INTO v_sub_id;

  IF v_awarded_delta > 0 THEN
    INSERT INTO public.score_events (
      event_id, team_id, source_type, source_ref_id, idempotency_key,
      points_delta, effective_elapsed_ms, reason, actor_user_id
    )
    VALUES (
      p_event_id,
      v_team_id,
      CASE WHEN v_tcs.best_awarded_points > 0 THEN 'partial_upgrade'::public.score_source_type ELSE 'challenge_solve'::public.score_source_type END,
      v_sub_id,
      p_idempotency_key::text,
      v_awarded_delta,
      v_elapsed_ms,
      'Challenge ' || v_eval::text || ': ' || v_challenge.title,
      v_user_id
    )
    ON CONFLICT (event_id, team_id, source_type, idempotency_key) DO NOTHING;
  END IF;

  IF v_eval = 'correct' THEN
    v_next_chg_status := 'solved';
  ELSIF v_eval = 'pending_manual' THEN
    v_next_chg_status := 'pending_manual_review';
  ELSIF v_eval = 'partial' AND v_challenge.allow_resubmit_after_solve = false THEN
    v_next_chg_status := 'solved';
  ELSIF v_effective_attempt_limit IS NOT NULL AND v_attempt_no >= v_effective_attempt_limit THEN
    v_next_chg_status := CASE WHEN (v_tcs.best_awarded_points + v_awarded_delta) > 0 THEN 'solved' ELSE 'exhausted' END;
  ELSE
    v_next_chg_status := 'in_progress';
  END IF;

  UPDATE public.team_challenge_states
  SET
    attempts_used = v_attempt_no,
    status = v_next_chg_status,
    best_awarded_points = best_awarded_points + v_awarded_delta,
    first_attempted_at = COALESCE(first_attempted_at, v_now),
    last_submitted_at = v_now,
    solved_at = CASE WHEN v_next_chg_status = 'solved' THEN COALESCE(solved_at, v_now) ELSE solved_at END,
    solved_submission_id = CASE WHEN v_next_chg_status = 'solved' THEN v_sub_id ELSE solved_submission_id END
  WHERE id = v_tcs.id;

  v_newly_unlocked := public.fn_sync_team_level_progression(p_event_id, v_team_id);
  PERFORM public.fn_refresh_team_snapshot_metrics(p_event_id, v_team_id);

  SELECT COALESCE(s.effective_score, 0.00)
  INTO v_effective_score
  FROM public.team_score_snapshots s
  WHERE s.team_id = v_team_id AND s.event_id = p_event_id;

  RETURN jsonb_build_object(
    'idempotentReplay', false,
    'submissionId', v_sub_id,
    'challengeId', p_challenge_id,
    'attemptNumber', v_attempt_no,
    'evaluationStatus', v_eval,
    'challengeStatus', v_next_chg_status,
    'attemptsUsed', v_attempt_no,
    'attemptsRemaining', CASE
      WHEN v_effective_attempt_limit IS NULL THEN NULL
      ELSE GREATEST(0, v_effective_attempt_limit - v_attempt_no)
    END,
    'cooldownUntil', CASE
      WHEN v_effective_cooldown > 0 AND v_next_chg_status = 'in_progress'
      THEN (v_now + (v_effective_cooldown * interval '1 second'))
      ELSE NULL
    END,
    'feedback', v_feedback,
    'rawScore', v_effective_raw,
    'awardedDelta', v_awarded_delta,
    'effectiveTeamScore', v_effective_score,
    'newlyUnlockedLevelIds', to_jsonb(COALESCE(v_newly_unlocked, ARRAY[]::uuid[]))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_validate_challenge_response(uuid, uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_validate_challenge_response(uuid, uuid, uuid, jsonb) TO authenticated;

-- Upgrade rpc_unlock_challenge_hint to credit/deduct authoritative hint penalties cleanly
CREATE OR REPLACE FUNCTION public.rpc_unlock_challenge_hint(
  p_event_id uuid,
  p_hint_id uuid,
  p_idempotency_key uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_team_id uuid;
  v_event public.events;
  v_team public.teams;
  v_hint public.hints;
  v_challenge public.challenges;
  v_content text;
  v_tls public.team_level_states;
  v_tcs public.team_challenge_states;
  v_existing public.team_hint_unlocks;
  v_penalty numeric(10, 2) := 0.00;
  v_immediate_deduct numeric(10, 2) := 0.00;
  v_elapsed_ms bigint := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: idempotency key is required' USING ERRCODE = 'P0001';
  END IF;

  v_team_id := public.my_active_team_id(p_event_id);
  IF v_team_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: active team membership required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR SHARE;
  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id AND event_id = p_event_id FOR SHARE;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RAISE EXCEPTION 'TEAM_DISQUALIFIED: team account is disabled' USING ERRCODE = '42501';
  END IF;

  IF v_event.status = 'paused' THEN
    RAISE EXCEPTION 'EVENT_PAUSED: event is paused' USING ERRCODE = 'P0001';
  END IF;

  IF v_event.status <> 'live' THEN
    RAISE EXCEPTION 'EVENT_NOT_LIVE: hints can only be unlocked when live' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_hint FROM public.hints WHERE id = p_hint_id AND event_id = p_event_id;
  IF v_hint.id IS NULL OR v_hint.is_published = false THEN
    RAISE EXCEPTION 'NOT_FOUND: hint is unavailable' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_challenge FROM public.challenges WHERE id = v_hint.challenge_id AND event_id = p_event_id;
  IF v_challenge.id IS NULL OR v_challenge.is_published = false THEN
    RAISE EXCEPTION 'CHALLENGE_UNPUBLISHED: parent challenge is unavailable' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_tls
  FROM public.team_level_states tls
  WHERE tls.event_id = p_event_id
    AND tls.team_id = v_team_id
    AND tls.level_id = v_challenge.level_id;

  IF v_tls.id IS NULL OR v_tls.status = 'locked' THEN
    RAISE EXCEPTION 'LEVEL_LOCKED: parent level is locked' USING ERRCODE = '42501';
  END IF;

  SELECT hc.content_markdown
  INTO v_content
  FROM public.hint_contents hc
  WHERE hc.hint_id = v_hint.id
    AND hc.event_id = p_event_id;

  SELECT *
  INTO v_existing
  FROM public.team_hint_unlocks thu
  WHERE thu.team_id = v_team_id
    AND thu.hint_id = v_hint.id;

  IF v_existing.id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'idempotentReplay', true,
      'hintId', v_hint.id,
      'contentMarkdown', COALESCE(v_content, ''),
      'penaltyPointsConfigured', v_hint.penalty_points
    );
  END IF;

  INSERT INTO public.team_challenge_states (event_id, team_id, challenge_id)
  VALUES (p_event_id, v_team_id, v_challenge.id)
  ON CONFLICT (team_id, challenge_id) DO NOTHING;

  SELECT *
  INTO v_tcs
  FROM public.team_challenge_states tcs
  WHERE tcs.event_id = p_event_id
    AND tcs.team_id = v_team_id
    AND tcs.challenge_id = v_challenge.id
  FOR UPDATE;

  IF COALESCE(v_tcs.attempts_used, 0) < v_hint.unlock_after_attempts THEN
    RAISE EXCEPTION 'HINT_PRECONDITION_NOT_MET: requires at least % attempt(s) before unlocking',
      v_hint.unlock_after_attempts
      USING ERRCODE = 'P0001';
  END IF;

  v_penalty := COALESCE(v_hint.penalty_points, 0.00);
  IF v_event.actual_start_at IS NOT NULL THEN
    v_elapsed_ms := GREATEST(
      0,
      FLOOR(EXTRACT(EPOCH FROM (v_now - v_event.actual_start_at)) * 1000)::bigint - v_event.accumulated_pause_ms
    );
  END IF;

  INSERT INTO public.team_hint_unlocks (
    event_id, team_id, hint_id, idempotency_key, unlocked_by_user_id, penalty_applied, unlocked_at
  )
  VALUES (
    p_event_id, v_team_id, v_hint.id, p_idempotency_key, v_user_id, v_penalty, v_now
  )
  ON CONFLICT (team_id, hint_id) DO NOTHING;

  UPDATE public.team_challenge_states
  SET total_hint_penalty = total_hint_penalty + v_penalty
  WHERE id = v_tcs.id;

  IF v_penalty > 0 THEN
    IF v_event.hint_penalty_mode = 'cap_to_challenge_award' THEN
      v_immediate_deduct := LEAST(v_penalty, GREATEST(0.00, v_tcs.best_awarded_points));
    ELSE
      v_immediate_deduct := v_penalty;
    END IF;

    IF v_immediate_deduct > 0 THEN
      INSERT INTO public.score_events (
        event_id, team_id, source_type, source_ref_id, idempotency_key,
        points_delta, effective_elapsed_ms, reason, actor_user_id
      )
      VALUES (
        p_event_id,
        v_team_id,
        'hint_penalty',
        v_hint.id,
        'hint:' || v_hint.id::text,
        -v_immediate_deduct,
        v_elapsed_ms,
        'Unlocked hint: ' || v_hint.title,
        v_user_id
      )
      ON CONFLICT (event_id, team_id, source_type, idempotency_key) DO NOTHING;
    END IF;
  END IF;

  PERFORM public.fn_refresh_team_snapshot_metrics(p_event_id, v_team_id);

  RETURN jsonb_build_object(
    'idempotentReplay', false,
    'hintId', v_hint.id,
    'contentMarkdown', COALESCE(v_content, ''),
    'penaltyPointsConfigured', v_hint.penalty_points
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_unlock_challenge_hint(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_unlock_challenge_hint(uuid, uuid, uuid) TO authenticated;
