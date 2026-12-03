-- ============================================================================
-- Migration: 20261129001300_phase5_activity_rpcs.sql
-- Purpose:   Implement trusted backend RPCs for universal activities,
--            versioned submissions, storage access control, bulk draft
--            imports, manual/hybrid/auto evaluation, and authoritative scoring.
-- Depends:   20261129001200_phase5_universal_activity_and_scoring.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Activity Availability Helper
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_compute_activity_availability(
  p_activity public.activities,
  p_event public.events,
  p_team_id uuid,
  p_now timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_req_id uuid;
  v_prereq_met boolean;
BEGIN
  IF p_activity.availability_mode = 'locked' THEN
    RETURN jsonb_build_object('status', 'locked', 'reason', 'Locked by event organizers.');
  END IF;

  IF p_activity.availability_mode = 'closed' OR p_event.status IN ('closed', 'archived') THEN
    RETURN jsonb_build_object('status', 'closed', 'reason', 'Submission window has closed.');
  END IF;

  IF p_event.status = 'paused' THEN
    RETURN jsonb_build_object('status', 'locked', 'reason', 'Event is currently paused by organizers.');
  END IF;

  IF p_event.status = 'draft' THEN
    RETURN jsonb_build_object('status', 'locked', 'reason', 'Event has not been published yet.');
  END IF;

  IF p_activity.starts_at IS NOT NULL AND p_now < p_activity.starts_at THEN
    RETURN jsonb_build_object(
      'status', 'upcoming',
      'reason', 'Scheduled to open at ' || to_char(p_activity.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI UTC')
    );
  END IF;

  IF p_activity.ends_at IS NOT NULL AND p_now > p_activity.ends_at THEN
    RETURN jsonb_build_object('status', 'closed', 'reason', 'Activity deadline has elapsed.');
  END IF;

  IF p_activity.prerequisite_activity_ids IS NOT NULL
     AND array_length(p_activity.prerequisite_activity_ids, 1) IS NOT NULL THEN
    FOREACH v_req_id IN ARRAY p_activity.prerequisite_activity_ids
    LOOP
      SELECT EXISTS (
        SELECT 1
        FROM public.team_activity_states tas
        WHERE tas.event_id = p_activity.event_id
          AND tas.team_id = p_team_id
          AND tas.activity_id = v_req_id
          AND tas.current_status IN ('submitted', 'under_review', 'evaluated', 'accepted')
      )
      INTO v_prereq_met;

      IF NOT v_prereq_met THEN
        RETURN jsonb_build_object(
          'status', 'locked',
          'reason', 'Complete prerequisite activity requirements before starting this task.'
        );
      END IF;
    END LOOP;
  END IF;

  IF p_activity.availability_mode = 'always_open' OR p_event.status = 'live' THEN
    RETURN jsonb_build_object('status', 'open', 'reason', 'Open for active team work.');
  END IF;

  RETURN jsonb_build_object('status', 'upcoming', 'reason', 'Waiting for event start.');
END;
$$;

REVOKE ALL ON FUNCTION public.fn_compute_activity_availability(public.activities, public.events, uuid, timestamptz) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Participant Activity Workspace & Versioned Submission RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_get_team_activities(
  p_event_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_target record;
  v_event public.events;
  v_team public.teams;
  v_snap public.team_score_snapshots;
  v_remaining_ms bigint;
  v_activities jsonb := '[]'::jsonb;
  v_act public.activities;
  v_tas public.team_activity_states;
  v_latest public.activity_submissions;
  v_avail jsonb;
  v_asset_count int;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_event_id IS NOT NULL THEN
    SELECT tm.team_id, tm.event_id, tm.member_role
    INTO v_target
    FROM public.team_members tm
    JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
    WHERE tm.user_id = v_user_id
      AND tm.status = 'active'
      AND tm.event_id = p_event_id
    LIMIT 1;
  ELSE
    SELECT tm.team_id, tm.event_id, tm.member_role
    INTO v_target
    FROM public.team_members tm
    JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
    JOIN public.events e ON e.id = t.event_id
    WHERE tm.user_id = v_user_id
      AND tm.status = 'active'
      AND e.status IN ('published', 'live', 'paused', 'closed')
    ORDER BY
      CASE e.status WHEN 'live' THEN 1 WHEN 'paused' THEN 2 WHEN 'published' THEN 3 ELSE 4 END,
      tm.joined_at DESC
    LIMIT 1;
  END IF;

  IF v_target.team_id IS NULL THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', CASE WHEN p_event_id IS NOT NULL THEN 'FORBIDDEN' ELSE 'NO_TEAM' END,
      'reason', 'No active team membership found for the selected event.',
      'serverNow', v_now,
      'activities', '[]'::jsonb
    );
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = v_target.event_id;
  SELECT * INTO v_team FROM public.teams WHERE id = v_target.team_id AND event_id = v_target.event_id;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'TEAM_DISQUALIFIED',
      'reason', COALESCE(v_team.disqualification_reason, 'Team access disabled by organizers.'),
      'serverNow', v_now,
      'activities', '[]'::jsonb
    );
  END IF;

  v_remaining_ms := public.fn_compute_event_remaining_ms(v_event, v_team, v_now);

  SELECT *
  INTO v_snap
  FROM public.team_score_snapshots s
  WHERE s.team_id = v_team.id AND s.event_id = v_event.id;

  FOR v_act IN
    SELECT *
    FROM public.activities a
    WHERE a.event_id = v_event.id
      AND a.is_published = true
    ORDER BY a.display_order ASC, a.created_at ASC
  LOOP
    SELECT *
    INTO v_tas
    FROM public.team_activity_states tas
    WHERE tas.event_id = v_event.id
      AND tas.team_id = v_team.id
      AND tas.activity_id = v_act.id;

    v_latest := NULL;
    IF v_tas.latest_submission_id IS NOT NULL THEN
      SELECT *
      INTO v_latest
      FROM public.activity_submissions s
      WHERE s.id = v_tas.latest_submission_id;
    END IF;

    SELECT COUNT(*)::int
    INTO v_asset_count
    FROM public.storage_objects so
    WHERE so.event_id = v_event.id
      AND so.activity_id = v_act.id
      AND so.bucket_kind = 'event_task_assets'
      AND so.retention_status = 'active';

    v_avail := public.fn_compute_activity_availability(v_act, v_event, v_team.id, v_now);

    v_activities := v_activities || jsonb_build_array(
      jsonb_build_object(
        'id', v_act.id,
        'eventId', v_act.event_id,
        'code', v_act.code,
        'title', v_act.title,
        'description', v_act.description,
        'activityType', v_act.activity_type,
        'customTypeKey', v_act.custom_type_key,
        'displayOrder', v_act.display_order,
        'availabilityMode', v_act.availability_mode,
        'availabilityStatus', v_avail ->> 'status',
        'availabilityReason', v_avail ->> 'reason',
        'startsAt', v_act.starts_at,
        'endsAt', v_act.ends_at,
        'prerequisiteActivityIds', to_jsonb(COALESCE(v_act.prerequisite_activity_ids, ARRAY[]::uuid[])),
        'linkedLevelId', v_act.linked_level_id,
        'maxScore', v_act.max_score,
        'evaluationMode', v_act.evaluation_mode,
        'allowResubmission', v_act.allow_resubmission,
        'maxSubmissions', v_act.max_submissions,
        'taskAssetCount', v_asset_count,
        'teamState', jsonb_build_object(
          'currentStatus', COALESCE(v_tas.current_status, 'not_started'::public.activity_submission_status),
          'submissionCount', COALESCE(v_tas.submission_count, 0),
          'bestAwardedPoints', COALESCE(v_tas.best_awarded_points, 0.00),
          'lastSubmittedAt', v_tas.last_submitted_at,
          'isResultReleased', COALESCE(v_latest.is_result_released, false),
          'releasedAwardedScore', CASE WHEN COALESCE(v_latest.is_result_released, false) THEN v_latest.awarded_score ELSE NULL END
        )
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'authorized', true,
    'errorCode', NULL,
    'reason', NULL,
    'serverNow', v_now,
    'team', jsonb_build_object(
      'id', v_team.id,
      'name', v_team.name,
      'status', v_team.status,
      'memberRole', v_target.member_role
    ),
    'event', jsonb_build_object(
      'id', v_event.id,
      'slug', v_event.slug,
      'title', v_event.title,
      'status', v_event.status,
      'timerMode', v_event.timer_mode,
      'remainingMs', v_remaining_ms
    ),
    'scoreSnapshot', jsonb_build_object(
      'effectiveScore', COALESCE(v_snap.effective_score, 0.00),
      'rawLedgerSum', COALESCE(v_snap.raw_ledger_sum, 0.00),
      'solvedCount', COALESCE(v_snap.solved_count, 0),
      'levelsCompletedCount', COALESCE(v_snap.levels_completed_count, 0)
    ),
    'activities', v_activities
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_team_activities(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_team_activities(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_get_team_activity_detail(
  p_activity_id uuid,
  p_event_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_act public.activities;
  v_event public.events;
  v_team_id uuid;
  v_team public.teams;
  v_member_role public.team_member_role;
  v_tas public.team_activity_states;
  v_avail jsonb;
  v_remaining_ms bigint;
  v_assets jsonb := '[]'::jsonb;
  v_subs jsonb := '[]'::jsonb;
  v_sub record;
  v_sub_files jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_act FROM public.activities a WHERE a.id = p_activity_id;
  IF v_act.id IS NULL THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'NOT_FOUND',
      'reason', 'The requested activity does not exist.',
      'serverNow', v_now
    );
  END IF;

  IF p_event_id IS NOT NULL AND v_act.event_id <> p_event_id THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'FORBIDDEN',
      'reason', 'Activity does not belong to the selected event.',
      'serverNow', v_now
    );
  END IF;

  SELECT tm.team_id, tm.member_role
  INTO v_team_id, v_member_role
  FROM public.team_members tm
  JOIN public.teams t ON t.id = tm.team_id AND t.event_id = tm.event_id
  WHERE tm.user_id = v_user_id
    AND tm.event_id = v_act.event_id
    AND tm.status = 'active'
  LIMIT 1;

  IF v_team_id IS NULL THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'FORBIDDEN',
      'reason', 'Your team does not have access to this event activity.',
      'serverNow', v_now
    );
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = v_act.event_id;
  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id AND event_id = v_act.event_id;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'TEAM_DISQUALIFIED',
      'reason', COALESCE(v_team.disqualification_reason, 'Team access disabled.'),
      'serverNow', v_now
    );
  END IF;

  IF v_act.is_published = false OR v_event.status = 'draft' THEN
    RETURN jsonb_build_object(
      'authorized', false,
      'errorCode', 'ACTIVITY_UNPUBLISHED',
      'reason', 'This activity is not published for participants.',
      'serverNow', v_now
    );
  END IF;

  v_remaining_ms := public.fn_compute_event_remaining_ms(v_event, v_team, v_now);
  v_avail := public.fn_compute_activity_availability(v_act, v_event, v_team_id, v_now);

  SELECT *
  INTO v_tas
  FROM public.team_activity_states tas
  WHERE tas.event_id = v_act.event_id
    AND tas.team_id = v_team_id
    AND tas.activity_id = v_act.id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', so.id,
      'bucketKind', so.bucket_kind,
      'originalFilename', so.original_filename,
      'verifiedMime', so.verified_mime,
      'fileExtension', so.file_extension,
      'byteSize', so.byte_size,
      'createdAt', so.created_at
    ) ORDER BY so.created_at ASC
  ), '[]'::jsonb)
  INTO v_assets
  FROM public.storage_objects so
  WHERE so.event_id = v_act.event_id
    AND so.activity_id = v_act.id
    AND so.bucket_kind = 'event_task_assets'
    AND so.retention_status = 'active';

  FOR v_sub IN
    SELECT s.*
    FROM public.activity_submissions s
    WHERE s.event_id = v_act.event_id
      AND s.activity_id = v_act.id
      AND s.team_id = v_team_id
    ORDER BY s.version_number DESC
  LOOP
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'id', f.id,
        'bucketKind', f.bucket_kind,
        'originalFilename', f.original_filename,
        'verifiedMime', f.verified_mime,
        'fileExtension', f.file_extension,
        'byteSize', f.byte_size,
        'createdAt', f.created_at
      ) ORDER BY f.created_at ASC
    ), '[]'::jsonb)
    INTO v_sub_files
    FROM public.storage_objects f
    WHERE f.id = ANY(v_sub.attached_file_ids)
      AND f.team_id = v_team_id
      AND f.retention_status = 'active';

    v_subs := v_subs || jsonb_build_array(
      jsonb_build_object(
        'id', v_sub.id,
        'versionNumber', v_sub.version_number,
        'isLatest', v_sub.is_latest,
        'status', v_sub.status,
        'responseData', v_sub.response_data,
        'externalLinks', v_sub.external_links,
        'files', v_sub_files,
        'isResultReleased', v_sub.is_result_released,
        'autoScore', CASE WHEN v_sub.is_result_released THEN v_sub.auto_score ELSE NULL END,
        'manualScore', CASE WHEN v_sub.is_result_released THEN v_sub.manual_score ELSE NULL END,
        'awardedScore', CASE WHEN v_sub.is_result_released THEN v_sub.awarded_score ELSE NULL END,
        'rubricScores', CASE WHEN v_sub.is_result_released THEN v_sub.rubric_scores ELSE '{}'::jsonb END,
        'reviewerComments', CASE WHEN v_sub.is_result_released THEN v_sub.reviewer_comments ELSE NULL END,
        'evaluatedAt', CASE WHEN v_sub.is_result_released THEN v_sub.evaluated_at ELSE NULL END,
        'releasedAt', v_sub.released_at,
        'submittedAt', v_sub.submitted_at,
        'updatedAt', v_sub.updated_at
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'authorized', true,
    'errorCode', NULL,
    'reason', NULL,
    'serverNow', v_now,
    'team', jsonb_build_object(
      'id', v_team.id,
      'name', v_team.name,
      'status', v_team.status,
      'memberRole', v_member_role
    ),
    'event', jsonb_build_object(
      'id', v_event.id,
      'slug', v_event.slug,
      'title', v_event.title,
      'status', v_event.status,
      'timerMode', v_event.timer_mode,
      'remainingMs', v_remaining_ms
    ),
    'activity', jsonb_build_object(
      'id', v_act.id,
      'eventId', v_act.event_id,
      'code', v_act.code,
      'title', v_act.title,
      'description', v_act.description,
      'instructionsMarkdown', v_act.instructions_markdown,
      'activityType', v_act.activity_type,
      'customTypeKey', v_act.custom_type_key,
      'displayOrder', v_act.display_order,
      'availabilityMode', v_act.availability_mode,
      'availabilityStatus', v_avail ->> 'status',
      'availabilityReason', v_avail ->> 'reason',
      'startsAt', v_act.starts_at,
      'endsAt', v_act.ends_at,
      'prerequisiteActivityIds', to_jsonb(COALESCE(v_act.prerequisite_activity_ids, ARRAY[]::uuid[])),
      'linkedLevelId', v_act.linked_level_id,
      'maxScore', v_act.max_score,
      'evaluationMode', v_act.evaluation_mode,
      'allowResubmission', v_act.allow_resubmission,
      'maxSubmissions', v_act.max_submissions,
      'submissionConfig', v_act.submission_config,
      'evaluationConfig', v_act.evaluation_config,
      'rubricConfig', v_act.rubric_config
    ),
    'taskAssets', v_assets,
    'teamState', jsonb_build_object(
      'currentStatus', COALESCE(v_tas.current_status, 'not_started'::public.activity_submission_status),
      'submissionCount', COALESCE(v_tas.submission_count, 0),
      'bestAwardedPoints', COALESCE(v_tas.best_awarded_points, 0.00),
      'lastSubmittedAt', v_tas.last_submitted_at
    ),
    'submissions', v_subs
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_team_activity_detail(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_get_team_activity_detail(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_save_or_submit_activity(
  p_event_id uuid,
  p_activity_id uuid,
  p_idempotency_key uuid,
  p_mode text,
  p_response_data jsonb,
  p_external_links jsonb,
  p_attached_file_ids uuid[]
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
  v_act public.activities;
  v_tas public.team_activity_states;
  v_existing public.activity_submissions;
  v_avail jsonb;
  v_remaining_ms bigint;
  v_elapsed_ms bigint := 0;
  v_file_id uuid;
  v_valid_file_cnt int := 0;
  v_req_file_cnt int := COALESCE(array_length(p_attached_file_ids, 1), 0);
  v_link_item jsonb;
  v_link_url text;
  v_next_ver int;
  v_next_status public.activity_submission_status;
  v_sub_id uuid;
  v_submitted_count int := 0;
  v_lang text;
  v_min_chars int;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_mode NOT IN ('draft', 'submit') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: submission mode must be draft or submit' USING ERRCODE = 'P0001';
  END IF;

  IF p_idempotency_key IS NULL OR jsonb_typeof(COALESCE(p_response_data, '{}'::jsonb)) <> 'object'
     OR jsonb_typeof(COALESCE(p_external_links, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: invalid payload structure' USING ERRCODE = 'P0001';
  END IF;

  v_team_id := public.my_active_team_id(p_event_id);
  IF v_team_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: active team membership required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR SHARE;
  SELECT * INTO v_team FROM public.teams WHERE id = v_team_id AND event_id = p_event_id FOR UPDATE;
  SELECT * INTO v_act FROM public.activities WHERE id = p_activity_id AND event_id = p_event_id FOR SHARE;

  IF v_event.id IS NULL OR v_team.id IS NULL OR v_act.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: activity, event, or team not found' USING ERRCODE = 'P0001';
  END IF;

  IF v_team.status IN ('disqualified', 'withdrawn') THEN
    RAISE EXCEPTION 'TEAM_DISQUALIFIED: team is disabled' USING ERRCODE = '42501';
  END IF;

  IF v_act.is_published = false THEN
    RAISE EXCEPTION 'ACTIVITY_UNPUBLISHED: activity is not published' USING ERRCODE = 'P0001';
  END IF;

  IF v_event.status = 'paused' THEN
    RAISE EXCEPTION 'EVENT_PAUSED: competition is paused by administrators' USING ERRCODE = 'P0001';
  END IF;

  IF v_event.status <> 'live' THEN
    RAISE EXCEPTION 'EVENT_NOT_LIVE: activity work requires live competition status' USING ERRCODE = 'P0001';
  END IF;

  v_remaining_ms := public.fn_compute_event_remaining_ms(v_event, v_team, v_now);
  IF v_remaining_ms IS NOT NULL AND v_remaining_ms <= 0 THEN
    RAISE EXCEPTION 'TIME_EXPIRED: competition time window has ended' USING ERRCODE = 'P0001';
  END IF;

  v_avail := public.fn_compute_activity_availability(v_act, v_event, v_team_id, v_now);
  IF (v_avail ->> 'status') <> 'open' THEN
    RAISE EXCEPTION 'ACTIVITY_LOCKED: %', COALESCE(v_avail ->> 'reason', 'Activity unavailable')
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.team_activity_states (event_id, team_id, activity_id, first_started_at)
  VALUES (p_event_id, v_team_id, p_activity_id, v_now)
  ON CONFLICT (team_id, activity_id) DO NOTHING;

  SELECT *
  INTO v_tas
  FROM public.team_activity_states tas
  WHERE tas.event_id = p_event_id
    AND tas.team_id = v_team_id
    AND tas.activity_id = p_activity_id
  FOR UPDATE;

  -- Idempotency check
  SELECT *
  INTO v_existing
  FROM public.activity_submissions s
  WHERE s.team_id = v_team_id
    AND s.activity_id = p_activity_id
    AND s.idempotency_key = p_idempotency_key;

  IF v_existing.id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'idempotentReplay', true,
      'submissionId', v_existing.id,
      'versionNumber', v_existing.version_number,
      'status', v_existing.status,
      'submittedAt', v_existing.submitted_at
    );
  END IF;

  -- Strictly validate every attached file belongs to caller team + this activity + verified active upload
  IF v_req_file_cnt > 0 THEN
    SELECT COUNT(*)::int
    INTO v_valid_file_cnt
    FROM public.storage_objects so
    WHERE so.id = ANY(p_attached_file_ids)
      AND so.bucket_kind = 'team_submissions'
      AND so.event_id = p_event_id
      AND so.activity_id = p_activity_id
      AND so.team_id = v_team_id
      AND so.upload_status = 'verified'
      AND so.retention_status = 'active';

    IF v_valid_file_cnt <> v_req_file_cnt THEN
      RAISE EXCEPTION 'FORBIDDEN: one or more attached files are unauthorized, quarantined, or invalid'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Strictly validate external link schemes (https:// only; blocks javascript:/data:/file:)
  FOR v_link_item IN SELECT elem FROM jsonb_array_elements(COALESCE(p_external_links, '[]'::jsonb)) AS elem
  LOOP
    v_link_url := COALESCE(btrim(v_link_item ->> 'url'), '');
    IF v_link_url = '' OR v_link_url !~* '^https://[A-Za-z0-9.-]+' THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: external links must use valid https:// URLs'
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  -- Final submission rule checks
  IF p_mode = 'submit' THEN
    SELECT COUNT(*)::int
    INTO v_submitted_count
    FROM public.activity_submissions s
    WHERE s.event_id = p_event_id
      AND s.team_id = v_team_id
      AND s.activity_id = p_activity_id
      AND s.status <> 'in_progress';

    IF v_submitted_count > 0
       AND v_act.allow_resubmission = false
       AND v_tas.current_status <> 'revision_requested' THEN
      RAISE EXCEPTION 'DUPLICATE_SUBMISSION_NOT_ALLOWED: final submission already recorded and resubmissions are disabled'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_act.max_submissions IS NOT NULL AND v_submitted_count >= v_act.max_submissions THEN
      RAISE EXCEPTION 'SUBMISSION_LIMIT_REACHED: maximum submissions (%) reached', v_act.max_submissions
        USING ERRCODE = 'P0001';
    END IF;

    IF COALESCE((v_act.submission_config ->> 'requireFileUpload')::boolean, false) AND v_req_file_cnt = 0 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: at least one valid file attachment is required'
        USING ERRCODE = 'P0001';
    END IF;

    IF COALESCE((v_act.submission_config ->> 'requireExternalLink')::boolean, false)
       AND jsonb_array_length(COALESCE(p_external_links, '[]'::jsonb)) = 0 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: at least one external HTTPS link is required'
        USING ERRCODE = 'P0001';
    END IF;

    v_min_chars := COALESCE((v_act.submission_config ->> 'minResponseChars')::int, 0);
    IF v_min_chars > 0 AND char_length(btrim(COALESCE(p_response_data ->> 'responseText', p_response_data ->> 'sourceCode', ''))) < v_min_chars THEN
      RAISE EXCEPTION 'VALIDATION_ERROR: written/code response must be at least % characters', v_min_chars
        USING ERRCODE = 'P0001';
    END IF;

    IF v_act.activity_type = 'coding_activity'
       AND v_act.submission_config ? 'allowedLanguages'
       AND jsonb_typeof(v_act.submission_config -> 'allowedLanguages') = 'array' THEN
      v_lang := NULLIF(btrim(p_response_data ->> 'language'), '');
      IF v_lang IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(v_act.submission_config -> 'allowedLanguages') AS l
        WHERE lower(l) = lower(v_lang)
      ) THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: language % is not in allowed languages list', v_lang
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  SELECT COALESCE(MAX(s.version_number), 0) + 1
  INTO v_next_ver
  FROM public.activity_submissions s
  WHERE s.team_id = v_team_id
    AND s.activity_id = p_activity_id;

  IF v_event.actual_start_at IS NOT NULL THEN
    v_elapsed_ms := GREATEST(
      0,
      FLOOR(EXTRACT(EPOCH FROM (v_now - v_event.actual_start_at)) * 1000)::bigint - v_event.accumulated_pause_ms
    );
  END IF;

  v_next_status := CASE
    WHEN p_mode = 'draft' THEN 'in_progress'::public.activity_submission_status
    ELSE 'submitted'::public.activity_submission_status
  END;

  UPDATE public.activity_submissions
  SET is_latest = false
  WHERE team_id = v_team_id
    AND activity_id = p_activity_id
    AND is_latest = true;

  INSERT INTO public.activity_submissions (
    event_id,
    activity_id,
    team_id,
    submitted_by_user_id,
    idempotency_key,
    version_number,
    is_latest,
    status,
    response_data,
    external_links,
    attached_file_ids,
    auto_score,
    awarded_score,
    auto_evaluation_details,
    effective_elapsed_ms,
    submitted_at
  )
  VALUES (
    p_event_id,
    p_activity_id,
    v_team_id,
    v_user_id,
    p_idempotency_key,
    v_next_ver,
    true,
    v_next_status,
    COALESCE(p_response_data, '{}'::jsonb),
    COALESCE(p_external_links, '[]'::jsonb),
    COALESCE(p_attached_file_ids, ARRAY[]::uuid[]),
    0.00,
    0.00,
    jsonb_build_object(
      'evaluationMode', v_act.evaluation_mode,
      'sandboxExecuted', false,
      'note', 'Submitted safely without executing untrusted uploaded code.'
    ),
    v_elapsed_ms,
    CASE WHEN p_mode = 'submit' THEN v_now ELSE NULL END
  )
  RETURNING id INTO v_sub_id;

  UPDATE public.team_activity_states
  SET
    current_status = CASE
      WHEN p_mode = 'submit' THEN 'submitted'::public.activity_submission_status
      WHEN current_status = 'not_started' THEN 'in_progress'::public.activity_submission_status
      ELSE current_status
    END,
    submission_count = CASE WHEN p_mode = 'submit' THEN submission_count + 1 ELSE submission_count END,
    latest_submission_id = v_sub_id,
    last_submitted_at = CASE WHEN p_mode = 'submit' THEN v_now ELSE last_submitted_at END
  WHERE id = v_tas.id;

  PERFORM public.fn_refresh_team_snapshot_metrics(p_event_id, v_team_id);

  RETURN jsonb_build_object(
    'idempotentReplay', false,
    'submissionId', v_sub_id,
    'versionNumber', v_next_ver,
    'status', v_next_status,
    'submittedAt', CASE WHEN p_mode = 'submit' THEN v_now ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_save_or_submit_activity(uuid, uuid, uuid, text, jsonb, jsonb, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_save_or_submit_activity(uuid, uuid, uuid, text, jsonb, jsonb, uuid[]) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Secure Private Storage RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_storage_register_object(
  p_bucket_kind text,
  p_event_id uuid,
  p_activity_id uuid,
  p_storage_path text,
  p_original_filename text,
  p_declared_mime text,
  p_verified_mime text,
  p_file_extension text,
  p_byte_size bigint,
  p_sha256_hex text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_bucket public.storage_bucket_kind;
  v_team_id uuid := NULL;
  v_act public.activities;
  v_event public.events;
  v_team public.teams;
  v_team_bytes bigint := 0;
  v_event_bytes bigint := 0;
  v_obj_id uuid;
  v_max_mb int := 25;
  v_clean_ext text := lower(btrim(COALESCE(p_file_extension, '')));
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_bucket_kind NOT IN ('event_task_assets', 'team_submissions') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: invalid bucket kind' USING ERRCODE = 'P0001';
  END IF;
  v_bucket := p_bucket_kind::public.storage_bucket_kind;

  IF p_storage_path ~ '(\.\.|^/|\\)' THEN
    RAISE EXCEPTION 'SECURITY_ERROR: path traversal detected in storage path' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR SHARE;
  IF v_event.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: event unavailable' USING ERRCODE = 'P0001';
  END IF;

  IF v_bucket = 'event_task_assets' THEN
    IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
      RAISE EXCEPTION 'FORBIDDEN: only event_admin can upload task assets' USING ERRCODE = '42501';
    END IF;
    v_team_id := NULL;
  ELSE
    v_team_id := public.my_active_team_id(p_event_id);
    IF v_team_id IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN: active team membership required for submission uploads' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_team FROM public.teams WHERE id = v_team_id AND event_id = p_event_id;
    IF v_team.status IN ('disqualified', 'withdrawn') THEN
      RAISE EXCEPTION 'TEAM_DISQUALIFIED: team is disabled' USING ERRCODE = '42501';
    END IF;
    IF v_event.status <> 'live' THEN
      RAISE EXCEPTION 'EVENT_NOT_LIVE: file uploads allowed only while competition is live' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF p_activity_id IS NOT NULL THEN
    SELECT * INTO v_act FROM public.activities WHERE id = p_activity_id AND event_id = p_event_id;
    IF v_act.id IS NULL THEN
      RAISE EXCEPTION 'NOT_FOUND: target activity does not belong to event' USING ERRCODE = 'P0001';
    END IF;
    IF v_bucket = 'team_submissions' THEN
      IF v_act.is_published = false THEN
        RAISE EXCEPTION 'ACTIVITY_UNPUBLISHED: cannot upload to unpublished activity' USING ERRCODE = 'P0001';
      END IF;
      v_max_mb := COALESCE((v_act.submission_config ->> 'maxFileSizeMb')::int, 25);
      IF p_byte_size > (v_max_mb::bigint * 1024 * 1024) THEN
        RAISE EXCEPTION 'FILE_TOO_LARGE: file exceeds activity limit of % MB', v_max_mb USING ERRCODE = 'P0001';
      END IF;
      IF v_act.submission_config ? 'allowedFileExtensions'
         AND jsonb_typeof(v_act.submission_config -> 'allowedFileExtensions') = 'array'
         AND jsonb_array_length(v_act.submission_config -> 'allowedFileExtensions') > 0 THEN
        IF NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(v_act.submission_config -> 'allowedFileExtensions') AS ext
          WHERE lower(replace(ext, '.', '')) = v_clean_ext
        ) THEN
          RAISE EXCEPTION 'VALIDATION_ERROR: file extension .% is not permitted by activity settings', v_clean_ext
            USING ERRCODE = 'P0001';
        END IF;
      END IF;
    END IF;
  END IF;

  -- Enforce team & event storage quotas cleanly inside DB
  IF v_team_id IS NOT NULL THEN
    SELECT COALESCE(SUM(byte_size), 0)
    INTO v_team_bytes
    FROM public.storage_objects
    WHERE event_id = p_event_id AND team_id = v_team_id AND retention_status = 'active';
    IF (v_team_bytes + p_byte_size) > (100::bigint * 1024 * 1024) THEN
      RAISE EXCEPTION 'QUOTA_EXCEEDED: team 100 MB storage quota exceeded' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT COALESCE(SUM(byte_size), 0)
  INTO v_event_bytes
  FROM public.storage_objects
  WHERE event_id = p_event_id AND retention_status = 'active';
  IF (v_event_bytes + p_byte_size) > (500::bigint * 1024 * 1024) THEN
    RAISE EXCEPTION 'QUOTA_EXCEEDED: event 500 MB storage quota exceeded' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.storage_objects (
    bucket_kind,
    event_id,
    activity_id,
    team_id,
    storage_path,
    original_filename,
    declared_mime,
    verified_mime,
    file_extension,
    byte_size,
    sha256_hex,
    upload_status,
    retention_status,
    retention_expires_at,
    uploaded_by_user_id
  )
  VALUES (
    v_bucket,
    p_event_id,
    p_activity_id,
    v_team_id,
    p_storage_path,
    p_original_filename,
    p_declared_mime,
    p_verified_mime,
    v_clean_ext,
    p_byte_size,
    lower(p_sha256_hex),
    'verified',
    'active',
    pg_catalog.now() + interval '180 days',
    v_user_id
  )
  RETURNING id INTO v_obj_id;

  RETURN jsonb_build_object(
    'id', v_obj_id,
    'bucketKind', v_bucket,
    'eventId', p_event_id,
    'activityId', p_activity_id,
    'teamId', v_team_id,
    'originalFilename', p_original_filename,
    'verifiedMime', p_verified_mime,
    'fileExtension', v_clean_ext,
    'byteSize', p_byte_size,
    'sha256Hex', lower(p_sha256_hex)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_storage_register_object(text, uuid, uuid, text, text, text, text, text, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_storage_register_object(text, uuid, uuid, text, text, text, text, text, bigint, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_storage_authorize_download(
  p_file_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_obj public.storage_objects;
  v_team_id uuid;
  v_act_pub boolean := true;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_obj
  FROM public.storage_objects so
  WHERE so.id = p_file_id
    AND so.retention_status = 'active'
    AND so.upload_status = 'verified';

  IF v_obj.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: file does not exist or has expired' USING ERRCODE = 'P0001';
  END IF;

  IF public.has_event_role(v_obj.event_id, ARRAY['event_admin','grader','proctor','viewer']::public.event_staff_role[]) THEN
    RETURN jsonb_build_object(
      'authorized', true,
      'fileId', v_obj.id,
      'bucketKind', v_obj.bucket_kind,
      'eventId', v_obj.event_id,
      'storagePath', v_obj.storage_path,
      'originalFilename', v_obj.original_filename,
      'verifiedMime', v_obj.verified_mime
    );
  END IF;

  v_team_id := public.my_active_team_id(v_obj.event_id);
  IF v_team_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: unauthorized file access' USING ERRCODE = '42501';
  END IF;

  IF v_obj.bucket_kind = 'team_submissions' THEN
    IF v_obj.team_id <> v_team_id THEN
      RAISE EXCEPTION 'FORBIDDEN: cannot access another team submission file' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF v_obj.activity_id IS NOT NULL THEN
      SELECT a.is_published
      INTO v_act_pub
      FROM public.activities a
      WHERE a.id = v_obj.activity_id AND a.event_id = v_obj.event_id;
      IF NOT COALESCE(v_act_pub, false) THEN
        RAISE EXCEPTION 'FORBIDDEN: parent activity is unpublished' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'authorized', true,
    'fileId', v_obj.id,
    'bucketKind', v_obj.bucket_kind,
    'eventId', v_obj.event_id,
    'storagePath', v_obj.storage_path,
    'originalFilename', v_obj.original_filename,
    'verifiedMime', v_obj.verified_mime
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_storage_authorize_download(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_storage_authorize_download(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_storage_soft_delete_object(
  p_file_id uuid,
  p_reason text DEFAULT 'User removed attachment'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_obj public.storage_objects;
  v_is_admin boolean;
  v_team_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_obj FROM public.storage_objects WHERE id = p_file_id AND retention_status = 'active' FOR UPDATE;
  IF v_obj.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: file unavailable' USING ERRCODE = 'P0001';
  END IF;

  v_is_admin := public.has_event_role(v_obj.event_id, ARRAY['event_admin']::public.event_staff_role[]);
  v_team_id := public.my_active_team_id(v_obj.event_id);

  IF NOT v_is_admin THEN
    IF v_obj.bucket_kind <> 'team_submissions' OR v_obj.team_id IS DISTINCT FROM v_team_id THEN
      RAISE EXCEPTION 'FORBIDDEN: cannot remove file belonging to another team or organizer' USING ERRCODE = '42501';
    END IF;
    -- Prevent deleting a file already referenced by a finalized submission
    IF EXISTS (
      SELECT 1 FROM public.activity_submissions s
      WHERE s.team_id = v_team_id
        AND s.status <> 'in_progress'
        AND v_obj.id = ANY(s.attached_file_ids)
    ) THEN
      RAISE EXCEPTION 'IMMUTABLE_SUBMISSION_FILE: file is attached to a submitted version' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.storage_objects
  SET retention_status = 'deleted'
  WHERE id = v_obj.id;

  RETURN jsonb_build_object('deleted', true, 'fileId', v_obj.id, 'reason', p_reason);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_storage_soft_delete_object(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_storage_soft_delete_object(uuid, text) TO authenticated;
