import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { generateOptionalAiDrafts, getAiDraftStatus } from './aiDraftHelper.ts';
import type { DbQueryClient, PostgresGateway } from './db.ts';
import {
  extractSafeExtension,
  sanitizeOriginalFilename,
  validateUploadedFileBinary,
} from './fileSecurity.ts';
import { parseStructuredImportBuffer } from './importParser.ts';
import { executeAllowlistedRpc, RpcBadRequestError, RpcNotFoundError } from './rpcExecutor.ts';
import {
  handleAuthenticatedInlineAsset,
  handleCreateSignedDownloadUrl,
  handleSignedStorageDownload,
  handleStorageUpload,
  readBinaryStream,
  StorageHttpError,
} from './storageHandler.ts';

const IMPORT_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface RequestHandlerOptions {
  storageRoot?: string;
  serveStatic?: boolean;
  distDir?: string;
}

const SESSION_COOKIE_NAME = 'tekace_session';
const ADMIN_SESSION_COOKIE_NAME = 'tekace_admin_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const CAMPUS_EMAIL_REGEX = /^[a-z0-9][a-z0-9._-]{0,63}@sritcbe\.ac\.in$/i;
const CAMPUS_DEFAULT_PASSWORD = 'test@123';
const AUTH_RATE_WINDOW_MS = 10 * 60 * 1000;
const AUTH_MAX_FAILURES = 6;

const STATIC_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function formatCampusDisplayName(email: string): string {
  const local = email.split('@')[0] ?? 'Student';
  const cleaned = local
    .replace(/[._-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return cleaned.length >= 2 ? cleaned.slice(0, 80) : `Student ${local}`.slice(0, 80);
}

interface AuthenticatedUserRecord {
  id: string;
  email: string;
  raw_user_meta_data: Record<string, unknown>;
  created_at: string;
  is_banned: boolean;
  email_confirmed: boolean;
}

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) {
    return result;
  }
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) {
      continue;
    }
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    result[key] = decodeURIComponent(value);
  }
  return result;
}

function getClientIp(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim().length > 0) {
    return fwd.split(',')[0]?.trim() ?? 'unknown';
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function buildSessionCookie(
  rawToken: string,
  maxAgeSeconds: number,
  cookieName = SESSION_COOKIE_NAME,
  req?: IncomingMessage,
): string {
  const fwdProto = req?.headers['x-forwarded-proto'];
  const isHttps =
    (typeof fwdProto === 'string' && fwdProto.split(',')[0]?.trim().toLowerCase() === 'https') ||
    Boolean((req?.socket as { encrypted?: boolean } | undefined)?.encrypted) ||
    process.env.FORCE_SECURE_COOKIES === 'true';
  const secureFlag = isHttps ? '; Secure' : '';
  return `${cookieName}=${encodeURIComponent(rawToken)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${String(maxAgeSeconds)}${secureFlag}`;
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Array<Buffer> = [];
    let total = 0;

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new RpcBadRequestError('Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          reject(new RpcBadRequestError('JSON object expected'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new RpcBadRequestError('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

const GZIP_COMPRESSIBLE_MIME_REGEX = /^(text\/|application\/(?:json|javascript)|image\/svg\+xml)/i;

interface CachedStaticAsset {
  mime: string;
  cacheControl: string;
  raw: Buffer;
  gzipped: Buffer | null;
}

function acceptsGzip(req?: IncomingMessage): boolean {
  const enc = req?.headers['accept-encoding'];
  return typeof enc === 'string' && /\bgzip\b/i.test(enc);
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  req?: IncomingMessage,
): void {
  const json = JSON.stringify(body);
  const raw = Buffer.from(json, 'utf8');
  if (raw.length >= 512 && acceptsGzip(req)) {
    const gz = gzipSync(raw, { level: 6 });
    res.writeHead(statusCode, {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Encoding': 'gzip',
      Vary: 'Accept-Encoding',
      'Content-Length': String(gz.length),
    });
    res.end(gz);
    return;
  }
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': String(raw.length),
  });
  res.end(raw);
}

function tryServeStaticSpa(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  distDir: string,
  staticCache: Map<string, CachedStaticAsset>,
): boolean {
  const resolvedDist = resolve(distDir);
  if (!existsSync(resolvedDist)) {
    return false;
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return false;
  }

  const trimmed = decodedPath.replace(/^\/+/, '');
  const candidate = resolve(resolvedDist, trimmed || 'index.html');
  if (candidate !== resolvedDist && !candidate.startsWith(resolvedDist + sep)) {
    return false;
  }

  const serveFile = (filePath: string, isImmutableAsset: boolean): boolean => {
    try {
      let cached = isImmutableAsset ? staticCache.get(filePath) : undefined;
      if (!cached) {
        const st = statSync(filePath);
        if (!st.isFile()) {
          return false;
        }
        const ext = extname(filePath).toLowerCase();
        const mime = STATIC_MIME_TYPES[ext] ?? 'application/octet-stream';
        const cacheControl = isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache';
        const raw = readFileSync(filePath);
        const gzipped =
          raw.length >= 512 && GZIP_COMPRESSIBLE_MIME_REGEX.test(mime)
            ? gzipSync(raw, { level: 6 })
            : null;
        cached = { mime, cacheControl, raw, gzipped };
        if (isImmutableAsset && staticCache.size < 250) {
          staticCache.set(filePath, cached);
        }
      }

      if (cached.gzipped && acceptsGzip(req)) {
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': cached.mime,
          'Cache-Control': cached.cacheControl,
          'Content-Encoding': 'gzip',
          Vary: 'Accept-Encoding',
          'Content-Length': String(cached.gzipped.length),
        });
        res.end(cached.gzipped);
        return true;
      }

      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': cached.mime,
        'Cache-Control': cached.cacheControl,
        'Content-Length': String(cached.raw.length),
      });
      res.end(cached.raw);
      return true;
    } catch {
      return false;
    }
  };

  if (trimmed && trimmed !== 'index.html') {
    const isAsset = trimmed.startsWith('assets/');
    if (serveFile(candidate, isAsset)) {
      return true;
    }
    // Missing asset files should return 404 rather than HTML fallback.
    if (extname(trimmed)) {
      return false;
    }
  }

  return serveFile(join(resolvedDist, 'index.html'), false);
}

