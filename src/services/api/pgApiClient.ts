import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import type { Database } from '@/types';

export class BackendApiError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'BackendApiError';
  }
}

export interface BackendRpcResponse {
  data: unknown;
  error: BackendApiError | null;
}

export interface AuthChannelClient {
  signInWithPassword: (creds: {
    email: string;
    password: string;
  }) => Promise<
    | { data: { session: Session; user: User }; error: null }
    | { data: { session: null; user: null }; error: BackendApiError }
  >;
  signOut: (opts?: { scope?: 'global' | 'local' }) => Promise<{ error: BackendApiError | null }>;
  getSession: () => Promise<{ data: { session: Session | null }; error: BackendApiError | null }>;
  getUser: () => Promise<{ data: { user: User | null }; error: BackendApiError | null }>;
  onAuthStateChange: (callback: (event: AuthChangeEvent, session: Session | null) => void) => {
    data: { subscription: { unsubscribe: () => void } };
  };
}

export interface PgBackendClient {
  auth: AuthChannelClient;
  adminAuth?: AuthChannelClient;
  rpc: (
    fnName: keyof Database['public']['Functions'],
    args?: Record<string, unknown>,
  ) => Promise<BackendRpcResponse>;
}

export function isAdminPortalLocation(): boolean {
  return typeof window !== 'undefined' && window.location.pathname.startsWith('/admin');
}

export function getPortalRequestHeaders(): Record<string, string> {
  return isAdminPortalLocation() ? { 'X-Tekace-Portal': 'admin' } : {};
}

function resolveApiUrl(url: string): string {
  if (url.startsWith('/') && typeof window !== 'undefined') {
    const origin = window.location.origin;
    if (origin.startsWith('http://') || origin.startsWith('https://')) {
      return `${origin}${url}`;
    }
  }
  return url;
}

interface ParsedEnvelope {
  data: unknown;
  error: BackendApiError | null;
}

function toEnvelope(rawBody: unknown, httpStatus: number): ParsedEnvelope {
  if (!rawBody || typeof rawBody !== 'object') {
    return {
      data: null,
      error: new BackendApiError(`Invalid server response (HTTP ${String(httpStatus)})`),
    };
  }
  const obj = rawBody as Record<string, unknown>;
  const rawErr = obj.error;
  let error: BackendApiError | null = null;
  if (rawErr && typeof rawErr === 'object' && 'message' in rawErr) {
    const msg = rawErr.message;
    error = new BackendApiError(typeof msg === 'string' ? msg : 'Backend request failed');
  }
  return {
    data: obj.data ?? null,
    error,
  };
}

async function requestEnvelope(
  url: string,
  init: { method: 'GET' | 'POST'; body?: string; extraHeaders?: Record<string, string> },
): Promise<{ ok: boolean; envelope: ParsedEnvelope }> {
  const response = await fetch(resolveApiUrl(url), {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init.extraHeaders ?? {}),
    },
    method: init.method,
    body: init.body,
  });

  const rawText = await response.text();
  if (!rawText) {
    return {
      ok: false,
      envelope: {
        data: null,
        error: new BackendApiError(
          `Backend server returned empty response (HTTP ${String(response.status)}). Start PostgreSQL backend via npm run dev.`,
        ),
      },
    };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    return { ok: response.ok, envelope: toEnvelope(parsed, response.status) };
  } catch {
    return {
      ok: false,
      envelope: {
        data: null,
        error: new BackendApiError(
          `Backend server returned HTTP ${String(response.status)}. Ensure PostgreSQL API server is running via npm run dev.`,
        ),
      },
    };
  }
}

export function createPgBackendClient(apiBaseUrl = '/api'): PgBackendClient {
  const base = apiBaseUrl.replace(/\/+$/, '') || '/api';

  const createAuthChannel = (prefix: '/auth' | '/admin-auth'): AuthChannelClient => {
    const listeners = new Set<(event: AuthChangeEvent, session: Session | null) => void>();

    const emitAuth = (event: AuthChangeEvent, session: Session | null): void => {
      for (const cb of listeners) {
        cb(event, session);
      }
    };

    return {
      async signInWithPassword({ email, password }) {
        const { ok, envelope } = await requestEnvelope(`${base}${prefix}/login`, {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });

        const payload =
          envelope.data && typeof envelope.data === 'object'
            ? (envelope.data as { session?: Session | null; user?: User | null })
            : {};

        if (!ok || envelope.error || !payload.session || !payload.user) {
          return {
            data: { session: null, user: null },
            error: envelope.error ?? new BackendApiError('Invalid login credentials'),
          };
        }

        const session = payload.session;
        const user = payload.user;
        emitAuth('SIGNED_IN', session);
        return { data: { session, user }, error: null };
      },

      async signOut() {
        try {
          await requestEnvelope(`${base}${prefix}/logout`, {
            method: 'POST',
            body: JSON.stringify({}),
          });
        } finally {
          emitAuth('SIGNED_OUT', null);
        }
        return { error: null };
      },

      async getSession() {
        const { ok, envelope } = await requestEnvelope(`${base}${prefix}/session`, {
          method: 'GET',
        });
        const payload =
          envelope.data && typeof envelope.data === 'object'
            ? (envelope.data as { session?: Session | null })
            : {};

        if (!ok || envelope.error) {
          return {
            data: { session: null },
            error: envelope.error ?? new BackendApiError('Unable to check session'),
          };
        }
        return { data: { session: payload.session ?? null }, error: null };
      },

      async getUser() {
        const { ok, envelope } = await requestEnvelope(`${base}${prefix}/user`, {
          method: 'GET',
        });
        const payload =
          envelope.data && typeof envelope.data === 'object'
            ? (envelope.data as { user?: User | null })
            : {};

        if (!ok || envelope.error || !payload.user) {
          return {
            data: { user: null },
            error: envelope.error ?? new BackendApiError('JWT expired or session invalid'),
          };
        }
        return { data: { user: payload.user }, error: null };
      },

      onAuthStateChange(callback) {
        listeners.add(callback);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                listeners.delete(callback);
              },
            },
          },
        };
      },
    };
  };

  return {
    auth: createAuthChannel('/auth'),
    adminAuth: createAuthChannel('/admin-auth'),

    async rpc(fnName, args = {}) {
      const { envelope } = await requestEnvelope(`${base}/rpc/${fnName}`, {
        method: 'POST',
        body: JSON.stringify(args),
        extraHeaders: getPortalRequestHeaders(),
      });
      return {
        data: envelope.data,
        error: envelope.error,
      };
    },
  };
}
