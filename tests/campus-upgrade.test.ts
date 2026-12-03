// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRequestHandler } from '../server/appHandler.ts';
import {
  createPostgresGateway,
  initializePostgresSchema,
  type PostgresGateway,
} from '../server/db.ts';

interface ApiEnvelope<T = unknown> {
  data?: T;
  error?: { message: string } | null;
}

function getCookie(setCookie: string | null, expectedPrefix = 'tekace_session='): string {
  const token = setCookie?.split(';')[0]?.trim() ?? '';
  if (!token.startsWith(expectedPrefix)) {
    throw new Error(`Missing ${expectedPrefix} cookie: ${String(setCookie)}`);
  }
  return token;
}

describe('Campus @sritcbe.ac.in Auth, 4-5 Team Formation, Spot Auto-Eval & Peer Voting', () => {
  let gateway: PostgresGateway | undefined;
  let server: Server | undefined;
  let storageDir = '';
  let baseUrl = '';
  let adminCookie = '';

  beforeAll(async () => {
    storageDir = mkdtempSync(join(tmpdir(), 'tekace-campus-storage-'));
    gateway = createPostgresGateway({ dataDir: null });
    await initializePostgresSchema(gateway, { autoSeed: true });

    const handler = createRequestHandler(gateway, { storageRoot: storageDir });
    server = createServer((req, res) => {
      void handler(req, res);
    });

    await new Promise<void>((resolve) => {
      server?.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });

    const addr = server.address() as AddressInfo | null;
    if (!addr) {
      throw new Error('Failed to bind test HTTP server');
    }
    baseUrl = `http://127.0.0.1:${String(addr.port)}`;

    const adminRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@tekace.test', password: 'TekaceAdmin!2026' }),
    });
    adminCookie = getCookie(adminRes.headers.get('set-cookie'));
  });

  afterAll(async () => {
    if (server) {
      const s = server;
      await new Promise<void>((resolve) => {
        s.close(() => {
          resolve();
        });
      });
    }
    if (gateway) {
      await gateway.close();
    }
    if (storageDir) {
      rmSync(storageDir, { recursive: true, force: true });
    }
  });

  async function loginStudent(email: string, password: string) {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    return {
      status: res.status,
      cookie: res.status === 200 ? getCookie(res.headers.get('set-cookie')) : '',
      json: (await res.json()) as ApiEnvelope<{ user: { id: string; email: string } }>,
    };
  }

  async function rpc<T>(cookie: string, fnName: string, args: Record<string, unknown> = {}) {
    const res = await fetch(`${baseUrl}/api/rpc/${fnName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(args),
    });
    return { status: res.status, json: (await res.json()) as ApiEnvelope<T> };
  }

  it('auto-provisions @sritcbe.ac.in students with hashed test@123, enforces domain & roster permissions', async () => {
    // Reject first-time campus student using wrong initial password
    const badStart = await loginStudent('nisha.22cse@sritcbe.ac.in', 'wrongpass');
    expect(badStart.status).toBe(401);

    // Reject unknown non-campus domain
    const nonCampus = await loginStudent('outsider@gmail.com', 'test@123');
    expect(nonCampus.status).toBe(401);

    // Valid first-time campus student login provisions hashed account + profile cleanly
    const nishaLogin = await loginStudent('nisha.22cse@sritcbe.ac.in', 'test@123');
    expect(nishaLogin.status).toBe(200);
    expect(nishaLogin.json.data?.user.email).toBe('nisha.22cse@sritcbe.ac.in');

    // Verify password is NEVER stored in plaintext inside auth.credentials
    const credRow = await gateway?.asSystem((c) =>
      c.query(
        `SELECT c.password_hash FROM auth.credentials c JOIN auth.users u ON u.id = c.user_id WHERE lower(u.email) = $1`,
        ['nisha.22cse@sritcbe.ac.in'],
      ),
    );
    const rawHash = credRow?.rows[0]?.password_hash;
    const hash = typeof rawHash === 'string' ? rawHash : '';
    expect(hash).toMatch(/^\$2[ab]\$/);
    expect(hash).not.toContain('test@123');

    // Non-admin student blocked from bulk provisioning roster (403)
    const studentProv = await fetch(`${baseUrl}/api/admin/students/provision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: nishaLogin.cookie },
      body: JSON.stringify({ emails: ['fake@sritcbe.ac.in'] }),
    });
    expect(studentProv.status).toBe(403);

    // Admin provisions roster cleanly & filters external domains
    const adminProv = await fetch(`${baseUrl}/api/admin/students/provision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        emails: ['rohan.22cse@sritcbe.ac.in', 'bad@yahoo.com', 'nisha.22cse@sritcbe.ac.in'],
      }),
    });
    expect(adminProv.status).toBe(200);
    const provData = (
      (await adminProv.json()) as ApiEnvelope<{
        createdCount: number;
        skippedCount: number;
        invalidEmails: Array<string>;
      }>
    ).data;
    expect(provData?.createdCount).toBe(1);
    expect(provData?.skippedCount).toBe(1);
    expect(provData?.invalidEmails).toEqual(['bad@yahoo.com']);
  });

  it('enforces 4-5 member teams, spot auto-grades equations cleanly without leaking keys, runs centered peer voting across weekly teams', async () => {
    // Admin creates Week 2 Event defaulting to 4-5 team members
    const evtRes = await rpc<{
      id: string;
      slug: string;
      minTeamSize: number;
      maxTeamSize: number;
    }>(adminCookie, 'rpc_admin_create_or_update_event', {
      p_event_data: {
        title: 'Week 2 Systems Sprint',
        slug: 'week-2-systems-sprint',
        status: 'live',
        leaderboardVisibility: 'public',
      },
    });
    expect(evtRes.status).toBe(200);
    const evtId = evtRes.json.data?.id ?? '';
    expect(evtRes.json.data?.minTeamSize).toBe(4);
    expect(evtRes.json.data?.maxTeamSize).toBe(5);

    // Admin creates published auto-evaluated equation activity
    const actRes = await rpc<{ id: string }>(adminCookie, 'rpc_admin_upsert_activity', {
      p_event_id: evtId,
      p_activity_data: {
        code: 'W2-EQ-1',
        title: 'Linear Recurrence Check',
        activityType: 'interactive_quiz',
        evaluationMode: 'auto',
        maxScore: 100,
        allowResubmission: true,
        isPublished: true,
        availabilityMode: 'always_open',
        evaluationConfig: {
          questions: [
            {
              id: 'q1',
              prompt: 'Solve 2x + 5 = 17',
              questionType: 'numeric',
              maxPoints: 50,
              expected: 6,
            },
            {
              id: 'q2',
              prompt: 'Hash lookup avg',
              questionType: 'text',
              maxPoints: 50,
              expectedAnswer: 'O(1)',
            },
          ],
        },
      },
    });
    expect(actRes.status).toBe(200);
    const actId = actRes.json.data?.id ?? '';

    const nisha = await loginStudent('nisha.22cse@sritcbe.ac.in', 'test@123');
    const rohan = await loginStudent('rohan.22cse@sritcbe.ac.in', 'test@123');
    const sneha = await loginStudent('sneha.22cse@sritcbe.ac.in', 'test@123');
    const vikram = await loginStudent('vikram.22cse@sritcbe.ac.in', 'test@123');
    const deepak = await loginStudent('deepak.22cse@sritcbe.ac.in', 'test@123');
    const arun = await loginStudent('arun.22cse@sritcbe.ac.in', 'test@123');

    // Captain Nisha creates team
    const createTeam = await rpc<{ teamId: string; joinCode: string }>(
      nisha.cookie,
      'rpc_create_team_with_join_code',
      { p_event_slug: 'week-2-systems-sprint', p_team_name: 'SRIT Kernel Squad' },
    );
    expect(createTeam.status).toBe(200);
    const joinCode = createTeam.json.data?.joinCode ?? '';

    // Student detail MUST NOT leak expected answers (`expected` / `expectedAnswer`)
    const teamDetail = await rpc<{
      activity: { evaluationConfig: { questions: Array<Record<string, unknown>> } };
    }>(nisha.cookie, 'rpc_get_team_activity_detail', { p_activity_id: actId, p_event_id: evtId });
    const q0 = teamDetail.json.data?.activity.evaluationConfig.questions[0] ?? {};
    expect(q0).not.toHaveProperty('expected');
    expect(teamDetail.json.data?.activity.evaluationConfig.questions[1]).not.toHaveProperty(
      'expectedAnswer',
    );

    // Below 4 members -> final submit rejected cleanly (TEAM_TOO_SMALL)
    const tooSmallSubmit = await rpc(nisha.cookie, 'rpc_save_or_submit_activity', {
      p_event_id: evtId,
      p_activity_id: actId,
      p_idempotency_key: randomUUID(),
      p_mode: 'submit',
      p_response_data: { answers: { q1: 6, q2: 'O(1)' } },
      p_external_links: [],
      p_attached_file_ids: [],
    });
    expect(tooSmallSubmit.status).toBe(400);
    expect(tooSmallSubmit.json.error?.message).toContain('TEAM_TOO_SMALL');

    // Teammates join up to 5 members; 6th member blocked (TEAM_FULL)
    for (const s of [rohan, sneha, vikram, deepak]) {
      const jr = await rpc(s.cookie, 'rpc_join_team_with_code', {
        p_event_slug: 'week-2-systems-sprint',
        p_team_name: 'SRIT Kernel Squad',
        p_join_code: joinCode,
      });
      expect(jr.status).toBe(200);
    }
    const overLimit = await rpc(arun.cookie, 'rpc_join_team_with_code', {
      p_event_slug: 'week-2-systems-sprint',
      p_team_name: 'SRIT Kernel Squad',
      p_join_code: joinCode,
    });
    expect(overLimit.status).toBe(400);
    expect(overLimit.json.error?.message).toContain('TEAM_FULL');

    // Submit with 5 members -> immediate spot auto-evaluation & score release!
    const spotSubmit = await rpc<{
      awardedScore: number;
      isResultReleased: boolean;
      effectiveTeamScore: number;
    }>(nisha.cookie, 'rpc_save_or_submit_activity', {
      p_event_id: evtId,
      p_activity_id: actId,
      p_idempotency_key: randomUUID(),
      p_mode: 'submit',
      p_response_data: { answers: { q1: 6, q2: 'o(1)' } },
      p_external_links: [],
      p_attached_file_ids: [],
    });
    expect(spotSubmit.status).toBe(200);
    expect(spotSubmit.json.data?.isResultReleased).toBe(true);
    expect(spotSubmit.json.data?.awardedScore).toBe(100);
    expect(spotSubmit.json.data?.effectiveTeamScore).toBe(100);

    // Order-wise peer voting: self-vote blocked, teammate votes calculate individualized scores
    const votingState = await rpc<{
      votingOpen: boolean;
      members: Array<{ orderIndex: number; userId: string; isSelf: boolean }>;
    }>(rohan.cookie, 'rpc_get_team_voting_state', { p_event_id: evtId });
    expect(votingState.json.data?.votingOpen).toBe(true);
    expect(votingState.json.data?.members).toHaveLength(5);

    const nishaId = votingState.json.data?.members[0]?.userId ?? '';
    const rohanMemberSelf = votingState.json.data?.members.find((m) => m.isSelf)?.userId ?? '';
    const badSelfVote = await rpc(rohan.cookie, 'rpc_submit_peer_votes', {
      p_event_id: evtId,
      p_votes: [{ recipientUserId: rohanMemberSelf, rating: 5, comment: '' }],
    });
    expect(badSelfVote.status).toBe(400);

    const peersOfRohan = (votingState.json.data?.members ?? []).filter((m) => !m.isSelf);
    const voteSubmit = await rpc<{
      members: Array<{ userId: string; individualScore: number; peerMultiplier: number }>;
    }>(rohan.cookie, 'rpc_submit_peer_votes', {
      p_event_id: evtId,
      p_votes: peersOfRohan.map((p, idx) => ({
        recipientUserId: p.userId,
        rating: idx === 0 ? 5 : 3, // Member #1 Nisha gets 5 stars, rest get 3 stars
        comment: idx === 0 ? 'Led architecture' : 'Solid help',
      })),
    });
    expect(voteSubmit.status).toBe(200);
    const nishaScoreRec = voteSubmit.json.data?.members.find((m) => m.userId === nishaId);
    expect(nishaScoreRec?.individualScore ?? 0).toBeGreaterThan(100);

    // Next week Event #2: Nisha forms a DIFFERENT team -> Past Teams History retains BOTH!
    const evt2 = await rpc<{ id: string }>(adminCookie, 'rpc_admin_create_or_update_event', {
      p_event_data: {
        title: 'Week 3 AI Hackathon',
        slug: 'week-3-ai-hackathon',
        minTeamSize: 1,
        maxTeamSize: 5,
        status: 'live',
      },
    });
    expect(evt2.status).toBe(200);

    const t2 = await rpc(nisha.cookie, 'rpc_create_team_with_join_code', {
      p_event_slug: 'week-3-ai-hackathon',
      p_team_name: 'SRIT Vision Guild',
    });
    expect(t2.status).toBe(200);

    const prof = await rpc<{
      profile: { eventsParticipatedCount: number; careerIndividualScore: number };
      teamHistory: Array<{ teamName: string; eventTitle: string }>;
    }>(nisha.cookie, 'rpc_get_student_profile');
    expect(prof.status).toBe(200);
    expect(prof.json.data?.profile.eventsParticipatedCount).toBe(2);
    expect(prof.json.data?.teamHistory.map((h) => h.teamName)).toContain('SRIT Kernel Squad');
    expect(prof.json.data?.teamHistory.map((h) => h.teamName)).toContain('SRIT Vision Guild');

    // Dual leaderboard returns both Teamwise & Individual-wise rows cleanly
    const lb = await rpc<{
      authorized: boolean;
      teamStandings: Array<{ teamName: string; effectiveScore: number }>;
      individualStandings: Array<{ email: string; individualScore: number }>;
    }>(nisha.cookie, 'rpc_get_event_leaderboard', { p_event_slug: 'week-2-systems-sprint' });
    expect(lb.json.data?.authorized).toBe(true);
    expect(lb.json.data?.teamStandings).toHaveLength(1);
    expect(lb.json.data?.individualStandings).toHaveLength(5);
  });
});

describe('Join-By-Code Only & Persistent PGlite State Across Server Restarts', () => {
  it('allows leader-only team creation, code-only member joining, and persists teams & codes across server restarts', async () => {
    const persistPgDir = mkdtempSync(join(tmpdir(), 'tekace-persist-pg-'));
    const persistStorageDir = mkdtempSync(join(tmpdir(), 'tekace-persist-store-'));

    const startTestServer = async () => {
      const gw = createPostgresGateway({ dataDir: persistPgDir });
      await initializePostgresSchema(gw, { autoSeed: true });
      const handler = createRequestHandler(gw, { storageRoot: persistStorageDir });
      const srv = createServer((req, res) => {
        void handler(req, res);
      });
      await new Promise<void>((resolve) => {
        srv.listen(0, '127.0.0.1', () => {
          resolve();
        });
      });
      const addr = srv.address() as AddressInfo;
      return { gw, srv, url: `http://127.0.0.1:${String(addr.port)}` };
    };

    const stopTestServer = async (gw: PostgresGateway, srv: Server) => {
      await new Promise<void>((resolve) => {
        srv.close(() => {
          resolve();
        });
        if (typeof srv.closeAllConnections === 'function') {
          srv.closeAllConnections();
        }
      });
      await gw.close();
    };

    const callRpc = async <T>(
      baseUrl: string,
      cookie: string,
      fnName: string,
      args: Record<string, unknown> = {},
    ) => {
      const res = await fetch(`${baseUrl}/api/rpc/${fnName}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify(args),
      });
      return { status: res.status, json: (await res.json()) as ApiEnvelope<T> };
    };

    const signIn = async (baseUrl: string, email: string, password: string) => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      expect(res.status).toBe(200);
      return getCookie(res.headers.get('set-cookie'));
    };

    let shareJoinCode: string;
    let eventId: string;

    // Boot #1: Create event, leader creates team, second student joins with ONLY the code
    const boot1 = await startTestServer();
    try {
      const adminCookie = await signIn(boot1.url, 'admin@tekace.test', 'TekaceAdmin!2026');
      const evtRes = await callRpc<{ id: string }>(
        boot1.url,
        adminCookie,
        'rpc_admin_create_or_update_event',
        {
          p_event_data: {
            title: 'Persistence Sprint Day',
            slug: 'persistence-sprint-day',
            minTeamSize: 2,
            maxTeamSize: 5,
            status: 'live',
          },
        },
      );
      expect(evtRes.status).toBe(200);
      eventId = evtRes.json.data?.id ?? '';

      const leaderCookie = await signIn(boot1.url, 'leader1@sritcbe.ac.in', 'test@123');
      const created = await callRpc<{ teamName: string; joinCode: string }>(
        boot1.url,
        leaderCookie,
        'rpc_create_team_with_join_code',
        { p_event_slug: 'persistence-sprint-day', p_team_name: 'Persistent Titans' },
      );
      expect(created.status).toBe(200);
      shareJoinCode = created.json.data?.joinCode ?? '';
      expect(shareJoinCode.length).toBe(8);

      const leaderInfo = await callRpc<{
        isCaptain: boolean;
        shareJoinCode: string | null;
        memberCount: number;
      }>(boot1.url, leaderCookie, 'rpc_get_my_team_invite_info', { p_event_id: eventId });
      expect(leaderInfo.json.data?.isCaptain).toBe(true);
      expect(leaderInfo.json.data?.shareJoinCode).toBe(shareJoinCode);

      const memberCookie = await signIn(boot1.url, 'joiner2@sritcbe.ac.in', 'test@123');
      const beforeCtx = await callRpc<{ resolutionStatus: string }>(
        boot1.url,
        memberCookie,
        'rpc_resolve_team_portal_context',
      );
      expect(beforeCtx.json.data?.resolutionStatus).toBe('no_team_membership');

      // Join using ONLY lowercase/hyphenated code (tests normalization & code-only resolution)
      const joined = await callRpc<{ joined: boolean; teamName: string; memberCount: number }>(
        boot1.url,
        memberCookie,
        'rpc_join_team_by_code',
        { p_join_code: shareJoinCode.toLowerCase(), p_event_id: null },
      );
      expect(joined.status).toBe(200);
      expect(joined.json.data?.teamName).toBe('Persistent Titans');
      expect(joined.json.data?.memberCount).toBe(2);

      // Non-leader member NEVER receives the captain share code
      const memberInfo = await callRpc<{
        isCaptain: boolean;
        shareJoinCode: string | null;
        memberCount: number;
      }>(boot1.url, memberCookie, 'rpc_get_my_team_invite_info', { p_event_id: eventId });
      expect(memberInfo.json.data?.isCaptain).toBe(false);
      expect(memberInfo.json.data?.shareJoinCode).toBeNull();
      expect(memberInfo.json.data?.memberCount).toBe(2);
    } finally {
      await stopTestServer(boot1.gw, boot1.srv);
    }

    // Boot #2 on same persisted pgdata directory: state, team roster, and leader share code survive restart
    const boot2 = await startTestServer();
    try {
      const leaderCookie2 = await signIn(boot2.url, 'leader1@sritcbe.ac.in', 'test@123');
      const persistedCtx = await callRpc<{
        resolutionStatus: string;
        activeContext: { team: { name: string } };
      }>(boot2.url, leaderCookie2, 'rpc_resolve_team_portal_context');
      expect(persistedCtx.json.data?.resolutionStatus).toBe('eligible');
      expect(persistedCtx.json.data?.activeContext.team.name).toBe('Persistent Titans');

      const persistedInvite = await callRpc<{
        isCaptain: boolean;
        shareJoinCode: string | null;
        memberCount: number;
      }>(boot2.url, leaderCookie2, 'rpc_get_my_team_invite_info', { p_event_id: eventId });
      expect(persistedInvite.json.data?.isCaptain).toBe(true);
      expect(persistedInvite.json.data?.shareJoinCode).toBe(shareJoinCode);
      expect(persistedInvite.json.data?.memberCount).toBe(2);

      // Third teammate joins AFTER server restart using the persisted share code
      const joiner3Cookie = await signIn(boot2.url, 'joiner3@sritcbe.ac.in', 'test@123');
      const joinAfterRestart = await callRpc<{ teamName: string; memberCount: number }>(
        boot2.url,
        joiner3Cookie,
        'rpc_join_team_by_code',
        { p_join_code: shareJoinCode, p_event_id: null },
      );
      expect(joinAfterRestart.status).toBe(200);
      expect(joinAfterRestart.json.data?.teamName).toBe('Persistent Titans');
      expect(joinAfterRestart.json.data?.memberCount).toBe(3);

      // Isolated Admin Portal login uses separate tekace_admin_session cookie and coexists with student cookie
      const studentOnAdmin = await fetch(`${boot2.url}/api/admin-auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'joiner3@sritcbe.ac.in', password: 'test@123' }),
      });
      expect(studentOnAdmin.status).toBe(403);

      const adminLoginRes = await fetch(`${boot2.url}/api/admin-auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@tekace.test', password: 'TekaceAdmin!2026' }),
      });
      expect(adminLoginRes.status).toBe(200);
      const adminPayload = (await adminLoginRes.json()) as ApiEnvelope<{
        user: { email: string; app_metadata: { is_admin?: boolean; portal_role?: string } };
      }>;
      expect(adminPayload.data?.user.app_metadata.is_admin).toBe(true);
      expect(adminPayload.data?.user.app_metadata.portal_role).toBe('admin');

      const isolatedAdminCookie = getCookie(
        adminLoginRes.headers.get('set-cookie'),
        'tekace_admin_session=',
      );
      const combinedBrowserCookies = `${joiner3Cookie}; ${isolatedAdminCookie}`;

      // With both cookies present in the same browser, X-Tekace-Portal: admin routes to Admin,
      // while default student RPC continues resolving the student's team cleanly!
      const adminEventsCheck = await fetch(
        `${boot2.url}/api/rpc/rpc_admin_list_manageable_events`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: combinedBrowserCookies,
            'X-Tekace-Portal': 'admin',
          },
          body: '{}',
        },
      );
      expect(adminEventsCheck.status).toBe(200);
      const adminEventsBody = (await adminEventsCheck.json()) as ApiEnvelope<{
        authorized: boolean;
      }>;
      expect(adminEventsBody.data?.authorized).toBe(true);

      const studentContextCheck = await fetch(
        `${boot2.url}/api/rpc/rpc_resolve_team_portal_context`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: combinedBrowserCookies,
          },
          body: '{}',
        },
      );
      expect(studentContextCheck.status).toBe(200);
      const studentContextBody = (await studentContextCheck.json()) as ApiEnvelope<{
        profile: { email: string };
      }>;
      expect(studentContextBody.data?.profile.email).toBe('joiner3@sritcbe.ac.in');

      // Mistakenly closing event then reopening back to 'live' preserves all teams & records
      const closeEvtRes = await fetch(`${boot2.url}/api/rpc/rpc_admin_create_or_update_event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: combinedBrowserCookies,
          'X-Tekace-Portal': 'admin',
        },
        body: JSON.stringify({ p_event_id: eventId, p_event_data: { status: 'closed' } }),
      });
      expect(closeEvtRes.status).toBe(200);
      expect(((await closeEvtRes.json()) as ApiEnvelope<{ status: string }>).data?.status).toBe(
        'closed',
      );

      const reopenEvtRes = await fetch(`${boot2.url}/api/rpc/rpc_admin_create_or_update_event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: combinedBrowserCookies,
          'X-Tekace-Portal': 'admin',
        },
        body: JSON.stringify({ p_event_id: eventId, p_event_data: { status: 'live' } }),
      });
      expect(reopenEvtRes.status).toBe(200);
      expect(((await reopenEvtRes.json()) as ApiEnvelope<{ status: string }>).data?.status).toBe(
        'live',
      );

      const overviewAfterReopen = await fetch(`${boot2.url}/api/rpc/rpc_admin_get_event_overview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: combinedBrowserCookies,
          'X-Tekace-Portal': 'admin',
        },
        body: JSON.stringify({ p_event_id: eventId }),
      });
      const overviewBody = (await overviewAfterReopen.json()) as ApiEnvelope<{
        event: { status: string };
        teams: Array<{ teamName: string; memberCount: number }>;
      }>;
      expect(overviewBody.data?.event.status).toBe('live');
      expect(overviewBody.data?.teams[0]?.teamName).toBe('Persistent Titans');
      expect(overviewBody.data?.teams[0]?.memberCount).toBe(3);

      // Creating a numeric challenge with optionsJson: null loads cleanly in rpc_get_team_level_detail
      const upLevel = await fetch(`${boot2.url}/api/rpc/rpc_admin_upsert_level`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: combinedBrowserCookies,
          'X-Tekace-Portal': 'admin',
        },
        body: JSON.stringify({
          p_event_id: eventId,
          p_level_data: {
            code: 'L1',
            title: 'Scalar Safety Level',
            description: 'Numeric test',
            storyNarrative: 'Solve scalar bug',
            isPublished: true,
            unlockPolicy: 'immediate',
            unlockThreshold: {},
            completionRule: 'all_required',
            levelBonusPoints: 0,
          },
        }),
      });
      expect(upLevel.status).toBe(200);
      const lvlId = ((await upLevel.json()) as ApiEnvelope<{ id: string }>).data?.id ?? '';

      const upChg = await fetch(`${boot2.url}/api/rpc/rpc_admin_upsert_challenge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: combinedBrowserCookies,
          'X-Tekace-Portal': 'admin',
        },
        body: JSON.stringify({
          p_event_id: eventId,
          p_level_id: lvlId,
          p_challenge_meta: {
            title: 'Numeric Binary Check',
            instructions: 'Compute 100 + 100',
            promptMarkdown: 'Enter result:',
            questionType: 'numeric',
            evaluationMode: 'auto',
            optionsJson: null,
            isPublished: true,
            isRequired: true,
            maxPoints: 100,
          },
          p_answer_config: { expected: 200, tolerance: 0 },
        }),
      });
      expect(upChg.status).toBe(200);

      const teamLevelDetail = await fetch(`${boot2.url}/api/rpc/rpc_get_team_level_detail`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: combinedBrowserCookies },
        body: JSON.stringify({ p_level_id: lvlId, p_event_id: eventId }),
      });
      expect(teamLevelDetail.status).toBe(200);
      const detailBody = (await teamLevelDetail.json()) as ApiEnvelope<{
        authorized: boolean;
        challenges: Array<{ id: string; title: string; optionsJson: unknown }>;
      }>;
      expect(detailBody.data?.authorized).toBe(true);
      expect(detailBody.data?.challenges[0]?.title).toBe('Numeric Binary Check');
      expect(detailBody.data?.challenges[0]?.optionsJson).toBeNull();

      const chgId = detailBody.data?.challenges[0]?.id ?? '';
      const solveRes = await fetch(`${boot2.url}/api/rpc/rpc_validate_challenge_response`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: combinedBrowserCookies },
        body: JSON.stringify({
          p_event_id: eventId,
          p_challenge_id: chgId,
          p_idempotency_key: randomUUID(),
          p_payload: { value: 200 },
        }),
      });
      expect(solveRes.status).toBe(200);

      // Student cannot delete event
      const deniedDelete = await fetch(`${boot2.url}/api/rpc/rpc_admin_delete_event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: combinedBrowserCookies },
        body: JSON.stringify({ p_event_id: eventId }),
      });
      expect(deniedDelete.status).toBe(403);

      // Admin deletes the live event (including submissions, score_events, audit_logs, teams) cleanly on the spot
      const adminDeleteRes = await fetch(`${boot2.url}/api/rpc/rpc_admin_delete_event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: combinedBrowserCookies,
          'X-Tekace-Portal': 'admin',
        },
        body: JSON.stringify({ p_event_id: eventId }),
      });
      expect(adminDeleteRes.status).toBe(200);
      const deletedJson = (await adminDeleteRes.json()) as ApiEnvelope<{
        deleted: boolean;
        eventId: string;
      }>;
      expect(deletedJson.data?.deleted).toBe(true);
      expect(deletedJson.data?.eventId).toBe(eventId);

      // Admin remains authorized even if 0 events remain
      const listAfterDelete = await fetch(`${boot2.url}/api/rpc/rpc_admin_list_manageable_events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: combinedBrowserCookies,
          'X-Tekace-Portal': 'admin',
        },
        body: JSON.stringify({}),
      });
      expect(listAfterDelete.status).toBe(200);
      const listJson = (await listAfterDelete.json()) as ApiEnvelope<{
        authorized: boolean;
        events: Array<{ id: string }>;
      }>;
      expect(listJson.data?.authorized).toBe(true);
      expect(listJson.data?.events.some((e) => e.id === eventId)).toBe(false);

      // Signing out admin revokes tekace_admin_session without disturbing student session
      const adminLogoutRes = await fetch(`${boot2.url}/api/admin-auth/logout`, {
        method: 'POST',
        headers: { Cookie: combinedBrowserCookies },
      });
      expect(adminLogoutRes.status).toBe(200);

      const studentStillActive = await fetch(`${boot2.url}/api/auth/user`, {
        method: 'GET',
        headers: { Cookie: combinedBrowserCookies },
      });
      expect(studentStillActive.status).toBe(200);
    } finally {
      await stopTestServer(boot2.gw, boot2.srv);
      rmSync(persistPgDir, { recursive: true, force: true });
      rmSync(persistStorageDir, { recursive: true, force: true });
    }
  }, 60_000);
});
