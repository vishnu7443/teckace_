import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import { ActivityHost } from '@/features/activity-engine';
import { useDocumentTitle, useTeamActivityDetail } from '@/hooks';

export function TeamActivityDetailPage() {
  const { activityId } = useParams<{ activityId: string }>();
  const { data, isLoading, isError, error, refetch } = useTeamActivityDetail(activityId);

  useDocumentTitle(data?.activity ? data.activity.title : 'Activity Workspace');

  if (isLoading) {
    return (
      <LoadingState
        label="Loading activity workspace..."
        detail="Verifying access permissions and fetching authorized resources."
      />
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="Unable to load activity"
        message={error instanceof Error ? error.message : 'Unexpected backend error.'}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  if (!data?.authorized || !data.activity) {
    return (
      <Card className="mx-auto max-w-2xl space-y-4 p-6">
        <h1 className="text-xl font-bold text-ink-50">Activity Access Restricted</h1>
        <p className="text-sm text-ink-400">
          {data?.reason ?? 'You do not have permission to view this activity.'}
        </p>
        <Link
          to={APP_ROUTES.teamActivities}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-500 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Activities
        </Link>
      </Card>
    );
  }

  return (
    <section className="space-y-4">
      <Link
        to={APP_ROUTES.teamActivities}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-500 hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        All Event Activities
      </Link>
      <ActivityHost detail={data} />
    </section>
  );
}
