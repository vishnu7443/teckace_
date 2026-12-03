import type { Session, User } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AuthContext,
  type AuthContextValue,
  type AuthLifecycleStatus,
} from '@/features/auth/authContextStore';
import {
  type AuthPortalScope,
  type AuthServiceError,
  normalizeAuthError,
  restoreValidatedSession,
  type SessionNoticeType,
  signInWithEmailPassword,
  signOutCurrentUser,
  subscribeToAuthStateChanges,
} from '@/services/auth';
import { inspectSupabaseBoundary } from '@/services/supabase';
import { clearSelectedStudentEventId } from '@/features/team/selectedEventStore';

export interface AuthProviderProps {
  children: ReactNode;
  portal?: AuthPortalScope;
}

export function AuthProvider({ children, portal = 'student' }: AuthProviderProps) {
  const queryClient = useQueryClient();
  const boundaryConfigured = inspectSupabaseBoundary().configured;

  const [status, setStatus] = useState<AuthLifecycleStatus>(
    boundaryConfigured ? 'initializing' : 'unauthenticated',
  );
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [notice, setNotice] = useState<SessionNoticeType | null>(null);
  const [authError, setAuthError] = useState<AuthServiceError | null>(null);

  const currentUserIdRef = useRef<string | null>(null);
  const signingOutIntentionalRef = useRef(false);

  useEffect(() => {
    if (!boundaryConfigured) {
      return;
    }

    const abortController = new AbortController();
    let unsubscribe: (() => void) | null = null;

    void (async () => {
      const restored = await restoreValidatedSession(portal);
      if (abortController.signal.aborted) {
        return;
      }

      if (restored.session && restored.user) {
        currentUserIdRef.current = restored.user.id;
        setSession(restored.session);
        setUser(restored.user);
        setNotice(null);
        setAuthError(null);
        setStatus('authenticated');
      } else {
        currentUserIdRef.current = null;
        setSession(null);
        setUser(null);
        setNotice(restored.notice);
        setAuthError(restored.error);
        setStatus('unauthenticated');
      }

      unsubscribe = subscribeToAuthStateChanges((event, nextSession) => {
        if (abortController.signal.aborted) {
          return;
        }

        if (nextSession?.user) {
          const prevUserId = currentUserIdRef.current;
          if (prevUserId && prevUserId !== nextSession.user.id) {
            queryClient.clear();
          }
          currentUserIdRef.current = nextSession.user.id;
          setSession(nextSession);
          setUser(nextSession.user);
          setNotice(null);
          setAuthError(null);
          setStatus('authenticated');
          return;
        }

        const wasAuthenticated = currentUserIdRef.current !== null;
        const wasIntentionalSignOut = signingOutIntentionalRef.current;
        currentUserIdRef.current = null;
        signingOutIntentionalRef.current = false;

        queryClient.clear();
        setSession(null);
        setUser(null);
        setStatus('unauthenticated');

        if (event === 'SIGNED_OUT' && wasAuthenticated && !wasIntentionalSignOut) {
          setNotice('expired');
        } else if (wasIntentionalSignOut) {
          setNotice('signed_out');
        }
      }, portal);
    })();

    return () => {
      abortController.abort();
      unsubscribe?.();
    };
  }, [boundaryConfigured, portal, queryClient]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<void> => {
      setAuthError(null);
      setNotice(null);
      try {
        const result = await signInWithEmailPassword(email, password, portal);
        queryClient.clear();
        currentUserIdRef.current = result.user.id;
        setSession(result.session);
        setUser(result.user);
        setStatus('authenticated');
      } catch (error) {
        const normalized = normalizeAuthError(error);
        setAuthError(normalized);
        throw error;
      }
    },
    [portal, queryClient],
  );

  const signOut = useCallback(async (): Promise<void> => {
    signingOutIntentionalRef.current = true;
    clearSelectedStudentEventId();
    try {
      await signOutCurrentUser(portal);
    } finally {
      queryClient.clear();
      currentUserIdRef.current = null;
      setSession(null);
      setUser(null);
      setAuthError(null);
      setNotice('signed_out');
      setStatus('unauthenticated');
    }
  }, [portal, queryClient]);

  const clearAuthFeedback = useCallback(() => {
    setAuthError(null);
    setNotice(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      user,
      notice,
      authError,
      signIn,
      signOut,
      clearAuthFeedback,
    }),
    [status, session, user, notice, authError, signIn, signOut, clearAuthFeedback],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
