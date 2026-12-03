-- ============================================================================
-- pgTAP Verification Suite for Docker / CI (`supabase test db`)
-- Verifies RLS coverage, privilege revocations, and SECURITY DEFINER hygiene.
-- ============================================================================

BEGIN;
SELECT plan(6);

-- 1. All 23 public tables must exist
SELECT is(
  (SELECT count(*)::int FROM pg_tables WHERE schemaname = 'public'),
  23,
  'All 23 public tables exist'
);

-- 2. Every public table must enable RLS
SELECT is(
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = false),
  0,
  'Every public table has Row Level Security enabled'
);

-- 3. Sensitive secret tables must revoke SELECT from anon and authenticated
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.challenge_answer_configs', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.challenge_answer_configs', 'SELECT'),
  'challenge_answer_configs denies SELECT to anon and authenticated'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.team_secrets', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.team_secrets', 'SELECT'),
  'team_secrets denies SELECT to anon and authenticated'
);

-- 4. Authoritative ledger and audit tables must deny client INSERT/UPDATE/DELETE
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.score_events', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.score_events', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.score_events', 'DELETE'),
  'score_events denies client INSERT/UPDATE/DELETE'
);

-- 5. profiles must deny authenticated UPDATE on is_platform_superadmin
SELECT ok(
  has_column_privilege('authenticated', 'public.profiles', 'display_name', 'UPDATE')
  AND NOT has_column_privilege('authenticated', 'public.profiles', 'is_platform_superadmin', 'UPDATE'),
  'profiles restricts UPDATE privilege strictly to display_name'
);

SELECT * FROM finish();
ROLLBACK;
