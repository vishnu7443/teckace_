import { ArrowLeft, Layers } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES, ROUTE_DESCRIPTORS } from '@/config/routes';
import { useDocumentTitle } from '@/hooks';

export interface RoutePlaceholderProps {
  routeId: string;
}

/**
 * Renders a deterministic, non-mocked route placeholder aligned to Phase 0 route specifications.
 */
export function RoutePlaceholder({ routeId }: RoutePlaceholderProps) {
  const params = useParams();
  const descriptor = ROUTE_DESCRIPTORS.find((entry) => entry.id === routeId);

  const title = descriptor?.title ?? 'Planned Route';
  useDocumentTitle(title);

  const paramEntries = Object.entries(params).filter(([, value]) => Boolean(value));

  return (
    <section aria-labelledby="route-placeholder-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="info">{descriptor?.phaseActivation ?? 'Planned'}</StatusBadge>
            <StatusBadge tone="neutral">
              Tier: {(descriptor?.accessTier ?? 'public').toUpperCase()}
            </StatusBadge>
          </div>
          <h1
            id="route-placeholder-heading"
            className="text-2xl font-bold tracking-tight text-ink-50"
          >
            {title}
          </h1>
          <p className="text-sm text-ink-400">
            {descriptor?.summary ?? 'Route boundary prepared for upcoming implementation phase.'}
          </p>
        </div>

        <Link
          to={APP_ROUTES.home}
          className="inline-flex items-center gap-1.5 rounded-lg border border-surface-700 bg-surface-800 px-3 py-2 text-xs font-medium text-ink-200 hover:bg-surface-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Return Home
        </Link>
      </div>

      <Card className="space-y-4">
        <div className="flex items-center gap-2 text-sm font-medium text-ink-200">
          <Layers className="h-4 w-4 text-brand-400" aria-hidden="true" />
          <span>Phase 1 Route Boundary Contract</span>
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-lg bg-surface-950/70 p-3">
            <dt className="text-xs uppercase tracking-wider text-ink-500">Registered Path</dt>
            <dd className="mt-1 font-mono text-xs text-brand-400">
              {descriptor?.path ?? 'Unknown'}
            </dd>
          </div>
          <div className="rounded-lg bg-surface-950/70 p-3">
            <dt className="text-xs uppercase tracking-wider text-ink-500">Status</dt>
            <dd className="mt-1 text-xs text-ink-200">
              Placeholder active — domain workflows deferred to {descriptor?.phaseActivation}
            </dd>
          </div>
        </dl>

        {paramEntries.length > 0 ? (
          <div className="rounded-lg border border-surface-800 bg-surface-950/50 p-3">
            <p className="text-xs font-medium uppercase tracking-wider text-ink-500">
              Captured Route Parameters
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {paramEntries.map(([key, value]) => (
                <li
                  key={key}
                  className="rounded-md bg-surface-850 px-2.5 py-1 font-mono text-xs text-ink-200"
                >
                  {key}={value}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>
    </section>
  );
}
