import {
  AdminBuilderWorkspaceSchema,
  AdminCleanupDirectoryResponseSchema,
  AdminManageableEventsResponseSchema,
} from '@/schemas/challengeEngine';
import { parseChallengeServiceError } from '@/services/challenge/challengeService';
import { getSupabaseClient } from '@/services/supabase';
import type {
  AdminBuilderWorkspace,
  AdminCleanupDirectoryResponse,
  AdminCleanupLeaderboardResult,
  AdminCleanupUsersResult,
  AdminManageableEventsResponse,
} from '@/types/challengeEngine';
import type { JsonObject, JsonValue } from '@/types/database';

export interface AdminUpsertLevelInput {
  id?: string;
  sortOrder?: number;
  code: string;
  title: string;
  description: string;
  storyNarrative: string;
  isPublished: boolean;
  unlockPolicy: string;
  unlockThreshold: JsonObject;
  completionRule: string;
  requiredSolveCount: number | null;
  levelBonusPoints: number;
  timeLimitSeconds: number | null;
}

export interface AdminUpsertChallengeInput {
  id?: string;
  sortOrder?: number;
  title: string;
  instructions: string;
  promptMarkdown: string;
  codeSnippet: string | null;
  codeLanguage: string | null;
  questionType: string;
  optionsJson: Array<{ id: string; label: string; description?: string; sortOrder: number }> | null;
  evaluationMode: string;
  difficulty: string;
  isRequired: boolean;
  isPublished: boolean;
  advanceOnManualSubmit: boolean;
  maxPoints: number;
  attemptLimit: number | null;
  cooldownSeconds: number | null;
  timeLimitSeconds: number | null;
  allowResubmitAfterSolve: boolean;
  challengeConfig: JsonObject;
}

export interface AdminUpsertHintInput {
  id?: string;
  sortOrder?: number;
  title: string;
  penaltyPoints: number;
  unlockAfterAttempts: number;
  unlockAfterSeconds: number;
  isPublished: boolean;
}

export async function fetchManageableEvents(): Promise<AdminManageableEventsResponse> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_admin_list_manageable_events');
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  return AdminManageableEventsResponseSchema.parse(data);
}

export async function fetchAdminBuilderWorkspace(eventId: string): Promise<AdminBuilderWorkspace> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_admin_get_builder_workspace', {
    p_event_id: eventId,
  });
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  return AdminBuilderWorkspaceSchema.parse(data);
}

export async function adminUpsertLevel(eventId: string, levelData: AdminUpsertLevelInput) {
  const client = getSupabaseClient();
  const payload: Record<string, JsonValue> = {
    ...(levelData.id ? { id: levelData.id } : {}),
    ...(levelData.sortOrder !== undefined ? { sortOrder: levelData.sortOrder } : {}),
    code: levelData.code,
    title: levelData.title,
    description: levelData.description,
    storyNarrative: levelData.storyNarrative,
    isPublished: levelData.isPublished,
    unlockPolicy: levelData.unlockPolicy,
    unlockThreshold: levelData.unlockThreshold,
    completionRule: levelData.completionRule,
    requiredSolveCount: levelData.requiredSolveCount,
    levelBonusPoints: levelData.levelBonusPoints,
    timeLimitSeconds: levelData.timeLimitSeconds,
  };

  const { data, error } = await client.rpc('rpc_admin_upsert_level', {
    p_event_id: eventId,
    p_level_data: payload,
  });
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  return data;
}

export async function adminReorderLevels(eventId: string, orderedLevelIds: Array<string>) {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_admin_reorder_levels', {
    p_event_id: eventId,
    p_ordered_level_ids: orderedLevelIds,
  });
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  return data;
}

export async function adminUpsertChallenge(
  eventId: string,
  levelId: string,
  challengeMeta: AdminUpsertChallengeInput,
  answerConfig: JsonObject,
) {
  const client = getSupabaseClient();
  const metaPayload: Record<string, JsonValue> = {
    ...(challengeMeta.id ? { id: challengeMeta.id } : {}),
    ...(challengeMeta.sortOrder !== undefined ? { sortOrder: challengeMeta.sortOrder } : {}),
    title: challengeMeta.title,
    instructions: challengeMeta.instructions,
    promptMarkdown: challengeMeta.promptMarkdown,
    codeSnippet: challengeMeta.codeSnippet,
    codeLanguage: challengeMeta.codeLanguage,
    questionType: challengeMeta.questionType,
    optionsJson: challengeMeta.optionsJson,
    evaluationMode: challengeMeta.evaluationMode,
    difficulty: challengeMeta.difficulty,
    isRequired: challengeMeta.isRequired,
    isPublished: challengeMeta.isPublished,
    advanceOnManualSubmit: challengeMeta.advanceOnManualSubmit,
    maxPoints: challengeMeta.maxPoints,
    attemptLimit: challengeMeta.attemptLimit,
    cooldownSeconds: challengeMeta.cooldownSeconds,
    timeLimitSeconds: challengeMeta.timeLimitSeconds,
    allowResubmitAfterSolve: challengeMeta.allowResubmitAfterSolve,
    challengeConfig: challengeMeta.challengeConfig,
  };

  const { data, error } = await client.rpc('rpc_admin_upsert_challenge', {
    p_event_id: eventId,
    p_level_id: levelId,
    p_challenge_meta: metaPayload,
    p_answer_config: answerConfig,
  });
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  return data;
}

