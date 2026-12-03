import { Eye, EyeOff, KeyRound, LockKeyhole, ShieldAlert } from 'lucide-react';
import { type SyntheticEvent, useState } from 'react';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/features/auth';
import { useDocumentTitle } from '@/hooks';
import { TeamLoginFormSchema } from '@/schemas/teamPortal';
import { inspectSupabaseBoundary } from '@/services/supabase';

const NOTICE_COPY = {
  expired: {
    tone: 'warning' as const,
    text: 'Your session expired or was revoked. Sign in again to resume.',
  },
  disabled: {
    tone: 'danger' as const,
    text: 'This account has been disabled or suspended by event administrators.',
  },
  signed_out: {
    tone: 'info' as const,
    text: 'You have been signed out securely.',
  },
};

export function TeamLoginPage() {
  useDocumentTitle('Team Sign In');

  const { status, notice, authError, signIn, clearAuthFeedback } = useAuth();
  const boundary = inspectSupabaseBoundary();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [submitting, setSubmitting] = useState(false);

  if (status === 'initializing') {
    return <LoadingState label="Restoring session..." detail="Checking authentication boundary." />;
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
      // Normalized error state is surfaced via AuthContext `authError`.
    } finally {
      setSubmitting(false);
    }
  };

  const activeNotice = notice ? NOTICE_COPY[notice] : null;

  return (
    <section aria-labelledby="team-login-heading" className="mx-auto max-w-md py-6">
      <Card className="space-y-6 border-surface-800 p-6 sm:p-8">
        <div className="flex justify-center pb-1">
          <BrandLogo size="lg" />
        </div>
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <StatusBadge tone="info">
              <LockKeyhole className="h-3 w-3" aria-hidden="true" />
              Student Team Portal
            </StatusBadge>
            <StatusBadge tone={boundary.configured ? 'success' : 'warning'}>
              {boundary.configured ? 'Ready' : 'Env Unconfigured'}
            </StatusBadge>
          </div>
          <h1
            id="team-login-heading"
            className="text-3xl font-normal tracking-[-0.02em] text-ink-50"
          >
            Team Sign In
          </h1>
          <p className="text-sm leading-relaxed text-ink-400">
            Students sign in using their{' '}
            <code className="font-mono text-ink-200">@sritcbe.ac.in</code> email (default starter
            passcode <code className="font-mono text-ink-200">test@123</code>
            ); enter your Team Leader’s invite code right after login.
          </p>
        </div>

        {!boundary.configured ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-status-warning/35 bg-status-warning/8 p-3 text-xs text-ink-200"
          >
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0 text-status-warning"
              aria-hidden="true"
            />
            <p>
              Frontend PostgreSQL API environment configuration is invalid. Verify{' '}
              <code className="font-mono">VITE_API_BASE_URL</code> in{' '}
              <code className="font-mono">.env.local</code> before signing in.
            </p>
          </div>
        ) : null}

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
            <label htmlFor="team-login-email" className="block text-xs font-medium text-ink-200">
              Account Email
            </label>
            <input
              id="team-login-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
              }}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'team-login-email-error' : undefined}
              placeholder="participant@association.edu"
              className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3.5 py-2.5 text-sm text-ink-50 placeholder:text-ink-500 focus:border-brand-500 focus:outline-none"
            />
            {fieldErrors.email ? (
              <p id="team-login-email-error" className="text-xs text-status-danger">
                {fieldErrors.email}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="team-login-password" className="block text-xs font-medium text-ink-200">
              Password / Access Passcode
            </label>
            <div className="relative">
              <input
                id="team-login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                }}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? 'team-login-password-error' : undefined}
                className="w-full rounded-lg border border-surface-700 bg-surface-900 py-2.5 pr-10 pl-3.5 text-sm text-ink-50 placeholder:text-ink-500 focus:border-brand-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setShowPassword((prev) => !prev);
                }}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-ink-400 hover:text-ink-200 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {fieldErrors.password ? (
              <p id="team-login-password-error" className="text-xs text-status-danger">
                {fieldErrors.password}
              </p>
            ) : null}
          </div>

          <Button type="submit" disabled={submitting || !boundary.configured} className="w-full">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            {submitting ? 'Signing in...' : 'Sign In to Team Portal'}
          </Button>
        </form>

        <div className="border-t border-surface-800 pt-4 text-center text-xs text-ink-400">
          Student accounts require an approved campus email and Team Leader invite code.
        </div>
      </Card>
    </section>
  );
}
