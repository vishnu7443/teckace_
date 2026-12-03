import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth';
import {
  completeTeamEvent,
  createTeamWithJoinCode,
  fetchAdminEventOverview,
  fetchEventLeaderboard,
  fetchPublicEvents,
  fetchStudentProfile,
  fetchTeamInviteInfo,
  fetchTeamVotingState,
  joinTeamByCode,
  joinTeamWithCode,
  submitPeerVotes,
} from '@/services/campus';

export function usePublicEvents(enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['public-events', user?.id ?? 'anon'],
    queryFn: fetchPublicEvents,
    enabled,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
    retry: 1,
  });
}

export function useEventLeaderboard(eventSlug: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['event-leaderboard', eventSlug ?? 'none', user?.id ?? 'anon'],
    queryFn: () => {
      if (!eventSlug) {
        throw new Error('Event slug required');
      }
      return fetchEventLeaderboard(eventSlug);
    },
    enabled: Boolean(eventSlug),
    refetchInterval: 10_000,
    staleTime: 10_000,
    placeholderData: (prev) => prev,
    retry: 1,
  });
}

export function useTeamVotingState(eventId?: string) {
  const { status, user } = useAuth();
  return useQuery({
    queryKey: ['team-voting-state', user?.id ?? 'anon', eventId ?? 'auto'],
    queryFn: () => fetchTeamVotingState(eventId),
    enabled: status === 'authenticated' && Boolean(user?.id),
    staleTime: 5_000,
    retry: 1,
  });
}

export function useSubmitPeerVotesMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: submitPeerVotes,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['team-voting-state'] }),
        qc.invalidateQueries({ queryKey: ['student-profile'] }),
        qc.invalidateQueries({ queryKey: ['event-leaderboard'] }),
      ]);
    },
  });
}

export function useCompleteTeamEventMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: completeTeamEvent,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['team-voting-state'] }),
        qc.invalidateQueries({ queryKey: ['team-portal-context'] }),
      ]);
    },
  });
}

export function useStudentProfile() {
  const { status, user } = useAuth();
  return useQuery({
    queryKey: ['student-profile', user?.id ?? 'anon'],
    queryFn: fetchStudentProfile,
    enabled: status === 'authenticated' && Boolean(user?.id),
    staleTime: 10_000,
    retry: 1,
  });
}

export function useCreateTeamMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createTeamWithJoinCode,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['public-events'] }),
        qc.invalidateQueries({ queryKey: ['team-portal-context'] }),
        qc.invalidateQueries({ queryKey: ['student-profile'] }),
        qc.invalidateQueries({ queryKey: ['team-invite-info'] }),
      ]);
    },
  });
}

export function useJoinTeamMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: joinTeamWithCode,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['public-events'] }),
        qc.invalidateQueries({ queryKey: ['team-portal-context'] }),
        qc.invalidateQueries({ queryKey: ['student-profile'] }),
        qc.invalidateQueries({ queryKey: ['team-invite-info'] }),
      ]);
    },
  });
}

export function useJoinTeamByCodeMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: joinTeamByCode,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['public-events'] }),
        qc.invalidateQueries({ queryKey: ['team-portal-context'] }),
        qc.invalidateQueries({ queryKey: ['student-profile'] }),
        qc.invalidateQueries({ queryKey: ['team-invite-info'] }),
      ]);
    },
  });
}

export function useTeamInviteInfo(eventId: string | undefined) {
  const { status, user } = useAuth();
  return useQuery({
    queryKey: ['team-invite-info', user?.id ?? 'anon', eventId ?? 'none'],
    queryFn: () => {
      if (!eventId) {
        throw new Error('Event ID required');
      }
      return fetchTeamInviteInfo(eventId);
    },
    enabled: status === 'authenticated' && Boolean(user?.id) && Boolean(eventId),
    staleTime: 10_000,
    retry: false,
  });
}

export function useAdminEventOverview(eventId: string | undefined) {
  const { status, user } = useAuth();
  return useQuery({
    queryKey: ['admin-event-overview', user?.id ?? 'anon', eventId ?? 'none'],
    queryFn: () => {
      if (!eventId) {
        throw new Error('Event ID required');
      }
      return fetchAdminEventOverview(eventId);
    },
    enabled: status === 'authenticated' && Boolean(user?.id) && Boolean(eventId),
    staleTime: 10_000,
    retry: 1,
  });
}
