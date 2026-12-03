import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { createAppRoutes } from '@/app/routesConfig';
import * as envModule from '@/config/env';
import * as supabaseModule from '@/services/supabase';
import type {
  TeamPortalContextResponse,
  TeamSubmissionsOverviewResponse,
} from '@/types/teamPortal';

const VALID_CONFIG: envModule.PublicEnvConfig = {
  appEnv: 'development',
  appName: 'TEKACE Event Engine',
  apiBaseUrl: '/api',
};

const TEAM_A_USER: User = {
  id: 'user-team-a',
  app_metadata: {},
  user_metadata: { display_name: 'Captain Alpha' },
  aud: 'authenticated',
  created_at: '2026-11-29T00:00:00Z',
  email: 'alpha@tekace.test',
};

const TEAM_A_SESSION: Session = {
  access_token: 'mock-access-token',
  refresh_token: 'mock-refresh-token',
  expires_in: 3600,
  token_type: 'bearer',
  user: TEAM_A_USER,
};

const TEAM_A_CONTEXT: TeamPortalContextResponse = {
  resolutionStatus: 'eligible',
  serverNow: '2026-11-29T10:00:00Z',
  profile: {
    userId: 'user-team-a',
    displayName: 'Captain Alpha',
    email: 'alpha@tekace.test',
  },
  registrations: [
    {
      eventId: 'evt-1',
      eventSlug: 'cyber-vault',
      eventTitle: 'Cyber Vault Live',
      eventStatus: 'live',
      organizationName: 'TEKACE ACM',
      teamId: 'team-alpha-server-resolved',
      teamName: 'Cipher Hawks',
      teamStatus: 'active',
      memberRole: 'captain',
    },
  ],
  statusDetail: null,
  activeContext: {
    team: {
      id: 'team-alpha-server-resolved',
      name: 'Cipher Hawks',
      status: 'active',
      memberRole: 'captain',
      joinedAt: '2026-11-29T09:00:00Z',
    },
    event: {
      id: 'evt-1',
      slug: 'cyber-vault',
      title: 'Cyber Vault Live',
      organizationName: 'TEKACE ACM',
      eventType: 'escape_room',
      status: 'live',
      timerMode: 'global_window',
      scheduledStartAt: '2026-11-29T09:30:00Z',
      scheduledEndAt: '2026-11-29T11:30:00Z',
      teamDurationSeconds: null,
    },
    metrics: {
      availableLevelsCount: 4,
      completedLevelsCount: 2,
      progressPct: 50,
      totalEarnedPoints: 185,
      remainingMs: 3_600_000,
    },
    announcements: [
      {
        id: 'ann-1',
        title: 'Room 2 Hint Notice',
        bodyMarkdown: 'Read logs carefully.',
        severity: 'info',
        targetAudience: 'all_participants',
        isPinned: true,
        publishedAt: '2026-11-29T09:45:00Z',
      },
    ],
  },
};

const TEAM_A_SUBMISSIONS: TeamSubmissionsOverviewResponse = {
  authorized: true,
  eventId: 'evt-1',
  teamId: 'team-alpha-server-resolved',
  submissions: [
    {
      id: 'sub-1',
      challengeId: 'chg-1',
      challengeTitle: 'Firewall Gate',
      attemptNumber: 1,
      evaluationStatus: 'correct',
      rawScore: 100,
      awardedDelta: 100,
      feedback: 'Exact match',
      submittedAt: '2026-11-29T09:50:00Z',
    },
  ],
};

interface MockSupabaseControls {
  authListener: ((event: AuthChangeEvent, session: Session | null) => void) | null;
  signInWithPassword: ReturnType<typeof vi.fn>;
  signOut: ReturnType<typeof vi.fn>;
  getSession: ReturnType<typeof vi.fn>;
  getUser: ReturnType<typeof vi.fn>;
  rpc: ReturnType<typeof vi.fn>;
  unsubscribe: ReturnType<typeof vi.fn>;
}

