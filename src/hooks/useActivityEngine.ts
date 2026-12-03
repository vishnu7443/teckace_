import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/authContextStore';
import {
  fetchAdminActivitiesWorkspace,
  fetchAdminGradingQueue,
  fetchAdminScoringLedger,
  fetchTeamActivities,
  fetchTeamActivityDetail,
  saveOrSubmitActivity,
} from '@/services/activity';

export function useTeamActivities(selectedEventId?: string, enabled = true) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: ['team-activities', user?.id ?? 'anonymous', selectedEventId ?? 'auto'],
    queryFn: () => fetchTeamActivities(selectedEventId),
    enabled: enabled && status === 'authenticated' && Boolean(user?.id),
    staleTime: 25_000,
    placeholderData: (prev) => prev,
    retry: 1,
  });
}

export function useTeamActivityDetail(activityId: string | undefined, selectedEventId?: string) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: [
      'team-activity-detail',
      user?.id ?? 'anonymous',
      activityId ?? 'none',
      selectedEventId ?? 'auto',
    ],
    queryFn: () => {
      if (!activityId) {
        throw new Error('Activity ID is required');
      }
      return fetchTeamActivityDetail(activityId, selectedEventId);
    },
    enabled: status === 'authenticated' && Boolean(user?.id) && Boolean(activityId),
    staleTime: 20_000,
    placeholderData: (prev) => prev,
    retry: 1,
  });
}

export function useSaveOrSubmitActivityMutation(activityId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: saveOrSubmitActivity,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['team-activity-detail'] }),
        queryClient.invalidateQueries({ queryKey: ['team-activities'] }),
        queryClient.invalidateQueries({ queryKey: ['team-portal-context'] }),
        queryClient.invalidateQueries({ queryKey: ['team-submissions-overview'] }),
      ]);
      if (activityId) {
        await queryClient.refetchQueries({
          predicate: (q) =>
            q.queryKey[0] === 'team-activity-detail' && q.queryKey[2] === activityId,
        });
      }
    },
  });
}

export function useAdminActivitiesWorkspace(eventId: string | undefined, enabled = true) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: ['admin-activities-workspace', user?.id ?? 'anonymous', eventId ?? 'none'],
    queryFn: () => {
      if (!eventId) {
        throw new Error('Event ID is required');
      }
      return fetchAdminActivitiesWorkspace(eventId);
    },
    enabled: enabled && status === 'authenticated' && Boolean(user?.id) && Boolean(eventId),
    staleTime: 10_000,
    retry: 1,
  });
}

export function useAdminGradingQueue(eventId: string | undefined) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: ['admin-grading-queue', user?.id ?? 'anonymous', eventId ?? 'none'],
    queryFn: () => {
      if (!eventId) {
        throw new Error('Event ID is required');
      }
      return fetchAdminGradingQueue(eventId);
    },
    enabled: status === 'authenticated' && Boolean(user?.id) && Boolean(eventId),
    staleTime: 10_000,
    retry: 1,
  });
}

export function useAdminScoringLedger(eventId: string | undefined) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: ['admin-scoring-ledger', user?.id ?? 'anonymous', eventId ?? 'none'],
    queryFn: () => {
      if (!eventId) {
        throw new Error('Event ID is required');
      }
      return fetchAdminScoringLedger(eventId);
    },
    enabled: status === 'authenticated' && Boolean(user?.id) && Boolean(eventId),
    staleTime: 10_000,
    retry: 1,
  });
}
