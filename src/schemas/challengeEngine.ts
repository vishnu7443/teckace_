import { z } from 'zod';
import type {
  AdminBuilderWorkspace,
  AdminCleanupDirectoryResponse,
  AdminManageableEventsResponse,
  ChallengeParseOutcome,
  ParsedChallengeSpec,
  RawPublicChallengeRecord,
  TeamLevelDetailResponse,
  TeamLevelsResponse,
  UnlockHintResult,
  ValidateChallengeResponseResult,
} from '@/types/challengeEngine';
import { ALL_EVENT_TYPES, type JsonValue } from '@/types';

const EventStatusSchema = z.enum(['draft', 'published', 'live', 'paused', 'closed', 'archived']);
const TeamStatusSchema = z.enum(['registered', 'active', 'disqualified', 'withdrawn']);
const TeamMemberRoleSchema = z.enum(['captain', 'member']);
const TimerModeSchema = z.enum(['global_window', 'per_team_duration', 'hybrid']);
const ProgressionModeSchema = z.enum(['linear', 'free', 'custom_rules']);
const EventTypeSchema = z.enum(ALL_EVENT_TYPES);
const UnlockPolicySchema = z.enum([
  'immediate',
  'previous_level_completed',
  'previous_level_min_solves',
  'min_event_score',
  'scheduled_time',
  'manual_only',
]);
const LevelCompletionRuleSchema = z.enum(['all_required', 'min_required_count', 'all_challenges']);
const TeamLevelStatusSchema = z.enum(['locked', 'unlocked', 'completed']);
const EvaluationModeSchema = z.enum(['auto', 'manual', 'hybrid']);
const DifficultySchema = z.enum(['introductory', 'standard', 'challenging', 'expert']);
const TeamChallengeStatusSchema = z.enum([
  'unattempted',
  'in_progress',
  'pending_manual_review',
  'solved',
  'exhausted',
]);
const SubmissionEvalStatusSchema = z.enum([
  'pending_manual',
  'correct',
  'partial',
  'incorrect',
  'invalidated',
]);
const QuestionTypeEnumSchema = z.enum([
  'numeric',
  'text',
  'multiple_choice',
  'multi_select',
  'code_output',
  'code_correction',
  'long_form',
  'final_password',
]);

export const ChallengeOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
});

export const NumericConfigSchema = z.object({
  allowDecimal: z.boolean().default(true),
  unitLabel: z.string().trim().max(40).optional(),
  placeholder: z.string().trim().max(80).optional(),
  minValue: z.number().optional(),
  maxValue: z.number().optional(),
});

export const TextOutputConfigSchema = z.object({
  caseSensitive: z.boolean().default(false),
  trimWhitespace: z.boolean().default(true),
  multiline: z.boolean().default(false),
  placeholder: z.string().trim().max(120).optional(),
  maxLength: z.number().int().min(1).max(10000).default(500),
});

export const CodeCorrectionConfigSchema = z.object({
  starterCode: z.string().optional(),
  expectedBehaviorHint: z.string().max(400).optional(),
  preserveIndentation: z.boolean().default(true),
  maxLength: z.number().int().min(10).max(20000).default(8000),
});

export const ChoiceScenarioConfigSchema = z.object({
  scenarioBrief: z.string().max(2000).optional(),
  evidenceItems: z
    .array(
      z.object({
        label: z.string().min(1),
        value: z.string().min(1),
      }),
    )
    .default([]),
  minSelections: z.number().int().min(1).default(1),
  maxSelections: z.number().int().min(1).nullable().default(null),
});

export const LongFormConfigSchema = z.object({
  minChars: z.number().int().min(1).max(10000).default(20),
  maxChars: z.number().int().min(20).max(30000).default(4000),
  rubricSummary: z.string().max(1000).optional(),
});

export const FinalPasswordConfigSchema = z.object({
  dependencySummary: z.string().max(600).optional(),
  requireCompletionNotice: z.boolean().default(true),
  placeholder: z.string().trim().max(80).optional(),
  minChars: z.number().int().min(1).max(256).default(1),
});

export const HintItemSchema = z.object({
  id: z.string(),
  sortOrder: z.number().int(),
  title: z.string(),
  penaltyPoints: z.number(),
  unlockAfterAttempts: z.number().int(),
  unlockAfterSeconds: z.number().int(),
  unlocked: z.boolean(),
  unlockedAt: z.string().nullable(),
  contentMarkdown: z.string().nullable(),
});