export async function adminReorderChallenges(
  eventId: string,
  levelId: string,
  orderedChallengeIds: Array<string>,
) {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_admin_reorder_challenges', {
    p_event_id: eventId,
    p_level_id: levelId,
    p_ordered_challenge_ids: orderedChallengeIds,
  });
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  return data;
}

export async function adminSetChallengePublished(
  eventId: string,
  challengeId: string,
  isPublished: boolean,
) {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_admin_set_challenge_published', {
    p_event_id: eventId,
    p_challenge_id: challengeId,
    p_is_published: isPublished,
  });
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  return data;
}

export async function adminUpsertHint(
  eventId: string,
  challengeId: string,
  hintMeta: AdminUpsertHintInput,
  contentMarkdown: string,
) {
  const client = getSupabaseClient();
  const metaPayload: Record<string, JsonValue> = {
    ...(hintMeta.id ? { id: hintMeta.id } : {}),
    ...(hintMeta.sortOrder !== undefined ? { sortOrder: hintMeta.sortOrder } : {}),
    title: hintMeta.title,
    penaltyPoints: hintMeta.penaltyPoints,
    unlockAfterAttempts: hintMeta.unlockAfterAttempts,
    unlockAfterSeconds: hintMeta.unlockAfterSeconds,
    isPublished: hintMeta.isPublished,
  };

  const { data, error } = await client.rpc('rpc_admin_upsert_hint', {
    p_event_id: eventId,
    p_challenge_id: challengeId,
    p_hint_meta: metaPayload,
    p_content_markdown: contentMarkdown,
  });
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  return data;
}

export async function adminProvisionEventTemplate(
  eventId: string,
  template: {
    levels?: Array<Record<string, unknown>>;
    activities?: Array<Record<string, unknown>>;
  },
): Promise<{
  eventId: string;
  seededLevelsCount: number;
  seededChallengesCount: number;
  seededActivitiesCount: number;
}> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_admin_provision_event_template', {
    p_event_id: eventId,
    p_template: template as unknown as JsonValue,
  });
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  const obj = (data ?? {}) as Record<string, unknown>;
  return {
    eventId: typeof obj.eventId === 'string' ? obj.eventId : eventId,
    seededLevelsCount: typeof obj.seededLevelsCount === 'number' ? obj.seededLevelsCount : 0,
    seededChallengesCount:
      typeof obj.seededChallengesCount === 'number' ? obj.seededChallengesCount : 0,
    seededActivitiesCount:
      typeof obj.seededActivitiesCount === 'number' ? obj.seededActivitiesCount : 0,
  };
}

export async function fetchAdminCleanupDirectory(): Promise<AdminCleanupDirectoryResponse> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_admin_list_cleanup_directory');
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  return AdminCleanupDirectoryResponseSchema.parse(data);
}

export async function adminCleanupLeaderboard(
  eventId?: string | null,
): Promise<AdminCleanupLeaderboardResult> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_admin_cleanup_leaderboard', {
    p_event_id: eventId ?? null,
  });
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  const obj = (data ?? {}) as Record<string, unknown>;
  return {
    cleaned: obj.cleaned === true,
    clearedEventsCount: typeof obj.clearedEventsCount === 'number' ? obj.clearedEventsCount : 0,
    clearedScoreEventsCount:
      typeof obj.clearedScoreEventsCount === 'number' ? obj.clearedScoreEventsCount : 0,
    clearedSubmissionsCount:
      typeof obj.clearedSubmissionsCount === 'number' ? obj.clearedSubmissionsCount : 0,
  };
}

export async function adminCleanupUsers(params: {
  mode: 'selected' | 'unenrolled' | 'all_participants';
  userIds?: Array<string>;
}): Promise<AdminCleanupUsersResult> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_admin_cleanup_users', {
    p_mode: params.mode,
    p_user_ids: params.userIds && params.userIds.length > 0 ? params.userIds : null,
  });
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  const obj = (data ?? {}) as Record<string, unknown>;
  return {
    cleaned: obj.cleaned === true,
    deletedUsersCount: typeof obj.deletedUsersCount === 'number' ? obj.deletedUsersCount : 0,
    deletedTeamsCount: typeof obj.deletedTeamsCount === 'number' ? obj.deletedTeamsCount : 0,
  };
}
