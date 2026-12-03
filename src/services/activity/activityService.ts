import { assertValidEnv } from '@/config/env';
import {
  AdminActivitiesWorkspaceResponseSchema,
  AdminGradingQueueResponseSchema,
  AdminScoringLedgerResponseSchema,
  ParsedImportPreviewResponseSchema,
  SaveOrSubmitActivityResultSchema,
  TeamActivitiesResponseSchema,
  TeamActivityDetailResponseSchema,
} from '@/schemas/activityEngine';
import { getPortalRequestHeaders } from '@/services/api/pgApiClient';
import { parseChallengeServiceError } from '@/services/challenge/challengeService';
import { getSupabaseClient } from '@/services/supabase';
import type {
  ActivityExternalLink,
  ActivityRubricItem,
  ActivitySubmissionConfig,
  AdminActivitiesWorkspaceResponse,
  AdminGradingQueueResponse,
  AdminScoringLedgerResponse,
  ImportedQuestionDraftItem,
  ParsedImportPreviewResponse,
  SaveOrSubmitActivityResult,
  TeamActivitiesResponse,
  TeamActivityDetailResponse,
} from '@/types/activityEngine';
import type { Database } from '@/types/database';
import type { ActivityType, EvaluationMode } from '@/types/domain';

function apiBase(): string {
  const cfg = assertValidEnv();
  return cfg.apiBaseUrl.replace(/\/+$/, '') || '/api';
}

async function callActivityRpc(
  fnName: keyof Database['public']['Functions'],
  args: Record<string, unknown>,
): Promise<unknown> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(fnName, args);
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  return data;
}

export async function fetchTeamActivities(eventId?: string): Promise<TeamActivitiesResponse> {
  const data = await callActivityRpc('rpc_get_team_activities', { p_event_id: eventId ?? null });
  return TeamActivitiesResponseSchema.parse(data);
}

export async function fetchTeamActivityDetail(
  activityId: string,
  eventId?: string,
): Promise<TeamActivityDetailResponse> {
  const data = await callActivityRpc('rpc_get_team_activity_detail', {
    p_activity_id: activityId,
    p_event_id: eventId ?? null,
  });
  return TeamActivityDetailResponseSchema.parse(data);
}

export async function saveOrSubmitActivity(params: {
  eventId: string;
  activityId: string;
  idempotencyKey: string;
  mode: 'draft' | 'submit';
  responseData: Record<string, unknown>;
  externalLinks: Array<ActivityExternalLink>;
  attachedFileIds: Array<string>;
}): Promise<SaveOrSubmitActivityResult> {
  const data = await callActivityRpc('rpc_save_or_submit_activity', {
    p_event_id: params.eventId,
    p_activity_id: params.activityId,
    p_idempotency_key: params.idempotencyKey,
    p_mode: params.mode,
    p_response_data: params.responseData,
    p_external_links: params.externalLinks,
    p_attached_file_ids: params.attachedFileIds,
  });
  return SaveOrSubmitActivityResultSchema.parse(data);
}

export async function fetchAdminActivitiesWorkspace(
  eventId: string,
): Promise<AdminActivitiesWorkspaceResponse> {
  const data = await callActivityRpc('rpc_admin_list_activities', { p_event_id: eventId });
  return AdminActivitiesWorkspaceResponseSchema.parse(data);
}

export async function adminUpsertActivity(
  eventId: string,
  input: {
    id?: string;
    code: string;
    title: string;
    description: string;
    instructionsMarkdown: string;
    activityType: ActivityType;
    customTypeKey?: string | null;
    isPublished: boolean;
    availabilityMode: string;
    linkedLevelId?: string | null;
    maxScore: number;
    evaluationMode: EvaluationMode;
    allowResubmission: boolean;
    maxSubmissions?: number | null;
    submissionConfig: ActivitySubmissionConfig;
    evaluationConfig?: Record<string, unknown>;
    rubricConfig: Array<ActivityRubricItem>;
  },
): Promise<{ id: string }> {
  const data = await callActivityRpc('rpc_admin_upsert_activity', {
    p_event_id: eventId,
    p_activity_data: input,
  });
  return data as { id: string };
}

export async function adminSetActivityPublished(
  eventId: string,
  activityId: string,
  isPublished: boolean,
): Promise<void> {
  await callActivityRpc('rpc_admin_set_activity_published', {
    p_event_id: eventId,
    p_activity_id: activityId,
    p_is_published: isPublished,
  });
}

