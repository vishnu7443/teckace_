import type { Session, User } from '@supabase/supabase-js';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { createAppRoutes } from '@/app/routesConfig';
import * as envModule from '@/config/env';
import { renderRegisteredActivitySurface } from '@/features/activity-engine';
import * as supabaseModule from '@/services/supabase';
import type {
  AdminActivitiesWorkspaceResponse,
  AdminGradingQueueResponse,
  AdminScoringLedgerResponse,
  TeamActivitiesResponse,
  TeamActivityDetailResponse,
} from '@/types/activityEngine';

const TEAM_USER: User = {
  id: 'user-p5-1',
  app_metadata: {},
  user_metadata: { display_name: 'Student P5' },
  aud: 'authenticated',
  created_at: '2026-11-29T00:00:00Z',
  email: 'p5@tekace.test',
};

const TEAM_SESSION: Session = {
  access_token: 'mock-access',
  refresh_token: 'mock-refresh',
  expires_in: 3600,
  token_type: 'bearer',
  user: TEAM_USER,
};

function setupMockClient(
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

describe('Phase 5 Universal Activity Engine UI, Registry & Admin Consoles', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('safely renders unknown activity formats and supports dynamic custom schemas in registry', () => {
    const unknownRouter = createMemoryRouter(
      [
        {
          path: '/',
          element: renderRegisteredActivitySurface({
            activityType: 'unknown_future_format',
            customTypeKey: null,
            linkedLevelId: null,
            submissionConfig: {},
            responseData: {},
            onResponseDataChange: vi.fn(),
            disabled: false,
          }),
        },
      ],
      { initialEntries: ['/'] },
    );
    const { unmount } = render(<App routerOverride={unknownRouter} />);
    expect(
      screen.getByText(/Unsupported Activity Format \(unknown_future_format\)/i),
    ).toBeVisible();
    unmount();

    const customEl = renderRegisteredActivitySurface({
      activityType: 'custom_activity',
      customTypeKey: 'hardware_audit',
      linkedLevelId: null,
      submissionConfig: {
        customFields: [{ key: 'boardRev', label: 'MCU Revision', type: 'text', required: true }],
      },
      responseData: { boardRev: 'v2.4' },
      onResponseDataChange: vi.fn(),
      disabled: false,
    });
    render(customEl);
    expect(screen.getByLabelText(/MCU Revision \*/i)).toHaveValue('v2.4');
  });

  it('renders /team/activities and /team/activities/:id with downloads, draft submission, and released evaluation feedback', async () => {
    const listResp: TeamActivitiesResponse = {
      authorized: true,
      errorCode: null,
      reason: null,
      serverNow: '2026-11-29T10:00:00Z',
      team: { id: 't-1', name: 'Cipher Hawks', status: 'active', memberRole: 'captain' },
      event: {
        id: 'evt-1',
        slug: 'cyber-vault',
        title: 'Cyber Vault Demo',
        status: 'live',
        timerMode: 'global_window',
        remainingMs: 3600000,
      },
      scoreSnapshot: {
        effectiveScore: 95,
        rawLedgerSum: 95,
        solvedCount: 1,
        levelsCompletedCount: 0,
      },
      activities: [
        {
          id: 'act-doc',
          eventId: 'evt-1',
          code: 'DOC-01',
          title: 'Threat Modeling Report',
          description: 'Analyze architecture threats.',
          activityType: 'document_task',
          customTypeKey: null,
          displayOrder: 1,
          availabilityMode: 'always_open',
          availabilityStatus: 'open',
          availabilityReason: 'Open for active team work.',
          startsAt: null,
          endsAt: null,
          prerequisiteActivityIds: [],
          linkedLevelId: null,
          maxScore: 100,
          evaluationMode: 'manual',
          allowResubmission: true,
          maxSubmissions: 5,
          taskAssetCount: 1,
          teamState: {
            currentStatus: 'accepted',
            submissionCount: 1,
            bestAwardedPoints: 90,
            lastSubmittedAt: '2026-11-29T09:50:00Z',
            isResultReleased: true,
            releasedAwardedScore: 90,
          },
        },
      ],
    };

    const detailResp: TeamActivityDetailResponse = {
      authorized: true,
      errorCode: null,
      reason: null,
      serverNow: '2026-11-29T10:00:00Z',
      team: listResp.team,
      event: listResp.event,
      activity: {
        id: 'act-doc',
        eventId: 'evt-1',
        code: 'DOC-01',
        title: 'Threat Modeling Report',
        description: 'Analyze architecture threats.',
        instructionsMarkdown: 'Download template and upload completed PDF report.',
        activityType: 'document_task',
        customTypeKey: null,
        displayOrder: 1,
        availabilityMode: 'always_open',
        availabilityStatus: 'open',
        availabilityReason: 'Open for active team work.',
        startsAt: null,
        endsAt: null,
        prerequisiteActivityIds: [],
        linkedLevelId: null,
        maxScore: 100,
        evaluationMode: 'manual',
        allowResubmission: true,
        maxSubmissions: 5,
        submissionConfig: {
          allowTextResponse: true,
          allowFileUpload: true,
          allowExternalLinks: true,
        },
        evaluationConfig: {},
        rubricConfig: [{ id: 'r1', criterion: 'Threat Scope', maxPoints: 100 }],
      },
      taskAssets: [
        {
          id: 'file-asset-1',
          bucketKind: 'event_task_assets',
          originalFilename: 'template-brief.pdf',
          verifiedMime: 'application/pdf',
          fileExtension: 'pdf',
          byteSize: 2048,
        },
      ],
      teamState: {
        currentStatus: 'accepted',
        submissionCount: 1,
        bestAwardedPoints: 90,
        lastSubmittedAt: '2026-11-29T09:50:00Z',
      },
      submissions: [
        {
          id: 'sub-v1',
          versionNumber: 1,
          isLatest: true,
          status: 'accepted',
          responseData: { responseText: 'Initial mitigation draft summary' },
          externalLinks: [],
          files: [],
          isResultReleased: true,
          autoScore: 0,
          manualScore: 90,
          awardedScore: 90,
          rubricScores: {},
          reviewerComments: 'Thorough threat model coverage.',
          evaluatedAt: '2026-11-29T09:55:00Z',
          releasedAt: '2026-11-29T09:56:00Z',
          submittedAt: '2026-11-29T09:50:00Z',
          updatedAt: '2026-11-29T09:56:00Z',
        },
      ],
    };

    const rpcMock = setupMockClient((fnName) => {
      if (fnName === 'rpc_get_team_activities') {
        return Promise.resolve({ data: listResp, error: null });
      }
      if (fnName === 'rpc_get_team_activity_detail') {
        return Promise.resolve({ data: detailResp, error: null });
      }
      if (fnName === 'rpc_save_or_submit_activity') {
        return Promise.resolve({
          data: {
            idempotentReplay: false,
            submissionId: 'sub-v2',
            versionNumber: 2,
            status: 'submitted',
            submittedAt: '2026-11-29T10:02:00Z',
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const user = userEvent.setup();
    const listRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/activities'],
    });
    const first = render(<App routerOverride={listRouter} />);
    expect(await screen.findByText('Threat Modeling Report')).toBeVisible();
    expect(screen.getByText(/Awarded: 90 pts/i)).toBeVisible();
    first.unmount();

    const detailRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/activities/act-doc'],
    });
    render(<App routerOverride={detailRouter} />);
    expect(await screen.findByText('template-brief.pdf')).toBeVisible();
    expect(screen.getByText('Thorough threat model coverage.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: /Submit New Version/i }));
    expect(await screen.findByText(/Submission v2 received/i)).toBeVisible();
    expect(rpcMock).toHaveBeenCalledWith(
      'rpc_save_or_submit_activity',
      expect.objectContaining({
        p_activity_id: 'act-doc',
        p_mode: 'submit',
      }),
    );
  });

  it('renders individual team tiles in grading queue, navigates into team grading section, prunes old entries, and grades new values', async () => {
    const queueResp: AdminGradingQueueResponse = {
      teams: [
        {
          teamId: 't-1',
          teamName: 'Cipher Hawks',
          teamStatus: 'active',
          effectiveScore: 120,
          pendingActivityCount: 1,
          pendingChallengeCount: 0,
          activitySubmissionCount: 2,
          challengeSubmissionCount: 0,
          oldEntriesCount: 1,
          lastSubmittedAt: '2026-11-29T10:15:00Z',
        },
        {
          teamId: 't-2',
          teamName: 'Quantum Owls',
          teamStatus: 'active',
          effectiveScore: 85,
          pendingActivityCount: 0,
          pendingChallengeCount: 1,
          activitySubmissionCount: 0,
          challengeSubmissionCount: 1,
          oldEntriesCount: 0,
          lastSubmittedAt: '2026-11-29T10:05:00Z',
        },
      ],
      challengeSubmissions: [
        {
          submissionId: 'csub-9',
          teamId: 't-2',
          teamName: 'Quantum Owls',
          challengeId: 'chg-long',
          challengeTitle: 'Security Architecture Brief',
          questionType: 'long_form',
          maxPoints: 100,
          attemptNumber: 1,
          isLatest: true,
          payload: { text: 'Fresh challenge evaluation entry for Quantum Owls.' },
          evaluationStatus: 'pending_manual',
          rawScore: 0,
          feedback: null,
          submittedAt: '2026-11-29T10:05:00Z',
          gradedAt: null,
        },
      ],
      activitySubmissions: [
        {
          submissionId: 'asub-v2-new',
          activityId: 'act-doc',
          activityTitle: 'Threat Modeling Report',
          activityType: 'document_task',
          evaluationMode: 'manual',
          maxScore: 100,
          rubricConfig: [],
          teamId: 't-1',
          teamName: 'Cipher Hawks',
          versionNumber: 2,
          isLatest: true,
          status: 'submitted',
          responseData: { responseText: 'Updated zero-trust mitigation report v2' },
          externalLinks: [],
          autoScore: 0,
          manualScore: null,
          awardedScore: 0,
          rubricScores: {},
          reviewerComments: null,
          isResultReleased: false,
          submittedAt: '2026-11-29T10:15:00Z',
          evaluatedAt: null,
          files: [],
        },
        {
          submissionId: 'asub-v1-old',
          activityId: 'act-doc',
          activityTitle: 'Threat Modeling Report',
          activityType: 'document_task',
          evaluationMode: 'manual',
          maxScore: 100,
          rubricConfig: [],
          teamId: 't-1',
          teamName: 'Cipher Hawks',
          versionNumber: 1,
          isLatest: false,
          status: 'evaluated',
          responseData: { responseText: 'Old preliminary draft v1' },
          externalLinks: [],
          autoScore: 0,
          manualScore: 40,
          awardedScore: 40,
          rubricScores: {},
          reviewerComments: 'Old entry note',
          isResultReleased: true,
          submittedAt: '2026-11-29T09:50:00Z',
          evaluatedAt: '2026-11-29T09:55:00Z',
          files: [],
        },
      ],
    };

    const ledgerResp: AdminScoringLedgerResponse = {
      teams: [
        {
          teamId: 't-1',
          teamName: 'Cipher Hawks',
          teamStatus: 'active',
          rawLedgerSum: 120,
          effectiveScore: 120,
          solvedCount: 1,
          levelsCompletedCount: 1,
          hintsUsedCount: 0,
          wrongAttemptsCount: 0,
        },
      ],
      scoreEvents: [
        {
          id: 'se-1',
          teamId: 't-1',
          teamName: 'Cipher Hawks',
          sourceType: 'activity_solve',
          pointsDelta: 120,
          reason: 'Evaluated activity (accepted): Threat Modeling Report',
          effectiveElapsedMs: 12000,
          createdAt: '2026-11-29T10:01:00Z',
        },
      ],
    };

    const activitiesWorkspace: AdminActivitiesWorkspaceResponse = {
      event: { id: 'evt-1', slug: 'cyber-vault', title: 'Cyber Vault', status: 'live' },
      activities: [],
      taskAssets: [],
      levels: [],
      importBatches: [],
    };

    const rpcMock = setupMockClient((fnName) => {
      if (fnName === 'rpc_admin_list_grading_queue') {
        return Promise.resolve({ data: queueResp, error: null });
      }
      if (fnName === 'rpc_admin_prune_old_submissions') {
        return Promise.resolve({
          data: { deletedActivityEntries: 1, deletedChallengeEntries: 0, teamId: 't-1' },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_evaluate_activity_submission') {
        return Promise.resolve({
          data: { submissionId: 'asub-v2-new', status: 'accepted', awardedScore: 94 },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_get_scoring_ledger') {
        return Promise.resolve({ data: ledgerResp, error: null });
      }
      if (fnName === 'rpc_admin_list_activities') {
        return Promise.resolve({ data: activitiesWorkspace, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const user = userEvent.setup();
    const gradingRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/admin/events/evt-1/grading'],
    });
    const gView = render(<App routerOverride={gradingRouter} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: /Submission Evaluation Queue/i }),
    ).toBeVisible();

    // Verify individual team tiles appear first (submissions are hidden behind team selection)
    const cipherTile = screen.getByRole('button', { name: /Cipher Hawks/i });
    const quantumTile = screen.getByRole('button', { name: /Quantum Owls/i });
    expect(cipherTile).toBeVisible();
    expect(quantumTile).toBeVisible();
    expect(screen.queryByText(/Updated zero-trust mitigation report v2/i)).not.toBeInTheDocument();

    // Click Cipher Hawks tile -> navigates to dedicated team grading section
    await user.click(cipherTile);
    expect(
      await screen.findByRole('heading', { level: 1, name: /Grading · Cipher Hawks/i }),
    ).toBeVisible();
    expect(screen.getByText(/Updated zero-trust mitigation report v2/i)).toBeVisible();
    expect(
      screen.queryByText(/Fresh challenge evaluation entry for Quantum Owls/i),
    ).not.toBeInTheDocument();

    // Delete old superseded entries cleanly
    await user.click(screen.getByRole('button', { name: /Delete Old Entries \(1\)/i }));
    expect(rpcMock).toHaveBeenCalledWith('rpc_admin_prune_old_submissions', {
      p_event_id: 'evt-1',
      p_team_id: 't-1',
    });

    // Return to team tiles and check Quantum Owls tile independently
    await user.click(screen.getByRole('button', { name: /All Team Tiles/i }));
    await user.click(screen.getByRole('button', { name: /Quantum Owls/i }));
    expect(
      await screen.findByRole('heading', { level: 1, name: /Grading · Quantum Owls/i }),
    ).toBeVisible();
    expect(screen.getByText(/Fresh challenge evaluation entry for Quantum Owls/i)).toBeVisible();
    gView.unmount();

    const scoresRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/admin/events/evt-1/scores'],
    });
    render(<App routerOverride={scoresRouter} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: /Team Scores & Audit Ledger/i }),
    ).toBeVisible();
    expect(screen.getByText('120.00 pts')).toBeVisible();
  });
});
