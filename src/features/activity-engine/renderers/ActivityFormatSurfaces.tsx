import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { APP_ROUTES } from '@/config/routes';
import type { ActivitySubmissionConfig, CustomActivityFieldSpec } from '@/types/activityEngine';

export interface ActivityWorkSurfaceProps {
  activityType: string;
  customTypeKey: string | null;
  linkedLevelId: string | null;
  submissionConfig: ActivitySubmissionConfig;
  evaluationConfig?: Record<string, unknown>;
  responseData: Record<string, unknown>;
  onResponseDataChange: (next: Record<string, unknown>) => void;
  disabled: boolean;
}

interface InlineQuizQuestionSpec {
  id: string;
  prompt: string;
  questionType: string;
  maxPoints: number;
  options?: Array<{ id: string; label: string }>;
}

function parseInlineQuizQuestions(cfg?: Record<string, unknown>): Array<InlineQuizQuestionSpec> {
  if (!cfg || !Array.isArray(cfg.questions)) {
    return [];
  }
  const list: Array<InlineQuizQuestionSpec> = [];
  for (const raw of cfg.questions) {
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    const obj = raw as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id : '';
    const prompt = typeof obj.prompt === 'string' ? obj.prompt : '';
    if (!id || !prompt) {
      continue;
    }
    const questionType = typeof obj.questionType === 'string' ? obj.questionType : 'text';
    const maxPoints = typeof obj.maxPoints === 'number' ? obj.maxPoints : 0;
    const rawOpts = Array.isArray(obj.options) ? obj.options : [];
    const options = rawOpts
      .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
      .map((o) => ({
        id: typeof o.id === 'string' ? o.id : '',
        label: typeof o.label === 'string' ? o.label : '',
      }))
      .filter((o) => o.id.length > 0 && o.label.length > 0);
    list.push({
      id,
      prompt,
      questionType,
      maxPoints,
      options: options.length > 0 ? options : undefined,
    });
  }
  return list;
}

