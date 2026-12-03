import { isRouteErrorResponse, useNavigate, useRouteError } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { APP_ROUTES } from '@/config/routes';

export function RouteErrorFallback() {
  const error = useRouteError();
  const navigate = useNavigate();

  let message = 'An unexpected routing error occurred.';
  if (isRouteErrorResponse(error)) {
    message = `${String(error.status)} ${error.statusText || 'Route Error'}`;
  } else if (error instanceof Error) {
    message = error.message;
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <ErrorState
        title="Navigation Error"
        message={message}
        onRetry={() => {
          void navigate(APP_ROUTES.home);
        }}
      />
    </div>
  );
}
