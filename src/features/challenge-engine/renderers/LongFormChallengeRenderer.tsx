import { FileText } from 'lucide-react';
import type { ParsedChallengeSpec } from '@/types/challengeEngine';
import type { ChallengeRendererProps } from './types';

type LongFormSpec = Extract<ParsedChallengeSpec, { kind: 'long_form' }>;

export function LongFormChallengeRenderer({
  spec,
  draft,
  onDraftChange,
  disabled,
  validationError,
}: ChallengeRendererProps<LongFormSpec>) {
  const inputId = `challenge-long-form-${spec.raw.id}`;
  const errorId = `${inputId}-error`;
  const value = typeof draft === 'string' ? draft : '';
  const { minChars, maxChars, rubricSummary } = spec.typedConfig;

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-surface-800 bg-surface-850 px-3.5 py-2.5 text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium text-ink-200">
          <FileText className="h-3.5 w-3.5 text-accent-400" aria-hidden="true" />
          Manual Review Challenge · Submitted draft awaits organizer grading
        </span>
        <span className="font-mono text-[11px] text-ink-400">
          {value.trim().length} trimmed chars (min {minChars}, max {maxChars})
        </span>
      </div>

      {rubricSummary ? (
        <div className="rounded-lg border border-surface-800 bg-surface-950/60 p-3 text-xs text-ink-200">
          <span className="font-semibold text-ink-50">Evaluation Expectations: </span>
          {rubricSummary}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor={inputId} className="block text-xs font-semibold text-ink-200">
          Engineering Response
        </label>
        <textarea
          id={inputId}
          rows={7}
          disabled={disabled}
          value={value}
          maxLength={maxChars}
          onChange={(e) => {
            onDraftChange(e.target.value);
          }}
          aria-invalid={Boolean(validationError)}
          aria-describedby={validationError ? errorId : undefined}
          placeholder="Document your architectural reasoning, findings, and verification steps..."
          className="w-full rounded-lg border border-surface-700 bg-surface-900 p-3.5 text-sm leading-relaxed text-ink-50 placeholder:text-ink-500 focus:border-brand-500 focus:outline-none disabled:opacity-60"
        />
        {validationError ? (
          <p id={errorId} role="alert" className="text-xs font-medium text-status-danger">
            {validationError}
          </p>
        ) : null}
      </div>
    </div>
  );
}
