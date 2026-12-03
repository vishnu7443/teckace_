import type { Session, User } from '@supabase/supabase-js';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { createAppRoutes } from '@/app/routesConfig';
import { TransientToast } from '@/components/feedback/TransientToast';
import * as envModule from '@/config/env';
import { ChallengeBuilderEditor } from '@/features/admin/components/ChallengeBuilderEditor';
import { MemeAndAdStudio } from '@/features/activity-engine/components/MemeAndAdStudio';
import { InteractiveSimulationStage } from '@/features/challenge-engine/components/InteractiveSimulationStage';
import { ChallengeHost } from '@/features/challenge-engine';
import { createDefaultSimulationForKind } from '@/config/simulationSpecs';
import { clearSelectedStudentEventId } from '@/features/team/selectedEventStore';
import { DEFAULT_TOAST_DISMISS_MS, useTransientNotice } from '@/hooks';
import * as storageService from '@/services/storage/storageService';
import * as supabaseModule from '@/services/supabase';
import type {
  EventLeaderboardResponse,
  StudentProfileResponse,
  TeamVotingStateResponse,
} from '@/types/campus';

const CAMPUS_USER: User = {
  id: 'u-nisha',
  app_metadata: {},
  user_metadata: { display_name: 'Nisha 22cse' },
  aud: 'authenticated',
  created_at: '2026-11-29T00:00:00Z',
  email: 'nisha.22cse@sritcbe.ac.in',
};

const CAMPUS_SESSION: Session = {
  access_token: 'mock-access',
  refresh_token: 'mock-refresh',
  expires_in: 3600,
  token_type: 'bearer',
  user: CAMPUS_USER,
};

