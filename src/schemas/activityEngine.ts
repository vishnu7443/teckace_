import { z } from 'zod';
import { ALL_EVENT_TYPES } from '@/types';
import type {
  AdminActivitiesWorkspaceResponse,
  AdminGradingQueueResponse,
  AdminScoringLedgerResponse,
  ParsedImportPreviewResponse,
  SaveOrSubmitActivityResult,
  TeamActivitiesResponse,
  TeamActivityDetailResponse,
} from '@/types/activityEngine';

export const ActivityTypeSchema = z.enum([
  'interactive_quiz',
  'puzzle_escape_room',
  'coding_activity',
  'document_task',
  'research_case_study',
  'presentation_project',
  'custom_activity',
]);

export const ActivitySubmissionStatusSchema = z.enum([
  'not_started',
  'in_progress',
  'submitted',
  'under_review',
  'evaluated',
  'accepted',
  'rejected',
  'revision_requested',
]);

export const StoredFileMetaSchema = z.object({
  id: z.string(),
  bucketKind: z.enum(['event_task_assets', 'team_submissions']).optional(),
  activityId: z.string().nullable().optional(),
  originalFilename: z.string(),
  verifiedMime: z.string(),
  fileExtension: z.string(),
  byteSize: z.number(),
  createdAt: z.string().optional(),
});

export const ActivityExternalLinkSchema = z.object({
  label: z.string().trim().min(1).max(80),
  url: z
    .string()
    .trim()
    .regex(/^https:\/\/[A-Za-z0-9.-]+/i, 'External links must start with https://'),
  linkType: z.enum(['repository', 'video', 'demo', 'document', 'other']).default('other'),
});

const RubricItemSchema = z.object({
  id: z.string(),
  criterion: z.string(),
  maxPoints: z.number(),
  description: z.string().optional(),
});

const EvaluationModeSchema = z.enum(['auto', 'manual', 'hybrid']);
const EventStatusSchema = z.enum(['draft', 'published', 'live', 'paused', 'closed', 'archived']);
const EventTypeSchema = z.enum(ALL_EVENT_TYPES);
const TeamStatusSchema = z.enum(['registered', 'active', 'disqualified', 'withdrawn']);
const TeamMemberRoleSchema = z.enum(['captain', 'member']);
const TimerModeSchema = z.enum(['global_window', 'per_team_duration', 'hybrid']);

export const TeamActivitiesResponseSchema: z.ZodType<TeamActivitiesResponse> = z.object({
  authorized: z.boolean(),
  errorCode: z.string().nullable(),
  reason: z.string().nullable(),
  serverNow: z.string(),
  team: z
    .object({
      id: z.string(),
      name: z.string(),
      status: TeamStatusSchema,
      memberRole: TeamMemberRoleSchema,
    })
    .optional(),
  event: z
    .object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      eventType: EventTypeSchema.optional().default('mixed'),
      status: EventStatusSchema,
      timerMode: TimerModeSchema,
      teamDurationSeconds: z.number().int().nullable().optional().default(null),
      remainingMs: z.number().nullable(),
    })
    .optional(),
  scoreSnapshot: z
    .object({
      effectiveScore: z.number(),
      rawLedgerSum: z.number(),
      solvedCount: z.number().int(),
      levelsCompletedCount: z.number().int(),
    })
    .optional(),
  activities: z.array(
    z.object({
      id: z.string(),
      eventId: z.string(),
      code: z.string(),
      title: z.string(),
      description: z.string(),
      activityType: z.string(),
      customTypeKey: z.string().nullable(),
      displayOrder: z.number().int(),
      availabilityMode: z.string(),
      availabilityStatus: z.enum(['open', 'locked', 'closed', 'upcoming']),
      availabilityReason: z.string(),
      startsAt: z.string().nullable(),
      endsAt: z.string().nullable(),
      prerequisiteActivityIds: z.array(z.string()),
      linkedLevelId: z.string().nullable(),
      maxScore: z.number(),
      evaluationMode: EvaluationModeSchema,
      allowResubmission: z.boolean(),
      maxSubmissions: z.number().int().nullable(),
      taskAssetCount: z.number().int(),
      teamState: z.object({
        currentStatus: ActivitySubmissionStatusSchema,
        submissionCount: z.number().int(),
        bestAwardedPoints: z.number(),
        lastSubmittedAt: z.string().nullable(),
        isResultReleased: z.boolean(),
        releasedAwardedScore: z.number().nullable(),
      }),
    }),
  ),
});

