import type {
  AnnouncementAudience,
  AnnouncementSeverity,
  EventStatus,
  EventType,
  SubmissionEvalStatus,
  TeamMemberRole,
  TeamStatus,
  TimerMode,
} from './domain';

export type PortalResolutionStatus =
  'eligible' | 'no_team_membership' | 'unauthorized_event' | 'team_disabled' | 'event_unavailable';

export interface PortalUserProfile {
  userId: string;
  displayName: string;
  email: string | null;
}

export interface TeamRegistrationSummary {
  eventId: string;
  eventSlug: string;
  eventTitle: string;
  eventStatus: EventStatus;
  organizationName: string;
  teamId: string;
  teamName: string;
  teamStatus: TeamStatus;
  memberRole: TeamMemberRole;
}

export interface TeamAnnouncementItem {
  id: string;
  title: string;
  bodyMarkdown: string;
  severity: AnnouncementSeverity;
  targetAudience: AnnouncementAudience;
  isPinned: boolean;
  publishedAt: string;
}

export interface ActiveTeamDashboardContext {
  team: {
    id: string;
    name: string;
    status: TeamStatus;
    memberRole: TeamMemberRole;
    joinedAt: string;
  };
  event: {
    id: string;
    slug: string;
    title: string;
    organizationName: string;
    eventType: EventType;
    status: EventStatus;
    timerMode: TimerMode;
    scheduledStartAt: string | null;
    scheduledEndAt: string | null;
    teamDurationSeconds: number | null;
  };
  metrics: {
    availableLevelsCount: number;
    completedLevelsCount: number;
    progressPct: number;
    totalEarnedPoints: number;
    remainingMs: number | null;
  };
  announcements: Array<TeamAnnouncementItem>;
}

export interface PortalStatusDetail {
  requestedEventId?: string;
  eventId?: string;
  eventTitle?: string;
  eventStatus?: EventStatus;
  teamName?: string;
  teamStatus?: TeamStatus;
  reason: string;
}

export interface TeamPortalContextResponse {
  resolutionStatus: PortalResolutionStatus;
  serverNow: string;
  profile: PortalUserProfile;
  registrations: Array<TeamRegistrationSummary>;
  statusDetail: PortalStatusDetail | null;
  activeContext: ActiveTeamDashboardContext | null;
}

export interface TeamSubmissionSummary {
  id: string;
  challengeId: string;
  challengeTitle: string;
  attemptNumber: number;
  evaluationStatus: SubmissionEvalStatus;
  rawScore: number;
  awardedDelta: number;
  feedback: string | null;
  submittedAt: string;
}

export interface TeamSubmissionsOverviewResponse {
  authorized: boolean;
  reason?: string;
  eventId?: string;
  teamId?: string;
  reviewUnlocked?: boolean;
  submissions: Array<TeamSubmissionSummary>;
}

export type TeamReviewAttemptStatus =
  'correct' | 'incorrect' | 'partial' | 'pending_manual' | 'unattempted';

export interface TeamReviewChallengeItem {
  challengeId: string;
  levelId: string;
  levelCode: string;
  levelTitle: string;
  sortOrder: number;
  title: string;
  questionType: string;
  evaluationMode: string;
  maxPoints: number;
  earnedPoints: number;
  attemptsUsed: number;
  attemptStatus: TeamReviewAttemptStatus;
  submittedAnswerSummary: string | null;
  expectedAnswerSummary: string | null;
  feedback: string | null;
  submittedAt: string | null;
}

export interface TeamReviewSummaryStats {
  totalEarnedPoints: number;
  totalMaxPoints: number;
  correctCount: number;
  incorrectCount: number;
  partialCount: number;
  pendingCount: number;
  unattemptedCount: number;
  totalChallenges: number;
}

export interface TeamReviewSummaryResponse {
  authorized: boolean;
  reviewUnlocked: boolean;
  reason: string | null;
  event?: {
    id: string;
    slug: string;
    title: string;
    eventType: EventType;
  };
  team?: {
    id: string;
    name: string;
  };
  summary?: TeamReviewSummaryStats;
  items: Array<TeamReviewChallengeItem>;
}