function setupMockSupabaseBoundary(initialSession: Session | null = null): MockSupabaseControls {
  const controls: MockSupabaseControls = {
    authListener: null,
    signInWithPassword: vi.fn(),
    signOut: vi.fn().mockResolvedValue({ error: null }),
    getSession: vi.fn().mockResolvedValue({ data: { session: initialSession }, error: null }),
    getUser: vi.fn().mockResolvedValue({
      data: { user: initialSession ? initialSession.user : null },
      error: null,
    }),
    rpc: vi.fn((fnName: string) => {
      if (fnName === 'rpc_resolve_team_portal_context') {
        return Promise.resolve({ data: TEAM_A_CONTEXT, error: null });
      }
      if (fnName === 'rpc_get_team_submissions_overview') {
        return Promise.resolve({ data: TEAM_A_SUBMISSIONS, error: null });
      }
      return Promise.resolve({ data: null, error: { message: `Unexpected RPC: ${fnName}` } });
    }),
    unsubscribe: vi.fn(),
  };

  vi.spyOn(envModule, 'readRuntimeEnv').mockReturnValue({ ok: true, config: VALID_CONFIG });
  vi.spyOn(supabaseModule, 'inspectSupabaseBoundary').mockReturnValue({
    configured: true,
    appEnv: 'development',
    supabaseHost: 'PostgreSQL API (/api)',
    apiBaseUrl: '/api',
    issues: [],
  });

  const mockClient = {
    auth: {
      signInWithPassword: controls.signInWithPassword,
      signOut: controls.signOut,
      getSession: controls.getSession,
      getUser: controls.getUser,
      onAuthStateChange: vi.fn((cb: (event: AuthChangeEvent, session: Session | null) => void) => {
        controls.authListener = cb;
        return { data: { subscription: { unsubscribe: controls.unsubscribe } } };
      }),
    },
    rpc: controls.rpc,
  };

  vi.spyOn(supabaseModule, 'getSupabaseClient').mockReturnValue(
    mockClient as unknown as supabaseModule.TypedSupabaseClient,
  );

  return controls;
}

