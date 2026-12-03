import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, Edit3, Eye, EyeOff, HelpCircle, Plus } from 'lucide-react';
import { type SyntheticEvent, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { TransientToast } from '@/components/feedback/TransientToast';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { APP_ROUTES } from '@/config/routes';
import { EVENT_FORMAT_CATALOG, getEventFormatDefinition } from '@/config/eventFormatCatalog';
import { AdminActivityManager } from '@/features/admin/components/AdminActivityManager';
import { AdminImportPanel } from '@/features/admin/components/AdminImportPanel';
import { ChallengeBuilderEditor } from '@/features/admin/components/ChallengeBuilderEditor';
import {
  useAdminActivitiesWorkspace,
  useAdminBuilderWorkspace,
  useDocumentTitle,
  useTransientNotice,
} from '@/hooks';
import {
  adminProvisionEventTemplate,
  adminReorderChallenges,
  adminReorderLevels,
  adminSetChallengePublished,
  type AdminUpsertChallengeInput,
  adminUpsertChallenge,
  adminUpsertHint,
  adminUpsertLevel,
} from '@/services/admin';
import type { AdminBuilderChallenge, AdminBuilderLevel } from '@/types/challengeEngine';
import type { JsonObject } from '@/types/database';
import type { LevelCompletionRule, UnlockPolicy } from '@/types/domain';
import { cn } from '@/utils';

export function AdminBuilderPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useAdminBuilderWorkspace(eventId);
  const [studioTab, setStudioTab] = useState<'levels' | 'activities' | 'import'>('levels');
  const activitiesQuery = useAdminActivitiesWorkspace(eventId, studioTab !== 'levels');

  const [selectedLevelId, setSelectedLevelId] = useState<string | null>(null);
  const [editingLevel, setEditingLevel] = useState<AdminBuilderLevel | 'new' | null>(null);
  const [editingChallenge, setEditingChallenge] = useState<AdminBuilderChallenge | 'new' | null>(
    null,
  );
  const [actionError, setActionError] = useTransientNotice<string>();

  // Level form state
  const [lvlCode, setLvlCode] = useState('');
  const [lvlTitle, setLvlTitle] = useState('');
  const [lvlDesc, setLvlDesc] = useState('');
  const [lvlStory, setLvlStory] = useState('');
  const [lvlPolicy, setLvlPolicy] = useState<UnlockPolicy>('previous_level_completed');
  const [lvlRule, setLvlRule] = useState<LevelCompletionRule>('all_required');
  const [lvlPublished, setLvlPublished] = useState(false);

  // Quick hint form state
  const [hintTargetChgId, setHintTargetChgId] = useState<string | null>(null);
  const [hintTitle, setHintTitle] = useState('');
  const [hintPenalty, setHintPenalty] = useState('15');
  const [hintContent, setHintContent] = useState('');
  const [seedFormatType, setSeedFormatType] = useState('connection_game');
  const [seedingTemplate, setSeedingTemplate] = useState(false);

  useDocumentTitle(data ? `Builder · ${data.event.title}` : 'Escape Room Builder');

  const refreshWorkspace = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ['admin-builder-workspace'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-activities-workspace'] });
    await refetch();
    if (studioTab !== 'levels') {
      await activitiesQuery.refetch();
    }
  };

  if (isLoading) {
    return (
      <LoadingState
        label="Loading Escape Room Builder..."
        detail="Verifying server admin authorization and fetching levels/challenges."
      />
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="Builder Access Restricted or Unavailable"
        message={error instanceof Error ? error.message : 'Unable to load builder workspace.'}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  if (!data || !eventId) {
    return (
      <ErrorState title="Event not found" message="Target event workspace could not be loaded." />
    );
  }

  const activeLevel = data.levels.find((l) => l.id === selectedLevelId) ?? data.levels[0] ?? null;
  const levelChallenges = activeLevel
    ? data.challenges
        .filter((c) => c.levelId === activeLevel.id)
        .sort((a, b) => a.sortOrder - b.sortOrder)
    : [];

  const openLevelForm = (lvl: AdminBuilderLevel | 'new'): void => {
    setActionError(null);
    setEditingLevel(lvl);
    if (lvl === 'new') {
      setLvlCode(`L${String(data.levels.length + 1)}`);
      setLvlTitle('');
      setLvlDesc('');
      setLvlStory('');
      setLvlPolicy(data.levels.length === 0 ? 'immediate' : 'previous_level_completed');
      setLvlRule('all_required');
      setLvlPublished(false);
    } else {
      setLvlCode(lvl.code);
      setLvlTitle(lvl.title);
      setLvlDesc(lvl.description);
      setLvlStory(lvl.storyNarrative);
      setLvlPolicy(lvl.unlockPolicy);
      setLvlRule(lvl.completionRule);
      setLvlPublished(lvl.isPublished);
    }
  };

  const handleSaveLevel = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setActionError(null);
    try {
      await adminUpsertLevel(eventId, {
        ...(editingLevel && editingLevel !== 'new' ? { id: editingLevel.id } : {}),
        code: lvlCode.trim(),
        title: lvlTitle.trim(),
        description: lvlDesc.trim(),
        storyNarrative: lvlStory.trim(),
        unlockPolicy: lvlPolicy,
        unlockThreshold: {},
        completionRule: lvlRule,
        requiredSolveCount: lvlRule === 'min_required_count' ? 1 : null,
        levelBonusPoints: 0,
        timeLimitSeconds: null,
        isPublished: lvlPublished,
      });
      setEditingLevel(null);
      await refreshWorkspace();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not save level.');
    }
  };

  const moveLevel = async (index: number, direction: -1 | 1): Promise<void> => {
    const swapIndex = index + direction;
    if (swapIndex < 0 || swapIndex >= data.levels.length) {
      return;
    }
    const reordered = [...data.levels];
    const current = reordered[index];
    const target = reordered[swapIndex];
    if (!current || !target) {
      return;
    }
    reordered[index] = target;
    reordered[swapIndex] = current;
    try {
      await adminReorderLevels(
        eventId,
        reordered.map((l) => l.id),
      );
      await refreshWorkspace();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Reorder levels failed.');
    }
  };

  const moveChallenge = async (index: number, direction: -1 | 1): Promise<void> => {
    if (!activeLevel) {
      return;
    }
    const swapIndex = index + direction;
    if (swapIndex < 0 || swapIndex >= levelChallenges.length) {
      return;
    }
    const reordered = [...levelChallenges];
    const current = reordered[index];
    const target = reordered[swapIndex];
    if (!current || !target) {
      return;
    }
    reordered[index] = target;
    reordered[swapIndex] = current;
    try {
      await adminReorderChallenges(
        eventId,
        activeLevel.id,
        reordered.map((c) => c.id),
      );
      await refreshWorkspace();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Reorder challenges failed.');
    }
  };

  const handleSaveHint = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!hintTargetChgId) {
      return;
    }
    setActionError(null);
    try {
      await adminUpsertHint(
        eventId,
        hintTargetChgId,
        {
          title: hintTitle.trim(),
          penaltyPoints: Number.parseFloat(hintPenalty) || 0,
          unlockAfterAttempts: 0,
          unlockAfterSeconds: 0,
          isPublished: true,
        },
        hintContent,
      );
      setHintTargetChgId(null);
      setHintTitle('');
      setHintContent('');
      await refreshWorkspace();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not save hint.');
    }
  };

  return (
    <section aria-labelledby="builder-heading" className="space-y-6">
      <div className="studio-hero-wash flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-800 p-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={APP_ROUTES.adminRoot}
              className="inline-flex items-center gap-1 text-xs font-medium text-brand-500 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Admin Console
            </Link>
            <StatusBadge tone="info">{data.event.status.toUpperCase()}</StatusBadge>
            <StatusBadge tone="neutral">
              {getEventFormatDefinition(data.event.eventType).shortTag} ·{' '}
              {getEventFormatDefinition(data.event.eventType).label}
            </StatusBadge>
          </div>
          <h1 id="builder-heading" className="text-3xl font-normal tracking-[-0.025em] text-ink-50">
            Escape Room Builder · {data.event.title}
          </h1>
          <p className="text-xs text-ink-200">
            Build ordered rooms, progression rules, multi-format activities, attachments, bulk
            imports, and previews.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setStudioTab('levels');
              }}
              className={cn(
                'rounded px-3 py-1.5 text-xs font-medium cursor-pointer',
                studioTab === 'levels'
                  ? 'bg-brand-500 text-surface-900'
                  : 'border border-surface-700 bg-surface-900 text-ink-100',
              )}
            >
              Levels & Questions
            </button>
            <button
              type="button"
              onClick={() => {
                setStudioTab('activities');
              }}
              className={cn(
                'rounded px-3 py-1.5 text-xs font-medium cursor-pointer',
                studioTab === 'activities'
                  ? 'bg-brand-500 text-surface-900'
                  : 'border border-surface-700 bg-surface-900 text-ink-100',
              )}
            >
              Universal Activities Studio
            </button>
            <button
              type="button"
              onClick={() => {
                setStudioTab('import');
              }}
              className={cn(
                'rounded px-3 py-1.5 text-xs font-medium cursor-pointer',
                studioTab === 'import'
                  ? 'bg-brand-500 text-surface-900'
                  : 'border border-surface-700 bg-surface-900 text-ink-100',
              )}
            >
              Bulk Import & AI Drafts
            </button>
            <Link
              to={`/admin/events/${eventId}/grading`}
              className="ml-auto rounded border border-surface-700 bg-surface-900 px-3 py-1.5 text-xs font-medium text-ink-100 hover:border-brand-500"
            >
              Grading Queue
            </Link>
            <Link
              to={`/admin/events/${eventId}/scores`}
              className="rounded border border-surface-700 bg-surface-900 px-3 py-1.5 text-xs font-medium text-ink-100 hover:border-brand-500"
            >
              Score Ledger
            </Link>
          </div>
        </div>
      </div>

      {actionError ? (
        <TransientToast
          message={actionError}
          tone="danger"
          onDismiss={() => {
            setActionError(null);
          }}
        />
      ) : null}

      {studioTab === 'activities' ? (
        activitiesQuery.isLoading ? (
          <LoadingState label="Loading activities studio..." />
        ) : activitiesQuery.data ? (
          <AdminActivityManager
            eventId={eventId}
            workspace={activitiesQuery.data}
            onRefresh={refreshWorkspace}
          />
        ) : (
          <ErrorState
            title="Unable to load activities workspace"
            message={
              activitiesQuery.error instanceof Error
                ? activitiesQuery.error.message
                : 'Failed to load activities.'
            }
            onRetry={() => {
              void activitiesQuery.refetch();
            }}
          />
        )
      ) : studioTab === 'import' ? (
        <AdminImportPanel eventId={eventId} onImported={refreshWorkspace} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Level List Column */}
          <aside className="space-y-4 lg:col-span-4">
            <Card className="space-y-3 p-4">
              <div className="flex items-center justify-between border-b border-surface-800 pb-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-200">
                  Levels ({data.levels.length})
                </h2>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    openLevelForm('new');
                  }}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Level
                </Button>
              </div>

              {data.levels.length === 0 ? (
                <div className="space-y-2.5 text-xs text-ink-400">
                  <p>No levels configured for this event yet.</p>
                  <div className="space-y-2 rounded-lg border border-surface-800 bg-surface-950/60 p-3">
                    <label
                      htmlFor="builder-preset-select"
                      className="block font-medium text-ink-200"
                    >
                      Quick-Seed Preset Rounds &amp; Auto-Eval
                    </label>
                    <select
                      id="builder-preset-select"
                      value={seedFormatType}
                      onChange={(e) => {
                        setSeedFormatType(e.target.value);
                      }}
                      className="w-full rounded border border-surface-700 bg-surface-900 px-2 py-1.5 text-xs text-ink-50"
                    >
                      {EVENT_FORMAT_CATALOG.filter(
                        (f) => f.starterLevels.length > 0 || f.starterActivities.length > 0,
                      ).map((fmt) => (
                        <option key={fmt.type} value={fmt.type}>
                          {fmt.label}
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={seedingTemplate}
                      onClick={() => {
                        void (async () => {
                          setActionError(null);
                          setSeedingTemplate(true);
                          try {
                            const spec = getEventFormatDefinition(seedFormatType);
                            await adminProvisionEventTemplate(eventId, {
                              levels: spec.starterLevels as unknown as Array<
                                Record<string, unknown>
                              >,
                              activities: spec.starterActivities as unknown as Array<
                                Record<string, unknown>
                              >,
                            });
                            await refreshWorkspace();
                          } catch (err) {
                            setActionError(
                              err instanceof Error ? err.message : 'Unable to seed template.',
                            );
                          } finally {
                            setSeedingTemplate(false);
                          }
                        })();
                      }}
                    >
                      {seedingTemplate ? 'Seeding Preset...' : 'Seed Ready Rounds'}
                    </Button>
                  </div>
                </div>
              ) : (
                <ul className="space-y-2">
                  {data.levels.map((lvl, index) => {
                    const selected = lvl.id === activeLevel?.id;
                    return (
                      <li
                        key={lvl.id}
                        className={cn(
                          'rounded-lg border p-3',
                          selected
                            ? 'border-brand-500 bg-brand-500/8'
                            : 'border-surface-800 bg-surface-950/50',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedLevelId(lvl.id);
                              setEditingChallenge(null);
                            }}
                            className="text-left cursor-pointer"
                          >
                            <p className="font-mono text-[11px] text-ink-400">
                              #{lvl.sortOrder} · {lvl.code}
                            </p>
                            <p className="text-sm font-semibold text-ink-50">{lvl.title}</p>
                            <p className="text-[11px] text-ink-400">{lvl.unlockPolicy}</p>
                          </button>

                          <div className="flex items-center gap-1">
                            <StatusBadge tone={lvl.isPublished ? 'success' : 'neutral'}>
                              {lvl.isPublished ? 'Live' : 'Draft'}
                            </StatusBadge>
                          </div>
                        </div>

                        <div className="mt-2.5 flex items-center justify-end gap-1 border-t border-surface-800/70 pt-2">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => {
                              void moveLevel(index, -1);
                            }}
                            aria-label={`Move ${lvl.title} up`}
                            className="rounded p-1 text-ink-400 hover:bg-surface-850 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={index === data.levels.length - 1}
                            onClick={() => {
                              void moveLevel(index, 1);
                            }}
                            aria-label={`Move ${lvl.title} down`}
                            className="rounded p-1 text-ink-400 hover:bg-surface-850 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              openLevelForm(lvl);
                            }}
                            aria-label={`Edit ${lvl.title}`}
                            className="rounded p-1 text-brand-500 hover:bg-surface-850 cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            {editingLevel ? (
              <Card className="space-y-3 p-4">
                <h3 className="text-sm font-bold text-ink-50">
                  {editingLevel === 'new' ? 'Create Level' : `Edit ${editingLevel.code}`}
                </h3>
                <form
                  onSubmit={(e) => {
                    void handleSaveLevel(e);
                  }}
                  className="space-y-3 text-xs"
                >
                  <div className="grid grid-cols-3 gap-2">
                    <label className="space-y-1">
                      <span className="font-semibold text-ink-200">Code</span>
                      <input
                        type="text"
                        required
                        value={lvlCode}
                        onChange={(e) => {
                          setLvlCode(e.target.value);
                        }}
                        className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono"
                      />
                    </label>
                    <label className="col-span-2 space-y-1">
                      <span className="font-semibold text-ink-200">Title</span>
                      <input
                        type="text"
                        required
                        value={lvlTitle}
                        onChange={(e) => {
                          setLvlTitle(e.target.value);
                        }}
                        className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="font-semibold text-ink-200">Description</span>
                    <input
                      type="text"
                      value={lvlDesc}
                      onChange={(e) => {
                        setLvlDesc(e.target.value);
                      }}
                      className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="font-semibold text-ink-200">Unlock Policy</span>
                    <select
                      value={lvlPolicy}
                      onChange={(e) => {
                        setLvlPolicy(e.target.value as UnlockPolicy);
                      }}
                      className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5"
                    >
                      <option value="immediate">Immediate</option>
                      <option value="previous_level_completed">Previous Level Completed</option>
                      <option value="previous_level_min_solves">Previous Level Min Solves</option>
                      <option value="min_event_score">Min Event Score</option>
                      <option value="scheduled_time">Scheduled Time</option>
                      <option value="manual_only">Manual Admin Override Only</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="font-semibold text-ink-200">Completion Rule</span>
                    <select
                      value={lvlRule}
                      onChange={(e) => {
                        setLvlRule(e.target.value as LevelCompletionRule);
                      }}
                      className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5"
                    >
                      <option value="all_required">All Required Challenges</option>
                      <option value="all_challenges">All Published Challenges</option>
                      <option value="min_required_count">Minimum Solve Count</option>
                    </select>
                  </label>

                  <label className="inline-flex items-center gap-2 text-ink-200">
                    <input
                      type="checkbox"
                      checked={lvlPublished}
                      onChange={(e) => {
                        setLvlPublished(e.target.checked);
                      }}
                    />
                    Published
                  </label>

                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingLevel(null);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" size="sm">
                      Save Level
                    </Button>
                  </div>
                </form>
              </Card>
            ) : null}
          </aside>

          {/* Level Challenges & Challenge Builder Column */}
          <div className="space-y-4 lg:col-span-8">
            {!activeLevel ? (
              <Card className="p-8 text-center text-xs text-ink-400">
                Create or select a level on the left to manage challenges.
              </Card>
            ) : (
              <>
                <Card className="space-y-4 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-800 pb-3">
                    <div>
                      <p className="font-mono text-xs text-ink-400">
                        LEVEL {activeLevel.sortOrder} · {activeLevel.code}
                      </p>
                      <h2 className="text-lg font-bold text-ink-50">{activeLevel.title}</h2>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => {
                        setEditingChallenge('new');
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      New Challenge
                    </Button>
                  </div>

                  {levelChallenges.length === 0 ? (
                    <p className="text-xs text-ink-400">No challenges inside this level yet.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {levelChallenges.map((chg, idx) => (
                        <li
                          key={chg.id}
                          className="rounded-lg border border-surface-800 bg-surface-950/40 p-3.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-ink-400">#{chg.sortOrder}</span>
                                <span className="text-sm font-semibold text-ink-50">
                                  {chg.title}
                                </span>
                                <StatusBadge tone="info">{chg.questionType}</StatusBadge>
                                <StatusBadge tone={chg.isPublished ? 'success' : 'neutral'}>
                                  {chg.isPublished ? 'Published' : 'Draft'}
                                </StatusBadge>
                              </div>
                              <p className="font-mono text-[11px] text-ink-400">
                                {chg.maxPoints} pts · Hints: {chg.hints.length}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => {
                                  void moveChallenge(idx, -1);
                                }}
                                aria-label={`Move ${chg.title} up`}
                                className="rounded p-1.5 text-ink-400 hover:bg-surface-850 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === levelChallenges.length - 1}
                                onClick={() => {
                                  void moveChallenge(idx, 1);
                                }}
                                aria-label={`Move ${chg.title} down`}
                                className="rounded p-1.5 text-ink-400 hover:bg-surface-850 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  void (async () => {
                                    await adminSetChallengePublished(
                                      eventId,
                                      chg.id,
                                      !chg.isPublished,
                                    );
                                    await refreshWorkspace();
                                  })();
                                }}
                              >
                                {chg.isPublished ? (
                                  <>
                                    <EyeOff className="h-3 w-3" aria-hidden="true" />
                                    Unpublish
                                  </>
                                ) : (
                                  <>
                                    <Eye className="h-3 w-3" aria-hidden="true" />
                                    Publish
                                  </>
                                )}
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setHintTargetChgId(chg.id);
                                }}
                              >
                                <HelpCircle className="h-3 w-3" aria-hidden="true" />
                                Add Hint
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setEditingChallenge(chg);
                                }}
                              >
                                <Edit3 className="h-3 w-3" aria-hidden="true" />
                                Edit / Preview
                              </Button>
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                {hintTargetChgId ? (
                  <Card className="space-y-3 p-4">
                    <h3 className="text-sm font-bold text-ink-50">Add Hint to Challenge</h3>
                    <form
                      onSubmit={(e) => {
                        void handleSaveHint(e);
                      }}
                      className="space-y-3 text-xs"
                    >
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1">
                          <span className="font-semibold text-ink-200">Hint Title</span>
                          <input
                            type="text"
                            required
                            value={hintTitle}
                            onChange={(e) => {
                              setHintTitle(e.target.value);
                            }}
                            className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold text-ink-200">Penalty Points</span>
                          <input
                            type="number"
                            min={0}
                            value={hintPenalty}
                            onChange={(e) => {
                              setHintPenalty(e.target.value);
                            }}
                            className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono"
                          />
                        </label>
                      </div>
                      <label className="block space-y-1">
                        <span className="font-semibold text-ink-200">Hint Markdown Body</span>
                        <textarea
                          rows={3}
                          required
                          value={hintContent}
                          onChange={(e) => {
                            setHintContent(e.target.value);
                          }}
                          className="w-full rounded border border-surface-700 bg-surface-900 p-2.5"
                        />
                      </label>
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setHintTargetChgId(null);
                          }}
                        >
                          Cancel
                        </Button>
                        <Button type="submit" size="sm">
                          Save Hint
                        </Button>
                      </div>
                    </form>
                  </Card>
                ) : null}

                {editingChallenge ? (
                  <ChallengeBuilderEditor
                    key={editingChallenge === 'new' ? 'new-challenge' : editingChallenge.id}
                    eventId={eventId}
                    levelId={activeLevel.id}
                    initialChallenge={editingChallenge === 'new' ? null : editingChallenge}
                    onCancel={() => {
                      setEditingChallenge(null);
                    }}
                    onSave={async (meta: AdminUpsertChallengeInput, answerConfig: JsonObject) => {
                      await adminUpsertChallenge(eventId, activeLevel.id, meta, answerConfig);
                      setEditingChallenge(null);
                      await refreshWorkspace();
                    }}
                  />
                ) : null}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
