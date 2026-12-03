import { AlertTriangle, Check, Sparkles, Upload } from 'lucide-react';
import { type ChangeEvent, useState } from 'react';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { TransientToast } from '@/components/feedback/TransientToast';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useTransientNotice } from '@/hooks';
import {
  adminCommitImportDrafts,
  generateOptionalAiDraftsClient,
  parseImportDocumentFile,
} from '@/services/activity';
import type {
  ImportedQuestionDraftItem,
  ParsedImportPreviewResponse,
} from '@/types/activityEngine';
import type { ActivityType } from '@/types/domain';

export function AdminImportPanel({
  eventId,
  onImported,
}: {
  eventId: string;
  onImported: () => Promise<void>;
}) {
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [error, setError] = useTransientNotice<string>();
  const [success, setSuccess] = useTransientNotice<string>();

  const [preview, setPreview] = useState<ParsedImportPreviewResponse | null>(null);
  const [aiAssisted, setAiAssisted] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [aiTopic, setAiTopic] = useState('Secure Backend Design');
  const [aiCount, setAiCount] = useState('3');

  const [activityTitle, setActivityTitle] = useState('');
  const [activityType, setActivityType] = useState<ActivityType>('interactive_quiz');
  const [questions, setQuestions] = useState<Array<ImportedQuestionDraftItem>>([]);

  const handleFileImport = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setError(null);
    setSuccess(null);
    setParsing(true);
    try {
      const parsed = await parseImportDocumentFile(eventId, file);
      setPreview(parsed);
      setAiAssisted(false);
      setAiNotice(null);
      setActivityTitle(parsed.activityTitle);
      setActivityType(parsed.activityType);
      setQuestions(parsed.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse file.');
    } finally {
      setParsing(false);
    }
  };

  const handleAiGenerate = async (): Promise<void> => {
    setError(null);
    setSuccess(null);
    setAiLoading(true);
    try {
      const res = await generateOptionalAiDraftsClient({
        eventId,
        topic: aiTopic,
        count: Number.parseInt(aiCount, 10) || 3,
        sourceExcerpt: preview?.extractedTextPreview,
      });
      setAiAssisted(true);
      setAiNotice(res.notice);
      setQuestions(res.drafts);
      if (!activityTitle) {
        setActivityTitle(`${aiTopic} — AI Draft`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI draft generation failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleConfirmSaveDraft = async (): Promise<void> => {
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      const warnCount =
        (preview?.warnings.length ?? 0) + questions.reduce((acc, q) => acc + q.warnings.length, 0);
      const saved = await adminCommitImportDrafts(eventId, {
        sourceFormat: aiAssisted ? 'ai_draft' : (preview?.sourceFormat ?? 'json'),
        sourceFilename: preview?.sourceFilename ?? 'ai-assistant-draft',
        aiAssisted,
        activityTitle: activityTitle.trim() || 'Imported Draft Activity',
        activityType,
        description: preview?.description ?? 'Draft imported for organizer verification.',
        instructionsMarkdown:
          preview?.instructionsMarkdown ??
          'Verify prompt instructions and answer keys before publishing.',
        maxScore: questions.reduce((sum, q) => sum + q.maxPoints, 0) || 100,
        warningCount: warnCount,
        questions,
      });
      setSuccess(
        `Saved as UNPUBLISHED DRAFT (Activity ${saved.activityId.slice(0, 8)}, published=${String(saved.isPublished)}). Verify answers before publishing.`,
      );
      setPreview(null);
      setQuestions([]);
      await onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save draft batch.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <StatusBadge tone="info">Multi-Format Importer & Optional AI Drafting</StatusBadge>
          <h2 className="text-lg font-medium text-ink-50">
            Import Questions or Documents into Unverified Drafts
          </h2>
          <p className="text-xs text-ink-400">
            Upload <code className="font-mono">.json</code>, <code className="font-mono">.csv</code>
            , <code className="font-mono">.xlsx</code>, <code className="font-mono">.docx</code>, or{' '}
            <code className="font-mono">.pdf</code>. Extracted items remain strictly{' '}
            <strong className="text-ink-50">unpublished drafts</strong> until verified by an admin.
          </p>
        </div>

        <label className="inline-flex h-9 items-center gap-1.5 rounded bg-brand-500 px-4 text-xs font-medium text-surface-900 hover:bg-brand-400 cursor-pointer">
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{parsing ? 'Parsing Document...' : 'Upload File for Preview'}</span>
          <input
            type="file"
            accept=".json,.csv,.xlsx,.docx,.pdf"
            disabled={parsing}
            onChange={(e) => {
              void handleFileImport(e);
            }}
            className="sr-only"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-surface-800 bg-surface-950/60 p-3.5">
        <div className="min-w-48 flex-1 space-y-1">
          <label htmlFor="ai-draft-topic" className="block text-[11px] font-medium text-ink-300">
            Optional AI Draft Topic (Never required for manual creation)
          </label>
          <input
            id="ai-draft-topic"
            type="text"
            value={aiTopic}
            onChange={(e) => {
              setAiTopic(e.target.value);
            }}
            className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50"
          />
        </div>
        <div className="w-24 space-y-1">
          <label htmlFor="ai-draft-count" className="block text-[11px] font-medium text-ink-300">
            Count
          </label>
          <input
            id="ai-draft-count"
            type="number"
            min={1}
            max={10}
            value={aiCount}
            onChange={(e) => {
              setAiCount(e.target.value);
            }}
            className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={aiLoading}
          onClick={() => {
            void handleAiGenerate();
          }}
        >
          <Sparkles className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
          {aiLoading ? 'Generating...' : 'Generate Unverified Drafts'}
        </Button>
      </div>

      {aiNotice ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-status-warning/40 bg-status-warning/10 p-3 text-xs text-ink-100"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-status-warning"
            aria-hidden="true"
          />
          <span>{aiNotice}</span>
        </div>
      ) : null}

      {error ? (
        <TransientToast
          message={error}
          tone="danger"
          onDismiss={() => {
            setError(null);
          }}
        />
      ) : null}

      {success ? (
        <TransientToast
          message={success}
          tone="success"
          onDismiss={() => {
            setSuccess(null);
          }}
        />
      ) : null}

      {preview || questions.length > 0 ? (
        <div className="space-y-4 rounded-lg border border-surface-800 bg-surface-950/60 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="imp-act-title" className="block text-xs font-medium text-ink-200">
                Draft Activity Title
              </label>
              <input
                id="imp-act-title"
                type="text"
                value={activityTitle}
                onChange={(e) => {
                  setActivityTitle(e.target.value);
                }}
                className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="imp-act-type" className="block text-xs font-medium text-ink-200">
                Target Activity Format
              </label>
              <select
                id="imp-act-type"
                value={activityType}
                onChange={(e) => {
                  setActivityType(e.target.value as ActivityType);
                }}
                className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50"
              >
                <option value="interactive_quiz">Interactive Quiz</option>
                <option value="puzzle_escape_room">Puzzle / Escape Room</option>
                <option value="document_task">Document Task</option>
                <option value="coding_activity">Coding Activity</option>
                <option value="research_case_study">Research / Case Study</option>
                <option value="presentation_project">Presentation / Project</option>
                <option value="custom_activity">Custom Activity</option>
              </select>
            </div>
          </div>

          {preview?.warnings && preview.warnings.length > 0 ? (
            <div className="space-y-1 rounded border border-status-warning/35 bg-status-warning/10 p-2.5 text-xs text-ink-100">
              {preview.warnings.map((w, idx) => (
                <p key={idx}>Warning: {w}</p>
              ))}
            </div>
          ) : null}

          {questions.length > 0 ? (
            <div className="space-y-2.5">
              <p className="text-xs font-medium text-ink-200">
                Import Preview ({questions.length} extracted item(s)) — Edit before saving:
              </p>
              {questions.map((q, idx) => (
                <div
                  key={`${q.title}-${String(idx)}`}
                  className="space-y-2 rounded border border-surface-800 bg-surface-900 p-3 text-xs"
                >
                  <div className="grid gap-2 sm:grid-cols-12">
                    <input
                      aria-label={`Draft ${String(idx + 1)} title`}
                      type="text"
                      value={q.title}
                      onChange={(e) => {
                        const copy = [...questions];
                        const item = copy[idx];
                        if (item) {
                          copy[idx] = { ...item, title: e.target.value };
                          setQuestions(copy);
                        }
                      }}
                      className="rounded border border-surface-700 bg-surface-950 px-2 py-1 text-ink-50 sm:col-span-5"
                    />
                    <select
                      aria-label={`Draft ${String(idx + 1)} type`}
                      value={q.questionType}
                      onChange={(e) => {
                        const copy = [...questions];
                        const item = copy[idx];
                        if (item) {
                          copy[idx] = {
                            ...item,
                            questionType: e.target
                              .value as ImportedQuestionDraftItem['questionType'],
                          };
                          setQuestions(copy);
                        }
                      }}
                      className="rounded border border-surface-700 bg-surface-950 px-2 py-1 font-mono text-ink-50 sm:col-span-4"
                    >
                      <option value="text">text</option>
                      <option value="numeric">numeric</option>
                      <option value="multiple_choice">multiple_choice</option>
                      <option value="multi_select">multi_select</option>
                      <option value="code_output">code_output</option>
                      <option value="code_correction">code_correction</option>
                      <option value="long_form">long_form</option>
                    </select>
                    <input
                      aria-label={`Draft ${String(idx + 1)} marks`}
                      type="number"
                      min={0}
                      value={q.maxPoints}
                      onChange={(e) => {
                        const copy = [...questions];
                        const item = copy[idx];
                        if (item) {
                          copy[idx] = { ...item, maxPoints: Number(e.target.value) || 0 };
                          setQuestions(copy);
                        }
                      }}
                      className="rounded border border-surface-700 bg-surface-950 px-2 py-1 font-mono text-ink-50 sm:col-span-3"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={q.promptMarkdown}
                    onChange={(e) => {
                      const copy = [...questions];
                      const item = copy[idx];
                      if (item) {
                        copy[idx] = { ...item, promptMarkdown: e.target.value };
                        setQuestions(copy);
                      }
                    }}
                    className="w-full rounded border border-surface-700 bg-surface-950 p-2 text-ink-200"
                  />
                  {q.warnings.length > 0 ? (
                    <p className="text-[11px] text-status-warning">{q.warnings.join(' · ')}</p>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={saving}
              onClick={() => {
                void handleConfirmSaveDraft();
              }}
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              {saving ? 'Saving Draft...' : 'Confirm & Save as Unpublished Draft'}
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
