import { Edit3, Eye, EyeOff, Plus, Save } from 'lucide-react';
import { type SyntheticEvent, useState } from 'react';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { TransientToast } from '@/components/feedback/TransientToast';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ACTIVITY_RENDERER_REGISTRY, FileUploadZone } from '@/features/activity-engine';
import { useTransientNotice } from '@/hooks';
import { adminSetActivityPublished, adminUpsertActivity } from '@/services/activity';
import type {
  AdminActivitiesWorkspaceResponse,
  AdminActivityRecord,
  StoredFileMeta,
} from '@/types/activityEngine';
import type { ActivityType, EvaluationMode } from '@/types/domain';

export function AdminActivityManager({
  eventId,
  workspace,
  onRefresh,
}: {
  eventId: string;
  workspace: AdminActivitiesWorkspaceResponse;
  onRefresh: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<AdminActivityRecord | 'new' | null>(null);
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [activityType, setActivityType] = useState<ActivityType>('document_task');
  const [availabilityMode, setAvailabilityMode] = useState('always_open');
  const [evalMode, setEvalMode] = useState<EvaluationMode>('manual');
  const [maxScore, setMaxScore] = useState('100');
  const [allowResubmission, setAllowResubmission] = useState(true);
  const [linkedLevelId, setLinkedLevelId] = useState('');
  const [allowedExtsCsv, setAllowedExtsCsv] = useState('pdf, docx, zip');
  const [maxFileSizeMb, setMaxFileSizeMb] = useState('15');
  const [allowFileUpload, setAllowFileUpload] = useState(true);
  const [allowExternalLinks, setAllowExternalLinks] = useState(true);
  const [fixedExpectedAnswer, setFixedExpectedAnswer] = useState('');
  const [isPublished, setIsPublished] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useTransientNotice<string>();

  const [assetActivityId, setAssetActivityId] = useState<string | null>(
    workspace.activities[0]?.id ?? null,
  );
  const [uploadedAssets, setUploadedAssets] = useState<Array<StoredFileMeta>>(workspace.taskAssets);

  const openEditor = (act: AdminActivityRecord | 'new'): void => {
    setError(null);
    setEditing(act);
    if (act === 'new') {
      setCode(`ACT-${String(workspace.activities.length + 1).padStart(2, '0')}`);
      setTitle('');
      setDescription('');
      setInstructions('');
      setActivityType('document_task');
      setAvailabilityMode('always_open');
      setEvalMode('manual');
      setMaxScore('100');
      setAllowResubmission(true);
      setLinkedLevelId('');
      setAllowedExtsCsv('pdf, docx, pptx, zip, txt, md');
      setMaxFileSizeMb('15');
      setAllowFileUpload(true);
      setAllowExternalLinks(true);
      setFixedExpectedAnswer('');
      setIsPublished(false);
      return;
    }

    setCode(act.code);
    setTitle(act.title);
    setDescription(act.description);
    setInstructions(act.instructionsMarkdown);
    setActivityType(act.activityType);
    setAvailabilityMode(act.availabilityMode);
    setEvalMode(act.evaluationMode);
    setMaxScore(String(act.maxScore));
    setAllowResubmission(act.allowResubmission);
    setLinkedLevelId(act.linkedLevelId ?? '');
    setAllowedExtsCsv((act.submissionConfig.allowedFileExtensions ?? []).join(', '));
    setMaxFileSizeMb(String(act.submissionConfig.maxFileSizeMb ?? 25));
    setAllowFileUpload(act.submissionConfig.allowFileUpload !== false);
    setAllowExternalLinks(Boolean(act.submissionConfig.allowExternalLinks));
    const existingExp = act.evaluationConfig.expectedAnswer ?? act.evaluationConfig.expectedCode;
    setFixedExpectedAnswer(typeof existingExp === 'string' ? existingExp : '');
    setIsPublished(act.isPublished);
  };

  const handleSave = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const exts = allowedExtsCsv
        .split(',')
        .map((x) => x.trim().replace(/^\./, '').toLowerCase())
        .filter(Boolean);

      await adminUpsertActivity(eventId, {
        id: editing && editing !== 'new' ? editing.id : undefined,
        code,
        title,
        description,
        instructionsMarkdown: instructions,
        activityType,
        availabilityMode,
        evaluationMode: evalMode,
        maxScore: Number(maxScore) || 0,
        allowResubmission,
        linkedLevelId: linkedLevelId || null,
        isPublished,
        submissionConfig: {
          ...(editing && editing !== 'new' ? editing.submissionConfig : {}),
          allowTextResponse:
            editing && editing !== 'new' && editing.submissionConfig.allowTextResponse !== undefined
              ? editing.submissionConfig.allowTextResponse
              : true,
          allowCodeEditor: activityType === 'coding_activity',
          allowedLanguages:
            activityType === 'coding_activity'
              ? ['python', 'typescript', 'cpp', 'java']
              : undefined,
          allowFileUpload,
          allowExternalLinks,
          allowedFileExtensions: exts.length > 0 ? exts : undefined,
          maxFileSizeMb: Number(maxFileSizeMb) || 25,
        },
        evaluationConfig:
          evalMode === 'auto' && fixedExpectedAnswer.trim()
            ? {
                ...(editing && editing !== 'new' ? editing.evaluationConfig : {}),
                expectedAnswer: fixedExpectedAnswer.trim(),
                trimWhitespace: true,
              }
            : editing && editing !== 'new'
              ? editing.evaluationConfig
              : {},
        rubricConfig: editing && editing !== 'new' ? editing.rubricConfig : [],
      });
      setEditing(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save activity.');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublish = async (act: AdminActivityRecord): Promise<void> => {
    setError(null);
    try {
      await adminSetActivityPublished(eventId, act.id, !act.isPublished);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle publication status.');
    }
  };

  const selectedAssets = uploadedAssets.filter(
    (a) => !assetActivityId || a.activityId === assetActivityId,
  );

  return (
    <div className="space-y-6">
      <Card className="space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-medium text-ink-50">
              Configured Event Activities ({workspace.activities.length})
            </h2>
            <p className="text-xs text-ink-400">
              Mix quizzes, escape rooms, coding tasks, documents, research case studies, and project
              pitches dynamically.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              openEditor('new');
            }}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New Activity
          </Button>
        </div>

        {error ? (
          <TransientToast
            message={error}
            tone="danger"
            onDismiss={() => {
              setError(null);
            }}
          />
        ) : null}

        <div className="space-y-2.5">
          {workspace.activities.map((act) => {
            const reg = ACTIVITY_RENDERER_REGISTRY[act.activityType];
            return (
              <div
                key={act.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-surface-800 bg-surface-950/60 p-3.5 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-ink-400">{act.code}</span>
                    <span className="font-medium text-ink-50">{act.title}</span>
                    <StatusBadge tone="neutral">{reg.shortTag}</StatusBadge>
                    <StatusBadge tone={act.isPublished ? 'success' : 'warning'}>
                      {act.isPublished ? 'Published' : 'Draft'}
                    </StatusBadge>
                  </div>
                  <p className="font-mono text-[11px] text-ink-400">
                    Max {act.maxScore} pts · Eval {act.evaluationMode} · {act.submissionCount}{' '}
                    submission(s)
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      void handleTogglePublish(act);
                    }}
                  >
                    {act.isPublished ? (
                      <>
                        <EyeOff className="h-3 w-3" aria-hidden="true" /> Unpublish
                      </>
                    ) : (
                      <>
                        <Eye className="h-3 w-3" aria-hidden="true" /> Publish
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      openEditor(act);
                    }}
                  >
                    <Edit3 className="h-3 w-3" aria-hidden="true" />
                    Edit
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {editing ? (
        <Card className="p-6">
          <form
            onSubmit={(e) => {
              void handleSave(e);
            }}
            className="space-y-4"
          >
            <h3 className="text-base font-medium text-ink-50">
              {editing === 'new' ? 'Create Activity' : `Edit ${editing.title}`}
            </h3>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="act-code" className="block text-xs text-ink-300">
                  Code
                </label>
                <input
                  id="act-code"
                  required
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                  }}
                  className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="act-title" className="block text-xs text-ink-300">
                  Activity Name
                </label>
                <input
                  id="act-title"
                  required
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                  }}
                  className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <label htmlFor="act-type" className="block text-xs text-ink-300">
                  Format
                </label>
                <select
                  id="act-type"
                  value={activityType}
                  onChange={(e) => {
                    setActivityType(e.target.value as ActivityType);
                  }}
                  className="w-full rounded border border-surface-700 bg-surface-900 px-2 py-1.5 text-xs text-ink-50"
                >
                  {Object.values(ACTIVITY_RENDERER_REGISTRY).map((entry) => (
                    <option key={entry.type} value={entry.type}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="act-eval" className="block text-xs text-ink-300">
                  Evaluation Mode
                </label>
                <select
                  id="act-eval"
                  value={evalMode}
                  onChange={(e) => {
                    setEvalMode(e.target.value as EvaluationMode);
                  }}
                  className="w-full rounded border border-surface-700 bg-surface-900 px-2 py-1.5 text-xs text-ink-50"
                >
                  <option value="auto">Automatic</option>
                  <option value="manual">Manual</option>
                  <option value="hybrid">Hybrid</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="act-avail" className="block text-xs text-ink-300">
                  Availability
                </label>
                <select
                  id="act-avail"
                  value={availabilityMode}
                  onChange={(e) => {
                    setAvailabilityMode(e.target.value);
                  }}
                  className="w-full rounded border border-surface-700 bg-surface-900 px-2 py-1.5 text-xs text-ink-50"
                >
                  <option value="always_open">Always Open (While Live)</option>
                  <option value="scheduled">Scheduled Window</option>
                  <option value="locked">Locked</option>
                  <option value="closed">Closed</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="act-max" className="block text-xs text-ink-300">
                  Max Score
                </label>
                <input
                  id="act-max"
                  type="number"
                  min={0}
                  value={maxScore}
                  onChange={(e) => {
                    setMaxScore(e.target.value);
                  }}
                  className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="act-desc" className="block text-xs text-ink-300">
                Description
              </label>
              <input
                id="act-desc"
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                }}
                className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="act-inst" className="block text-xs text-ink-300">
                Participant Instructions (Markdown/Text)
              </label>
              <textarea
                id="act-inst"
                rows={4}
                value={instructions}
                onChange={(e) => {
                  setInstructions(e.target.value);
                }}
                className="w-full rounded border border-surface-700 bg-surface-900 p-2.5 text-xs text-ink-50"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="act-exts" className="block text-xs text-ink-300">
                  Allowed File Extensions (CSV)
                </label>
                <input
                  id="act-exts"
                  value={allowedExtsCsv}
                  onChange={(e) => {
                    setAllowedExtsCsv(e.target.value);
                  }}
                  className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="act-fsize" className="block text-xs text-ink-300">
                  Max File Size (MB)
                </label>
                <input
                  id="act-fsize"
                  type="number"
                  min={1}
                  max={25}
                  value={maxFileSizeMb}
                  onChange={(e) => {
                    setMaxFileSizeMb(e.target.value);
                  }}
                  className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="act-level" className="block text-xs text-ink-300">
                  Linked Level (Optional)
                </label>
                <select
                  id="act-level"
                  value={linkedLevelId}
                  onChange={(e) => {
                    setLinkedLevelId(e.target.value);
                  }}
                  className="w-full rounded border border-surface-700 bg-surface-900 px-2 py-1.5 text-xs text-ink-50"
                >
                  <option value="">None (Standalone Task)</option>
                  {workspace.levels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} — {l.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {evalMode === 'auto' ? (
              <div className="space-y-1">
                <label htmlFor="act-fixed-ans" className="block text-xs text-ink-300">
                  Fixed Expected Answer / Output (Auto-Evaluated &amp; Released on Spot)
                </label>
                <input
                  id="act-fixed-ans"
                  value={fixedExpectedAnswer}
                  onChange={(e) => {
                    setFixedExpectedAnswer(e.target.value);
                  }}
                  placeholder="Optional exact expected answer / code output (leave blank if using linked level or imported questions)"
                  className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
                />
              </div>
            ) : null}

            <div className="flex flex-wrap gap-4 text-xs text-ink-200">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={allowFileUpload}
                  onChange={(e) => {
                    setAllowFileUpload(e.target.checked);
                  }}
                />
                Allow file upload
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={allowExternalLinks}
                  onChange={(e) => {
                    setAllowExternalLinks(e.target.checked);
                  }}
                />
                Allow HTTPS links
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={allowResubmission}
                  onChange={(e) => {
                    setAllowResubmission(e.target.checked);
                  }}
                />
                Allow resubmissions
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => {
                    setIsPublished(e.target.checked);
                  }}
                />
                Published
              </label>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setEditing(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                {saving ? 'Saving...' : 'Save Activity'}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card className="space-y-3 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-medium text-ink-50">
              Organizer Task Files (`event_task_assets`)
            </h3>
            <p className="text-xs text-ink-400">
              Upload starter code, PDF briefs, DOCX templates, or datasets for teams to download via
              signed URLs.
            </p>
          </div>
          <select
            aria-label="Select activity for task asset"
            value={assetActivityId ?? ''}
            onChange={(e) => {
              setAssetActivityId(e.target.value || null);
            }}
            className="rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50"
          >
            {workspace.activities.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} — {a.title}
              </option>
            ))}
          </select>
        </div>

        <FileUploadZone
          bucketKind="event_task_assets"
          eventId={eventId}
          activityId={assetActivityId}
          files={selectedAssets}
          onFilesChange={(next) => {
            setUploadedAssets(next);
            void onRefresh();
          }}
          label="Upload Task Document / Template / Reference"
        />
      </Card>
    </div>
  );
}
