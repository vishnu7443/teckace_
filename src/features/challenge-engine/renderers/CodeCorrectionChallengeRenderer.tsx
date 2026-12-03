import { RotateCcw } from 'lucide-react';
import { CodeSnippetFrame } from '@/features/challenge-engine/components/CodeSnippetFrame';
import type { ParsedChallengeSpec } from '@/types/challengeEngine';
import type { ChallengeRendererProps } from './types';

type CodeCorrectionSpec = Extract<ParsedChallengeSpec, { kind: 'code_correction' }>;

export function CodeCorrectionChallengeRenderer({
  spec,
  draft,
  onDraftChange,
  disabled,
  validationError,
}: ChallengeRendererProps<CodeCorrectionSpec>) {
  const inputId = `challenge-code-fix-${spec.raw.id}`;
  const errorId = `${inputId}-error`;
  const value = typeof draft === 'string' ? draft : '';
  const { starterCode, expectedBehaviorHint, preserveIndentation, maxLength } = spec.typedConfig;

  return (
    <div className="space-y-4">
      {spec.raw.codeSnippet ? (
        <CodeSnippetFrame
          code={spec.raw.codeSnippet}
          language={spec.raw.codeLanguage}
          label="Faulty Source Code"
        />
      ) : null}

      {expectedBehaviorHint ? (
        <div className="rounded-lg border border-surface-800 bg-surface-850 px-3.5 py-2.5 text-xs text-ink-200">
          <span className="font-semibold text-ink-50">Target Behavior: </span>
          {expectedBehaviorHint}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={inputId} className="text-xs font-semibold text-ink-200">
            Corrected Code Submission ({spec.raw.evaluationMode} check)
          </label>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-ink-400">
              {preserveIndentation ? 'Indentation preserved' : 'Normalized indentation'}
            </span>
            {starterCode !== undefined ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  onDraftChange(starterCode);
                }}
                className="inline-flex items-center gap-1 rounded border border-surface-700 bg-surface-900 px-2 py-0.5 text-[11px] font-medium text-ink-200 hover:bg-surface-850 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Reset Starter
              </button>
            ) : null}
          </div>
        </div>

        <textarea
          id={inputId}
          rows={8}
          spellCheck={false}
          disabled={disabled}
          value={value}
          maxLength={maxLength}
          onChange={(e) => {
            onDraftChange(e.target.value);
          }}
          aria-invalid={Boolean(validationError)}
          aria-describedby={validationError ? errorId : undefined}
          placeholder="Paste or edit corrected code here..."
          className="w-full rounded-lg border border-code-border bg-code-bg p-3.5 font-mono text-xs leading-relaxed text-code-ink placeholder:text-code-ink/40 focus:border-brand-500 focus:outline-none disabled:opacity-60"
        />
        <div className="flex items-center justify-between text-[11px] text-ink-400">
          <span>Use Tab to navigate controls cleanly without trapping keyboard focus.</span>
          <span className="font-mono">
            {value.length}/{maxLength} chars
          </span>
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
