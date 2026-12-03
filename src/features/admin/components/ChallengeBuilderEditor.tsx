import { Eye, Plus, Save, Trash2 } from 'lucide-react';
import { type SyntheticEvent, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { parseVisualPuzzleConfig, type VisualPuzzleSpec } from '@/config/eventFormatCatalog';
import {
  type InteractiveSimulationSpec,
  parseSimulationConfig,
  sanitizeSimulationForDb,
} from '@/config/simulationSpecs';
import { SimulationEditorSection } from '@/features/admin/components/SimulationEditorSection';
import { VisualPuzzleEditorSection } from '@/features/admin/components/VisualPuzzleEditorSection';
import { sanitizeVisualPuzzleForDb } from '@/features/admin/utils/templateDraft';
import { ChallengeHost } from '@/features/challenge-engine';
import type { AdminUpsertChallengeInput } from '@/services/admin';
import { uploadProtectedFile } from '@/services/storage/storageService';
import type { AdminBuilderChallenge, RawPublicChallengeRecord } from '@/types/challengeEngine';
import type { JsonObject } from '@/types/database';
import type { ChallengeDifficulty, EvaluationMode, QuestionType } from '@/types/domain';

export interface ChallengeBuilderEditorProps {
  eventId: string;
  levelId: string;
  initialChallenge: AdminBuilderChallenge | null;
  onSave: (meta: AdminUpsertChallengeInput, answerConfig: JsonObject) => Promise<void>;
  onCancel: () => void;
}

const QUESTION_TYPES: ReadonlyArray<{ value: QuestionType; label: string }> = [
  { value: 'numeric', label: 'Numeric Answer' },
  { value: 'text', label: 'Text Response' },
  { value: 'code_output', label: 'Code Output' },
  { value: 'code_correction', label: 'Code Correction' },
  { value: 'multiple_choice', label: 'Multiple Choice' },
  { value: 'multi_select', label: 'Cyber Detective / Multi-Select' },
  { value: 'long_form', label: 'Long-Form Engineering Response' },
  { value: 'final_password', label: 'Password / Final Challenge' },
];

export function ChallengeBuilderEditor({
  eventId,
  levelId,
  initialChallenge,
  onSave,
  onCancel,
}: ChallengeBuilderEditorProps) {
  const [questionType, setQuestionType] = useState<QuestionType>(
    initialChallenge?.questionType ?? 'numeric',
  );
  const [title, setTitle] = useState(initialChallenge?.title ?? '');
  const [instructions, setInstructions] = useState(initialChallenge?.instructions ?? '');
  const [promptMarkdown, setPromptMarkdown] = useState(initialChallenge?.promptMarkdown ?? '');
  const [codeSnippet, setCodeSnippet] = useState(initialChallenge?.codeSnippet ?? '');
  const [codeLanguage, setCodeLanguage] = useState(initialChallenge?.codeLanguage ?? 'python');
  const [difficulty, setDifficulty] = useState<ChallengeDifficulty>(
    initialChallenge?.difficulty ?? 'standard',
  );
  const [evaluationMode, setEvaluationMode] = useState<EvaluationMode>(
    initialChallenge?.evaluationMode ?? 'auto',
  );
  const [maxPoints, setMaxPoints] = useState(String(initialChallenge?.maxPoints ?? 100));
  const [attemptLimit, setAttemptLimit] = useState(
    initialChallenge?.attemptLimit !== null && initialChallenge?.attemptLimit !== undefined
      ? String(initialChallenge.attemptLimit)
      : '',
  );
  const [timeLimitSeconds, setTimeLimitSeconds] = useState(
    initialChallenge?.timeLimitSeconds !== null && initialChallenge?.timeLimitSeconds !== undefined
      ? String(initialChallenge.timeLimitSeconds)
      : '',
  );
  const [isRequired, setIsRequired] = useState(initialChallenge?.isRequired ?? true);
  const [isPublished, setIsPublished] = useState(initialChallenge?.isPublished ?? false);

  // Per-type configuration state
  const initValidation = initialChallenge?.validationConfig ?? {};
  const initCfg = initialChallenge?.challengeConfig ?? {};
  const [expectedNumeric, setExpectedNumeric] = useState(
    typeof initValidation.expected === 'number' || typeof initValidation.expected === 'string'
      ? String(initValidation.expected)
      : '',
  );
  const [numericTolerance, setNumericTolerance] = useState(
    typeof initValidation.tolerance === 'number' ? String(initValidation.tolerance) : '0',
  );
  const [allowDecimal, setAllowDecimal] = useState(initCfg.allowDecimal !== false);
  const [acceptedText, setAcceptedText] = useState(
    Array.isArray(initValidation.acceptedAnswers)
      ? initValidation.acceptedAnswers.map(String).join(', ')
      : Array.isArray(initValidation.requiredKeywords)
        ? initValidation.requiredKeywords.map(String).join(', ')
        : typeof initValidation.expected === 'string'
          ? initValidation.expected
          : '',
  );
  const [matchKeywordsMode, setMatchKeywordsMode] = useState(
    Array.isArray(initValidation.requiredKeywords),
  );
  const [visualPuzzle, setVisualPuzzle] = useState<VisualPuzzleSpec | null>(() =>
    parseVisualPuzzleConfig(initCfg),
  );
  const [simulationSpec, setSimulationSpec] = useState<InteractiveSimulationSpec | null>(() =>
    parseSimulationConfig(initCfg),
  );
  const [caseSensitive, setCaseSensitive] = useState(initValidation.caseSensitive === true);
  const [expectedCode, setExpectedCode] = useState(
    typeof initValidation.expectedCode === 'string' ? initValidation.expectedCode : '',
  );
  const [expectedPassword, setExpectedPassword] = useState(
    typeof initValidation.expectedPassword === 'string' ? initValidation.expectedPassword : '',
  );
  const [dependencySummary, setDependencySummary] = useState(
    typeof initCfg.dependencySummary === 'string' ? initCfg.dependencySummary : '',
  );
  const [minChars, setMinChars] = useState(
    typeof initCfg.minChars === 'number' ? String(initCfg.minChars) : '20',
  );
  const [maxChars, setMaxChars] = useState(
    typeof initCfg.maxChars === 'number' ? String(initCfg.maxChars) : '4000',
  );
  const [scenarioBrief, setScenarioBrief] = useState(
    typeof initCfg.scenarioBrief === 'string' ? initCfg.scenarioBrief : '',
  );
  const [options, setOptions] = useState<Array<{ id: string; label: string; isCorrect: boolean }>>(
    () => {
      if (initialChallenge?.optionsJson && initialChallenge.optionsJson.length >= 2) {
        const correctSingle =
          typeof initValidation.correctOptionId === 'string' ? initValidation.correctOptionId : '';
        const correctMulti = Array.isArray(initValidation.correctOptionIds)
          ? initValidation.correctOptionIds.map(String)
          : [];
        return initialChallenge.optionsJson.map((opt) => ({
          id: opt.id,
          label: opt.label,
          isCorrect: opt.id === correctSingle || correctMulti.includes(opt.id),
        }));
      }
      return [
        { id: 'opt_a', label: 'Option A', isCorrect: true },
        { id: 'opt_b', label: 'Option B', isCorrect: false },
      ];
    },
  );

  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const buildChallengeConfig = (): JsonObject => {
    const cleanVisual = sanitizeVisualPuzzleForDb(visualPuzzle);
    const cleanSim = sanitizeSimulationForDb(simulationSpec);
    const placeholder =
      typeof initCfg.placeholder === 'string' && initCfg.placeholder.trim()
        ? initCfg.placeholder.trim()
        : undefined;
    const shared: JsonObject = {
      ...(placeholder ? { placeholder } : {}),
      ...(cleanVisual ? { visualPuzzle: cleanVisual as JsonObject } : {}),
      ...(cleanSim ? { simulation: cleanSim as JsonObject } : {}),
    };

    switch (questionType) {
      case 'numeric':
        return { ...shared, allowDecimal };
      case 'text':
      case 'code_output':
        return { ...shared, caseSensitive, trimWhitespace: true };
      case 'code_correction':
        return { ...shared, starterCode: codeSnippet, preserveIndentation: true };
      case 'multiple_choice':
      case 'multi_select':
        return {
          ...shared,
          ...(scenarioBrief.trim() ? { scenarioBrief: scenarioBrief.trim() } : {}),
          minSelections: 1,
        };
      case 'long_form':
        return {
          ...shared,
          minChars: Math.max(1, Number.parseInt(minChars, 10) || 20),
          maxChars: Math.max(20, Number.parseInt(maxChars, 10) || 4000),
        };
      case 'final_password':
        return {
          ...shared,
          ...(dependencySummary.trim() ? { dependencySummary: dependencySummary.trim() } : {}),
          requireCompletionNotice: true,
        };
    }
  };

  const previewRecord: RawPublicChallengeRecord = useMemo(
    () => ({
      id: initialChallenge?.id ?? 'preview-challenge',
      eventId,
      levelId,
      sortOrder: initialChallenge?.sortOrder ?? 1,
      title: title.trim() || 'Untitled Challenge Preview',
      instructions,
      promptMarkdown: promptMarkdown.trim() || 'Challenge prompt preview.',
      codeSnippet: codeSnippet.trim() || null,
      codeLanguage: codeLanguage.trim() || null,
      questionType,
      optionsJson:
        questionType === 'multiple_choice' || questionType === 'multi_select'
          ? options.map((opt, idx) => ({ id: opt.id, label: opt.label, sortOrder: idx + 1 }))
          : null,
      evaluationMode: questionType === 'long_form' ? 'manual' : evaluationMode,
      difficulty,
      isRequired,
      advanceOnManualSubmit: false,
      maxPoints: Number.parseFloat(maxPoints) || 100,
      attemptLimit: attemptLimit.trim() ? Number.parseInt(attemptLimit, 10) : null,
      cooldownSeconds: 0,
      timeLimitSeconds: timeLimitSeconds.trim() ? Number.parseInt(timeLimitSeconds, 10) : null,
      allowResubmitAfterSolve: false,
      challengeConfig: buildChallengeConfig(),
      teamState: {
        attemptsUsed: 0,
        attemptsRemaining: attemptLimit.trim() ? Number.parseInt(attemptLimit, 10) : null,
        status: 'unattempted',
        lastSubmittedAt: null,
        solvedAt: null,
        cooldownUntil: null,
        latestSubmission: null,
      },
      hints:
        initialChallenge?.hints.map((h) => ({
          id: h.id,
          sortOrder: h.sortOrder,
          title: h.title,
          penaltyPoints: h.penaltyPoints,
          unlockAfterAttempts: h.unlockAfterAttempts,
          unlockAfterSeconds: h.unlockAfterSeconds,
          unlocked: false,
          unlockedAt: null,
          contentMarkdown: null,
        })) ?? [],
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      initialChallenge,
      eventId,
      levelId,
      title,
      instructions,
      promptMarkdown,
      codeSnippet,
      codeLanguage,
      questionType,
      options,
      evaluationMode,
      difficulty,
      isRequired,
      maxPoints,
      attemptLimit,
      timeLimitSeconds,
      allowDecimal,
      caseSensitive,
      scenarioBrief,
      minChars,
      maxChars,
      dependencySummary,
      visualPuzzle,
      simulationSpec,
    ],
  );

  const handleSubmit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setFormError(null);

    if (!title.trim() || !promptMarkdown.trim()) {
      setFormError('Title and prompt markdown are required.');
      return;
    }

    const answerConfig: JsonObject = {};
    if (questionType === 'numeric') {
      const parsedNum = Number(expectedNumeric);
      if (!expectedNumeric.trim() || !Number.isFinite(parsedNum)) {
        setFormError('Valid expected numeric value is required.');
        return;
      }
      answerConfig.expected = parsedNum;
      answerConfig.tolerance = Number(numericTolerance) || 0;
    } else if (questionType === 'text' || questionType === 'code_output') {
      const items = acceptedText
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      if (items.length === 0) {
        setFormError(
          matchKeywordsMode
            ? 'Provide at least one required keyword.'
            : 'Provide at least one accepted answer.',
        );
        return;
      }
      if (matchKeywordsMode) {
        answerConfig.requiredKeywords = items;
      } else {
        answerConfig.acceptedAnswers = items;
      }
      answerConfig.caseSensitive = caseSensitive;
      answerConfig.trimWhitespace = true;
    } else if (questionType === 'code_correction') {
      if (evaluationMode !== 'manual' && !expectedCode.trim()) {
        setFormError('Auto/hybrid code correction requires expected corrected code.');
        return;
      }
      if (expectedCode.trim()) {
        answerConfig.expectedCode = expectedCode;
      }
      answerConfig.caseSensitive = true;
      answerConfig.trimWhitespace = true;
    } else if (questionType === 'multiple_choice') {
      const chosen = options.find((o) => o.isCorrect);
      if (!chosen) {
        setFormError('Mark one option as correct.');
        return;
      }
      answerConfig.correctOptionId = chosen.id;
    } else if (questionType === 'multi_select') {
      const chosenIds = options.filter((o) => o.isCorrect).map((o) => o.id);
      if (chosenIds.length === 0) {
        setFormError('Select at least one correct option.');
        return;
      }
      answerConfig.correctOptionIds = chosenIds;
    } else if (questionType === 'final_password') {
      if (!expectedPassword.trim()) {
        setFormError('Expected final passphrase is required.');
        return;
      }
      answerConfig.expectedPassword = expectedPassword;
      answerConfig.caseSensitive = true;
      answerConfig.trimWhitespace = true;
    }

    const meta: AdminUpsertChallengeInput = {
      ...(initialChallenge?.id ? { id: initialChallenge.id } : {}),
      title: title.trim(),
      instructions: instructions.trim(),
      promptMarkdown: promptMarkdown.trim(),
      codeSnippet: codeSnippet.trim() ? codeSnippet : null,
      codeLanguage: codeLanguage.trim() ? codeLanguage.trim() : null,
      questionType,
      optionsJson:
        questionType === 'multiple_choice' || questionType === 'multi_select'
          ? options.map((opt, idx) => ({
              id: opt.id.trim() || `opt_${String(idx + 1)}`,
              label: opt.label.trim() || `Choice ${String(idx + 1)}`,
              sortOrder: idx + 1,
            }))
          : null,
      evaluationMode: questionType === 'long_form' ? 'manual' : evaluationMode,
      difficulty,
      isRequired,
      isPublished,
      advanceOnManualSubmit: false,
      maxPoints: Math.max(0, Number.parseFloat(maxPoints) || 100),
      attemptLimit: attemptLimit.trim() ? Number.parseInt(attemptLimit, 10) : null,
      cooldownSeconds: 0,
      timeLimitSeconds: timeLimitSeconds.trim() ? Number.parseInt(timeLimitSeconds, 10) : null,
      allowResubmitAfterSolve: false,
      challengeConfig: buildChallengeConfig(),
    };

    setSaving(true);
    try {
      await onSave(meta, answerConfig);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save challenge.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-800 pb-3">
        <h3 className="text-base font-bold text-ink-50">
          {initialChallenge ? `Edit Challenge: ${initialChallenge.title}` : 'Create New Challenge'}
        </h3>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              setShowPreview((prev) => !prev);
            }}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            {showPreview ? 'Back to Editor' : 'Preview Challenge'}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>

      {showPreview ? (
        <ChallengeHost
          challenge={previewRecord}
          eventStatus="live"
          teamId="admin-preview"
          previewMode
        />
      ) : (
        <form
          onSubmit={(e) => {
            void handleSubmit(e);
          }}
          className="space-y-4 text-xs"
        >
          {formError ? (
            <p
              role="alert"
              className="rounded-lg border border-status-danger/35 bg-status-danger/8 p-3 text-status-danger"
            >
              {formError}
            </p>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-semibold text-ink-200">Challenge Type</span>
              <select
                value={questionType}
                onChange={(e) => {
                  const nextType = e.target.value as QuestionType;
                  setQuestionType(nextType);
                  if (nextType === 'long_form') {
                    setEvaluationMode('manual');
                  }
                }}
                className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-ink-50"
              >
                {QUESTION_TYPES.map((qt) => (
                  <option key={qt.value} value={qt.value}>
                    {qt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-semibold text-ink-200">Title</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                }}
                className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-ink-50"
              />
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <label className="space-y-1">
              <span className="font-semibold text-ink-200">Difficulty</span>
              <select
                value={difficulty}
                onChange={(e) => {
                  setDifficulty(e.target.value as ChallengeDifficulty);
                }}
                className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-ink-50"
              >
                <option value="introductory">Introductory</option>
                <option value="standard">Standard</option>
                <option value="challenging">Challenging</option>
                <option value="expert">Expert</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-semibold text-ink-200">Max Points</span>
              <input
                type="number"
                min={0}
                value={maxPoints}
                onChange={(e) => {
                  setMaxPoints(e.target.value);
                }}
                className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 font-mono text-ink-50"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold text-ink-200">Attempt Limit</span>
              <input
                type="number"
                min={1}
                placeholder="Unlimited"
                value={attemptLimit}
                onChange={(e) => {
                  setAttemptLimit(e.target.value);
                }}
                className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 font-mono text-ink-50"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold text-ink-200">Time Cap (sec)</span>
              <input
                type="number"
                min={10}
                placeholder="Optional"
                value={timeLimitSeconds}
                onChange={(e) => {
                  setTimeLimitSeconds(e.target.value);
                }}
                className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 font-mono text-ink-50"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="font-semibold text-ink-200">Participant Instructions</span>
            <input
              type="text"
              value={instructions}
              onChange={(e) => {
                setInstructions(e.target.value);
              }}
              className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 text-ink-50"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-semibold text-ink-200">Prompt Content</span>
            <textarea
              rows={4}
              required
              value={promptMarkdown}
              onChange={(e) => {
                setPromptMarkdown(e.target.value);
              }}
              className="w-full rounded-lg border border-surface-700 bg-surface-900 p-3 text-ink-50"
            />
          </label>

          {questionType === 'code_output' ||
          questionType === 'code_correction' ||
          questionType === 'text' ? (
            <div className="grid gap-3 sm:grid-cols-4">
              <label className="space-y-1 sm:col-span-3">
                <span className="font-semibold text-ink-200">Reference / Broken Code Snippet</span>
                <textarea
                  rows={4}
                  value={codeSnippet}
                  onChange={(e) => {
                    setCodeSnippet(e.target.value);
                  }}
                  className="w-full rounded-lg border border-surface-700 bg-code-bg p-3 font-mono text-code-ink"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-ink-200">Language</span>
                <input
                  type="text"
                  value={codeLanguage}
                  onChange={(e) => {
                    setCodeLanguage(e.target.value);
                  }}
                  className="w-full rounded-lg border border-surface-700 bg-surface-900 px-3 py-2 font-mono text-ink-50"
                />
              </label>
            </div>
          ) : null}

          <VisualPuzzleEditorSection
            value={visualPuzzle}
            onChange={setVisualPuzzle}
            onImmediateUpload={async (file) => {
              const uploaded = await uploadProtectedFile({
                bucketKind: 'event_task_assets',
                eventId,
                file,
              });
              return { assetFileId: uploaded.id };
            }}
          />

          <SimulationEditorSection value={simulationSpec} onChange={setSimulationSpec} />

          {/* Isolated Backend Answer Secret Panel */}
          <div className="space-y-3 rounded-lg border border-accent-400/35 bg-surface-850 p-4">
            <p className="font-semibold text-ink-50">
              Authoritative Answer Verification Configuration (Stored Isolated from Teams)
            </p>

            {questionType === 'numeric' ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-ink-200">Expected Numeric Value</span>
                  <input
                    type="text"
                    value={expectedNumeric}
                    onChange={(e) => {
                      setExpectedNumeric(e.target.value);
                    }}
                    className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-ink-50"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-ink-200">Tolerance (+/-)</span>
                  <input
                    type="text"
                    value={numericTolerance}
                    onChange={(e) => {
                      setNumericTolerance(e.target.value);
                    }}
                    className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-ink-50"
                  />
                </label>
                <label className="flex items-center gap-2 pt-5 text-ink-200">
                  <input
                    type="checkbox"
                    checked={allowDecimal}
                    onChange={(e) => {
                      setAllowDecimal(e.target.checked);
                    }}
                  />
                  Allow decimal inputs
                </label>
              </div>
            ) : null}

            {questionType === 'text' || questionType === 'code_output' ? (
              <div className="space-y-2">
                <label className="block space-y-1">
                  <span className="text-ink-200">
                    {matchKeywordsMode
                      ? 'Required Keywords (comma-separated, proportional auto-score)'
                      : 'Accepted Answers (comma-separated)'}
                  </span>
                  <input
                    type="text"
                    value={acceptedText}
                    onChange={(e) => {
                      setAcceptedText(e.target.value);
                    }}
                    className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-ink-50"
                  />
                </label>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-ink-200">
                    <input
                      type="checkbox"
                      checked={caseSensitive}
                      onChange={(e) => {
                        setCaseSensitive(e.target.checked);
                      }}
                    />
                    Case sensitive comparison
                  </label>
                  <label className="inline-flex items-center gap-2 text-ink-200">
                    <input
                      type="checkbox"
                      checked={matchKeywordsMode}
                      onChange={(e) => {
                        setMatchKeywordsMode(e.target.checked);
                      }}
                    />
                    Proportional keyword matching (e.g. Mystery Box / Audits)
                  </label>
                </div>
              </div>
            ) : null}

            {questionType === 'code_correction' ? (
              <div className="space-y-2">
                <label className="block space-y-1">
                  <span className="text-ink-200">Expected Corrected Code</span>
                  <textarea
                    rows={4}
                    value={expectedCode}
                    onChange={(e) => {
                      setExpectedCode(e.target.value);
                    }}
                    className="w-full rounded border border-surface-700 bg-code-bg p-2.5 font-mono text-code-ink"
                  />
                </label>
              </div>
            ) : null}

            {questionType === 'multiple_choice' || questionType === 'multi_select' ? (
              <div className="space-y-2.5">
                <label className="block space-y-1">
                  <span className="text-ink-200">Detective Scenario Brief (optional)</span>
                  <textarea
                    rows={2}
                    value={scenarioBrief}
                    onChange={(e) => {
                      setScenarioBrief(e.target.value);
                    }}
                    className="w-full rounded border border-surface-700 bg-surface-900 p-2 text-ink-50"
                  />
                </label>

                <div className="space-y-2">
                  {options.map((opt, idx) => (
                    <div key={opt.id} className="flex flex-wrap items-center gap-2">
                      <input
                        type={questionType === 'multiple_choice' ? 'radio' : 'checkbox'}
                        name="builder-correct-opt"
                        checked={opt.isCorrect}
                        onChange={(e) => {
                          setOptions((prev) =>
                            prev.map((item, i) => {
                              if (questionType === 'multiple_choice') {
                                return { ...item, isCorrect: i === idx };
                              }
                              return i === idx ? { ...item, isCorrect: e.target.checked } : item;
                            }),
                          );
                        }}
                        aria-label={`Mark ${opt.label} correct`}
                      />
                      <input
                        type="text"
                        value={opt.id}
                        onChange={(e) => {
                          const val = e.target.value;
                          setOptions((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, id: val } : item)),
                          );
                        }}
                        className="w-24 rounded border border-surface-700 bg-surface-900 px-2 py-1 font-mono"
                      />
                      <input
                        type="text"
                        value={opt.label}
                        onChange={(e) => {
                          const val = e.target.value;
                          setOptions((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, label: val } : item)),
                          );
                        }}
                        className="flex-1 rounded border border-surface-700 bg-surface-900 px-2 py-1"
                      />
                      {options.length > 2 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setOptions((prev) => prev.filter((_, i) => i !== idx));
                          }}
                          className="rounded p-1 text-status-danger hover:bg-surface-800 cursor-pointer"
                          aria-label="Remove option"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setOptions((prev) => [
                        ...prev,
                        {
                          id: `opt_${String(prev.length + 1)}`,
                          label: `Option ${String(prev.length + 1)}`,
                          isCorrect: false,
                        },
                      ]);
                    }}
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Add Option
                  </Button>
                </div>
              </div>
            ) : null}

            {questionType === 'long_form' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-ink-200">Minimum Characters</span>
                  <input
                    type="number"
                    min={1}
                    value={minChars}
                    onChange={(e) => {
                      setMinChars(e.target.value);
                    }}
                    className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-ink-200">Maximum Characters</span>
                  <input
                    type="number"
                    min={20}
                    value={maxChars}
                    onChange={(e) => {
                      setMaxChars(e.target.value);
                    }}
                    className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono"
                  />
                </label>
              </div>
            ) : null}

            {questionType === 'final_password' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-ink-200">Expected Passphrase</span>
                  <input
                    type="text"
                    value={expectedPassword}
                    onChange={(e) => {
                      setExpectedPassword(e.target.value);
                    }}
                    className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-ink-200">Dependency Notice</span>
                  <input
                    type="text"
                    value={dependencySummary}
                    onChange={(e) => {
                      setDependencySummary(e.target.value);
                    }}
                    className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5"
                  />
                </label>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-ink-200">
                <input
                  type="checkbox"
                  checked={isRequired}
                  onChange={(e) => {
                    setIsRequired(e.target.checked);
                  }}
                />
                Required for level completion
              </label>
              <label className="inline-flex items-center gap-2 text-ink-200">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => {
                    setIsPublished(e.target.checked);
                  }}
                />
                Published to authorized participants
              </label>
            </div>

            <Button type="submit" disabled={saving}>
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              {saving ? 'Saving...' : 'Save Challenge'}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
