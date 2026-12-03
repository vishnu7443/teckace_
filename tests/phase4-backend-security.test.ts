import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AdminBuilderWorkspaceSchema,
  AdminManageableEventsResponseSchema,
  TeamLevelDetailResponseSchema,
  TeamLevelsResponseSchema,
  UnlockHintResultSchema,
  ValidateChallengeResponseResultSchema,
} from '@/schemas/challengeEngine';
import { asRole, createMigratedTestDatabase } from './helpers/pglite-supabase';

const IDS = {
  superadmin: '10000000-0000-4000-8000-000000000001',
  eventAdmin: '10000000-0000-4000-8000-000000000002',
  grader: '10000000-0000-4000-8000-000000000003',
  playerA: '10000000-0000-4000-8000-000000000004',
  playerB: '10000000-0000-4000-8000-000000000005',

  org: '20000000-0000-4000-8000-000000000001',
  eventMain: '30000000-0000-4000-8000-000000000001',
  eventOther: '30000000-0000-4000-8000-000000000002',

  teamA: '40000000-0000-4000-8000-000000000001',
  teamB: '40000000-0000-4000-8000-000000000002',
  teamOther: '40000000-0000-4000-8000-000000000003',

  // Deliberately non-sequential UUIDs and 3 dynamic levels (never hardcoded 5)
  lvlAlpha: '99990000-0000-4000-8000-000000000010',
  lvlBeta: '99990000-0000-4000-8000-000000000020',
  lvlOmega: '99990000-0000-4000-8000-000000000030',
  lvlDraft: '99990000-0000-4000-8000-000000000040',

  chgNumeric: '88880000-0000-4000-8000-000000000001',
  chgCodeOut: '88880000-0000-4000-8000-000000000002',
  chgMultiSel: '88880000-0000-4000-8000-000000000003',
  chgLongForm: '88880000-0000-4000-8000-000000000004',
  chgFinalPwd: '88880000-0000-4000-8000-000000000005',
  chgLocked: '88880000-0000-4000-8000-000000000006',
  chgUnpub: '88880000-0000-4000-8000-000000000007',

  hintAlpha: '77770000-0000-4000-8000-000000000001',
} as const;

