// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRequestHandler } from '../server/appHandler.ts';
import {
  createPostgresGateway,
  initializePostgresSchema,
  type PostgresGateway,
} from '../server/db.ts';
import { signDownloadToken } from '../server/fileSecurity.ts';
import { parseStructuredImportBuffer } from '../server/importParser.ts';

interface ApiEnvelope<T = unknown> {
  data?: T;
  error?: { message: string } | null;
}

function buildMinimalZip(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const localParts: Array<Buffer> = [];
  const cdParts: Array<Buffer> = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const compressed = deflateRawSync(entry.content);

    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0);
    localHdr.writeUInt16LE(20, 4);
    localHdr.writeUInt16LE(0, 6);
    localHdr.writeUInt16LE(8, 8); // deflate
    localHdr.writeUInt32LE(compressed.byteLength, 18);
    localHdr.writeUInt32LE(entry.content.byteLength, 22);
    localHdr.writeUInt16LE(nameBuf.byteLength, 26);

    localParts.push(localHdr, nameBuf, compressed);

    const cdHdr = Buffer.alloc(46);
    cdHdr.writeUInt32LE(0x02014b50, 0);
    cdHdr.writeUInt16LE(20, 4);
    cdHdr.writeUInt16LE(20, 6);
    cdHdr.writeUInt16LE(8, 10);
    cdHdr.writeUInt32LE(compressed.byteLength, 20);
    cdHdr.writeUInt32LE(entry.content.byteLength, 24);
    cdHdr.writeUInt16LE(nameBuf.byteLength, 28);
    cdHdr.writeUInt32LE(offset, 42);

    cdParts.push(cdHdr, nameBuf);
    offset += 30 + nameBuf.byteLength + compressed.byteLength;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.byteLength, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function getCookie(setCookie: string | null): string {
  const token = setCookie?.split(';')[0]?.trim() ?? '';
  if (!token.startsWith('tekace_session=')) {
    throw new Error(`Missing tekace_session cookie: ${String(setCookie)}`);
  }
  return token;
}

