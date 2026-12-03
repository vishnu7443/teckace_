import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Layers,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import { type SyntheticEvent, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { StatusBadge } from '@/components/feedback/StatusBadge';
import { TransientToast } from '@/components/feedback/TransientToast';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EVENT_FORMAT_CATALOG, getEventFormatDefinition } from '@/config/eventFormatCatalog';
import { APP_ROUTES } from '@/config/routes';
import {
  consumeRouteToast,
  useAdminManageableEvents,
  useDocumentTitle,
  useTransientNotice,
} from '@/hooks';
import { adminProvisionEventTemplate } from '@/services/admin';
import { adminCreateOrUpdateEvent, adminDeleteEvent } from '@/services/campus';
import { uploadProtectedFile } from '@/services/storage/storageService';
import type { EventStatus, EventType } from '@/types';
import { AdminCleanupPanel } from '../components/AdminCleanupPanel';
import { EventFormatTemplateEditor } from '../components/EventFormatTemplateEditor';
import {
  buildInitialTemplateDraft,
  type EditableTemplateDraft,
  materializeTemplateWithUploads,
  revokeDraftPreviewUrls,
} from '../utils/templateDraft';

const STATUS_FILTERS: Array<{ value: 'all' | EventStatus; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'live', label: 'Live' },
  { value: 'published', label: 'Published' },
  { value: 'paused', label: 'Paused' },
  { value: 'closed', label: 'Closed' },
  { value: 'draft', label: 'Draft' },
];

