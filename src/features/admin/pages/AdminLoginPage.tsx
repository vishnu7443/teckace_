import { Eye, EyeOff, KeyRound, ShieldAlert, ShieldCheck } from 'lucide-react';
import { type SyntheticEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import { useAuth } from '@/features/auth';
import { useDocumentTitle } from '@/hooks';
import { TeamLoginFormSchema } from '@/schemas/teamPortal';
import { inspectSupabaseBoundary } from '@/services/supabase';

const ADMIN_NOTICE_COPY = {
  expired: {
    tone: 'warning' as const,
    text: 'Your isolated admin session expired. Sign in again to resume.',
  },
  disabled: {
    tone: 'danger' as const,
    text: 'This organizer account has been disabled by platform administrators.',
  },
  signed_out: {
    tone: 'info' as const,
    text: 'Signed out of isolated Admin Portal. Any active student tabs remain unaffected.',
  },
};

export function AdminLoginPage() {
  useDocumentTitle('Admin Portal Sign In');

  const { status, notice, authError, signIn, clearAuthFeedback } = useAuth();
  const boundary = inspectSupabaseBoundary();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [submitting, setSubmitting] = useState(false);

  if (status === 'initializing') {
    return (
      <LoadingState
        label="Checking isolated admin session..."
        detail="Verifying dedicated organizer credentials."
      />
    );
  }

  const handleSubmit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    clearAuthFeedback();

    const parsed = TeamLoginFormSchema.safeParse({ email, password });
    if (!parsed.success) {
      const nextErrors: { email?: string; password?: string } = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === 'email' && !nextErrors.email) {
          nextErrors.email = issue.message;
        }
        if (key === 'password' && !nextErrors.password) {
          nextErrors.password = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      await signIn(parsed.data.email, parsed.data.password);
    } catch {
      // Normalized error state is surfaced via isolated AuthContext `authError`.
    } finally {
      setSubmitting(false);
    }
  };

  const activeNotice = notice ? ADMIN_NOTICE_COPY[notice] : null;

  return (
    <div className="flex min-h-screen flex-col bg-surface-950 text-ink-50">
      <header className="border-b border-surface-800/80 bg-[linear-gradient(90deg,rgba(246,244,239,0.94)_0%,rgba(231,243,223,0.9)_65%,rgba(205,230,188,0.86)_100%)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to={APP_ROUTES.home} className="flex items-center">
            <BrandLogo size="sm" badge="Isolated Organizer Portal" />
          </Link>

          <div className="flex items-center gap-2 text-xs">
            <Link
              to={APP_ROUTES.eventsDirectory}
              className="rounded border border-surface-700 bg-surface-900 px-3 py-1.5 font-medium text-ink-100 hover:bg-surface-850"
            >
              Public Events
            </Link>
            <Link
              to={APP_ROUTES.teamLogin}
              className="rounded border border-surface-700 bg-surface-900 px-3 py-1.5 font-medium text-ink-200 hover:bg-surface-850"
            >
              Student Portal
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 items-center px-4 py-10">
        <Card className="w-full space-y-6 border-surface-800 p-6 sm:p-8">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <StatusBadge tone="info">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                Isolated Admin Auth
              </StatusBadge>
              <StatusBadge tone={boundary.configured ? 'success' : 'warning'}>
                {boundary.configured ? 'Ready' : 'Env Unconfigured'}
              </StatusBadge>
            </div>
            <h1
              id="admin-login-heading"
              className="text-3xl font-normal tracking-[-0.02em] text-ink-50"
            >
              Admin Portal Sign In
            </h1>
            <p className="text-xs leading-relaxed text-ink-300">
              Dedicated organizer &amp; grader session — completely isolated from student logins and
              team rosters.
            </p>
          </div>

          {activeNotice ? (
            <div
              role="status"
              aria-live="polite"
              className="rounded-lg border border-surface-700 bg-surface-850 px-3.5 py-2.5 text-xs text-ink-200"
            >
              {activeNotice.text}
            </div>
          ) : null}

          {authError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-status-danger/40 bg-status-danger/10 p-3 text-xs text-ink-50"
            >
              <ShieldAlert
                className="mt-0.5 h-4 w-4 shrink-0 text-status-danger"
                aria-hidden="true"
              />
              <span>{authError.message}</span>
            </div>
          ) : null}

          <form
            onSubmit={(e) => {
              void handleSubmit(e);
            }}
            noValidate
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <label htmlFor="admin-login-email" className="block text-xs font-medium text-ink-200">
                Admin Email
              </label>
              <input
                id="admin-login-email"
                name="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                }}
                aria-invalid={Boolean(fieldErrors.email)}
                placeholder="organizer@institution.edu"
                className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3.5 py-2.5 font-mono text-sm text-ink-50 placeholder:text-ink-500 focus:border-brand-500 focus:outline-none"
              />
              {fieldErrors.email ? (
                <p className="text-xs text-status-danger">{fieldErrors.email}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-login-password"
                className="block text-xs font-medium text-ink-200"
              >
                Admin Password
              </label>
              <div className="relative">
                <input
                  id="admin-login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                  }}
                  aria-invalid={Boolean(fieldErrors.password)}
                  placeholder="Enter administrator password"
                  className="w-full rounded-lg border border-surface-700 bg-surface-900 py-2.5 pr-10 pl-3.5 text-sm text-ink-50 placeholder:text-ink-500 focus:border-brand-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    setShowPassword((prev) => !prev);
                  }}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex cursor-pointer items-center px-3 text-ink-400 hover:text-ink-200"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {fieldErrors.password ? (
                <p className="text-xs text-status-danger">{fieldErrors.password}</p>
              ) : null}
            </div>

            <Button type="submit" disabled={submitting || !boundary.configured} className="w-full">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {submitting ? 'Verifying Admin...' : 'Sign In to Isolated Admin Console'}
            </Button>
          </form>
        </Card>
      </main>
    </div>
  );
}
