import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, createMigratedTestDatabase } from './helpers/pglite-supabase';

const IDS = {
  superadmin: '00000000-0000-4000-8000-000000000001',
  orgAOwner: '00000000-0000-4000-8000-000000000002',
  orgBOwner: '00000000-0000-4000-8000-000000000003',
  event1Admin: '00000000-0000-4000-8000-000000000004',
  playerA1: '00000000-0000-4000-8000-000000000005',
  playerA2: '00000000-0000-4000-8000-000000000006',
  playerB1: '00000000-0000-4000-8000-000000000007',
  removedMember: '00000000-0000-4000-8000-000000000008',
  grader1: '00000000-0000-4000-8000-000000000009',
  proctor1: '00000000-0000-4000-8000-000000000010',
  playerDQ: '00000000-0000-4000-8000-000000000011',

  orgA: '10000000-0000-4000-8000-000000000001',
  orgB: '10000000-0000-4000-8000-000000000002',

  event1: '20000000-0000-4000-8000-000000000001',
  event2Private: '20000000-0000-4000-8000-000000000002',
  eventDraft: '20000000-0000-4000-8000-000000000003',

  teamA: '30000000-0000-4000-8000-000000000001',
  teamB: '30000000-0000-4000-8000-000000000002',
  teamDisqualified: '30000000-0000-4000-8000-000000000003',
  teamEvent2: '30000000-0000-4000-8000-000000000004',

  level1Unlocked: '40000000-0000-4000-8000-000000000001',
  level2Locked: '40000000-0000-4000-8000-000000000002',

  chg1Pub: '50000000-0000-4000-8000-000000000001',
  chg1Unpub: '50000000-0000-4000-8000-000000000002',
  chg2Locked: '50000000-0000-4000-8000-000000000003',

  hint1Pub: '60000000-0000-4000-8000-000000000001',
  hint1UnpubChg: '60000000-0000-4000-8000-000000000002',

  subTeamA: '70000000-0000-4000-8000-000000000001',
  subTeamB: '70000000-0000-4000-8000-000000000002',

  annAll: '80000000-0000-4000-8000-000000000001',
  annTeamA: '80000000-0000-4000-8000-000000000002',
  annTeamB: '80000000-0000-4000-8000-000000000003',
} as const;