function setupCampusMock(
  rpcImpl: (
    fnName: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: unknown }>,
  sessionOverride: Session | null = CAMPUS_SESSION,
) {
  vi.spyOn(envModule, 'readRuntimeEnv').mockReturnValue({
    ok: true,
    config: { appEnv: 'development', appName: 'TEKACE Event Engine', apiBaseUrl: '/api' },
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
      getSession: vi.fn().mockResolvedValue({ data: { session: sessionOverride }, error: null }),
      getUser: vi
        .fn()
        .mockResolvedValue({ data: { user: sessionOverride?.user ?? null }, error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
      signInWithPassword: vi.fn(),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    rpc: rpcMock,
  } as unknown as supabaseModule.TypedSupabaseClient);
  return rpcMock;
}

describe('Campus Peer Voting, Individual Profile History & Dual Leaderboard UI', () => {
  afterEach(() => {
    clearSelectedStudentEventId();
    vi.restoreAllMocks();
  });

  it('renders centered order-wise peer voting, student profile past-team history, and dual teamwise/individual leaderboard', async () => {
    const votingResp: TeamVotingStateResponse = {
      authorized: true,
      votingOpen: true,
      teamCompleted: true,
      hasSubmissions: true,
      event: {
        id: 'evt-2',
        slug: 'week-2-sprint',
        title: 'Week 2 Systems Sprint',
        status: 'live',
        peerVotingOpen: true,
        minTeamSize: 4,
        maxTeamSize: 5,
      },
      team: {
        id: 'team-k',
        name: 'SRIT Kernel Squad',
        effectiveScore: 100,
        completedAt: '2026-11-29T12:00:00Z',
      },
      members: [
        {
          orderIndex: 1,
          userId: 'u-nisha',
          displayName: 'Nisha 22cse',
          email: 'nisha.22cse@sritcbe.ac.in',
          rollNumber: 'nisha.22cse',
          memberRole: 'captain',
          isSelf: true,
          myVoteRating: null,
          myVoteComment: '',
          peerRatingAvg: 4.5,
          peerMultiplier: 1.15,
          individualScore: 115,
          votesReceivedCount: 2,
          votesCastCount: 0,
        },
        {
          orderIndex: 2,
          userId: 'u-rohan',
          displayName: 'Rohan 22cse',
          email: 'rohan.22cse@sritcbe.ac.in',
          rollNumber: 'rohan.22cse',
          memberRole: 'member',
          isSelf: false,
          myVoteRating: null,
          myVoteComment: '',
          peerRatingAvg: 4.0,
          peerMultiplier: 1.0,
          individualScore: 100,
          votesReceivedCount: 1,
          votesCastCount: 1,
        },
      ],
    };

    const profileResp: StudentProfileResponse = {
      profile: {
        userId: 'u-nisha',
        displayName: 'Nisha 22cse',
        email: 'nisha.22cse@sritcbe.ac.in',
        rollNumber: 'nisha.22cse',
        careerIndividualScore: 215,
        eventsParticipatedCount: 2,
        averagePeerMultiplier: 1.125,
      },
      teamHistory: [
        {
          eventId: 'evt-2',
          eventSlug: 'week-2-sprint',
          eventTitle: 'Week 2 Systems Sprint',
          eventStatus: 'live',
          teamId: 'team-k',
          teamName: 'SRIT Kernel Squad',
          teamStatus: 'active',
          memberRole: 'captain',
          joinedAt: '2026-11-29T10:00:00Z',
          memberCount: 4,
          teamScore: 100,
          peerRatingAvg: 4.5,
          peerMultiplier: 1.15,
          individualScore: 115,
          votesReceivedCount: 2,
          teammates: [
            {
              displayName: 'Rohan 22cse',
              email: 'rohan.22cse@sritcbe.ac.in',
              memberRole: 'member',
            },
          ],
        },
        {
          eventId: 'evt-1',
          eventSlug: 'week-1-vault',
          eventTitle: 'Week 1 Cyber Vault',
          eventStatus: 'closed',
          teamId: 'team-a',
          teamName: 'SRIT Alpha Team',
          teamStatus: 'active',
          memberRole: 'member',
          joinedAt: '2026-11-22T10:00:00Z',
          memberCount: 5,
          teamScore: 95,
          peerRatingAvg: 4.2,
          peerMultiplier: 1.0526,
          individualScore: 100,
          votesReceivedCount: 4,
          teammates: [],
        },
      ],
    };

    const leaderboardResp: EventLeaderboardResponse = {
      authorized: true,
      event: {
        id: 'evt-2',
        slug: 'week-2-sprint',
        title: 'Week 2 Systems Sprint',
        status: 'live',
        minTeamSize: 4,
        maxTeamSize: 5,
        peerVotingOpen: true,
      },
      teamStandings: [
        {
          rank: 1,
          teamId: 'team-k',
          teamName: 'SRIT Kernel Squad',
          teamStatus: 'active',
          memberCount: 4,
          effectiveScore: 100,
          solvedCount: 2,
          levelsCompletedCount: 1,
          completedAt: null,
          lastScoringElapsedMs: 12000,
        },
      ],
      individualStandings: [
        {
          rank: 1,
          userId: 'u-nisha',
          displayName: 'Nisha 22cse',
          email: 'nisha.22cse@sritcbe.ac.in',
          rollNumber: 'nisha.22cse',
          teamId: 'team-k',
          teamName: 'SRIT Kernel Squad',
          teamScore: 100,
          peerRatingAvg: 4.5,
          peerMultiplier: 1.15,
          individualScore: 115,
          careerIndividualScore: 215,
          votesReceivedCount: 2,
        },
      ],
    };

    const rpcMock = setupCampusMock((fnName) => {
      if (fnName === 'rpc_get_team_voting_state') {
        return Promise.resolve({ data: votingResp, error: null });
      }
      if (fnName === 'rpc_submit_peer_votes') {
        return Promise.resolve({ data: votingResp, error: null });
      }
      if (fnName === 'rpc_get_student_profile') {
        return Promise.resolve({ data: profileResp, error: null });
      }
      if (fnName === 'rpc_get_event_leaderboard') {
        return Promise.resolve({ data: leaderboardResp, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const user = userEvent.setup();

    // 1) Centered order-wise peer voting
    const voteRouter = createMemoryRouter(createAppRoutes(), { initialEntries: ['/team/voting'] });
    const vView = render(<App routerOverride={voteRouter} />);
    expect(await screen.findByText(/Order-Wise Team Contribution Voting/i)).toBeVisible();
    expect(screen.getByText('#1')).toBeVisible();
    expect(screen.getByText('#2')).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: /Submit Peer Votes & Save Individual Scores/i }),
    );
    expect(rpcMock).toHaveBeenCalledWith(
      'rpc_submit_peer_votes',
      expect.objectContaining({ p_event_id: 'evt-2' }),
    );
    const savedBtn = await screen.findByRole('button', { name: /Peer Votes Submitted & Saved/i });
    expect(savedBtn).toBeDisabled();
    vView.unmount();

    // 2) Student Profile & Past Teams History
    const profRouter = createMemoryRouter(createAppRoutes(), { initialEntries: ['/team/profile'] });
    const pView = render(<App routerOverride={profRouter} />);
    expect(await screen.findByText('215.00 pts')).toBeVisible();
    expect(screen.getByText('SRIT Kernel Squad')).toBeVisible();
    expect(screen.getByText('SRIT Alpha Team')).toBeVisible();
    pView.unmount();

    // 3) Dual Dynamic Dashboard: Teamwise <-> Individual-Wise toggle
    const lbRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/events/week-2-sprint/leaderboard'],
    });
    render(<App routerOverride={lbRouter} />);
    expect(await screen.findByText('SRIT Kernel Squad')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Individual-Wise Dashboard/i }));
    expect(await screen.findByText('nisha.22cse@sritcbe.ac.in')).toBeVisible();
    expect(screen.getByText('115.00 pts')).toBeVisible();
  });

  it('shows Enter Team Join Code first for newly logged-in students and limits team creation to Team Leader toggle', async () => {
    const rpcMock = setupCampusMock((fnName) => {
      if (fnName === 'rpc_resolve_team_portal_context') {
        return Promise.resolve({
          data: {
            resolutionStatus: 'no_team_membership',
            serverNow: '2026-11-30T10:00:00Z',
            profile: {
              userId: 'u-nisha',
              displayName: 'Nisha 22cse',
              email: 'nisha.22cse@sritcbe.ac.in',
            },
            registrations: [],
            activeContext: null,
            statusDetail: null,
          },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_list_manageable_events') {
        return Promise.resolve({ data: { authorized: false, events: [] }, error: null });
      }
      if (fnName === 'rpc_list_public_events') {
        return Promise.resolve({
          data: {
            events: [
              {
                id: 'evt-4',
                slug: 'week-4-hack',
                title: 'Week 4 Coding Jam',
                description: 'Build fast',
                eventType: 'coding_contest',
                status: 'live',
                leaderboardVisibility: 'public',
                minTeamSize: 4,
                maxTeamSize: 5,
                peerVotingOpen: true,
                scheduledStartAt: null,
                scheduledEndAt: null,
                organizationName: 'SRIT CSE',
                teamCount: 1,
                myTeamId: null,
                myTeamName: null,
              },
            ],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_join_team_by_code') {
        return Promise.resolve({
          data: {
            joined: true,
            eventId: 'evt-4',
            eventSlug: 'week-4-hack',
            eventTitle: 'Week 4 Coding Jam',
            teamId: 'team-pioneers',
            teamName: 'SRIT Pioneers',
            memberCount: 2,
            minTeamSize: 4,
            maxTeamSize: 5,
          },
          error: null,
        });
      }
      if (fnName === 'rpc_create_team_with_join_code') {
        return Promise.resolve({
          data: {
            eventId: 'evt-4',
            teamId: 'team-pioneers',
            teamName: 'SRIT Pioneers',
            joinCode: 'K8M3P9R2',
            minTeamSize: 4,
            maxTeamSize: 5,
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const user = userEvent.setup();
    const dashRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/dashboard'],
    });
    render(<App routerOverride={dashRouter} />);

    // First screen for unassigned student asks strictly for Team Join Code
    expect(
      await screen.findByRole('heading', { level: 1, name: /Enter Team Join Code/i }),
    ).toBeVisible();
    expect(screen.queryByLabelText(/New Team Name/i)).toBeNull();

    const codeInput = screen.getByRole('textbox', { name: /Team Join Code/i });
    await user.click(codeInput);
    await user.paste('K8M3P9R2');
    await user.click(screen.getByRole('button', { name: /Join Team with Code/i }));
    expect(rpcMock).toHaveBeenCalledWith('rpc_join_team_by_code', {
      p_join_code: 'K8M3P9R2',
      p_event_id: null,
    });

    // Team Leader toggle reveals team creation and calls rpc_create_team_with_join_code
    await user.click(
      screen.getByRole('button', {
        name: /Team Leader Only: Create a new team & get shareable code/i,
      }),
    );
    const nameInput = await screen.findByLabelText(/New Team Name/i);
    await user.click(nameInput);
    await user.paste('SRIT Pioneers');
    await user.click(screen.getByRole('button', { name: /Create Team & Generate Share Code/i }));
    expect(rpcMock).toHaveBeenCalledWith('rpc_create_team_with_join_code', {
      p_event_slug: 'week-4-hack',
      p_team_name: 'SRIT Pioneers',
    });
  });

  it('redirects admin sessions off student /team/activities straight to isolated /admin shell without student tabs', async () => {
    const adminUser: User = {
      id: '22222222-2222-4222-8222-222222222222',
      app_metadata: { is_admin: true, portal_role: 'admin' },
      user_metadata: { display_name: 'Event Organizer' },
      aud: 'authenticated',
      created_at: '2026-11-29T00:00:00Z',
      email: 'admin@tekace.test',
    };
    const adminSession: Session = {
      access_token: 'mock-admin-token',
      refresh_token: 'mock-admin-refresh',
      expires_in: 3600,
      token_type: 'bearer',
      user: adminUser,
    };

    vi.spyOn(envModule, 'readRuntimeEnv').mockReturnValue({
      ok: true,
      config: { appEnv: 'development', appName: 'TEKACE Event Engine', apiBaseUrl: '/api' },
    });
    vi.spyOn(supabaseModule, 'inspectSupabaseBoundary').mockReturnValue({
      configured: true,
      appEnv: 'development',
      supabaseHost: 'PostgreSQL API (/api)',
      apiBaseUrl: '/api',
      issues: [],
    });
    vi.spyOn(supabaseModule, 'getSupabaseClient').mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: adminSession }, error: null }),
        getUser: vi.fn().mockResolvedValue({ data: { user: adminUser }, error: null }),
        signOut: vi.fn().mockResolvedValue({ error: null }),
        signInWithPassword: vi.fn(),
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      },
      rpc: vi.fn((fnName: string) => {
        if (fnName === 'rpc_admin_list_manageable_events') {
          return Promise.resolve({
            data: {
              authorized: true,
              events: [
                {
                  id: 'evt-closed',
                  slug: 'srit-logic-sprint',
                  title: 'SRIT Logic & Code Sprint',
                  status: 'closed',
                  eventType: 'escape_room',
                  progressionMode: 'linear',
                  organizationName: 'TEKACE',
                  levelCount: 2,
                  challengeCount: 4,
                },
              ],
            },
            error: null,
          });
        }
        if (fnName === 'rpc_admin_create_or_update_event') {
          return Promise.resolve({
            data: {
              id: 'evt-closed',
              slug: 'srit-logic-sprint',
              title: 'SRIT Logic & Code Sprint',
            },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      }),
    });

    const user = userEvent.setup();
    const adminRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/activities'],
    });
    render(<App routerOverride={adminRouter} />);

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: /Admin Console & Challenge Studio/i },
        { timeout: 5000 },
      ),
    ).toBeVisible();
    // Isolated Admin shell must not render Student navigation tabs
    expect(screen.queryByRole('link', { name: 'Peer Voting' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Activities' })).toBeNull();
    expect(screen.getByRole('button', { name: /Sign Out Admin/i })).toBeVisible();

    // Closed event exposes instant Reopen & Go Live button without deleting records
    const reopenBtn = screen.getByRole('button', { name: /Reopen & Go Live/i });
    await user.click(reopenBtn);
    expect(await screen.findByText(/is now LIVE!/i)).toBeVisible();
  });

  it('shows tiled event completion marks summary on final level and redirects cleanly to /team/dashboard without toast jargon', async () => {
    const rpcMock = setupCampusMock((fnName) => {
      if (fnName === 'rpc_get_team_level_detail') {
        return Promise.resolve({
          data: {
            authorized: true,
            levelStatus: 'completed',
            serverNow: '2026-11-30T10:00:00Z',
            team: {
              id: 't-phoenix',
              name: 'SRIT Phoenix',
              status: 'active',
              memberRole: 'captain',
            },
            event: {
              id: 'evt-sprint',
              slug: 'srit-logic-sprint',
              title: 'SRIT Logic & Code Sprint',
              status: 'live',
              timerMode: 'global_window',
              progressionMode: 'linear',
              remainingMs: null,
            },
            level: {
              id: 'lvl-2',
              eventId: 'evt-sprint',
              sortOrder: 2,
              code: 'L2',
              title: 'Algorithm Escape Vault',
              description: 'Final room',
              storyNarrative: null,
              lockStatus: 'completed',
              unlockPolicy: 'previous_level_completed',
              unlockExplanation: 'Completed',
              completionRule: 'all_required',
              requiredSolveCount: null,
              timeLimitSeconds: null,
              unlockedAt: '2026-11-30T09:50:00Z',
              completedAt: '2026-11-30T10:00:00Z',
            },
            challenges: [],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_get_team_levels') {
        return Promise.resolve({
          data: {
            authorized: true,
            errorCode: null,
            reason: null,
            serverNow: '2026-11-30T10:00:00Z',
            team: {
              id: 't-phoenix',
              name: 'SRIT Phoenix',
              status: 'active',
              memberRole: 'captain',
            },
            event: {
              id: 'evt-sprint',
              slug: 'srit-logic-sprint',
              title: 'SRIT Logic & Code Sprint',
              status: 'live',
              timerMode: 'global_window',
              progressionMode: 'linear',
              remainingMs: null,
            },
            levels: [
              {
                id: 'lvl-1',
                eventId: 'evt-sprint',
                sortOrder: 1,
                code: 'L1',
                title: 'Firewall Gate',
                description: '',
                storyNarrative: null,
                lockStatus: 'completed',
                unlockPolicy: 'immediate',
                unlockExplanation: 'Completed',
                completionRule: 'all_required',
                requiredSolveCount: null,
                timeLimitSeconds: null,
                unlockedAt: null,
                completedAt: '2026-11-30T09:55:00Z',
                challengeCount: 3,
                solvedCount: 3,
                totalPointsAvailable: 300,
              },
              {
                id: 'lvl-2',
                eventId: 'evt-sprint',
                sortOrder: 2,
                code: 'L2',
                title: 'Algorithm Escape Vault',
                description: 'Final room',
                storyNarrative: null,
                lockStatus: 'completed',
                unlockPolicy: 'previous_level_completed',
                unlockExplanation: 'Completed',
                completionRule: 'all_required',
                requiredSolveCount: null,
                timeLimitSeconds: null,
                unlockedAt: '2026-11-30T09:50:00Z',
                completedAt: '2026-11-30T10:00:00Z',
                challengeCount: 1,
                solvedCount: 1,
                totalPointsAvailable: 100,
              },
            ],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_get_team_activities') {
        return Promise.resolve({
          data: {
            authorized: true,
            errorCode: null,
            reason: null,
            serverNow: '2026-11-30T10:00:00Z',
            team: {
              id: 't-phoenix',
              name: 'SRIT Phoenix',
              status: 'active',
              memberRole: 'captain',
            },
            event: {
              id: 'evt-sprint',
              slug: 'srit-logic-sprint',
              title: 'SRIT Logic & Code Sprint',
              status: 'live',
              timerMode: 'global_window',
              remainingMs: null,
            },
            scoreSnapshot: {
              effectiveScore: 400,
              rawLedgerSum: 400,
              solvedCount: 4,
              levelsCompletedCount: 2,
            },
            activities: [],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_get_team_submissions_overview') {
        return Promise.resolve({
          data: { authorized: true, eventId: 'evt-sprint', teamId: 't-phoenix', submissions: [] },
          error: null,
        });
      }
      if (fnName === 'rpc_resolve_team_portal_context') {
        return Promise.resolve({
          data: {
            resolutionStatus: 'eligible',
            serverNow: '2026-11-30T10:00:00Z',
            profile: {
              userId: 'u-nisha',
              displayName: 'Nisha 22cse',
              email: 'nisha.22cse@sritcbe.ac.in',
            },
            registrations: [
              {
                eventId: 'evt-sprint',
                eventSlug: 'srit-logic-sprint',
                eventTitle: 'SRIT Logic & Code Sprint',
                eventStatus: 'live',
                organizationName: 'SRIT',
                teamId: 't-phoenix',
                teamName: 'SRIT Phoenix',
                teamStatus: 'active',
                memberRole: 'captain',
              },
            ],
            statusDetail: null,
            activeContext: {
              team: {
                id: 't-phoenix',
                name: 'SRIT Phoenix',
                status: 'active',
                memberRole: 'captain',
                joinedAt: '2026-11-30T09:00:00Z',
              },
              event: {
                id: 'evt-sprint',
                slug: 'srit-logic-sprint',
                title: 'SRIT Logic & Code Sprint',
                organizationName: 'SRIT',
                eventType: 'mixed',
                status: 'live',
                timerMode: 'global_window',
                scheduledStartAt: null,
                scheduledEndAt: null,
                teamDurationSeconds: null,
              },
              metrics: {
                availableLevelsCount: 2,
                completedLevelsCount: 2,
                progressPct: 100,
                totalEarnedPoints: 400,
                remainingMs: null,
              },
              announcements: [],
            },
          },
          error: null,
        });
      }
      if (fnName === 'rpc_complete_team_event') {
        return Promise.resolve({ data: { completed: true }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const user = userEvent.setup();
    const router = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/level/lvl-2'],
    });
    render(<App routerOverride={router} />);

    expect(await screen.findByText(/All Event Levels Completed!/i)).toBeVisible();
    expect(screen.getByText(/400\.00 pts/i)).toBeVisible();
    expect(screen.getByRole('link', { name: /View Live Leaderboard/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /Proceed to Peer Voting/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /Review Challenges & Answers/i })).toBeVisible();
    expect(screen.queryByText(/toast/i)).not.toBeInTheDocument();

    // Must remain on the dedicated completion page rather than abruptly redirecting away
    expect(router.state.location.pathname).toBe('/team/level/lvl-2');

    // Toggle into review mode and back to completion summary cleanly
    await user.click(screen.getByRole('button', { name: /Review Challenges & Answers/i }));
    expect(await screen.findByText(/Inspecting answers in read-only review mode/i)).toBeVisible();
    await user.click(screen.getByRole('button', { name: /View Completion Summary/i }));
    expect(await screen.findByText(/All Event Levels Completed!/i)).toBeVisible();

    await user.click(screen.getByRole('button', { name: /Back to Team Dashboard/i }));
    expect(rpcMock).toHaveBeenCalledWith('rpc_complete_team_event', { p_event_id: 'evt-sprint' });

    expect(await screen.findByText(/SRIT Logic & Code Sprint — Marks Summary/i)).toBeVisible();
    expect(screen.getAllByText(/400\.00 pts/i).length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByRole('link', { name: /Open Peer Voting/i }).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('renders admin Score Ledger as tiled team marks cards, reveals adjustment/ledger only when clicked, and signs out admin to main page', async () => {
    setupCampusMock((fnName) => {
      if (fnName === 'rpc_admin_get_scoring_ledger') {
        return Promise.resolve({
          data: {
            teams: [
              {
                teamId: 'team-codex',
                teamName: 'Codex',
                teamStatus: 'active',
                rawLedgerSum: 400,
                effectiveScore: 400,
                solvedCount: 4,
                levelsCompletedCount: 2,
                hintsUsedCount: 0,
                wrongAttemptsCount: 0,
              },
            ],
            scoreEvents: [
              {
                id: 'se-1',
                teamId: 'team-codex',
                teamName: 'Codex',
                sourceType: 'challenge_solve',
                pointsDelta: 100,
                reason: 'Challenge correct: Packet Parity Math',
                effectiveElapsedMs: 12000,
                createdAt: '2026-11-30T13:26:00Z',
              },
            ],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_get_event_overview') {
        return Promise.resolve({
          data: {
            event: {
              id: 'evt-sprint',
              slug: 'srit-logic-sprint',
              title: 'SRIT Logic & Code Sprint',
              description: 'Campus event',
              status: 'live',
              leaderboardVisibility: 'public',
              minTeamSize: 2,
              maxTeamSize: 5,
              peerVotingOpen: true,
            },
            teams: [
              {
                teamId: 'team-codex',
                teamName: 'Codex',
                status: 'active',
                memberCount: 2,
                effectiveScore: 400,
                completedAt: '2026-11-30T13:27:00Z',
                votesCastCount: 2,
              },
            ],
            campusRoster: [],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_get_event_leaderboard') {
        return Promise.resolve({
          data: {
            authorized: true,
            teamStandings: [],
            individualStandings: [
              {
                rank: 1,
                userId: 'u-1',
                displayName: 'Nisha 22cse',
                email: 'nisha@sritcbe.ac.in',
                rollNumber: '22CSE01',
                teamId: 'team-codex',
                teamName: 'Codex',
                teamScore: 400,
                peerRatingAvg: 5,
                peerMultiplier: 1.15,
                individualScore: 460,
                careerIndividualScore: 460,
                votesReceivedCount: 1,
              },
            ],
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const user = userEvent.setup();
    const router = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/admin/events/evt-sprint/scores'],
    });
    render(<App routerOverride={router} />);

    expect(await screen.findByText('Team Marks Directory')).toBeVisible();
    expect(screen.getByText('400.00 pts')).toBeVisible();
    expect(screen.queryByText(/Audited Manual Score Adjustment/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Score Activity Ledger/i)).not.toBeInTheDocument();

    expect(await screen.findByText(/Member Individual Marks/i)).toBeVisible();
    expect(screen.getByText('Nisha 22cse')).toBeVisible();
    expect(screen.getByText(/460\.00 pts/i)).toBeVisible();

    await user.click(screen.getByRole('button', { name: /View Details & Adjust Marks/i }));
    expect(
      await screen.findByText(/Audited Manual Score Adjustment \(Event Admin\)/i),
    ).toBeVisible();
    expect(screen.getByText(/Codex · Score Activity Ledger/i)).toBeVisible();
    expect(screen.queryByText(/`event_admin`/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Sign Out Admin/i }));
    expect(
      await screen.findByRole('heading', { level: 1, name: /TEKACE Event Engine/i }),
    ).toBeVisible();
    expect(screen.getByText(/You have been signed out securely/i)).toBeVisible();
  });

  it('lets a student who finished an event join a new team for the next event using the same Join-by-Code / Leader flow', async () => {
    let enrolledNext = false;
    const rpcMock = setupCampusMock((fnName, args) => {
      if (fnName === 'rpc_resolve_team_portal_context') {
        const requestedEventId = args?.p_event_id as string | null | undefined;
        const activeIsNext =
          enrolledNext && (requestedEventId === 'evt-week2' || !requestedEventId);
        return Promise.resolve({
          data: {
            resolutionStatus: 'eligible',
            serverNow: '2026-11-30T14:00:00Z',
            profile: {
              userId: 'u-nisha',
              displayName: 'Nisha 22cse',
              email: 'nisha.22cse@sritcbe.ac.in',
            },
            registrations: [
              {
                eventId: 'evt-week1',
                eventSlug: 'week-1-sprint',
                eventTitle: 'Week 1 Sprint',
                eventStatus: 'closed',
                organizationName: 'SRIT CSE',
                teamId: 'team-codex',
                teamName: 'Codex',
                teamStatus: 'active',
                memberRole: 'captain',
              },
              ...(enrolledNext
                ? [
                    {
                      eventId: 'evt-week2',
                      eventSlug: 'week-2-sprint',
                      eventTitle: 'Week 2 Coding Sprint',
                      eventStatus: 'live',
                      organizationName: 'SRIT CSE',
                      teamId: 'team-quantum-next',
                      teamName: 'SRIT Quantum Next',
                      teamStatus: 'active',
                      memberRole: 'member',
                    },
                  ]
                : []),
            ],
            statusDetail: null,
            activeContext: activeIsNext
              ? {
                  team: {
                    id: 'team-quantum-next',
                    name: 'SRIT Quantum Next',
                    status: 'active',
                    memberRole: 'member',
                    joinedAt: '2026-11-30T14:01:00Z',
                    startedAt: '2026-11-30T14:01:00Z',
                  },
                  event: {
                    id: 'evt-week2',
                    slug: 'week-2-sprint',
                    title: 'Week 2 Coding Sprint',
                    status: 'live',
                    organizationName: 'SRIT CSE',
                    eventType: 'escape_room',
                    timerMode: 'global_window',
                    scheduledStartAt: null,
                    scheduledEndAt: null,
                    teamDurationSeconds: null,
                  },
                  metrics: {
                    availableLevelsCount: 2,
                    completedLevelsCount: 0,
                    progressPct: 0,
                    totalEarnedPoints: 0,
                    remainingMs: 3600000,
                  },
                  announcements: [],
                }
              : {
                  team: {
                    id: 'team-codex',
                    name: 'Codex',
                    status: 'active',
                    memberRole: 'captain',
                    joinedAt: '2026-11-29T10:00:00Z',
                    startedAt: '2026-11-29T10:00:00Z',
                  },
                  event: {
                    id: 'evt-week1',
                    slug: 'week-1-sprint',
                    title: 'Week 1 Sprint',
                    status: 'closed',
                    organizationName: 'SRIT CSE',
                    eventType: 'escape_room',
                    timerMode: 'global_window',
                    scheduledStartAt: null,
                    scheduledEndAt: null,
                    teamDurationSeconds: null,
                  },
                  metrics: {
                    availableLevelsCount: 2,
                    completedLevelsCount: 2,
                    progressPct: 100,
                    totalEarnedPoints: 400,
                    remainingMs: null,
                  },
                  announcements: [],
                },
          },
          error: null,
        });
      }
      if (fnName === 'rpc_list_public_events') {
        return Promise.resolve({
          data: {
            events: [
              {
                id: 'evt-week2',
                slug: 'week-2-sprint',
                title: 'Week 2 Coding Sprint',
                description: 'Next week competition',
                eventType: 'escape_room',
                status: 'live',
                leaderboardVisibility: 'public',
                minTeamSize: 4,
                maxTeamSize: 5,
                peerVotingOpen: false,
                scheduledStartAt: null,
                scheduledEndAt: null,
                organizationName: 'SRIT CSE',
                teamCount: 1,
                myTeamId: enrolledNext ? 'team-quantum-next' : null,
                myTeamName: enrolledNext ? 'SRIT Quantum Next' : null,
              },
            ],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_join_team_by_code') {
        enrolledNext = true;
        return Promise.resolve({
          data: {
            joined: true,
            eventId: 'evt-week2',
            eventSlug: 'week-2-sprint',
            eventTitle: 'Week 2 Coding Sprint',
            teamId: 'team-quantum-next',
            teamName: 'SRIT Quantum Next',
            memberCount: 2,
            minTeamSize: 4,
            maxTeamSize: 5,
          },
          error: null,
        });
      }
      if (fnName === 'rpc_get_my_team_invite_info') {
        return Promise.resolve({
          data: { authorized: true, isCaptain: false, members: [] },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const user = userEvent.setup();
    const router = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/dashboard'],
    });
    render(<App routerOverride={router} />);

    // Completed Week 1 event displays marks summary AND offers Join Next Event Team
    expect(await screen.findByRole('heading', { level: 1, name: 'Codex' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Join Next Event Team/i }));

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: /Join or Create Team for Next Event/i,
      }),
    ).toBeVisible();

    const codeInput = screen.getByRole('textbox', { name: /Team Join Code/i });
    await user.click(codeInput);
    await user.paste('W2NEXT88');
    await user.click(screen.getByRole('button', { name: /Join Team with Code/i }));

    expect(rpcMock).toHaveBeenCalledWith('rpc_join_team_by_code', {
      p_join_code: 'W2NEXT88',
      p_event_id: null,
    });

    // Switches cleanly straight into Week 2's newly joined squad
    expect(
      await screen.findByRole('heading', { level: 1, name: 'SRIT Quantum Next' }),
    ).toBeVisible();
    expect(
      screen.getByText(/Joined team SRIT Quantum Next for Week 2 Coding Sprint/i),
    ).toBeVisible();
  });

  it('never exposes pre-filled admin credentials, Fill Fixed buttons, or student-header admin shortcuts', async () => {
    setupCampusMock(() => Promise.resolve({ data: null, error: null }));

    const publicRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/events'],
    });
    const navView = render(<App routerOverride={publicRouter} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: /Events Directory/i }),
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: /Admin Portal/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Admin Login/i })).not.toBeInTheDocument();
    navView.unmount();

    vi.restoreAllMocks();
    setupCampusMock(() => Promise.resolve({ data: null, error: null }), null);

    const adminLoginRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/admin/login'],
    });
    render(<App routerOverride={adminLoginRouter} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: /Admin Portal Sign In/i }),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: /Fill Fixed/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/TekaceAdmin!2026/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/admin@tekace\.test/i)).not.toBeInTheDocument();

    const adminEmailInput = screen.getByLabelText(/Admin Email/i);
    const adminPasswordInput = screen.getByLabelText(/Admin Password/i);
    expect(adminEmailInput).toHaveValue('');
    expect(adminPasswordInput).toHaveValue('');
    const logos = screen.getAllByAltText('TEKACE Association');
    expect(logos.length).toBeGreaterThanOrEqual(1);
    expect(logos[0]).toHaveAttribute('src', '/tekace-logo.jpeg');
  });

  it('supports fast admin quick-edit, filter tabs, and on-the-spot 2-click Delete Event cleanly even down to 0 events', async () => {
    let deleted = false;
    let currentTitle = 'Temp Sprint Event';
    const adminUser: User = {
      id: '22222222-2222-4222-8222-222222222222',
      app_metadata: { is_admin: true, portal_role: 'admin' },
      user_metadata: { display_name: 'Event Organizer' },
      aud: 'authenticated',
      created_at: '2026-11-29T00:00:00Z',
      email: 'organizer@institution.edu',
    };
    const adminSession: Session = {
      access_token: 'mock-admin',
      refresh_token: 'mock-admin',
      expires_in: 3600,
      token_type: 'bearer',
      user: adminUser,
    };

    const rpcMock = setupCampusMock((fnName, args) => {
      if (fnName === 'rpc_admin_list_manageable_events') {
        return Promise.resolve({
          data: {
            authorized: true,
            events: deleted
              ? []
              : [
                  {
                    id: 'evt-quick-1',
                    slug: 'temp-sprint',
                    title: currentTitle,
                    status: 'live',
                    eventType: 'escape_room',
                    progressionMode: 'linear',
                    organizationName: 'TEKACE',
                    minTeamSize: 4,
                    maxTeamSize: 5,
                    peerVotingOpen: false,
                    teamCount: 1,
                    levelCount: 1,
                    challengeCount: 2,
                  },
                ],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_create_or_update_event') {
        const patch = args?.p_event_data as { title?: string } | undefined;
        if (patch?.title) {
          currentTitle = patch.title;
        }
        return Promise.resolve({
          data: { id: 'evt-quick-1', slug: 'temp-sprint', title: currentTitle },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_delete_event') {
        deleted = true;
        return Promise.resolve({
          data: {
            deleted: true,
            eventId: 'evt-quick-1',
            title: currentTitle,
            slug: 'temp-sprint',
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    }, adminSession);

    const user = userEvent.setup();
    const router = createMemoryRouter(createAppRoutes(), { initialEntries: ['/admin'] });
    render(<App routerOverride={router} />);

    expect(await screen.findByText('Temp Sprint Event')).toBeVisible();
    expect(screen.getByRole('searchbox', { name: /Filter events/i })).toBeVisible();

    // Quick inline Edit
    await user.click(screen.getByRole('button', { name: /^Edit$/i }));
    const editTitleInput = await screen.findByLabelText(/Edit event title/i);
    await user.clear(editTitleInput);
    await user.type(editTitleInput, 'Renamed Quick Sprint');
    await user.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(await screen.findByText('Renamed Quick Sprint')).toBeVisible();

    // Fast 2-click Delete Event on the spot -> shows empty create prompt, never locks admin out
    await user.click(screen.getByRole('button', { name: /^Delete$/i }));
    await user.click(screen.getByRole('button', { name: /Confirm Delete\?/i }));
    expect(rpcMock).toHaveBeenCalledWith('rpc_admin_delete_event', {
      p_event_id: 'evt-quick-1',
    });
    expect(await screen.findByText(/No Events Created Yet/i)).toBeVisible();
    expect(screen.getByText(/Deleted event "Renamed Quick Sprint" cleanly\./i)).toBeVisible();
  });

  it('auto-dismisses transient delete/action toasts after 5 seconds without a page refresh', async () => {
    expect(DEFAULT_TOAST_DISMISS_MS).toBe(5000);

    function ToastHarness() {
      const [notice, setNotice] = useTransientNotice<string>();
      return (
        <div>
          <button
            type="button"
            onClick={() => {
              setNotice('Deleted event "Campus Cyber Vault Demo" cleanly.');
            }}
          >
            Trigger Toast
          </button>
          {notice ? (
            <TransientToast
              message={notice}
              onDismiss={() => {
                setNotice(null);
              }}
            />
          ) : null}
        </div>
      );
    }

    vi.useFakeTimers();
    try {
      const hView = render(<ToastHarness />);
      fireEvent.click(screen.getByRole('button', { name: /Trigger Toast/i }));
      expect(screen.getByText(/Deleted event "Campus Cyber Vault Demo" cleanly\./i)).toBeVisible();

      act(() => {
        vi.advanceTimersByTime(4900);
      });
      expect(screen.getByText(/Deleted event "Campus Cyber Vault Demo" cleanly\./i)).toBeVisible();

      // Re-trigger resets the 5s window cleanly even for the same message
      fireEvent.click(screen.getByRole('button', { name: /Trigger Toast/i }));
      act(() => {
        vi.advanceTimersByTime(4900);
      });
      expect(screen.getByText(/Deleted event "Campus Cyber Vault Demo" cleanly\./i)).toBeVisible();

      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(
        screen.queryByText(/Deleted event "Campus Cyber Vault Demo" cleanly\./i),
      ).not.toBeInTheDocument();

      // Manual early dismiss also clears cleanly
      fireEvent.click(screen.getByRole('button', { name: /Trigger Toast/i }));
      fireEvent.click(screen.getByRole('button', { name: /Dismiss notification/i }));
      expect(
        screen.queryByText(/Deleted event "Campus Cyber Vault Demo" cleanly\./i),
      ).not.toBeInTheDocument();
      hView.unmount();

      // AdminDashboardPage deleted event toast also disappears automatically after 5s
      vi.useRealTimers();
      let deleted = false;
      const adminUser: User = {
        id: 'u-admin-toast',
        app_metadata: {},
        user_metadata: { display_name: 'Organizer' },
        aud: 'authenticated',
        created_at: '2026-11-29T00:00:00Z',
        email: 'organizer@institution.edu',
      };
      const adminSession: Session = {
        access_token: 'mock-admin',
        refresh_token: 'mock-admin',
        expires_in: 3600,
        token_type: 'bearer',
        user: adminUser,
      };
      setupCampusMock((fnName) => {
        if (fnName === 'rpc_admin_list_manageable_events') {
          return Promise.resolve({
            data: {
              authorized: true,
              events: deleted
                ? []
                : [
                    {
                      id: 'evt-toast-1',
                      slug: 'vault-demo',
                      title: 'Campus Cyber Vault Demo',
                      status: 'live',
                      eventType: 'escape_room',
                      progressionMode: 'linear',
                      organizationName: 'TEKACE',
                      minTeamSize: 4,
                      maxTeamSize: 5,
                      peerVotingOpen: false,
                      teamCount: 0,
                      levelCount: 1,
                      challengeCount: 1,
                    },
                  ],
            },
            error: null,
          });
        }
        if (fnName === 'rpc_admin_delete_event') {
          deleted = true;
          return Promise.resolve({
            data: {
              deleted: true,
              eventId: 'evt-toast-1',
              title: 'Campus Cyber Vault Demo',
              slug: 'vault-demo',
            },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      }, adminSession);

      const user = userEvent.setup();
      const router = createMemoryRouter(createAppRoutes(), { initialEntries: ['/admin'] });
      render(<App routerOverride={router} />);

      expect(await screen.findByText('Campus Cyber Vault Demo')).toBeVisible();
      await user.click(screen.getByRole('button', { name: /^Delete$/i }));

      // Switch to fake timers right before confirming deletion so setTimeout(5000) is controlled
      vi.useFakeTimers();
      fireEvent.click(screen.getByRole('button', { name: /Confirm Delete\?/i }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });

      expect(screen.getByText(/Deleted event "Campus Cyber Vault Demo" cleanly\./i)).toBeVisible();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(4800);
      });
      expect(screen.getByText(/Deleted event "Campus Cyber Vault Demo" cleanly\./i)).toBeVisible();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(
        screen.queryByText(/Deleted event "Campus Cyber Vault Demo" cleanly\./i),
      ).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports creating all 13 competition formats with starter auto-eval seeding and renders offline visual puzzles', async () => {
    let createdEvt = false;
    const adminUser: User = {
      id: 'u-admin-fmt',
      app_metadata: {},
      user_metadata: { display_name: 'Organizer' },
      aud: 'authenticated',
      created_at: '2026-11-29T00:00:00Z',
      email: 'organizer@institution.edu',
    };
    const adminSession: Session = {
      access_token: 'mock-admin',
      refresh_token: 'mock-admin',
      expires_in: 3600,
      token_type: 'bearer',
      user: adminUser,
    };

    const rpcMock = setupCampusMock((fnName, args) => {
      if (fnName === 'rpc_admin_list_manageable_events') {
        return Promise.resolve({
          data: {
            authorized: true,
            events: createdEvt
              ? [
                  {
                    id: 'evt-logo-1',
                    slug: 'guess-the-logo-it-1',
                    title: 'Guess the Tech Logo',
                    status: 'live',
                    eventType: 'guess_the_logo',
                    progressionMode: 'free',
                    organizationName: 'TEKACE',
                    minTeamSize: 1,
                    maxTeamSize: 4,
                    peerVotingOpen: false,
                    teamCount: 0,
                    levelCount: 1,
                    challengeCount: 3,
                  },
                ]
              : [],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_create_or_update_event') {
        createdEvt = true;
        return Promise.resolve({
          data: {
            id: 'evt-logo-1',
            slug: 'guess-the-logo-it-1',
            title: 'Guess the Tech Logo',
            eventType: (args?.p_event_data as { eventType?: string } | undefined)?.eventType,
          },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_provision_event_template') {
        return Promise.resolve({
          data: {
            eventId: 'evt-logo-1',
            seededLevelsCount: 1,
            seededChallengesCount: 3,
            seededActivitiesCount: 1,
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    }, adminSession);

    const user = userEvent.setup();
    const router = createMemoryRouter(createAppRoutes(), { initialEntries: ['/admin'] });
    const view = render(<App routerOverride={router} />);

    await user.click(await screen.findByRole('button', { name: /New Event/i }, { timeout: 5000 }));
    expect(screen.getByRole('button', { name: /1\. Connection Game/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /The Ghost in the Machine/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /Code Red – 60 Minutes to Survive/i })).toBeVisible();

    await user.click(screen.getByRole('button', { name: /4\. Guess the Logo/i }));
    await user.click(screen.getByRole('button', { name: /Create & Launch/i }));

    const createCall = rpcMock.mock.calls.find(
      (call) => call[0] === 'rpc_admin_create_or_update_event',
    );
    expect(createCall).toBeDefined();
    expect(
      (createCall?.[1] as { p_event_data?: { eventType?: string } } | undefined)?.p_event_data
        ?.eventType,
    ).toBe('guess_the_logo');
    expect(rpcMock).toHaveBeenCalledWith(
      'rpc_admin_provision_event_template',
      expect.objectContaining({ p_event_id: 'evt-logo-1' }),
    );
    expect(await screen.findByText(/^GUESS THE LOGO$/)).toBeVisible();
    view.unmount();

    // Student level detail renders built-in SVG logo & 60s countdown cleanly without external CDN
    const detailRpc = setupCampusMock((fnName) => {
      if (fnName === 'rpc_get_team_level_detail') {
        return Promise.resolve({
          data: {
            authorized: true,
            reason: null,
            serverNow: '2026-11-30T10:00:00Z',
            team: { id: 'team-1', name: 'Codex', status: 'active', memberRole: 'captain' },
            event: {
              id: 'evt-logo-1',
              slug: 'guess-the-logo-it-1',
              title: 'Guess the Tech Logo',
              status: 'live',
              timerMode: 'global_window',
              progressionMode: 'free',
              remainingMs: 120000,
            },
            level: {
              id: 'lvl-1',
              eventId: 'evt-logo-1',
              sortOrder: 1,
              code: 'LOGO-R1',
              title: 'IT & Software Logos',
              description: 'Identify displayed marks',
              storyNarrative: 'Identify every logo.',
              isPublished: true,
              unlockPolicy: 'immediate',
              unlockExplanation: 'Open',
              completionRule: 'all_challenges',
              requiredSolveCount: null,
              timeLimitSeconds: null,
              lockStatus: 'unlocked',
              unlockedAt: '2026-11-30T10:00:00Z',
              completedAt: null,
              solvedCount: 0,
              totalChallengesCount: 1,
            },
            challenges: [
              {
                id: 'chg-logo-1',
                eventId: 'evt-logo-1',
                levelId: 'lvl-1',
                sortOrder: 1,
                title: 'Logo #1 · Container Whale',
                instructions: 'Identify platform',
                promptMarkdown: 'Name this platform',
                codeSnippet: null,
                codeLanguage: null,
                questionType: 'text',
                optionsJson: null,
                evaluationMode: 'auto',
                difficulty: 'introductory',
                isRequired: true,
                advanceOnManualSubmit: false,
                maxPoints: 100,
                attemptLimit: null,
                cooldownSeconds: 0,
                timeLimitSeconds: 60,
                allowResubmitAfterSolve: false,
                challengeConfig: {
                  visualPuzzle: {
                    kind: 'logo_badge',
                    logoKey: 'docker',
                    title: 'Identify Software Logo #1',
                    caption: 'Packs applications into containers',
                  },
                },
                teamState: {
                  attemptsUsed: 0,
                  attemptsRemaining: null,
                  status: 'unattempted',
                  lastSubmittedAt: null,
                  solvedAt: null,
                  cooldownUntil: null,
                  latestSubmission: null,
                },
                hints: [],
              },
            ],
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const playRouter = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/level/lvl-1'],
    });
    render(<App routerOverride={playRouter} />);
    expect(await screen.findByText('Identify Software Logo #1')).toBeVisible();
    expect(screen.getByLabelText('Tech software logo puzzle')).toBeInTheDocument();
    expect(screen.getByText(/60s round/i)).toBeVisible();
    expect(detailRpc).toHaveBeenCalledWith('rpc_get_team_level_detail', { p_level_id: 'lvl-1' });
  });

  it('uploads custom logo assets while creating Guess the Logo events and preserves visualPuzzle in ChallengeBuilderEditor', async () => {
    const adminSession: Session = {
      ...CAMPUS_SESSION,
      user: {
        ...CAMPUS_USER,
        id: 'u-admin-upload',
        email: 'admin@tekace.test',
        user_metadata: { display_name: 'TEKACE Admin', role: 'organizer' },
      },
    };

    const uploadSpy = vi.spyOn(storageService, 'uploadProtectedFile').mockResolvedValue({
      id: '99999999-9999-4999-8999-999999999999',
      bucketKind: 'event_task_assets',
      activityId: null,
      originalFilename: 'company-logo.png',
      verifiedMime: 'image/png',
      fileExtension: 'png',
      byteSize: 128,
    });

    const rpcMock = setupCampusMock((fnName, args) => {
      if (fnName === 'rpc_admin_list_manageable_events') {
        return Promise.resolve({
          data: { authorized: true, organizerRole: 'org_owner', events: [] },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_create_or_update_event') {
        return Promise.resolve({
          data: {
            id: 'evt-upload-logo',
            slug: 'guess-the-logo-it-1',
            title: 'Guess the Tech Logo',
            eventType: (args?.p_event_data as { eventType?: string } | undefined)?.eventType,
          },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_provision_event_template') {
        return Promise.resolve({
          data: {
            eventId: 'evt-upload-logo',
            seededLevelsCount: 1,
            seededChallengesCount: 3,
            seededActivitiesCount: 1,
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    }, adminSession);

    const user = userEvent.setup();
    const router = createMemoryRouter(createAppRoutes(), { initialEntries: ['/admin'] });
    const view = render(<App routerOverride={router} />);

    await user.click(await screen.findByRole('button', { name: /New Event/i }, { timeout: 5000 }));
    await user.click(screen.getByRole('button', { name: /4\. Guess the Logo/i }));

    // Upload a PNG logo directly onto Round #1 during event creation
    const fileInput = screen.getAllByLabelText(/Upload Logo \/ Clue Image/i)[0];
    expect(fileInput).toBeDefined();
    if (!fileInput) {
      throw new Error('Expected logo upload file input');
    }
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'company-logo.png', {
      type: 'image/png',
    });
    await user.upload(fileInput, pngFile);
    expect(await screen.findByText(/1 image\(s\) queued for upload/i)).toBeVisible();

    await user.click(screen.getByRole('button', { name: /Create & Launch/i }));

    expect(uploadSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        bucketKind: 'event_task_assets',
        eventId: 'evt-upload-logo',
      }),
    );

    const provisionCall = rpcMock.mock.calls.find(
      (call) => call[0] === 'rpc_admin_provision_event_template',
    );
    expect(provisionCall).toBeDefined();
    const templateArg = (
      provisionCall?.[1] as
        | {
            p_template?: {
              levels?: Array<{
                challenges?: Array<{
                  questionConfig?: { visualPuzzle?: { assetFileId?: string; imageUrl?: string } };
                }>;
              }>;
            };
          }
        | undefined
    )?.p_template;
    const savedVisual = templateArg?.levels?.[0]?.challenges?.[0]?.questionConfig?.visualPuzzle;
    expect(savedVisual?.assetFileId).toBe('99999999-9999-4999-8999-999999999999');
    expect(savedVisual?.imageUrl).toBeUndefined();
    view.unmount();

    // ChallengeBuilderEditor preserves existing visualPuzzle on save rather than wiping it
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <ChallengeBuilderEditor
        eventId="evt-upload-logo"
        levelId="lvl-1"
        initialChallenge={{
          id: 'chg-docker',
          eventId: 'evt-upload-logo',
          levelId: 'lvl-1',
          sortOrder: 1,
          title: 'Logo #1 · Docker',
          instructions: 'Name this tool',
          promptMarkdown: 'Identify the logo',
          codeSnippet: null,
          codeLanguage: null,
          questionType: 'text',
          optionsJson: null,
          evaluationMode: 'auto',
          difficulty: 'introductory',
          isRequired: true,
          isPublished: true,
          advanceOnManualSubmit: false,
          maxPoints: 100,
          attemptLimit: null,
          cooldownSeconds: 0,
          timeLimitSeconds: 60,
          allowResubmitAfterSolve: false,
          challengeConfig: {
            placeholder: 'Type logo name...',
            visualPuzzle: {
              kind: 'logo_badge',
              logoKey: 'docker',
              title: 'Identify Software Logo #1',
            },
          },
          validationConfig: { acceptedAnswers: ['Docker'] },
          version: 1,
          hints: [],
        }}
        onSave={onSave}
        onCancel={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Save Challenge/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const savedCall = onSave.mock.calls[0] as
      | [
          { challengeConfig?: { visualPuzzle?: { kind?: string; logoKey?: string } } },
          { acceptedAnswers?: Array<string> },
        ]
      | undefined;
    expect(savedCall?.[0]?.challengeConfig?.visualPuzzle?.kind).toBe('logo_badge');
    expect(savedCall?.[0]?.challengeConfig?.visualPuzzle?.logoKey).toBe('docker');
    expect(savedCall?.[1]?.acceptedAnswers).toEqual(['Docker']);
  });

  it('displays dedicated EventCompletionSuccessView with score and Back to Team Dashboard after finishing the final challenge without auto-redirecting', async () => {
    let chg1Attempted = false;
    let chg1Solved = false;
    let chg2Solved = false;
    let eventCompleted = false;
    const rpcMock = setupCampusMock((fnName, args) => {
      if (fnName === 'rpc_get_team_level_detail') {
        return Promise.resolve({
          data: {
            authorized: true,
            levelStatus: eventCompleted ? 'completed' : 'unlocked',
            serverNow: '2026-12-02T08:00:00Z',
            team: { id: 't-ux', name: 'UX Falcons', status: 'active', memberRole: 'captain' },
            event: {
              id: 'evt-ux',
              slug: 'ux-logo-final',
              title: 'Guess the Tech Logo Final',
              status: 'live',
              timerMode: 'global_window',
              progressionMode: 'linear',
              remainingMs: 300000,
            },
            level: {
              id: 'lvl-ux',
              eventId: 'evt-ux',
              sortOrder: 1,
              code: 'UX-1',
              title: 'Logo Sprint Stage',
              description: 'Final stage',
              storyNarrative: null,
              lockStatus: eventCompleted ? 'completed' : 'unlocked',
              unlockPolicy: 'immediate',
              unlockExplanation: 'Open',
              completionRule: 'all_challenges',
              requiredSolveCount: null,
              timeLimitSeconds: null,
              unlockedAt: '2026-12-02T07:50:00Z',
              completedAt: null,
            },
            challenges: [
              {
                id: 'chg-u1',
                eventId: 'evt-ux',
                levelId: 'lvl-ux',
                sortOrder: 1,
                title: 'Round #1 · Container Whale',
                instructions: 'Enter logo name',
                promptMarkdown: 'Name platform #1',
                codeSnippet: null,
                codeLanguage: null,
                questionType: 'text',
                optionsJson: null,
                evaluationMode: 'auto',
                difficulty: 'introductory',
                isRequired: true,
                advanceOnManualSubmit: false,
                maxPoints: 100,
                attemptLimit: null,
                cooldownSeconds: 0,
                timeLimitSeconds: null,
                allowResubmitAfterSolve: false,
                challengeConfig: { placeholder: 'Logo #1...' },
                teamState: {
                  attemptsUsed: chg1Attempted ? 1 : 0,
                  attemptsRemaining: null,
                  status: chg1Solved ? 'solved' : chg1Attempted ? 'in_progress' : 'unattempted',
                  lastSubmittedAt: null,
                  solvedAt: chg1Solved ? '2026-12-02T07:55:00Z' : null,
                  cooldownUntil: null,
                  latestSubmission: null,
                },
                hints: [],
              },
              {
                id: 'chg-u2',
                eventId: 'evt-ux',
                levelId: 'lvl-ux',
                sortOrder: 2,
                title: 'Round #2 · Dual Python',
                instructions: 'Enter language name',
                promptMarkdown: 'Name platform #2',
                codeSnippet: null,
                codeLanguage: null,
                questionType: 'text',
                optionsJson: null,
                evaluationMode: 'auto',
                difficulty: 'introductory',
                isRequired: true,
                advanceOnManualSubmit: false,
                maxPoints: 100,
                attemptLimit: null,
                cooldownSeconds: 0,
                timeLimitSeconds: null,
                allowResubmitAfterSolve: false,
                challengeConfig: { placeholder: 'Logo #2...' },
                teamState: {
                  attemptsUsed: chg2Solved ? 1 : 0,
                  attemptsRemaining: null,
                  status: chg2Solved ? 'solved' : 'unattempted',
                  lastSubmittedAt: null,
                  solvedAt: chg2Solved ? '2026-12-02T07:56:00Z' : null,
                  cooldownUntil: null,
                  latestSubmission: null,
                },
                hints: [],
              },
            ],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_get_team_levels') {
        return Promise.resolve({
          data: {
            authorized: true,
            errorCode: null,
            reason: null,
            serverNow: '2026-12-02T08:00:00Z',
            team: { id: 't-ux', name: 'UX Falcons', status: 'active', memberRole: 'captain' },
            event: {
              id: 'evt-ux',
              slug: 'ux-logo-final',
              title: 'Guess the Tech Logo Final',
              status: 'live',
              timerMode: 'global_window',
              progressionMode: 'linear',
              remainingMs: 300000,
            },
            levels: [
              {
                id: 'lvl-ux',
                eventId: 'evt-ux',
                sortOrder: 1,
                code: 'UX-1',
                title: 'Logo Sprint Stage',
                description: '',
                storyNarrative: null,
                lockStatus: eventCompleted ? 'completed' : 'unlocked',
                unlockPolicy: 'immediate',
                unlockExplanation: 'Open',
                completionRule: 'all_challenges',
                requiredSolveCount: null,
                timeLimitSeconds: null,
                unlockedAt: null,
                completedAt: null,
                challengeCount: 2,
                solvedCount: (chg1Solved ? 1 : 0) + (chg2Solved ? 1 : 0),
                totalPointsAvailable: 200,
              },
            ],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_get_team_activities') {
        return Promise.resolve({
          data: {
            authorized: true,
            errorCode: null,
            reason: null,
            serverNow: '2026-12-02T08:00:00Z',
            team: { id: 't-ux', name: 'UX Falcons', status: 'active', memberRole: 'captain' },
            event: {
              id: 'evt-ux',
              slug: 'ux-logo-final',
              title: 'Guess the Tech Logo Final',
              status: 'live',
              timerMode: 'global_window',
              remainingMs: 300000,
            },
            scoreSnapshot: {
              effectiveScore: (chg1Solved ? 100 : 0) + (chg2Solved ? 100 : 0),
              rawLedgerSum: (chg1Solved ? 100 : 0) + (chg2Solved ? 100 : 0),
              solvedCount: (chg1Solved ? 1 : 0) + (chg2Solved ? 1 : 0),
              levelsCompletedCount: eventCompleted ? 1 : 0,
            },
            activities: [],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_get_team_submissions_overview') {
        return Promise.resolve({
          data: {
            authorized: true,
            eventId: 'evt-ux',
            teamId: 't-ux',
            reviewUnlocked: eventCompleted,
            submissions: [],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_get_team_review_summary') {
        return Promise.resolve({
          data: eventCompleted
            ? {
                authorized: true,
                reviewUnlocked: true,
                reason: null,
                event: {
                  id: 'evt-ux',
                  slug: 'ux-logo-final',
                  title: 'Guess the Tech Logo Final',
                  eventType: 'guess_the_logo',
                },
                team: { id: 't-ux', name: 'UX Falcons' },
                summary: {
                  totalEarnedPoints: 100,
                  totalMaxPoints: 200,
                  correctCount: 1,
                  incorrectCount: 1,
                  partialCount: 0,
                  pendingCount: 0,
                  unattemptedCount: 0,
                  totalChallenges: 2,
                },
                items: [
                  {
                    challengeId: 'chg-u1',
                    levelId: 'lvl-ux',
                    levelCode: 'UX-1',
                    levelTitle: 'Logo Sprint Stage',
                    sortOrder: 1,
                    title: 'Round #1 · Container Whale',
                    questionType: 'text',
                    evaluationMode: 'auto',
                    maxPoints: 100,
                    earnedPoints: 0,
                    attemptsUsed: 1,
                    attemptStatus: 'incorrect',
                    submittedAnswerSummary: 'Wrong',
                    expectedAnswerSummary: 'Docker',
                    feedback: 'Submitted response does not match expected output.',
                    submittedAt: '2026-12-02T07:55:00Z',
                  },
                  {
                    challengeId: 'chg-u2',
                    levelId: 'lvl-ux',
                    levelCode: 'UX-1',
                    levelTitle: 'Logo Sprint Stage',
                    sortOrder: 2,
                    title: 'Round #2 · Dual Python',
                    questionType: 'text',
                    evaluationMode: 'auto',
                    maxPoints: 100,
                    earnedPoints: 100,
                    attemptsUsed: 1,
                    attemptStatus: 'correct',
                    submittedAnswerSummary: 'Python',
                    expectedAnswerSummary: 'Python',
                    feedback: 'Verified Python.',
                    submittedAt: '2026-12-02T07:56:00Z',
                  },
                ],
              }
            : {
                authorized: true,
                reviewUnlocked: false,
                reason: 'Complete the event first.',
                items: [],
              },
          error: null,
        });
      }
      if (fnName === 'rpc_resolve_team_portal_context') {
        const earned = (chg1Solved ? 100 : 0) + (chg2Solved ? 100 : 0);
        return Promise.resolve({
          data: {
            resolutionStatus: 'eligible',
            serverNow: '2026-12-02T08:00:00Z',
            profile: {
              userId: 'u-nisha',
              displayName: 'Nisha 22cse',
              email: 'nisha.22cse@sritcbe.ac.in',
            },
            registrations: [
              {
                eventId: 'evt-ux',
                eventSlug: 'ux-logo-final',
                eventTitle: 'Guess the Tech Logo Final',
                eventStatus: 'live',
                organizationName: 'SRIT',
                teamId: 't-ux',
                teamName: 'UX Falcons',
                teamStatus: 'active',
                memberRole: 'captain',
              },
            ],
            statusDetail: null,
            activeContext: {
              team: {
                id: 't-ux',
                name: 'UX Falcons',
                status: 'active',
                memberRole: 'captain',
                joinedAt: '2026-12-02T07:50:00Z',
              },
              event: {
                id: 'evt-ux',
                slug: 'ux-logo-final',
                title: 'Guess the Tech Logo Final',
                organizationName: 'SRIT',
                eventType: 'guess_the_logo',
                status: 'live',
                timerMode: 'global_window',
                scheduledStartAt: null,
                scheduledEndAt: null,
                teamDurationSeconds: null,
              },
              metrics: {
                availableLevelsCount: 1,
                completedLevelsCount: eventCompleted ? 1 : 0,
                progressPct: eventCompleted ? 100 : 0,
                totalEarnedPoints: earned,
                remainingMs: 300000,
              },
              announcements: [],
            },
          },
          error: null,
        });
      }
      if (fnName === 'rpc_validate_challenge_response') {
        const cId = args?.p_challenge_id;
        if (cId === 'chg-u1') {
          chg1Attempted = true;
          chg1Solved = false;
          return Promise.resolve({
            data: {
              idempotentReplay: false,
              submissionId: 'sub-w',
              challengeId: 'chg-u1',
              attemptNumber: 1,
              evaluationStatus: 'incorrect',
              challengeStatus: 'in_progress',
              attemptsUsed: 1,
              attemptsRemaining: null,
              cooldownUntil: null,
              feedback: 'Check the whale logo clue.',
              newlyUnlockedLevelIds: [],
            },
            error: null,
          });
        }
        chg2Solved = true;
        eventCompleted = true;
        return Promise.resolve({
          data: {
            idempotentReplay: false,
            submissionId: 'sub-2',
            challengeId: 'chg-u2',
            attemptNumber: 1,
            evaluationStatus: 'correct',
            challengeStatus: 'solved',
            attemptsUsed: 1,
            attemptsRemaining: null,
            cooldownUntil: null,
            feedback: 'Verified Python.',
            newlyUnlockedLevelIds: [],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_complete_team_event') {
        eventCompleted = true;
        return Promise.resolve({ data: { completed: true }, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const user = userEvent.setup();
    const router = createMemoryRouter(createAppRoutes(), {
      initialEntries: ['/team/level/lvl-ux'],
    });
    render(<App routerOverride={router} />);

    // Submitting Challenge #1 (even wrong) MUST NOT display Correct/Incorrect or feedback spoiler
    const input1 = await screen.findByPlaceholderText('Logo #1...');
    await user.type(input1, 'Wrong');
    await user.click(screen.getByRole('button', { name: /Submit Response/i }));
    expect(
      await screen.findByText(/Response Recorded · Calculated Abstractly for Score/i),
    ).toBeVisible();
    expect(screen.queryByText(/Not Quite Right/i)).toBeNull();
    expect(screen.queryByText(/Check the whale logo clue/i)).toBeNull();

    await user.click(screen.getByRole('button', { name: /Continue to Next Challenge/i }));

    // Finish final challenge -> transitions cleanly to EventCompletionSuccessView + Review Section
    const input2 = await screen.findByPlaceholderText('Logo #2...');
    await user.type(input2, 'Python');
    await user.click(screen.getByRole('button', { name: /Submit Response/i }));

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /Guess the Tech Logo Final — Completed!/i,
      }),
    ).toBeVisible();
    expect(screen.getByText(/100\.00 pts/i)).toBeVisible();
    expect(screen.getByText('UX Falcons')).toBeVisible();
    expect(router.state.location.pathname).toBe('/team/level/lvl-ux');

    // Review Section shows Correct and Incorrect answers after finishing
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: /Answer Review — Correct & Incorrect Breakdown/i,
      }),
    ).toBeVisible();
    expect(screen.getByText(/1 correct · 1 incorrect/i)).toBeVisible();
    expect(screen.getByText('Docker')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Incorrect \(1\)/i }));
    expect(screen.getByText('Round #1 · Container Whale')).toBeVisible();

    // Explicit Back to Team Dashboard button navigates when user clicks it
    await user.click(screen.getByRole('button', { name: /Back to Team Dashboard/i }));
    expect(await screen.findByText(/Guess the Tech Logo Final — Marks Summary/i)).toBeVisible();
    expect(rpcMock).toHaveBeenCalledWith('rpc_complete_team_event', { p_event_id: 'evt-ux' });
  });
});

describe('Interactive Simulation Stage & Creator Studios', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reorders Minute to Win It blocks inside ChallengeHost and syncs answer payload', async () => {
    const submitSpy = vi.fn().mockResolvedValue({
      idempotentReplay: false,
      submissionId: 'sub-sim-1',
      challengeId: 'chg-sim-1',
      attemptNumber: 1,
      evaluationStatus: 'correct',
      challengeStatus: 'solved',
      attemptsUsed: 1,
      attemptsRemaining: null,
      cooldownUntil: null,
      feedback: 'Fastest order verified.',
      newlyUnlockedLevelIds: [],
    });

    const user = userEvent.setup();
    render(
      <ChallengeHost
        challenge={{
          id: 'chg-sim-1',
          eventId: 'evt-min',
          levelId: 'lvl-min',
          sortOrder: 1,
          title: 'Sprint #1 · Order Growth Rates',
          instructions: 'Order fast.',
          promptMarkdown: 'Order items ascending.',
          codeSnippet: null,
          codeLanguage: null,
          questionType: 'text',
          optionsJson: null,
          evaluationMode: 'auto',
          difficulty: 'standard',
          isRequired: true,
          advanceOnManualSubmit: false,
          maxPoints: 100,
          attemptLimit: null,
          cooldownSeconds: 0,
          timeLimitSeconds: 60,
          allowResubmitAfterSolve: false,
          challengeConfig: {
            placeholder: 'Ascending order...',
            simulation: {
              kind: 'minute_sprint_arrange',
              title: '60s Block Sorter',
              instructionLabel: 'Sort items:',
              durationSeconds: 60,
              initialItems: ['O(n)', 'O(1)'],
              joinSeparator: ' -> ',
              syncToAnswer: true,
            },
          },
          teamState: {
            attemptsUsed: 0,
            attemptsRemaining: null,
            status: 'unattempted',
            lastSubmittedAt: null,
            solvedAt: null,
            cooldownUntil: null,
            latestSubmission: null,
          },
          hints: [],
        }}
        eventStatus="live"
        teamId="team-1"
        onSubmitResponse={submitSpy}
      />,
    );

    const moveUpBtn = screen.getByRole('button', { name: 'Move O(1) up' });
    await user.click(moveUpBtn);

    const textInput = screen.getByPlaceholderText('Ascending order...');
    expect(textInput).toHaveValue('O(1) -> O(n)');

    await user.click(screen.getByRole('button', { name: /Submit Response/i }));
    expect(submitSpy).toHaveBeenCalledWith(
      'chg-sim-1',
      expect.any(String),
      expect.objectContaining({ text: 'O(1) -> O(n)' }),
    );
  });

  it('operates AI Defense Core firewall, Forensic Terminal tabs, and Hardware IEEE-754 probe', async () => {
    const user = userEvent.setup();
    const noopSync = vi.fn();
    const { rerender } = render(
      <InteractiveSimulationStage
        spec={createDefaultSimulationForKind('ai_defense_core')}
        currentDraft=""
        onSyncDraft={noopSync}
        disabled={false}
        roundSecondsLeft={null}
      />,
    );

    expect(screen.getByText(/Threat Level: 92%/i)).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Enforce Role \/ Data Boundary/i }));
    expect(screen.getByText(/Threat Level: 0%/i)).toBeVisible();

    rerender(
      <InteractiveSimulationStage
        spec={createDefaultSimulationForKind('forensic_terminal')}
        currentDraft=""
        onSyncDraft={noopSync}
        disabled={false}
        roundSecondsLeft={null}
      />,
    );
    expect(screen.getByText(/02:14:09/i)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Process Tree' }));
    expect(screen.getAllByText(/PID 4049/i).length).toBeGreaterThanOrEqual(1);
    await user.click(screen.getByRole('button', { name: 'Hex Socket Inspector' }));
    expect(screen.getByText(/01 00 00 7F 7A 69/i)).toBeVisible();

    rerender(
      <InteractiveSimulationStage
        spec={createDefaultSimulationForKind('hardware_paradox_bench')}
        currentDraft=""
        onSyncDraft={noopSync}
        disabled={false}
        roundSecondsLeft={null}
      />,
    );
    expect(screen.getByText('0.30000000000000004')).toBeVisible();
  });

  it('renders Meme Creation canvas studio and Ad Making storyboard rehearsal studio', async () => {
    const user = userEvent.setup();
    const onResponseDataChange = vi.fn();
    const onAttachUploadedFile = vi.fn();

    const { rerender } = render(
      <MemeAndAdStudio
        eventId="evt-1"
        activityId="act-1"
        activityType="custom_schema"
        customTypeKey="meme_submission"
        taskAssets={[]}
        responseData={{}}
        onResponseDataChange={onResponseDataChange}
        onAttachUploadedFile={onAttachUploadedFile}
        disabled={false}
      />,
    );

    expect(screen.getByText(/Live Meme Studio/i)).toBeVisible();
    expect(screen.getByRole('button', { name: /Render & Attach Meme PNG/i })).toBeVisible();

    rerender(
      <MemeAndAdStudio
        eventId="evt-1"
        activityId="act-2"
        activityType="presentation_project"
        customTypeKey={null}
        taskAssets={[]}
        responseData={{}}
        onResponseDataChange={onResponseDataChange}
        onAttachUploadedFile={onAttachUploadedFile}
        disabled={false}
      />,
    );

    expect(screen.getByText(/60-Second Ad Storyboard/i)).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: /Sync Storyboard Script Into Pitch Response/i }),
    );
    expect(onResponseDataChange).toHaveBeenCalledWith(
      expect.objectContaining({
        product_name: 'VoltBook X1 Laptop',
      }),
    );
  });

  it('allows organizers to clean up participant users and reset leaderboard cleanly from Admin Console', async () => {
    const adminUser: User = {
      id: '22222222-2222-4222-8222-222222222222',
      app_metadata: { is_admin: true, portal_role: 'admin' },
      user_metadata: { display_name: 'Event Organizer' },
      aud: 'authenticated',
      created_at: '2026-11-29T00:00:00Z',
      email: 'organizer@institution.edu',
    };
    const adminSession: Session = {
      access_token: 'mock-admin',
      refresh_token: 'mock-admin',
      expires_in: 3600,
      token_type: 'bearer',
      user: adminUser,
    };

    let boardScoreEvents = 5;
    let studentUsers = [
      {
        userId: '33333333-3333-4333-8333-333333333331',
        displayName: 'Rahul 22cse',
        email: 'rahul.22cse@sritcbe.ac.in',
        rollNumber: 'rahul.22cse',
        careerIndividualScore: 150,
        eventsParticipatedCount: 1,
        activeTeamCount: 1,
        submissionCount: 3,
        createdAt: '2026-12-01T10:00:00Z',
      },
      {
        userId: '33333333-3333-4333-8333-333333333332',
        displayName: 'Ananya 22cse',
        email: 'ananya.22cse@sritcbe.ac.in',
        rollNumber: 'ananya.22cse',
        careerIndividualScore: 0,
        eventsParticipatedCount: 0,
        activeTeamCount: 0,
        submissionCount: 0,
        createdAt: '2026-12-01T11:00:00Z',
      },
    ];

    const rpcMock = setupCampusMock((fnName, args) => {
      if (fnName === 'rpc_admin_list_manageable_events') {
        return Promise.resolve({
          data: {
            authorized: true,
            events: [
              {
                id: 'evt-clean-1',
                slug: 'campus-finals',
                title: 'Campus Finals',
                status: 'live',
                eventType: 'guess_the_logo',
                progressionMode: 'linear',
                organizationName: 'TEKACE',
                minTeamSize: 4,
                maxTeamSize: 5,
                peerVotingOpen: false,
                teamCount: 2,
                levelCount: 1,
                challengeCount: 3,
              },
            ],
          },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_list_cleanup_directory') {
        return Promise.resolve({
          data: {
            authorized: true,
            users: studentUsers,
            summary: {
              participantCount: studentUsers.length,
              unenrolledCount: studentUsers.filter((u) => u.activeTeamCount === 0).length,
              totalTeams: 2,
              totalScoreEvents: boardScoreEvents,
              totalSubmissions: boardScoreEvents,
            },
          },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_cleanup_leaderboard') {
        boardScoreEvents = 0;
        return Promise.resolve({
          data: {
            cleaned: true,
            clearedEventsCount: 1,
            clearedScoreEventsCount: 5,
            clearedSubmissionsCount: 5,
          },
          error: null,
        });
      }
      if (fnName === 'rpc_admin_cleanup_users') {
        const ids = Array.isArray(args?.p_user_ids) ? (args.p_user_ids as Array<string>) : [];
        studentUsers = studentUsers.filter((u) => !ids.includes(u.userId));
        return Promise.resolve({
          data: { cleaned: true, deletedUsersCount: 1, deletedTeamsCount: 1 },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    }, adminSession);

    const user = userEvent.setup();
    const router = createMemoryRouter(createAppRoutes(), { initialEntries: ['/admin'] });
    render(<App routerOverride={router} />);

    await user.click(await screen.findByRole('button', { name: /Cleanup Users & Leaderboard/i }));
    expect(await screen.findByText('Rahul 22cse')).toBeVisible();

    // 2-click Clean Leaderboard
    await user.click(screen.getByRole('button', { name: /^Clean Leaderboard$/i }));
    await user.click(screen.getByRole('button', { name: /Confirm Clean Leaderboard\?/i }));
    expect(rpcMock).toHaveBeenCalledWith('rpc_admin_cleanup_leaderboard', { p_event_id: null });
    expect(await screen.findByText(/Cleaned leaderboard for 1 event\(s\)/i)).toBeVisible();

    // Select specific student user & 2-click Remove Selected
    await user.click(screen.getByLabelText(/Rahul 22cse/i));
    await user.click(screen.getByRole('button', { name: /Remove Selected \(1\)/i }));
    await user.click(screen.getByRole('button', { name: /Confirm Remove Selected \(1\)\?/i }));
    expect(rpcMock).toHaveBeenCalledWith('rpc_admin_cleanup_users', {
      p_mode: 'selected',
      p_user_ids: ['33333333-3333-4333-8333-333333333331'],
    });
    expect(await screen.findByText(/Cleaned up 1 participant user account\(s\)/i)).toBeVisible();
  });
});