export const RawPublicChallengeSchema: z.ZodType<RawPublicChallengeRecord> = z.object({
  id: z.string(),
  eventId: z.string(),
  levelId: z.string(),
  sortOrder: z.number().int(),
  title: z.string(),
  instructions: z.string().default(''),
  promptMarkdown: z.string(),
  codeSnippet: z.string().nullable(),
  codeLanguage: z.string().nullable(),
  questionType: z.string(),
  optionsJson: z.array(ChallengeOptionSchema).nullable(),
  evaluationMode: EvaluationModeSchema,
  difficulty: DifficultySchema.default('standard'),
  isRequired: z.boolean(),
  advanceOnManualSubmit: z.boolean(),
  maxPoints: z.number(),
  attemptLimit: z.number().int().nullable(),
  cooldownSeconds: z.number().int().default(0),
  timeLimitSeconds: z.number().int().nullable().default(null),
  allowResubmitAfterSolve: z.boolean(),
  challengeConfig: z.record(z.string(), z.unknown()).default({}),
  teamState: z.object({
    attemptsUsed: z.number().int(),
    attemptsRemaining: z.number().int().nullable(),
    status: TeamChallengeStatusSchema,
    lastSubmittedAt: z.string().nullable(),
    solvedAt: z.string().nullable(),
    cooldownUntil: z.string().nullable(),
    latestSubmission: z
      .object({
        id: z.string(),
        attemptNumber: z.number().int(),
        evaluationStatus: SubmissionEvalStatusSchema,
        feedback: z.string().nullable(),
        submittedAt: z.string(),
      })
      .nullable(),
  }),
  hints: z.array(HintItemSchema),
});

const TeamSummaryHeaderSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: TeamStatusSchema,
  memberRole: TeamMemberRoleSchema,
});

const EventSummaryHeaderSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  eventType: EventTypeSchema.optional().default('mixed'),
  status: EventStatusSchema,
  timerMode: TimerModeSchema,
  teamDurationSeconds: z.number().int().nullable().optional().default(null),
  progressionMode: ProgressionModeSchema,
  remainingMs: z.number().nullable(),
});

export const TeamLevelsResponseSchema: z.ZodType<TeamLevelsResponse> = z.object({
  authorized: z.boolean(),
  errorCode: z.string().nullable(),
  reason: z.string().nullable(),
  serverNow: z.string(),
  team: TeamSummaryHeaderSchema.optional(),
  event: EventSummaryHeaderSchema.optional(),
  levels: z.array(
    z.object({
      id: z.string(),
      eventId: z.string(),
      sortOrder: z.number().int(),
      code: z.string(),
      title: z.string(),
      description: z.string(),
      storyNarrative: z.string().nullable(),
      lockStatus: TeamLevelStatusSchema,
      unlockPolicy: UnlockPolicySchema,
      unlockExplanation: z.string(),
      completionRule: LevelCompletionRuleSchema,
      requiredSolveCount: z.number().int().nullable(),
      timeLimitSeconds: z.number().int().nullable(),
      unlockedAt: z.string().nullable(),
      completedAt: z.string().nullable(),
      challengeCount: z.number().int(),
      solvedCount: z.number().int(),
      totalPointsAvailable: z.number(),
    }),
  ),
});

export const TeamLevelDetailResponseSchema: z.ZodType<TeamLevelDetailResponse> = z.object({
  authorized: z.boolean(),
  errorCode: z.string().nullable().optional(),
  reason: z.string().nullable().optional(),
  levelStatus: TeamLevelStatusSchema.optional(),
  serverNow: z.string(),
  team: TeamSummaryHeaderSchema.optional(),
  event: EventSummaryHeaderSchema.optional(),
  level: z
    .object({
      id: z.string(),
      eventId: z.string(),
      sortOrder: z.number().int(),
      code: z.string(),
      title: z.string(),
      description: z.string(),
      storyNarrative: z.string().nullable(),
      lockStatus: TeamLevelStatusSchema,
      unlockPolicy: UnlockPolicySchema,
      unlockExplanation: z.string(),
      completionRule: LevelCompletionRuleSchema,
      requiredSolveCount: z.number().int().nullable(),
      timeLimitSeconds: z.number().int().nullable(),
      unlockedAt: z.string().nullable(),
      completedAt: z.string().nullable(),
    })
    .optional(),
  challenges: z.array(RawPublicChallengeSchema).optional(),
});

