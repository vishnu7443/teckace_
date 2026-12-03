import type {
  ChallengeDifficulty,
  ChallengeOptionItem,
  EvaluationMode,
  EventStatus,
  EventType,
  LevelCompletionRule,
  ProgressionMode,
  QuestionType,
  SubmissionEvalStatus,
  TeamChallengeStatus,
  TeamLevelStatus,
  TeamMemberRole,
  TeamStatus,
  TimerMode,
  UnlockPolicy,
} from './domain';

export type ChallengeRendererKind = QuestionType | 'unknown';

export interface NumericChallengeConfig {
  allowDecimal: boolean;
  unitLabel?: string;
  placeholder?: string;
  minValue?: number;
  maxValue?: number;
}

export interface TextOutputChallengeConfig {
  caseSensitive: boolean;
  trimWhitespace: boolean;
  multiline: boolean;
  placeholder?: string;
  maxLength: number;
}

export interface CodeCorrectionChallengeConfig {
  starterCode?: string;
  expectedBehaviorHint?: string;
  preserveIndentation: boolean;
  maxLength: number;
}

export interface ChoiceScenarioChallengeConfig {
  scenarioBrief?: string;
  evidenceItems: Array<{ label: string; value: string }>;
  minSelections: number;
  maxSelections: number | null;
}

export interface LongFormChallengeConfig {
  minChars: number;
  maxChars: number;
  rubricSummary?: string;
}

export interface FinalPasswordChallengeConfig {
  dependencySummary?: string;
  requireCompletionNotice: boolean;
  placeholder?: string;
  minChars: number;
}

export interface ChallengeHintItem {
  id: string;
  sortOrder: number;
  title: string;
  penaltyPoints: number;
  unlockAfterAttempts: number;
  unlockAfterSeconds: number;
  unlocked: boolean;
  unlockedAt: string | null;
  contentMarkdown: string | null;
}

export interface PublicChallengeLatestSubmission {
  id: string;
  attemptNumber: number;
  evaluationStatus: SubmissionEvalStatus;
  feedback: string | null;
  submittedAt: string;
}

export interface PublicChallengeTeamState {
  attemptsUsed: number;
  attemptsRemaining: number | null;
  status: TeamChallengeStatus;
  lastSubmittedAt: string | null;
  solvedAt: string | null;
  cooldownUntil: string | null;
  latestSubmission: PublicChallengeLatestSubmission | null;
}

export interface RawPublicChallengeRecord {
  id: string;
  eventId: string;
  levelId: string;
  sortOrder: number;
  title: string;
  instructions: string;
  promptMarkdown: string;
  codeSnippet: string | null;
  codeLanguage: string | null;
  questionType: string;
  optionsJson: Array<ChallengeOptionItem> | null;
  evaluationMode: EvaluationMode;
  difficulty: ChallengeDifficulty;
  isRequired: boolean;
  advanceOnManualSubmit: boolean;
  maxPoints: number;
  attemptLimit: number | null;
  cooldownSeconds: number;
  timeLimitSeconds: number | null;
  allowResubmitAfterSolve: boolean;
  challengeConfig: Record<string, unknown>;
  teamState: PublicChallengeTeamState;
  hints: Array<ChallengeHintItem>;
}

interface ParsedChallengeBase {
  raw: RawPublicChallengeRecord;
}

export type ParsedChallengeSpec =
  | (ParsedChallengeBase & { kind: 'numeric'; typedConfig: NumericChallengeConfig })
  | (ParsedChallengeBase & {
      kind: 'text' | 'code_output';
      typedConfig: TextOutputChallengeConfig;
    })
  | (ParsedChallengeBase & {
      kind: 'code_correction';
      typedConfig: CodeCorrectionChallengeConfig;
    })
  | (ParsedChallengeBase & {
      kind: 'multiple_choice' | 'multi_select';
      options: Array<ChallengeOptionItem>;
      typedConfig: ChoiceScenarioChallengeConfig;
    })
  | (ParsedChallengeBase & { kind: 'long_form'; typedConfig: LongFormChallengeConfig })
  | (ParsedChallengeBase & { kind: 'final_password'; typedConfig: FinalPasswordChallengeConfig });

export type ChallengeParseOutcome =
  | { ok: true; spec: ParsedChallengeSpec }
  | { ok: false; reason: string; rawType: string; rawTitle: string };

export interface TeamLevelSummary {
  id: string;
  eventId: string;
  sortOrder: number;
  code: string;
  title: string;
  description: string;
  storyNarrative: string | null;
  lockStatus: TeamLevelStatus;
  unlockPolicy: UnlockPolicy;
  unlockExplanation: string;
  completionRule: LevelCompletionRule;
  requiredSolveCount: number | null;
  timeLimitSeconds: number | null;
  unlockedAt: string | null;
  completedAt: string | null;
  challengeCount: number;
  solvedCount: number;
  totalPointsAvailable: number;
}

