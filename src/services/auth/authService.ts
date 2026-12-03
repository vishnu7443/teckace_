import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import type { AuthChannelClient } from '@/services/api/pgApiClient';
import { getSupabaseClient, SupabaseConfigurationError } from '@/services/supabase';

export type AuthPortalScope = 'student' | 'admin';

function resolveAuthChannel(portal: AuthPortalScope = 'student'): AuthChannelClient {
  const client = getSupabaseClient();
  if (portal === 'admin') {
    return client.adminAuth ?? client.auth;
  }
  return client.auth;
}

export type SessionNoticeType = 'expired' | 'disabled' | 'signed_out';

export interface AuthServiceError {
  code:
    | 'INVALID_CREDENTIALS'
    | 'ACCOUNT_DISABLED'
    | 'EMAIL_UNCONFIRMED'
    | 'SESSION_EXPIRED'
    | 'CONFIG_ERROR'
    | 'NETWORK_ERROR'
    | 'UNKNOWN_ERROR';
  message: string;
}

export interface SessionRestoreResult {
  session: Session | null;
  user: User | null;
  notice: SessionNoticeType | null;
  error: AuthServiceError | null;
}

export function normalizeAuthError(error: unknown): AuthServiceError {
  if (error instanceof SupabaseConfigurationError) {
    return {
      code: 'CONFIG_ERROR',
      message: 'Authentication service is not configured for this environment.',
    };
  }

  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? typeof error.message === 'string'
          ? error.message
          : ''
        : '';

  const lower = rawMessage.toLowerCase();

  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return {
      code: 'INVALID_CREDENTIALS',
      message: 'Incorrect email address or password.',
    };
  }

  if (lower.includes('admin_portal_only') || lower.includes('isolated admin portal')) {
    return {
      code: 'ACCOUNT_DISABLED',
      message:
        'Isolated Admin Portal requires organizer credentials. Students must sign in on Team Sign In.',
    };
  }

  if (lower.includes('banned') || lower.includes('disabled') || lower.includes('user_banned')) {
    return {
      code: 'ACCOUNT_DISABLED',
      message: 'This account has been disabled. Contact an event organizer.',
    };
  }

  if (lower.includes('email not confirmed')) {
    return {
      code: 'EMAIL_UNCONFIRMED',
      message: 'Email verification is required before signing in.',
    };
  }

  if (lower.includes('jwt') || lower.includes('expired') || lower.includes('refresh_token')) {
    return {
      code: 'SESSION_EXPIRED',
      message: 'Your session has expired. Sign in again to continue.',
    };
  }

  if (lower.includes('fetch') || lower.includes('network')) {
    return {
      code: 'NETWORK_ERROR',
      message: 'Unable to reach the authentication server. Check your connection and retry.',
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message: rawMessage || 'Authentication request failed.',
  };
}

export async function signInWithEmailPassword(
  email: string,
  password: string,
  portal: AuthPortalScope = 'student',
): Promise<{ session: Session; user: User }> {
  const channel = resolveAuthChannel(portal);
  const { data, error } = await channel.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error) {
    throw error;
  }

  return { session: data.session, user: data.user };
}

export async function signOutCurrentUser(portal: AuthPortalScope = 'student'): Promise<void> {
  const channel = resolveAuthChannel(portal);
  const { error } = await channel.signOut();
  if (error) {
    throw error;
  }
}

/**
 * Restores an existing session on load/refresh and verifies user eligibility
 * with GoTrue (`getUser`) so banned, deleted, or revoked accounts are caught immediately.
 */
export async function restoreValidatedSession(
  portal: AuthPortalScope = 'student',
): Promise<SessionRestoreResult> {
  try {
    const channel = resolveAuthChannel(portal);
    const { data: sessionData, error: sessionError } = await channel.getSession();

    if (sessionError) {
      return {
        session: null,
        user: null,
        notice: 'expired',
        error: normalizeAuthError(sessionError),
      };
    }

    if (!sessionData.session) {
      return { session: null, user: null, notice: null, error: null };
    }

    const { data: userData, error: userError } = await channel.getUser();
    if (userError) {
      const normalized = normalizeAuthError(userError);
      await channel.signOut({ scope: 'local' }).catch(() => undefined);
      return {
        session: null,
        user: null,
        notice: normalized.code === 'ACCOUNT_DISABLED' ? 'disabled' : 'expired',
        error: normalized,
      };
    }

    return {
      session: sessionData.session,
      user: userData.user,
      notice: null,
      error: null,
    };
  } catch (error) {
    return {
      session: null,
      user: null,
      notice: null,
      error: normalizeAuthError(error),
    };
  }
}

export function subscribeToAuthStateChanges(
  handler: (event: AuthChangeEvent, session: Session | null) => void,
  portal: AuthPortalScope = 'student',
): () => void {
  const channel = resolveAuthChannel(portal);
  const { data } = channel.onAuthStateChange(handler);
  return () => {
    data.subscription.unsubscribe();
  };
}