describe('Database security, RLS isolation, constraints & immutability', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createMigratedTestDatabase();

    // Seed auth users (tests handle_new_auth_user trigger including spoofed superadmin claim)
    await db.exec(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('${IDS.superadmin}', 'super@tekace.test', '{"display_name":"Super Admin"}'),
        ('${IDS.orgAOwner}', 'orga@tekace.test', '{"display_name":"Org A Owner"}'),
        ('${IDS.orgBOwner}', 'orgb@tekace.test', '{"display_name":"Org B Owner"}'),
        ('${IDS.event1Admin}', 'evadmin@tekace.test', '{"display_name":"Event 1 Admin"}'),
        ('${IDS.playerA1}', 'a1@tekace.test', '{"display_name":"Player A1","is_platform_superadmin":true}'),
        ('${IDS.playerA2}', 'a2@tekace.test', '{"display_name":"Player A2"}'),
        ('${IDS.playerB1}', 'b1@tekace.test', '{"display_name":"Player B1"}'),
        ('${IDS.removedMember}', 'removed@tekace.test', '{"display_name":"Removed User"}'),
        ('${IDS.grader1}', 'grader@tekace.test', '{"display_name":"Event Grader"}'),
        ('${IDS.proctor1}', 'proctor@tekace.test', '{"display_name":"Event Proctor"}'),
        ('${IDS.playerDQ}', 'dq@tekace.test', '{"display_name":"DQ Player"}');

      -- Elevate designated superadmin solely as trusted postgres owner
      UPDATE public.profiles SET is_platform_superadmin = true WHERE id = '${IDS.superadmin}';

      INSERT INTO public.organizations (id, slug, name, created_by) VALUES
        ('${IDS.orgA}', 'org-alpha', 'Association Alpha', '${IDS.superadmin}'),
        ('${IDS.orgB}', 'org-beta', 'Association Beta', '${IDS.superadmin}');

      INSERT INTO public.organization_members (organization_id, user_id, role) VALUES
        ('${IDS.orgA}', '${IDS.orgAOwner}', 'org_owner'),
        ('${IDS.orgB}', '${IDS.orgBOwner}', 'org_owner');

      INSERT INTO public.events (id, organization_id, slug, title, visibility, leaderboard_visibility, allow_negative_team_score) VALUES
        ('${IDS.event1}', '${IDS.orgA}', 'vault-2026', 'Cyber Vault 2026', 'public_listed', 'public', false),
        ('${IDS.event2Private}', '${IDS.orgB}', 'beta-internal', 'Beta Internal', 'invite_only', 'participants_only', false),
        ('${IDS.eventDraft}', '${IDS.orgA}', 'draft-event', 'Hidden Draft', 'public_listed', 'hidden', false);

      -- Transition event1 & event2Private through legal lifecycle to 'live'
      UPDATE public.events SET status = 'published' WHERE id IN ('${IDS.event1}', '${IDS.event2Private}');
      UPDATE public.events SET status = 'live' WHERE id IN ('${IDS.event1}', '${IDS.event2Private}');

      INSERT INTO public.event_staff (event_id, user_id, role, assigned_by) VALUES
        ('${IDS.event1}', '${IDS.event1Admin}', 'event_admin', '${IDS.orgAOwner}'),
        ('${IDS.event1}', '${IDS.grader1}', 'grader', '${IDS.event1Admin}'),
        ('${IDS.event1}', '${IDS.proctor1}', 'proctor', '${IDS.event1Admin}');

      INSERT INTO public.teams (id, event_id, name, status, disqualification_reason) VALUES
        ('${IDS.teamA}', '${IDS.event1}', 'Team Alpha', 'active', null),
        ('${IDS.teamB}', '${IDS.event1}', 'Team Bravo', 'active', null),
        ('${IDS.teamDisqualified}', '${IDS.event1}', 'Team DQ', 'disqualified', 'Rule violation during dry run'),
        ('${IDS.teamEvent2}', '${IDS.event2Private}', 'Beta Squad', 'active', null);
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  it('prevents privilege escalation via signup metadata and column-level updates', async () => {
    // Player A1 tried to spoof is_platform_superadmin = true in auth metadata
    const profileRes = await db.query<{ is_platform_superadmin: boolean }>(
      `SELECT is_platform_superadmin FROM public.profiles WHERE id = $1`,
      [IDS.playerA1],
    );
    expect(profileRes.rows[0]?.is_platform_superadmin).toBe(false);

    // Permitted: Player A1 can update own display_name
    await asRole(db, { role: 'authenticated', userId: IDS.playerA1 }, async (c) => {
      await c.query(`UPDATE public.profiles SET display_name = 'Player A1 Updated' WHERE id = $1`, [
        IDS.playerA1,
      ]);
    });

    // Denied: Player A1 cannot update is_platform_superadmin
    await expect(
      asRole(db, { role: 'authenticated', userId: IDS.playerA1 }, async (c) => {
        await c.query(`UPDATE public.profiles SET is_platform_superadmin = true WHERE id = $1`, [
          IDS.playerA1,
        ]);
      }),
    ).rejects.toThrow(/permission denied/i);

    // Denied: Player A1 cannot self-insert into event_staff or organization_members
    await expect(
      asRole(db, { role: 'authenticated', userId: IDS.playerA1 }, async (c) => {
        await c.query(
          `INSERT INTO public.event_staff (event_id, user_id, role) VALUES ($1, $2, 'event_admin')`,
          [IDS.event1, IDS.playerA1],
        );
      }),
    ).rejects.toThrow(/row-level security/i);
  });

  it('enforces team constraints, disqualifications, cross-event FKs, and single-team-per-event uniqueness', async () => {
    // Set disqualification reason cleanly & verify check constraint blocks empty reason
    await expect(
      db.query(
        `INSERT INTO public.teams (event_id, name, status) VALUES ($1, 'Bad DQ Team', 'disqualified')`,
        [IDS.event1],
      ),
    ).rejects.toThrow(/chk_teams_disqualified_reason/i);

    // Check constraint rejects 'removed' without removed_at timestamp
    await expect(
      db.query(
        `INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status)
         VALUES ($1, $2, $3, 'member', 'removed')`,
        [IDS.event1, IDS.teamA, IDS.removedMember],
      ),
    ).rejects.toThrow(/chk_team_members_removed_at/i);

    await db.exec(`
      INSERT INTO public.team_secrets (team_id, event_id, join_code_hash) VALUES
        ('${IDS.teamA}', '${IDS.event1}', 'hashed_secret_a'),
        ('${IDS.teamB}', '${IDS.event1}', 'hashed_secret_b');

      INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status, removed_at) VALUES
        ('${IDS.event1}', '${IDS.teamA}', '${IDS.playerA1}', 'captain', 'active', null),
        ('${IDS.event1}', '${IDS.teamA}', '${IDS.playerA2}', 'member', 'active', null),
        ('${IDS.event1}', '${IDS.teamB}', '${IDS.playerB1}', 'captain', 'active', null),
        ('${IDS.event1}', '${IDS.teamDisqualified}', '${IDS.playerDQ}', 'captain', 'active', null),
        ('${IDS.event1}', '${IDS.teamA}', '${IDS.removedMember}', 'member', 'removed', now());

      -- playerA1 can belong to a different team in Event 2!
      INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status) VALUES
        ('${IDS.event2Private}', '${IDS.teamEvent2}', '${IDS.playerA1}', 'member', 'active');
    `);

    // Duplicate active membership in same event MUST fail
    await expect(
      db.query(
        `INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status)
         VALUES ($1, $2, $3, 'member', 'active')`,
        [IDS.event1, IDS.teamB, IDS.playerA1],
      ),
    ).rejects.toThrow(/uq_team_members_active_per_event/i);

    // Duplicate normalized team name in same event MUST fail
    await expect(
      db.query(`INSERT INTO public.teams (event_id, name) VALUES ($1, '  team   ALPHA ')`, [
        IDS.event1,
      ]),
    ).rejects.toThrow(/uq_teams_event_normalized_name/i);

    // Cross-event team_members composite FK mismatch MUST fail
    await expect(
      db.query(
        `INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status)
         VALUES ($1, $2, $3, 'member', 'active')`,
        [IDS.event2Private, IDS.teamA, IDS.playerB1],
      ),
    ).rejects.toThrow(/fk_team_members_team_event/i);
  });

  it('isolates secret tables, locked levels, unpublished challenges, and un-unlocked hint contents', async () => {
    await db.exec(`
      INSERT INTO public.levels (id, event_id, sort_order, code, title, is_published) VALUES
        ('${IDS.level1Unlocked}', '${IDS.event1}', 1, 'L1', 'Level 1', true),
        ('${IDS.level2Locked}', '${IDS.event1}', 2, 'L2', 'Level 2', true);

      INSERT INTO public.challenges (id, event_id, level_id, sort_order, title, prompt_markdown, question_type, max_points, is_published) VALUES
        ('${IDS.chg1Pub}', '${IDS.event1}', '${IDS.level1Unlocked}', 1, 'Open Puzzle', 'Solve 2+2', 'numeric', 100, true),
        ('${IDS.chg1Unpub}', '${IDS.event1}', '${IDS.level1Unlocked}', 2, 'Secret Draft Puzzle', 'Hidden', 'text', 100, false),
        ('${IDS.chg2Locked}', '${IDS.event1}', '${IDS.level2Locked}', 1, 'Locked Room Puzzle', 'Locked', 'text', 150, true);

      INSERT INTO public.challenge_answer_configs (challenge_id, event_id, validation_config) VALUES
        ('${IDS.chg1Pub}', '${IDS.event1}', '{"expected_value": 4, "tolerance": 0}');

      INSERT INTO public.hints (id, event_id, challenge_id, sort_order, title, penalty_points, is_published) VALUES
        ('${IDS.hint1Pub}', '${IDS.event1}', '${IDS.chg1Pub}', 1, 'Math Hint', 20, true),
        ('${IDS.hint1UnpubChg}', '${IDS.event1}', '${IDS.chg1Unpub}', 1, 'Draft Hint', 10, true);

      INSERT INTO public.hint_contents (hint_id, event_id, content_markdown) VALUES
        ('${IDS.hint1Pub}', '${IDS.event1}', 'Add two and two.'),
        ('${IDS.hint1UnpubChg}', '${IDS.event1}', 'Secret draft hint body.');

      INSERT INTO public.team_level_states (event_id, team_id, level_id, status, unlocked_at) VALUES
        ('${IDS.event1}', '${IDS.teamA}', '${IDS.level1Unlocked}', 'unlocked', now()),
        ('${IDS.event1}', '${IDS.teamA}', '${IDS.level2Locked}', 'locked', null),
        ('${IDS.event1}', '${IDS.teamDisqualified}', '${IDS.level1Unlocked}', 'unlocked', now());
    `);

    // 1. Constraint forbids storing "is_correct" inside challenges.options_json
    await expect(
      db.query(
        `INSERT INTO public.challenges (event_id, level_id, sort_order, title, prompt_markdown, question_type, options_json, max_points)
         VALUES ($1, $2, 9, 'Leaky MCQ', 'Pick', 'multiple_choice', '[{"id":"a","label":"A","is_correct":true}]', 50)`,
        [IDS.event1, IDS.level1Unlocked],
      ),
    ).rejects.toThrow(/chk_challenges_no_answer_leak/i);

    // 2. Cross-event challenge composite FK rejection
    await expect(
      db.query(
        `INSERT INTO public.challenges (event_id, level_id, sort_order, title, prompt_markdown, question_type, max_points)
         VALUES ($1, $2, 1, 'Cross Event', 'Bad', 'text', 50)`,
        [IDS.event2Private, IDS.level1Unlocked],
      ),
    ).rejects.toThrow(/fk_challenges_level_event/i);

    // 3. Direct queries to challenge_answer_configs & team_secrets MUST fail for participants AND even event_admin
    for (const userId of [IDS.playerA1, IDS.event1Admin]) {
      await expect(
        asRole(db, { role: 'authenticated', userId }, async (c) => {
          await c.query(`SELECT * FROM public.challenge_answer_configs`);
        }),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        asRole(db, { role: 'authenticated', userId }, async (c) => {
          await c.query(`SELECT * FROM public.team_secrets`);
        }),
      ).rejects.toThrow(/permission denied/i);
    }

    // 4. Player A1 sees ONLY chg1Pub (NOT chg1Unpub, NOT chg2Locked) and ONLY hint1Pub (NOT hint1UnpubChg)
    const visibleData = await asRole(
      db,
      { role: 'authenticated', userId: IDS.playerA1 },
      async (c) => {
        const chgs = await c.query<{ id: string }>(
          `SELECT id FROM public.challenges WHERE event_id = $1`,
          [IDS.event1],
        );
        const hints = await c.query<{ id: string }>(
          `SELECT id FROM public.hints WHERE event_id = $1`,
          [IDS.event1],
        );
        const hintBodiesBefore = await c.query<{ hint_id: string }>(
          `SELECT hint_id FROM public.hint_contents WHERE event_id = $1`,
          [IDS.event1],
        );
        return {
          chgs: chgs.rows.map((r) => r.id),
          hints: hints.rows.map((r) => r.id),
          hintBodiesBefore: hintBodiesBefore.rows,
        };
      },
    );

    expect(visibleData.chgs).toEqual([IDS.chg1Pub]);
    expect(visibleData.hints).toEqual([IDS.hint1Pub]);
    expect(visibleData.hintBodiesBefore).toEqual([]);

    // 5. Unlock hint for Team A -> Team A reads hint_contents; Team B still sees 0 rows
    await db.query(
      `INSERT INTO public.team_hint_unlocks (event_id, team_id, hint_id, idempotency_key, unlocked_by_user_id, penalty_applied)
       VALUES ($1, $2, $3, gen_random_uuid(), $4, 20.00)`,
      [IDS.event1, IDS.teamA, IDS.hint1Pub, IDS.playerA1],
    );

    const teamAHintBody = await asRole(
      db,
      { role: 'authenticated', userId: IDS.playerA2 },
      async (c) =>
        (
          await c.query<{ content_markdown: string }>(
            `SELECT content_markdown FROM public.hint_contents`,
          )
        ).rows,
    );
    expect(teamAHintBody).toEqual([{ content_markdown: 'Add two and two.' }]);

    const teamBHintBody = await asRole(
      db,
      { role: 'authenticated', userId: IDS.playerB1 },
      async (c) => (await c.query(`SELECT content_markdown FROM public.hint_contents`)).rows,
    );
    expect(teamBHintBody).toEqual([]);
  });

  it('enforces cross-team isolation, removed-member cutoff, and cross-event admin isolation', async () => {
    await db.exec(`
      INSERT INTO public.submissions (id, event_id, team_id, challenge_id, submitted_by_user_id, idempotency_key, attempt_number, payload, evaluation_status, raw_score, awarded_delta, effective_elapsed_ms) VALUES
        ('${IDS.subTeamA}', '${IDS.event1}', '${IDS.teamA}', '${IDS.chg1Pub}', '${IDS.playerA1}', gen_random_uuid(), 1, '{"value":4}', 'correct', 100, 100, 1500),
        ('${IDS.subTeamB}', '${IDS.event1}', '${IDS.teamB}', '${IDS.chg1Pub}', '${IDS.playerB1}', gen_random_uuid(), 1, '{"value":5}', 'incorrect', 0, 0, 2000);

      INSERT INTO public.announcements (id, event_id, title, body_markdown, target_audience, target_team_id) VALUES
        ('${IDS.annAll}', '${IDS.event1}', 'Global Info', 'Welcome', 'all_participants', null),
        ('${IDS.annTeamA}', '${IDS.event1}', 'Team A Note', 'Secret A', 'specific_team', '${IDS.teamA}'),
        ('${IDS.annTeamB}', '${IDS.event1}', 'Team B Note', 'Secret B', 'specific_team', '${IDS.teamB}');
    `);

    // Team A sees only Team A submissions & announcements for all + Team A
    const teamAView = await asRole(
      db,
      { role: 'authenticated', userId: IDS.playerA1 },
      async (c) => {
        const subs = await c.query<{ id: string }>(
          `SELECT id FROM public.submissions WHERE event_id = $1`,
          [IDS.event1],
        );
        const teams = await c.query<{ id: string }>(
          `SELECT id FROM public.teams WHERE event_id = $1`,
          [IDS.event1],
        );
        const anns = await c.query<{ id: string }>(
          `SELECT id FROM public.announcements WHERE event_id = $1`,
          [IDS.event1],
        );
        return {
          subs: subs.rows.map((r) => r.id),
          teams: teams.rows.map((r) => r.id),
          anns: anns.rows.map((r) => r.id).sort(),
        };
      },
    );

    expect(teamAView.subs).toEqual([IDS.subTeamA]);
    expect(teamAView.teams).toEqual([IDS.teamA]);
    expect(teamAView.anns).toEqual([IDS.annAll, IDS.annTeamA].sort());

    // Removed user immediately gets 0 rows on Team A submissions & teams
    const removedView = await asRole(
      db,
      { role: 'authenticated', userId: IDS.removedMember },
      async (c) =>
        (await c.query(`SELECT id FROM public.submissions WHERE event_id = $1`, [IDS.event1])).rows,
    );
    expect(removedView).toEqual([]);

    // Event 1 Admin can update Event 1, CANNOT update Event 2 or move Event 1 to Org B
    await asRole(db, { role: 'authenticated', userId: IDS.event1Admin }, async (c) => {
      const updated = await c.query<{ title: string }>(
        `UPDATE public.events SET title = 'Cyber Vault 2026 Updated' WHERE id = $1 RETURNING title`,
        [IDS.event1],
      );
      expect(updated.rows).toHaveLength(1);
    });

    await expect(
      asRole(db, { role: 'authenticated', userId: IDS.event1Admin }, async (c) => {
        await c.query(`UPDATE public.events SET organization_id = $1 WHERE id = $2`, [
          IDS.orgB,
          IDS.event1,
        ]);
      }),
    ).rejects.toThrow(/Cannot reassign event/i);

    const crossEventAttempt = await asRole(
      db,
      { role: 'authenticated', userId: IDS.event1Admin },
      async (c) =>
        (
          await c.query(`UPDATE public.events SET title = 'Hacked' WHERE id = $1 RETURNING id`, [
            IDS.event2Private,
          ])
        ).rows,
    );
    expect(crossEventAttempt).toEqual([]);
  });

  it('protects authoritative ledger & audit logs from edits and enforces zero-score hint clamp math', async () => {
    // Participants cannot directly insert or modify score_events, submissions, or audit_logs
    for (const sql of [
      `INSERT INTO public.score_events (event_id, team_id, source_type, idempotency_key, points_delta, reason) VALUES ('${IDS.event1}','${IDS.teamA}','manual_adjustment','hack',999,'cheat')`,
      `UPDATE public.team_score_snapshots SET effective_score = 9999 WHERE team_id = '${IDS.teamA}'`,
      `DELETE FROM public.audit_logs`,
    ]) {
      await expect(
        asRole(db, { role: 'authenticated', userId: IDS.playerA1 }, async (c) => {
          await c.query(sql);
        }),
      ).rejects.toThrow(/permission denied/i);
    }

    // Backend ledger inserts sync team_score_snapshots accurately (-20 hint -> 0 effective, then +100 -> 80 effective)
    await db.query(
      `INSERT INTO public.score_events (event_id, team_id, source_type, idempotency_key, points_delta, effective_elapsed_ms, reason)
       VALUES ($1, $2, 'hint_penalty', 'hint-1', -20.00, 1000, 'Hint unlocked')`,
      [IDS.event1, IDS.teamA],
    );
    let snap = await db.query<{ raw_ledger_sum: string; effective_score: string }>(
      `SELECT raw_ledger_sum::text, effective_score::text FROM public.team_score_snapshots WHERE team_id = $1`,
      [IDS.teamA],
    );
    expect(snap.rows[0]).toEqual({ raw_ledger_sum: '-20.00', effective_score: '0.00' });

    await db.query(
      `INSERT INTO public.score_events (event_id, team_id, source_type, idempotency_key, points_delta, effective_elapsed_ms, reason)
       VALUES ($1, $2, 'challenge_solve', 'solve-1', 100.00, 1500, 'Solved Open Puzzle')`,
      [IDS.event1, IDS.teamA],
    );
    snap = await db.query<{
      raw_ledger_sum: string;
      effective_score: string;
      last_scoring_elapsed_ms: number;
    }>(
      `SELECT raw_ledger_sum::text, effective_score::text, last_scoring_elapsed_ms FROM public.team_score_snapshots WHERE team_id = $1`,
      [IDS.teamA],
    );
    expect(snap.rows[0]).toEqual({
      raw_ledger_sum: '80.00',
      effective_score: '80.00',
      last_scoring_elapsed_ms: 1500,
    });

    // Even superuser/owner triggers forbid UPDATE or DELETE on score_events and audit_logs
    await expect(db.query(`UPDATE public.score_events SET points_delta = 500`)).rejects.toThrow(
      /append-only/i,
    );
    await expect(db.query(`DELETE FROM public.audit_logs`)).rejects.toThrow(/append-only/i);

    // Audit log automatically recorded challenge_answer_configs write WITHOUT leaking answer key
    const audits = await asRole(
      db,
      { role: 'authenticated', userId: IDS.event1Admin },
      async (c) =>
        (
          await c.query<{ action: string; after_state: Record<string, unknown> }>(
            `SELECT action, after_state FROM public.audit_logs WHERE target_type = 'challenge_answer_configs' AND event_id = $1`,
            [IDS.event1],
          )
        ).rows,
    );
    expect(audits).toHaveLength(1);
    expect(audits[0]?.after_state).toMatchObject({ secret_redacted: true });
    expect(JSON.stringify(audits[0])).not.toContain('expected_value');
  });

  it('enforces event state transition rules and anonymous visibility boundaries', async () => {
    // Invalid transitions blocked by trigger
    await expect(
      db.query(`UPDATE public.events SET status = 'paused' WHERE id = $1`, [IDS.eventDraft]),
    ).rejects.toThrow(/INVALID_STATE_TRANSITION/i);

    await expect(
      db.query(`UPDATE public.events SET status = 'live' WHERE id = $1`, [IDS.eventDraft]),
    ).rejects.toThrow(/INVALID_STATE_TRANSITION/i);

    // Valid pause -> resume -> close -> archive lifecycle on event1
    await db.query(`UPDATE public.events SET status = 'paused' WHERE id = $1`, [IDS.event1]);
    const pausedRow = await db.query<{ paused_at: string | null }>(
      `SELECT paused_at FROM public.events WHERE id = $1`,
      [IDS.event1],
    );
    expect(pausedRow.rows[0]?.paused_at).not.toBeNull();

    await db.query(`UPDATE public.events SET status = 'live' WHERE id = $1`, [IDS.event1]);
    await db.query(`UPDATE public.events SET status = 'closed' WHERE id = $1`, [IDS.event1]);
    await db.query(`UPDATE public.events SET status = 'archived' WHERE id = $1`, [IDS.event1]);

    // Archived event cannot return to live
    await expect(
      db.query(`UPDATE public.events SET status = 'live' WHERE id = $1`, [IDS.event1]),
    ).rejects.toThrow(/INVALID_STATE_TRANSITION/i);

    // Anonymous access sees ONLY public_listed non-draft events and denies private tables
    const anonEvents = await asRole(db, { role: 'anon' }, async (c) =>
      (await c.query<{ id: string }>(`SELECT id FROM public.events ORDER BY id`)).rows.map(
        (r) => r.id,
      ),
    );
    expect(anonEvents).toEqual([IDS.event1]);

    for (const privateTable of ['teams', 'profiles', 'submissions', 'audit_logs', 'challenges']) {
      await expect(
        asRole(db, { role: 'anon', userId: undefined }, async (c) => {
          await c.query(`SELECT * FROM public.${privateTable}`);
        }),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it('enforces grader vs proctor staff boundaries and blocks disqualified teams from reading challenges', async () => {
    // Disqualified team member gets 0 challenges even though team_level_states row is unlocked
    const dqChallenges = await asRole(
      db,
      { role: 'authenticated', userId: IDS.playerDQ },
      async (c) =>
        (await c.query(`SELECT id FROM public.challenges WHERE event_id = $1`, [IDS.event1])).rows,
    );
    expect(dqChallenges).toEqual([]);

    // Grader can read submissions and hint_contents, CANNOT read audit_logs or update events
    const graderView = await asRole(
      db,
      { role: 'authenticated', userId: IDS.grader1 },
      async (c) => {
        const subs = await c.query(`SELECT id FROM public.submissions WHERE event_id = $1`, [
          IDS.event1,
        ]);
        const hints = await c.query(
          `SELECT hint_id FROM public.hint_contents WHERE event_id = $1`,
          [IDS.event1],
        );
        const audits = await c.query(`SELECT id FROM public.audit_logs WHERE event_id = $1`, [
          IDS.event1,
        ]);
        const upd = await c.query(
          `UPDATE public.events SET title = 'Blocked' WHERE id = $1 RETURNING id`,
          [IDS.event1],
        );
        return {
          subCount: subs.rows.length,
          hintCount: hints.rows.length,
          auditCount: audits.rows.length,
          updatedCount: upd.rows.length,
        };
      },
    );
    expect(graderView).toEqual({ subCount: 2, hintCount: 2, auditCount: 0, updatedCount: 0 });

    // Proctor can observe submissions, CANNOT read hint_contents or audit_logs
    const proctorView = await asRole(
      db,
      { role: 'authenticated', userId: IDS.proctor1 },
      async (c) => {
        const subs = await c.query(`SELECT id FROM public.submissions WHERE event_id = $1`, [
          IDS.event1,
        ]);
        const hints = await c.query(
          `SELECT hint_id FROM public.hint_contents WHERE event_id = $1`,
          [IDS.event1],
        );
        const audits = await c.query(`SELECT id FROM public.audit_logs WHERE event_id = $1`, [
          IDS.event1,
        ]);
        return {
          subCount: subs.rows.length,
          hintCount: hints.rows.length,
          auditCount: audits.rows.length,
        };
      },
    );
    expect(proctorView).toEqual({ subCount: 2, hintCount: 0, auditCount: 0 });
  });
});
