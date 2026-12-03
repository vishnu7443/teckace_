import type {
  ActivitySubmissionStatus,
  ActivityType,
  ChallengeDifficulty,
  ChallengeOptionItem,
  EvaluationMode,
  EventStatus,
  EventType,
  QuestionType,
  ScoreSourceType,
  StorageBucketKind,
  SubmissionEvalStatus,
  TeamMemberRole,
  TeamStatus,
  TimerMode,
} from './domain';

export interface StoredFileMeta {
  id: string;
  bucketKind?: StorageBucketKind;
  activityId?: string | null;
  originalFilename: string;
  verifiedMime: string;
  fileExtension: string;
  byteSize: number;
  createdAt?: string;
}

export interface ActivityExternalLink {
  label: string;
  url: string;
  linkType: 'repository' | 'video' | 'demo' | 'document' | 'other';
}

export interface ActivityRubricItem {
  id: string;
  criterion: string;
  maxPoints: number;
  description?: string;
}

export interface CustomActivityFieldSpec {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'url';
  required: boolean;
  placeholder?: string;
}

export interface ActivitySubmissionConfig {
  allowTextResponse?: boolean;
  requireTextResponse?: boolean;
  minResponseChars?: number;
  allowCodeEditor?: boolean;
  allowedLanguages?: Array<string>;
  constraintsMarkdown?: string;
  sampleInput?: string;
  sampleOutput?: string;
  allowFileUpload?: boolean;
  requireFileUpload?: boolean;
  allowedFileExtensions?: Array<string>;
  maxFileSizeMb?: number;
  allowExternalLinks?: boolean;
  requireExternalLink?: boolean;
  customFields?: Array<CustomActivityFieldSpec>;
  visualPuzzle?: Record<string, unknown>;
}

export interface TeamActivitySummary {
  id: string;
  eventId: string;
  code: string;
  title: string;
  description: string;
  activityType: string;
  customTypeKey: string | null;
  displayOrder: number;
  availabilityMode: string;
  availabilityStatus: 'open' | 'locked' | 'closed' | 'upcoming';
  availabilityReason: string;
  startsAt: string | null;
  endsAt: string | null;
  prerequisiteActivityIds: Array<string>;
  linkedLevelId: string | null;
  maxScore: number;
  evaluationMode: EvaluationMode;
  allowResubmission: boolean;
  maxSubmissions: number | null;
  taskAssetCount: number;
  teamState: {
    currentStatus: ActivitySubmissionStatus;
    submissionCount: number;
    bestAwardedPoints: number;
    lastSubmittedAt: string | null;
    isResultReleased: boolean;
    releasedAwardedScore: number | null;
  };
}

export interface TeamActivitiesResponse {
  authorized: boolean;
  errorCode: string | null;
  reason: string | null;
  serverNow: string;
  team?: {
    id: string;
    name: string;
    status: TeamStatus;
    memberRole: TeamMemberRole;
  };
  event?: {
    id: string;
    slug: string;
    title: string;
    eventType?: EventType;
    status: EventStatus;
    timerMode: TimerMode;
    teamDurationSeconds?: number | null;
    remainingMs: number | null;
  };
  scoreSnapshot?: {
    effectiveScore: number;
    rawLedgerSum: number;
    solvedCount: number;
    levelsCompletedCount: number;
  };
  activities: Array<TeamActivitySummary>;
}

export interface ActivitySubmissionVersion {
  id: string;
  versionNumber: number;
  isLatest: boolean;
  status: ActivitySubmissionStatus;
  responseData: Record<string, unknown>;
  externalLinks: Array<ActivityExternalLink>;
  files: Array<StoredFileMeta>;
  isResultReleased: boolean;
  autoScore: number | null;
  manualScore: number | null;
  awardedScore: number | null;
  rubricScores: Record<string, number>;
  reviewerComments: string | null;
  evaluatedAt: string | null;
  releasedAt: string | null;
  submittedAt: string | null;
  updatedAt: string;
}

export interface TeamActivityDetailResponse {
  authorized: boolean;
  errorCode: string | null;
  reason: string | null;
  serverNow: string;
  team?: {
    id: string;
    name: string;
    status: TeamStatus;
    memberRole: TeamMemberRole;
  };
  event?: {
    id: string;
    slug: string;
    title: string;
    eventType?: EventType;
    status: EventStatus;
    timerMode: TimerMode;
    teamDurationSeconds?: number | null;
    remainingMs: number | null;
  };
  activity?: {
    id: string;
    eventId: string;
    code: string;
    title: string;
    description: string;
    instructionsMarkdown: string;
    activityType: string;
    customTypeKey: string | null;
    displayOrder: number;
    availabilityMode: string;
    availabilityStatus: 'open' | 'locked' | 'closed' | 'upcoming';
    availabilityReason: string;
    startsAt: string | null;
    endsAt: string | null;
    prerequisiteActivityIds: Array<string>;
    linkedLevelId: string | null;
    maxScore: number;
    evaluationMode: EvaluationMode;
    allowResubmission: boolean;
    maxSubmissions: number | null;
    submissionConfig: ActivitySubmissionConfig;
    evaluationConfig: Record<string, unknown>;
    rubricConfig: Array<ActivityRubricItem>;
  };
  taskAssets: Array<StoredFileMeta>;
  teamState?: {
    currentStatus: ActivitySubmissionStatus;
    submissionCount: number;
    bestAwardedPoints: number;
    lastSubmittedAt: string | null;
  };
  submissions: Array<ActivitySubmissionVersion>;
}

