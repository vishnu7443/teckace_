import { ChevronDown, ChevronUp, KeyRound, PlusCircle, Users, X } from 'lucide-react';
import { type SyntheticEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { APP_ROUTES } from '@/config/routes';
import { useCreateTeamMutation, useJoinTeamByCodeMutation } from '@/hooks';
import type { CreateTeamResult, JoinTeamResult, PublicEventSummary } from '@/types/campus';

interface TeamEnrollmentPanelProps {
  title: string;
  subtitle: string;
  headingLevel?: 1 | 2;
  headingId?: string;
  openEvents: Array<PublicEventSummary>;
  openEventsLoading?: boolean;
  fixedEventSlug?: string;
  fixedEventId?: string | null;
  onLeaderToggleOpen?: () => void;
  onJoined: (result: JoinTeamResult) => Promise<void> | void;
  onCreated: (result: CreateTeamResult) => Promise<void> | void;
  onClose?: () => void;
}

export function TeamEnrollmentPanel({
  title,
  subtitle,
  headingLevel = 2,
  headingId,
  openEvents,
  openEventsLoading = false,
  fixedEventSlug,
  fixedEventId = null,
  onLeaderToggleOpen,
  onJoined,
  onCreated,
  onClose,
}: TeamEnrollmentPanelProps) {
  const joinByCodeMutation = useJoinTeamByCodeMutation();
  const createTeamMutation = useCreateTeamMutation();

  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [showLeaderCreate, setShowLeaderCreate] = useState(false);
  const [leaderEventSlug, setLeaderEventSlug] = useState('');
  const [leaderTeamName, setLeaderTeamName] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const selectableEvents = openEvents.filter(
    (evt) => (evt.status === 'published' || evt.status === 'live') && !evt.myTeamId,
  );
  const effectiveLeaderSlug =
    fixedEventSlug ??
    (leaderEventSlug !== '' && selectableEvents.some((e) => e.slug === leaderEventSlug)
      ? leaderEventSlug
      : (selectableEvents[0]?.slug ?? ''));

  const handleJoinSubmit = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setErrorMessage(null);
    try {
      const result = await joinByCodeMutation.mutateAsync({
        joinCode: joinCodeInput,
        eventId: fixedEventId ?? null,
      });
      setJoinCodeInput('');
      await onJoined(result);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to join with that team code.');
    }
  };

  const handleCreateSubmit = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!effectiveLeaderSlug) {
      setErrorMessage('No open event selected to create a team.');
      return;
    }
    setErrorMessage(null);
    try {
      const result = await createTeamMutation.mutateAsync({
        eventSlug: effectiveLeaderSlug,
        teamName: leaderTeamName,
      });
      setLeaderTeamName('');
      setShowLeaderCreate(false);
      await onCreated(result);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to create team.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          {headingLevel === 1 ? (
            <h1 id={headingId} className="text-2xl font-medium text-ink-50">
              {title}
            </h1>
          ) : (
            <h2 id={headingId} className="text-xl font-medium text-ink-50">
              {title}
            </h2>
          )}
          <p className="text-xs text-ink-300">{subtitle}</p>
        </div>
        {onClose ? (
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Close
          </Button>
        ) : null}
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-lg border border-status-danger/40 bg-status-danger/10 p-3 text-xs text-status-danger"
        >
          {errorMessage}
        </div>
      ) : null}

      <form
        onSubmit={(e) => {
          void handleJoinSubmit(e);
        }}
        className="space-y-3 rounded-lg border border-brand-500/30 bg-surface-950/60 p-4"
      >
        <div className="flex items-center gap-2 text-xs font-medium text-brand-500">
          <KeyRound className="h-4 w-4" aria-hidden="true" />
          <span>Join Existing Team with Leader Code</span>
        </div>
        <div>
          <label htmlFor="enrollment-join-code-input" className="block text-xs text-ink-300">
            Team Join Code
          </label>
          <input
            id="enrollment-join-code-input"
            type="text"
            required
            value={joinCodeInput}
            onChange={(e) => {
              setJoinCodeInput(e.target.value.toUpperCase());
            }}
            placeholder="e.g. A7K9M2P4"
            className="mt-1 w-full rounded border border-surface-700 bg-surface-900 px-3 py-2.5 font-mono text-base tracking-widest text-ink-50 uppercase"
          />
        </div>
        <Button type="submit" disabled={joinByCodeMutation.isPending} className="w-full">
          {joinByCodeMutation.isPending ? 'Joining Team...' : 'Join Team with Code'}
        </Button>
      </form>

      <div className="border-t border-surface-800 pt-4">
        <button
          type="button"
          aria-expanded={showLeaderCreate}
          onClick={() => {
            const next = !showLeaderCreate;
            setShowLeaderCreate(next);
            setErrorMessage(null);
            if (next) {
              onLeaderToggleOpen?.();
            }
          }}
          className="flex w-full cursor-pointer items-center justify-between rounded border border-surface-800 bg-surface-900/70 px-3.5 py-2.5 text-left text-xs font-medium text-ink-200 hover:bg-surface-850"
        >
          <span className="flex items-center gap-2">
            <PlusCircle className="h-4 w-4 text-accent-400" aria-hidden="true" />
            Team Leader Only: Create a new team &amp; get shareable code
          </span>
          {showLeaderCreate ? (
            <ChevronUp className="h-4 w-4 text-ink-400" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-ink-400" aria-hidden="true" />
          )}
        </button>

        {showLeaderCreate ? (
          <div className="mt-3 space-y-3 rounded-lg border border-surface-800 bg-surface-950/60 p-4">
            {openEventsLoading ? (
              <p className="text-xs text-ink-400">Loading open campus events...</p>
            ) : !fixedEventSlug && selectableEvents.length === 0 ? (
              <div className="space-y-2 text-xs text-ink-300">
                <p>
                  No new open events are waiting for team registration right now. Check the Events
                  Directory or wait for an organizer to publish the next event.
                </p>
                <Link
                  to={APP_ROUTES.eventsDirectory}
                  className="inline-flex items-center font-medium text-brand-500 hover:text-brand-400"
                >
                  Browse Events →
                </Link>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  void handleCreateSubmit(e);
                }}
                className="space-y-3"
              >
                {!fixedEventSlug ? (
                  <div>
                    <label htmlFor="enrollment-leader-event" className="block text-xs text-ink-300">
                      Event
                    </label>
                    <select
                      id="enrollment-leader-event"
                      value={effectiveLeaderSlug}
                      onChange={(e) => {
                        setLeaderEventSlug(e.target.value);
                      }}
                      className="mt-1 w-full rounded border border-surface-700 bg-surface-900 px-3 py-2 text-xs text-ink-50"
                    >
                      {selectableEvents.map((evt) => (
                        <option key={evt.id} value={evt.slug}>
                          {evt.title} ({evt.status.toUpperCase()} · {evt.minTeamSize}–
                          {evt.maxTeamSize} members)
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <div>
                  <label htmlFor="enrollment-leader-team" className="block text-xs text-ink-300">
                    New Team Name
                  </label>
                  <input
                    id="enrollment-leader-team"
                    type="text"
                    required
                    value={leaderTeamName}
                    onChange={(e) => {
                      setLeaderTeamName(e.target.value);
                    }}
                    placeholder="e.g. SRIT Cyber Spartans"
                    className="mt-1 w-full rounded border border-surface-700 bg-surface-900 px-3 py-2 text-sm text-ink-50"
                  />
                </div>

                <Button
                  type="submit"
                  variant="secondary"
                  disabled={createTeamMutation.isPending}
                  className="w-full"
                >
                  <Users className="h-4 w-4" aria-hidden="true" />
                  {createTeamMutation.isPending
                    ? 'Creating Team...'
                    : 'Create Team & Generate Share Code'}
                </Button>
              </form>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