describe('Phase 3 Authentication Portal, Session Lifecycle & Protected Routing', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('signs in successfully via Supabase Auth, resolves server team dashboard, and ignores URL team_id', async () => {
    const controls = setupMockSupabaseBoundary(null);
    controls.signInWithPassword.mockResolvedValue({
      data: { session: TEAM_A_SESSION, user: TEAM_A_USER },
      error: null,
    });

    const user = userEvent.setup();
    const router = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/login'],
    });
    render(<App routerOverride={router} />);

    const emailInput = await screen.findByLabelText(/Account Email/i);
    await user.click(emailInput);
    await user.paste('alpha@tekace.test');
    const passwordInput = screen.getByLabelText(/Password \/ Access Passcode/i);
    await user.click(passwordInput);
    await user.paste('StrongPass!123');
    await user.click(screen.getByRole('button', { name: /Sign In to Team Portal/i }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Cipher Hawks' })).toBeVisible();
    expect(screen.getByText(/Cyber Vault Live/i)).toBeVisible();
    expect(screen.getByText('185.00')).toBeVisible();
    expect(screen.getByText('50%')).toBeVisible();
    expect(screen.getByText('Room 2 Hint Notice')).toBeVisible();

    // Verify RPC never receives any client team_id
    expect(controls.rpc).toHaveBeenCalledWith('rpc_resolve_team_portal_context', {});
  });

  it('displays clear errors for invalid credentials and disabled accounts', async () => {
    const controls = setupMockSupabaseBoundary(null);
    controls.signInWithPassword.mockResolvedValueOnce({
      data: { session: null, user: null },
      error: { message: 'Invalid login credentials' },
    });

    const user = userEvent.setup();
    const router = createMemoryRouter(createAppRoutes(), { initialEntries: ['/team/login'] });
    render(<App routerOverride={router} />);

    const emailInput = await screen.findByLabelText(/Account Email/i);
    await user.click(emailInput);
    await user.paste('alpha@tekace.test');
    const passwordInput = screen.getByLabelText(/Password \/ Access Passcode/i);
    await user.click(passwordInput);
    await user.paste('wrong');
    await user.click(screen.getByRole('button', { name: /Sign In to Team Portal/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Incorrect email address or password.',
    );

    // Disabled / banned account error handling
    controls.signInWithPassword.mockResolvedValueOnce({
      data: { session: null, user: null },
      error: { message: 'User is banned' },
    });
    await user.click(screen.getByRole('button', { name: /Sign In to Team Portal/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/account has been disabled/i);
  });

  it('restores valid session on refresh without flashing login and blocks unauthenticated URL spoofing', async () => {
    const controls = setupMockSupabaseBoundary(TEAM_A_SESSION);

    // Refreshing directly on /team/dashboard with tampered query param team_id=team-b
    const router = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/dashboard?team_id=tampered-team-b'],
    });
    const { unmount } = render(<App routerOverride={router} />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Cipher Hawks' })).toBeVisible();
    // RPC called with empty args, completely ignoring ?team_id=tampered-team-b
    expect(controls.rpc).toHaveBeenCalledWith('rpc_resolve_team_portal_context', {});

    // Verify listener cleanup on unmount
    unmount();
    expect(controls.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('redirects authenticated users away from /team/login and allows protected /team/submissions view', async () => {
    setupMockSupabaseBoundary(TEAM_A_SESSION);

    const loginRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/login'],
    });
    render(<App routerOverride={loginRouter} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Cipher Hawks' })).toBeVisible();

    const subRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/submissions'],
    });
    render(<App routerOverride={subRouter} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: /Team Submissions/i }),
    ).toBeVisible();
    expect(await screen.findByText('Firewall Gate')).toBeVisible();
  });

  it('handles expired session on refresh, mid-session sign-out, and explicit user logout', async () => {
    // Case 1: Session expired/revoked during refresh (getSession returns stale session, getUser rejects)
    const expiredControls = setupMockSupabaseBoundary(TEAM_A_SESSION);
    expiredControls.getUser.mockResolvedValue({
      data: { user: null },
      error: { message: 'JWT expired' },
    });

    const expiredRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/dashboard'],
    });
    const first = render(<App routerOverride={expiredRouter} />);

    expect(await screen.findByRole('heading', { level: 1, name: /Team Sign In/i })).toBeVisible();
    expect(screen.getByText(/Your session expired or was revoked/i)).toBeVisible();
    first.unmount();

    // Case 2: Valid session expires mid-session via onAuthStateChange('SIGNED_OUT'), then explicit logout
    const activeControls = setupMockSupabaseBoundary(TEAM_A_SESSION);
    const user = userEvent.setup();
    const activeRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/dashboard'],
    });
    render(<App routerOverride={activeRouter} />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Cipher Hawks' })).toBeVisible();

    // Simulate logout button click
    const signOutButtons = screen.getAllByRole('button', { name: /Sign Out/i });
    const firstSignOut = signOutButtons[0];
    if (!firstSignOut) {
      throw new Error('Expected Sign Out button');
    }
    await user.click(firstSignOut);
    expect(activeControls.signOut).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole('heading', { level: 1, name: /TEKACE Event Engine/i }),
    ).toBeVisible();

    await waitFor(() => {
      expect(screen.getByText(/You have been signed out securely/i)).toBeVisible();
    });
  });

  it('clears cached session and redirects when Supabase emits SIGNED_OUT mid-session', async () => {
    const controls = setupMockSupabaseBoundary(TEAM_A_SESSION);
    const router = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/dashboard'],
    });
    render(<App routerOverride={router} />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Cipher Hawks' })).toBeVisible();
    expect(controls.authListener).not.toBeNull();

    // Simulate unexpected token expiry / server revocation event
    act(() => {
      controls.authListener?.('SIGNED_OUT', null);
    });

    expect(await screen.findByRole('heading', { level: 1, name: /Team Sign In/i })).toBeVisible();
    expect(screen.getByText(/Your session expired or was revoked/i)).toBeVisible();
  });

  it('renders safe disabled-team screen when server returns team_disabled', async () => {
    const controls = setupMockSupabaseBoundary(TEAM_A_SESSION);
    controls.rpc.mockResolvedValue({
      data: {
        resolutionStatus: 'team_disabled',
        serverNow: '2026-11-29T10:00:00Z',
        profile: TEAM_A_CONTEXT.profile,
        registrations: TEAM_A_CONTEXT.registrations,
        activeContext: null,
        statusDetail: {
          teamName: 'Cipher Hawks',
          teamStatus: 'disqualified',
          reason: 'Account suspended by organizer.',
        },
      },
      error: null,
    });

    const router = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/dashboard'],
    });
    render(<App routerOverride={router} />);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /Team Account Disabled or Disqualified/i,
      }),
    ).toBeVisible();
    expect(screen.getByText(/Account suspended by organizer/i)).toBeVisible();
  });
});
