import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface SupabaseRoleContext {
  role: 'anon' | 'authenticated' | 'service_role' | 'postgres';
  userId?: string;
}

const MIGRATIONS_DIR = join(process.cwd(), 'supabase', 'migrations');

/**
 * Boots an isolated in-memory PostgreSQL engine with `pgcrypto` and Supabase's
 * `auth` schema (`auth.users`, `auth.uid()`, `auth.role()`, `anon`, `authenticated`,
 * `service_role`), then executes every SQL migration file in `supabase/migrations/`
 * sequentially and verbatim.
 */
export async function createMigratedTestDatabase(): Promise<PGlite> {
  const db = new PGlite({ extensions: { pgcrypto } });

  await db.exec(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN NOINHERIT;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN NOINHERIT;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
      END IF;
    END
    $$;

    CREATE SCHEMA IF NOT EXISTS auth;

    CREATE TABLE IF NOT EXISTS auth.users (
      id uuid PRIMARY KEY,
      email text,
      raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE OR REPLACE FUNCTION auth.uid()
    RETURNS uuid
    LANGUAGE sql
    STABLE
    AS $$
      SELECT NULLIF(pg_catalog.current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    CREATE OR REPLACE FUNCTION auth.role()
    RETURNS text
    LANGUAGE sql
    STABLE
    AS $$
      SELECT NULLIF(pg_catalog.current_setting('request.jwt.claim.role', true), '');
    $$;

    GRANT USAGE ON SCHEMA auth TO postgres, anon, authenticated, service_role;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION auth.uid() TO postgres, anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION auth.role() TO postgres, anon, authenticated, service_role;
  `);

  const migrationFiles = readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  for (const file of migrationFiles) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    await db.exec(sql);
  }

  return db;
}

/**
 * Executes a callback inside a transaction under the specified Supabase JWT role
 * (`anon`, `authenticated`, `service_role`, or `postgres`) so RLS policies and
 * column/table privileges are enforced authentically by PostgreSQL.
 */
export async function asRole<T>(
  db: PGlite,
  context: SupabaseRoleContext,
  fn: (client: PGlite) => Promise<T>,
): Promise<T> {
  await db.exec('BEGIN');
  try {
    if (context.role === 'postgres') {
      await db.exec('RESET ROLE');
      await db.exec(`SET LOCAL "request.jwt.claim.role" = 'postgres'`);
      await db.exec(`SET LOCAL "request.jwt.claim.sub" = ''`);
    } else {
      await db.exec(`SET LOCAL ROLE ${context.role}`);
      await db.exec(`SET LOCAL "request.jwt.claim.role" = '${context.role}'`);
      const subValue = context.userId ?? '';
      await db.exec(`SET LOCAL "request.jwt.claim.sub" = '${subValue}'`);
    }

    const result = await fn(db);
    await db.exec('COMMIT');
    return result;
  } catch (error) {
    await db.exec('ROLLBACK');
    throw error;
  }
}
