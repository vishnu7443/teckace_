# 07 — Universal Evaluation Engine

**Document ID:** `TEKACE-P5-07`  
**Phase:** Phase 5 — Universal Activity & Submission Engine

---

## 1. Evaluation Modes (`evaluation_mode`)

Every challenge and universal activity executes exclusively inside server-side PostgreSQL `SECURITY DEFINER` RPCs (`supabase/migrations/20261129001200`, `001300`, `001400`):

1. **`auto`**:
   - Challenge engine (`rpc_validate_challenge_response`) validates `numeric` (absolute/relative tolerance), `text` / `code_output` (trim/case/whitespace rules & multi-answer arrays), `code_correction` (expected code normalization), `multiple_choice`, `multi_select` (including exact vs. `partial_credit` formulas), and `final_password` (dependency gate on `requiredLevelIds`/`requiredChallengeIds` + `extensions.crypt` hash or normalized passphrase check).
2. **`manual`**:
   - Challenge type `long_form` and manual activities (`document_task`, `research_case_study`, `presentation_project`, `coding_activity`, `custom_activity`) store submitted versions as `pending_manual` or `submitted`, entering the organizer grading queue (`rpc_admin_list_grading_queue`).
   - Graders or admins (`has_event_role(['event_admin', 'grader'])`) review attachments (via signed URLs), external HTTPS links, and source/text payloads, then evaluate using rubric criteria (`rubric_scores`) via `rpc_admin_grade_challenge_submission` or `rpc_admin_evaluate_activity_submission`.
3. **`hybrid`**:
   - Combines automated objective checks (`auto_score`) with instructor/judge rubric points (`manual_score`). `rpc_admin_evaluate_activity_submission` computes `v_total_award = ROUND(COALESCE(v_sub.auto_score, 0.00) + COALESCE(p_manual_score, 0.00), 2)` and strictly rejects totals exceeding `activities.max_score`.

---

## 2. Controlled Result Release (`is_result_released`)

- While a submission is `submitted`, `under_review`, or graded with `is_result_released = false`:
  - `rpc_get_team_activity_detail` masks `autoScore`, `manualScore`, `awardedScore`, `reviewerComments`, and `evaluatedAt` as `NULL` and `rubricScores` as `{}` (`isResultReleased: false`).
- Once staff invoke `rpc_admin_evaluate_activity_submission(..., p_release_result = true)`, `released_at` is stamped and the team sees finalized marks, breakdown, and reviewer feedback on `/team/activities/:activityId`.
- Grades are never allowed for unsubmitted drafts (`status = 'in_progress'` rejects with `VALIDATION_ERROR`) or negative/over-max points.

---

## 3. Coding Safety Boundary (No Untrusted Execution)

- Coding activities (`coding_activity`) collect language-restricted source text (`allowedLanguages`) and artifact bundles securely as passive data.
- `rpc_save_or_submit_activity` explicitly logs `{ "evaluationMode": ..., "sandboxExecuted": false, "note": "Submitted safely without executing untrusted uploaded code." }` inside `auto_evaluation_details`. No arbitrary participant code executes on the API host or PostgreSQL container.