export const TeamActivityDetailResponseSchema: z.ZodType<TeamActivityDetailResponse> = z.object({
  authorized: z.boolean(),
  errorCode: z.string().nullable(),
  reason: z.string().nullable(),
  serverNow: z.string(),
  team: z
    .object({
      id: z.string(),
      name: z.string(),
      status: TeamStatusSchema,
      memberRole: TeamMemberRoleSchema,
    })
    .optional(),
  event: z
    .object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      eventType: EventTypeSchema.optional().default('mixed'),
      status: EventStatusSchema,
      timerMode: TimerModeSchema,
      teamDurationSeconds: z.number().int().nullable().optional().default(null),
      remainingMs: z.number().nullable(),
    })
    .optional(),
  activity: z
    .object({
      id: z.string(),
      eventId: z.string(),
      code: z.string(),
      title: z.string(),
      description: z.string(),
      instructionsMarkdown: z.string(),
      activityType: z.string(),
      customTypeKey: z.string().nullable(),
      displayOrder: z.number().int(),
      availabilityMode: z.string(),
      availabilityStatus: z.enum(['open', 'locked', 'closed', 'upcoming']),
      availabilityReason: z.string(),
      startsAt: z.string().nullable(),
      endsAt: z.string().nullable(),
      prerequisiteActivityIds: z.array(z.string()),
      linkedLevelId: z.string().nullable(),
      maxScore: z.number(),
      evaluationMode: EvaluationModeSchema,
      allowResubmission: z.boolean(),
      maxSubmissions: z.number().int().nullable(),
      submissionConfig: z.record(z.string(), z.unknown()),
      evaluationConfig: z.record(z.string(), z.unknown()),
      rubricConfig: z.array(RubricItemSchema),
    })
    .optional(),
  taskAssets: z.array(StoredFileMetaSchema).default([]),
  teamState: z
    .object({
      currentStatus: ActivitySubmissionStatusSchema,
      submissionCount: z.number().int(),
      bestAwardedPoints: z.number(),
      lastSubmittedAt: z.string().nullable(),
    })
    .optional(),
  submissions: z
    .array(
      z.object({
        id: z.string(),
        versionNumber: z.number().int(),
        isLatest: z.boolean(),
        status: ActivitySubmissionStatusSchema,
        responseData: z.record(z.string(), z.unknown()),
        externalLinks: z.array(ActivityExternalLinkSchema),
        files: z.array(StoredFileMetaSchema),
        isResultReleased: z.boolean(),
        autoScore: z.number().nullable(),
        manualScore: z.number().nullable(),
        awardedScore: z.number().nullable(),
        rubricScores: z.record(z.string(), z.number()),
        reviewerComments: z.string().nullable(),
        evaluatedAt: z.string().nullable(),
        releasedAt: z.string().nullable(),
        submittedAt: z.string().nullable(),
        updatedAt: z.string(),
      }),
    )
    .default([]),
});

export const SaveOrSubmitActivityResultSchema: z.ZodType<SaveOrSubmitActivityResult> = z.object({
  idempotentReplay: z.boolean(),
  submissionId: z.string(),
  versionNumber: z.number().int(),
  status: ActivitySubmissionStatusSchema,
  submittedAt: z.string().nullable(),
  awardedScore: z.number().nullable().optional(),
  isResultReleased: z.boolean().optional(),
  effectiveTeamScore: z.number().optional(),
});

export const AdminActivitiesWorkspaceResponseSchema: z.ZodType<AdminActivitiesWorkspaceResponse> =
  z.object({
    event: z.object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      status: EventStatusSchema,
    }),
    activities: z.array(
      z.object({
        id: z.string(),
        eventId: z.string(),
        code: z.string(),
        title: z.string(),
        description: z.string(),
        instructionsMarkdown: z.string(),
        activityType: ActivityTypeSchema,
        customTypeKey: z.string().nullable(),
        displayOrder: z.number().int(),
        isPublished: z.boolean(),
        availabilityMode: z.string(),
        startsAt: z.string().nullable(),
        endsAt: z.string().nullable(),
        prerequisiteActivityIds: z.array(z.string()),
        linkedLevelId: z.string().nullable(),
        maxScore: z.number(),
        evaluationMode: EvaluationModeSchema,
        allowResubmission: z.boolean(),
        maxSubmissions: z.number().int().nullable(),
        submissionConfig: z.record(z.string(), z.unknown()),
        evaluationConfig: z.record(z.string(), z.unknown()),
        rubricConfig: z.array(RubricItemSchema),
        version: z.number().int(),
        submissionCount: z.number().int(),
      }),
    ),
    taskAssets: z.array(StoredFileMetaSchema),
    levels: z.array(
      z.object({
        id: z.string(),
        code: z.string(),
        title: z.string(),
        isPublished: z.boolean(),
      }),
    ),
    importBatches: z.array(
      z.object({
        id: z.string(),
        activityId: z.string().nullable(),
        sourceFormat: z.string(),
        sourceFilename: z.string(),
        aiAssisted: z.boolean(),
        status: z.string(),
        totalItems: z.number().int(),
        warningCount: z.number().int(),
        createdAt: z.string(),
      }),
    ),
  });