export const ValidateChallengeResponseResultSchema: z.ZodType<ValidateChallengeResponseResult> =
  z.object({
    idempotentReplay: z.boolean(),
    submissionId: z.string(),
    challengeId: z.string(),
    attemptNumber: z.number().int(),
    evaluationStatus: SubmissionEvalStatusSchema,
    challengeStatus: TeamChallengeStatusSchema,
    attemptsUsed: z.number().int(),
    attemptsRemaining: z.number().int().nullable(),
    cooldownUntil: z.string().nullable(),
    feedback: z.string().nullable(),
    newlyUnlockedLevelIds: z.array(z.string()),
  });

export const UnlockHintResultSchema: z.ZodType<UnlockHintResult> = z.object({
  idempotentReplay: z.boolean(),
  hintId: z.string(),
  contentMarkdown: z.string(),
  penaltyPointsConfigured: z.number(),
});

export const AdminManageableEventsResponseSchema: z.ZodType<AdminManageableEventsResponse> =
  z.object({
    authorized: z.boolean(),
    events: z.array(
      z.object({
        id: z.string(),
        slug: z.string(),
        title: z.string(),
        status: EventStatusSchema,
        eventType: EventTypeSchema,
        progressionMode: ProgressionModeSchema,
        organizationName: z.string(),
        minTeamSize: z.number().int().optional(),
        maxTeamSize: z.number().int().optional(),
        peerVotingOpen: z.boolean().optional(),
        teamCount: z.number().int().optional(),
        levelCount: z.number().int(),
        challengeCount: z.number().int(),
      }),
    ),
  });

export const AdminBuilderWorkspaceSchema: z.ZodType<AdminBuilderWorkspace> = z.object({
  event: z.object({
    id: z.string(),
    slug: z.string(),
    title: z.string(),
    eventType: EventTypeSchema.optional().default('mixed'),
    status: EventStatusSchema,
    progressionMode: ProgressionModeSchema,
    timerMode: TimerModeSchema,
    teamDurationSeconds: z.number().int().nullable().optional().default(null),
  }),
  levels: z.array(
    z.object({
      id: z.string(),
      eventId: z.string(),
      sortOrder: z.number().int(),
      code: z.string(),
      title: z.string(),
      description: z.string(),
      storyNarrative: z.string(),
      isPublished: z.boolean(),
      unlockPolicy: UnlockPolicySchema,
      unlockThreshold: z.record(z.string(), z.unknown()),
      completionRule: LevelCompletionRuleSchema,
      requiredSolveCount: z.number().int().nullable(),
      levelBonusPoints: z.number(),
      timeLimitSeconds: z.number().int().nullable(),
      version: z.number().int(),
    }),
  ),
  challenges: z.array(
    z.object({
      id: z.string(),
      eventId: z.string(),
      levelId: z.string(),
      sortOrder: z.number().int(),
      title: z.string(),
      instructions: z.string(),
      promptMarkdown: z.string(),
      codeSnippet: z.string().nullable(),
      codeLanguage: z.string().nullable(),
      questionType: QuestionTypeEnumSchema,
      optionsJson: z.array(ChallengeOptionSchema).nullable(),
      evaluationMode: EvaluationModeSchema,
      difficulty: DifficultySchema,
      isRequired: z.boolean(),
      isPublished: z.boolean(),
      advanceOnManualSubmit: z.boolean(),
      maxPoints: z.number(),
      attemptLimit: z.number().int().nullable(),
      cooldownSeconds: z.number().int().nullable(),
      timeLimitSeconds: z.number().int().nullable(),
      allowResubmitAfterSolve: z.boolean(),
      challengeConfig: z.record(z.string(), z.unknown()),
      validationConfig: z.record(z.string(), z.unknown()),
      version: z.number().int(),
      hints: z.array(
        z.object({
          id: z.string(),
          sortOrder: z.number().int(),
          title: z.string(),
          penaltyPoints: z.number(),
          unlockAfterAttempts: z.number().int(),
          unlockAfterSeconds: z.number().int(),
          isPublished: z.boolean(),
          contentMarkdown: z.string(),
        }),
      ),
    }),
  ),
});

/**
 * Safely parses and narrows an incoming database challenge configuration into
 * a strictly typed renderer spec, rejecting unknown types and malformed specs.
 */
