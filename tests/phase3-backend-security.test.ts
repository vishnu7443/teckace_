import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  TeamPortalContextResponseSchema,
  TeamSubmissionsOverviewResponseSchema,
} from '@/schemas/teamPortal';
import { asRole, createMigratedTestDatabase } from './helpers/pglite-supabase';

const IDS = {
  superadmin: 'a0000000-0000-4000-8000-000000000001',
  playerA: 'a0000000-0000-4000-8000-000000000002',
  playerB: 'a0000000-0000-4000-8000-000000000003',
  playerDQ: 'a0000000-0000-4000-8000-000000000004',
  playerRemoved: 'a0000000-0000-4000-8000-000000000005',
  playerUnlinked: 'a0000000-0000-4000-8000-000000000006',

  org: 'b0000000-0000-4000-8000-000000000001',
  eventLive: 'c0000000-0000-4000-8000-000000000001',
  eventPublished: 'c0000000-0000-4000-8000-000000000002',
  eventUnauthorized: 'c0000000-0000-4000-8000-000000000003',

  teamA: 'd0000000-0000-4000-8000-000000000001',
  teamB: 'd0000000-0000-4000-8000-000000000002',
  teamDQ: 'd0000000-0000-4000-8000-000000000003',
  teamAEvent2: 'd0000000-0000-4000-8000-000000000004',

  lvl1: 'e0000000-0000-4000-8000-000000000001',
  lvl2: 'e0000000-0000-4000-8000-000000000002',
  chg1: 'f0000000-0000-4000-8000-000000000001',
} as const;