export function LinkedChallengeRoomSurface({ props }: { props: ActivityWorkSurfaceProps }) {
  const inlineQuestions = parseInlineQuizQuestions(props.evaluationConfig);

  if (inlineQuestions.length > 0) {
    const rawAnswers = props.responseData.answers;
    const answersMap: Record<string, unknown> =
      rawAnswers && typeof rawAnswers === 'object' && !Array.isArray(rawAnswers)
        ? (rawAnswers as Record<string, unknown>)
        : {};

    const updateAnswer = (qId: string, val: unknown): void => {
      props.onResponseDataChange({
        ...props.responseData,
        answers: {
          ...answersMap,
          [qId]: val,
        },
      });
    };

    return (
      <div className="space-y-4">
        <p className="text-xs text-ink-300">
          Auto-evaluated activity — enter your fixed answers or equations below. Clicking{' '}
          <strong className="text-ink-50">Submit Final Work</strong> grades your work immediately on
          the spot and releases the team score.
        </p>

        {inlineQuestions.map((q, idx) => {
          const curVal = answersMap[q.id];
          return (
            <div
              key={q.id}
              className="space-y-2 rounded-lg border border-surface-800 bg-surface-950/60 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={`inline-q-${q.id}`} className="text-sm font-medium text-ink-50">
                  Q{idx + 1}. {q.prompt}
                </label>
                <span className="font-mono text-xs text-brand-500">{q.maxPoints} pts</span>
              </div>

              {q.questionType === 'multiple_choice' && q.options ? (
                <div className="space-y-1.5">
                  {q.options.map((opt) => (
                    <label
                      key={opt.id}
                      className="flex cursor-pointer items-center gap-2 rounded border border-surface-800 bg-surface-900 px-3 py-2 text-xs text-ink-100"
                    >
                      <input
                        type="radio"
                        name={`inline-q-${q.id}`}
                        disabled={props.disabled}
                        checked={curVal === opt.id}
                        onChange={() => {
                          updateAnswer(q.id, opt.id);
                        }}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <input
                  id={`inline-q-${q.id}`}
                  type={q.questionType === 'numeric' ? 'number' : 'text'}
                  step="any"
                  disabled={props.disabled}
                  value={
                    typeof curVal === 'string' || typeof curVal === 'number' ? String(curVal) : ''
                  }
                  onChange={(e) => {
                    updateAnswer(q.id, e.target.value);
                  }}
                  placeholder={
                    q.questionType === 'numeric'
                      ? 'Enter exact numeric value...'
                      : 'Enter exact text or equation result...'
                  }
                  className="w-full rounded border border-surface-700 bg-surface-900 px-3 py-2 font-mono text-sm text-ink-50 focus:border-brand-500 focus:outline-none"
                />
              )}
            </div>
          );
        })}
      </div>
    );
  }

  const targetUrl = props.linkedLevelId
    ? `/team/level/${props.linkedLevelId}`
    : APP_ROUTES.teamLevels;
  const label =
    props.activityType === 'puzzle_escape_room'
      ? 'Enter Escape Room Level'
      : 'Open Interactive Questions';

  return (
    <div className="space-y-3 rounded-lg border border-brand-500/30 bg-brand-500/8 p-4">
      <p className="text-xs leading-relaxed text-ink-200">
        This activity uses interactive questions & clues managed by the Challenge Engine. Launch the
        room workspace below to enter verified answers, view hints, and track progression.
      </p>
      <Link
        to={targetUrl}
        className="inline-flex h-9 items-center gap-1.5 rounded bg-brand-500 px-4 text-xs font-medium text-surface-900 hover:bg-brand-400"
      >
        <span>{label}</span>
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    </div>
  );
}

export function CodingWorkspaceSurface({ props }: { props: ActivityWorkSurfaceProps }) {
  const langs = props.submissionConfig.allowedLanguages ?? ['python', 'typescript', 'cpp', 'java'];
  const currentLang =
    typeof props.responseData.language === 'string' && props.responseData.language
      ? props.responseData.language
      : (langs[0] ?? 'python');
  const currentCode =
    typeof props.responseData.sourceCode === 'string' ? props.responseData.sourceCode : '';

  return (
    <div className="space-y-4">
      {props.submissionConfig.constraintsMarkdown ? (
        <div className="rounded-lg border border-surface-800 bg-surface-950/60 p-3 text-xs text-ink-200">
          <p className="mb-1 font-medium text-ink-50">Problem Constraints</p>
          <p className="whitespace-pre-wrap">{props.submissionConfig.constraintsMarkdown}</p>
        </div>
      ) : null}

      {props.submissionConfig.sampleInput || props.submissionConfig.sampleOutput ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {props.submissionConfig.sampleInput ? (
            <div className="rounded-lg border border-surface-800 bg-surface-950 p-3">
              <p className="mb-1 text-[11px] font-medium text-ink-400">Sample Input</p>
              <pre className="overflow-x-auto font-mono text-xs text-ink-50">
                {props.submissionConfig.sampleInput}
              </pre>
            </div>
          ) : null}
          {props.submissionConfig.sampleOutput ? (
            <div className="rounded-lg border border-surface-800 bg-surface-950 p-3">
              <p className="mb-1 text-[11px] font-medium text-ink-400">Sample Output</p>
              <pre className="overflow-x-auto font-mono text-xs text-ink-50">
                {props.submissionConfig.sampleOutput}
              </pre>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="coding-lang-select" className="text-xs font-medium text-ink-200">
            Language
          </label>
          <select
            id="coding-lang-select"
            disabled={props.disabled}
            value={currentLang}
            onChange={(e) => {
              props.onResponseDataChange({
                ...props.responseData,
                language: e.target.value,
              });
            }}
            className="rounded border border-surface-700 bg-surface-900 px-2.5 py-1 font-mono text-xs text-ink-50"
          >
            {langs.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>
        </div>

        <label htmlFor="coding-source-editor" className="block text-xs font-medium text-ink-200">
          Solution Source Code
        </label>
        <textarea
          id="coding-source-editor"
          rows={10}
          disabled={props.disabled}
          value={currentCode}
          onChange={(e) => {
            props.onResponseDataChange({
              ...props.responseData,
              language: currentLang,
              sourceCode: e.target.value,
            });
          }}
          placeholder="// Paste or write your solution here..."
          className="w-full rounded-lg border border-surface-700 bg-surface-950 p-3 font-mono text-xs text-ink-50 placeholder:text-ink-500 focus:border-brand-500 focus:outline-none"
        />
        <p className="text-[11px] text-ink-400">
          Submitted code is persisted safely in PostgreSQL for manual review or isolated grading
          worker evaluation — never executed inside the app server or browser.
        </p>
      </div>
    </div>
  );
}

export function WrittenResponseSurface({
  props,
  label,
  placeholder,
}: {
  props: ActivityWorkSurfaceProps;
  label: string;
  placeholder: string;
}) {
  const customFields: Array<CustomActivityFieldSpec> = Array.isArray(
    props.submissionConfig.customFields,
  )
    ? props.submissionConfig.customFields
    : [];
  const allowText = props.submissionConfig.allowTextResponse !== false;
  const textVal =
    typeof props.responseData.responseText === 'string' ? props.responseData.responseText : '';

  return (
    <div className="space-y-3">
      {customFields.length > 0 ? (
        <div className="space-y-3 rounded-lg border border-surface-800 bg-surface-950/60 p-3.5">
          {customFields.map((field) => {
            const val =
              typeof props.responseData[field.key] === 'string'
                ? (props.responseData[field.key] as string)
                : '';
            return (
              <div key={field.key} className="space-y-1">
                <label
                  htmlFor={`custom-field-${field.key}`}
                  className="block text-xs font-medium text-ink-200"
                >
                  {field.label}
                  {field.required ? ' *' : ''}
                </label>
                {field.type === 'textarea' ? (
                  <textarea
                    id={`custom-field-${field.key}`}
                    rows={3}
                    disabled={props.disabled}
                    value={val}
                    onChange={(e) => {
                      props.onResponseDataChange({
                        ...props.responseData,
                        [field.key]: e.target.value,
                      });
                    }}
                    placeholder={field.placeholder ?? ''}
                    className="w-full rounded border border-surface-700 bg-surface-900 px-3 py-2 text-xs text-ink-50"
                  />
                ) : (
                  <input
                    id={`custom-field-${field.key}`}
                    type={field.type === 'url' ? 'url' : 'text'}
                    disabled={props.disabled}
                    value={val}
                    onChange={(e) => {
                      props.onResponseDataChange({
                        ...props.responseData,
                        [field.key]: e.target.value,
                      });
                    }}
                    placeholder={field.placeholder ?? ''}
                    className="w-full rounded border border-surface-700 bg-surface-900 px-3 py-2 text-xs text-ink-50"
                  />
                )}
              </div>
            );
          })}
        </div>
      ) : null}

      {!allowText ? (
        <p className="text-xs text-ink-400">
          Submit your deliverables using the file upload and/or external links panels below.
        </p>
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="activity-response-text" className="text-xs font-medium text-ink-200">
              {label}
            </label>
            <span className="font-mono text-[11px] text-ink-400">{textVal.length} chars</span>
          </div>
          <textarea
            id="activity-response-text"
            rows={6}
            disabled={props.disabled}
            value={textVal}
            onChange={(e) => {
              props.onResponseDataChange({
                ...props.responseData,
                responseText: e.target.value,
              });
            }}
            placeholder={placeholder}
            className="w-full rounded-lg border border-surface-700 bg-surface-900 p-3 text-sm text-ink-50 placeholder:text-ink-500 focus:border-brand-500 focus:outline-none"
          />
        </div>
      )}
    </div>
  );
}

export function CustomSchemaSurface({ props }: { props: ActivityWorkSurfaceProps }) {
  return (
    <WrittenResponseSurface
      props={props}
      label="Additional Submission Notes"
      placeholder="Provide structured details or notes..."
    />
  );
}