async function checkIsOrganizerOnClient(client: DbQueryClient, userId: string): Promise<boolean> {
  const q = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM public.event_staff
       WHERE user_id = $1::uuid AND role IN ('event_admin', 'grader')
     ) OR EXISTS (
       SELECT 1 FROM public.organization_members
       WHERE user_id = $1::uuid AND role IN ('org_owner', 'org_admin')
     ) AS ok`,
    [userId],
  );
  return Boolean(q.rows[0]?.ok);
}

function toFrontendUser(row: AuthenticatedUserRecord, isAdmin = false) {
  return {
    id: row.id,
    email: row.email,
    aud: 'authenticated',
    created_at: new Date(row.created_at).toISOString(),
    app_metadata: {
      is_admin: isAdmin,
      portal_role: isAdmin ? 'admin' : 'student',
    },
    user_metadata: row.raw_user_meta_data,
  };
}

function parseAuthUserRow(
  row: Record<string, unknown> | undefined,
): (AuthenticatedUserRecord & { expires_at?: string }) | null {
  if (!row || typeof row.id !== 'string' || typeof row.email !== 'string') {
    return null;
  }
  const meta =
    row.raw_user_meta_data &&
    typeof row.raw_user_meta_data === 'object' &&
    !Array.isArray(row.raw_user_meta_data)
      ? (row.raw_user_meta_data as Record<string, unknown>)
      : {};
  return {
    id: row.id,
    email: row.email,
    raw_user_meta_data: meta,
    created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
    is_banned: Boolean(row.is_banned),
    email_confirmed: Boolean(row.email_confirmed),
    expires_at: typeof row.expires_at === 'string' ? row.expires_at : undefined,
  };
}

async function resolveSessionUser(
  gateway: PostgresGateway,
  rawToken: string | undefined,
): Promise<{ user: AuthenticatedUserRecord; isAdmin: boolean; expiresAt: string } | null> {
  if (!rawToken) {
    return null;
  }
  const tokenHash = hashToken(rawToken);
  return gateway.asSystem(async (client) => {
    const res = await client.query(
      `SELECT u.id, u.email, u.raw_user_meta_data, u.created_at::text AS created_at,
              c.is_banned, c.email_confirmed, s.expires_at::text AS expires_at,
              (
                EXISTS (
                  SELECT 1 FROM public.event_staff es
                  WHERE es.user_id = u.id AND es.role IN ('event_admin', 'grader')
                ) OR EXISTS (
                  SELECT 1 FROM public.organization_members om
                  WHERE om.user_id = u.id AND om.role IN ('org_owner', 'org_admin')
                )
              ) AS is_admin
       FROM auth.sessions s
       JOIN auth.users u ON u.id = s.user_id
       JOIN auth.credentials c ON c.user_id = u.id
       WHERE s.token_hash = $1
         AND s.expires_at > now()`,
      [tokenHash],
    );
    const rawRow = res.rows[0];
    const row = parseAuthUserRow(rawRow);
    if (!row) {
      return null;
    }
    if (row.is_banned) {
      await client.query('DELETE FROM auth.sessions WHERE token_hash = $1', [tokenHash]);
      return null;
    }
    return { user: row, isAdmin: Boolean(rawRow?.is_admin), expiresAt: row.expires_at ?? '' };
  });
}

export function createRequestHandler(
  gateway: PostgresGateway,
  options: RequestHandlerOptions = {},
) {
  const storageRoot = options.storageRoot ?? join(process.cwd(), 'data', 'storage');
  const distDir = options.distDir ?? join(process.cwd(), 'dist');
  const serveStatic =
    options.serveStatic ??
    (process.env.NODE_ENV === 'production' || process.env.SERVE_STATIC === 'true');

  const authFailureMap = new Map<string, { count: number; resetAt: number }>();
  const staticAssetCache = new Map<string, CachedStaticAsset>();

  const isAuthRateLimited = (key: string): boolean => {
    const entry = authFailureMap.get(key);
    if (!entry) {
      return false;
    }
    if (Date.now() > entry.resetAt) {
      authFailureMap.delete(key);
      return false;
    }
    return entry.count >= AUTH_MAX_FAILURES;
  };

  const recordAuthFailure = (key: string): void => {
    const now = Date.now();
    const entry = authFailureMap.get(key);
    if (!entry || now > entry.resetAt) {
      authFailureMap.set(key, { count: 1, resetAt: now + AUTH_RATE_WINDOW_MS });
      return;
    }
    entry.count += 1;
  };

  const clearAuthFailures = (key: string): void => {
    authFailureMap.delete(key);
  };

  return async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const urlObj = new URL(req.url ?? '/', 'http://127.0.0.1');
    const path = urlObj.pathname;
    const method = (req.method ?? 'GET').toUpperCase();
    const cookies = parseCookies(req.headers.cookie);
    const portalHeader = req.headers['x-tekace-portal'];
    const rawStudentToken = cookies[SESSION_COOKIE_NAME];
    const rawAdminToken = cookies[ADMIN_SESSION_COOKIE_NAME];
    const rawToken = portalHeader === 'admin' ? rawAdminToken : rawStudentToken;
    const clientIp = getClientIp(req);

    try {
      if (method === 'GET' && path === '/api/health') {
        const ping = await gateway.asSystem((c) => c.query('SELECT now()::text AS now'));
        const postgresNow = ping.rows[0]?.now;
        sendJson(res, 200, {
          status: 'ok',
          engine: gateway.engine,
          postgresTime: typeof postgresNow === 'string' ? postgresNow : null,
        });
        return;
      }

      if (method === 'GET' && path === '/api/admin-auth/session') {
        const resolved = await resolveSessionUser(gateway, rawAdminToken);
        if (!resolved?.isAdmin) {
          sendJson(res, 200, { data: { session: null, user: null }, error: null }, req);
          return;
        }
        const user = toFrontendUser(resolved.user, true);
        sendJson(
          res,
          200,
          {
            data: {
              user,
              session: {
                access_token: 'cookie-admin-session',
                refresh_token: 'cookie-admin-session',
                expires_in: SESSION_TTL_SECONDS,
                token_type: 'bearer',
                user,
              },
            },
            error: null,
          },
          req,
        );
        return;
      }

      if (method === 'GET' && path === '/api/admin-auth/user') {
        const resolved = await resolveSessionUser(gateway, rawAdminToken);
        if (!resolved) {
          sendJson(
            res,
            401,
            {
              data: { user: null },
              error: { message: 'JWT expired or invalid admin session' },
            },
            req,
          );
          return;
        }
        if (!resolved.isAdmin) {
          sendJson(
            res,
            403,
            {
              data: { user: null },
              error: { message: 'FORBIDDEN: admin authorization required' },
            },
            req,
          );
          return;
        }
        sendJson(
          res,
          200,
          { data: { user: toFrontendUser(resolved.user, true) }, error: null },
          req,
        );
        return;
      }

      if (method === 'POST' && path === '/api/admin-auth/login') {
        const body = await readJsonBody(req);
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const rateKey = `admin:${clientIp}:${email || 'unknown'}`;

        if (isAuthRateLimited(rateKey)) {
          sendJson(res, 429, {
            data: { session: null, user: null },
            error: {
              message:
                'RATE_LIMITED: Too many failed organizer sign-in attempts. Wait 10 minutes before retrying.',
            },
          });
          return;
        }

        if (!email || !password) {
          sendJson(res, 400, {
            data: { session: null, user: null },
            error: { message: 'Invalid login credentials' },
          });
          return;
        }

        const adminOutcome = await gateway.asSystem(async (client) => {
          const verified = await client.query(
            `SELECT u.id, u.email, u.raw_user_meta_data, u.created_at::text AS created_at,
                    c.is_banned, c.email_confirmed
             FROM auth.users u
             JOIN auth.credentials c ON c.user_id = u.id
             WHERE lower(u.email) = $1
               AND extensions.crypt($2, c.password_hash) = c.password_hash
             LIMIT 1`,
            [email, password],
          );
          const userRow = parseAuthUserRow(verified.rows[0]);
          if (!userRow) {
            return { ok: false as const, error: 'Invalid admin credentials', status: 401 };
          }
          if (userRow.is_banned) {
            return { ok: false as const, error: 'User is banned', status: 403 };
          }
          if (!userRow.email_confirmed) {
            return { ok: false as const, error: 'Email not confirmed', status: 403 };
          }
          const isAdmin = await checkIsOrganizerOnClient(client, userRow.id);
          if (!isAdmin) {
            return {
              ok: false as const,
              error:
                'FORBIDDEN: Isolated Admin Portal requires organizer credentials. Students must use Team Sign In.',
              status: 403,
            };
          }

          const token = randomBytes(32).toString('hex');
          const tokenHash = hashToken(token);
          await client.query(
            `INSERT INTO auth.sessions (token_hash, user_id, expires_at)
             VALUES ($1, $2, now() + ($3 * interval '1 second'))`,
            [tokenHash, userRow.id, SESSION_TTL_SECONDS],
          );
          return { ok: true as const, token, userRow };
        });

        if (!adminOutcome.ok) {
          recordAuthFailure(rateKey);
          sendJson(res, adminOutcome.status, {
            data: { session: null, user: null },
            error: { message: adminOutcome.error },
          });
          return;
        }

        clearAuthFailures(rateKey);
        const user = toFrontendUser(adminOutcome.userRow, true);
        res.setHeader(
          'Set-Cookie',
          buildSessionCookie(
            adminOutcome.token,
            SESSION_TTL_SECONDS,
            ADMIN_SESSION_COOKIE_NAME,
            req,
          ),
        );
        sendJson(res, 200, {
          data: {
            user,
            session: {
              access_token: 'cookie-admin-session',
              refresh_token: 'cookie-admin-session',
              expires_in: SESSION_TTL_SECONDS,
              token_type: 'bearer',
              user,
            },
          },
          error: null,
        });
        return;
      }

      if (method === 'POST' && path === '/api/admin-auth/logout') {
        if (rawAdminToken) {
          const tokenHash = hashToken(rawAdminToken);
          await gateway.asSystem((c) =>
            c.query('DELETE FROM auth.sessions WHERE token_hash = $1', [tokenHash]),
          );
        }
        res.setHeader('Set-Cookie', buildSessionCookie('', 0, ADMIN_SESSION_COOKIE_NAME, req));
        sendJson(res, 200, { error: null });
        return;
      }

      if (method === 'GET' && path === '/api/auth/session') {
        const resolved = await resolveSessionUser(gateway, rawStudentToken);
        if (!resolved) {
          sendJson(res, 200, { data: { session: null, user: null }, error: null }, req);
          return;
        }
        const user = toFrontendUser(resolved.user, resolved.isAdmin);
        sendJson(
          res,
          200,
          {
            data: {
              user,
              session: {
                access_token: 'cookie-session',
                refresh_token: 'cookie-session',
                expires_in: SESSION_TTL_SECONDS,
                token_type: 'bearer',
                user,
              },
            },
            error: null,
          },
          req,
        );
        return;
      }

      if (method === 'GET' && path === '/api/auth/user') {
        const resolved = await resolveSessionUser(gateway, rawStudentToken);
        if (!resolved) {
          sendJson(
            res,
            401,
            {
              data: { user: null },
              error: { message: 'JWT expired or invalid session' },
            },
            req,
          );
          return;
        }
        sendJson(
          res,
          200,
          { data: { user: toFrontendUser(resolved.user, resolved.isAdmin) }, error: null },
          req,
        );
        return;
      }

      if (method === 'POST' && path === '/api/auth/login') {
        const body = await readJsonBody(req);
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const rateKey = `student:${clientIp}:${email || 'unknown'}`;

        if (isAuthRateLimited(rateKey)) {
          sendJson(res, 429, {
            data: { session: null, user: null },
            error: {
              message:
                'RATE_LIMITED: Too many failed sign-in attempts. Wait 10 minutes before retrying.',
            },
          });
          return;
        }

        if (!email || !password) {
          sendJson(res, 400, {
            data: { session: null, user: null },
            error: { message: 'Invalid login credentials' },
          });
          return;
        }

        const authOutcome = await gateway.asSystem(async (client) => {
          const existingRes = await client.query(
            `SELECT u.id, u.email, u.raw_user_meta_data, u.created_at::text AS created_at,
                    c.is_banned, c.email_confirmed, c.password_hash
             FROM auth.users u
             JOIN auth.credentials c ON c.user_id = u.id
             WHERE lower(u.email) = $1
             LIMIT 1`,
            [email],
          );

          let userRow: (AuthenticatedUserRecord & { expires_at?: string }) | null;
          const existingRow = existingRes.rows[0];

          if (!existingRow) {
            if (!CAMPUS_EMAIL_REGEX.test(email)) {
              return { ok: false as const, error: 'Invalid login credentials', status: 401 };
            }
            if (password !== CAMPUS_DEFAULT_PASSWORD) {
              return {
                ok: false as const,
                error:
                  'First-time @sritcbe.ac.in student login requires campus starter password test@123',
                status: 401,
              };
            }

            const displayName = formatCampusDisplayName(email);
            const rollNo = email.split('@')[0] ?? email;
            const created = await client.query(
              `INSERT INTO auth.users (email, raw_user_meta_data)
               VALUES ($1, jsonb_build_object('display_name', $2::text, 'campus_domain', 'sritcbe.ac.in'))
               ON CONFLICT (email) DO UPDATE SET raw_user_meta_data = auth.users.raw_user_meta_data
               RETURNING id, email, raw_user_meta_data, created_at::text AS created_at`,
              [email, displayName],
            );
            const rawCreatedId = created.rows[0]?.id;
            const createdId = typeof rawCreatedId === 'string' ? rawCreatedId : '';
            await client.query(
              `INSERT INTO auth.credentials (user_id, password_hash, is_banned, email_confirmed)
               VALUES ($1::uuid, extensions.crypt($2, extensions.gen_salt('bf')), false, true)
               ON CONFLICT (user_id) DO NOTHING`,
              [createdId, CAMPUS_DEFAULT_PASSWORD],
            );
            await client.query(
              `UPDATE public.profiles
               SET roll_number = COALESCE(roll_number, $2)
               WHERE id = $1::uuid`,
              [createdId, rollNo],
            );
            userRow = parseAuthUserRow({
              ...created.rows[0],
              is_banned: false,
              email_confirmed: true,
            });
          } else {
            const verified = await client.query(
              `SELECT u.id, u.email, u.raw_user_meta_data, u.created_at::text AS created_at,
                      c.is_banned, c.email_confirmed
               FROM auth.users u
               JOIN auth.credentials c ON c.user_id = u.id
               WHERE lower(u.email) = $1
                 AND extensions.crypt($2, c.password_hash) = c.password_hash
               LIMIT 1`,
              [email, password],
            );
            userRow = parseAuthUserRow(verified.rows[0]);
          }

          if (!userRow) {
            return { ok: false as const, error: 'Invalid login credentials', status: 401 };
          }
          if (userRow.is_banned) {
            return { ok: false as const, error: 'User is banned', status: 403 };
          }
          if (!userRow.email_confirmed) {
            return { ok: false as const, error: 'Email not confirmed', status: 403 };
          }

          const token = randomBytes(32).toString('hex');
          const tokenHash = hashToken(token);
          await client.query(
            `INSERT INTO auth.sessions (token_hash, user_id, expires_at)
             VALUES ($1, $2, now() + ($3 * interval '1 second'))`,
            [tokenHash, userRow.id, SESSION_TTL_SECONDS],
          );

          const isAdmin = await checkIsOrganizerOnClient(client, userRow.id);
          return { ok: true as const, token, userRow, isAdmin };
        });

        if (!authOutcome.ok) {
          recordAuthFailure(rateKey);
          sendJson(res, authOutcome.status, {
            data: { session: null, user: null },
            error: { message: authOutcome.error },
          });
          return;
        }

        clearAuthFailures(rateKey);
        const user = toFrontendUser(authOutcome.userRow, authOutcome.isAdmin);
        res.setHeader(
          'Set-Cookie',
          buildSessionCookie(authOutcome.token, SESSION_TTL_SECONDS, SESSION_COOKIE_NAME, req),
        );
        sendJson(res, 200, {
          data: {
            user,
            session: {
              access_token: 'cookie-session',
              refresh_token: 'cookie-session',
              expires_in: SESSION_TTL_SECONDS,
              token_type: 'bearer',
              user,
            },
          },
          error: null,
        });
        return;
      }

      if (method === 'POST' && path === '/api/auth/logout') {
        if (rawStudentToken) {
          const tokenHash = hashToken(rawStudentToken);
          await gateway.asSystem((c) =>
            c.query('DELETE FROM auth.sessions WHERE token_hash = $1', [tokenHash]),
          );
        }
        res.setHeader('Set-Cookie', buildSessionCookie('', 0, SESSION_COOKIE_NAME, req));
        sendJson(res, 200, { error: null });
        return;
      }

      if (method === 'POST' && path.startsWith('/api/rpc/')) {
        const fnName = path.slice('/api/rpc/'.length).trim();
        const body = await readJsonBody(req);
        const resolved = await resolveSessionUser(gateway, rawToken);

        const data = await executeAllowlistedRpc(gateway, fnName, resolved?.user.id, body);
        sendJson(res, 200, { data, error: null }, req);
        return;
      }

      if (method === 'POST' && path === '/api/storage/upload') {
        const resolved = await resolveSessionUser(gateway, rawToken);
        if (!resolved) {
          sendJson(res, 401, { data: null, error: { message: 'UNAUTHORIZED: login required' } });
          return;
        }
        const data = await handleStorageUpload(req, urlObj, gateway, resolved.user.id, storageRoot);
        sendJson(res, 200, { data, error: null });
        return;
      }

      if (method === 'POST' && path === '/api/storage/signed-url') {
        const resolved = await resolveSessionUser(gateway, rawToken);
        if (!resolved) {
          sendJson(res, 401, { data: null, error: { message: 'UNAUTHORIZED: login required' } });
          return;
        }
        const body = await readJsonBody(req);
        const fileId = typeof body.fileId === 'string' ? body.fileId : '';
        const data = await handleCreateSignedDownloadUrl(gateway, resolved.user.id, fileId);
        sendJson(res, 200, { data, error: null });
        return;
      }

      if (method === 'GET' && path.startsWith('/api/storage/asset/')) {
        const studentSession = rawStudentToken
          ? await resolveSessionUser(gateway, rawStudentToken)
          : null;
        const adminSession = rawAdminToken
          ? await resolveSessionUser(gateway, rawAdminToken)
          : null;
        const preferAdmin =
          portalHeader === 'admin' ||
          urlObj.searchParams.get('portal') === 'admin' ||
          (typeof req.headers.referer === 'string' && req.headers.referer.includes('/admin'));
        const orderedSessions = preferAdmin
          ? [adminSession, studentSession]
          : [studentSession, adminSession];
        const candidateUserIds = orderedSessions
          .map((s) => s?.user.id ?? null)
          .filter((id, idx, arr): id is string => Boolean(id) && arr.indexOf(id) === idx);
        if (candidateUserIds.length === 0) {
          sendJson(res, 401, { data: null, error: { message: 'UNAUTHORIZED: login required' } });
          return;
        }
        const fileId = decodeURIComponent(path.slice('/api/storage/asset/'.length)).trim();
        await handleAuthenticatedInlineAsset(res, gateway, candidateUserIds, fileId, storageRoot);
        return;
      }

      if (method === 'GET' && path.startsWith('/api/storage/download/')) {
        const studentSession = await resolveSessionUser(gateway, rawToken);
        const adminSession = rawAdminToken
          ? await resolveSessionUser(gateway, rawAdminToken)
          : null;
        const targetUid = urlObj.searchParams.get('uid');
        const resolved =
          targetUid && adminSession?.user.id === targetUid
            ? adminSession
            : (studentSession ?? adminSession);
        if (!resolved) {
          sendJson(res, 401, { data: null, error: { message: 'UNAUTHORIZED: login required' } });
          return;
        }
        const fileId = decodeURIComponent(path.slice('/api/storage/download/'.length)).trim();
        await handleSignedStorageDownload(
          res,
          urlObj,
          gateway,
          resolved.user.id,
          fileId,
          storageRoot,
        );
        return;
      }

      if (method === 'POST' && path === '/api/admin/import/parse') {
        const resolved = await resolveSessionUser(gateway, rawToken);
        if (!resolved) {
          sendJson(res, 401, { data: null, error: { message: 'UNAUTHORIZED: login required' } });
          return;
        }
        const eventId = urlObj.searchParams.get('eventId') ?? '';
        if (!IMPORT_UUID_REGEX.test(eventId)) {
          sendJson(res, 400, {
            data: null,
            error: { message: 'Valid eventId parameter required' },
          });
          return;
        }
        const isAdmin = await gateway.asRole(
          { role: 'authenticated', userId: resolved.user.id },
          async (c) => {
            const q = await c.query(
              `SELECT public.has_event_role($1::uuid, ARRAY['event_admin']::public.event_staff_role[]) AS ok`,
              [eventId],
            );
            return Boolean(q.rows[0]?.ok);
          },
        );
        if (!isAdmin) {
          sendJson(res, 403, {
            data: null,
            error: { message: 'FORBIDDEN: event_admin role required for content import' },
          });
          return;
        }

        const rawNameHeader = req.headers['x-file-name'];
        const rawName =
          typeof rawNameHeader === 'string' && rawNameHeader.trim()
            ? decodeURIComponent(rawNameHeader)
            : (urlObj.searchParams.get('filename') ?? 'import.json');
        const safeName = sanitizeOriginalFilename(rawName);
        const ext = extractSafeExtension(safeName);
        if (!['json', 'csv', 'xlsx', 'docx', 'pdf'].includes(ext)) {
          sendJson(res, 400, {
            data: null,
            error: { message: 'Import supports .json, .csv, .xlsx, .docx, and .pdf files only' },
          });
          return;
        }

        const buffer = await readBinaryStream(req, 10 * 1024 * 1024);
        const check = validateUploadedFileBinary(buffer, safeName, 'application/octet-stream');
        if (!check.ok) {
          sendJson(res, 400, { data: null, error: { message: `${check.code}: ${check.message}` } });
          return;
        }

        const preview = parseStructuredImportBuffer(
          buffer,
          safeName,
          ext as 'json' | 'csv' | 'xlsx' | 'docx' | 'pdf',
        );
        sendJson(res, 200, { data: preview, error: null });
        return;
      }

      if (method === 'GET' && path === '/api/admin/import/ai-status') {
        const resolved = await resolveSessionUser(gateway, rawToken);
        if (!resolved) {
          sendJson(res, 401, { data: null, error: { message: 'UNAUTHORIZED: login required' } });
          return;
        }
        sendJson(res, 200, { data: getAiDraftStatus(), error: null });
        return;
      }

      if (method === 'POST' && path === '/api/admin/import/ai-draft') {
        const resolved = await resolveSessionUser(gateway, rawToken);
        if (!resolved) {
          sendJson(res, 401, { data: null, error: { message: 'UNAUTHORIZED: login required' } });
          return;
        }
        const body = await readJsonBody(req);
        const eventId = typeof body.eventId === 'string' ? body.eventId : '';
        if (!IMPORT_UUID_REGEX.test(eventId)) {
          sendJson(res, 400, { data: null, error: { message: 'Valid eventId required' } });
          return;
        }
        const isAdmin = await gateway.asRole(
          { role: 'authenticated', userId: resolved.user.id },
          async (c) => {
            const q = await c.query(
              `SELECT public.has_event_role($1::uuid, ARRAY['event_admin']::public.event_staff_role[]) AS ok`,
              [eventId],
            );
            return Boolean(q.rows[0]?.ok);
          },
        );
        if (!isAdmin) {
          sendJson(res, 403, {
            data: null,
            error: { message: 'FORBIDDEN: event_admin role required for AI drafting' },
          });
          return;
        }

        const topic = typeof body.topic === 'string' ? body.topic : '';
        const count = typeof body.count === 'number' ? body.count : 3;
        const sourceExcerpt = typeof body.sourceExcerpt === 'string' ? body.sourceExcerpt : '';
        const draftResult = await generateOptionalAiDrafts(topic, count, sourceExcerpt);
        sendJson(res, 200, { data: draftResult, error: null });
        return;
      }

      if (method === 'POST' && path === '/api/admin/students/provision') {
        const resolved = await resolveSessionUser(gateway, rawToken);
        if (!resolved) {
          sendJson(res, 401, { data: null, error: { message: 'UNAUTHORIZED: login required' } });
          return;
        }
        const body = await readJsonBody(req);
        const rawEmails = Array.isArray(body.emails)
          ? body.emails.filter((e): e is string => typeof e === 'string')
          : [];

        const isAnyAdmin = await gateway.asRole(
          { role: 'authenticated', userId: resolved.user.id },
          async (c) => {
            const q = await c.query(
              `SELECT EXISTS (
                 SELECT 1 FROM public.event_staff WHERE user_id = auth.uid() AND role = 'event_admin'
               ) OR EXISTS (
                 SELECT 1 FROM public.organization_members WHERE user_id = auth.uid() AND role IN ('org_owner', 'org_admin')
               ) AS ok`,
            );
            return Boolean(q.rows[0]?.ok);
          },
        );
        if (!isAnyAdmin) {
          sendJson(res, 403, {
            data: null,
            error: { message: 'FORBIDDEN: organizer role required to provision student roster' },
          });
          return;
        }

        const result = await gateway.asSystem(async (client) => {
          let createdCount = 0;
          let skippedCount = 0;
          const invalidEmails: Array<string> = [];

          for (const rawItem of rawEmails.slice(0, 500)) {
            const emailNorm = rawItem.trim().toLowerCase();
            if (!emailNorm) {
              continue;
            }
            if (!CAMPUS_EMAIL_REGEX.test(emailNorm)) {
              invalidEmails.push(rawItem.trim());
              continue;
            }

            const existing = await client.query(
              `SELECT id FROM auth.users WHERE lower(email) = $1 LIMIT 1`,
              [emailNorm],
            );
            if (existing.rows.length > 0) {
              skippedCount += 1;
              continue;
            }

            const displayName = formatCampusDisplayName(emailNorm);
            const rollNo = emailNorm.split('@')[0] ?? emailNorm;
            const ins = await client.query(
              `INSERT INTO auth.users (email, raw_user_meta_data)
               VALUES ($1, jsonb_build_object('display_name', $2::text, 'campus_domain', 'sritcbe.ac.in'))
               RETURNING id`,
              [emailNorm, displayName],
            );
            const rawNewId = ins.rows[0]?.id;
            const newId = typeof rawNewId === 'string' ? rawNewId : '';
            await client.query(
              `INSERT INTO auth.credentials (user_id, password_hash, is_banned, email_confirmed)
               VALUES ($1::uuid, extensions.crypt($2, extensions.gen_salt('bf')), false, true)
               ON CONFLICT (user_id) DO NOTHING`,
              [newId, CAMPUS_DEFAULT_PASSWORD],
            );
            await client.query(`UPDATE public.profiles SET roll_number = $2 WHERE id = $1::uuid`, [
              newId,
              rollNo,
            ]);
            createdCount += 1;
          }

          return { createdCount, skippedCount, invalidEmails };
        });

        sendJson(res, 200, { data: result, error: null });
        return;
      }

      if ((method === 'GET' || method === 'HEAD') && !path.startsWith('/api/') && serveStatic) {
        if (tryServeStaticSpa(req, res, path, distDir, staticAssetCache)) {
          return;
        }
      }

      sendJson(res, 404, { data: null, error: { message: 'API route not found' } });
    } catch (err) {
      if (err instanceof StorageHttpError) {
        sendJson(res, err.status, { data: null, error: { message: err.message } });
        return;
      }
      if (err instanceof RpcNotFoundError) {
        sendJson(res, 404, { data: null, error: { message: err.message } });
        return;
      }
      if (err instanceof RpcBadRequestError) {
        sendJson(res, 400, { data: null, error: { message: err.message } });
        return;
      }
      const message = err instanceof Error ? err.message : 'Database request failed';
      const status =
        message.startsWith('FORBIDDEN') ||
        message.startsWith('TEAM_DISQUALIFIED') ||
        message.startsWith('SECURITY_ERROR')
          ? 403
          : message.startsWith('UNAUTHORIZED') || message.includes('42501')
            ? 401
            : message.startsWith('NOT_FOUND')
              ? 404
              : 400;
      sendJson(res, status, { data: null, error: { message } });
    }
  };
}