export interface SaveOrSubmitActivityResult {
  idempotentReplay: boolean;
  submissionId: string;
  versionNumber: number;
  status: ActivitySubmissionStatus;
  submittedAt: string | null;
  awardedScore?: number | null;
  isResultReleased?: boolean;
  effectiveTeamScore?: number;
}

export interface AdminActivityRecord {
  id: string;
  eventId: string;
  code: string;
  title: string;
  description: string;
  instructionsMarkdown: string;
  activityType: ActivityType;
  customTypeKey: string | null;
  displayOrder: number;
  isPublished: boolean;
  availabilityMode: string;
  startsAt: string | null;
  endsAt: string | null;
  prerequisiteActivityIds: Array<string>;
  linkedLevelId: string | null;
  maxScore: number;
  evaluationMode: EvaluationMode;
  allowResubmission: boolean;
  maxSubmissions: number | null;
  submissionConfig: ActivitySubmissionConfig;
  evaluationConfig: Record<string, unknown>;
  rubricConfig: Array<ActivityRubricItem>;
  version: number;
  submissionCount: number;
}

export interface AdminActivitiesWorkspaceResponse {
  event: {
    id: string;
    slug: string;
    title: string;
    status: EventStatus;
  };
  activities: Array<AdminActivityRecord>;
  taskAssets: Array<StoredFileMeta>;
  levels: Array<{ id: string; code: string; title: string; isPublished: boolean }>;
  importBatches: Array<{
    id: string;
    activityId: string | null;
    sourceFormat: string;
    sourceFilename: string;
    aiAssisted: boolean;
    status: string;
    totalItems: number;
    warningCount: number;
    createdAt: string;
  }>;
}

export interface ImportedQuestionDraftItem {
  title: string;
  questionType: QuestionType;
  promptMarkdown: string;
  instructions: string;
  optionsJson: Array<ChallengeOptionItem> | null;
  validationConfig: Record<string, unknown>;
  maxPoints: number;
  difficulty: ChallengeDifficulty;
  warnings: Array<string>;
}

export interface ParsedImportPreviewResponse {
  sourceFormat: 'json' | 'csv' | 'xlsx' | 'docx' | 'pdf';
  sourceFilename: string;
  activityTitle: string;
  activityType: ActivityType;
  description: string;
  instructionsMarkdown: string;
  extractedTextPreview: string;
  questions: Array<ImportedQuestionDraftItem>;
  warnings: Array<string>;
}

export interface AdminGradingQueueTeamTile {
  teamId: string;
  teamName: string;
  teamStatus: TeamStatus;
  effectiveScore: number;
  pendingActivityCount: number;
  pendingChallengeCount: number;
  activitySubmissionCount: number;
  challengeSubmissionCount: number;
  oldEntriesCount: number;
  lastSubmittedAt: string | null;
}

export interface AdminGradingQueueResponse {
  teams: Array<AdminGradingQueueTeamTile>;
  challengeSubmissions: Array<{
    submissionId: string;
    teamId: string;
    teamName: string;
    challengeId: string;
    challengeTitle: string;
    questionType: QuestionType;
    maxPoints: number;
    attemptNumber: number;
    isLatest?: boolean;
    payload: Record<string, unknown>;
    evaluationStatus: SubmissionEvalStatus;
    rawScore: number;
    feedback: string | null;
    submittedAt: string;
    gradedAt: string | null;
  }>;
  activitySubmissions: Array<{
    submissionId: string;
    activityId: string;
    activityTitle: string;
    activityType: ActivityType;
    evaluationMode: EvaluationMode;
    maxScore: number;
    rubricConfig: Array<ActivityRubricItem>;
    teamId: string;
    teamName: string;
    versionNumber: number;
    isLatest: boolean;
    status: ActivitySubmissionStatus;
    responseData: Record<string, unknown>;
    externalLinks: Array<ActivityExternalLink>;
    autoScore: number;
    manualScore: number | null;
    awardedScore: number;
    rubricScores: Record<string, number>;
    reviewerComments: string | null;
    isResultReleased: boolean;
    submittedAt: string | null;
    evaluatedAt: string | null;
    files: Array<StoredFileMeta>;
  }>;
}

export interface AdminScoringLedgerResponse {
  teams: Array<{
    teamId: string;
    teamName: string;
    teamStatus: TeamStatus;
    rawLedgerSum: number;
    effectiveScore: number;
    solvedCount: number;
    levelsCompletedCount: number;
    hintsUsedCount: number;
    wrongAttemptsCount: number;
  }>;
  scoreEvents: Array<{
    id: string;
    teamId: string;
    teamName: string;
    sourceType: ScoreSourceType;
    pointsDelta: number;
    reason: string;
    effectiveElapsedMs: number;
    createdAt: string;
  }>;
}