export async function parseImportDocumentFile(
  eventId: string,
  file: File,
): Promise<ParsedImportPreviewResponse> {
  const qs = new URLSearchParams({ eventId });
  const response = await fetch(`${apiBase()}/admin/import/parse?${qs.toString()}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
      ...getPortalRequestHeaders(),
    },
    body: await file.arrayBuffer(),
  });
  const payload = (await response.json()) as {
    data?: unknown;
    error?: { message: string } | null;
  };
  if (!response.ok || payload.error || !payload.data) {
    throw new Error(payload.error?.message ?? 'Document import parsing failed.');
  }
  return ParsedImportPreviewResponseSchema.parse(payload.data);
}

export async function generateOptionalAiDraftsClient(params: {
  eventId: string;
  topic: string;
  count: number;
  sourceExcerpt?: string;
}): Promise<{
  configured: boolean;
  provider: string;
  needsAnswerVerification: boolean;
  notice: string;
  drafts: Array<ImportedQuestionDraftItem>;
}> {
  const response = await fetch(`${apiBase()}/admin/import/ai-draft`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getPortalRequestHeaders() },
    body: JSON.stringify(params),
  });
  const payload = (await response.json()) as {
    data?: {
      configured: boolean;
      provider: string;
      needsAnswerVerification: boolean;
      notice: string;
      drafts: Array<ImportedQuestionDraftItem>;
    };
    error?: { message: string } | null;
  };
  if (!response.ok || payload.error || !payload.data) {
    throw new Error(payload.error?.message ?? 'AI draft generation failed.');
  }
  return payload.data;
}

export async function adminCommitImportDrafts(
  eventId: string,
  input: {
    sourceFormat: string;
    sourceFilename: string;
    aiAssisted: boolean;
    activityTitle: string;
    activityType: ActivityType;
    description: string;
    instructionsMarkdown: string;
    maxScore: number;
    warningCount: number;
    questions: Array<ImportedQuestionDraftItem>;
  },
): Promise<{ activityId: string; linkedLevelId: string | null; isPublished: boolean }> {
  const data = await callActivityRpc('rpc_admin_import_activity_drafts', {
    p_event_id: eventId,
    p_import_payload: input,
  });
  return data as { activityId: string; linkedLevelId: string | null; isPublished: boolean };
}

export async function fetchAdminGradingQueue(eventId: string): Promise<AdminGradingQueueResponse> {
  const data = await callActivityRpc('rpc_admin_list_grading_queue', { p_event_id: eventId });
  return AdminGradingQueueResponseSchema.parse(data);
}

export async function adminGradeChallengeSubmission(params: {
  eventId: string;
  submissionId: string;
  awardedScore: number;
  evaluationStatus: 'correct' | 'partial' | 'incorrect';
  feedback: string;
}): Promise<void> {
  await callActivityRpc('rpc_admin_grade_challenge_submission', {
    p_event_id: params.eventId,
    p_submission_id: params.submissionId,
    p_awarded_score: params.awardedScore,
    p_evaluation_status: params.evaluationStatus,
    p_feedback: params.feedback,
  });
}

export async function adminEvaluateActivitySubmission(params: {
  eventId: string;
  submissionId: string;
  manualScore: number | null;
  status: 'under_review' | 'evaluated' | 'accepted' | 'rejected' | 'revision_requested';
  rubricScores: Record<string, number>;
  comments: string;
  releaseResult: boolean;
}): Promise<void> {
  await callActivityRpc('rpc_admin_evaluate_activity_submission', {
    p_event_id: params.eventId,
    p_submission_id: params.submissionId,
    p_manual_score: params.manualScore,
    p_status: params.status,
    p_rubric_scores: params.rubricScores,
    p_comments: params.comments,
    p_release_result: params.releaseResult,
  });
}

export async function fetchAdminScoringLedger(
  eventId: string,
): Promise<AdminScoringLedgerResponse> {
  const data = await callActivityRpc('rpc_admin_get_scoring_ledger', { p_event_id: eventId });
  return AdminScoringLedgerResponseSchema.parse(data);
}

export async function adminAdjustTeamScore(params: {
  eventId: string;
  teamId: string;
  pointsDelta: number;
  reason: string;
  idempotencyKey: string;
}): Promise<void> {
  await callActivityRpc('rpc_admin_adjust_team_score', {
    p_event_id: params.eventId,
    p_team_id: params.teamId,
    p_points_delta: params.pointsDelta,
    p_reason: params.reason,
    p_idempotency_key: params.idempotencyKey,
  });
}

export async function adminDeleteSubmissionEntry(params: {
  eventId: string;
  entryKind: 'activity' | 'challenge';
  submissionId: string;
}): Promise<{ deleted: boolean; ledgerDelta: number }> {
  const data = await callActivityRpc('rpc_admin_delete_submission_entry', {
    p_event_id: params.eventId,
    p_entry_kind: params.entryKind,
    p_submission_id: params.submissionId,
  });
  return data as { deleted: boolean; ledgerDelta: number };
}

export async function adminPruneOldSubmissions(params: {
  eventId: string;
  teamId?: string;
}): Promise<{ deletedActivityEntries: number; deletedChallengeEntries: number }> {
  const data = await callActivityRpc('rpc_admin_prune_old_submissions', {
    p_event_id: params.eventId,
    p_team_id: params.teamId ?? null,
  });
  return data as { deletedActivityEntries: number; deletedChallengeEntries: number };
}
