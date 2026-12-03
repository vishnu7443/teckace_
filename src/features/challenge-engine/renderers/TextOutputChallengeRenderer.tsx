import { Terminal } from 'lucide-react';
import { CodeSnippetFrame } from '@/features/challenge-engine/components/CodeSnippetFrame';
import type { ParsedChallengeSpec } from '@/types/challengeEngine';
import type { ChallengeRendererProps } from './types';

type TextOrOutputSpec = Extract<ParsedChallengeSpec, { kind: 'text' | 'code_output' }>;

export function TextOutputChallengeRenderer({
  spec,
  draft,
  onDraftChange,
  disabled,
  validationError,
}: ChallengeRendererProps<TextOrOutputSpec>) {
  const inputId = `challenge-text-${spec.raw.id}`;
  const errorId = `${inputId}-error`;
  const value = typeof draft === 'string' ? draft : '';
  const { caseSensitive, trimWhitespace, multiline, placeholder, maxLength } = spec.typedConfig;

  return (
    <div className="space-y-4">
      {spec.raw.codeSnippet ? (
        <CodeSnippetFrame
          code={spec.raw.codeSnippet}
          language={spec.raw.codeLanguage}
          label={spec.kind === 'code_output' ? 'Program Input / Source' : 'Reference Snippet'}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-400">
        <span className="inline-flex items-center gap-1 rounded border border-surface-800 bg-surface-850 px-2 py-0.5 text-ink-200">
          <Terminal className="h-3 w-3" aria-hidden="true" />
          {caseSensitive ? 'Case-sensitive match' : 'Case-insensitive match'}
        </span>
        <span className="rounded border border-surface-800 bg-surface-850 px-2 py-0.5 text-ink-200">
          {trimWhitespace ? 'Leading/trailing spaces trimmed' : 'Exact whitespace checked'}
        </span>
        <span className="font-mono">
          {value.length}/{maxLength} chars
        </span>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={inputId} className="block text-xs font-semibold text-ink-200">
          {spec.kind === 'code_output' ? 'Predicted Output' : 'Text Response'}
        </label>
        {multiline || spec.kind === 'code_output' ? (
          <textarea
            id={inputId}
            rows={spec.kind === 'code_output' ? 4 : 3}
            disabled={disabled}
            value={value}
            maxLength={maxLength}
            onChange={(e) => {
              onDraftChange(e.target.value);
            }}
            aria-invalid={Boolean(validationError)}
            aria-describedby={validationError ? errorId : undefined}
            placeholder={placeholder ?? 'Enter exact expected output...'}
            className="w-full rounded-lg border border-surface-700 bg-surface-900 p-3 font-mono text-sm text-ink-50 placeholder:text-ink-500 focus:border-brand-500 focus:outline-none disabled:opacity-60"
          />
        ) : (
          <input
            id={inputId}
            type="text"
            autoComplete="off"
            disabled={disabled}
            value={value}
            maxLength={maxLength}
            onChange={(e) => {
              onDraftChange(e.target.value);
            }}
            aria-invalid={Boolean(validationError)}
            aria-describedby={validationError ? errorId : undefined}
            placeholder={placeholder ?? 'Enter answer...'}
            className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3.5 py-2.5 text-sm text-ink-50 placeholder:text-ink-500 focus:border-brand-500 focus:outline-none disabled:opacity-60"
          />
        )}
        {validationError ? (
          <p id={errorId} role="alert" className="text-xs font-medium text-status-danger">
            {validationError}
          </p>
        ) : null}
      </div>
    </div>
  );
}
