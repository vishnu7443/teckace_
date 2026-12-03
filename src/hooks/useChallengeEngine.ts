import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/authContextStore';
import {
  fetchAdminBuilderWorkspace,
  fetchAdminCleanupDirectory,
  fetchManageableEvents,
} from '@/services/admin';
import {
  advanceBlindLevel,
  fetchTeamLevelDetail,
  fetchTeamLevels,
  submitChallengeResponse,
  unlockChallengeHint,
} from '@/services/challenge';

export function useTeamLevels(selectedEventId?: string, enabled = true) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: ['team-levels', user?.id ?? 'anonymous', selectedEventId ?? 'auto'],
    queryFn: () => fetchTeamLevels(selectedEventId),
    enabled: enabled && status === 'authenticated' && Boolean(user?.id),
    staleTime: 25_000,
    placeholderData: (prev) => prev,
    retry: 1,
  });
}

export function useTeamLevelDetail(levelId: string | undefined, selectedEventId?: string) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: [
      'team-level-detail',
      user?.id ?? 'anonymous',
      levelId ?? 'none',
      selectedEventId ?? 'auto',
    ],
    queryFn: () => {
      if (!levelId) {
        throw new Error('Level ID is required');
      }
      return fetchTeamLevelDetail(levelId, selectedEventId);
    },
    enabled: status === 'authenticated' && Boolean(user?.id) && Boolean(levelId),
    staleTime: 20_000,
    placeholderData: (prev) => prev,
    retry: 1,
  });
}

export function useSubmitChallengeResponseMutation(levelId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: submitChallengeResponse,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['team-level-detail'] }),
        queryClient.invalidateQueries({ queryKey: ['team-levels'] }),
        queryClient.invalidateQueries({ queryKey: ['team-portal-context'] }),
        queryClient.invalidateQueries({ queryKey: ['team-submissions-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['team-review-summary'] }),
      ]);
      if (levelId) {
        await queryClient.refetchQueries({
          predicate: (query) =>
            query.queryKey[0] === 'team-level-detail' && query.queryKey[2] === levelId,
        });
      }
    },
  });
}

export function useAdvanceBlindLevelMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: advanceBlindLevel,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['team-levels'] }),
        queryClient.invalidateQueries({ queryKey: ['team-level-detail'] }),
        queryClient.invalidateQueries({ queryKey: ['team-portal-context'] }),
        queryClient.invalidateQueries({ queryKey: ['team-review-summary'] }),
      ]);
    },
  });
}

export function useUnlockHintMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: unlockChallengeHint,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['team-level-detail'] });
    },
  });
}

export function useAdminManageableEvents(enabled = true) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: ['admin-manageable-events', user?.id ?? 'anonymous'],
    queryFn: fetchManageableEvents,
    enabled: enabled && status === 'authenticated' && Boolean(user?.id),
    staleTime: 15_000,
    retry: 1,
  });
}

export function useAdminBuilderWorkspace(eventId: string | undefined) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: ['admin-builder-workspace', user?.id ?? 'anonymous', eventId ?? 'none'],
    queryFn: () => {
      if (!eventId) {
        throw new Error('Event ID is required');
      }
      return fetchAdminBuilderWorkspace(eventId);
    },
    enabled: status === 'authenticated' && Boolean(user?.id) && Boolean(eventId),
    staleTime: 10_000,
    retry: 1,
  });
}

export function useAdminCleanupDirectory(enabled = true) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: ['admin-cleanup-directory', user?.id ?? 'anonymous'],
    queryFn: fetchAdminCleanupDirectory,
    enabled: enabled && status === 'authenticated' && Boolean(user?.id),
    staleTime: 15_000,
    retry: 1,
  });
}