export function parseChallengeDefinition(raw: RawPublicChallengeRecord): ChallengeParseOutcome {
  const cfg = raw.challengeConfig;

  switch (raw.questionType) {
    case 'numeric': {
      const parsed = NumericConfigSchema.safeParse(cfg);
      if (!parsed.success) {
        return {
          ok: false,
          reason: 'Invalid numeric challenge configuration.',
          rawType: raw.questionType,
          rawTitle: raw.title,
        };
      }
      if (
        parsed.data.minValue !== undefined &&
        parsed.data.maxValue !== undefined &&
        parsed.data.minValue > parsed.data.maxValue
      ) {
        return {
          ok: false,
          reason: 'Numeric challenge minValue exceeds maxValue.',
          rawType: raw.questionType,
          rawTitle: raw.title,
        };
      }
      const spec: ParsedChallengeSpec = { raw, kind: 'numeric', typedConfig: parsed.data };
      return { ok: true, spec };
    }

    case 'text':
    case 'code_output': {
      const parsed = TextOutputConfigSchema.safeParse(cfg);
      if (!parsed.success) {
        return {
          ok: false,
          reason: 'Invalid text or code-output challenge configuration.',
          rawType: raw.questionType,
          rawTitle: raw.title,
        };
      }
      if (
        raw.questionType === 'code_output' &&
        (!raw.codeSnippet || raw.codeSnippet.trim() === '')
      ) {
        return {
          ok: false,
          reason: 'Code-output challenge is missing required codeSnippet.',
          rawType: raw.questionType,
          rawTitle: raw.title,
        };
      }
      const spec: ParsedChallengeSpec = {
        raw,
        kind: raw.questionType,
        typedConfig: parsed.data,
      };
      return { ok: true, spec };
    }

    case 'code_correction': {
      const parsed = CodeCorrectionConfigSchema.safeParse(cfg);
      if (!parsed.success || !raw.codeSnippet || raw.codeSnippet.trim() === '') {
        return {
          ok: false,
          reason: 'Code-correction challenge requires a source snippet and valid configuration.',
          rawType: raw.questionType,
          rawTitle: raw.title,
        };
      }
      const spec: ParsedChallengeSpec = {
        raw,
        kind: 'code_correction',
        typedConfig: parsed.data,
      };
      return { ok: true, spec };
    }

    case 'multiple_choice':
    case 'multi_select': {
      const optsResult = z.array(ChallengeOptionSchema).min(2).safeParse(raw.optionsJson);
      const parsed = ChoiceScenarioConfigSchema.safeParse(cfg);
      if (!optsResult.success || !parsed.success) {
        return {
          ok: false,
          reason: 'Choice challenge requires at least 2 valid answer choices and configuration.',
          rawType: raw.questionType,
          rawTitle: raw.title,
        };
      }
      if (
        raw.questionType === 'multi_select' &&
        parsed.data.maxSelections !== null &&
        parsed.data.maxSelections < parsed.data.minSelections
      ) {
        return {
          ok: false,
          reason: 'Multi-select maxSelections cannot be lower than minSelections.',
          rawType: raw.questionType,
          rawTitle: raw.title,
        };
      }
      const sortedOptions = [...optsResult.data].sort(
        (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
      );
      const spec: ParsedChallengeSpec = {
        raw,
        kind: raw.questionType,
        options: sortedOptions,
        typedConfig: parsed.data,
      };
      return { ok: true, spec };
    }

    case 'long_form': {
      const parsed = LongFormConfigSchema.safeParse(cfg);
      if (!parsed.success || parsed.data.minChars > parsed.data.maxChars) {
        return {
          ok: false,
          reason: 'Long-form challenge has invalid character boundaries.',
          rawType: raw.questionType,
          rawTitle: raw.title,
        };
      }
      const spec: ParsedChallengeSpec = { raw, kind: 'long_form', typedConfig: parsed.data };
      return { ok: true, spec };
    }

    case 'final_password': {
      const parsed = FinalPasswordConfigSchema.safeParse(cfg);
      if (!parsed.success) {
        return {
          ok: false,
          reason: 'Final password challenge configuration is invalid.',
          rawType: raw.questionType,
          rawTitle: raw.title,
        };
      }
      const spec: ParsedChallengeSpec = {
        raw,
        kind: 'final_password',
        typedConfig: parsed.data,
      };
      return { ok: true, spec };
    }

    default:
      return {
        ok: false,
        reason: `Unsupported challenge type: "${raw.questionType}".`,
        rawType: raw.questionType,
        rawTitle: raw.title,
      };
  }
}

export type ResponseValidationResult =
  { ok: true; payload: Record<string, JsonValue> } | { ok: false; message: string };

/**
 * Client-side usability validator separated strictly from authoritative backend
 * grading. Produces typed JSONB payloads ready for `rpc_validate_challenge_response`.
 */
export function validateChallengeDraft(
  spec: ParsedChallengeSpec,
  draft: unknown,
): ResponseValidationResult {
  switch (spec.kind) {
    case 'numeric': {
      const str = typeof draft === 'string' ? draft.trim() : '';
      if (str.length === 0) {
        return { ok: false, message: 'Enter a numeric answer before submitting.' };
      }
      const num = Number(str);
      if (!Number.isFinite(num)) {
        return { ok: false, message: 'Value must be a valid number.' };
      }
      if (!spec.typedConfig.allowDecimal && !Number.isInteger(num)) {
        return { ok: false, message: 'This challenge expects a whole integer without decimals.' };
      }
      if (spec.typedConfig.minValue !== undefined && num < spec.typedConfig.minValue) {
        return {
          ok: false,
          message: `Value must be at least ${String(spec.typedConfig.minValue)}.`,
        };
      }
      if (spec.typedConfig.maxValue !== undefined && num > spec.typedConfig.maxValue) {
        return {
          ok: false,
          message: `Value must not exceed ${String(spec.typedConfig.maxValue)}.`,
        };
      }
      return { ok: true, payload: { value: num } };
    }

    case 'text':
    case 'code_output': {
      const rawText = typeof draft === 'string' ? draft : '';
      const cleaned = spec.typedConfig.trimWhitespace ? rawText.trim() : rawText;
      if (cleaned.length === 0) {
        return { ok: false, message: 'Enter your answer before submitting.' };
      }
      if (cleaned.length > spec.typedConfig.maxLength) {
        return {
          ok: false,
          message: `Response must be ${String(spec.typedConfig.maxLength)} characters or fewer.`,
        };
      }
      return {
        ok: true,
        payload: spec.kind === 'code_output' ? { output: rawText } : { text: rawText },
      };
    }

    case 'code_correction': {
      const code = typeof draft === 'string' ? draft : '';
      if (code.trim().length === 0) {
        return { ok: false, message: 'Provide the corrected code snippet before submitting.' };
      }
      if (code.length > spec.typedConfig.maxLength) {
        return {
          ok: false,
          message: `Code submission exceeds ${String(spec.typedConfig.maxLength)} character limit.`,
        };
      }
      return { ok: true, payload: { code } };
    }

    case 'multiple_choice': {
      const selected = typeof draft === 'string' ? draft.trim() : '';
      if (selected.length === 0) {
        return { ok: false, message: 'Select an answer choice before submitting.' };
      }
      return { ok: true, payload: { optionId: selected } };
    }

    case 'multi_select': {
      const arr = Array.isArray(draft)
        ? draft.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : [];
      const unique = Array.from(new Set(arr));
      if (unique.length < spec.typedConfig.minSelections) {
        return {
          ok: false,
          message: `Select at least ${String(spec.typedConfig.minSelections)} option(s).`,
        };
      }
      if (
        spec.typedConfig.maxSelections !== null &&
        unique.length > spec.typedConfig.maxSelections
      ) {
        return {
          ok: false,
          message: `Select at most ${String(spec.typedConfig.maxSelections)} option(s).`,
        };
      }
      return { ok: true, payload: { optionIds: unique } };
    }

    case 'long_form': {
      const text = typeof draft === 'string' ? draft : '';
      const trimmedLen = text.trim().length;
      if (trimmedLen < spec.typedConfig.minChars) {
        return {
          ok: false,
          message: `Write at least ${String(spec.typedConfig.minChars)} characters (${String(trimmedLen)} entered).`,
        };
      }
      if (text.length > spec.typedConfig.maxChars) {
        return {
          ok: false,
          message: `Response exceeds the ${String(spec.typedConfig.maxChars)} character maximum.`,
        };
      }
      return { ok: true, payload: { text } };
    }

    case 'final_password': {
      const pwd = typeof draft === 'string' ? draft : '';
      if (pwd.trim().length < spec.typedConfig.minChars) {
        return {
          ok: false,
          message: `Passphrase must be at least ${String(spec.typedConfig.minChars)} character(s).`,
        };
      }
      return { ok: true, payload: { password: pwd } };
    }
  }
}

export const AdminCleanupDirectoryResponseSchema: z.ZodType<AdminCleanupDirectoryResponse> =
  z.object({
    authorized: z.boolean(),
    users: z.array(
      z.object({
        userId: z.string(),
        displayName: z.string(),
        email: z.string().nullable(),
        rollNumber: z.string().nullable(),
        careerIndividualScore: z.number(),
        eventsParticipatedCount: z.number().int(),
        activeTeamCount: z.number().int(),
        submissionCount: z.number().int(),
        createdAt: z.string(),
      }),
    ),
    summary: z.object({
      participantCount: z.number().int(),
      unenrolledCount: z.number().int(),
      totalTeams: z.number().int(),
      totalScoreEvents: z.number().int(),
      totalSubmissions: z.number().int(),
    }),
  });