describe('Phase 3 backend team identity resolution & authorization RPC security', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createMigratedTestDatabase();

    await db.exec(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('${IDS.superadmin}', 'super@tekace.test', '{"display_name":"Super"}'),
        ('${IDS.playerA}', 'teama@tekace.test', '{"display_name":"Captain Alpha"}'),
        ('${IDS.playerB}', 'teamb@tekace.test', '{"display_name":"Captain Bravo"}'),
        ('${IDS.playerDQ}', 'dq@tekace.test', '{"display_name":"DQ Player"}'),
        ('${IDS.playerRemoved}', 'removed@tekace.test', '{"display_name":"Removed Player"}'),
        ('${IDS.playerUnlinked}', 'unlinked@tekace.test', '{"display_name":"Unlinked User"}');

      UPDATE public.profiles SET is_platform_superadmin = true WHERE id = '${IDS.superadmin}';

      INSERT INTO public.organizations (id, slug, name, created_by) VALUES
        ('${IDS.org}', 'tekace-org', 'TEKACE Association', '${IDS.superadmin}');

      INSERT INTO public.events (
        id, organization_id, slug, title, visibility, timer_mode, scheduled_end_at, allow_negative_team_score
      ) VALUES
        ('${IDS.eventLive}', '${IDS.org}', 'escape-live', 'Cyber Vault Live', 'public_listed', 'global_window', now() + interval '45 minutes', false),
        ('${IDS.eventPublished}', '${IDS.org}', 'upcoming-ctf', 'Upcoming CTF', 'invite_only', 'global_window', null, false),
        ('${IDS.eventUnauthorized}', '${IDS.org}', 'secret-event', 'Secret Event', 'invite_only', 'global_window', null, false);

      UPDATE public.events SET status = 'published' WHERE id IN ('${IDS.eventLive}', '${IDS.eventPublished}', '${IDS.eventUnauthorized}');
      UPDATE public.events SET status = 'live' WHERE id = '${IDS.eventLive}';

      INSERT INTO public.teams (id, event_id, name, status, disqualification_reason) VALUES
        ('${IDS.teamA}', '${IDS.eventLive}', 'Cipher Hawks', 'active', null),
        ('${IDS.teamB}', '${IDS.eventLive}', 'Packet Ninjas', 'active', null),
        ('${IDS.teamDQ}', '${IDS.eventLive}', 'Banned Squad', 'disqualified', 'Cheating confirmed'),
        ('${IDS.teamAEvent2}', '${IDS.eventPublished}', 'Cipher Hawks CTF', 'registered', null);

      INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status, removed_at) VALUES
        ('${IDS.eventLive}', '${IDS.teamA}', '${IDS.playerA}', 'captain', 'active', null),
        ('${IDS.eventLive}', '${IDS.teamB}', '${IDS.playerB}', 'captain', 'active', null),
        ('${IDS.eventLive}', '${IDS.teamDQ}', '${IDS.playerDQ}', 'captain', 'active', null),
        ('${IDS.eventLive}', '${IDS.teamA}', '${IDS.playerRemoved}', 'member', 'removed', now()),
        ('${IDS.eventPublished}', '${IDS.teamAEvent2}', '${IDS.playerA}', 'member', 'active', null);

      INSERT INTO public.levels (id, event_id, sort_order, code, title, is_published) VALUES
        ('${IDS.lvl1}', '${IDS.eventLive}', 1, 'L1', 'Firewall Gate', true),
        ('${IDS.lvl2}', '${IDS.eventLive}', 2, 'L2', 'Kernel Core', true);

      INSERT INTO public.challenges (id, event_id, level_id, sort_order, title, prompt_markdown, question_type, max_points, is_published) VALUES
        ('${IDS.chg1}', '${IDS.eventLive}', '${IDS.lvl1}', 1, 'Port Scan', 'Find open port', 'numeric', 100, true);

      INSERT INTO public.team_level_states (event_id, team_id, level_id, status, unlocked_at, completed_at) VALUES
        ('${IDS.eventLive}', '${IDS.teamA}', '${IDS.lvl1}', 'completed', now() - interval '10 minutes', now() - interval '2 minutes');

      INSERT INTO public.score_events (event_id, team_id, source_type, idempotency_key, points_delta, effective_elapsed_ms, reason) VALUES
        ('${IDS.eventLive}', '${IDS.teamA}', 'hint_penalty', 'h1', -20, 1000, 'Hint 1'),
        ('${IDS.eventLive}', '${IDS.teamA}', 'challenge_solve', 's1', 100, 2000, 'Solved L1'),
        ('${IDS.eventLive}', '${IDS.teamB}', 'challenge_solve', 's2', 250, 1500, 'Team B Score');

      INSERT INTO public.submissions (event_id, team_id, challenge_id, submitted_by_user_id, idempotency_key, attempt_number, payload, evaluation_status, raw_score, awarded_delta, feedback, effective_elapsed_ms) VALUES
        ('${IDS.eventLive}', '${IDS.teamA}', '${IDS.chg1}', '${IDS.playerA}', gen_random_uuid(), 1, '{"value":443}', 'correct', 100, 100, 'Verified', 2000),
        ('${IDS.eventLive}', '${IDS.teamB}', '${IDS.chg1}', '${IDS.playerB}', gen_random_uuid(), 1, '{"value":80}', 'incorrect', 0, 0, 'Team B Private Feedback', 1500);

      INSERT INTO public.announcements (event_id, title, body_markdown, severity, target_audience, target_team_id, is_pinned) VALUES
        ('${IDS.eventLive}', 'Welcome All', 'Stay tuned', 'info', 'all_participants', null, true),
        ('${IDS.eventLive}', 'Alpha Private Alert', 'Check terminal', 'warning', 'specific_team', '${IDS.teamA}', false),
        ('${IDS.eventLive}', 'Bravo Secret Alert', 'Only for Bravo', 'urgent', 'specific_team', '${IDS.teamB}', false);
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  it('rejects unauthenticated (anon) calls to team identity and submission RPCs', async () => {
    await expect(
      asRole(db, { role: 'anon' }, async (c) => {
        await c.query(`SELECT public.rpc_resolve_team_portal_context(null)`);
      }),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      asRole(db, { role: 'anon' }, async (c) => {
        await c.query(`SELECT public.rpc_get_team_submissions_overview(null)`);
      }),
    ).rejects.toThrow(/permission denied/i);

    // Public clock remains callable
    const serverTimeRes = await asRole(
      db,
      { role: 'anon' },
      async (c) =>
        (await c.query<{ now: string }>(`SELECT public.rpc_get_server_time() AS now`)).rows[0],
    );
    expect(serverTimeRes?.now).toBeTruthy();
  });

  it('resolves Team A strictly from auth.uid(), calculates dynamic values, and isolates Team B data', async () => {
    const rawContext = await asRole(
      db,
      { role: 'authenticated', userId: IDS.playerA },
      async (c) =>
        (
          await c.query<{ ctx: unknown }>(
            `SELECT public.rpc_resolve_team_portal_context(NULL) AS ctx`,
          )
        ).rows[0]?.ctx,
    );

    const parsed = TeamPortalContextResponseSchema.parse(rawContext);
    expect(parsed.resolutionStatus).toBe('eligible');
    expect(parsed.registrations).toHaveLength(2);
    expect(parsed.activeContext?.team.id).toBe(IDS.teamA);
    expect(parsed.activeContext?.team.name).toBe('Cipher Hawks');
    expect(parsed.activeContext?.event.title).toBe('Cyber Vault Live');
    expect(parsed.activeContext?.metrics.availableLevelsCount).toBe(2);
    expect(parsed.activeContext?.metrics.completedLevelsCount).toBe(1);
    expect(parsed.activeContext?.metrics.progressPct).toBe(50);
    expect(parsed.activeContext?.metrics.totalEarnedPoints).toBe(80);
    expect(parsed.activeContext?.metrics.remainingMs).toBeGreaterThan(0);

    // Announcements exclude Team B's private announcement
    const annTitles = parsed.activeContext?.announcements.map((a) => a.title) ?? [];
    expect(annTitles).toContain('Welcome All');
    expect(annTitles).toContain('Alpha Private Alert');
    expect(annTitles).not.toContain('Bravo Secret Alert');

    // Submissions overview returns ONLY Team A's submission
    const rawSubs = await asRole(
      db,
      { role: 'authenticated', userId: IDS.playerA },
      async (c) =>
        (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_get_team_submissions_overview($1) AS res`,
            [IDS.eventLive],
          )
        ).rows[0]?.res,
    );
    const parsedSubs = TeamSubmissionsOverviewResponseSchema.parse(rawSubs);
    expect(parsedSubs.authorized).toBe(true);
    expect(parsedSubs.submissions).toHaveLength(1);
    expect(parsedSubs.submissions[0]?.feedback).toBe('Verified');
  });

  it('denies access to unauthorized events even when requested explicitly', async () => {
    const rawContext = await asRole(
      db,
      { role: 'authenticated', userId: IDS.playerA },
      async (c) =>
        (
          await c.query<{ ctx: unknown }>(
            `SELECT public.rpc_resolve_team_portal_context($1) AS ctx`,
            [IDS.eventUnauthorized],
          )
        ).rows[0]?.ctx,
    );

    const parsed = TeamPortalContextResponseSchema.parse(rawContext);
    expect(parsed.resolutionStatus).toBe('unauthorized_event');
    expect(parsed.activeContext).toBeNull();
  });

  it('allows multi-event user to switch strictly between their own authorized registrations', async () => {
    const rawContext = await asRole(
      db,
      { role: 'authenticated', userId: IDS.playerA },
      async (c) =>
        (
          await c.query<{ ctx: unknown }>(
            `SELECT public.rpc_resolve_team_portal_context($1) AS ctx`,
            [IDS.eventPublished],
          )
        ).rows[0]?.ctx,
    );

    const parsed = TeamPortalContextResponseSchema.parse(rawContext);
    expect(parsed.resolutionStatus).toBe('eligible');
    expect(parsed.activeContext?.team.id).toBe(IDS.teamAEvent2);
    expect(parsed.activeContext?.team.memberRole).toBe('member');
    expect(parsed.activeContext?.metrics.availableLevelsCount).toBe(0);
    expect(parsed.activeContext?.metrics.remainingMs).toBeNull();
  });

  it('blocks disabled/disqualified teams, removed members, and unlinked accounts safely', async () => {
    // Disqualified team
    const dqCtx = TeamPortalContextResponseSchema.parse(
      await asRole(
        db,
        { role: 'authenticated', userId: IDS.playerDQ },
        async (c) =>
          (
            await c.query<{ ctx: unknown }>(
              `SELECT public.rpc_resolve_team_portal_context(NULL) AS ctx`,
            )
          ).rows[0]?.ctx,
      ),
    );
    expect(dqCtx.resolutionStatus).toBe('team_disabled');
    expect(dqCtx.activeContext).toBeNull();
    expect(dqCtx.statusDetail?.reason).toContain('Cheating confirmed');

    const dqSubs = TeamSubmissionsOverviewResponseSchema.parse(
      await asRole(
        db,
        { role: 'authenticated', userId: IDS.playerDQ },
        async (c) =>
          (
            await c.query<{ res: unknown }>(
              `SELECT public.rpc_get_team_submissions_overview(NULL) AS res`,
            )
          ).rows[0]?.res,
      ),
    );
    expect(dqSubs.authorized).toBe(false);
    expect(dqSubs.submissions).toEqual([]);

    // Removed member & unlinked account
    for (const userId of [IDS.playerRemoved, IDS.playerUnlinked]) {
      const ctx = TeamPortalContextResponseSchema.parse(
        await asRole(
          db,
          { role: 'authenticated', userId },
          async (c) =>
            (
              await c.query<{ ctx: unknown }>(
                `SELECT public.rpc_resolve_team_portal_context(NULL) AS ctx`,
              )
            ).rows[0]?.ctx,
        ),
      );
      expect(ctx.resolutionStatus).toBe('no_team_membership');
      expect(ctx.activeContext).toBeNull();
    }
  });

  it('freezes remainingMs cleanly when event transitions to paused', async () => {
    await db.query(`UPDATE public.events SET status = 'paused' WHERE id = $1`, [IDS.eventLive]);

    const pausedCtx = TeamPortalContextResponseSchema.parse(
      await asRole(
        db,
        { role: 'authenticated', userId: IDS.playerA },
        async (c) =>
          (
            await c.query<{ ctx: unknown }>(
              `SELECT public.rpc_resolve_team_portal_context($1) AS ctx`,
              [IDS.eventLive],
            )
          ).rows[0]?.ctx,
      ),
    );

    expect(pausedCtx.activeContext?.event.status).toBe('paused');
    expect(pausedCtx.activeContext?.metrics.remainingMs).toBeGreaterThan(0);

    // Restore live for clean state
    await db.query(`UPDATE public.events SET status = 'live' WHERE id = $1`, [IDS.eventLive]);
  });
});
