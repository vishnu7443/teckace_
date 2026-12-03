import { assertValidEnv } from '@/config/env';
import {
  AdminEventOverviewResponseSchema,
  CreateTeamResultSchema,
  EventLeaderboardResponseSchema,
  JoinTeamResultSchema,
  PublicEventsResponseSchema,
  StudentProfileResponseSchema,
  TeamInviteInfoResponseSchema,
  TeamVotingStateResponseSchema,
} from '@/schemas/campus';
import { getPortalRequestHeaders } from '@/services/api/pgApiClient';
import { parseChallengeServiceError } from '@/services/challenge/challengeService';
import { getSupabaseClient } from '@/services/supabase';
import type {
  AdminEventOverviewResponse,
  CreateTeamResult,
  EventLeaderboardResponse,
  JoinTeamResult,
  PublicEventSummary,
  StudentProfileResponse,
  TeamInviteInfoResponse,
  TeamVotingStateResponse,
} from '@/types/campus';
import type { Database } from '@/types/database';

function apiBase(): string {
  const cfg = assertValidEnv();
  return cfg.apiBaseUrl.replace(/\/+$/, '') || '/api';
}

async function callCampusRpc(
  fnName: keyof Database['public']['Functions'],
  args: Record<string, unknown> = {},
): Promise<unknown> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc(fnName, args);
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
  return data;
}

export async function fetchPublicEvents(): Promise<Array<PublicEventSummary>> {
  const data = await callCampusRpc('rpc_list_public_events');
  return PublicEventsResponseSchema.parse(data).events;
}

export async function createTeamWithJoinCode(params: {
  eventSlug: string;
  teamName: string;
}): Promise<CreateTeamResult> {
  const data = await callCampusRpc('rpc_create_team_with_join_code', {
    p_event_slug: params.eventSlug,
    p_team_name: params.teamName,
  });
  return CreateTeamResultSchema.parse(data);
}

export async function joinTeamWithCode(params: {
  eventSlug: string;
  teamName: string;
  joinCode: string;
}): Promise<JoinTeamResult> {
  const data = await callCampusRpc('rpc_join_team_with_code', {
    p_event_slug: params.eventSlug,
    p_team_name: params.teamName,
    p_join_code: params.joinCode,
  });
  return JoinTeamResultSchema.parse(data);
}

export async function joinTeamByCode(params: {
  joinCode: string;
  eventId?: string | null;
}): Promise<JoinTeamResult> {
  const data = await callCampusRpc('rpc_join_team_by_code', {
    p_join_code: params.joinCode,
    p_event_id: params.eventId ?? null,
  });
  return JoinTeamResultSchema.parse(data);
}

export async function fetchTeamInviteInfo(eventId: string): Promise<TeamInviteInfoResponse> {
  const data = await callCampusRpc('rpc_get_my_team_invite_info', {
    p_event_id: eventId,
  });
  return TeamInviteInfoResponseSchema.parse(data);
}

export async function completeTeamEvent(eventId: string): Promise<void> {
  await callCampusRpc('rpc_complete_team_event', { p_event_id: eventId });
}

export async function fetchTeamVotingState(eventId?: string): Promise<TeamVotingStateResponse> {
  const data = await callCampusRpc('rpc_get_team_voting_state', { p_event_id: eventId ?? null });
  return TeamVotingStateResponseSchema.parse(data);
}

export async function submitPeerVotes(params: {
  eventId: string;
  votes: Array<{ recipientUserId: string; rating: number; comment: string }>;
}): Promise<TeamVotingStateResponse> {
  const data = await callCampusRpc('rpc_submit_peer_votes', {
    p_event_id: params.eventId,
    p_votes: params.votes,
  });
  return TeamVotingStateResponseSchema.parse(data);
}

export async function fetchStudentProfile(): Promise<StudentProfileResponse> {
  const data = await callCampusRpc('rpc_get_student_profile');
  return StudentProfileResponseSchema.parse(data);
}

export async function fetchEventLeaderboard(eventSlug: string): Promise<EventLeaderboardResponse> {
  const data = await callCampusRpc('rpc_get_event_leaderboard', { p_event_slug: eventSlug });
  return EventLeaderboardResponseSchema.parse(data);
}

export async function fetchAdminEventOverview(
  eventId: string,
): Promise<AdminEventOverviewResponse> {
  const data = await callCampusRpc('rpc_admin_get_event_overview', { p_event_id: eventId });
  return AdminEventOverviewResponseSchema.parse(data);
}

export async function adminCreateOrUpdateEvent(params: {
  eventId?: string;
  eventData: Record<string, unknown>;
}): Promise<{ id: string; slug: string; title: string }> {
  const data = await callCampusRpc('rpc_admin_create_or_update_event', {
    p_event_id: params.eventId ?? null,
    p_event_data: params.eventData,
  });
  return data as { id: string; slug: string; title: string };
}

export async function adminDeleteEvent(eventId: string): Promise<{
  deleted: boolean;
  eventId: string;
  title: string;
  slug: string;
}> {
  const data = await callCampusRpc('rpc_admin_delete_event', { p_event_id: eventId });
  return data as { deleted: boolean; eventId: string; title: string; slug: string };
}

export async function adminProvisionCampusStudents(emails: Array<string>): Promise<{
  createdCount: number;
  skippedCount: number;
  invalidEmails: Array<string>;
}> {
  const response = await fetch(`${apiBase()}/admin/students/provision`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...getPortalRequestHeaders() },
    body: JSON.stringify({ emails }),
  });
  const payload = (await response.json()) as {
    data?: { createdCount: number; skippedCount: number; invalidEmails: Array<string> };
    error?: { message: string } | null;
  };
  if (!response.ok || payload.error || !payload.data) {
    throw new Error(payload.error?.message ?? 'Failed to provision student roster.');
  }
  return payload.data;
}
