import {
  TeamPortalContextResponseSchema,
  TeamReviewSummaryResponseSchema,
  TeamSubmissionsOverviewResponseSchema,
} from '@/schemas/teamPortal';
import { getSupabaseClient } from '@/services/supabase';
import type {
  TeamPortalContextResponse,
  TeamReviewSummaryResponse,
  TeamSubmissionsOverviewResponse,
} from '@/types/teamPortal';

export class TeamPortalDataError extends Error {
  public constructor(
    message: string,
    public readonly isUnauthorized = false,
  ) {
    super(message);
    this.name = 'TeamPortalDataError';
  }
}

function isAuthRejectionMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return lower.includes('unauthorized') || lower.includes('jwt') || lower.includes('42501');
}

/**
 * Resolves the authenticated user's team registration, eligibility, and dynamic
 * dashboard metrics strictly on the backend from `auth.uid()`.
 * Never transmits or accepts a client-controlled `team_id`.
 */
export async function fetchTeamPortalContext(eventId?: string): Promise<TeamPortalContextResponse> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(
    'rpc_resolve_team_portal_context',
    eventId ? { p_event_id: eventId } : {},
  );

  if (error) {
    throw new TeamPortalDataError(error.message, isAuthRejectionMessage(error.message));
  }

  return TeamPortalContextResponseSchema.parse(data);
}

/**
 * Loads read-only submission summaries strictly for the caller's backend-resolved
 * team membership.
 */
export async function fetchTeamSubmissionsOverview(
  eventId?: string,
): Promise<TeamSubmissionsOverviewResponse> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(
    'rpc_get_team_submissions_overview',
    eventId ? { p_event_id: eventId } : {},
  );

  if (error) {
    throw new TeamPortalDataError(error.message, isAuthRejectionMessage(error.message));
  }

  return TeamSubmissionsOverviewResponseSchema.parse(data);
}

/**
 * Loads full per-question Correct / Incorrect breakdown once the team completes
 * the event (or after organizer closure), keeping active competition blind.
 */
export async function fetchTeamReviewSummary(eventId?: string): Promise<TeamReviewSummaryResponse> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(
    'rpc_get_team_review_summary',
    eventId ? { p_event_id: eventId } : {},
  );

  if (error) {
    throw new TeamPortalDataError(error.message, isAuthRejectionMessage(error.message));
  }

  return TeamReviewSummaryResponseSchema.parse(data);
}
