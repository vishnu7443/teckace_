import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/authContextStore';
import {
  fetchTeamPortalContext,
  fetchTeamReviewSummary,
  fetchTeamSubmissionsOverview,
} from '@/services/team';

export function useTeamPortalContext(selectedEventId?: string, enabled = true) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: ['team-portal-context', user?.id ?? 'anonymous', selectedEventId ?? 'auto'],
    queryFn: () => fetchTeamPortalContext(selectedEventId),
    enabled: enabled && status === 'authenticated' && Boolean(user?.id),
    staleTime: 30_000,
    placeholderData: (prev) => prev,
    retry: 1,
  });
}

export function useTeamSubmissionsOverview(selectedEventId?: string, enabled = true) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: ['team-submissions-overview', user?.id ?? 'anonymous', selectedEventId ?? 'auto'],
    queryFn: () => fetchTeamSubmissionsOverview(selectedEventId),
    enabled: enabled && status === 'authenticated' && Boolean(user?.id),
    staleTime: 30_000,
    placeholderData: (prev) => prev,
    retry: 1,
  });
}

export function useTeamReviewSummary(selectedEventId?: string, enabled = true) {
  const { status, user } = useAuth();

  return useQuery({
    queryKey: ['team-review-summary', user?.id ?? 'anonymous', selectedEventId ?? 'auto'],
    queryFn: () => fetchTeamReviewSummary(selectedEventId),
    enabled: enabled && status === 'authenticated' && Boolean(user?.id),
    staleTime: 20_000,
    placeholderData: (prev) => prev,
    retry: 1,
  });
}
