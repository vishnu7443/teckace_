export type AppEnvironment = 'development' | 'staging' | 'production';

export type OrgStatus = 'active' | 'archived';

export type OrgRole = 'org_owner' | 'org_admin';

export const ALL_EVENT_TYPES = [
  'escape_room',
  'quiz',
  'hackathon_challenge',
  'mixed',
  'connection_game',
  'dumb_charades',
  'minute_to_win_it',
  'guess_the_logo',
  'mystery_box',
  'meme_creation',
  'ad_making',
  'treasure_hunt',
  'ghost_in_the_machine',
  'ai_apocalypse',
  'impossible_computer',
  'zero_internet_challenge',
  'code_red_60',
] as const;

export type EventType = (typeof ALL_EVENT_TYPES)[number];

export type EventStatus = 'draft' | 'published' | 'live' | 'paused' | 'closed' | 'archived';

export type EventVisibility = 'public_listed' | 'invite_only';

export type LeaderboardVisibility = 'hidden' | 'admins_only' | 'participants_only' | 'public';

export type RegistrationMode = 'open_join_code' | 'admin_provisioned' | 'hybrid';

export type TimerMode = 'global_window' | 'per_team_duration' | 'hybrid';

export type ProgressionMode = 'linear' | 'free' | 'custom_rules';

export type HintPenaltyMode = 'global_ledger' | 'cap_to_challenge_award';

export type EventStaffRole = 'event_admin' | 'grader' | 'proctor' | 'viewer';

export type TeamStatus = 'registered' | 'active' | 'disqualified' | 'withdrawn';

export type TeamMemberRole = 'captain' | 'member';

export type TeamMemberStatus = 'active' | 'removed';

export type UnlockPolicy =
  | 'immediate'
  | 'previous_level_completed'
  | 'previous_level_min_solves'
  | 'min_event_score'
  | 'scheduled_time'
  | 'manual_only';

export type LevelCompletionRule = 'all_required' | 'min_required_count' | 'all_challenges';

export type TeamLevelStatus = 'locked' | 'unlocked' | 'completed';

export type UnlockSource = 'system_rule' | 'admin_override';

export type QuestionType =
  | 'numeric'
  | 'text'
  | 'multiple_choice'
  | 'multi_select'
  | 'code_output'
  | 'code_correction'
  | 'long_form'
  | 'final_password';

export type ChallengeDifficulty = 'introductory' | 'standard' | 'challenging' | 'expert';

export interface ChallengeOptionItem {
  id: string;
  label: string;
  description?: string | null;
  sortOrder?: number;
}

export type EvaluationMode = 'auto' | 'manual' | 'hybrid';

export type ScoringMode =
  'fixed' | 'attempt_decay' | 'time_decay' | 'partial_credit' | 'manual_graded';

export type TeamChallengeStatus =
  'unattempted' | 'in_progress' | 'pending_manual_review' | 'solved' | 'exhausted';

export type SubmissionEvalStatus =
  'pending_manual' | 'correct' | 'partial' | 'incorrect' | 'invalidated';

export type ScoreSourceType =
  | 'challenge_solve'
  | 'partial_upgrade'
  | 'hint_penalty'
  | 'level_bonus'
  | 'manual_adjustment'
  | 'submission_regrade'
  | 'penalty_reversal'
  | 'activity_solve'
  | 'activity_upgrade'
  | 'activity_regrade';

export type ActivityType =
  | 'interactive_quiz'
  | 'puzzle_escape_room'
  | 'coding_activity'
  | 'document_task'
  | 'research_case_study'
  | 'presentation_project'
  | 'custom_activity';

export type ActivitySubmissionStatus =
  | 'not_started'
  | 'in_progress'
  | 'submitted'
  | 'under_review'
  | 'evaluated'
  | 'accepted'
  | 'rejected'
  | 'revision_requested';

export type StorageBucketKind = 'event_task_assets' | 'team_submissions';

export type AnnouncementSeverity = 'info' | 'warning' | 'urgent';

export type AnnouncementAudience = 'all_participants' | 'admins_only' | 'specific_team';

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'EVENT_NOT_LIVE'
  | 'EVENT_PAUSED'
  | 'TIME_EXPIRED'
  | 'TEAM_DISQUALIFIED'
  | 'ROSTER_LOCKED'
  | 'TEAM_FULL'
  | 'DUPLICATE_TEAM_NAME'
  | 'ALREADY_IN_EVENT_TEAM'
  | 'INVALID_JOIN_CODE'
  | 'JOIN_RATE_LIMITED'
  | 'LEVEL_LOCKED'
  | 'CHALLENGE_UNPUBLISHED'
  | 'ALREADY_SOLVED'
  | 'PENDING_MANUAL_EXISTS'
  | 'ATTEMPT_LIMIT_REACHED'
  | 'COOLDOWN_ACTIVE'
  | 'HINT_ALREADY_UNLOCKED'
  | 'HINT_PRECONDITION_NOT_MET'
  | 'HINT_NOT_ALLOWED_AFTER_SOLVE'
  | 'INVALID_STATE_TRANSITION'
  | 'CONCURRENT_MODIFICATION'
  | 'PREFLIGHT_FAILED'
  | 'IDEMPOTENCY_PAYLOAD_MISMATCH';

export interface ApiErrorEnvelope {
  code: ApiErrorCode;
  message: string;
  details?: {
    retryAfterSeconds?: number;
    currentStatus?: string;
    expectedVersion?: number;
    fieldErrors?: Record<string, string>;
  };
}

export interface RouteDescriptor {
  id: string;
  path: string;
  title: string;
  accessTier: 'public' | 'auth' | 'participant' | 'admin';
  phaseActivation: 'Phase 1 (Shell)' | 'Phase 2+' | 'Phase 3+' | 'Phase 4+' | 'Phase 5+';
  summary: string;
}
