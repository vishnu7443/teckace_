import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import pg from 'pg';

export type DbRow = Record<string, unknown>;

export interface DbQueryClient {
  query(sql: string, params?: Array<unknown>): Promise<{ rows: Array<DbRow> }>;
  exec?(sql: string): Promise<unknown>;
}

async function execSqlScript(client: DbQueryClient, sql: string): Promise<void> {
  if (typeof client.exec === 'function') {
    await client.exec(sql);
    return;
  }
  await client.query(sql);
}

export interface DbRoleContext {
  role: 'anon' | 'authenticated';
  userId?: string;
}

export interface PostgresGateway {
  readonly engine: 'pg' | 'local-pglite';
  asSystem<T>(fn: (client: DbQueryClient) => Promise<T>): Promise<T>;
  asRole<T>(ctx: DbRoleContext, fn: (client: DbQueryClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface CreatePostgresGatewayOptions {
  databaseUrl?: string;
  dataDir?: string | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createPostgresGateway(options: CreatePostgresGatewayOptions = {}): PostgresGateway {
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;

  if (databaseUrl && databaseUrl.trim().length > 0) {
    const pool = new pg.Pool({
      connectionString: databaseUrl.trim(),
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

    const withClient = async <T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        return await fn(client);
      } finally {
        client.release();
      }
    };

    return {
      engine: 'pg',
      asSystem: (fn) =>
        withClient(async (client) => {
          await client.query('BEGIN');
          try {
            const res = await fn(client);
            await client.query('COMMIT');
            return res;
          } catch (err) {
            await client.query('ROLLBACK');
            throw err;
          }
        }),
      asRole: (ctx, fn) =>
        withClient(async (client) => {
          const safeUserId =
            ctx.role === 'authenticated' && ctx.userId && UUID_REGEX.test(ctx.userId)
              ? ctx.userId
              : '';
          await client.query('BEGIN');
          try {
            await client.query(
              ctx.role === 'authenticated' ? 'SET LOCAL ROLE authenticated' : 'SET LOCAL ROLE anon',
            );
            await client.query(
              `SELECT
                 pg_catalog.set_config('request.jwt.claim.role', $1, true),
                 pg_catalog.set_config('request.jwt.claim.sub', $2, true)`,
              [ctx.role, safeUserId],
            );
            const res = await fn(client);
            await client.query('COMMIT');
            return res;
          } catch (err) {
            await client.query('ROLLBACK');
            throw err;
          }
        }),
      close: () => pool.end(),
    };
  }

  // Fallback for local zero-install workstation execution using persisted PostgreSQL WASM (PGlite)
  const resolvedDir =
    options.dataDir === undefined ? join(process.cwd(), 'data', 'pgdata') : options.dataDir;
  if (resolvedDir) {
    mkdirSync(resolvedDir, { recursive: true });
  }

  const pglite = resolvedDir
    ? new PGlite(resolvedDir, { extensions: { pgcrypto } })
    : new PGlite({ extensions: { pgcrypto } });

  let mutexChain: Promise<unknown> = Promise.resolve();
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const run = mutexChain.then(work, work);
    mutexChain = run.catch(() => undefined);
    return run;
  };

  return {
    engine: 'local-pglite',
    asSystem: (fn) =>
      serialize(async () => {
        await pglite.exec('RESET ROLE;');
        return fn(pglite);
      }),
    asRole: (ctx, fn) =>
      serialize(async () => {
        const safeUserId =
          ctx.role === 'authenticated' && ctx.userId && UUID_REGEX.test(ctx.userId)
            ? ctx.userId
            : '';
        await pglite.exec('BEGIN');
        try {
          await pglite.exec(
            ctx.role === 'authenticated' ? 'SET LOCAL ROLE authenticated' : 'SET LOCAL ROLE anon',
          );
          await pglite.query(
            `SELECT
               pg_catalog.set_config('request.jwt.claim.role', $1, true),
               pg_catalog.set_config('request.jwt.claim.sub', $2, true)`,
            [ctx.role, safeUserId],
          );
          const res = await fn(pglite);
          await pglite.exec('COMMIT');
          return res;
        } catch (err) {
          await pglite.exec('ROLLBACK');
          throw err;
        }
      }),
    close: async () => {
      await pglite.exec('CHECKPOINT;').catch(() => undefined);
      await pglite.close();
    },
  };
}

export async function initializePostgresSchema(
  gateway: PostgresGateway,
  options: { autoSeed?: boolean; migrationsDir?: string } = {},
): Promise<void> {
  const migrationsDir = options.migrationsDir ?? join(process.cwd(), 'supabase', 'migrations');
  const isProd = process.env.NODE_ENV === 'production';
  const autoSeed =
    options.autoSeed ??
    ((!isProd && process.env.TEKACE_AUTO_SEED !== 'false') ||
      process.env.TEKACE_ALLOW_DEMO_SEED === 'true');

  await gateway.asSystem(async (client) => {
    // 1. Ensure roles & auth schema exist cleanly outside `public`
    await execSqlScript(
      client,
      `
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
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email text UNIQUE,
        raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS auth.credentials (
        user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
        password_hash text NOT NULL,
        is_banned boolean NOT NULL DEFAULT false,
        email_confirmed boolean NOT NULL DEFAULT true,
        updated_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS auth.sessions (
        token_hash text PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        expires_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS auth.migration_history (
        filename text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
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

      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
      GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
      GRANT EXECUTE ON FUNCTION auth.role() TO anon, authenticated, service_role;
      REVOKE ALL ON TABLE auth.users, auth.credentials, auth.sessions, auth.migration_history FROM PUBLIC, anon, authenticated;
    `,
    );
  });

  // 2. Apply unapplied SQL migrations sequentially outside outer multi-statement tx (handles ALTER TYPE cleanly)
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const appliedRes = await gateway.asSystem((c) =>
    c.query('SELECT filename FROM auth.migration_history'),
  );
  const appliedSet = new Set(
    appliedRes.rows
      .map((r) => (typeof r.filename === 'string' ? r.filename : ''))
      .filter((f) => f.length > 0),
  );

  for (const file of files) {
    if (appliedSet.has(file)) {
      continue;
    }
    const sql = readFileSync(join(migrationsDir, file), 'utf8');
    await gateway.asSystem(async (client) => {
      await execSqlScript(client, sql);
      await client.query('INSERT INTO auth.migration_history (filename) VALUES ($1)', [file]);
    });
  }

  // 3. Production organizer bootstrap from env (when explicitly configured)
  await ensureConfiguredAdminBootstrap(gateway);

  // 4. Optional local dev sandbox accounts & competition (disabled by default in production)
  if (autoSeed) {
    const seedPath = join(dirname(migrationsDir), 'seed.example.sql');
    await ensureLocalDemoSeed(gateway, seedPath);
  }

  await gateway.asSystem((client) => execSqlScript(client, 'CHECKPOINT;')).catch(() => undefined);
}

async function ensureConfiguredAdminBootstrap(gateway: PostgresGateway): Promise<void> {
  const rawEmail = process.env.TEKACE_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  const rawPassword = process.env.TEKACE_ADMIN_PASSWORD ?? '';
  if (!rawEmail && !rawPassword) {
    return;
  }
  if (!rawEmail || rawPassword.length < 8) {
    throw new Error(
      'SECURITY_CONFIG_ERROR: TEKACE_ADMIN_EMAIL and TEKACE_ADMIN_PASSWORD (min 8 chars) must both be set when bootstrapping organizer credentials.',
    );
  }

  await gateway.asSystem(async (client) => {
    const orgSlug = process.env.TEKACE_ORG_SLUG?.trim() ?? 'tekace-campus-club';
    const orgName = process.env.TEKACE_ORG_NAME?.trim() ?? 'TEKACE Student Chapter';

    await client.query(
      `INSERT INTO public.organizations (slug, name, status)
       VALUES ($1, $2, 'active')
       ON CONFLICT (slug) DO NOTHING`,
      [orgSlug, orgName],
    );

    const existingUser = await client.query(
      `SELECT id FROM auth.users WHERE lower(email) = $1 LIMIT 1`,
      [rawEmail],
    );
    let adminUserId = typeof existingUser.rows[0]?.id === 'string' ? existingUser.rows[0].id : '';

    if (!adminUserId) {
      const inserted = await client.query(
        `INSERT INTO auth.users (email, raw_user_meta_data)
         VALUES ($1, '{"display_name":"Event Organizer"}'::jsonb)
         RETURNING id`,
        [rawEmail],
      );
      adminUserId = typeof inserted.rows[0]?.id === 'string' ? inserted.rows[0].id : '';
    }

    await client.query(
      `INSERT INTO auth.credentials (user_id, password_hash, is_banned, email_confirmed)
       VALUES ($1::uuid, extensions.crypt($2, extensions.gen_salt('bf')), false, true)
       ON CONFLICT (user_id) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           is_banned = false,
           email_confirmed = true,
           updated_at = now()`,
      [adminUserId, rawPassword],
    );

    await client.query(
      `INSERT INTO public.profiles (id, display_name, email, is_platform_superadmin)
       VALUES ($1::uuid, 'Event Organizer', $2, false)
       ON CONFLICT (id) DO UPDATE
       SET email = EXCLUDED.email`,
      [adminUserId, rawEmail],
    );

    await client.query(
      `INSERT INTO public.organization_members (organization_id, user_id, role)
       SELECT id, $1::uuid, 'org_owner'::public.org_role
       FROM public.organizations
       WHERE slug = $2
       ON CONFLICT DO NOTHING`,
      [adminUserId, orgSlug],
    );
  });
}

const FIXED_ADMIN_EMAIL = (process.env.TEKACE_ADMIN_EMAIL ?? 'admin@tekace.test')
  .trim()
  .toLowerCase();
const FIXED_ADMIN_PASSWORD = process.env.TEKACE_ADMIN_PASSWORD ?? 'TekaceAdmin!2026';

async function ensureLocalDemoSeed(gateway: PostgresGateway, seedSqlPath: string): Promise<void> {
  await gateway.asSystem(async (client) => {
    const studentId = '11111111-1111-4111-8111-111111111111';
    const adminId = '22222222-2222-4222-8222-222222222222';

    await client.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data)
       VALUES
         ($1, 'student@tekace.test', '{"display_name":"Student Captain"}'::jsonb),
         ($2, $3, '{"display_name":"Event Organizer"}'::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [studentId, adminId, FIXED_ADMIN_EMAIL],
    );

    await client.query(
      `INSERT INTO auth.credentials (user_id, password_hash, is_banned, email_confirmed)
       VALUES
         ($1, extensions.crypt($3, extensions.gen_salt('bf')), false, true),
         ($2, extensions.crypt($4, extensions.gen_salt('bf')), false, true)
       ON CONFLICT (user_id) DO NOTHING`,
      [studentId, adminId, 'TekaceStudent!2026', FIXED_ADMIN_PASSWORD],
    );

    const seedSql = readFileSync(seedSqlPath, 'utf8');
    await execSqlScript(client, seedSql);

    // Guarantee fixed admin profile and organization ownership even on pre-seeded databases
    await client.query(
      `INSERT INTO public.profiles (id, display_name, email, is_platform_superadmin)
       VALUES ($1, 'Event Organizer', $2, false)
       ON CONFLICT (id) DO NOTHING`,
      [adminId, FIXED_ADMIN_EMAIL],
    );
    await client.query(
      `INSERT INTO public.organization_members (organization_id, user_id, role)
       SELECT id, $1::uuid, 'org_owner'::public.org_role
       FROM public.organizations
       WHERE slug = 'tekace-campus-club'
       ON CONFLICT DO NOTHING`,
      [adminId],
    );

    // Ensure 4 campus @sritcbe.ac.in demo accounts exist with hashed starter password test@123
    const campusStudents = [
      {
        id: '33333333-3333-4333-8333-333333333301',
        email: 'arjun.22cse@sritcbe.ac.in',
        name: 'Arjun 22cse',
        roll: 'arjun.22cse',
      },
      {
        id: '33333333-3333-4333-8333-333333333302',
        email: 'divya.22cse@sritcbe.ac.in',
        name: 'Divya 22cse',
        roll: 'divya.22cse',
      },
      {
        id: '33333333-3333-4333-8333-333333333303',
        email: 'karthik.22cse@sritcbe.ac.in',
        name: 'Karthik 22cse',
        roll: 'karthik.22cse',
      },
      {
        id: '33333333-3333-4333-8333-333333333304',
        email: 'meera.22cse@sritcbe.ac.in',
        name: 'Meera 22cse',
        roll: 'meera.22cse',
      },
    ];
    for (const s of campusStudents) {
      await client.query(
        `INSERT INTO auth.users (id, email, raw_user_meta_data)
         VALUES ($1, $2, jsonb_build_object('display_name', $3::text, 'campus_domain', 'sritcbe.ac.in'))
         ON CONFLICT (id) DO NOTHING`,
        [s.id, s.email, s.name],
      );
      await client.query(
        `INSERT INTO auth.credentials (user_id, password_hash, is_banned, email_confirmed)
         VALUES ($1, extensions.crypt($2, extensions.gen_salt('bf')), false, true)
         ON CONFLICT (user_id) DO NOTHING`,
        [s.id, 'test@123'],
      );
      await client.query(
        `UPDATE public.profiles SET roll_number = COALESCE(roll_number, $2) WHERE id = $1::uuid`,
        [s.id, s.roll],
      );
    }
  });
}
