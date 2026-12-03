// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
import { getEventFormatDefinition } from '../src/config/eventFormatCatalog.ts';

interface JsonApiEnvelope<T = unknown> {
  data?: T;
  error?: { message: string } | null;
  status?: string;
  engine?: string;
}

function extractSessionCookie(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error('Expected Set-Cookie header from login response');
  }
  const firstSegment = setCookieHeader.split(';')[0]?.trim();
  if (!firstSegment?.startsWith('tekace_session=')) {
    throw new Error(`Unexpected Set-Cookie value: ${setCookieHeader}`);
  }
  return firstSegment;
}

describe('Standalone PostgreSQL API server & auth/RPC integration', () => {
  let gateway: PostgresGateway | undefined;
  let server: Server | undefined;
  let tmpStorageDir = '';
  let baseUrl = '';

  beforeAll(async () => {
    const gw = createPostgresGateway({ dataDir: null });
    gateway = gw;
    await initializePostgresSchema(gw, { autoSeed: true });
    tmpStorageDir = mkdtempSync(join(tmpdir(), 'tekace-pg-store-'));

    const handler = createRequestHandler(gw, { storageRoot: tmpStorageDir });
    const srv = createServer((req, res) => {
      void handler(req, res);
    });
    server = srv;

    await new Promise<void>((resolve) => {
      srv.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });

    const address = srv.address() as AddressInfo | null;
    if (!address) {
      throw new Error('HTTP server failed to bind ephemeral port');
    }
    baseUrl = `http://127.0.0.1:${String(address.port)}`;
  });

  afterAll(async () => {
    if (server) {
      const runningServer = server;
      await new Promise<void>((resolve) => {
        runningServer.close(() => {
          resolve();
        });
      });
    }
    if (gateway) {
      await gateway.close();
    }
    if (tmpStorageDir) {
      rmSync(tmpStorageDir, { recursive: true, force: true });
    }
  });

  async function apiCall<T>(
    path: string,
    options: { method?: string; cookie?: string; body?: Record<string, unknown> } = {},
  ): Promise<{ status: number; headers: Headers; json: JsonApiEnvelope<T> }> {
    const headers: Record<string, string> = {};
    if (options.cookie) {
      headers.Cookie = options.cookie;
    }
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const json = (await res.json()) as JsonApiEnvelope<T>;
    return { status: res.status, headers: res.headers, json };
  }

  it('serves /api/health and rejects unauthenticated protected routes', async () => {
    const health = await apiCall('/api/health');
    expect(health.status).toBe(200);
    expect(health.json.status).toBe('ok');
    expect(health.json.engine).toBe('local-pglite');

    const anonSession = await apiCall<{ session: unknown }>('/api/auth/session');
    expect(anonSession.status).toBe(200);
    expect(anonSession.json.data?.session).toBeNull();

    const blockedRpc = await apiCall('/api/rpc/rpc_get_team_levels', {
      method: 'POST',
      body: {},
    });
    expect(blockedRpc.status).toBe(401);
  });

  it('rejects invalid credentials cleanly without issuing a session cookie', async () => {
    const badLogin = await apiCall('/api/auth/login', {
      method: 'POST',
      body: { email: 'student@tekace.test', password: 'WrongPassword!123' },
    });

    expect(badLogin.status).toBe(401);
    expect(badLogin.json.error?.message).toBe('Invalid login credentials');
    expect(badLogin.headers.get('set-cookie')).toBeNull();
  });

  it('authenticates student account via PostgreSQL scrypt/bcrypt hash, persists cookie session, executes student RPCs, and enforces admin boundary', async () => {
    const login = await apiCall<{ user: { email: string } }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'student@tekace.test', password: 'TekaceStudent!2026' },
    });

    expect(login.status).toBe(200);
    expect(login.json.data?.user.email).toBe('student@tekace.test');
    const cookie = extractSessionCookie(login.headers.get('set-cookie'));

    const sessionRes = await apiCall<{ session: { user: { email: string } } | null }>(
      '/api/auth/session',
      { cookie },
    );
    expect(sessionRes.status).toBe(200);
    expect(sessionRes.json.data?.session?.user.email).toBe('student@tekace.test');

    const portalRes = await apiCall<{
      resolutionStatus: string;
      activeContext: { event: { id: string; slug: string }; team: { name: string } };
    }>('/api/rpc/rpc_resolve_team_portal_context', {
      method: 'POST',
      cookie,
      body: { p_event_id: null },
    });

    expect(portalRes.status).toBe(200);
    expect(portalRes.json.data?.resolutionStatus).toBe('eligible');
    expect(portalRes.json.data?.activeContext.team.name).toBe('Team Phoenix');
    const eventId = portalRes.json.data?.activeContext.event.id ?? '';
    expect(eventId).toMatch(/^[0-9a-f-]{36}$/i);

    const levelsRes = await apiCall<{
      levels: Array<{ id: string; title: string; lockStatus: string }>;
    }>('/api/rpc/rpc_get_team_levels', {
      method: 'POST',
      cookie,
      body: { p_event_id: eventId },
    });

    expect(levelsRes.status).toBe(200);
    expect(levelsRes.json.data?.levels.length).toBeGreaterThanOrEqual(2);
    const levelOne = levelsRes.json.data?.levels[0];
    expect(levelOne?.lockStatus).toBe('unlocked');
    const levelId = levelOne?.id ?? '';

    const detailRes = await apiCall<{
      authorized: boolean;
      challenges: Array<{ id: string; questionType: string; title: string }>;
    }>('/api/rpc/rpc_get_team_level_detail', {
      method: 'POST',
      cookie,
      body: { p_level_id: levelId, p_event_id: eventId },
    });

    expect(detailRes.status).toBe(200);
    expect(detailRes.json.data?.authorized).toBe(true);
    const numericChallenge = detailRes.json.data?.challenges.find(
      (c) => c.questionType === 'numeric',
    );
    const codeChallenge = detailRes.json.data?.challenges.find(
      (c) => c.questionType === 'code_output',
    );
    expect(numericChallenge).toBeDefined();
    expect(codeChallenge).toBeDefined();

    // Correct numeric submission
    const solveNum = await apiCall<{ evaluationStatus: string; challengeStatus: string }>(
      '/api/rpc/rpc_validate_challenge_response',
      {
        method: 'POST',
        cookie,
        body: {
          p_event_id: eventId,
          p_challenge_id: numericChallenge?.id,
          p_idempotency_key: randomUUID(),
          p_payload: { value: 443 },
        },
      },
    );
    expect(solveNum.status).toBe(200);
    expect(solveNum.json.data?.evaluationStatus).toBe('correct');
    expect(solveNum.json.data?.challengeStatus).toBe('solved');

    // Wrong code output submission
    const wrongCode = await apiCall<{ evaluationStatus: string; challengeStatus: string }>(
      '/api/rpc/rpc_validate_challenge_response',
      {
        method: 'POST',
        cookie,
        body: {
          p_event_id: eventId,
          p_challenge_id: codeChallenge?.id,
          p_idempotency_key: randomUUID(),
          p_payload: { output: '999' },
        },
      },
    );
    expect(wrongCode.status).toBe(200);
    expect(wrongCode.json.data?.evaluationStatus).toBe('incorrect');
    expect(wrongCode.json.data?.challengeStatus).toBe('in_progress');

    // Student blocked from organizer-only workspace RPC
    const forbiddenAdmin = await apiCall('/api/rpc/rpc_admin_get_builder_workspace', {
      method: 'POST',
      cookie,
      body: { p_event_id: eventId },
    });
    expect(forbiddenAdmin.status).toBe(403);
    expect(forbiddenAdmin.json.error?.message).toContain('FORBIDDEN');

    // Unknown/unlisted RPC blocked cleanly
    const unknownRpc = await apiCall('/api/rpc/rpc_drop_database', {
      method: 'POST',
      cookie,
      body: {},
    });
    expect(unknownRpc.status).toBe(404);

    // Logout revokes PostgreSQL session token
    const logout = await apiCall('/api/auth/logout', { method: 'POST', cookie, body: {} });
    expect(logout.status).toBe(200);

    const postLogout = await apiCall<{ session: unknown }>('/api/auth/session', { cookie });
    expect(postLogout.status).toBe(200);
    expect(postLogout.json.data?.session).toBeNull();
  });

  it('authenticates organizer admin account and loads builder workspace from PostgreSQL', async () => {
    const login = await apiCall('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@tekace.test', password: 'TekaceAdmin!2026' },
    });
    expect(login.status).toBe(200);
    const adminCookie = extractSessionCookie(login.headers.get('set-cookie'));

    const eventsRes = await apiCall<{
      authorized: boolean;
      events: Array<{ id: string; slug: string }>;
    }>('/api/rpc/rpc_admin_list_manageable_events', {
      method: 'POST',
      cookie: adminCookie,
      body: {},
    });
    expect(eventsRes.status).toBe(200);
    expect(eventsRes.json.data?.authorized).toBe(true);
    const firstEventId = eventsRes.json.data?.events[0]?.id ?? '';
    expect(firstEventId).toMatch(/^[0-9a-f-]{36}$/i);

    const workspaceRes = await apiCall<{
      levels: Array<unknown>;
      challenges: Array<unknown>;
    }>('/api/rpc/rpc_admin_get_builder_workspace', {
      method: 'POST',
      cookie: adminCookie,
      body: { p_event_id: firstEventId },
    });

    expect(workspaceRes.status).toBe(200);
    expect(workspaceRes.json.data?.levels.length).toBeGreaterThanOrEqual(2);
    expect(workspaceRes.json.data?.challenges.length).toBeGreaterThanOrEqual(7);
  });

  it('enforces brute-force rate limiting on /api/admin-auth/login and serves production SPA with security headers', async () => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const fail = await apiCall('/api/admin-auth/login', {
        method: 'POST',
        body: { email: 'playful-student@sritcbe.ac.in', password: 'WrongGuess!99' },
      });
      expect([401, 403]).toContain(fail.status);
    }

    const blocked = await apiCall('/api/admin-auth/login', {
      method: 'POST',
      body: { email: 'playful-student@sritcbe.ac.in', password: 'WrongGuess!99' },
    });
    expect(blocked.status).toBe(429);
    expect(blocked.json.error?.message).toContain('RATE_LIMITED');

    const tmpDist = mkdtempSync(join(tmpdir(), 'tekace-dist-'));
    let staticSrv: Server | undefined;
    try {
      writeFileSync(
        join(tmpDist, 'index.html'),
        '<!doctype html><html><body>TEKACE_SPA</body></html>',
      );
      if (!gateway) {
        throw new Error('Gateway uninitialized');
      }
      const staticHandler = createRequestHandler(gateway, {
        serveStatic: true,
        distDir: tmpDist,
      });
      staticSrv = createServer((req, res) => {
        void staticHandler(req, res);
      });
      await new Promise<void>((resolve) => {
        staticSrv?.listen(0, '127.0.0.1', () => {
          resolve();
        });
      });
      const port = (staticSrv.address() as AddressInfo).port;
      const spaRes = await fetch(`http://127.0.0.1:${String(port)}/team/dashboard`);
      expect(spaRes.status).toBe(200);
      expect(spaRes.headers.get('x-frame-options')).toBe('DENY');
      expect(spaRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(await spaRes.text()).toContain('TEKACE_SPA');

      const traversalRes = await fetch(`http://127.0.0.1:${String(port)}/../../../etc/passwd`);
      expect(traversalRes.status).toBe(200);
      expect(await traversalRes.text()).toContain('TEKACE_SPA');

      // Gzip compression check for static SPA payloads >= 512 bytes
      writeFileSync(join(tmpDist, 'bundle.js'), `console.log("${'x'.repeat(800)}");`);
      const gzRes = await fetch(`http://127.0.0.1:${String(port)}/bundle.js`, {
        headers: { 'Accept-Encoding': 'gzip' },
      });
      expect(gzRes.status).toBe(200);
      expect(gzRes.headers.get('content-encoding')).toBe('gzip');
    } finally {
      staticSrv?.close();
      rmSync(tmpDist, { recursive: true, force: true });
    }
  });

  it('supports all 13 event formats in DB, atomic starter seeding, Mystery Box auto-eval, and strips secret keywords', async () => {
    const adminRes = await fetch(`${baseUrl}/api/admin-auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@tekace.test',
        password: 'TekaceAdmin!2026',
      }),
    });
    expect(adminRes.status).toBe(200);
    const rawAdminCookie = adminRes.headers.get('set-cookie')?.split(';')[0] ?? '';
    expect(rawAdminCookie).toContain('tekace_admin_session=');

    const thirteenFormats = [
      'connection_game',
      'dumb_charades',
      'minute_to_win_it',
      'guess_the_logo',
      'mystery_box',
      'meme_creation',
      'ad_making',
      'treasure_hunt',
      'ghost_in_the_machine',
      'ai_apocalypse',
      'impossible_computer',
      'zero_internet_challenge',
      'code_red_60',
    ] as const;

    const createdIds: Array<{ format: string; id: string; slug: string }> = [];

    for (const fmt of thirteenFormats) {
      const def = getEventFormatDefinition(fmt);
      const slug = `${def.defaultSlug}-pgtest`;
      const createRes = await fetch(`${baseUrl}/api/rpc/rpc_admin_create_or_update_event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: rawAdminCookie,
          'X-Tekace-Portal': 'admin',
        },
        body: JSON.stringify({
          p_event_data: {
            title: def.defaultTitle,
            slug,
            description: def.conceptDescription,
            eventType: def.type,
            timerMode: def.defaultTimerMode,
            teamDurationSeconds: def.defaultTeamDurationSeconds,
            progressionMode: def.defaultProgressionMode,
            minTeamSize: 1,
            maxTeamSize: 4,
            status: 'live',
            leaderboardVisibility: 'public',
          },
        }),
      });
      const createJson = (await createRes.json()) as JsonApiEnvelope<{
        id: string;
        slug: string;
        eventType: string;
        teamDurationSeconds: number | null;
      }>;
      expect(createRes.status).toBe(200);
      expect(createJson.data?.eventType).toBe(fmt);
      if (fmt === 'code_red_60') {
        expect(createJson.data?.teamDurationSeconds).toBe(3600);
      }

      const evtId = createJson.data?.id ?? '';
      createdIds.push({ format: fmt, id: evtId, slug });

      if (def.starterLevels.length > 0 || def.starterActivities.length > 0) {
        const seedRes = await fetch(`${baseUrl}/api/rpc/rpc_admin_provision_event_template`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: rawAdminCookie,
            'X-Tekace-Portal': 'admin',
          },
          body: JSON.stringify({
            p_event_id: evtId,
            p_template: {
              levels: def.starterLevels,
              activities: def.starterActivities,
            },
          }),
        });
        const seedJson = (await seedRes.json()) as JsonApiEnvelope<{
          seededLevelsCount: number;
          seededChallengesCount: number;
          seededActivitiesCount: number;
        }>;
        expect(seedRes.status).toBe(200);
        expect(seedJson.data?.seededLevelsCount).toBe(def.starterLevels.length);
        expect(seedJson.data?.seededActivitiesCount).toBe(def.starterActivities.length);
      }
    }

    // Verify Mystery Box student station auto-evaluates partial keyword identification safely
    const mysteryEntry = createdIds.find((c) => c.format === 'mystery_box');
    expect(mysteryEntry).toBeDefined();
    if (!mysteryEntry) {
      throw new Error('Expected mystery_box event to be created');
    }
    const studentLogin = await apiCall('/api/auth/login', {
      method: 'POST',
      body: { email: 'nisha.test13@sritcbe.ac.in', password: 'test@123' },
    });
    expect(studentLogin.status).toBe(200);
    const studentCookie = extractSessionCookie(studentLogin.headers.get('set-cookie'));

    const joinRes = await apiCall('/api/rpc/rpc_create_team_with_join_code', {
      method: 'POST',
      cookie: studentCookie,
      body: { p_event_slug: mysteryEntry.slug, p_team_name: 'Tactile Squad' },
    });
    expect(joinRes.status).toBe(200);

    const actsRes = await apiCall<{
      activities: Array<{ id: string; code: string }>;
    }>('/api/rpc/rpc_get_team_activities', {
      method: 'POST',
      cookie: studentCookie,
      body: { p_event_id: mysteryEntry.id },
    });
    expect(actsRes.status).toBe(200);
    const mboxActId = actsRes.json.data?.activities[0]?.id ?? '';
    expect(mboxActId).toMatch(/^[0-9a-f-]{36}$/i);

    const detailRes = await apiCall<{
      activity: { evaluationConfig: Record<string, unknown> };
    }>('/api/rpc/rpc_get_team_activity_detail', {
      method: 'POST',
      cookie: studentCookie,
      body: { p_event_id: mysteryEntry.id, p_activity_id: mboxActId },
    });
    expect(detailRes.status).toBe(200);
    // Security invariant: secret requiredKeywords must be stripped before sending to student!
    expect(detailRes.json.data?.activity.evaluationConfig.requiredKeywords).toBeUndefined();

    const submitRes = await apiCall<{
      isResultReleased: boolean;
      awardedScore: number | null;
      status: string;
    }>('/api/rpc/rpc_save_or_submit_activity', {
      method: 'POST',
      cookie: studentCookie,
      body: {
        p_event_id: mysteryEntry.id,
        p_activity_id: mboxActId,
        p_idempotency_key: randomUUID(),
        p_mode: 'submit',
        p_response_data: { responseText: 'RJ45 Connector, RAM module, NVMe SSD' },
        p_external_links: [],
        p_attached_file_ids: [],
      },
    });
    expect(submitRes.status).toBe(200);
    expect(submitRes.json.data?.isResultReleased).toBe(true);
    expect(submitRes.json.data?.awardedScore).toBe(75);

    // Verify Guess the Logo: SVG starter + uploaded PNG logo round + authenticated inline asset serving
    const logoEntry = createdIds.find((c) => c.format === 'guess_the_logo');
    expect(logoEntry).toBeDefined();
    if (!logoEntry) {
      throw new Error('Expected guess_the_logo event to be created');
    }

    const svgRejectRes = await fetch(
      `${baseUrl}/api/storage/upload?bucket=event_task_assets&eventId=${logoEntry.id}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          Cookie: rawAdminCookie,
          'X-Tekace-Portal': 'admin',
          'X-File-Name': 'evil-xss.svg',
          'X-Declared-Mime': 'image/svg+xml',
        },
        body: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      },
    );
    expect(svgRejectRes.status).toBe(400);

    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
      0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90,
      0x77, 0x53, 0xde,
    ]);
    const uploadRes = await fetch(
      `${baseUrl}/api/storage/upload?bucket=event_task_assets&eventId=${logoEntry.id}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          Cookie: rawAdminCookie,
          'X-Tekace-Portal': 'admin',
          'X-File-Name': 'custom-brand.png',
          'X-Declared-Mime': 'image/png',
        },
        body: pngBytes,
      },
    );
    expect(uploadRes.status).toBe(200);
    const uploadedMeta = (await uploadRes.json()) as JsonApiEnvelope<{ id: string }>;
    const assetFileId = uploadedMeta.data?.id ?? '';
    expect(assetFileId).toMatch(/^[0-9a-f-]{36}$/i);

    const logoJoin = await apiCall('/api/rpc/rpc_create_team_with_join_code', {
      method: 'POST',
      cookie: studentCookie,
      body: { p_event_slug: logoEntry.slug, p_team_name: 'Logo Spotters' },
    });
    expect(logoJoin.status).toBe(200);

    const logoLevels = await apiCall<{ levels: Array<{ id: string }> }>(
      '/api/rpc/rpc_get_team_levels',
      {
        method: 'POST',
        cookie: studentCookie,
        body: { p_event_id: logoEntry.id },
      },
    );
    expect(logoLevels.status).toBe(200);
    const logoLevelId = logoLevels.json.data?.levels[0]?.id ?? '';
    expect(logoLevelId).toMatch(/^[0-9a-f-]{36}$/i);

    // Admin adds a custom uploaded logo challenge onto that level
    const customUpsert = await fetch(`${baseUrl}/api/rpc/rpc_admin_upsert_challenge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: rawAdminCookie,
        'X-Tekace-Portal': 'admin',
      },
      body: JSON.stringify({
        p_event_id: logoEntry.id,
        p_level_id: logoLevelId,
        p_challenge_meta: {
          title: 'Logo #4 · Custom Uploaded Emblem',
          instructions: 'Name the uploaded platform logo.',
          promptMarkdown: 'Identify the uploaded logo below.',
          questionType: 'text',
          evaluationMode: 'auto',
          difficulty: 'standard',
          isRequired: false,
          isPublished: true,
          maxPoints: 100,
          challengeConfig: {
            placeholder: 'Enter name...',
            visualPuzzle: {
              kind: 'logo_badge',
              assetFileId,
              title: 'Uploaded Custom Logo',
              caption: 'PNG uploaded by admin',
            },
          },
        },
        p_answer_config: {
          acceptedAnswers: ['CustomBrand'],
          trimWhitespace: true,
          caseSensitive: false,
        },
      }),
    });
    expect(customUpsert.status).toBe(200);

    const levelDetail = await apiCall<{
      challenges: Array<{ title: string; challengeConfig: Record<string, unknown> }>;
    }>('/api/rpc/rpc_get_team_level_detail', {
      method: 'POST',
      cookie: studentCookie,
      body: { p_level_id: logoLevelId },
    });
    expect(levelDetail.status).toBe(200);
    const dockerChg = levelDetail.json.data?.challenges.find(
      (c) => c.title.includes('Docker') || c.title.includes('Logo #1'),
    );
    expect(
      (dockerChg?.challengeConfig.visualPuzzle as { logoKey?: string } | undefined)?.logoKey,
    ).toBe('docker');
    const customChg = levelDetail.json.data?.challenges.find((c) =>
      c.title.includes('Custom Uploaded Emblem'),
    );
    expect(
      (customChg?.challengeConfig.visualPuzzle as { assetFileId?: string } | undefined)
        ?.assetFileId,
    ).toBe(assetFileId);

    // Unauthenticated inline asset request must fail 401; authenticated enrolled team must receive inline PNG
    const unauthAssetRes = await fetch(`${baseUrl}/api/storage/asset/${assetFileId}`);
    expect(unauthAssetRes.status).toBe(401);

    const authAssetRes = await fetch(`${baseUrl}/api/storage/asset/${assetFileId}`, {
      headers: { Cookie: studentCookie },
    });
    expect(authAssetRes.status).toBe(200);
    expect(authAssetRes.headers.get('content-type')).toBe('image/png');
    expect(authAssetRes.headers.get('content-disposition')).toContain('inline');
    expect(authAssetRes.headers.get('x-content-type-options')).toBe('nosniff');
    const returnedBuf = Buffer.from(await authAssetRes.arrayBuffer());
    expect(returnedBuf.equals(pngBytes)).toBe(true);

    // Verify accurate eventType/teamDurationSeconds propagation & Minute-to-Win-It simulation grading
    const minuteEntry = createdIds.find((c) => c.format === 'minute_to_win_it');
    const ghostEntry = createdIds.find((c) => c.format === 'ghost_in_the_machine');
    expect(minuteEntry).toBeDefined();
    expect(ghostEntry).toBeDefined();
    if (!minuteEntry || !ghostEntry) {
      throw new Error('Expected minute_to_win_it and ghost_in_the_machine events');
    }

    const minJoin = await apiCall('/api/rpc/rpc_create_team_with_join_code', {
      method: 'POST',
      cookie: studentCookie,
      body: { p_event_slug: minuteEntry.slug, p_team_name: 'Sprint Navigators' },
    });
    expect(minJoin.status).toBe(200);

    const minLevels = await apiCall<{
      event: { eventType: string; teamDurationSeconds: number | null };
      levels: Array<{ id: string }>;
    }>('/api/rpc/rpc_get_team_levels', {
      method: 'POST',
      cookie: studentCookie,
      body: { p_event_id: minuteEntry.id },
    });
    expect(minLevels.status).toBe(200);
    expect(minLevels.json.data?.event.eventType).toBe('minute_to_win_it');

    const minLevelId = minLevels.json.data?.levels[0]?.id ?? '';
    const minDetail = await apiCall<{
      event: { eventType: string; teamDurationSeconds: number | null };
      challenges: Array<{
        id: string;
        title: string;
        challengeConfig: { simulation?: { kind?: string } };
      }>;
    }>('/api/rpc/rpc_get_team_level_detail', {
      method: 'POST',
      cookie: studentCookie,
      body: { p_level_id: minLevelId },
    });
    expect(minDetail.status).toBe(200);
    expect(minDetail.json.data?.event.eventType).toBe('minute_to_win_it');
    const bigOChallenge = minDetail.json.data?.challenges.find((c) => c.title.includes('Big-O'));
    expect(bigOChallenge?.challengeConfig.simulation?.kind).toBe('minute_sprint_arrange');
    expect(
      (bigOChallenge?.challengeConfig as Record<string, unknown>).acceptedAnswers,
    ).toBeUndefined();

    const submitArranged = await apiCall<{ evaluationStatus: string; challengeStatus: string }>(
      '/api/rpc/rpc_validate_challenge_response',
      {
        method: 'POST',
        cookie: studentCookie,
        body: {
          p_event_id: minuteEntry.id,
          p_challenge_id: bigOChallenge?.id ?? '',
          p_idempotency_key: randomUUID(),
          p_payload: { text: 'O(1) -> O(log n) -> O(n) -> O(n log n) -> O(n^2)' },
        },
      },
    );
    expect(submitArranged.status).toBe(200);
    expect(submitArranged.json.data?.evaluationStatus).toBe('correct');
    expect(submitArranged.json.data?.challengeStatus).toBe('solved');

    // Submit a wrong response on Challenge #2 -> review remains locked & secret-free mid-event
    const secondMinChallenge = minDetail.json.data?.challenges.find(
      (c) => c.id !== bigOChallenge?.id,
    );
    if (secondMinChallenge) {
      const wrongMin = await apiCall<{ evaluationStatus: string }>(
        '/api/rpc/rpc_validate_challenge_response',
        {
          method: 'POST',
          cookie: studentCookie,
          body: {
            p_event_id: minuteEntry.id,
            p_challenge_id: secondMinChallenge.id,
            p_idempotency_key: randomUUID(),
            p_payload: { text: 'WrongPortGuess' },
          },
        },
      );
      expect(wrongMin.status).toBe(200);
      expect(wrongMin.json.data?.evaluationStatus).toBe('incorrect');
    }

    const lockedReview = await apiCall<{ reviewUnlocked: boolean; items: Array<unknown> }>(
      '/api/rpc/rpc_get_team_review_summary',
      {
        method: 'POST',
        cookie: studentCookie,
        body: { p_event_id: minuteEntry.id },
      },
    );
    expect(lockedReview.status).toBe(200);
    expect(lockedReview.json.data?.reviewUnlocked).toBe(false);
    expect(lockedReview.json.data?.items).toEqual([]);

    // Finish event -> unlocks Answer Review with both Correct & Incorrect breakdown + expected keys
    const completeMin = await apiCall<{ completed: boolean }>('/api/rpc/rpc_complete_team_event', {
      method: 'POST',
      cookie: studentCookie,
      body: { p_event_id: minuteEntry.id },
    });
    expect(completeMin.status).toBe(200);
    expect(completeMin.json.data?.completed).toBe(true);

    const unlockedReview = await apiCall<{
      reviewUnlocked: boolean;
      summary: { correctCount: number; incorrectCount: number };
      items: Array<{
        challengeId: string;
        attemptStatus: string;
        submittedAnswerSummary: string | null;
        expectedAnswerSummary: string | null;
      }>;
    }>('/api/rpc/rpc_get_team_review_summary', {
      method: 'POST',
      cookie: studentCookie,
      body: { p_event_id: minuteEntry.id },
    });
    expect(unlockedReview.status).toBe(200);
    expect(unlockedReview.json.data?.reviewUnlocked).toBe(true);
    expect(unlockedReview.json.data?.summary.correctCount).toBeGreaterThanOrEqual(1);
    const bigOReview = unlockedReview.json.data?.items.find(
      (i) => i.challengeId === bigOChallenge?.id,
    );
    expect(bigOReview?.attemptStatus).toBe('correct');
    expect(bigOReview?.expectedAnswerSummary).toContain('O(1)');
    if (secondMinChallenge) {
      expect(unlockedReview.json.data?.summary.incorrectCount).toBeGreaterThanOrEqual(1);
      const wrongReview = unlockedReview.json.data?.items.find(
        (i) => i.challengeId === secondMinChallenge.id,
      );
      expect(wrongReview?.attemptStatus).toBe('incorrect');
      expect(wrongReview?.submittedAnswerSummary).toBe('WrongPortGuess');
      expect(wrongReview?.expectedAnswerSummary).toBeTruthy();
    }

    const ghostBuilderRes = await fetch(`${baseUrl}/api/rpc/rpc_admin_get_builder_workspace`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: rawAdminCookie,
        'X-Tekace-Portal': 'admin',
      },
      body: JSON.stringify({ p_event_id: ghostEntry.id }),
    });
    expect(ghostBuilderRes.status).toBe(200);
    const ghostBuilderJson = (await ghostBuilderRes.json()) as JsonApiEnvelope<{
      event: { eventType: string; teamDurationSeconds: number | null };
      challenges: Array<{ challengeConfig: { simulation?: { kind?: string } } }>;
    }>;
    expect(ghostBuilderJson.data?.event.eventType).toBe('ghost_in_the_machine');
    expect(ghostBuilderJson.data?.challenges[0]?.challengeConfig.simulation?.kind).toBe(
      'forensic_terminal',
    );

    // Admin Cleanup Users & Cleanup Leaderboard end-to-end checks
    // 1. Students must be rejected 403 on admin cleanup RPCs
    const forbiddenDir = await apiCall('/api/rpc/rpc_admin_list_cleanup_directory', {
      method: 'POST',
      cookie: studentCookie,
      body: {},
    });
    expect(forbiddenDir.status).toBe(403);

    const forbiddenCleanBoard = await apiCall('/api/rpc/rpc_admin_cleanup_leaderboard', {
      method: 'POST',
      cookie: studentCookie,
      body: { p_event_id: minuteEntry.id },
    });
    expect(forbiddenCleanBoard.status).toBe(403);

    // 2. Provision & authenticate a throwaway campus account + check admin cleanup directory
    const provThrowaway = await fetch(`${baseUrl}/api/admin/students/provision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: rawAdminCookie,
        'X-Tekace-Portal': 'admin',
      },
      body: JSON.stringify({ emails: ['cleanup.test99@sritcbe.ac.in'] }),
    });
    expect(provThrowaway.status).toBe(200);

    const throwawayLogin = await apiCall<{ user: { id: string; email: string } }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: { email: 'cleanup.test99@sritcbe.ac.in', password: 'test@123' },
      },
    );
    expect(throwawayLogin.status).toBe(200);
    const throwawayCookie = extractSessionCookie(throwawayLogin.headers.get('set-cookie'));

    const dirRes = await fetch(`${baseUrl}/api/rpc/rpc_admin_list_cleanup_directory`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: rawAdminCookie,
        'X-Tekace-Portal': 'admin',
      },
      body: JSON.stringify({}),
    });
    expect(dirRes.status).toBe(200);
    const dirJson = (await dirRes.json()) as JsonApiEnvelope<{
      authorized: boolean;
      users: Array<{ userId: string; email: string | null }>;
      summary: { totalScoreEvents: number; participantCount: number };
    }>;
    expect(dirJson.data?.authorized).toBe(true);
    expect(dirJson.data?.summary.totalScoreEvents).toBeGreaterThanOrEqual(1);
    const throwawayUser = dirJson.data?.users.find(
      (u) => u.email === 'cleanup.test99@sritcbe.ac.in',
    );
    expect(throwawayUser).toBeDefined();

    // 3. Clean leaderboard for minuteEntry -> zeroes leaderboard & resets scores while keeping challenges
    const cleanBoardRes = await fetch(`${baseUrl}/api/rpc/rpc_admin_cleanup_leaderboard`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: rawAdminCookie,
        'X-Tekace-Portal': 'admin',
      },
      body: JSON.stringify({ p_event_id: minuteEntry.id }),
    });
    expect(cleanBoardRes.status).toBe(200);
    const cleanBoardJson = (await cleanBoardRes.json()) as JsonApiEnvelope<{
      cleaned: boolean;
      clearedEventsCount: number;
      clearedScoreEventsCount: number;
    }>;
    expect(cleanBoardJson.data?.cleaned).toBe(true);
    expect(cleanBoardJson.data?.clearedEventsCount).toBe(1);
    expect(cleanBoardJson.data?.clearedScoreEventsCount).toBeGreaterThanOrEqual(1);

    const boardAfterClean = await apiCall<{
      teamStandings: Array<{ effectiveScore: number }>;
    }>('/api/rpc/rpc_get_event_leaderboard', {
      method: 'POST',
      cookie: studentCookie,
      body: { p_event_slug: minuteEntry.slug },
    });
    expect(boardAfterClean.status).toBe(200);
    expect(boardAfterClean.json.data?.teamStandings[0]?.effectiveScore ?? 0).toBe(0);

    // 4. Clean throwaway student account safely via rpc_admin_cleanup_users
    const cleanUsersRes = await fetch(`${baseUrl}/api/rpc/rpc_admin_cleanup_users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: rawAdminCookie,
        'X-Tekace-Portal': 'admin',
      },
      body: JSON.stringify({
        p_mode: 'selected',
        p_user_ids: throwawayUser ? [throwawayUser.userId] : [],
      }),
    });
    const cleanUsersJson = (await cleanUsersRes.json()) as JsonApiEnvelope<{
      cleaned: boolean;
      deletedUsersCount: number;
    }>;
    expect(cleanUsersJson.error).toBeNull();
    expect(cleanUsersRes.status).toBe(200);
    expect(cleanUsersJson.data?.cleaned).toBe(true);
    expect(cleanUsersJson.data?.deletedUsersCount).toBe(1);

    // 5. Verify deleted account's session & DB record are purged while admin stays intact
    const invalidatedSession = await apiCall<{ session: unknown }>('/api/auth/session', {
      cookie: throwawayCookie,
    });
    expect(invalidatedSession.status).toBe(200);
    expect(invalidatedSession.json.data?.session).toBeNull();

    const invalidatedRpc = await apiCall('/api/rpc/rpc_resolve_team_portal_context', {
      method: 'POST',
      cookie: throwawayCookie,
      body: {},
    });
    expect(invalidatedRpc.status).toBe(401);

    const dirAfterRes = await fetch(`${baseUrl}/api/rpc/rpc_admin_list_cleanup_directory`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: rawAdminCookie,
        'X-Tekace-Portal': 'admin',
      },
      body: JSON.stringify({}),
    });
    expect(dirAfterRes.status).toBe(200);
    const dirAfterJson = (await dirAfterRes.json()) as JsonApiEnvelope<{
      users: Array<{ userId: string; email: string | null }>;
    }>;
    expect(dirAfterJson.data?.users.some((u) => u.userId === throwawayUser?.userId)).toBe(false);
  });
});
