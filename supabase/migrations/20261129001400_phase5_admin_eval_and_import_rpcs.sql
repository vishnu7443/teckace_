-- ============================================================================
-- Migration: 20261129001400_phase5_admin_eval_and_import_rpcs.sql
-- Purpose:   Implement admin/grader trusted backend RPCs for universal
--            activity configuration, draft content/question bulk import,
--            manual & hybrid evaluation, controlled result release, and
--            authoritative ledger adjustments.
-- Depends:   20261129001300_phase5_activity_rpcs.sql
-- ============================================================================

CREATE OR REPLACE FUNCTION public.rpc_admin_list_activities(
  p_event_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_event public.events;
  v_activities jsonb := '[]'::jsonb;
  v_assets jsonb := '[]'::jsonb;
  v_levels jsonb := '[]'::jsonb;
  v_batches jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin','grader','proctor','viewer']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event staff authorization required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id;
  IF v_event.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: event not found' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', a.id,
      'eventId', a.event_id,
      'code', a.code,
      'title', a.title,
      'description', a.description,
      'instructionsMarkdown', a.instructions_markdown,
      'activityType', a.activity_type,
      'customTypeKey', a.custom_type_key,
      'displayOrder', a.display_order,
      'isPublished', a.is_published,
      'availabilityMode', a.availability_mode,
      'startsAt', a.starts_at,
      'endsAt', a.ends_at,
      'prerequisiteActivityIds', to_jsonb(COALESCE(a.prerequisite_activity_ids, ARRAY[]::uuid[])),
      'linkedLevelId', a.linked_level_id,
      'maxScore', a.max_score,
      'evaluationMode', a.evaluation_mode,
      'allowResubmission', a.allow_resubmission,
      'maxSubmissions', a.max_submissions,
      'submissionConfig', a.submission_config,
      'evaluationConfig', a.evaluation_config,
      'rubricConfig', a.rubric_config,
      'version', a.version,
      'submissionCount', (
        SELECT COUNT(*)::int FROM public.activity_submissions s
        WHERE s.activity_id = a.id AND s.status <> 'in_progress'
      )
    ) ORDER BY a.display_order ASC, a.created_at ASC
  ), '[]'::jsonb)
  INTO v_activities
  FROM public.activities a
  WHERE a.event_id = p_event_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', so.id,
      'activityId', so.activity_id,
      'bucketKind', so.bucket_kind,
      'originalFilename', so.original_filename,
      'verifiedMime', so.verified_mime,
      'fileExtension', so.file_extension,
      'byteSize', so.byte_size,
      'createdAt', so.created_at
    ) ORDER BY so.created_at DESC
  ), '[]'::jsonb)
  INTO v_assets
  FROM public.storage_objects so
  WHERE so.event_id = p_event_id
    AND so.bucket_kind = 'event_task_assets'
    AND so.retention_status = 'active';

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('id', l.id, 'code', l.code, 'title', l.title, 'isPublished', l.is_published)
    ORDER BY l.sort_order ASC
  ), '[]'::jsonb)
  INTO v_levels
  FROM public.levels l
  WHERE l.event_id = p_event_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', b.id,
      'activityId', b.activity_id,
      'sourceFormat', b.source_format,
      'sourceFilename', b.source_filename,
      'aiAssisted', b.ai_assisted,
      'status', b.status,
      'totalItems', b.total_items,
      'warningCount', b.warning_count,
      'createdAt', b.created_at
    ) ORDER BY b.created_at DESC
  ), '[]'::jsonb)
  INTO v_batches
  FROM public.activity_import_batches b
  WHERE b.event_id = p_event_id;

  RETURN jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event.id,
      'slug', v_event.slug,
      'title', v_event.title,
      'status', v_event.status
    ),
    'activities', v_activities,
    'taskAssets', v_assets,
    'levels', v_levels,
    'importBatches', v_batches
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_list_activities(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_list_activities(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_upsert_activity(
  p_event_id uuid,
  p_activity_data jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_act_id uuid := NULLIF(p_activity_data ->> 'id', '')::uuid;
  v_code text;
  v_title text;
  v_act_type public.activity_type;
  v_eval_mode public.evaluation_mode;
  v_avail_mode text;
  v_max_score numeric(10, 2);
  v_next_order int;
  v_linked_level uuid := NULLIF(p_activity_data ->> 'linkedLevelId', '')::uuid;
  v_prereq_ids uuid[] := ARRAY[]::uuid[];
  v_rubric jsonb := COALESCE(p_activity_data -> 'rubricConfig', '[]'::jsonb);
  v_rubric_sum numeric := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin authorization required' USING ERRCODE = '42501';
  END IF;

  v_code := NULLIF(btrim(p_activity_data ->> 'code'), '');
  v_title := NULLIF(btrim(p_activity_data ->> 'title'), '');
  IF v_code IS NULL OR v_title IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: activity code and title are required' USING ERRCODE = 'P0001';
  END IF;

  v_act_type := (p_activity_data ->> 'activityType')::public.activity_type;
  v_eval_mode := COALESCE(NULLIF(p_activity_data ->> 'evaluationMode', '')::public.evaluation_mode, 'manual'::public.evaluation_mode);
  v_avail_mode := COALESCE(NULLIF(p_activity_data ->> 'availabilityMode', ''), 'scheduled');
  v_max_score := COALESCE((p_activity_data ->> 'maxScore')::numeric(10, 2), 100.00);

  IF v_max_score < 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: maxScore must be >= 0' USING ERRCODE = 'P0001';
  END IF;

  IF jsonb_typeof(v_rubric) <> 'array' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: rubricConfig must be an array' USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(SUM(COALESCE((r ->> 'maxPoints')::numeric, 0)), 0)
  INTO v_rubric_sum
  FROM jsonb_array_elements(v_rubric) AS r;

  IF jsonb_array_length(v_rubric) > 0 AND v_rubric_sum > v_max_score THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: rubric total (% pts) exceeds activity maxScore (% pts)', v_rubric_sum, v_max_score
      USING ERRCODE = 'P0001';
  END IF;

  IF p_activity_data ? 'prerequisiteActivityIds'
     AND jsonb_typeof(p_activity_data -> 'prerequisiteActivityIds') = 'array' THEN
    SELECT COALESCE(ARRAY_AGG(x::uuid), ARRAY[]::uuid[])
    INTO v_prereq_ids
    FROM jsonb_array_elements_text(p_activity_data -> 'prerequisiteActivityIds') AS x;
  END IF;

  IF v_act_id IS NOT NULL THEN
    UPDATE public.activities
    SET
      code = v_code,
      title = v_title,
      description = COALESCE(p_activity_data ->> 'description', ''),
      instructions_markdown = COALESCE(p_activity_data ->> 'instructionsMarkdown', ''),
      activity_type = v_act_type,
      custom_type_key = NULLIF(btrim(p_activity_data ->> 'customTypeKey'), ''),
      is_published = COALESCE((p_activity_data ->> 'isPublished')::boolean, is_published),
      availability_mode = v_avail_mode,
      starts_at = NULLIF(p_activity_data ->> 'startsAt', '')::timestamptz,
      ends_at = NULLIF(p_activity_data ->> 'endsAt', '')::timestamptz,
      prerequisite_activity_ids = v_prereq_ids,
      linked_level_id = v_linked_level,
      max_score = v_max_score,
      evaluation_mode = v_eval_mode,
      allow_resubmission = COALESCE((p_activity_data ->> 'allowResubmission')::boolean, false),
      max_submissions = NULLIF(p_activity_data ->> 'maxSubmissions', '')::int,
      submission_config = COALESCE(p_activity_data -> 'submissionConfig', '{}'::jsonb),
      evaluation_config = COALESCE(p_activity_data -> 'evaluationConfig', '{}'::jsonb),
      rubric_config = v_rubric
    WHERE id = v_act_id
      AND event_id = p_event_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: activity does not belong to event' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    SELECT COALESCE(MAX(display_order), 0) + 1
    INTO v_next_order
    FROM public.activities
    WHERE event_id = p_event_id;

    INSERT INTO public.activities (
      event_id, code, title, description, instructions_markdown,
      activity_type, custom_type_key, display_order, is_published,
      availability_mode, starts_at, ends_at, prerequisite_activity_ids,
      linked_level_id, max_score, evaluation_mode, allow_resubmission,
      max_submissions, submission_config, evaluation_config, rubric_config,
      created_by
    )
    VALUES (
      p_event_id,
      v_code,
      v_title,
      COALESCE(p_activity_data ->> 'description', ''),
      COALESCE(p_activity_data ->> 'instructionsMarkdown', ''),
      v_act_type,
      NULLIF(btrim(p_activity_data ->> 'customTypeKey'), ''),
      COALESCE((p_activity_data ->> 'displayOrder')::int, v_next_order),
      COALESCE((p_activity_data ->> 'isPublished')::boolean, false),
      v_avail_mode,
      NULLIF(p_activity_data ->> 'startsAt', '')::timestamptz,
      NULLIF(p_activity_data ->> 'endsAt', '')::timestamptz,
      v_prereq_ids,
      v_linked_level,
      v_max_score,
      v_eval_mode,
      COALESCE((p_activity_data ->> 'allowResubmission')::boolean, false),
      NULLIF(p_activity_data ->> 'maxSubmissions', '')::int,
      COALESCE(p_activity_data -> 'submissionConfig', '{}'::jsonb),
      COALESCE(p_activity_data -> 'evaluationConfig', '{}'::jsonb),
      v_rubric,
      v_user_id
    )
    RETURNING id INTO v_act_id;
  END IF;

  RETURN jsonb_build_object('id', v_act_id, 'eventId', p_event_id, 'code', v_code, 'title', v_title);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_upsert_activity(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_upsert_activity(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_set_activity_published(
  p_event_id uuid,
  p_activity_id uuid,
  p_is_published boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin authorization required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.activities
  SET is_published = p_is_published
  WHERE id = p_activity_id AND event_id = p_event_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: activity unavailable' USING ERRCODE = 'P0001';
  END IF;

  RETURN jsonb_build_object('id', p_activity_id, 'isPublished', p_is_published);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_set_activity_published(uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_set_activity_published(uuid, uuid, boolean) TO authenticated;

-- Bulk Structured Import & Draft Ingestion RPC (forces is_published = false ALWAYS)
CREATE OR REPLACE FUNCTION public.rpc_admin_import_activity_drafts(
  p_event_id uuid,
  p_import_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_source_fmt public.import_source_format;
  v_filename text;
  v_ai_assisted boolean;
  v_act_title text;
  v_act_type public.activity_type;
  v_lvl_id uuid := NULL;
  v_act_id uuid;
  v_next_order int;
  v_next_lvl_order int;
  v_next_chg_order int := 1;
  v_q jsonb;
  v_chg_id uuid;
  v_q_type public.question_type;
  v_eval_mode public.evaluation_mode;
  v_imported_count int := 0;
  v_warnings int := COALESCE((p_import_payload ->> 'warningCount')::int, 0);
  v_batch_id uuid;
  v_code text;
  v_answer_cfg jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin authorization required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.events WHERE id = p_event_id) THEN
    RAISE EXCEPTION 'NOT_FOUND: event not found' USING ERRCODE = 'P0001';
  END IF;

  v_source_fmt := COALESCE(NULLIF(p_import_payload ->> 'sourceFormat', '')::public.import_source_format, 'json'::public.import_source_format);
  v_filename := COALESCE(NULLIF(btrim(p_import_payload ->> 'sourceFilename'), ''), 'imported-content');
  v_ai_assisted := COALESCE((p_import_payload ->> 'aiAssisted')::boolean, false);
  v_act_title := COALESCE(NULLIF(btrim(p_import_payload ->> 'activityTitle'), ''), 'Imported Activity Draft');
  v_act_type := COALESCE(NULLIF(p_import_payload ->> 'activityType', '')::public.activity_type, 'interactive_quiz'::public.activity_type);

  IF p_import_payload ? 'questions'
     AND jsonb_typeof(p_import_payload -> 'questions') = 'array'
     AND jsonb_array_length(p_import_payload -> 'questions') > 0 THEN
    SELECT COALESCE(MAX(sort_order), 0) + 1 INTO v_next_lvl_order FROM public.levels WHERE event_id = p_event_id;
    v_code := 'IMP-' || substring(replace(gen_random_uuid()::text, '-', ''), 1, 8);

    -- Draft level strictly unpublished (is_published = false ALWAYS)
    INSERT INTO public.levels (
      event_id, sort_order, code, title, description, story_narrative,
      is_published, unlock_policy, completion_rule
    )
    VALUES (
      p_event_id,
      v_next_lvl_order,
      v_code,
      left(v_act_title, 120),
      COALESCE(p_import_payload ->> 'description', 'Imported draft question set — review answers before publishing.'),
      '',
      false,
      'immediate',
      'all_required'
    )
    RETURNING id INTO v_lvl_id;

    FOR v_q IN SELECT elem FROM jsonb_array_elements(p_import_payload -> 'questions') AS elem
    LOOP
      v_q_type := COALESCE(NULLIF(v_q ->> 'questionType', '')::public.question_type, 'text'::public.question_type);
      v_eval_mode := CASE
        WHEN v_q_type = 'long_form' THEN 'manual'::public.evaluation_mode
        ELSE COALESCE(NULLIF(v_q ->> 'evaluationMode', '')::public.evaluation_mode, 'auto'::public.evaluation_mode)
      END;

      INSERT INTO public.challenges (
        event_id, level_id, sort_order, title, instructions, prompt_markdown,
        code_snippet, code_language, question_type, options_json, evaluation_mode,
        difficulty, is_required, is_published, max_points, challenge_config
      )
      VALUES (
        p_event_id,
        v_lvl_id,
        v_next_chg_order,
        left(COALESCE(NULLIF(btrim(v_q ->> 'title'), ''), 'Draft Question ' || v_next_chg_order::text), 160),
        COALESCE(v_q ->> 'instructions', 'Verify draft instructions before publishing.'),
        COALESCE(NULLIF(btrim(v_q ->> 'promptMarkdown'), ''), 'Imported prompt missing — edit before publish.'),
        NULLIF(v_q ->> 'codeSnippet', ''),
        NULLIF(v_q ->> 'codeLanguage', ''),
        v_q_type,
        CASE WHEN v_q_type IN ('multiple_choice', 'multi_select') THEN COALESCE(v_q -> 'optionsJson', '[{"id":"opt-1","label":"Option A","sortOrder":1},{"id":"opt-2","label":"Option B","sortOrder":2}]'::jsonb) ELSE NULL END,
        v_eval_mode,
        COALESCE(NULLIF(v_q ->> 'difficulty', ''), 'standard'),
        COALESCE((v_q ->> 'isRequired')::boolean, true),
        false, -- Strict non-negotiable draft guarantee
        GREATEST(0, COALESCE((v_q ->> 'maxPoints')::numeric(10, 2), 100.00)),
        COALESCE(v_q -> 'challengeConfig', '{}'::jsonb)
      )
      RETURNING id INTO v_chg_id;

      v_answer_cfg := COALESCE(v_q -> 'validationConfig', '{}'::jsonb);
      INSERT INTO public.challenge_answer_configs (challenge_id, event_id, validation_config, updated_by)
      VALUES (v_chg_id, p_event_id, v_answer_cfg, v_user_id);

      v_next_chg_order := v_next_chg_order + 1;
      v_imported_count := v_imported_count + 1;
    END LOOP;
  END IF;

  SELECT COALESCE(MAX(display_order), 0) + 1 INTO v_next_order FROM public.activities WHERE event_id = p_event_id;
  v_code := 'ACT-IMP-' || substring(replace(gen_random_uuid()::text, '-', ''), 1, 6);

  INSERT INTO public.activities (
    event_id, code, title, description, instructions_markdown,
    activity_type, display_order, is_published, availability_mode,
    linked_level_id, max_score, evaluation_mode, allow_resubmission,
    submission_config, created_by
  )
  VALUES (
    p_event_id,
    v_code,
    v_act_title,
    COALESCE(p_import_payload ->> 'description', 'Imported activity draft.'),
    COALESCE(p_import_payload ->> 'instructionsMarkdown', 'Review extracted content and answer keys before publishing.'),
    v_act_type,
    v_next_order,
    false, -- Strict draft-only invariant
    'locked',
    v_lvl_id,
    GREATEST(0, COALESCE((p_import_payload ->> 'maxScore')::numeric(10, 2), 100.00)),
    CASE WHEN v_act_type IN ('interactive_quiz', 'puzzle_escape_room') THEN 'auto'::public.evaluation_mode ELSE 'manual'::public.evaluation_mode END,
    false,
    COALESCE(p_import_payload -> 'submissionConfig', '{}'::jsonb),
    v_user_id
  )
  RETURNING id INTO v_act_id;

  INSERT INTO public.activity_import_batches (
    event_id, activity_id, source_format, source_filename,
    ai_assisted, status, total_items, warning_count,
    import_summary, imported_by_user_id
  )
  VALUES (
    p_event_id,
    v_act_id,
    v_source_fmt,
    v_filename,
    v_ai_assisted,
    'saved_as_draft',
    GREATEST(1, v_imported_count),
    v_warnings,
    jsonb_build_object('levelId', v_lvl_id, 'questionCount', v_imported_count, 'published', false),
    v_user_id
  )
  RETURNING id INTO v_batch_id;

  RETURN jsonb_build_object(
    'batchId', v_batch_id,
    'activityId', v_act_id,
    'linkedLevelId', v_lvl_id,
    'importedQuestionCount', v_imported_count,
    'isPublished', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_import_activity_drafts(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_import_activity_drafts(uuid, jsonb) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Unified Manual & Hybrid Grading Queue and Authoritative Scoring RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_admin_list_grading_queue(
  p_event_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_challenge_subs jsonb := '[]'::jsonb;
  v_activity_subs jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin','grader']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin or grader authorization required' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'submissionId', s.id,
      'teamId', s.team_id,
      'teamName', t.name,
      'challengeId', s.challenge_id,
      'challengeTitle', c.title,
      'questionType', c.question_type,
      'maxPoints', c.max_points,
      'attemptNumber', s.attempt_number,
      'payload', s.payload,
      'evaluationStatus', s.evaluation_status,
      'rawScore', s.raw_score,
      'feedback', s.feedback,
      'submittedAt', s.submitted_at,
      'gradedAt', s.graded_at
    ) ORDER BY (s.evaluation_status = 'pending_manual') DESC, s.submitted_at DESC
  ), '[]'::jsonb)
  INTO v_challenge_subs
  FROM public.submissions s
  JOIN public.teams t ON t.id = s.team_id AND t.event_id = s.event_id
  JOIN public.challenges c ON c.id = s.challenge_id AND c.event_id = s.event_id
  WHERE s.event_id = p_event_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'submissionId', s.id,
      'activityId', s.activity_id,
      'activityTitle', a.title,
      'activityType', a.activity_type,
      'evaluationMode', a.evaluation_mode,
      'maxScore', a.max_score,
      'rubricConfig', a.rubric_config,
      'teamId', s.team_id,
      'teamName', t.name,
      'versionNumber', s.version_number,
      'isLatest', s.is_latest,
      'status', s.status,
      'responseData', s.response_data,
      'externalLinks', s.external_links,
      'autoScore', s.auto_score,
      'manualScore', s.manual_score,
      'awardedScore', s.awarded_score,
      'rubricScores', s.rubric_scores,
      'reviewerComments', s.reviewer_comments,
      'isResultReleased', s.is_result_released,
      'submittedAt', s.submitted_at,
      'evaluatedAt', s.evaluated_at,
      'files', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', f.id,
            'originalFilename', f.original_filename,
            'verifiedMime', f.verified_mime,
            'fileExtension', f.file_extension,
            'byteSize', f.byte_size
          )
        )
        FROM public.storage_objects f
        WHERE f.id = ANY(s.attached_file_ids) AND f.retention_status = 'active'
      ), '[]'::jsonb)
    ) ORDER BY (s.status IN ('submitted','under_review')) DESC, s.submitted_at DESC NULLS LAST, s.created_at DESC
  ), '[]'::jsonb)
  INTO v_activity_subs
  FROM public.activity_submissions s
  JOIN public.activities a ON a.id = s.activity_id AND a.event_id = s.event_id
  JOIN public.teams t ON t.id = s.team_id AND t.event_id = s.event_id
  WHERE s.event_id = p_event_id
    AND s.status <> 'in_progress';

  RETURN jsonb_build_object(
    'challengeSubmissions', v_challenge_subs,
    'activitySubmissions', v_activity_subs
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_list_grading_queue(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_list_grading_queue(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_grade_challenge_submission(
  p_event_id uuid,
  p_submission_id uuid,
  p_awarded_score numeric,
  p_evaluation_status text,
  p_feedback text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_event public.events;
  v_sub public.submissions;
  v_chg public.challenges;
  v_tcs public.team_challenge_states;
  v_eval public.submission_eval_status;
  v_net_award numeric(10, 2);
  v_new_best numeric(10, 2);
  v_delta numeric(10, 2);
  v_next_chg_status public.team_challenge_status;
  v_newly_unlocked uuid[];
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin','grader']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin or grader authorization required' USING ERRCODE = '42501';
  END IF;

  IF p_evaluation_status NOT IN ('correct', 'partial', 'incorrect') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: evaluation status must be correct, partial, or incorrect' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR SHARE;
  SELECT * INTO v_sub FROM public.submissions WHERE id = p_submission_id AND event_id = p_event_id FOR UPDATE;
  IF v_sub.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: submission not found in this event' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_chg FROM public.challenges WHERE id = v_sub.challenge_id AND event_id = p_event_id;
  IF p_awarded_score < 0 OR p_awarded_score > v_chg.max_points THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: score must be between 0 and %', v_chg.max_points USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.team_challenge_states (event_id, team_id, challenge_id)
  VALUES (p_event_id, v_sub.team_id, v_sub.challenge_id)
  ON CONFLICT (team_id, challenge_id) DO NOTHING;

  SELECT * INTO v_tcs
  FROM public.team_challenge_states tcs
  WHERE tcs.team_id = v_sub.team_id AND tcs.challenge_id = v_sub.challenge_id
  FOR UPDATE;

  v_eval := p_evaluation_status::public.submission_eval_status;
  IF v_event.hint_penalty_mode = 'cap_to_challenge_award' AND p_awarded_score > 0 THEN
    v_net_award := GREATEST(0.00, ROUND(p_awarded_score - v_tcs.total_hint_penalty, 2));
  ELSE
    v_net_award := ROUND(p_awarded_score, 2);
  END IF;

  UPDATE public.submissions
  SET
    evaluation_status = v_eval,
    raw_score = v_net_award,
    feedback = NULLIF(btrim(COALESCE(p_feedback, '')), ''),
    graded_by_user_id = v_user_id,
    graded_at = v_now
  WHERE id = v_sub.id;

  SELECT COALESCE(MAX(s.raw_score), 0.00)
  INTO v_new_best
  FROM public.submissions s
  WHERE s.team_id = v_sub.team_id
    AND s.challenge_id = v_sub.challenge_id
    AND s.evaluation_status IN ('correct', 'partial');

  v_delta := ROUND(v_new_best - v_tcs.best_awarded_points, 2);

  IF v_delta <> 0 THEN
    INSERT INTO public.score_events (
      event_id, team_id, source_type, source_ref_id, idempotency_key,
      points_delta, effective_elapsed_ms, reason, actor_user_id
    )
    VALUES (
      p_event_id,
      v_sub.team_id,
      CASE WHEN v_tcs.best_awarded_points = 0 AND v_delta > 0 THEN 'challenge_solve'::public.score_source_type ELSE 'submission_regrade'::public.score_source_type END,
      v_sub.id,
      'grade:' || v_sub.id::text || ':' || replace(pg_catalog.clock_timestamp()::text, ' ', '_'),
      v_delta,
      v_sub.effective_elapsed_ms,
      'Graded challenge submission: ' || v_chg.title,
      v_user_id
    );
  END IF;

  IF v_delta > 0 THEN
    UPDATE public.submissions SET awarded_delta = awarded_delta + v_delta WHERE id = v_sub.id;
  END IF;

  v_next_chg_status := CASE
    WHEN v_eval IN ('correct', 'partial') OR v_new_best > 0 THEN 'solved'::public.team_challenge_status
    ELSE 'in_progress'::public.team_challenge_status
  END;

  UPDATE public.team_challenge_states
  SET
    status = v_next_chg_status,
    best_awarded_points = v_new_best,
    solved_at = CASE WHEN v_next_chg_status = 'solved' THEN COALESCE(solved_at, v_now) ELSE solved_at END,
    solved_submission_id = CASE WHEN v_next_chg_status = 'solved' THEN v_sub.id ELSE solved_submission_id END
  WHERE id = v_tcs.id;

  v_newly_unlocked := public.fn_sync_team_level_progression(p_event_id, v_sub.team_id);
  PERFORM public.fn_refresh_team_snapshot_metrics(p_event_id, v_sub.team_id);

  RETURN jsonb_build_object(
    'submissionId', v_sub.id,
    'evaluationStatus', v_eval,
    'rawScore', v_net_award,
    'ledgerDelta', v_delta,
    'newlyUnlockedLevelIds', to_jsonb(COALESCE(v_newly_unlocked, ARRAY[]::uuid[]))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_grade_challenge_submission(uuid, uuid, numeric, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_grade_challenge_submission(uuid, uuid, numeric, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_evaluate_activity_submission(
  p_event_id uuid,
  p_submission_id uuid,
  p_manual_score numeric,
  p_status text,
  p_rubric_scores jsonb DEFAULT '{}'::jsonb,
  p_comments text DEFAULT '',
  p_release_result boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_sub public.activity_submissions;
  v_act public.activities;
  v_tas public.team_activity_states;
  v_next_status public.activity_submission_status;
  v_total_award numeric(10, 2);
  v_new_best numeric(10, 2);
  v_delta numeric(10, 2);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin','grader']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin or grader authorization required' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('under_review', 'evaluated', 'accepted', 'rejected', 'revision_requested') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: invalid evaluation status %', p_status USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_sub FROM public.activity_submissions WHERE id = p_submission_id AND event_id = p_event_id FOR UPDATE;
  IF v_sub.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: activity submission not found' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_act FROM public.activities WHERE id = v_sub.activity_id AND event_id = p_event_id;
  IF v_sub.status = 'in_progress' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: cannot grade unsubmitted draft' USING ERRCODE = 'P0001';
  END IF;

  IF p_manual_score IS NOT NULL AND p_manual_score < 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: manualScore cannot be negative' USING ERRCODE = 'P0001';
  END IF;

  v_total_award := ROUND(COALESCE(v_sub.auto_score, 0.00) + COALESCE(p_manual_score, 0.00), 2);
  IF v_total_award > v_act.max_score THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: total marks (%) exceed activity maximum (%)', v_total_award, v_act.max_score
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.team_activity_states (event_id, team_id, activity_id)
  VALUES (p_event_id, v_sub.team_id, v_sub.activity_id)
  ON CONFLICT (team_id, activity_id) DO NOTHING;

  SELECT * INTO v_tas
  FROM public.team_activity_states tas
  WHERE tas.team_id = v_sub.team_id AND tas.activity_id = v_sub.activity_id
  FOR UPDATE;

  v_next_status := p_status::public.activity_submission_status;

  UPDATE public.activity_submissions
  SET
    status = v_next_status,
    manual_score = CASE WHEN p_manual_score IS NULL THEN manual_score ELSE ROUND(p_manual_score, 2) END,
    awarded_score = CASE WHEN p_status IN ('evaluated', 'accepted', 'rejected') THEN v_total_award ELSE 0.00 END,
    rubric_scores = COALESCE(p_rubric_scores, '{}'::jsonb),
    reviewer_user_id = v_user_id,
    reviewer_comments = NULLIF(btrim(COALESCE(p_comments, '')), ''),
    evaluated_at = v_now,
    is_result_released = p_release_result,
    released_at = CASE WHEN p_release_result THEN COALESCE(released_at, v_now) ELSE NULL END
  WHERE id = v_sub.id;

  SELECT COALESCE(MAX(s.awarded_score), 0.00)
  INTO v_new_best
  FROM public.activity_submissions s
  WHERE s.team_id = v_sub.team_id
    AND s.activity_id = v_sub.activity_id
    AND s.status IN ('evaluated', 'accepted', 'rejected');

  v_delta := ROUND(v_new_best - v_tas.best_awarded_points, 2);

  IF v_delta <> 0 THEN
    INSERT INTO public.score_events (
      event_id, team_id, source_type, source_ref_id, idempotency_key,
      points_delta, effective_elapsed_ms, reason, actor_user_id
    )
    VALUES (
      p_event_id,
      v_sub.team_id,
      CASE
        WHEN v_tas.best_awarded_points = 0 AND v_delta > 0 THEN 'activity_solve'::public.score_source_type
        WHEN v_delta > 0 THEN 'activity_upgrade'::public.score_source_type
        ELSE 'activity_regrade'::public.score_source_type
      END,
      v_sub.id,
      'act_eval:' || v_sub.id::text || ':' || replace(pg_catalog.clock_timestamp()::text, ' ', '_'),
      v_delta,
      v_sub.effective_elapsed_ms,
      'Evaluated activity (' || p_status || '): ' || v_act.title,
      v_user_id
    );
  END IF;

  UPDATE public.team_activity_states
  SET
    current_status = CASE WHEN v_sub.is_latest THEN v_next_status ELSE current_status END,
    best_awarded_points = v_new_best
  WHERE id = v_tas.id;

  PERFORM public.fn_refresh_team_snapshot_metrics(p_event_id, v_sub.team_id);

  RETURN jsonb_build_object(
    'submissionId', v_sub.id,
    'status', v_next_status,
    'awardedScore', CASE WHEN p_status IN ('evaluated', 'accepted', 'rejected') THEN v_total_award ELSE 0.00 END,
    'bestAwardedPoints', v_new_best,
    'ledgerDelta', v_delta,
    'isResultReleased', p_release_result
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_evaluate_activity_submission(uuid, uuid, numeric, text, jsonb, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_evaluate_activity_submission(uuid, uuid, numeric, text, jsonb, text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_adjust_team_score(
  p_event_id uuid,
  p_team_id uuid,
  p_points_delta numeric,
  p_reason text,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_event public.events;
  v_team public.teams;
  v_elapsed_ms bigint := 0;
  v_snap public.team_score_snapshots;
  v_score_event_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin authorization required for manual adjustments' USING ERRCODE = '42501';
  END IF;

  IF char_length(btrim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: a non-empty audit reason (>= 3 chars) is required' USING ERRCODE = 'P0001';
  END IF;

  IF p_points_delta = 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: points delta must be non-zero' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id;
  SELECT * INTO v_team FROM public.teams WHERE id = p_team_id AND event_id = p_event_id;
  IF v_event.id IS NULL OR v_team.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: team not found in event' USING ERRCODE = 'P0001';
  END IF;

  IF v_event.actual_start_at IS NOT NULL THEN
    v_elapsed_ms := GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (v_now - v_event.actual_start_at)) * 1000)::bigint - v_event.accumulated_pause_ms);
  END IF;

  INSERT INTO public.score_events (
    event_id, team_id, source_type, source_ref_id, idempotency_key,
    points_delta, effective_elapsed_ms, reason, actor_user_id
  )
  VALUES (
    p_event_id, p_team_id, 'manual_adjustment', NULL, btrim(p_idempotency_key),
    ROUND(p_points_delta, 2), v_elapsed_ms, btrim(p_reason), v_user_id
  )
  ON CONFLICT (event_id, team_id, source_type, idempotency_key) DO NOTHING
  RETURNING id INTO v_score_event_id;

  IF v_score_event_id IS NOT NULL THEN
    INSERT INTO public.audit_logs (
      organization_id, event_id, actor_user_id, actor_role, action,
      target_type, target_id, after_state
    )
    VALUES (
      v_event.organization_id, p_event_id, v_user_id, 'event_admin', 'score_events.manual_adjustment',
      'team', p_team_id, jsonb_build_object('pointsDelta', ROUND(p_points_delta, 2), 'reason', btrim(p_reason))
    );
  END IF;

  PERFORM public.fn_refresh_team_snapshot_metrics(p_event_id, p_team_id);

  SELECT * INTO v_snap FROM public.team_score_snapshots WHERE team_id = p_team_id;

  RETURN jsonb_build_object(
    'scoreEventId', v_score_event_id,
    'teamId', p_team_id,
    'effectiveScore', COALESCE(v_snap.effective_score, 0.00),
    'rawLedgerSum', COALESCE(v_snap.raw_ledger_sum, 0.00)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_adjust_team_score(uuid, uuid, numeric, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_adjust_team_score(uuid, uuid, numeric, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_admin_get_scoring_ledger(
  p_event_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_teams jsonb := '[]'::jsonb;
  v_ledger jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin','grader','proctor','viewer']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event staff authorization required' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'teamId', t.id,
      'teamName', t.name,
      'teamStatus', t.status,
      'rawLedgerSum', COALESCE(s.raw_ledger_sum, 0.00),
      'effectiveScore', COALESCE(s.effective_score, 0.00),
      'solvedCount', COALESCE(s.solved_count, 0),
      'levelsCompletedCount', COALESCE(s.levels_completed_count, 0),
      'hintsUsedCount', COALESCE(s.hints_used_count, 0),
      'wrongAttemptsCount', COALESCE(s.wrong_attempts_count, 0)
    ) ORDER BY COALESCE(s.effective_score, 0.00) DESC, t.name ASC
  ), '[]'::jsonb)
  INTO v_teams
  FROM public.teams t
  LEFT JOIN public.team_score_snapshots s ON s.team_id = t.id AND s.event_id = t.event_id
  WHERE t.event_id = p_event_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', se.id,
      'teamId', se.team_id,
      'teamName', t.name,
      'sourceType', se.source_type,
      'pointsDelta', se.points_delta,
      'reason', se.reason,
      'effectiveElapsedMs', se.effective_elapsed_ms,
      'createdAt', se.created_at
    ) ORDER BY se.created_at DESC
  ), '[]'::jsonb)
  INTO v_ledger
  FROM public.score_events se
  JOIN public.teams t ON t.id = se.team_id AND t.event_id = se.event_id
  WHERE se.event_id = p_event_id;

  RETURN jsonb_build_object('teams', v_teams, 'scoreEvents', v_ledger);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_get_scoring_ledger(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_get_scoring_ledger(uuid) TO authenticated;
