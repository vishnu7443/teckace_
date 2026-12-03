import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { createAppRoutes } from '@/app/routesConfig';
import * as envModule from '@/config/env';
import { ChallengeHost } from '@/features/challenge-engine';
import { parseChallengeDefinition } from '@/schemas/challengeEngine';
import * as supabaseModule from '@/services/supabase';
import type {
  AdminBuilderWorkspace,
  AdminManageableEventsResponse,
  RawPublicChallengeRecord,
  TeamLevelDetailResponse,
  TeamLevelsResponse,
} from '@/types/challengeEngine';
import type { Session, User } from '@supabase/supabase-js';

const TEAM_USER: User = {
  id: 'user-p4-1',
  app_metadata: {},
  user_metadata: { display_name: 'Player P4' },
  aud: 'authenticated',
  created_at: '2026-11-29T00:00:00Z',
  email: 'p4@tekace.test',
};

const TEAM_SESSION: Session = {
  access_token: 'mock-access',
  refresh_token: 'mock-refresh',
  expires_in: 3600,
  token_type: 'bearer',
  user: TEAM_USER,
};

function makeBaseChallenge(overrides: Partial<RawPublicChallengeRecord>): RawPublicChallengeRecord {
  return {
    id: 'chg-base',
    eventId: 'evt-1',
    levelId: 'lvl-1',
    sortOrder: 1,
    title: 'Sample Challenge',
    instructions: 'Follow verification steps carefully.',
    promptMarkdown: 'Provide the expected value.',
    codeSnippet: null,
    codeLanguage: null,
    questionType: 'numeric',
    optionsJson: null,
    evaluationMode: 'auto',
    difficulty: 'standard',
    isRequired: true,
    advanceOnManualSubmit: false,
    maxPoints: 100,
    attemptLimit: 3,
    cooldownSeconds: 0,
    timeLimitSeconds: null,
    allowResubmitAfterSolve: false,
    challengeConfig: {},
    teamState: {
      attemptsUsed: 0,
      attemptsRemaining: 3,
      status: 'unattempted',
      lastSubmittedAt: null,
      solvedAt: null,
      cooldownUntil: null,
      latestSubmission: null,
    },
    hints: [],
    ...overrides,
  };
}

function setupSupabaseForRoutes(
  rpcImpl: (
    fnName: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: unknown }>,
) {
  vi.spyOn(envModule, 'readRuntimeEnv').mockReturnValue({
    ok: true,
    config: {
      appEnv: 'development',
      appName: 'TEKACE Event Engine',
      apiBaseUrl: '/api',
    },
  });
  vi.spyOn(supabaseModule, 'inspectSupabaseBoundary').mockReturnValue({
    configured: true,
    appEnv: 'development',
    supabaseHost: 'PostgreSQL API (/api)',
    apiBaseUrl: '/api',
    issues: [],
  });
  const rpcMock = vi.fn(rpcImpl);
  vi.spyOn(supabaseModule, 'getSupabaseClient').mockReturnValue({
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: TEAM_SESSION }, error: null }),
      getUser: vi.fn().mockResolvedValue({ data: { user: TEAM_USER }, error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
      signInWithPassword: vi.fn(),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    rpc: rpcMock,
  } as unknown as supabaseModule.TypedSupabaseClient);
  return rpcMock;
}

