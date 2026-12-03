-- ============================================================================
-- Migration: 20261129001500_phase5_grading_queue_teams_and_cleanup.sql
-- Purpose:   Enhance rpc_admin_list_grading_queue with per-team summary tiles
--            and provide server-authorized RPCs for deleting individual
--            submission entries or pruning superseded old versions while
--            preserving append-only ledger invariants and audit trails.
-- Depends:   20261129001400_phase5_admin_eval_and_import_rpcs.sql
-- ============================================================================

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
  v_teams jsonb := '[]'::jsonb;
  v_challenge_subs jsonb := '[]'::jsonb;
  v_activity_subs jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin','grader']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin or grader authorization required' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(team_row), '[]'::jsonb)
  INTO v_teams
  FROM (
    SELECT jsonb_build_object(
      'teamId', t.id,
      'teamName', t.name,
      'teamStatus', t.status,
      'effectiveScore', COALESCE(snap.effective_score, 0.00),
      'pendingActivityCount', COALESCE((
        SELECT COUNT(*)::int
        FROM public.activity_submissions a_sub
        WHERE a_sub.event_id = p_event_id
          AND a_sub.team_id = t.id
          AND a_sub.status IN ('submitted', 'under_review', 'revision_requested')
      ), 0),
      'pendingChallengeCount', COALESCE((
        SELECT COUNT(*)::int
        FROM public.submissions c_sub
        WHERE c_sub.event_id = p_event_id
          AND c_sub.team_id = t.id
          AND c_sub.evaluation_status = 'pending_manual'
      ), 0),
      'activitySubmissionCount', COALESCE((
        SELECT COUNT(*)::int
        FROM public.activity_submissions a_sub
        WHERE a_sub.event_id = p_event_id
          AND a_sub.team_id = t.id
          AND a_sub.status <> 'in_progress'
      ), 0),
      'challengeSubmissionCount', COALESCE((
        SELECT COUNT(*)::int
        FROM public.submissions c_sub
        WHERE c_sub.event_id = p_event_id
          AND c_sub.team_id = t.id
      ), 0),
      'oldEntriesCount', (
        COALESCE((
          SELECT COUNT(*)::int
          FROM public.activity_submissions a_old
          WHERE a_old.event_id = p_event_id
            AND a_old.team_id = t.id
            AND a_old.is_latest = false
        ), 0)
        + COALESCE((
          SELECT COUNT(*)::int
          FROM public.submissions c_old
          LEFT JOIN public.team_challenge_states tcs
            ON tcs.team_id = c_old.team_id AND tcs.challenge_id = c_old.challenge_id
          WHERE c_old.event_id = p_event_id
            AND c_old.team_id = t.id
            AND c_old.id <> COALESCE(
              tcs.solved_submission_id,
              (
                SELECT s_lat.id
                FROM public.submissions s_lat
                WHERE s_lat.team_id = c_old.team_id
                  AND s_lat.challenge_id = c_old.challenge_id
                ORDER BY s_lat.attempt_number DESC
                LIMIT 1
              )
            )
        ), 0)
      ),
      'lastSubmittedAt', (
        SELECT NULLIF(
          GREATEST(
            COALESCE((
              SELECT MAX(a_sub.submitted_at)
              FROM public.activity_submissions a_sub
              WHERE a_sub.event_id = p_event_id AND a_sub.team_id = t.id AND a_sub.status <> 'in_progress'
            ), '-infinity'::timestamptz),
            COALESCE((
              SELECT MAX(c_sub.submitted_at)
              FROM public.submissions c_sub
              WHERE c_sub.event_id = p_event_id AND c_sub.team_id = t.id
            ), '-infinity'::timestamptz)
          ),
          '-infinity'::timestamptz
        )
      )
    ) AS team_row
    FROM public.teams t
    LEFT JOIN public.team_score_snapshots snap
      ON snap.team_id = t.id AND snap.event_id = t.event_id
    WHERE t.event_id = p_event_id
    ORDER BY
      (
        COALESCE((
          SELECT COUNT(*)
          FROM public.activity_submissions a_sub
          WHERE a_sub.event_id = p_event_id
            AND a_sub.team_id = t.id
            AND a_sub.status IN ('submitted', 'under_review', 'revision_requested')
        ), 0)
        + COALESCE((
          SELECT COUNT(*)
          FROM public.submissions c_sub
          WHERE c_sub.event_id = p_event_id
            AND c_sub.team_id = t.id
            AND c_sub.evaluation_status = 'pending_manual'
        ), 0)
      ) DESC,
      (
        COALESCE((
          SELECT COUNT(*)
          FROM public.activity_submissions a_sub
          WHERE a_sub.event_id = p_event_id AND a_sub.team_id = t.id AND a_sub.status <> 'in_progress'
        ), 0)
        + COALESCE((
          SELECT COUNT(*)
          FROM public.submissions c_sub
          WHERE c_sub.event_id = p_event_id AND c_sub.team_id = t.id
        ), 0)
      ) DESC,
      t.name ASC
  ) ranked;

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
      'isLatest', (
        s.id = COALESCE(
          tcs.solved_submission_id,
          (
            SELECT s_lat.id
            FROM public.submissions s_lat
            WHERE s_lat.team_id = s.team_id AND s_lat.challenge_id = s.challenge_id
            ORDER BY s_lat.attempt_number DESC
            LIMIT 1
          )
        )
      ),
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
  LEFT JOIN public.team_challenge_states tcs
    ON tcs.team_id = s.team_id AND tcs.challenge_id = s.challenge_id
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
    ) ORDER BY (s.status IN ('submitted','under_review','revision_requested')) DESC, s.submitted_at DESC NULLS LAST, s.created_at DESC
  ), '[]'::jsonb)
  INTO v_activity_subs
  FROM public.activity_submissions s
  JOIN public.activities a ON a.id = s.activity_id AND a.event_id = s.event_id
  JOIN public.teams t ON t.id = s.team_id AND t.event_id = s.event_id
  WHERE s.event_id = p_event_id
    AND s.status <> 'in_progress';

  RETURN jsonb_build_object(
    'teams', v_teams,
    'challengeSubmissions', v_challenge_subs,
    'activitySubmissions', v_activity_subs
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_list_grading_queue(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_list_grading_queue(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- Admin Delete Single Submission Entry (preserves append-only ledger integrity)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_admin_delete_submission_entry(
  p_event_id uuid,
  p_entry_kind text,
  p_submission_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_org_id uuid;
  v_delta numeric(10, 2) := 0.00;
  v_act_sub public.activity_submissions;
  v_tas public.team_activity_states;
  v_new_best numeric(10, 2) := 0.00;
  v_latest_sub public.activity_submissions;
  v_final_count int := 0;
  v_chg_sub public.submissions;
  v_tcs public.team_challenge_states;
  v_best_chg public.submissions;
  v_latest_chg public.submissions;
  v_chg_count int := 0;
  v_elapsed_ms bigint := 0;
  v_event public.events;
  v_now timestamptz := pg_catalog.now();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin authorization required to delete submission entries' USING ERRCODE = '42501';
  END IF;

  IF p_entry_kind NOT IN ('activity', 'challenge') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: entry kind must be activity or challenge' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id;
  v_org_id := v_event.organization_id;
  IF v_event.actual_start_at IS NOT NULL THEN
    v_elapsed_ms := GREATEST(
      0,
      FLOOR(EXTRACT(EPOCH FROM (v_now - v_event.actual_start_at)) * 1000)::bigint - v_event.accumulated_pause_ms
    );
  END IF;

  IF p_entry_kind = 'activity' THEN
    SELECT * INTO v_act_sub
    FROM public.activity_submissions s
    WHERE s.id = p_submission_id AND s.event_id = p_event_id
    FOR UPDATE;

    IF v_act_sub.id IS NULL THEN
      RAISE EXCEPTION 'NOT_FOUND: activity submission not found' USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_tas
    FROM public.team_activity_states tas
    WHERE tas.team_id = v_act_sub.team_id AND tas.activity_id = v_act_sub.activity_id
    FOR UPDATE;

    DELETE FROM public.activity_submissions WHERE id = v_act_sub.id;

    SELECT * INTO v_latest_sub
    FROM public.activity_submissions s
    WHERE s.team_id = v_act_sub.team_id AND s.activity_id = v_act_sub.activity_id
    ORDER BY s.version_number DESC
    LIMIT 1;

    IF v_latest_sub.id IS NOT NULL THEN
      UPDATE public.activity_submissions
      SET is_latest = (id = v_latest_sub.id)
      WHERE team_id = v_act_sub.team_id AND activity_id = v_act_sub.activity_id;
    END IF;

    SELECT
      COALESCE(MAX(s.awarded_score) FILTER (WHERE s.status IN ('evaluated', 'accepted', 'rejected')), 0.00),
      COUNT(*) FILTER (WHERE s.status <> 'in_progress')::int
    INTO v_new_best, v_final_count
    FROM public.activity_submissions s
    WHERE s.team_id = v_act_sub.team_id AND s.activity_id = v_act_sub.activity_id;

    IF v_tas.id IS NOT NULL THEN
      v_delta := ROUND(v_new_best - v_tas.best_awarded_points, 2);
      IF v_delta <> 0 THEN
        INSERT INTO public.score_events (
          event_id, team_id, source_type, source_ref_id, idempotency_key,
          points_delta, effective_elapsed_ms, reason, actor_user_id
        )
        VALUES (
          p_event_id,
          v_act_sub.team_id,
          'activity_regrade',
          v_act_sub.id,
          'del_act:' || v_act_sub.id::text || ':' || replace(pg_catalog.clock_timestamp()::text, ' ', '_'),
          v_delta,
          v_elapsed_ms,
          'Deleted old activity submission entry (v' || v_act_sub.version_number::text || ')',
          v_user_id
        );
      END IF;

      UPDATE public.team_activity_states
      SET
        current_status = COALESCE(v_latest_sub.status, 'not_started'::public.activity_submission_status),
        submission_count = v_final_count,
        best_awarded_points = v_new_best,
        latest_submission_id = v_latest_sub.id,
        last_submitted_at = (
          SELECT MAX(s.submitted_at)
          FROM public.activity_submissions s
          WHERE s.team_id = v_act_sub.team_id
            AND s.activity_id = v_act_sub.activity_id
            AND s.status <> 'in_progress'
        )
      WHERE id = v_tas.id;
    END IF;

    INSERT INTO public.audit_logs (
      organization_id, event_id, actor_user_id, actor_role, action,
      target_type, target_id, before_state
    )
    VALUES (
      v_org_id, p_event_id, v_user_id, 'event_admin', 'submissions.delete_activity_entry',
      'activity_submission', v_act_sub.id,
      jsonb_build_object(
        'teamId', v_act_sub.team_id,
        'activityId', v_act_sub.activity_id,
        'versionNumber', v_act_sub.version_number,
        'awardedScore', v_act_sub.awarded_score
      )
    );

    PERFORM public.fn_refresh_team_snapshot_metrics(p_event_id, v_act_sub.team_id);

    RETURN jsonb_build_object(
      'deleted', true,
      'entryKind', 'activity',
      'submissionId', v_act_sub.id,
      'ledgerDelta', v_delta
    );
  END IF;

  -- Challenge entry deletion branch
  SELECT * INTO v_chg_sub
  FROM public.submissions s
  WHERE s.id = p_submission_id AND s.event_id = p_event_id
  FOR UPDATE;

  IF v_chg_sub.id IS NULL THEN
    RAISE EXCEPTION 'NOT_FOUND: challenge submission not found' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_tcs
  FROM public.team_challenge_states tcs
  WHERE tcs.team_id = v_chg_sub.team_id AND tcs.challenge_id = v_chg_sub.challenge_id
  FOR UPDATE;

  DELETE FROM public.submissions WHERE id = v_chg_sub.id;

  SELECT * INTO v_best_chg
  FROM public.submissions s
  WHERE s.team_id = v_chg_sub.team_id
    AND s.challenge_id = v_chg_sub.challenge_id
    AND s.evaluation_status IN ('correct', 'partial')
  ORDER BY s.raw_score DESC, s.submitted_at ASC
  LIMIT 1;

  SELECT * INTO v_latest_chg
  FROM public.submissions s
  WHERE s.team_id = v_chg_sub.team_id AND s.challenge_id = v_chg_sub.challenge_id
  ORDER BY s.attempt_number DESC
  LIMIT 1;

  SELECT COALESCE(MAX(s.attempt_number), 0)::int
  INTO v_chg_count
  FROM public.submissions s
  WHERE s.team_id = v_chg_sub.team_id AND s.challenge_id = v_chg_sub.challenge_id;

  v_new_best := COALESCE(v_best_chg.raw_score, 0.00);

  IF v_tcs.id IS NOT NULL THEN
    v_delta := ROUND(v_new_best - v_tcs.best_awarded_points, 2);
    IF v_delta <> 0 THEN
      INSERT INTO public.score_events (
        event_id, team_id, source_type, source_ref_id, idempotency_key,
        points_delta, effective_elapsed_ms, reason, actor_user_id
      )
      VALUES (
        p_event_id,
        v_chg_sub.team_id,
        'submission_regrade',
        v_chg_sub.id,
        'del_chg:' || v_chg_sub.id::text || ':' || replace(pg_catalog.clock_timestamp()::text, ' ', '_'),
        v_delta,
        v_elapsed_ms,
        'Deleted old challenge submission entry (#' || v_chg_sub.attempt_number::text || ')',
        v_user_id
      );
    END IF;

    UPDATE public.team_challenge_states
    SET
      attempts_used = v_chg_count,
      best_awarded_points = v_new_best,
      status = CASE
        WHEN v_best_chg.id IS NOT NULL THEN 'solved'::public.team_challenge_status
        WHEN v_latest_chg.evaluation_status = 'pending_manual' THEN 'pending_manual_review'::public.team_challenge_status
        WHEN v_chg_count > 0 THEN 'in_progress'::public.team_challenge_status
        ELSE 'unattempted'::public.team_challenge_status
      END,
      last_submitted_at = v_latest_chg.submitted_at,
      solved_at = CASE WHEN v_best_chg.id IS NOT NULL THEN COALESCE(solved_at, v_best_chg.submitted_at) ELSE NULL END,
      solved_submission_id = v_best_chg.id
    WHERE id = v_tcs.id;
  END IF;

  INSERT INTO public.audit_logs (
    organization_id, event_id, actor_user_id, actor_role, action,
    target_type, target_id, before_state
  )
  VALUES (
    v_org_id, p_event_id, v_user_id, 'event_admin', 'submissions.delete_challenge_entry',
    'submission', v_chg_sub.id,
    jsonb_build_object(
      'teamId', v_chg_sub.team_id,
      'challengeId', v_chg_sub.challenge_id,
      'attemptNumber', v_chg_sub.attempt_number,
      'rawScore', v_chg_sub.raw_score
    )
  );

  PERFORM public.fn_refresh_team_snapshot_metrics(p_event_id, v_chg_sub.team_id);

  RETURN jsonb_build_object(
    'deleted', true,
    'entryKind', 'challenge',
    'submissionId', v_chg_sub.id,
    'ledgerDelta', v_delta
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_delete_submission_entry(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_delete_submission_entry(uuid, text, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- Admin Prune Superseded Old Entries (keeps latest / winning submission per task)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_admin_prune_old_submissions(
  p_event_id uuid,
  p_team_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_org_id uuid;
  v_del_act_ids uuid[] := ARRAY[]::uuid[];
  v_del_chg_ids uuid[] := ARRAY[]::uuid[];
  v_tid uuid;
  v_tas public.team_activity_states;
  v_tcs public.team_challenge_states;
  v_new_best numeric(10, 2);
  v_delta numeric(10, 2);
  v_cnt int;
  v_event public.events;
  v_now timestamptz := pg_catalog.now();
  v_elapsed_ms bigint := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_event_role(p_event_id, ARRAY['event_admin']::public.event_staff_role[]) THEN
    RAISE EXCEPTION 'FORBIDDEN: event_admin authorization required to delete old entries' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id;
  v_org_id := v_event.organization_id;
  IF v_event.actual_start_at IS NOT NULL THEN
    v_elapsed_ms := GREATEST(
      0,
      FLOOR(EXTRACT(EPOCH FROM (v_now - v_event.actual_start_at)) * 1000)::bigint - v_event.accumulated_pause_ms
    );
  END IF;

  -- Lock impacted state rows and collect obsolete activity submissions (is_latest = false)
  SELECT COALESCE(ARRAY_AGG(s.id), ARRAY[]::uuid[])
  INTO v_del_act_ids
  FROM public.activity_submissions s
  WHERE s.event_id = p_event_id
    AND (p_team_id IS NULL OR s.team_id = p_team_id)
    AND s.is_latest = false;

  IF array_length(v_del_act_ids, 1) IS NOT NULL THEN
    DELETE FROM public.activity_submissions WHERE id = ANY(v_del_act_ids);
  END IF;

  -- Reconcile team_activity_states where old entries were removed
  FOR v_tas IN
    SELECT * FROM public.team_activity_states tas
    WHERE tas.event_id = p_event_id
      AND (p_team_id IS NULL OR tas.team_id = p_team_id)
    FOR UPDATE
  LOOP
    SELECT
      COALESCE(MAX(s.awarded_score) FILTER (WHERE s.status IN ('evaluated', 'accepted', 'rejected')), 0.00),
      COUNT(*) FILTER (WHERE s.status <> 'in_progress')::int
    INTO v_new_best, v_cnt
    FROM public.activity_submissions s
    WHERE s.team_id = v_tas.team_id AND s.activity_id = v_tas.activity_id;

    v_delta := ROUND(v_new_best - v_tas.best_awarded_points, 2);
    IF v_delta <> 0 THEN
      INSERT INTO public.score_events (
        event_id, team_id, source_type, source_ref_id, idempotency_key,
        points_delta, effective_elapsed_ms, reason, actor_user_id
      )
      VALUES (
        p_event_id,
        v_tas.team_id,
        'activity_regrade',
        v_tas.activity_id,
        'prune_act:' || v_tas.id::text || ':' || replace(pg_catalog.clock_timestamp()::text, ' ', '_'),
        v_delta,
        v_elapsed_ms,
        'Reconciled points after pruning superseded activity submissions',
        v_user_id
      );
    END IF;

    UPDATE public.team_activity_states
    SET
      submission_count = v_cnt,
      best_awarded_points = v_new_best
    WHERE id = v_tas.id;
  END LOOP;

  -- Collect older non-winning/non-latest challenge submission attempts
  SELECT COALESCE(ARRAY_AGG(c_old.id), ARRAY[]::uuid[])
  INTO v_del_chg_ids
  FROM public.submissions c_old
  LEFT JOIN public.team_challenge_states tcs
    ON tcs.team_id = c_old.team_id AND tcs.challenge_id = c_old.challenge_id
  WHERE c_old.event_id = p_event_id
    AND (p_team_id IS NULL OR c_old.team_id = p_team_id)
    AND c_old.id <> COALESCE(
      tcs.solved_submission_id,
      (
        SELECT s_lat.id
        FROM public.submissions s_lat
        WHERE s_lat.team_id = c_old.team_id AND s_lat.challenge_id = c_old.challenge_id
        ORDER BY s_lat.attempt_number DESC
        LIMIT 1
      )
    );

  IF array_length(v_del_chg_ids, 1) IS NOT NULL THEN
    DELETE FROM public.submissions WHERE id = ANY(v_del_chg_ids);
  END IF;

  FOR v_tcs IN
    SELECT * FROM public.team_challenge_states tcs
    WHERE tcs.event_id = p_event_id
      AND (p_team_id IS NULL OR tcs.team_id = p_team_id)
    FOR UPDATE
  LOOP
    SELECT COALESCE(MAX(s.attempt_number), 0)::int
    INTO v_cnt
    FROM public.submissions s
    WHERE s.team_id = v_tcs.team_id AND s.challenge_id = v_tcs.challenge_id;

    UPDATE public.team_challenge_states
    SET attempts_used = v_cnt
    WHERE id = v_tcs.id;
  END LOOP;

  FOR v_tid IN
    SELECT t.id FROM public.teams t
    WHERE t.event_id = p_event_id AND (p_team_id IS NULL OR t.id = p_team_id)
  LOOP
    PERFORM public.fn_refresh_team_snapshot_metrics(p_event_id, v_tid);
  END LOOP;

  INSERT INTO public.audit_logs (
    organization_id, event_id, actor_user_id, actor_role, action,
    target_type, target_id, after_state
  )
  VALUES (
    v_org_id, p_event_id, v_user_id, 'event_admin', 'submissions.prune_old_entries',
    CASE WHEN p_team_id IS NOT NULL THEN 'team' ELSE 'event' END,
    COALESCE(p_team_id, p_event_id),
    jsonb_build_object(
      'deletedActivityCount', COALESCE(array_length(v_del_act_ids, 1), 0),
      'deletedChallengeCount', COALESCE(array_length(v_del_chg_ids, 1), 0)
    )
  );

  RETURN jsonb_build_object(
    'deletedActivityEntries', COALESCE(array_length(v_del_act_ids, 1), 0),
    'deletedChallengeEntries', COALESCE(array_length(v_del_chg_ids, 1), 0),
    'teamId', p_team_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_prune_old_submissions(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_admin_prune_old_submissions(uuid, uuid) TO authenticated;
