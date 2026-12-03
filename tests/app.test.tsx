import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactElement, useState } from 'react';
import { createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { createAppRoutes } from '@/app/routesConfig';
import { RouteErrorFallback } from '@/app/RouteErrorFallback';
import { AppErrorBoundary } from '@/components/feedback/AppErrorBoundary';
import { LoadingState } from '@/components/feedback/LoadingState';

function ThrowingWidget({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('Simulated render failure');
  }
  return <p>Recovered content</p>;
}

describe('Root App and ErrorBoundary', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ data: { session: null, user: null }, error: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the application shell, navigation landmarks, and route directory', async () => {
    const memoryRouter = createMemoryRouter(createAppRoutes(), { initialEntries: ['/'] });
    render(<App routerOverride={memoryRouter} />);

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /primary navigation/i })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 1, name: /TEKACE Event Engine/i }),
    ).toBeVisible();
    expect(screen.getByText(/PostgreSQL API \(\/api\)/i)).toBeVisible();
  });

  it('catches component render failures and allows user retry recovery', async () => {
    const user = userEvent.setup();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    function Harness() {
      const [broken, setBroken] = useState(true);
      return (
        <div>
          <button
            type="button"
            onClick={() => {
              setBroken(false);
            }}
          >
            Fix Upstream State
          </button>
          <AppErrorBoundary fallbackTitle="Boundary Test Failure">
            <ThrowingWidget shouldThrow={broken} />
          </AppErrorBoundary>
        </div>
      );
    }

    render(<Harness />);

    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByText('Boundary Test Failure')).toBeVisible();
    expect(screen.getByText('Simulated render failure')).toBeVisible();

    await user.click(screen.getByRole('button', { name: /Fix Upstream State/i }));
    await user.click(screen.getByRole('button', { name: /Retry/i }));

    expect(screen.getByText('Recovered content')).toBeVisible();
    consoleSpy.mockRestore();
  });

  it('renders accessible LoadingState status region and RouteErrorFallback on route loader errors', async () => {
    render(<LoadingState label="Loading test view" detail="Please wait" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading test view');

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    function BrokenRoute(): ReactElement {
      throw new Error('Route boom');
    }

    const brokenRouter = createMemoryRouter(
      [
        {
          path: '/',
          element: <BrokenRoute />,
          errorElement: <RouteErrorFallback />,
        },
      ],
      { initialEntries: ['/'] },
    );

    render(<App routerOverride={brokenRouter} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Route boom');
    consoleSpy.mockRestore();
  });
});