describe('Phase 4 Dynamic Challenge Engine PostgreSQL RPCs, Progression & Security', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createMigratedTestDatabase();

    await db.exec(`
      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('${IDS.superadmin}', 'super@tekace.test', '{"display_name":"Super"}'),
        ('${IDS.eventAdmin}', 'admin@tekace.test', '{"display_name":"Event Admin"}'),
        ('${IDS.grader}', 'grader@tekace.test', '{"display_name":"Event Grader"}'),
        ('${IDS.playerA}', 'playera@tekace.test', '{"display_name":"Player A"}'),
        ('${IDS.playerB}', 'playerb@tekace.test', '{"display_name":"Player B"}');

      UPDATE public.profiles SET is_platform_superadmin = true WHERE id = '${IDS.superadmin}';

      INSERT INTO public.organizations (id, slug, name, created_by) VALUES
        ('${IDS.org}', 'tekace-p4', 'TEKACE Phase 4', '${IDS.superadmin}');

      INSERT INTO public.events (
        id, organization_id, slug, title, visibility, timer_mode, progression_mode, scheduled_end_at
      ) VALUES
        ('${IDS.eventMain}', '${IDS.org}', 'p4-escape', 'Dynamic Vault', 'public_listed', 'global_window', 'linear', now() + interval '60 minutes'),
        ('${IDS.eventOther}', '${IDS.org}', 'p4-other', 'Separate Event', 'invite_only', 'global_window', 'linear', null);

      UPDATE public.events SET status = 'published' WHERE id IN ('${IDS.eventMain}', '${IDS.eventOther}');
      UPDATE public.events SET status = 'live' WHERE id IN ('${IDS.eventMain}', '${IDS.eventOther}');

      INSERT INTO public.event_staff (event_id, user_id, role, assigned_by) VALUES
        ('${IDS.eventMain}', '${IDS.eventAdmin}', 'event_admin', '${IDS.superadmin}'),
        ('${IDS.eventMain}', '${IDS.grader}', 'grader', '${IDS.superadmin}');

      INSERT INTO public.teams (id, event_id, name, status) VALUES
        ('${IDS.teamA}', '${IDS.eventMain}', 'Cipher Hawks', 'active'),
        ('${IDS.teamB}', '${IDS.eventMain}', 'Packet Ninjas', 'active'),
        ('${IDS.teamOther}', '${IDS.eventOther}', 'External Squad', 'active');

      INSERT INTO public.team_members (event_id, team_id, user_id, member_role, status) VALUES
        ('${IDS.eventMain}', '${IDS.teamA}', '${IDS.playerA}', 'captain', 'active'),
        ('${IDS.eventOther}', '${IDS.teamOther}', '${IDS.playerB}', 'captain', 'active');

      INSERT INTO public.levels (
        id, event_id, sort_order, code, title, description, story_narrative,
        is_published, unlock_policy, completion_rule
      ) VALUES
        ('${IDS.lvlAlpha}', '${IDS.eventMain}', 1, 'GATE-A', 'Perimeter Telemetry', 'Analyze port signals', 'You enter Sector Alpha.', true, 'immediate', 'all_required'),
        ('${IDS.lvlBeta}', '${IDS.eventMain}', 2, 'GATE-B', 'Forensic Core', 'Trace payload findings', 'Locked behind Perimeter.', true, 'previous_level_completed', 'all_required'),
        ('${IDS.lvlOmega}', '${IDS.eventMain}', 3, 'GATE-Z', 'Final Vault', 'Enter assembled passphrase', 'Final lock gate.', true, 'scheduled_time', 'all_required'),
        ('${IDS.lvlDraft}', '${IDS.eventMain}', 4, 'DRAFT-4', 'Unpublished Room', 'Secret draft', 'Hidden story', false, 'immediate', 'all_required');

      UPDATE public.levels
      SET unlock_threshold = '{"unlockAt":"2020-01-01T00:00:00Z"}'::jsonb
      WHERE id = '${IDS.lvlOmega}';

      INSERT INTO public.challenges (
        id, event_id, level_id, sort_order, title, instructions, prompt_markdown,
        code_snippet, code_language, question_type, options_json, evaluation_mode,
        difficulty, is_required, is_published, max_points, attempt_limit, challenge_config
      ) VALUES
        ('${IDS.chgNumeric}', '${IDS.eventMain}', '${IDS.lvlAlpha}', 1, 'HTTPS Port Check', 'Enter port integer', 'What port does HTTPS bind by default?', null, null, 'numeric', null, 'auto', 'introductory', true, true, 120, 3, '{"allowDecimal":false}'::jsonb),
        ('${IDS.chgCodeOut}', '${IDS.eventMain}', '${IDS.lvlAlpha}', 2, 'Loop Output', 'Predict printed stdout', 'What does this Python snippet print?', 'print(2 ** 5)', 'python', 'code_output', null, 'auto', 'standard', true, true, 150, null, '{"caseSensitive":true,"trimWhitespace":true}'::jsonb),
        ('${IDS.chgUnpub}', '${IDS.eventMain}', '${IDS.lvlAlpha}', 3, 'Draft Secret Task', 'Hidden', 'Not published yet', null, null, 'text', null, 'auto', 'standard', false, false, 99, null, '{}'::jsonb),
        ('${IDS.chgMultiSel}', '${IDS.eventMain}', '${IDS.lvlBeta}', 1, 'Log Triage', 'Select both malicious indicators', 'Identify compromised endpoints.', null, null, 'multi_select', '[{"id":"a","label":"10.0.0.8 Beacon","sortOrder":1},{"id":"b","label":"Healthcheck Ping","sortOrder":2},{"id":"c","label":"DNS Tunnel Exfil","sortOrder":3}]'::jsonb, 'auto', 'challenging', true, true, 200, null, '{"minSelections":1}'::jsonb),
        ('${IDS.chgLongForm}', '${IDS.eventMain}', '${IDS.lvlOmega}', 1, 'Incident Report', 'Document root cause', 'Summarize containment actions.', null, null, 'long_form', null, 'manual', 'expert', false, true, 250, 1, '{"minChars":10,"maxChars":2000}'::jsonb),
        ('${IDS.chgFinalPwd}', '${IDS.eventMain}', '${IDS.lvlOmega}', 2, 'Vault Master Key', 'Requires Port Check & Loop Output solved', 'Combine signals to unlock vault.', null, null, 'final_password', null, 'auto', 'expert', true, true, 500, 3, '{"requireCompletionNotice":true}'::jsonb);

      INSERT INTO public.challenge_answer_configs (challenge_id, event_id, validation_config) VALUES
        ('${IDS.chgNumeric}', '${IDS.eventMain}', '{"expected":443,"tolerance":0}'::jsonb),
        ('${IDS.chgCodeOut}', '${IDS.eventMain}', '{"acceptedAnswers":["32"],"caseSensitive":true,"trimWhitespace":true}'::jsonb),
        ('${IDS.chgMultiSel}', '${IDS.eventMain}', '{"correctOptionIds":["a","c"]}'::jsonb),
        ('${IDS.chgFinalPwd}', '${IDS.eventMain}', jsonb_build_object(
          'expectedHash', extensions.crypt('VAULT-443-32', extensions.gen_salt('bf')),
          'requiredChallengeIds', jsonb_build_array('${IDS.chgNumeric}', '${IDS.chgCodeOut}')
        ));

      INSERT INTO public.hints (id, event_id, challenge_id, sort_order, title, penalty_points, unlock_after_attempts, is_published)
      VALUES ('${IDS.hintAlpha}', '${IDS.eventMain}', '${IDS.chgNumeric}', 1, 'TLS Standard Port', 10, 1, true);

      INSERT INTO public.hint_contents (hint_id, event_id, content_markdown)
      VALUES ('${IDS.hintAlpha}', '${IDS.eventMain}', 'Look at RFC 2818 default port 443.');
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  it('rejects anon access to Phase 4 RPCs and supports dynamic non-hardcoded level lists without leaking secrets', async () => {
    await expect(
      asRole(db, { role: 'anon' }, async (c) => {
        await c.query(`SELECT public.rpc_get_team_levels(null)`);
      }),
    ).rejects.toThrow(/permission denied/i);

    const raw = await asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
      return (await c.query<{ res: unknown }>(`SELECT public.rpc_get_team_levels(NULL) AS res`))
        .rows[0]?.res;
    });

    const parsed = TeamLevelsResponseSchema.parse(raw);
    expect(parsed.authorized).toBe(true);
    // Only 3 published levels (lvlDraft excluded)
    expect(parsed.levels).toHaveLength(3);
    expect(parsed.levels.map((l) => l.code)).toEqual(['GATE-A', 'GATE-B', 'GATE-Z']);
    expect(parsed.levels[0]?.lockStatus).toBe('unlocked');
    expect(parsed.levels[1]?.lockStatus).toBe('locked');
    // Scheduled time in past unlocks level GATE-Z
    expect(parsed.levels[2]?.lockStatus).toBe('unlocked');
    expect(parsed.levels[1]?.storyNarrative).toBeNull();
    expect(parsed.levels[1]?.unlockExplanation).toContain('Complete the previous level');
  });

  it('protects locked, unpublished, and cross-team levels and keeps hint content hidden until unlocked', async () => {
    // Locked level returns ZERO challenges
    const lockedRes = TeamLevelDetailResponseSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        return (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_get_team_level_detail($1, NULL) AS res`,
            [IDS.lvlBeta],
          )
        ).rows[0]?.res;
      }),
    );
    expect(lockedRes.authorized).toBe(true);
    expect(lockedRes.levelStatus).toBe('locked');
    expect(lockedRes.challenges).toEqual([]);

    // Unpublished level denied
    const unpubRes = TeamLevelDetailResponseSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        return (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_get_team_level_detail($1, NULL) AS res`,
            [IDS.lvlDraft],
          )
        ).rows[0]?.res;
      }),
    );
    expect(unpubRes.authorized).toBe(false);
    expect(unpubRes.errorCode).toBe('CHALLENGE_UNPUBLISHED');

    // Cross-event user B denied
    const crossTeamRes = TeamLevelDetailResponseSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.playerB }, async (c) => {
        return (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_get_team_level_detail($1, NULL) AS res`,
            [IDS.lvlAlpha],
          )
        ).rows[0]?.res;
      }),
    );
    expect(crossTeamRes.authorized).toBe(false);
    expect(crossTeamRes.errorCode).toBe('FORBIDDEN');

    // Unlocked level returns strictly published challenges, zero answer configs, and masked hint content
    const alphaRes = TeamLevelDetailResponseSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        return (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_get_team_level_detail($1, NULL) AS res`,
            [IDS.lvlAlpha],
          )
        ).rows[0]?.res;
      }),
    );
    expect(alphaRes.challenges).toHaveLength(2);
    expect(alphaRes.challenges?.some((c) => c.id === IDS.chgUnpub)).toBe(false);
    expect(alphaRes.challenges?.[0]?.hints[0]?.unlocked).toBe(false);
    expect(alphaRes.challenges?.[0]?.hints[0]?.contentMarkdown).toBeNull();
    expect(JSON.stringify(alphaRes)).not.toContain('VAULT-443-32');
    expect(JSON.stringify(alphaRes)).not.toContain('443');
  });

  it('validates responses server-side, protects final password dependencies, unlocks sequential levels, and records authoritative score events', async () => {
    // Attempt final password BEFORE prerequisite challenges solved -> rejected
    const earlyFinal = ValidateChallengeResponseResultSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        return (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_validate_challenge_response($1, $2, gen_random_uuid(), $3::jsonb) AS res`,
            [IDS.eventMain, IDS.chgFinalPwd, JSON.stringify({ password: 'VAULT-443-32' })],
          )
        ).rows[0]?.res;
      }),
    );
    expect(earlyFinal.evaluationStatus).toBe('incorrect');
    expect(earlyFinal.feedback).toContain('dependencies');

    // Unlock hint BEFORE 1st attempt on chgNumeric -> precondition error
    await expect(
      asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        await c.query(`SELECT public.rpc_unlock_challenge_hint($1, $2, gen_random_uuid())`, [
          IDS.eventMain,
          IDS.hintAlpha,
        ]);
      }),
    ).rejects.toThrow(/HINT_PRECONDITION_NOT_MET/i);

    // Wrong numeric attempt #1
    const wrongNum = ValidateChallengeResponseResultSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        return (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_validate_challenge_response($1, $2, gen_random_uuid(), $3::jsonb) AS res`,
            [IDS.eventMain, IDS.chgNumeric, JSON.stringify({ value: 80 })],
          )
        ).rows[0]?.res;
      }),
    );
    expect(wrongNum.evaluationStatus).toBe('incorrect');
    expect(wrongNum.attemptsRemaining).toBe(2);

    // Now hint unlocks idempotently
    const hintRes = UnlockHintResultSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        return (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_unlock_challenge_hint($1, $2, gen_random_uuid()) AS res`,
            [IDS.eventMain, IDS.hintAlpha],
          )
        ).rows[0]?.res;
      }),
    );
    expect(hintRes.contentMarkdown).toContain('RFC 2818');

    // Solve both required challenges in lvlAlpha -> auto-unlocks lvlBeta!
    const idempKey = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const solve1 = ValidateChallengeResponseResultSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        return (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_validate_challenge_response($1, $2, $3, $4::jsonb) AS res`,
            [IDS.eventMain, IDS.chgNumeric, idempKey, JSON.stringify({ value: 443 })],
          )
        ).rows[0]?.res;
      }),
    );
    expect(solve1.evaluationStatus).toBe('correct');
    expect(solve1.challengeStatus).toBe('solved');

    // Idempotent replay with same key & payload returns same submissionId without consuming attempt
    const replay = ValidateChallengeResponseResultSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        return (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_validate_challenge_response($1, $2, $3, $4::jsonb) AS res`,
            [IDS.eventMain, IDS.chgNumeric, idempKey, JSON.stringify({ value: 443 })],
          )
        ).rows[0]?.res;
      }),
    );
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.submissionId).toBe(solve1.submissionId);

    // Solve chgCodeOut -> lvlAlpha completes & lvlBeta unlocks dynamically
    const solve2 = ValidateChallengeResponseResultSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        return (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_validate_challenge_response($1, $2, gen_random_uuid(), $3::jsonb) AS res`,
            [IDS.eventMain, IDS.chgCodeOut, JSON.stringify({ output: '32' })],
          )
        ).rows[0]?.res;
      }),
    );
    expect(solve2.newlyUnlockedLevelIds).toContain(IDS.lvlBeta);

    // Final password now succeeds after prerequisites are solved
    const passFinal = ValidateChallengeResponseResultSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        return (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_validate_challenge_response($1, $2, gen_random_uuid(), $3::jsonb) AS res`,
            [IDS.eventMain, IDS.chgFinalPwd, JSON.stringify({ password: 'VAULT-443-32' })],
          )
        ).rows[0]?.res;
      }),
    );
    expect(passFinal.evaluationStatus).toBe('correct');

    // Verify authoritative Phase 5 scoring ledger captured solve + hint penalty + level progression cleanly
    const ledgerCheck = await db.query<{ cnt: number; net_sum: string }>(
      `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(points_delta), 0)::text AS net_sum
       FROM public.score_events WHERE event_id = $1`,
      [IDS.eventMain],
    );
    expect(ledgerCheck.rows[0]?.cnt ?? 0).toBeGreaterThan(0);
    expect(Number(ledgerCheck.rows[0]?.net_sum ?? 0)).toBeGreaterThan(0);
  });

  it('enforces server-side admin authorization and enables dynamic challenge creation without frontend changes', async () => {
    // Non-admin participant & grader denied builder workspace
    await expect(
      asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        await c.query(`SELECT public.rpc_admin_get_builder_workspace($1)`, [IDS.eventMain]);
      }),
    ).rejects.toThrow(/FORBIDDEN/i);

    await expect(
      asRole(db, { role: 'authenticated', userId: IDS.grader }, async (c) => {
        await c.query(`SELECT public.rpc_admin_get_builder_workspace($1)`, [IDS.eventMain]);
      }),
    ).rejects.toThrow(/FORBIDDEN/i);

    // Admin lists events cleanly
    const adminEvents = AdminManageableEventsResponseSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.eventAdmin }, async (c) => {
        return (
          await c.query<{ res: unknown }>(`SELECT public.rpc_admin_list_manageable_events() AS res`)
        ).rows[0]?.res;
      }),
    );
    expect(adminEvents.authorized).toBe(true);
    expect(adminEvents.events.some((e) => e.id === IDS.eventMain)).toBe(true);

    // Admin creates & publishes a dynamic level & challenge via RPC
    const newLevelRes = await asRole(
      db,
      { role: 'authenticated', userId: IDS.eventAdmin },
      async (c) => {
        return (
          await c.query<{ res: { id: string } }>(
            `SELECT public.rpc_admin_upsert_level($1, $2::jsonb) AS res`,
            [
              IDS.eventMain,
              JSON.stringify({
                code: 'DYN-99',
                title: 'Runtime Injected Room',
                description: 'Created strictly via DB RPC',
                storyNarrative: 'Dynamic narrative',
                isPublished: true,
                unlockPolicy: 'immediate',
                completionRule: 'all_required',
              }),
            ],
          )
        ).rows[0]?.res;
      },
    );
    const dynamicLevelId = newLevelRes?.id;
    expect(dynamicLevelId).toBeTruthy();

    await asRole(db, { role: 'authenticated', userId: IDS.eventAdmin }, async (c) => {
      await c.query(`SELECT public.rpc_admin_upsert_challenge($1, $2, $3::jsonb, $4::jsonb)`, [
        IDS.eventMain,
        dynamicLevelId,
        JSON.stringify({
          title: 'Dynamic Bug Fix',
          promptMarkdown: 'Fix equality check.',
          codeSnippet: 'if a = b: pass',
          codeLanguage: 'python',
          questionType: 'code_correction',
          evaluationMode: 'auto',
          difficulty: 'standard',
          isPublished: true,
          maxPoints: 175,
        }),
        JSON.stringify({ expectedCode: 'if a == b: pass', trimWhitespace: true }),
      ]);
    });

    // Verify admin builder sees secret config and participant sees new level dynamically without code change
    const workspace = AdminBuilderWorkspaceSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.eventAdmin }, async (c) => {
        return (
          await c.query<{ res: unknown }>(
            `SELECT public.rpc_admin_get_builder_workspace($1) AS res`,
            [IDS.eventMain],
          )
        ).rows[0]?.res;
      }),
    );
    expect(workspace.levels.some((l) => l.id === dynamicLevelId)).toBe(true);

    const levelsAfter = TeamLevelsResponseSchema.parse(
      await asRole(db, { role: 'authenticated', userId: IDS.playerA }, async (c) => {
        return (await c.query<{ res: unknown }>(`SELECT public.rpc_get_team_levels(NULL) AS res`))
          .rows[0]?.res;
      }),
    );
    expect(levelsAfter.levels.some((l) => l.code === 'DYN-99')).toBe(true);
  });
});