describe('Phase 4 Dynamic Challenge Engine UI, Renderers & Authorization', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it('validates configurations and safely isolates malformed or unknown challenge types', () => {
    const unknownOutcome = parseChallengeDefinition(
      makeBaseChallenge({ title: 'Alien Puzzle', questionType: 'quantum_cipher' }),
    );
    expect(unknownOutcome.ok).toBe(false);

    const brokenCodeOut = parseChallengeDefinition(
      makeBaseChallenge({
        title: 'Broken Code Output',
        questionType: 'code_output',
        codeSnippet: null,
      }),
    );
    expect(brokenCodeOut.ok).toBe(false);

    const brokenLongForm = parseChallengeDefinition(
      makeBaseChallenge({
        title: 'Broken Essay',
        questionType: 'long_form',
        evaluationMode: 'manual',
        challengeConfig: { minChars: 500, maxChars: 100 },
      }),
    );
    expect(brokenLongForm.ok).toBe(false);

    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <ChallengeHost
          challenge={makeBaseChallenge({ title: 'Alien Puzzle', questionType: 'quantum_cipher' })}
          eventStatus="live"
          teamId="team-1"
        />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/Unsupported or Misconfigured Challenge/i);
  });

  it('renders and validates every supported challenge type through the modular registry', async () => {
    const submitSpy = vi.fn().mockResolvedValue({
      idempotentReplay: false,
      submissionId: 'sub-1',
      challengeId: 'chg-num',
      attemptNumber: 1,
      evaluationStatus: 'correct',
      challengeStatus: 'solved',
      attemptsUsed: 1,
      attemptsRemaining: 2,
      cooldownUntil: null,
      feedback: 'Answer verified.',
      newlyUnlockedLevelIds: [],
    });

    const user = userEvent.setup();

    const cases: Array<RawPublicChallengeRecord> = [
      makeBaseChallenge({
        id: 'chg-num',
        questionType: 'numeric',
        title: 'Port Scan Numeric',
        challengeConfig: { allowDecimal: false, unitLabel: 'TCP Port' },
      }),
      makeBaseChallenge({
        id: 'chg-text',
        questionType: 'text',
        title: 'Protocol Header',
      }),
      makeBaseChallenge({
        id: 'chg-code-out',
        questionType: 'code_output',
        title: 'Trace Stdout',
        codeSnippet: 'print(2 ** 5)',
        codeLanguage: 'python',
      }),
      makeBaseChallenge({
        id: 'chg-code-fix',
        questionType: 'code_correction',
        title: 'Patch Auth Check',
        codeSnippet: 'if role = "admin":',
        codeLanguage: 'python',
        challengeConfig: { starterCode: 'if role = "admin":', preserveIndentation: true },
      }),
      makeBaseChallenge({
        id: 'chg-mcq',
        questionType: 'multiple_choice',
        title: 'Select Vulnerability',
        optionsJson: [
          { id: 'opt1', label: 'SQL Injection', sortOrder: 1 },
          { id: 'opt2', label: 'DNS Poisoning', sortOrder: 2 },
        ],
      }),
      makeBaseChallenge({
        id: 'chg-multi',
        questionType: 'multi_select',
        title: 'Cyber Detective Forensics',
        challengeConfig: {
          scenarioBrief: 'Investigate workstation telemetry.',
          evidenceItems: [{ label: 'Source IP', value: '10.42.0.19' }],
          minSelections: 1,
          maxSelections: 2,
        },
        optionsJson: [
          { id: 'i1', label: 'Beacon C2', sortOrder: 1 },
          { id: 'i2', label: 'Normal NTP', sortOrder: 2 },
          { id: 'i3', label: 'Shadow Copy Delete', sortOrder: 3 },
        ],
      }),
      makeBaseChallenge({
        id: 'chg-long',
        questionType: 'long_form',
        evaluationMode: 'manual',
        title: 'Incident Containment Memo',
        challengeConfig: { minChars: 10, maxChars: 1000, rubricSummary: 'Cover containment.' },
      }),
      makeBaseChallenge({
        id: 'chg-final',
        questionType: 'final_password',
        title: 'Final Vault Passphrase',
        challengeConfig: {
          dependencySummary: 'Solve prerequisite rooms before final validation.',
          requireCompletionNotice: true,
        },
      }),
    ];

    for (const chg of cases) {
      const { unmount } = render(
        <ChallengeHost
          challenge={chg}
          eventStatus="live"
          teamId="team-1"
          onSubmitResponse={submitSpy}
        />,
      );
      expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(chg.title);
      unmount();
    }

    // Verify client validation vs submission flow on numeric challenge
    const numericChallenge = cases[0];
    if (!numericChallenge) {
      throw new Error('Missing numeric test fixture');
    }
    render(
      <ChallengeHost
        challenge={numericChallenge}
        eventStatus="live"
        teamId="team-1"
        onSubmitResponse={submitSpy}
      />,
    );
    await user.click(screen.getByRole('button', { name: /Submit Response/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Enter a numeric answer/i);

    const numInput = screen.getByLabelText(/Numeric Answer/i);
    await user.click(numInput);
    await user.paste('443.5');
    await user.click(screen.getByRole('button', { name: /Submit Response/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/whole integer without decimals/i);

    await user.clear(numInput);
    await user.paste('443');
    await user.click(screen.getByRole('button', { name: /Submit Response/i }));
    expect(
      await screen.findByText(/Response Recorded · Calculated Abstractly for Score/i),
    ).toBeVisible();
    expect(screen.queryByText(/Answer verified\./i)).toBeNull();
    expect(screen.queryByText(/Verified Correct/i)).toBeNull();
    expect(submitSpy).toHaveBeenCalledTimes(1);
  });

  it('renders /team/levels dynamically (custom level count) and protects /team/level/:id locked gates', async () => {
    const levelsResponse: TeamLevelsResponse = {
      authorized: true,
      errorCode: null,
      reason: null,
      serverNow: '2026-11-29T10:00:00Z',
      team: { id: 'team-1', name: 'Cipher Hawks', status: 'active', memberRole: 'captain' },
      event: {
        id: 'evt-1',
        slug: 'cyber-vault',
        title: 'Cyber Vault Live',
        status: 'live',
        timerMode: 'global_window',
        progressionMode: 'linear',
        remainingMs: 3_600_000,
      },
      levels: [
        {
          id: 'custom-room-alpha',
          eventId: 'evt-1',
          sortOrder: 1,
          code: 'ROOM-1',
          title: 'Network Perimeter',
          description: 'Dynamic room 1',
          storyNarrative: 'You breach the perimeter.',
          lockStatus: 'unlocked',
          unlockPolicy: 'immediate',
          unlockExplanation: 'Available immediately.',
          completionRule: 'all_required',
          requiredSolveCount: null,
          timeLimitSeconds: null,
          unlockedAt: '2026-11-29T09:50:00Z',
          completedAt: null,
          challengeCount: 2,
          solvedCount: 0,
          totalPointsAvailable: 250,
        },
        {
          id: 'custom-room-beta',
          eventId: 'evt-1',
          sortOrder: 2,
          code: 'ROOM-2',
          title: 'Vault Core',
          description: 'Dynamic room 2',
          storyNarrative: null,
          lockStatus: 'locked',
          unlockPolicy: 'previous_level_completed',
          unlockExplanation: 'Complete the previous level in sequence to unlock.',
          completionRule: 'all_required',
          requiredSolveCount: null,
          timeLimitSeconds: null,
          unlockedAt: null,
          completedAt: null,
          challengeCount: 1,
          solvedCount: 0,
          totalPointsAvailable: 300,
        },
      ],
    };

    const lockedDetailResponse: TeamLevelDetailResponse = {
      authorized: true,
      levelStatus: 'locked',
      serverNow: '2026-11-29T10:00:00Z',
      team: levelsResponse.team,
      event: levelsResponse.event,
      level: levelsResponse.levels[1],
      challenges: [],
    };

    setupSupabaseForRoutes((fnName) => {
      if (fnName === 'rpc_get_team_levels') {
        return Promise.resolve({ data: levelsResponse, error: null });
      }
      if (fnName === 'rpc_get_team_level_detail') {
        return Promise.resolve({ data: lockedDetailResponse, error: null });
      }
      return Promise.resolve({ data: null, error: { message: `Unexpected RPC ${fnName}` } });
    });

    const levelsRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/levels'],
    });
    const first = render(<App routerOverride={levelsRouter} />);
    expect(await screen.findByText('Network Perimeter')).toBeVisible();
    expect(screen.getByText('Vault Core')).toBeVisible();
    expect(screen.getByText(/1 of 2 level\(s\) accessible/i)).toBeVisible();
    first.unmount();

    const lockedRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/level/custom-room-beta'],
    });
    render(<App routerOverride={lockedRouter} />);
    expect(await screen.findByText(/LEVEL LOCKED/i)).toBeVisible();
    expect(
      screen.getByText(/Challenges remain hidden until backend progression requirements are met/i),
    ).toBeVisible();
  });

  it('enforces admin role denial on /admin and enables challenge preview inside /admin/events/:eventId/builder', async () => {
    const deniedResp: AdminManageableEventsResponse = { authorized: false, events: [] };
    setupSupabaseForRoutes((fnName) => {
      if (fnName === 'rpc_admin_list_manageable_events') {
        return Promise.resolve({ data: deniedResp, error: null });
      }
      return Promise.resolve({ data: null, error: { message: 'FORBIDDEN' } });
    });

    const deniedRouter = createMemoryRouter(createAppRoutes(), { initialEntries: ['/admin'] });
    const first = render(<App routerOverride={deniedRouter} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: /Admin Console Access Restricted/i }),
    ).toBeVisible();
    first.unmount();

    const workspaceResp: AdminBuilderWorkspace = {
      event: {
        id: 'evt-1',
        slug: 'cyber-vault',
        title: 'Cyber Vault Live',
        status: 'published',
        progressionMode: 'linear',
        timerMode: 'global_window',
      },
      levels: [
        {
          id: 'lvl-1',
          eventId: 'evt-1',
          sortOrder: 1,
          code: 'L1',
          title: 'Entry Airlock',
          description: 'First room',
          storyNarrative: 'Story',
          isPublished: true,
          unlockPolicy: 'immediate',
          unlockThreshold: {},
          completionRule: 'all_required',
          requiredSolveCount: null,
          levelBonusPoints: 0,
          timeLimitSeconds: null,
          version: 1,
        },
      ],
      challenges: [
        {
          id: 'chg-1',
          eventId: 'evt-1',
          levelId: 'lvl-1',
          sortOrder: 1,
          title: 'Pin Lock Check',
          instructions: 'Enter numeric PIN.',
          promptMarkdown: 'Crack the 4-digit pin.',
          codeSnippet: null,
          codeLanguage: null,
          questionType: 'numeric',
          optionsJson: null,
          evaluationMode: 'auto',
          difficulty: 'standard',
          isRequired: true,
          isPublished: false,
          advanceOnManualSubmit: false,
          maxPoints: 100,
          attemptLimit: 3,
          cooldownSeconds: 0,
          timeLimitSeconds: null,
          allowResubmitAfterSolve: false,
          challengeConfig: { allowDecimal: false },
          validationConfig: { expected: 1337 },
          version: 1,
          hints: [],
        },
      ],
    };

    setupSupabaseForRoutes((fnName) => {
      if (fnName === 'rpc_admin_get_builder_workspace') {
        return Promise.resolve({ data: workspaceResp, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const user = userEvent.setup();
    const builderRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/admin/events/evt-1/builder'],
    });
    render(<App routerOverride={builderRouter} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: /Escape Room Builder/i }),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Edit \/ Preview/i }));
    await user.click(screen.getByRole('button', { name: /Preview Challenge/i }));
    expect(await screen.findByText(/ADMIN PREVIEW MODE/i)).toBeVisible();
  });

  it('automatically routes organizer accounts without team membership straight to Admin Studio from /team/dashboard', async () => {
    const eventsResp: AdminManageableEventsResponse = {
      authorized: true,
      events: [
        {
          id: 'evt-1',
          slug: 'cyber-vault-demo',
          title: 'Campus Cyber Vault Demo',
          status: 'live',
          eventType: 'escape_room',
          progressionMode: 'linear',
          organizationName: 'TEKACE Student Chapter',
          levelCount: 2,
          challengeCount: 7,
        },
      ],
    };

    setupSupabaseForRoutes((fnName) => {
      if (fnName === 'rpc_resolve_team_portal_context') {
        return Promise.resolve({
          data: {
            resolutionStatus: 'no_team_membership',
            serverNow: '2026-11-29T10:00:00Z',
            profile: {
              userId: 'user-org-1',
              displayName: 'Event Organizer',
              email: 'admin@tekace.test',
            },
            registrations: [],
            activeContext: null,
            statusDetail: null,
          },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_list_manageable_events') {
        return Promise.resolve({ data: eventsResp, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const orgRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/dashboard'],
    });
    render(<App routerOverride={orgRouter} />);

    expect(
      await screen.findByRole('heading', { level: 1, name: /Admin Console & Challenge Studio/i }),
    ).toBeVisible();
    expect(screen.getByText('Campus Cyber Vault Demo')).toBeVisible();
  });
});
