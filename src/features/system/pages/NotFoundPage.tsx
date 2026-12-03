import { Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import { useDocumentTitle } from '@/hooks';

export function NotFoundPage() {
  useDocumentTitle('Page Not Found');

  return (
    <section aria-labelledby="not-found-heading" className="mx-auto max-w-xl py-8">
      <Card className="space-y-4 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-surface-800 text-brand-400">
          <Compass className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <p className="font-mono text-xs uppercase tracking-widest text-brand-400">404</p>
          <h1 id="not-found-heading" className="text-2xl font-bold text-ink-50">
            Route Not Found
          </h1>
          <p className="text-sm text-ink-400">
            The requested path does not match any registered TEKACE Event Engine route.
          </p>
        </div>
        <div className="pt-2">
          <Link
            to={APP_ROUTES.home}
            className="inline-flex items-center justify-center rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-surface-950 hover:bg-brand-400"
          >
            Go to Platform Overview
          </Link>
        </div>
      </Card>
    </section>
  );
}
