import { Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { ParsedChallengeSpec } from '@/types/challengeEngine';
import type { ChallengeRendererProps } from './types';

type FinalPasswordSpec = Extract<ParsedChallengeSpec, { kind: 'final_password' }>;

export function FinalPasswordChallengeRenderer({
  spec,
  draft,
  onDraftChange,
  disabled,
  validationError,
}: ChallengeRendererProps<FinalPasswordSpec>) {
  const [revealed, setRevealed] = useState(false);
  const inputId = `challenge-final-password-${spec.raw.id}`;
  const errorId = `${inputId}-error`;
  const value = typeof draft === 'string' ? draft : '';
  const { dependencySummary, requireCompletionNotice, placeholder } = spec.typedConfig;

  return (
    <div className="space-y-4">
      {dependencySummary || requireCompletionNotice ? (
        <div className="rounded-lg border border-brand-500/25 bg-brand-500/6 p-3.5 text-xs text-ink-200">
          <div className="flex items-center gap-1.5 font-semibold text-ink-50">
            <ShieldCheck className="h-4 w-4 text-brand-500" aria-hidden="true" />
            Server-Verified Final Gate
          </div>
          <p className="mt-1">
            {dependencySummary ??
              'Unlock dependencies and passphrase verification execute strictly inside trusted backend rules.'}
          </p>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor={inputId} className="block text-xs font-semibold text-ink-200">
          Final Passphrase / Vault Key
        </label>
        <div className="relative max-w-md">
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-400">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          </span>
          <input
            id={inputId}
            type={revealed ? 'text' : 'password'}
            autoComplete="off"
            disabled={disabled}
            value={value}
            onChange={(e) => {
              onDraftChange(e.target.value);
            }}
            aria-invalid={Boolean(validationError)}
            aria-describedby={validationError ? errorId : undefined}
            placeholder={placeholder ?? 'Enter assembled passphrase...'}
            className="w-full rounded-lg border border-surface-700 bg-surface-900 py-2.5 pr-10 pl-9 font-mono text-sm text-ink-50 placeholder:text-ink-500 focus:border-brand-500 focus:outline-none disabled:opacity-60"
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setRevealed((prev) => !prev);
            }}
            aria-label={revealed ? 'Hide passphrase' : 'Show passphrase'}
            className="absolute inset-y-0 right-0 flex items-center px-3 text-ink-400 hover:text-ink-50 cursor-pointer"
          >
            {revealed ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
        {validationError ? (
          <p id={errorId} role="alert" className="text-xs font-medium text-status-danger">
            {validationError}
          </p>
        ) : null}
      </div>
    </div>
  );
}