export const ParsedImportPreviewResponseSchema: z.ZodType<ParsedImportPreviewResponse> = z.object({
  sourceFormat: z.enum(['json', 'csv', 'xlsx', 'docx', 'pdf']),
  sourceFilename: z.string(),
  activityTitle: z.string(),
  activityType: ActivityTypeSchema,
  description: z.string(),
  instructionsMarkdown: z.string(),
  extractedTextPreview: z.string(),
  questions: z.array(
    z.object({
      title: z.string(),
      questionType: z.enum([
        'numeric',
        'text',
        'multiple_choice',
        'multi_select',
        'code_output',
        'code_correction',
        'long_form',
        'final_password',
      ]),
      promptMarkdown: z.string(),
      instructions: z.string(),
      optionsJson: z
        .array(
          z.object({
            id: z.string(),
            label: z.string(),
            sortOrder: z.number().int().optional(),
          }),
        )
        .nullable(),
      validationConfig: z.record(z.string(), z.unknown()),
      maxPoints: z.number(),
      difficulty: z.enum(['introductory', 'standard', 'challenging', 'expert']),
      warnings: z.array(z.string()),
    }),
  ),
  warnings: z.array(z.string()),
});

export const AdminGradingQueueResponseSchema: z.ZodType<AdminGradingQueueResponse> = z.object({
  teams: z
    .array(
      z.object({
        teamId: z.string(),
        teamName: z.string(),
        teamStatus: TeamStatusSchema,
        effectiveScore: z.number(),
        pendingActivityCount: z.number().int(),
        pendingChallengeCount: z.number().int(),
        activitySubmissionCount: z.number().int(),
        challengeSubmissionCount: z.number().int(),
        oldEntriesCount: z.number().int(),
        lastSubmittedAt: z.string().nullable(),
      }),
    )
    .default([]),
  challengeSubmissions: z.array(
    z.object({
      submissionId: z.string(),
      teamId: z.string(),
      teamName: z.string(),
      challengeId: z.string(),
      challengeTitle: z.string(),
      questionType: z.enum([
        'numeric',
        'text',
        'multiple_choice',
        'multi_select',
        'code_output',
        'code_correction',
        'long_form',
        'final_password',
      ]),
      maxPoints: z.number(),
      attemptNumber: z.number().int(),
      isLatest: z.boolean().optional(),
      payload: z.record(z.string(), z.unknown()),
      evaluationStatus: z.enum([
        'pending_manual',
        'correct',
        'partial',
        'incorrect',
        'invalidated',
      ]),
      rawScore: z.number(),
      feedback: z.string().nullable(),
      submittedAt: z.string(),
      gradedAt: z.string().nullable(),
    }),
  ),
  activitySubmissions: z.array(
    z.object({
      submissionId: z.string(),
      activityId: z.string(),
      activityTitle: z.string(),
      activityType: ActivityTypeSchema,
      evaluationMode: EvaluationModeSchema,
      maxScore: z.number(),
      rubricConfig: z.array(RubricItemSchema),
      teamId: z.string(),
      teamName: z.string(),
      versionNumber: z.number().int(),
      isLatest: z.boolean(),
      status: ActivitySubmissionStatusSchema,
      responseData: z.record(z.string(), z.unknown()),
      externalLinks: z.array(ActivityExternalLinkSchema),
      autoScore: z.number(),
      manualScore: z.number().nullable(),
      awardedScore: z.number(),
      rubricScores: z.record(z.string(), z.number()),
      reviewerComments: z.string().nullable(),
      isResultReleased: z.boolean(),
      submittedAt: z.string().nullable(),
      evaluatedAt: z.string().nullable(),
      files: z.array(StoredFileMetaSchema),
    }),
  ),
});

export const AdminScoringLedgerResponseSchema: z.ZodType<AdminScoringLedgerResponse> = z.object({
  teams: z.array(
    z.object({
      teamId: z.string(),
      teamName: z.string(),
      teamStatus: TeamStatusSchema,
      rawLedgerSum: z.number(),
      effectiveScore: z.number(),
      solvedCount: z.number().int(),
      levelsCompletedCount: z.number().int(),
      hintsUsedCount: z.number().int(),
      wrongAttemptsCount: z.number().int(),
    }),
  ),
  scoreEvents: z.array(
    z.object({
      id: z.string(),
      teamId: z.string(),
      teamName: z.string(),
      sourceType: z.enum([
        'challenge_solve',
        'partial_upgrade',
        'hint_penalty',
        'level_bonus',
        'manual_adjustment',
        'submission_regrade',
        'penalty_reversal',
        'activity_solve',
        'activity_upgrade',
        'activity_regrade',
      ]),
      pointsDelta: z.number(),
      reason: z.string(),
      effectiveElapsedMs: z.number(),
      createdAt: z.string(),
    }),
  ),
});