export function AdminDashboardPage() {
  useDocumentTitle('Admin Console');
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const { data, isLoading, isError, error, refetch } = useAdminManageableEvents();
  const [showCreate, setShowCreate] = useState(false);
  const [showCleanup, setShowCleanup] = useState(false);
  const [selectedFormat, setSelectedFormat] = useState<EventType>('connection_game');
  const [templateDraft, setTemplateDraft] = useState<EditableTemplateDraft>(() =>
    buildInitialTemplateDraft(getEventFormatDefinition('connection_game')),
  );
  const [customDurationMinutes, setCustomDurationMinutes] = useState<string>('');
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [minSize, setMinSize] = useState('2');
  const [maxSize, setMaxSize] = useState('4');
  const [autoSeedTemplate, setAutoSeedTemplate] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createOpenBuilder, setCreateOpenBuilder] = useState(false);
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [confirmCloseId, setConfirmCloseId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editMinSize, setEditMinSize] = useState('4');
  const [editMaxSize, setEditMaxSize] = useState('5');
  const [statusFilter, setStatusFilter] = useState<'all' | EventStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [createNotice, setCreateNotice] = useTransientNotice<string>();

  useEffect(() => {
    const queuedNotice = consumeRouteToast('admin-dashboard');
    if (queuedNotice) {
      setCreateNotice(queuedNotice);
    }
  }, [setCreateNotice]);

  const refreshAllEventQueries = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-manageable-events'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-event-overview'] }),
      queryClient.invalidateQueries({ queryKey: ['public-events'] }),
    ]);
    await refetch();
  };

  const handleQuickStatus = async (
    evt: { id: string; title: string; status: string },
    nextStatus: 'live' | 'paused' | 'closed',
  ): Promise<void> => {
    setCreateNotice(null);
    setConfirmCloseId(null);
    setConfirmDeleteId(null);
    setBusyEventId(evt.id);
    try {
      await adminCreateOrUpdateEvent({
        eventId: evt.id,
        eventData: { status: nextStatus },
      });
      setCreateNotice(
        nextStatus === 'live'
          ? `Event "${evt.title}" is now LIVE! All existing levels, challenges, teams, and scores remain intact.`
          : `Event "${evt.title}" updated to ${nextStatus.toUpperCase()}.`,
      );
      await refreshAllEventQueries();
    } catch (err) {
      setCreateNotice(err instanceof Error ? err.message : 'Unable to update event status.');
    } finally {
      setBusyEventId(null);
    }
  };

  const handleSaveQuickEdit = async (
    evtId: string,
    e: SyntheticEvent<HTMLFormElement>,
  ): Promise<void> => {
    e.preventDefault();
    setCreateNotice(null);
    setBusyEventId(evtId);
    try {
      const updated = await adminCreateOrUpdateEvent({
        eventId: evtId,
        eventData: {
          title: editTitle,
          minTeamSize: Number(editMinSize) || 4,
          maxTeamSize: Number(editMaxSize) || 5,
        },
      });
      setEditingEventId(null);
      setCreateNotice(`Saved quick edits for "${updated.title}".`);
      await refreshAllEventQueries();
    } catch (err) {
      setCreateNotice(err instanceof Error ? err.message : 'Unable to save event changes.');
    } finally {
      setBusyEventId(null);
    }
  };

  const handleDeleteEvent = async (evt: { id: string; title: string }): Promise<void> => {
    setCreateNotice(null);
    setConfirmDeleteId(null);
    setBusyEventId(evt.id);
    try {
      await adminDeleteEvent(evt.id);
      setCreateNotice(`Deleted event "${evt.title}" cleanly.`);
      await refreshAllEventQueries();
    } catch (err) {
      setCreateNotice(err instanceof Error ? err.message : 'Unable to delete event.');
    } finally {
      setBusyEventId(null);
    }
  };

  const eventsList = useMemo(() => data?.events ?? [], [data?.events]);

  const activeFormatSpec = useMemo(
    () => getEventFormatDefinition(selectedFormat),
    [selectedFormat],
  );

  const applyFormatPreset = (fmtType: EventType): void => {
    const spec = getEventFormatDefinition(fmtType);
    revokeDraftPreviewUrls(templateDraft);
    setSelectedFormat(fmtType);
    setTitle(spec.defaultTitle);
    setSlug(`${spec.defaultSlug}-${String(eventsList.length + 1)}`);
    setDescription(spec.conceptDescription);
    setMinSize(String(spec.defaultMinTeamSize));
    setMaxSize(String(spec.defaultMaxTeamSize));
    setCustomDurationMinutes(
      spec.defaultTeamDurationSeconds
        ? String(Math.round(spec.defaultTeamDurationSeconds / 60))
        : '',
    );
    setTemplateDraft(buildInitialTemplateDraft(spec));
    setAutoSeedTemplate(spec.starterLevels.length > 0 || spec.starterActivities.length > 0);
  };

  const handleCreateEvent = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setCreateNotice(null);
    setCreating(true);
    try {
      const spec = getEventFormatDefinition(selectedFormat);
      const effectiveTitle = title.trim() || spec.defaultTitle;
      const autoSlug =
        slug.trim() ||
        effectiveTitle
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
      const parsedMinutes = Number.parseInt(customDurationMinutes.trim(), 10);
      const effectiveTeamDurationSeconds =
        Number.isFinite(parsedMinutes) && parsedMinutes > 0
          ? parsedMinutes * 60
          : spec.defaultTeamDurationSeconds;
      const effectiveTimerMode =
        effectiveTeamDurationSeconds && effectiveTeamDurationSeconds > 0
          ? 'per_team_duration'
          : spec.defaultTimerMode;
      const created = await adminCreateOrUpdateEvent({
        eventData: {
          title: effectiveTitle,
          slug: autoSlug,
          description: description.trim() || spec.conceptDescription,
          eventType: spec.type,
          timerMode: effectiveTimerMode,
          teamDurationSeconds: effectiveTeamDurationSeconds,
          progressionMode: spec.defaultProgressionMode,
          minTeamSize: Number(minSize) || spec.defaultMinTeamSize,
          maxTeamSize: Number(maxSize) || spec.defaultMaxTeamSize,
          status: 'live',
          leaderboardVisibility: 'public',
        },
      });
      let seededSuffix = '';
      if (
        autoSeedTemplate &&
        (templateDraft.levels.length > 0 || templateDraft.activities.length > 0)
      ) {
        const materialized = await materializeTemplateWithUploads(
          templateDraft,
          created.id,
          uploadProtectedFile,
        );
        const seeded = await adminProvisionEventTemplate(created.id, {
          levels: materialized.levels,
          activities: materialized.activities,
        });
        const assetMsg =
          materialized.uploadedCount > 0
            ? `, ${String(materialized.uploadedCount)} uploaded image(s)`
            : '';
        seededSuffix = ` Seeded ${String(seeded.seededLevelsCount)} level(s), ${String(seeded.seededChallengesCount)} auto-eval prompt(s), and ${String(seeded.seededActivitiesCount)} activity item(s)${assetMsg}.`;
      }
      revokeDraftPreviewUrls(templateDraft);
      setTemplateDraft(buildInitialTemplateDraft(spec));
      setTitle('');
      setSlug('');
      setDescription('');
      setCustomDurationMinutes('');
      setShowCreate(false);
      setCreateNotice(
        `Created & launched live ${spec.label} "${created.title}" (${created.slug}).${seededSuffix}`,
      );
      await refreshAllEventQueries();
      if (createOpenBuilder) {
        setCreateOpenBuilder(false);
        void navigate(`/admin/events/${created.id}/builder`);
      }
    } catch (err) {
      setCreateNotice(err instanceof Error ? err.message : 'Unable to create event.');
    } finally {
      setCreating(false);
    }
  };

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return eventsList.filter((evt) => {
      if (statusFilter !== 'all' && evt.status !== statusFilter) {
        return false;
      }
      if (!q) {
        return true;
      }
      return evt.title.toLowerCase().includes(q) || evt.slug.toLowerCase().includes(q);
    });
  }, [eventsList, searchQuery, statusFilter]);

  if (isLoading) {
    return (
      <LoadingState
        label="Verifying admin authorization..."
        detail="Checking server event_admin and org_admin role assignments."
      />
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="Unable to verify admin privileges"
        message={error instanceof Error ? error.message : 'Unexpected authorization failure.'}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  if (!data?.authorized) {
    return (
      <section aria-labelledby="admin-unauth-heading" className="mx-auto max-w-2xl space-y-4">
        <Card className="space-y-4 border-status-warning/35 p-6">
          <div className="flex items-center justify-between gap-2">
            <StatusBadge tone="warning">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              ADMIN ROLE REQUIRED
            </StatusBadge>
            <Link
              to={APP_ROUTES.teamDashboard}
              className="text-xs font-medium text-brand-500 hover:text-brand-400"
            >
              Return to Team Dashboard
            </Link>
          </div>
          <h1 id="admin-unauth-heading" className="text-xl font-bold text-ink-50">
            Admin Console Access Restricted
          </h1>
          <p className="text-sm leading-relaxed text-ink-200">
            Your authenticated account does not currently hold{' '}
            <code className="rounded bg-surface-850 px-1.5 py-0.5 font-mono text-xs">
              event_admin
            </code>{' '}
            or{' '}
            <code className="rounded bg-surface-850 px-1.5 py-0.5 font-mono text-xs">
              org_admin
            </code>{' '}
            permissions on any active event. Administrative capabilities are strictly verified on
            the database server.
          </p>
        </Card>
      </section>
    );
  }

  return (
    <section aria-labelledby="admin-console-heading" className="space-y-6">
      <div className="studio-hero-wash flex flex-col gap-3 rounded-xl border border-surface-800 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <StatusBadge tone="success">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            Server-Verified Organizer
          </StatusBadge>
          <h1
            id="admin-console-heading"
            className="text-3xl font-normal tracking-[-0.025em] text-ink-50"
          >
            Admin Console & Challenge Studio
          </h1>
          <p className="text-xs text-ink-200">
            Create, launch, pause, edit, or delete competitions on the spot and manage team marks,
            equations, and grading.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={showCleanup ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => {
              setShowCleanup((p) => !p);
              if (!showCleanup) {
                setShowCreate(false);
              }
            }}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {showCleanup ? 'Close Cleanup Tools' : 'Cleanup Users & Leaderboard'}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setShowCreate((p) => !p);
              if (!showCreate) {
                setShowCleanup(false);
              }
            }}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New Event
          </Button>
        </div>
      </div>

      {createNotice ? (
        <TransientToast
          message={createNotice}
          onDismiss={() => {
            setCreateNotice(null);
          }}
        />
      ) : null}

      {showCleanup ? (
        <AdminCleanupPanel
          events={eventsList}
          onNotice={(msg) => {
            setCreateNotice(msg);
          }}
          onRefreshEvents={refreshAllEventQueries}
        />
      ) : null}

      {showCreate ? (
        <Card className="space-y-4 p-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink-50">
                1. Choose Competition Format or Challenge Concept
              </h2>
              <StatusBadge tone="info">{activeFormatSpec.evaluationSummary}</StatusBadge>
            </div>

            <div className="space-y-2.5">
              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-400">
                  Interactive CSE Events (8)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {EVENT_FORMAT_CATALOG.filter((f) => f.category === 'fun_cse').map((fmt) => (
                    <button
                      key={fmt.type}
                      type="button"
                      onClick={() => {
                        applyFormatPreset(fmt.type);
                      }}
                      className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                        selectedFormat === fmt.type
                          ? 'border-brand-500 bg-brand-500 text-surface-900'
                          : 'border-surface-700 bg-surface-900 text-ink-200 hover:border-brand-500/60'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-400">
                  Flagship Tech Simulations (5)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {EVENT_FORMAT_CATALOG.filter((f) => f.category === 'tech_simulation').map(
                    (fmt) => (
                      <button
                        key={fmt.type}
                        type="button"
                        onClick={() => {
                          applyFormatPreset(fmt.type);
                        }}
                        className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                          selectedFormat === fmt.type
                            ? 'border-brand-500 bg-brand-500 text-surface-900'
                            : 'border-surface-700 bg-surface-900 text-ink-200 hover:border-brand-500/60'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    ),
                  )}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-400">
                  Classic Formats
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {EVENT_FORMAT_CATALOG.filter((f) => f.category === 'classic').map((fmt) => (
                    <button
                      key={fmt.type}
                      type="button"
                      onClick={() => {
                        applyFormatPreset(fmt.type);
                      }}
                      className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                        selectedFormat === fmt.type
                          ? 'border-brand-500 bg-brand-500 text-surface-900'
                          : 'border-surface-700 bg-surface-900 text-ink-200 hover:border-brand-500/60'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-surface-800 bg-surface-950/60 px-3 py-2 text-xs text-ink-300">
              <strong className="text-ink-50">{activeFormatSpec.label}:</strong>{' '}
              {activeFormatSpec.tagline}
              {activeFormatSpec.defaultTeamDurationSeconds
                ? ` · Auto-Timer: ${String(Math.round(activeFormatSpec.defaultTeamDurationSeconds / 60))} min countdown`
                : ''}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              void handleCreateEvent(e);
            }}
            className="space-y-3 border-t border-surface-800 pt-3"
          >
            <div className="grid gap-3 sm:grid-cols-6">
              <input
                type="text"
                required
                placeholder="Event Title (e.g. Week 2 Algo Hunt)"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                }}
                className="rounded border border-surface-700 bg-surface-900 px-3 py-2 text-xs text-ink-50 sm:col-span-2"
              />
              <input
                type="text"
                placeholder="slug-optional"
                value={slug}
                onChange={(e) => {
                  setSlug(e.target.value);
                }}
                className="rounded border border-surface-700 bg-surface-900 px-3 py-2 font-mono text-xs text-ink-50"
              />
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={20}
                  aria-label="Min team size"
                  value={minSize}
                  onChange={(e) => {
                    setMinSize(e.target.value);
                  }}
                  className="w-16 rounded border border-surface-700 bg-surface-900 px-2 py-2 font-mono text-xs text-ink-50"
                />
                <span className="text-xs text-ink-400">to</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  aria-label="Max team size"
                  value={maxSize}
                  onChange={(e) => {
                    setMaxSize(e.target.value);
                  }}
                  className="w-16 rounded border border-surface-700 bg-surface-900 px-2 py-2 font-mono text-xs text-ink-50"
                />
              </div>
              <Button
                type="submit"
                size="sm"
                disabled={creating}
                onClick={() => {
                  setCreateOpenBuilder(false);
                }}
              >
                {creating && !createOpenBuilder ? 'Creating...' : 'Create & Launch'}
              </Button>
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                disabled={creating}
                onClick={() => {
                  setCreateOpenBuilder(true);
                }}
              >
                {creating && createOpenBuilder ? 'Opening...' : 'Create & Open Builder'}
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="text"
                aria-label="Event concept or description"
                placeholder="Concept description (auto-filled from preset or customize...)"
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                }}
                className="min-w-[240px] flex-1 rounded border border-surface-700 bg-surface-900 px-3 py-1.5 text-xs text-ink-50"
              />
              <label className="flex items-center gap-1.5 text-xs text-ink-300">
                <span>Team Timer (min):</span>
                <input
                  type="number"
                  min={0}
                  max={480}
                  placeholder="Untimed"
                  value={customDurationMinutes}
                  onChange={(e) => {
                    setCustomDurationMinutes(e.target.value);
                  }}
                  className="w-20 rounded border border-surface-700 bg-surface-900 px-2 py-1 font-mono text-xs text-ink-50"
                />
              </label>
              {templateDraft.levels.length > 0 || templateDraft.activities.length > 0 ? (
                <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-200">
                  <input
                    type="checkbox"
                    checked={autoSeedTemplate}
                    onChange={(e) => {
                      setAutoSeedTemplate(e.target.checked);
                    }}
                  />
                  Auto-seed ready-to-play rounds &amp; auto-eval keys
                </label>
              ) : null}
            </div>

            {autoSeedTemplate &&
            (templateDraft.levels.length > 0 || templateDraft.activities.length > 0) ? (
              <EventFormatTemplateEditor
                key={selectedFormat}
                formatSpec={activeFormatSpec}
                draft={templateDraft}
                onChange={setTemplateDraft}
              />
            ) : null}
          </form>
        </Card>
      ) : null}

      {eventsList.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTERS.map((f) => {
              const count =
                f.value === 'all'
                  ? eventsList.length
                  : eventsList.filter((e) => e.status === f.value).length;
              return (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => {
                    setStatusFilter(f.value);
                  }}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    statusFilter === f.value
                      ? 'bg-brand-500 text-surface-900'
                      : 'border border-surface-800 bg-surface-900 text-ink-300 hover:bg-surface-850'
                  }`}
                >
                  {f.label} ({count})
                </button>
              );
            })}
          </div>

          <div className="relative min-w-[220px]">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-400"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Filter events"
              placeholder="Search title or slug..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
              }}
              className="w-full rounded-lg border border-surface-700 bg-surface-900 py-1.5 pr-3 pl-8 text-xs text-ink-50 placeholder:text-ink-500"
            />
          </div>
        </div>
      ) : null}

      {eventsList.length === 0 ? (
        <Card className="space-y-3 p-8 text-center">
          <h2 className="text-lg font-medium text-ink-50">No Events Created Yet</h2>
          <p className="text-xs text-ink-300">
            Create and launch your first event to start building levels, activities, and student
            rosters.
          </p>
          <div>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setShowCreate(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Create First Event
            </Button>
          </div>
        </Card>
      ) : filteredEvents.length === 0 ? (
        <Card className="p-6 text-center text-xs text-ink-400">
          No events match your current filter or search query.
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredEvents.map((evt) => {
            const isBusy = busyEventId === evt.id;
            const isEditing = editingEventId === evt.id;
            const isConfirmingClose = confirmCloseId === evt.id;
            const isConfirmingDelete = confirmDeleteId === evt.id;

            return (
              <Card key={evt.id} className="flex flex-col justify-between gap-4 p-5">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs text-ink-400">{evt.slug}</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone="neutral">
                        {getEventFormatDefinition(evt.eventType).shortTag}
                      </StatusBadge>
                      <StatusBadge tone={evt.status === 'live' ? 'success' : 'info'}>
                        {evt.status.toUpperCase()}
                      </StatusBadge>
                      <StatusBadge tone="neutral">{evt.progressionMode}</StatusBadge>
                    </div>
                  </div>
                  <h2 className="text-lg font-bold text-ink-50">{evt.title}</h2>
                  <p className="text-xs text-ink-400">
                    {evt.organizationName}
                    {evt.minTeamSize !== undefined && evt.maxTeamSize !== undefined
                      ? ` · ${String(evt.minTeamSize)}–${String(evt.maxTeamSize)} students/team`
                      : ''}
                    {evt.teamCount !== undefined ? ` · ${String(evt.teamCount)} team(s)` : ''}
                  </p>
                </div>

                {isEditing ? (
                  <form
                    onSubmit={(e) => {
                      void handleSaveQuickEdit(evt.id, e);
                    }}
                    className="space-y-2 rounded-lg border border-surface-800 bg-surface-950/60 p-3 text-xs"
                  >
                    <input
                      type="text"
                      required
                      aria-label="Edit event title"
                      value={editTitle}
                      onChange={(e) => {
                        setEditTitle(e.target.value);
                      }}
                      className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-ink-400">Team size:</span>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          aria-label="Edit min team size"
                          value={editMinSize}
                          onChange={(e) => {
                            setEditMinSize(e.target.value);
                          }}
                          className="w-14 rounded border border-surface-700 bg-surface-900 px-2 py-1 font-mono text-xs text-ink-50"
                        />
                        <span className="text-ink-400">–</span>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          aria-label="Edit max team size"
                          value={editMaxSize}
                          onChange={(e) => {
                            setEditMaxSize(e.target.value);
                          }}
                          className="w-14 rounded border border-surface-700 bg-surface-900 px-2 py-1 font-mono text-xs text-ink-50"
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button type="submit" size="sm" disabled={isBusy}>
                          Save
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingEventId(null);
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  </form>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-surface-800 pt-3">
                  <div className="flex items-center gap-3 font-mono text-xs text-ink-400">
                    <span className="inline-flex items-center gap-1">
                      <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                      {evt.levelCount} level(s)
                    </span>
                    <span>· {evt.challengeCount} challenge(s)</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {evt.status !== 'live' && evt.status !== 'archived' ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => {
                          void handleQuickStatus(evt, 'live');
                        }}
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        {isBusy
                          ? 'Updating...'
                          : evt.status === 'closed'
                            ? 'Reopen & Go Live'
                            : 'Go Live'}
                      </Button>
                    ) : null}

                    {evt.status === 'live' ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={isBusy}
                          onClick={() => {
                            void handleQuickStatus(evt, 'paused');
                          }}
                        >
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                          Pause
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={isConfirmingClose ? 'danger' : 'secondary'}
                          disabled={isBusy}
                          onClick={() => {
                            if (!isConfirmingClose) {
                              setConfirmCloseId(evt.id);
                              setConfirmDeleteId(null);
                              return;
                            }
                            void handleQuickStatus(evt, 'closed');
                          }}
                        >
                          {isConfirmingClose ? 'Confirm Close?' : 'Close'}
                        </Button>
                        {isConfirmingClose ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isBusy}
                            onClick={() => {
                              setConfirmCloseId(null);
                            }}
                          >
                            Cancel Close
                          </Button>
                        ) : null}
                      </>
                    ) : null}

                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={isBusy}
                      onClick={() => {
                        setEditingEventId(isEditing ? null : evt.id);
                        setEditTitle(evt.title);
                        setEditMinSize(String(evt.minTeamSize ?? 4));
                        setEditMaxSize(String(evt.maxTeamSize ?? 5));
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </Button>

                    {isConfirmingDelete ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          disabled={isBusy}
                          onClick={() => {
                            void handleDeleteEvent(evt);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {isBusy ? 'Deleting...' : 'Confirm Delete?'}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmDeleteId(null);
                          }}
                        >
                          Cancel Delete
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        disabled={isBusy}
                        onClick={() => {
                          setConfirmDeleteId(evt.id);
                          setConfirmCloseId(null);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Delete
                      </Button>
                    )}

                    <Link
                      to={`/admin/events/${evt.id}`}
                      className="inline-flex items-center rounded border border-surface-700 bg-surface-900 px-3 py-2 text-xs font-medium text-ink-50 hover:bg-surface-850"
                    >
                      Command Center
                    </Link>
                    <Link
                      to={`/admin/events/${evt.id}/grading`}
                      className="inline-flex items-center rounded border border-surface-700 bg-surface-900 px-3 py-2 text-xs font-medium text-ink-50 hover:bg-surface-850"
                    >
                      Grading Queue
                    </Link>
                    <Link
                      to={`/admin/events/${evt.id}/scores`}
                      className="inline-flex items-center rounded border border-surface-700 bg-surface-900 px-3 py-2 text-xs font-medium text-ink-50 hover:bg-surface-850"
                    >
                      Score Ledger
                    </Link>
                    <Link
                      to={`/admin/events/${evt.id}/builder`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3.5 py-2 text-xs font-semibold text-surface-900 hover:bg-brand-400"
                    >
                      <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                      Open Builder
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
