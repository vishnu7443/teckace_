import type { Session, User } from '@supabase/supabase-js';
import { createContext, useContext } from 'react';
import type { AuthServiceError, SessionNoticeType } from '@/services/auth';

export function isAdminUserRecord(user: User | null | undefined): boolean {
  if (!user) {
    return false;
  }
  const meta: Record<string, unknown> = user.app_metadata;
  return meta.is_admin === true || meta.portal_role === 'admin';
}

export type AuthLifecycleStatus = 'initializing' | 'authenticated' | 'unauthenticated';

export interface AuthContextValue {
  status: AuthLifecycleStatus;
  session: Session | null;
  user: User | null;
  notice: SessionNoticeType | null;
  authError: AuthServiceError | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  clearAuthFeedback: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return ctx;
}
