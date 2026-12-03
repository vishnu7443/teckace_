import { z } from 'zod';
import { ALL_EVENT_TYPES } from '@/types/domain';
import type {
  TeamPortalContextResponse,
  TeamReviewSummaryResponse,
  TeamSubmissionsOverviewResponse,
} from '@/types/teamPortal';

const EventStatusSchema = z.enum(['draft', 'published', 'live', 'paused', 'closed', 'archived']);
const TeamStatusSchema = z.enum(['registered', 'active', 'disqualified', 'withdrawn']);
const TeamMemberRoleSchema = z.enum(['captain', 'member']);
const EventTypeSchema = z.enum(ALL_EVENT_TYPES);
const TimerModeSchema = z.enum(['global_window', 'per_team_duration', 'hybrid']);
const AnnouncementSeveritySchema = z.enum(['info', 'warning', 'urgent']);
const AnnouncementAudienceSchema = z.enum(['all_participants', 'admins_only', 'specific_team']);
const SubmissionEvalStatusSchema = z.enum([
  'pending_manual',
  'correct',
  'partial',
  'incorrect',
  'invalidated',
]);

export const TeamLoginFormSchema = z.object({
  email: z.email('Enter a valid account email address.').trim(),
  password: z.string().min(1, 'Password is required.'),
});

export type TeamLoginFormValues = z.infer<typeof TeamLoginFormSchema>;

export const TeamPortalContextResponseSchema: z.ZodType<TeamPortalContextResponse> = z.object({
  resolutionStatus: z.enum([
    'eligible',
    'no_team_membership',
    'unauthorized_event',
    'team_disabled',
    'event_unavailable',
  ]),
  serverNow: z.string(),
  profile: z.object({
    userId: z.string(),
    displayName: z.string(),
    email: z.string().nullable(),
  }),
  registrations: z.array(
    z.object({
      eventId: z.string(),
      eventSlug: z.string(),
      eventTitle: z.string(),
      eventStatus: EventStatusSchema,
      organizationName: z.string(),
      teamId: z.string(),
      teamName: z.string(),
      teamStatus: TeamStatusSchema,
      memberRole: TeamMemberRoleSchema,
    }),
  ),
  statusDetail: z
    .object({
      requestedEventId: z.string().optional(),
      eventId: z.string().optional(),
      eventTitle: z.string().optional(),
      eventStatus: EventStatusSchema.optional(),
      teamName: z.string().optional(),
      teamStatus: TeamStatusSchema.optional(),
      reason: z.string(),
    })
    .nullable(),
  activeContext: z
    .object({
      team: z.object({
        id: z.string(),
        name: z.string(),
        status: TeamStatusSchema,
        memberRole: TeamMemberRoleSchema,
        joinedAt: z.string(),
      }),
      event: z.object({
        id: z.string(),
        slug: z.string(),
        title: z.string(),
        organizationName: z.string(),
        eventType: EventTypeSchema,
        status: EventStatusSchema,
        timerMode: TimerModeSchema,
        scheduledStartAt: z.string().nullable(),
        scheduledEndAt: z.string().nullable(),
        teamDurationSeconds: z.number().nullable(),
      }),
      metrics: z.object({
        availableLevelsCount: z.number(),
        completedLevelsCount: z.number(),
        progressPct: z.number(),
        totalEarnedPoints: z.number(),
        remainingMs: z.number().nullable(),
      }),
      announcements: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          bodyMarkdown: z.string(),
          severity: AnnouncementSeveritySchema,
          targetAudience: AnnouncementAudienceSchema,
          isPinned: z.boolean(),
          publishedAt: z.string(),
        }),
      ),
    })
    .nullable(),
});

export const TeamSubmissionsOverviewResponseSchema: z.ZodType<TeamSubmissionsOverviewResponse> =
  z.object({
    authorized: z.boolean(),
    reason: z.string().optional(),
    eventId: z.string().optional(),
    teamId: z.string().optional(),
    reviewUnlocked: z.boolean().optional(),
    submissions: z.array(
      z.object({
        id: z.string(),
        challengeId: z.string(),
        challengeTitle: z.string(),
        attemptNumber: z.number(),
        evaluationStatus: SubmissionEvalStatusSchema,
        rawScore: z.number(),
        awardedDelta: z.number(),
        feedback: z.string().nullable(),
        submittedAt: z.string(),
      }),
    ),
  });

const TeamReviewAttemptStatusSchema = z.enum([
  'correct',
  'incorrect',
  'partial',
  'pending_manual',
  'unattempted',
]);

export const TeamReviewSummaryResponseSchema: z.ZodType<TeamReviewSummaryResponse> = z.object({
  authorized: z.boolean(),
  reviewUnlocked: z.boolean(),
  reason: z.string().nullable().default(null),
  event: z
    .object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      eventType: EventTypeSchema,
    })
    .optional(),
  team: z
    .object({
      id: z.string(),
      name: z.string(),
    })
    .optional(),
  summary: z
    .object({
      totalEarnedPoints: z.number(),
      totalMaxPoints: z.number(),
      correctCount: z.number(),
      incorrectCount: z.number(),
      partialCount: z.number(),
      pendingCount: z.number(),
      unattemptedCount: z.number(),
      totalChallenges: z.number(),
    })
    .optional(),
  items: z.array(
    z.object({
      challengeId: z.string(),
      levelId: z.string(),
      levelCode: z.string(),
      levelTitle: z.string(),
      sortOrder: z.number(),
      title: z.string(),
      questionType: z.string(),
      evaluationMode: z.string(),
      maxPoints: z.number(),
      earnedPoints: z.number(),
      attemptsUsed: z.number(),
      attemptStatus: TeamReviewAttemptStatusSchema,
      submittedAnswerSummary: z.string().nullable(),
      expectedAnswerSummary: z.string().nullable(),
      feedback: z.string().nullable(),
      submittedAt: z.string().nullable(),
    }),
  ),
});
