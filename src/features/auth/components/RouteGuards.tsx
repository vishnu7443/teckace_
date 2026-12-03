import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { LoadingState } from '@/components/feedback/LoadingState';
import { APP_ROUTES } from '@/config/routes';
import { isAdminUserRecord, useAuth } from '@/features/auth/authContextStore';

function sanitizeInternalTarget(candidate: unknown, fallback: string): string {
  if (typeof candidate !== 'string') {
    return fallback;
  }
  if (!candidate.startsWith('/') || candidate.startsWith('//')) {
    return fallback;
  }
  return candidate;
}

/**
 * Protects student team portal routes. Renders a blocking loading state while session
 * validation is in flight so protected UI never flashes prematurely.
 * Database RLS remains the authoritative security boundary.
 */
export function RequireTeamAuth() {
  const { status, session, notice } = useAuth();
  const location = useLocation();

  if (status === 'initializing') {
    return (
      <LoadingState
        label="Verifying authenticated session..."
        detail="Checking credentials and team authorization."
      />
    );
  }

  if (status !== 'authenticated' || !session) {
    if (notice === 'signed_out') {
      return <Navigate to={APP_ROUTES.home} state={{ signedOut: true }} replace />;
    }
    const targetPath = `${location.pathname}${location.search}`;
    return <Navigate to={APP_ROUTES.teamLogin} state={{ from: targetPath }} replace />;
  }

  // Prevent organizer/admin accounts from ever being treated as teamless students
  if (isAdminUserRecord(session.user)) {
    return <Navigate to={APP_ROUTES.adminRoot} replace />;
  }

  return <Outlet />;
}

/**
 * Protects isolated Admin / Organizer routes using Admin Auth scope cleanly.
 */
export function RequireAdminAuth() {
  const { status, session, notice } = useAuth();
  const location = useLocation();

  if (status === 'initializing') {
    return (
      <LoadingState
        label="Verifying isolated admin session..."
        detail="Checking organizer authorization and admin credentials."
      />
    );
  }

  if (status !== 'authenticated' || !session) {
    if (notice === 'signed_out') {
      return <Navigate to={APP_ROUTES.home} state={{ signedOut: true }} replace />;
    }
    const targetPath = `${location.pathname}${location.search}`;
    return <Navigate to={APP_ROUTES.adminLogin} state={{ from: targetPath }} replace />;
  }

  return <Outlet />;
}

/**
 * Redirects already-authenticated users away from login screens to their
 * sanitized destination or the Team Dashboard.
 */
export function RedirectIfAuthenticated() {
  const { status, session } = useAuth();
  const location = useLocation();

  if (status === 'initializing') {
    return (
      <LoadingState label="Checking active session..." detail="Restoring authentication state." />
    );
  }

  if (status === 'authenticated' && session) {
    if (isAdminUserRecord(session.user)) {
      return <Navigate to={APP_ROUTES.adminRoot} replace />;
    }
    const stateObj = location.state as { from?: unknown } | null;
    const redirectTo = sanitizeInternalTarget(stateObj?.from, APP_ROUTES.teamDashboard);
    return <Navigate to={redirectTo} replace />;
  }

  return <Outlet />;
}

/**
 * Redirects authenticated organizers away from /admin/login directly into /admin.
 */
export function RedirectIfAdminAuthenticated() {
  const { status, session } = useAuth();
  const location = useLocation();

  if (status === 'initializing') {
    return (
      <LoadingState
        label="Checking isolated admin session..."
        detail="Restoring organizer workspace access."
      />
    );
  }

  if (status === 'authenticated' && session) {
    const stateObj = location.state as { from?: unknown } | null;
    const rawTarget = sanitizeInternalTarget(stateObj?.from, APP_ROUTES.adminRoot);
    const redirectTo = rawTarget.startsWith('/admin') ? rawTarget : APP_ROUTES.adminRoot;
    return <Navigate to={redirectTo} replace />;
  }

  return <Outlet />;
}