export interface TeamLevelsContextHeader {
  team: {
    id: string;
    name: string;
    status: TeamStatus;
    memberRole: TeamMemberRole;
  };
  event: {
    id: string;
    slug: string;
    title: string;
    eventType?: EventType;
    status: EventStatus;
    timerMode: TimerMode;
    teamDurationSeconds?: number | null;
    progressionMode: ProgressionMode;
    remainingMs: number | null;
  };
}

export interface TeamLevelsResponse {
  authorized: boolean;
  errorCode: string | null;
  reason: string | null;
  serverNow: string;
  team?: TeamLevelsContextHeader['team'];
  event?: TeamLevelsContextHeader['event'];
  levels: Array<TeamLevelSummary>;
}

export interface TeamLevelDetailResponse {
  authorized: boolean;
  errorCode?: string | null;
  reason?: string | null;
  levelStatus?: TeamLevelStatus;
  serverNow: string;
  team?: TeamLevelsContextHeader['team'];
  event?: TeamLevelsContextHeader['event'];
  level?: Omit<TeamLevelSummary, 'challengeCount' | 'solvedCount' | 'totalPointsAvailable'>;
  challenges?: Array<RawPublicChallengeRecord>;
}

export interface ValidateChallengeResponseResult {
  idempotentReplay: boolean;
  submissionId: string;
  challengeId: string;
  attemptNumber: number;
  evaluationStatus: SubmissionEvalStatus;
  challengeStatus: TeamChallengeStatus;
  attemptsUsed: number;
  attemptsRemaining: number | null;
  cooldownUntil: string | null;
  feedback: string | null;
  newlyUnlockedLevelIds: Array<string>;
}

export interface UnlockHintResult {
  idempotentReplay: boolean;
  hintId: string;
  contentMarkdown: string;
  penaltyPointsConfigured: number;
}

export interface ManageableEventSummary {
  id: string;
  slug: string;
  title: string;
  status: EventStatus;
  eventType: EventType;
  progressionMode: ProgressionMode;
  organizationName: string;
  minTeamSize?: number;
  maxTeamSize?: number;
  peerVotingOpen?: boolean;
  teamCount?: number;
  levelCount: number;
  challengeCount: number;
}

export interface AdminManageableEventsResponse {
  authorized: boolean;
  events: Array<ManageableEventSummary>;
}

export interface AdminBuilderLevel {
  id: string;
  eventId: string;
  sortOrder: number;
  code: string;
  title: string;
  description: string;
  storyNarrative: string;
  isPublished: boolean;
  unlockPolicy: UnlockPolicy;
  unlockThreshold: Record<string, unknown>;
  completionRule: LevelCompletionRule;
  requiredSolveCount: number | null;
  levelBonusPoints: number;
  timeLimitSeconds: number | null;
  version: number;
}

export interface AdminBuilderHint {
  id: string;
  sortOrder: number;
  title: string;
  penaltyPoints: number;
  unlockAfterAttempts: number;
  unlockAfterSeconds: number;
  isPublished: boolean;
  contentMarkdown: string;
}

export interface AdminBuilderChallenge {
  id: string;
  eventId: string;
  levelId: string;
  sortOrder: number;
  title: string;
  instructions: string;
  promptMarkdown: string;
  codeSnippet: string | null;
  codeLanguage: string | null;
  questionType: QuestionType;
  optionsJson: Array<ChallengeOptionItem> | null;
  evaluationMode: EvaluationMode;
  difficulty: ChallengeDifficulty;
  isRequired: boolean;
  isPublished: boolean;
  advanceOnManualSubmit: boolean;
  maxPoints: number;
  attemptLimit: number | null;
  cooldownSeconds: number | null;
  timeLimitSeconds: number | null;
  allowResubmitAfterSolve: boolean;
  challengeConfig: Record<string, unknown>;
  validationConfig: Record<string, unknown>;
  version: number;
  hints: Array<AdminBuilderHint>;
}

export interface AdminBuilderWorkspace {
  event: {
    id: string;
    slug: string;
    title: string;
    eventType?: EventType;
    status: EventStatus;
    progressionMode: ProgressionMode;
    timerMode: TimerMode;
    teamDurationSeconds?: number | null;
  };
  levels: Array<AdminBuilderLevel>;
  challenges: Array<AdminBuilderChallenge>;
}

export interface AdminCleanupUserEntry {
  userId: string;
  displayName: string;
  email: string | null;
  rollNumber: string | null;
  careerIndividualScore: number;
  eventsParticipatedCount: number;
  activeTeamCount: number;
  submissionCount: number;
  createdAt: string;
}

export interface AdminCleanupDirectoryResponse {
  authorized: boolean;
  users: Array<AdminCleanupUserEntry>;
  summary: {
    participantCount: number;
    unenrolledCount: number;
    totalTeams: number;
    totalScoreEvents: number;
    totalSubmissions: number;
  };
}

export interface AdminCleanupLeaderboardResult {
  cleaned: boolean;
  clearedEventsCount: number;
  clearedScoreEventsCount: number;
  clearedSubmissionsCount: number;
}

export interface AdminCleanupUsersResult {
  cleaned: boolean;
  deletedUsersCount: number;
  deletedTeamsCount: number;
}
