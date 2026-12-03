import { Hash } from 'lucide-react';
import type { ParsedChallengeSpec } from '@/types/challengeEngine';
import type { ChallengeRendererProps } from './types';

type NumericSpec = Extract<ParsedChallengeSpec, { kind: 'numeric' }>;

export function NumericChallengeRenderer({
  spec,
  draft,
  onDraftChange,
  disabled,
  validationError,
}: ChallengeRendererProps<NumericSpec>) {
  const inputId = `challenge-numeric-${spec.raw.id}`;
  const errorId = `${inputId}-error`;
  const value = typeof draft === 'string' ? draft : '';
  const { allowDecimal, unitLabel, placeholder, minValue, maxValue } = spec.typedConfig;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-400">
        <span className="inline-flex items-center gap-1 rounded-md border border-surface-800 bg-surface-850 px-2 py-0.5 font-medium text-ink-200">
          <Hash className="h-3 w-3" aria-hidden="true" />
          {allowDecimal ? 'Decimal or integer value' : 'Whole integer required'}
        </span>
        {unitLabel ? (
          <span className="rounded-md border border-surface-800 bg-surface-850 px-2 py-0.5">
            Unit: <strong className="font-semibold text-ink-50">{unitLabel}</strong>
          </span>
        ) : null}
        {minValue !== undefined || maxValue !== undefined ? (
          <span className="font-mono text-[11px] text-ink-400">
            Range: {minValue !== undefined ? String(minValue) : '−∞'} to{' '}
            {maxValue !== undefined ? String(maxValue) : '+∞'}
          </span>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={inputId} className="block text-xs font-semibold text-ink-200">
          Numeric Answer
        </label>
        <div className="flex items-center gap-2">
          <input
            id={inputId}
            type="text"
            inputMode={allowDecimal ? 'decimal' : 'numeric'}
            autoComplete="off"
            disabled={disabled}
            value={value}
            onChange={(e) => {
              onDraftChange(e.target.value);
            }}
            aria-invalid={Boolean(validationError)}
            aria-describedby={validationError ? errorId : undefined}
            placeholder={placeholder ?? (allowDecimal ? 'e.g. 42.5' : 'e.g. 443')}
            className="w-full max-w-sm rounded-lg border border-surface-700 bg-surface-900 px-3.5 py-2.5 font-mono text-sm tabular-nums text-ink-50 placeholder:text-ink-500 focus:border-brand-500 focus:outline-none disabled:opacity-60"
          />
          {unitLabel ? <span className="text-xs font-medium text-ink-400">{unitLabel}</span> : null}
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
