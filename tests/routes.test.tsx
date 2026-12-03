import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { createAppRoutes } from '@/app/routesConfig';
import { ROUTE_DESCRIPTORS } from '@/config/routes';

const PUBLIC_OR_SHELL_ROUTE_CASES: ReadonlyArray<{
  path: string;
  expectedHeading: RegExp;
  expectedParam?: string;
}> = [
  { path: '/', expectedHeading: /TEKACE Event Engine/i },
  { path: '/events', expectedHeading: /Events Directory/i },
  {
    path: '/events/cyber-vault',
    expectedHeading: /Event Overview/i,
    expectedParam: 'eventSlug=cyber-vault',
  },
  {
    path: '/events/cyber-vault/leaderboard',
    expectedHeading: /Event Leaderboard/i,
    expectedParam: 'eventSlug=cyber-vault',
  },
  { path: '/auth/login', expectedHeading: /Team Sign In/i },
  { path: '/team/login', expectedHeading: /Team Sign In/i },
  { path: '/admin/login', expectedHeading: /Admin Portal Sign In/i },
  { path: '/auth/register', expectedHeading: /Register/i },
  { path: '/auth/callback', expectedHeading: /Auth Callback/i },
  {
    path: '/events/cyber-vault/join',
    expectedHeading: /Team Lobby/i,
    expectedParam: 'eventSlug=cyber-vault',
  },
  {
    path: '/events/cyber-vault/play/challenges/chg-9',
    expectedHeading: /Challenge Solver/i,
    expectedParam: 'challengeId=chg-9',
  },
  { path: '/events/cyber-vault/play/submissions', expectedHeading: /Team Submissions/i },
];

const PROTECTED_TEAM_ROUTES = [
  '/team/dashboard',
  '/team/activities',
  '/team/activities/act-1',
  '/team/levels',
  '/team/level/lvl-1',
  '/team/submissions',
  '/team/voting',
  '/team/profile',
  '/events/cyber-vault/play',
  '/events/cyber-vault/play/levels/lvl-1',
] as const;

const PROTECTED_ADMIN_ROUTES = [
  '/admin',
  '/admin/events/evt-42',
  '/admin/events/evt-42/builder',
  '/admin/events/evt-42/teams',
  '/admin/events/evt-42/grading',
  '/admin/events/evt-42/scores',
  '/admin/events/evt-42/audit',
] as const;

describe('Application route matrix smoke tests', () => {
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

  it('accounts for every route registered in ROUTE_DESCRIPTORS', () => {
    expect(
      PUBLIC_OR_SHELL_ROUTE_CASES.length +
        PROTECTED_TEAM_ROUTES.length +
        PROTECTED_ADMIN_ROUTES.length,
    ).toBe(ROUTE_DESCRIPTORS.length);
  });

  it.each(PUBLIC_OR_SHELL_ROUTE_CASES)(
    'renders $path cleanly',
    async ({ path, expectedHeading, expectedParam }) => {
      const router = createMemoryRouter(createAppRoutes(), { initialEntries: [path] });
      render(<App routerOverride={router} />);

      const heading = await screen.findByRole('heading', { level: 1, name: expectedHeading });
      expect(heading).toBeVisible();

      if (expectedParam) {
        expect(screen.getByText(expectedParam)).toBeVisible();
      }
    },
  );

  it.each(PROTECTED_TEAM_ROUTES)(
    'redirects unauthenticated access on %s to /team/login',
    async (protectedPath) => {
      const router = createMemoryRouter(createAppRoutes(), { initialEntries: [protectedPath] });
      render(<App routerOverride={router} />);

      expect(await screen.findByRole('heading', { level: 1, name: /Team Sign In/i })).toBeVisible();
    },
  );

  it.each(PROTECTED_ADMIN_ROUTES)(
    'redirects unauthenticated access on %s to isolated /admin/login',
    async (protectedPath) => {
      const router = createMemoryRouter(createAppRoutes(), { initialEntries: [protectedPath] });
      render(<App routerOverride={router} />);

      expect(
        await screen.findByRole('heading', { level: 1, name: /Admin Portal Sign In/i }),
      ).toBeVisible();
    },
  );

  it('renders NotFoundPage for unmatched routes', async () => {
    const router = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/unknown/route/path'],
    });
    render(<App routerOverride={router} />);

    expect(
      await screen.findByRole('heading', { level: 1, name: /Route Not Found/i }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: /Go to Platform Overview/i })).toHaveAttribute(
      'href',
      '/',
    );
  });
});
