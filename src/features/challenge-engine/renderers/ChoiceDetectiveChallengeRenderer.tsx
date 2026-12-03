import { SearchCheck } from 'lucide-react';
import type { ParsedChallengeSpec } from '@/types/challengeEngine';
import { cn } from '@/utils';
import type { ChallengeRendererProps } from './types';

type ChoiceSpec = Extract<ParsedChallengeSpec, { kind: 'multiple_choice' | 'multi_select' }>;

export function ChoiceDetectiveChallengeRenderer({
  spec,
  draft,
  onDraftChange,
  disabled,
  validationError,
}: ChallengeRendererProps<ChoiceSpec>) {
  const isMulti = spec.kind === 'multi_select';
  const groupLabelId = `choice-group-${spec.raw.id}`;
  const errorId = `${groupLabelId}-error`;
  const { scenarioBrief, evidenceItems, minSelections, maxSelections } = spec.typedConfig;

  const selectedSingle = typeof draft === 'string' ? draft : '';
  const selectedMulti = Array.isArray(draft)
    ? draft.filter((v): v is string => typeof v === 'string')
    : [];

  const handleToggleMulti = (optionId: string): void => {
    const exists = selectedMulti.includes(optionId);
    if (exists) {
      onDraftChange(selectedMulti.filter((id) => id !== optionId));
      return;
    }
    if (maxSelections !== null && selectedMulti.length >= maxSelections) {
      return;
    }
    onDraftChange([...selectedMulti, optionId]);
  };

  return (
    <div className="space-y-4">
      {scenarioBrief ? (
        <div className="rounded-lg border-l-4 border-l-accent-400 border border-surface-800 bg-surface-850/70 p-4 text-xs leading-relaxed text-ink-200">
          <div className="mb-1 flex items-center gap-1.5 font-semibold text-ink-50">
            <SearchCheck className="h-3.5 w-3.5 text-accent-400" aria-hidden="true" />
            Investigation Scenario Brief
          </div>
          <p className="whitespace-pre-wrap">{scenarioBrief}</p>
        </div>
      ) : null}

      {evidenceItems.length > 0 ? (
        <dl className="grid gap-2.5 sm:grid-cols-2">
          {evidenceItems.map((item) => (
            <div
              key={`${item.label}-${item.value}`}
              className="rounded-lg border border-surface-800 bg-surface-950/60 px-3 py-2"
            >
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">
                {item.label}
              </dt>
              <dd className="mt-0.5 font-mono text-xs text-ink-50">{item.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      <fieldset aria-describedby={validationError ? errorId : undefined} className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <legend id={groupLabelId} className="text-xs font-semibold text-ink-200">
            {isMulti ? 'Select Matching Findings (Multi-Select)' : 'Select One Option'}
          </legend>
          {isMulti ? (
            <span className="font-mono text-[11px] text-ink-400">
              Selected: {selectedMulti.length} · Min {minSelections}
              {maxSelections !== null ? ` / Max ${String(maxSelections)}` : ''}
            </span>
          ) : null}
        </div>

        <div
          role={isMulti ? 'group' : 'radiogroup'}
          aria-labelledby={groupLabelId}
          className="space-y-2"
        >
          {spec.options.map((opt) => {
            const isChecked = isMulti ? selectedMulti.includes(opt.id) : selectedSingle === opt.id;
            const atMaxLimit =
              isMulti &&
              !isChecked &&
              maxSelections !== null &&
              selectedMulti.length >= maxSelections;

            return (
              <label
                key={opt.id}
                className={cn(
                  'flex items-start gap-3 rounded-lg border p-3.5 transition-colors',
                  disabled || atMaxLimit ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
                  isChecked
                    ? 'border-brand-500 bg-brand-500/8'
                    : 'border-surface-800 bg-surface-900 hover:border-surface-700 hover:bg-surface-850/40',
                )}
              >
                <input
                  type={isMulti ? 'checkbox' : 'radio'}
                  name={isMulti ? `multi-${spec.raw.id}` : `radio-${spec.raw.id}`}
                  value={opt.id}
                  checked={isChecked}
                  disabled={disabled || atMaxLimit}
                  onChange={() => {
                    if (isMulti) {
                      handleToggleMulti(opt.id);
                    } else {
                      onDraftChange(opt.id);
                    }
                  }}
                  className="mt-0.5 h-4 w-4 accent-brand-500"
                />
                <div className="space-y-0.5">
                  <span className="block text-sm font-medium text-ink-50">{opt.label}</span>
                  {opt.description ? (
                    <span className="block text-xs text-ink-400">{opt.description}</span>
                  ) : null}
                </div>
              </label>
            );
          })}
        </div>

        {validationError ? (
          <p id={errorId} role="alert" className="text-xs font-medium text-status-danger">
            {validationError}
          </p>
        ) : null}
      </fieldset>
    </div>
  );
}