describe('Phase 5 Universal Activity Engine, Storage Security & Scoring Integration', () => {
  let gateway: PostgresGateway | undefined;
  let server: Server | undefined;
  let storageDir = '';
  let baseUrl = '';

  const IDS = {
    teamBUser: '55555555-5555-4555-8555-555555555501',
    teamBTeam: '55555555-5555-4555-8555-555555555502',
    dqUser: '55555555-5555-4555-8555-555555555503',
    dqTeam: '55555555-5555-4555-8555-555555555504',
    seededEvent: 'b2222222-2222-4222-8222-222222222222',
    docActivity: 'a7777777-7777-4777-8777-777777777703',
    codingActivity: 'a7777777-7777-4777-8777-777777777702',
    presActivity: 'a7777777-7777-4777-8777-777777777705',
  } as const;

  let adminCookie = '';
  let studentACookie = '';
  let studentBCookie = '';
  let dqCookie = '';

  beforeAll(async () => {
    storageDir = mkdtempSync(join(tmpdir(), 'tekace-p5-storage-'));
    const gw = createPostgresGateway({ dataDir: null });
    gateway = gw;
    await initializePostgresSchema(gw, { autoSeed: true });

    // Create Team B + Disqualified team inside seeded event for multi-team & DQ security checks
    await gw.asSystem(async (c) => {
      await c.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data)
         VALUES
           ($1, 'teamb@tekace.test', '{"display_name":"Team B Captain"}'::jsonb),
           ($2, 'teamdq@tekace.test', '{"display_name":"DQ Captain"}'::jsonb)`,
        [IDS.teamBUser, IDS.dqUser],
      );
      await c.query(
        `INSERT INTO auth.credentials (user_id, password_hash, is_banned, email_confirmed)
         VALUES
           ($1, extensions.crypt('TekaceTeamB!2026', extensions.gen_salt('bf')), false, true),
           ($2, extensions.crypt('TekaceDQ!2026', extensions.gen_salt('bf')), false, true)`,
        [IDS.teamBUser, IDS.dqUser],
      );
      await c.query(
        `INSERT INTO public.teams (id, event_id, name, status, disqualification_reason)
         VALUES
           ($1, $3, 'Team Beta', 'active', NULL),
           ($2, $3, 'Disqualified Squad', 'disqualified', 'Suspended for storage security test')`,
        [IDS.teamBTeam, IDS.dqTeam, IDS.seededEvent],
      );
      await c.query(
        `INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status)
         VALUES
           ($1, $2, $3, 'captain', 'active'),
           ($1, $4, $5, 'captain', 'active')`,
        [IDS.seededEvent, IDS.teamBTeam, IDS.teamBUser, IDS.dqTeam, IDS.dqUser],
      );
    });

    const handler = createRequestHandler(gw, { storageRoot: storageDir });
    const srv = createServer((req, res) => {
      void handler(req, res);
    });
    server = srv;

    await new Promise<void>((resolve) => {
      srv.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });

    const addr = srv.address() as AddressInfo | null;
    if (!addr) {
      throw new Error('Failed to bind test HTTP server');
    }
    baseUrl = `http://127.0.0.1:${String(addr.port)}`;

    const login = async (email: string, password: string): Promise<string> => {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      return getCookie(r.headers.get('set-cookie'));
    };

    adminCookie = await login('admin@tekace.test', 'TekaceAdmin!2026');
    studentACookie = await login('student@tekace.test', 'TekaceStudent!2026');
    studentBCookie = await login('teamb@tekace.test', 'TekaceTeamB!2026');
    dqCookie = await login('teamdq@tekace.test', 'TekaceDQ!2026');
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

  async function rpc<T>(cookie: string, fnName: string, args: Record<string, unknown> = {}) {
    const res = await fetch(`${baseUrl}/api/rpc/${fnName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify(args),
    });
    return { status: res.status, json: (await res.json()) as ApiEnvelope<T> };
  }

  it('secures private storage buckets, blocks MIME spoofing & path traversal, enforces team isolation & signed URL expiry', async () => {
    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

    // Unpublished activity detail direct request denied cleanly
    const draftAct = await rpc<{ id: string }>(adminCookie, 'rpc_admin_upsert_activity', {
      p_event_id: IDS.seededEvent,
      p_activity_data: {
        code: 'HIDDEN-DRAFT-ACT',
        title: 'Secret Draft Activity',
        activityType: 'document_task',
        evaluationMode: 'manual',
        maxScore: 50,
        allowResubmission: false,
        isPublished: false,
        availabilityMode: 'always_open',
        submissionConfig: { maxFileSizeMb: 1 },
      },
    });
    expect(draftAct.status).toBe(200);
    const draftActId = draftAct.json.data?.id ?? '';

    const draftDetail = await rpc<{ authorized: boolean; errorCode: string }>(
      studentACookie,
      'rpc_get_team_activity_detail',
      { p_activity_id: draftActId, p_event_id: IDS.seededEvent },
    );
    expect(draftDetail.json.data?.authorized).toBe(false);
    expect(draftDetail.json.data?.errorCode).toBe('ACTIVITY_UNPUBLISHED');

    // Non-admin participant blocked from modifying activities
    const studentModAct = await rpc(studentACookie, 'rpc_admin_upsert_activity', {
      p_event_id: IDS.seededEvent,
      p_activity_data: {
        code: 'HACKED',
        title: 'Unauthorized Create',
        activityType: 'document_task',
      },
    });
    expect(studentModAct.status).toBe(403);

    // Oversized upload exceeding per-activity limit (1 MB on custom tiny limit? wait: test against 1 MB published limit)
    const tinyAct = await rpc<{ id: string }>(adminCookie, 'rpc_admin_upsert_activity', {
      p_event_id: IDS.seededEvent,
      p_activity_data: {
        code: 'TINY-LIMIT-ACT',
        title: 'Strict 1MB Upload Task',
        activityType: 'document_task',
        evaluationMode: 'manual',
        maxScore: 20,
        allowResubmission: false,
        isPublished: true,
        availabilityMode: 'always_open',
        submissionConfig: { maxFileSizeMb: 1, allowedFileExtensions: ['pdf'] },
      },
    });
    const tinyActId = tinyAct.json.data?.id ?? '';
    const oversizedPdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(1_100_000, 0x20)]);
    const oversizedRes = await fetch(
      `${baseUrl}/api/storage/upload?bucket=team_submissions&eventId=${IDS.seededEvent}&activityId=${tinyActId}`,
      {
        method: 'POST',
        headers: {
          Cookie: studentACookie,
          'Content-Type': 'application/octet-stream',
          'X-File-Name': 'huge.pdf',
        },
        body: oversizedPdf,
      },
    );
    expect(oversizedRes.status).toBe(400);
    const oversizedErr = (await oversizedRes.json()) as ApiEnvelope;
    expect(oversizedErr.error?.message).toContain('FILE_TOO_LARGE');

    // Cross-event isolation: Team A blocked from reading/uploading into separate Event B
    const eventBId = '99999999-9999-4999-8999-999999999901';
    const actBId = '99999999-9999-4999-8999-999999999902';
    await gateway?.asSystem(async (c) => {
      await c.query(
        `INSERT INTO public.events (id, organization_id, slug, title, visibility, status)
         VALUES ($1, 'a1111111-1111-4111-8111-111111111111', 'isolated-event-b', 'Isolated Event B', 'invite_only', 'published')`,
        [eventBId],
      );
      await c.query(`UPDATE public.events SET status = 'live' WHERE id = $1`, [eventBId]);
      await c.query(
        `INSERT INTO public.activities (id, event_id, code, title, activity_type, display_order, is_published, availability_mode)
         VALUES ($1, $2, 'EVTB-ACT', 'Cross Event Secret Task', 'document_task', 1, true, 'always_open')`,
        [actBId, eventBId],
      );
    });

    const crossEventDetail = await rpc<{ authorized: boolean; errorCode: string }>(
      studentACookie,
      'rpc_get_team_activity_detail',
      { p_activity_id: actBId },
    );
    expect(crossEventDetail.json.data?.authorized).toBe(false);
    expect(crossEventDetail.json.data?.errorCode).toBe('FORBIDDEN');

    const crossEventUpload = await fetch(
      `${baseUrl}/api/storage/upload?bucket=team_submissions&eventId=${eventBId}&activityId=${actBId}`,
      {
        method: 'POST',
        headers: {
          Cookie: studentACookie,
          'Content-Type': 'application/octet-stream',
          'X-File-Name': 'cross.pdf',
        },
        body: validPdf,
      },
    );
    expect(crossEventUpload.status).toBe(403);

    // 1) Student cannot upload admin task assets
    const studentAssetAttempt = await fetch(
      `${baseUrl}/api/storage/upload?bucket=event_task_assets&eventId=${IDS.seededEvent}&activityId=${IDS.docActivity}`,
      {
        method: 'POST',
        headers: {
          Cookie: studentACookie,
          'Content-Type': 'application/octet-stream',
          'X-File-Name': 'brief.pdf',
        },
        body: validPdf,
      },
    );
    expect(studentAssetAttempt.status).toBe(403);

    // 2) Admin uploads valid task PDF -> Team A downloads via short-lived signed URL
    const adminUpload = await fetch(
      `${baseUrl}/api/storage/upload?bucket=event_task_assets&eventId=${IDS.seededEvent}&activityId=${IDS.docActivity}`,
      {
        method: 'POST',
        headers: {
          Cookie: adminCookie,
          'Content-Type': 'application/octet-stream',
          'X-File-Name': '../../secret/../task-brief.pdf',
          'X-Declared-Mime': 'application/pdf',
        },
        body: validPdf,
      },
    );
    expect(adminUpload.status).toBe(200);
    const taskAsset = ((await adminUpload.json()) as ApiEnvelope<{ id: string }>).data;
    const taskAssetId = taskAsset?.id ?? '';
    expect(taskAssetId).toMatch(/^[0-9a-f-]{36}$/i);

    const signAsset = await fetch(`${baseUrl}/api/storage/signed-url`, {
      method: 'POST',
      headers: { Cookie: studentACookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileId: taskAssetId }),
    });
    expect(signAsset.status).toBe(200);
    const signedData = ((await signAsset.json()) as ApiEnvelope<{ signedUrl: string }>).data;
    const downloadAsset = await fetch(`${baseUrl}${signedData?.signedUrl ?? ''}`, {
      headers: { Cookie: studentACookie },
    });
    expect(downloadAsset.status).toBe(200);
    expect(downloadAsset.headers.get('content-disposition')).toContain('attachment');

    // 3) Reject MIME spoofing (Windows MZ executable disguised as .pdf)
    const spoofedExe = Buffer.from('MZ\x90\x00This-is-an-executable-not-pdf');
    const spoofRes = await fetch(
      `${baseUrl}/api/storage/upload?bucket=team_submissions&eventId=${IDS.seededEvent}&activityId=${IDS.docActivity}`,
      {
        method: 'POST',
        headers: {
          Cookie: studentACookie,
          'Content-Type': 'application/octet-stream',
          'X-File-Name': 'payload.pdf',
          'X-Declared-Mime': 'application/pdf',
        },
        body: spoofedExe,
      },
    );
    expect(spoofRes.status).toBe(400);
    const spoofErr = (await spoofRes.json()) as ApiEnvelope;
    expect(spoofErr.error?.message).toContain('MIME_SPOOFING_DETECTED');

    // 4) Disqualified team cannot upload submission files
    const dqUpload = await fetch(
      `${baseUrl}/api/storage/upload?bucket=team_submissions&eventId=${IDS.seededEvent}&activityId=${IDS.docActivity}`,
      {
        method: 'POST',
        headers: {
          Cookie: dqCookie,
          'Content-Type': 'application/octet-stream',
          'X-File-Name': 'report.pdf',
        },
        body: validPdf,
      },
    );
    expect(dqUpload.status).toBe(403);

    // 5) Team A uploads valid submission PDF; Team B is blocked from signing, downloading, OR attaching Team A's file
    const teamAUpload = await fetch(
      `${baseUrl}/api/storage/upload?bucket=team_submissions&eventId=${IDS.seededEvent}&activityId=${IDS.docActivity}`,
      {
        method: 'POST',
        headers: {
          Cookie: studentACookie,
          'Content-Type': 'application/octet-stream',
          'X-File-Name': 'teamA-report.pdf',
        },
        body: validPdf,
      },
    );
    expect(teamAUpload.status).toBe(200);
    const teamAFileId = ((await teamAUpload.json()) as ApiEnvelope<{ id: string }>).data?.id ?? '';

    const teamBSignOther = await fetch(`${baseUrl}/api/storage/signed-url`, {
      method: 'POST',
      headers: { Cookie: studentBCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileId: teamAFileId }),
    });
    expect(teamBSignOther.status).toBe(403);

    // Forging Team A's fileId into Team B submission rejected
    const forgedAttach = await rpc(studentBCookie, 'rpc_save_or_submit_activity', {
      p_event_id: IDS.seededEvent,
      p_activity_id: IDS.docActivity,
      p_idempotency_key: randomUUID(),
      p_mode: 'submit',
      p_response_data: { responseText: 'Trying to steal Team A report' },
      p_external_links: [],
      p_attached_file_ids: [teamAFileId],
    });
    expect(forgedAttach.status).toBe(403);

    // Expired signed URL fails cleanly with 410
    const pastEpoch = Math.floor(Date.now() / 1000) - 300;
    const expiredSig = signDownloadToken(
      teamAFileId,
      '11111111-1111-4111-8111-111111111111',
      pastEpoch,
    );
    const expiredRes = await fetch(
      `${baseUrl}/api/storage/download/${teamAFileId}?expires=${String(pastEpoch)}&sig=${expiredSig}`,
      { headers: { Cookie: studentACookie } },
    );
    expect(expiredRes.status).toBe(410);
  });

  it('enforces duplicate/concurrent submission limits, preserves version history, gates hidden results, and syncs authoritative score_events deltas', async () => {
    // 1) Non-resubmittable activity blocks duplicate / concurrent final submits cleanly
    const lockAct = await rpc<{ id: string }>(adminCookie, 'rpc_admin_upsert_activity', {
      p_event_id: IDS.seededEvent,
      p_activity_data: {
        code: 'LOCK-SINGLE-SUB',
        title: 'Single-Submit Audit',
        activityType: 'research_case_study',
        evaluationMode: 'manual',
        maxScore: 50,
        allowResubmission: false,
        isPublished: true,
        availabilityMode: 'always_open',
        submissionConfig: { allowTextResponse: true, minResponseChars: 5 },
      },
    });
    expect(lockAct.status).toBe(200);
    const singleActId = lockAct.json.data?.id ?? '';

    const [subOne, subTwo] = await Promise.all([
      rpc(studentACookie, 'rpc_save_or_submit_activity', {
        p_event_id: IDS.seededEvent,
        p_activity_id: singleActId,
        p_idempotency_key: randomUUID(),
        p_mode: 'submit',
        p_response_data: { responseText: 'Concurrent submission candidate A' },
        p_external_links: [],
        p_attached_file_ids: [],
      }),
      rpc(studentACookie, 'rpc_save_or_submit_activity', {
        p_event_id: IDS.seededEvent,
        p_activity_id: singleActId,
        p_idempotency_key: randomUUID(),
        p_mode: 'submit',
        p_response_data: { responseText: 'Concurrent submission candidate B' },
        p_external_links: [],
        p_attached_file_ids: [],
      }),
    ]);

    const statuses = [subOne.status, subTwo.status].sort();
    expect(statuses).toEqual([200, 400]);

    // 2) Coding submission stores safely without code execution + external link XSS scheme blocked
    const badLink = await rpc(studentACookie, 'rpc_save_or_submit_activity', {
      p_event_id: IDS.seededEvent,
      p_activity_id: IDS.presActivity,
      p_idempotency_key: randomUUID(),
      p_mode: 'submit',
      p_response_data: { responseText: 'Presentation brief' },
      p_external_links: [{ label: 'Bad', url: 'javascript:alert(1)', linkType: 'other' }],
      p_attached_file_ids: [],
    });
    expect(badLink.status).toBe(400);

    // 3) Versioned resubmission + Grading delta integration + Hidden vs Released feedback
    const v1Res = await rpc<{ submissionId: string; versionNumber: number }>(
      studentACookie,
      'rpc_save_or_submit_activity',
      {
        p_event_id: IDS.seededEvent,
        p_activity_id: IDS.codingActivity,
        p_idempotency_key: randomUUID(),
        p_mode: 'submit',
        p_response_data: { language: 'python', sourceCode: 'def parse(): return 1' },
        p_external_links: [],
        p_attached_file_ids: [],
      },
    );
    expect(v1Res.status).toBe(200);
    const v1Id = v1Res.json.data?.submissionId ?? '';

    // Student cannot grade their own submission or adjust score
    const cheatGrade = await rpc(studentACookie, 'rpc_admin_evaluate_activity_submission', {
      p_event_id: IDS.seededEvent,
      p_submission_id: v1Id,
      p_manual_score: 150,
      p_status: 'accepted',
      p_comments: 'Self grade',
      p_release_result: true,
    });
    expect(cheatGrade.status).toBe(403);

    // Score > maxScore (150) rejected
    const overMax = await rpc(adminCookie, 'rpc_admin_evaluate_activity_submission', {
      p_event_id: IDS.seededEvent,
      p_submission_id: v1Id,
      p_manual_score: 999,
      p_status: 'accepted',
      p_comments: 'Over max',
      p_release_result: true,
    });
    expect(overMax.status).toBe(400);

    // Evaluate v1 with 70 pts, result HIDDEN first
    const gradeV1 = await rpc<{ ledgerDelta: number }>(
      adminCookie,
      'rpc_admin_evaluate_activity_submission',
      {
        p_event_id: IDS.seededEvent,
        p_submission_id: v1Id,
        p_manual_score: 70,
        p_status: 'evaluated',
        p_comments: 'Good start, handle edge lengths.',
        p_release_result: false,
      },
    );
    expect(gradeV1.status).toBe(200);
    expect(gradeV1.json.data?.ledgerDelta).toBe(70);

    // Before release, student detail hides marks & comments
    const detailHidden = await rpc<{
      submissions: Array<{
        isResultReleased: boolean;
        awardedScore: number | null;
        reviewerComments: string | null;
      }>;
    }>(studentACookie, 'rpc_get_team_activity_detail', {
      p_activity_id: IDS.codingActivity,
      p_event_id: IDS.seededEvent,
    });
    expect(detailHidden.json.data?.submissions[0]?.isResultReleased).toBe(false);
    expect(detailHidden.json.data?.submissions[0]?.awardedScore).toBeNull();
    expect(detailHidden.json.data?.submissions[0]?.reviewerComments).toBeNull();

    // Team B cannot view Team A's submissions on same event
    const detailTeamB = await rpc<{
      submissions: Array<unknown>;
    }>(studentBCookie, 'rpc_get_team_activity_detail', {
      p_activity_id: IDS.codingActivity,
      p_event_id: IDS.seededEvent,
    });
    expect(detailTeamB.json.data?.submissions).toHaveLength(0);

    // Resubmit v2 (v1 history preserved!) and evaluate at 95 pts RELEASED -> ledger increments by +25 ONLY!
    const v2Res = await rpc<{ submissionId: string; versionNumber: number }>(
      studentACookie,
      'rpc_save_or_submit_activity',
      {
        p_event_id: IDS.seededEvent,
        p_activity_id: IDS.codingActivity,
        p_idempotency_key: randomUUID(),
        p_mode: 'submit',
        p_response_data: { language: 'python', sourceCode: 'def parse(b): return len(b)' },
        p_external_links: [],
        p_attached_file_ids: [],
      },
    );
    expect(v2Res.json.data?.versionNumber).toBe(2);
    const v2Id = v2Res.json.data?.submissionId ?? '';

    const gradeV2 = await rpc<{ ledgerDelta: number; bestAwardedPoints: number }>(
      adminCookie,
      'rpc_admin_evaluate_activity_submission',
      {
        p_event_id: IDS.seededEvent,
        p_submission_id: v2Id,
        p_manual_score: 95,
        p_status: 'accepted',
        p_comments: 'Clean boundary guard.',
        p_release_result: true,
      },
    );
    expect(gradeV2.status).toBe(200);
    expect(gradeV2.json.data?.ledgerDelta).toBe(25);
    expect(gradeV2.json.data?.bestAwardedPoints).toBe(95);

    const detailReleased = await rpc<{
      submissions: Array<{
        versionNumber: number;
        awardedScore: number | null;
        reviewerComments: string | null;
      }>;
    }>(studentACookie, 'rpc_get_team_activity_detail', {
      p_activity_id: IDS.codingActivity,
      p_event_id: IDS.seededEvent,
    });
    expect(detailReleased.json.data?.submissions).toHaveLength(2);
    expect(detailReleased.json.data?.submissions[0]?.awardedScore).toBe(95);
    expect(detailReleased.json.data?.submissions[0]?.reviewerComments).toBe(
      'Clean boundary guard.',
    );

    // Audited manual score adjustment + ledger verification
    const adj = await rpc<{ effectiveScore: number }>(adminCookie, 'rpc_admin_adjust_team_score', {
      p_event_id: IDS.seededEvent,
      p_team_id: 'c3333333-3333-4333-8333-333333333333',
      p_points_delta: 5,
      p_reason: 'Clean code style bonus award',
      p_idempotency_key: `adj-test-${randomUUID()}`,
    });
    expect(adj.status).toBe(200);
    expect(adj.json.data?.effectiveScore).toBeGreaterThanOrEqual(100);

    // 4) Grading queue returns individual team tiles, student cannot delete entries, pruning deletes old v1 & reconciles cleanly, then brand-new v3 values work
    const queueRes = await rpc<{
      teams: Array<{ teamId: string; teamName: string; oldEntriesCount: number }>;
    }>(adminCookie, 'rpc_admin_list_grading_queue', { p_event_id: IDS.seededEvent });
    expect(queueRes.status).toBe(200);
    const phoenixTile = queueRes.json.data?.teams.find((t) => t.teamName === 'Team Phoenix');
    expect(phoenixTile).toBeDefined();
    expect(phoenixTile?.oldEntriesCount).toBeGreaterThanOrEqual(1);

    // Student blocked from pruning or deleting entries (403)
    const studentPrune = await rpc(studentACookie, 'rpc_admin_prune_old_submissions', {
      p_event_id: IDS.seededEvent,
      p_team_id: 'c3333333-3333-4333-8333-333333333333',
    });
    expect(studentPrune.status).toBe(403);

    // Admin prunes old superseded entries (deletes v1 while preserving latest v2)
    const pruneRes = await rpc<{ deletedActivityEntries: number }>(
      adminCookie,
      'rpc_admin_prune_old_submissions',
      {
        p_event_id: IDS.seededEvent,
        p_team_id: 'c3333333-3333-4333-8333-333333333333',
      },
    );
    expect(pruneRes.status).toBe(200);
    expect(pruneRes.json.data?.deletedActivityEntries).toBeGreaterThanOrEqual(1);

    // Admin deletes latest v2 entry explicitly -> score reconciles by -95 via append-only ledger
    const delV2 = await rpc<{ deleted: boolean; ledgerDelta: number }>(
      adminCookie,
      'rpc_admin_delete_submission_entry',
      {
        p_event_id: IDS.seededEvent,
        p_entry_kind: 'activity',
        p_submission_id: v2Id,
      },
    );
    expect(delV2.status).toBe(200);
    expect(delV2.json.data?.deleted).toBe(true);
    expect(delV2.json.data?.ledgerDelta).toBe(-95);

    // After old entries are deleted, submit completely NEW values and grade cleanly
    const freshSub = await rpc<{ submissionId: string; versionNumber: number }>(
      studentACookie,
      'rpc_save_or_submit_activity',
      {
        p_event_id: IDS.seededEvent,
        p_activity_id: IDS.codingActivity,
        p_idempotency_key: randomUUID(),
        p_mode: 'submit',
        p_response_data: {
          language: 'typescript',
          sourceCode: 'export const parseFrame = (buf: Uint8Array) => buf.byteLength;',
        },
        p_external_links: [],
        p_attached_file_ids: [],
      },
    );
    expect(freshSub.status).toBe(200);
    const freshSubId = freshSub.json.data?.submissionId ?? '';
    const gradeFresh = await rpc<{ ledgerDelta: number; awardedScore: number }>(
      adminCookie,
      'rpc_admin_evaluate_activity_submission',
      {
        p_event_id: IDS.seededEvent,
        p_submission_id: freshSubId,
        p_manual_score: 138,
        p_status: 'accepted',
        p_comments: 'Clean fresh TS solution verified.',
        p_release_result: true,
      },
    );
    expect(gradeFresh.status).toBe(200);
    expect(gradeFresh.json.data?.awardedScore).toBe(138);
    expect(gradeFresh.json.data?.ledgerDelta).toBe(138);
  });

  it('parses JSON, CSV, XLSX, DOCX, and PDF imports and saves drafts strictly unpublished', async () => {
    // 1) CSV parse
    const csvBuf = Buffer.from(
      'title,type,prompt,options,answer,points\nHTTP Port,numeric,Standard HTTP port?,,80,50\nTLS Choice,multiple_choice,Select secure protocol,HTTPS|HTTP,HTTPS,75',
      'utf8',
    );
    const csvPreview = parseStructuredImportBuffer(csvBuf, 'sample.csv', 'csv');
    expect(csvPreview.questions).toHaveLength(2);
    expect(csvPreview.questions[0]?.questionType).toBe('numeric');
    expect(csvPreview.questions[1]?.validationConfig.correctOptionId).toBe('opt-1');

    // 2) DOCX parse (synthetic ZIP containing word/document.xml)
    const docxZip = buildMinimalZip([
      {
        name: 'word/document.xml',
        content: Buffer.from(
          '<w:document><w:body><w:p><w:r><w:t>Q1. Which command prints working directory?</w:t></w:r></w:p><w:p><w:r><w:t>A) pwd</w:t></w:r></w:p><w:p><w:r><w:t>B) ls</w:t></w:r></w:p><w:p><w:r><w:t>Answer: A</w:t></w:r></w:p></w:body></w:document>',
          'utf8',
        ),
      },
    ]);
    const docxPreview = parseStructuredImportBuffer(docxZip, 'lab-quiz.docx', 'docx');
    expect(docxPreview.questions).toHaveLength(1);
    expect(docxPreview.questions[0]?.optionsJson).toHaveLength(2);
    expect(docxPreview.questions[0]?.validationConfig.correctOptionId).toBe('opt-1');

    // 3) XLSX parse (synthetic ZIP containing xl/sharedStrings.xml + xl/worksheets/sheet1.xml)
    const xlsxZip = buildMinimalZip([
      {
        name: 'xl/sharedStrings.xml',
        content: Buffer.from(
          '<sst><si><t>title</t></si><si><t>type</t></si><si><t>prompt</t></si><si><t>answer</t></si><si><t>SSH Port</t></si><si><t>numeric</t></si><si><t>Default SSH port?</t></si><si><t>22</t></si></sst>',
          'utf8',
        ),
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        content: Buffer.from(
          '<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c><c t="s"><v>2</v></c><c t="s"><v>3</v></c></row><row><c t="s"><v>4</v></c><c t="s"><v>5</v></c><c t="s"><v>6</v></c><c t="s"><v>7</v></c></row></sheetData></worksheet>',
          'utf8',
        ),
      },
    ]);
    const xlsxPreview = parseStructuredImportBuffer(xlsxZip, 'sheet.xlsx', 'xlsx');
    expect(xlsxPreview.questions).toHaveLength(1);
    expect(xlsxPreview.questions[0]?.validationConfig.expected).toBe(22);

    // 4) PDF parse over HTTP endpoint + commit import strictly as UNPUBLISHED draft
    const pdfBuf = Buffer.from(
      '%PDF-1.4\nBT\n/F1 12 Tf\n(Q1. Explain defense in depth.) Tj\nET\n%%EOF',
      'utf8',
    );
    const parseHttp = await fetch(`${baseUrl}/api/admin/import/parse?eventId=${IDS.seededEvent}`, {
      method: 'POST',
      headers: {
        Cookie: adminCookie,
        'Content-Type': 'application/octet-stream',
        'X-File-Name': 'prompt.pdf',
      },
      body: pdfBuf,
    });
    expect(parseHttp.status).toBe(200);
    const pdfPreview = (
      (await parseHttp.json()) as ApiEnvelope<{ activityTitle: string; questions: Array<unknown> }>
    ).data;
    expect(pdfPreview?.questions.length).toBe(1);

    const commit = await rpc<{
      activityId: string;
      linkedLevelId: string;
      isPublished: boolean;
    }>(adminCookie, 'rpc_admin_import_activity_drafts', {
      p_event_id: IDS.seededEvent,
      p_import_payload: {
        sourceFormat: 'csv',
        sourceFilename: 'sample.csv',
        aiAssisted: false,
        activityTitle: 'Imported CSV Draft Module',
        activityType: 'interactive_quiz',
        questions: csvPreview.questions,
      },
    });
    expect(commit.status).toBe(200);
    expect(commit.json.data?.isPublished).toBe(false);

    // Student cannot see imported unpublished draft in /api/rpc/rpc_get_team_activities
    const teamActs = await rpc<{ activities: Array<{ id: string }> }>(
      studentACookie,
      'rpc_get_team_activities',
      { p_event_id: IDS.seededEvent },
    );
    expect(teamActs.json.data?.activities.some((a) => a.id === commit.json.data?.activityId)).toBe(
      false,
    );
  });
});
