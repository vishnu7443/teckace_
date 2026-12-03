import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useMemo } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { createAppRoutes } from '@/app/routesConfig';
import { AppErrorBoundary } from '@/components/feedback/AppErrorBoundary';
import { AuthProvider } from '@/features/auth';

function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
        staleTime: 30_000,
        gcTime: 10 * 60_000,
      },
    },
  });
}

export interface AppProps {
  /** Optional router override for isolated test harnesses. */
  routerOverride?: ReturnType<typeof createBrowserRouter>;
}

export function App({ routerOverride }: AppProps) {
  const queryClient = useMemo(() => createQueryClient(), []);
  const router = useMemo(
    () => routerOverride ?? createBrowserRouter(createAppRoutes()),
    [routerOverride],
  );

  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}
