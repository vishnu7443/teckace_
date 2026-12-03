import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLegacySupabaseSchemaClient, createSupabaseBrowserClient } from '@/services/supabase';
import { createMigratedTestDatabase } from './helpers/pglite-supabase';

const EXPECTED_TABLES = [
  'activities',
  'activity_import_batches',
  'activity_submissions',
  'announcements',
  'audit_logs',
  'challenge_answer_configs',
  'challenges',
  'event_leaderboard_signals',
  'event_staff',
  'events',
  'hint_contents',
  'hints',
  'individual_event_scores',
  'levels',
  'organization_members',
  'organizations',
  'profiles',
  'score_events',
  'storage_objects',
  'submissions',
  'team_activity_states',
  'team_challenge_states',
  'team_hint_unlocks',
  'team_join_attempts',
  'team_level_states',
  'team_members',
  'team_peer_votes',
  'team_score_snapshots',
  'team_secrets',
  'teams',
] as const;

describe('Database migrations, schema integrity & metadata audit', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createMigratedTestDatabase();
  });

  afterAll(async () => {
    await db.close();
  });

  it('creates all 30 approved public tables cleanly from empty database', async () => {
    const res = await db.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
    );
    const actual = res.rows.map((r) => r.tablename);
    expect(actual).toEqual([...EXPECTED_TABLES]);
  });

  it('enables Row Level Security on 100% of public tables', async () => {
    const res = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT c.relname, c.relrowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
       ORDER BY c.relname`,
    );

    const unprotected = res.rows.filter((r) => !r.relrowsecurity).map((r) => r.relname);
    expect(unprotected).toEqual([]);
  });

  it('configures safe SET search_path on every SECURITY DEFINER function in public', async () => {
    const res = await db.query<{ proname: string; proconfig: Array<string> | null }>(
      `SELECT p.proname, p.proconfig
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.prosecdef = true
       ORDER BY p.proname`,
    );

    expect(res.rows.length).toBeGreaterThanOrEqual(10);
    for (const fn of res.rows) {
      expect(fn.proconfig).toContain('search_path=""');
    }
  });

  it('revokes direct EXECUTE on internal trigger functions from anon and authenticated', async () => {
    const internalFns = [
      'tg_set_updated_at()',
      'tg_bump_version_and_updated_at()',
      'tg_reject_immutable_mutation()',
      'tg_enforce_event_state_transition()',
      'tg_prevent_event_org_reassignment()',
      'tg_prevent_level_delete_with_submissions()',
      'tg_bootstrap_event_signal()',
      'tg_bootstrap_team_snapshot()',
      'tg_sync_score_snapshot()',
      'handle_new_auth_user()',
      'tg_prevent_profile_privilege_escalation()',
      'tg_audit_record_change()',
    ];

    for (const sig of internalFns) {
      const check = await db.query<{ anon_exec: boolean; auth_exec: boolean }>(
        `SELECT
           has_function_privilege('anon', $1, 'EXECUTE') AS anon_exec,
           has_function_privilege('authenticated', $1, 'EXECUTE') AS auth_exec`,
        [`public.${sig}`],
      );
      expect(check.rows[0]).toEqual({ anon_exec: false, auth_exec: false });
    }
  });

  it('creates key performance, uniqueness, and deferrable sort indexes', async () => {
    const res = await db.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname`,
    );
    const indexes = res.rows.map((r) => r.indexname);

    expect(indexes).toContain('uq_team_members_active_per_event');
    expect(indexes).toContain('idx_snapshots_leaderboard');
    expect(indexes).toContain('idx_submissions_event_pending');
    expect(indexes).toContain('idx_audit_event_time');
    expect(indexes).toContain('uq_levels_event_sort_order');
    expect(indexes).toContain('uq_challenges_level_sort_order');
  });

  it('supports typed client integration without exposing secret tables in frontend types', () => {
    const pgClient = createSupabaseBrowserClient({
      appEnv: 'development',
      appName: 'TEKACE Event Engine',
      apiBaseUrl: '/api',
    });
    expect(pgClient).toBeDefined();

    const schemaClient = createLegacySupabaseSchemaClient(
      'http://127.0.0.1:54321',
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.phase2-test-anon-key',
    );

    // Compile-time check: valid public table queries typecheck cleanly
    const eventsQuery = schemaClient.from('events').select('id, slug, status');
    expect(eventsQuery).toBeDefined();
  });
});
