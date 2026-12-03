import {
  TeamLevelDetailResponseSchema,
  TeamLevelsResponseSchema,
  UnlockHintResultSchema,
  ValidateChallengeResponseResultSchema,
} from '@/schemas/challengeEngine';
import { getSupabaseClient } from '@/services/supabase';
import type {
  TeamLevelDetailResponse,
  TeamLevelsResponse,
  UnlockHintResult,
  ValidateChallengeResponseResult,
} from '@/types/challengeEngine';
import type { JsonValue } from '@/types/database';

export class ChallengeEngineError extends Error {
  public constructor(
    message: string,
    public readonly code = 'UNKNOWN_ERROR',
    public readonly isUnauthorized = false,
  ) {
    super(message);
    this.name = 'ChallengeEngineError';
  }
}

const KNOWN_ERROR_PREFIXES = [
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'EVENT_NOT_LIVE',
  'EVENT_PAUSED',
  'TIME_EXPIRED',
  'TEAM_DISQUALIFIED',
  'LEVEL_LOCKED',
  'CHALLENGE_UNPUBLISHED',
  'ALREADY_SOLVED',
  'PENDING_MANUAL_EXISTS',
  'ATTEMPT_LIMIT_REACHED',
  'COOLDOWN_ACTIVE',
  'HINT_PRECONDITION_NOT_MET',
  'IDEMPOTENCY_PAYLOAD_MISMATCH',
] as const;

export function parseChallengeServiceError(rawMessage: string): ChallengeEngineError {
  const matchedPrefix = KNOWN_ERROR_PREFIXES.find((prefix) =>
    rawMessage.toUpperCase().startsWith(`${prefix}:`),
  );

  if (matchedPrefix) {
    const cleanText = rawMessage.slice(matchedPrefix.length + 1).trim();
    return new ChallengeEngineError(
      cleanText.length > 0 ? cleanText : rawMessage,
      matchedPrefix,
      matchedPrefix === 'UNAUTHORIZED' || matchedPrefix === 'FORBIDDEN',
    );
  }

  const lower = rawMessage.toLowerCase();
  const isUnauth =
    lower.includes('unauthorized') || lower.includes('42501') || lower.includes('jwt');
  return new ChallengeEngineError(rawMessage, isUnauth ? 'FORBIDDEN' : 'UNKNOWN_ERROR', isUnauth);
}

/**
 * Fetches ordered published levels and lock/completion states for the
 * authenticated caller's team registration.
 */
export async function fetchTeamLevels(eventId?: string): Promise<TeamLevelsResponse> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(
    'rpc_get_team_levels',
    eventId ? { p_event_id: eventId } : {},
  );

  if (error) {
    throw parseChallengeServiceError(error.message);
  }

  return TeamLevelsResponseSchema.parse(data);
}

/**
 * Fetches authorized level metadata, challenges (only when unlocked),
 * current team challenge state, and hint statuses (content masked until unlocked).
 */
export async function fetchTeamLevelDetail(
  levelId: string,
  eventId?: string,
): Promise<TeamLevelDetailResponse> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(
    'rpc_get_team_level_detail',
    eventId ? { p_level_id: levelId, p_event_id: eventId } : { p_level_id: levelId },
  );

  if (error) {
    throw parseChallengeServiceError(error.message);
  }

  return TeamLevelDetailResponseSchema.parse(data);
}

/**
 * Submits a participant response for server-authoritative verification.
 * Uses stable `idempotencyKey` per submission attempt so retries never double-count.
 */
export async function submitChallengeResponse(params: {
  eventId: string;
  challengeId: string;
  idempotencyKey: string;
  payload: Record<string, JsonValue>;
}): Promise<ValidateChallengeResponseResult> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_validate_challenge_response', {
    p_event_id: params.eventId,
    p_challenge_id: params.challengeId,
    p_idempotency_key: params.idempotencyKey,
    p_payload: params.payload,
  });

  if (error) {
    throw parseChallengeServiceError(error.message);
  }

  return ValidateChallengeResponseResultSchema.parse(data);
}

/**
 * Unlocks a published hint for the authenticated caller's team via backend policy.
 */
export async function unlockChallengeHint(params: {
  eventId: string;
  hintId: string;
  idempotencyKey: string;
}): Promise<UnlockHintResult> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_unlock_challenge_hint', {
    p_event_id: params.eventId,
    p_hint_id: params.hintId,
    p_idempotency_key: params.idempotencyKey,
  });

  if (error) {
    throw parseChallengeServiceError(error.message);
  }

  return UnlockHintResultSchema.parse(data);
}

export async function advanceBlindLevel(params: {
  eventId: string;
  levelId: string;
}): Promise<{ advanced: boolean; unlockedLevelIds: Array<string>; allLevelsCompleted: boolean }> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('rpc_advance_blind_level', {
    p_event_id: params.eventId,
    p_level_id: params.levelId,
  });

  if (error) {
    throw parseChallengeServiceError(error.message);
  }

  const parsed = data as {
    advanced?: boolean;
    unlockedLevelIds?: Array<string>;
    allLevelsCompleted?: boolean;
  } | null;
  return {
    advanced: parsed?.advanced === true,
    unlockedLevelIds: Array.isArray(parsed?.unlockedLevelIds) ? parsed.unlockedLevelIds : [],
    allLevelsCompleted: parsed?.allLevelsCompleted === true,
  };
}
