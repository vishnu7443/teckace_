import { z } from 'zod';
import type {
  AdminEventOverviewResponse,
  CreateTeamResult,
  EventLeaderboardResponse,
  JoinTeamResult,
  PublicEventSummary,
  StudentProfileResponse,
  TeamInviteInfoResponse,
  TeamVotingStateResponse,
} from '@/types/campus';

const EventStatusSchema = z.enum(['draft', 'published', 'live', 'paused', 'closed', 'archived']);
const LeaderboardVisibilitySchema = z.enum([
  'hidden',
  'admins_only',
  'participants_only',
  'public',
]);
const TeamStatusSchema = z.enum(['registered', 'active', 'disqualified', 'withdrawn']);
const TeamMemberRoleSchema = z.enum(['captain', 'member']);

export const PublicEventsResponseSchema: z.ZodType<{ events: Array<PublicEventSummary> }> =
  z.object({
    events: z.array(
      z.object({
        id: z.string(),
        slug: z.string(),
        title: z.string(),
        description: z.string(),
        eventType: z.string(),
        status: EventStatusSchema,
        leaderboardVisibility: LeaderboardVisibilitySchema,
        minTeamSize: z.number().int(),
        maxTeamSize: z.number().int(),
        peerVotingOpen: z.boolean(),
        scheduledStartAt: z.string().nullable(),
        scheduledEndAt: z.string().nullable(),
        organizationName: z.string(),
        teamCount: z.number().int(),
        myTeamId: z.string().nullable(),
        myTeamName: z.string().nullable(),
      }),
    ),
  });

export const CreateTeamResultSchema: z.ZodType<CreateTeamResult> = z.object({
  eventId: z.string(),
  teamId: z.string(),
  teamName: z.string(),
  joinCode: z.string(),
  minTeamSize: z.number().int(),
  maxTeamSize: z.number().int(),
});

export const JoinTeamResultSchema: z.ZodType<JoinTeamResult> = z.object({
  joined: z.boolean(),
  eventId: z.string(),
  eventSlug: z.string().optional(),
  eventTitle: z.string().optional(),
  teamId: z.string(),
  teamName: z.string(),
  memberCount: z.number().int(),
  minTeamSize: z.number().int(),
  maxTeamSize: z.number().int(),
});

export const TeamInviteInfoResponseSchema: z.ZodType<TeamInviteInfoResponse> = z.object({
  authorized: z.boolean(),
  isCaptain: z.boolean().optional(),
  shareJoinCode: z.string().nullable().optional(),
  minTeamSize: z.number().int().optional(),
  maxTeamSize: z.number().int().optional(),
  memberCount: z.number().int().optional(),
  members: z
    .array(
      z.object({
        userId: z.string(),
        displayName: z.string(),
        email: z.string().nullable(),
        memberRole: TeamMemberRoleSchema,
      }),
    )
    .default([]),
});

export const TeamVotingStateResponseSchema: z.ZodType<TeamVotingStateResponse> = z.object({
  authorized: z.boolean(),
  reason: z.string().optional(),
  votingOpen: z.boolean().optional(),
  teamCompleted: z.boolean().optional(),
  hasSubmissions: z.boolean().optional(),
  event: z
    .object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      status: EventStatusSchema,
      peerVotingOpen: z.boolean(),
      minTeamSize: z.number().int(),
      maxTeamSize: z.number().int(),
    })
    .optional(),
  team: z
    .object({
      id: z.string(),
      name: z.string(),
      effectiveScore: z.number(),
      completedAt: z.string().nullable(),
    })
    .optional(),
  members: z
    .array(
      z.object({
        orderIndex: z.number().int(),
        userId: z.string(),
        displayName: z.string(),
        email: z.string().nullable(),
        rollNumber: z.string().nullable(),
        memberRole: TeamMemberRoleSchema,
        isSelf: z.boolean(),
        myVoteRating: z.number().int().nullable(),
        myVoteComment: z.string(),
        peerRatingAvg: z.number(),
        peerMultiplier: z.number(),
        individualScore: z.number(),
        votesReceivedCount: z.number().int(),
        votesCastCount: z.number().int(),
      }),
    )
    .default([]),
});

export const StudentProfileResponseSchema: z.ZodType<StudentProfileResponse> = z.object({
  profile: z.object({
    userId: z.string(),
    displayName: z.string(),
    email: z.string().nullable(),
    rollNumber: z.string().nullable(),
    careerIndividualScore: z.number(),
    eventsParticipatedCount: z.number().int(),
    averagePeerMultiplier: z.number(),
  }),
  teamHistory: z.array(
    z.object({
      eventId: z.string(),
      eventSlug: z.string(),
      eventTitle: z.string(),
      eventStatus: EventStatusSchema,
      teamId: z.string(),
      teamName: z.string(),
      teamStatus: TeamStatusSchema,
      memberRole: TeamMemberRoleSchema,
      joinedAt: z.string(),
      memberCount: z.number().int(),
      teamScore: z.number(),
      peerRatingAvg: z.number(),
      peerMultiplier: z.number(),
      individualScore: z.number(),
      votesReceivedCount: z.number().int(),
      teammates: z.array(
        z.object({
          displayName: z.string(),
          email: z.string().nullable(),
          memberRole: TeamMemberRoleSchema,
        }),
      ),
    }),
  ),
});

export const EventLeaderboardResponseSchema: z.ZodType<EventLeaderboardResponse> = z.object({
  authorized: z.boolean(),
  reason: z.string().optional(),
  event: z
    .object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      status: EventStatusSchema,
      minTeamSize: z.number().int(),
      maxTeamSize: z.number().int(),
      peerVotingOpen: z.boolean(),
    })
    .optional(),
  teamStandings: z
    .array(
      z.object({
        rank: z.number().int(),
        teamId: z.string(),
        teamName: z.string(),
        teamStatus: TeamStatusSchema,
        memberCount: z.number().int(),
        effectiveScore: z.number(),
        solvedCount: z.number().int(),
        levelsCompletedCount: z.number().int(),
        completedAt: z.string().nullable(),
        lastScoringElapsedMs: z.number().nullable(),
      }),
    )
    .default([]),
  individualStandings: z
    .array(
      z.object({
        rank: z.number().int(),
        userId: z.string(),
        displayName: z.string(),
        email: z.string().nullable(),
        rollNumber: z.string().nullable(),
        teamId: z.string(),
        teamName: z.string(),
        teamScore: z.number(),
        peerRatingAvg: z.number(),
        peerMultiplier: z.number(),
        individualScore: z.number(),
        careerIndividualScore: z.number(),
        votesReceivedCount: z.number().int(),
      }),
    )
    .default([]),
});

export const AdminEventOverviewResponseSchema: z.ZodType<AdminEventOverviewResponse> = z.object({
  event: z.object({
    id: z.string(),
    slug: z.string(),
    title: z.string(),
    description: z.string(),
    status: EventStatusSchema,
    leaderboardVisibility: LeaderboardVisibilitySchema,
    minTeamSize: z.number().int(),
    maxTeamSize: z.number().int(),
    peerVotingOpen: z.boolean(),
  }),
  teams: z.array(
    z.object({
      teamId: z.string(),
      teamName: z.string(),
      status: TeamStatusSchema,
      memberCount: z.number().int(),
      effectiveScore: z.number(),
      completedAt: z.string().nullable(),
      votesCastCount: z.number().int(),
    }),
  ),
  campusRoster: z.array(
    z.object({
      userId: z.string(),
      displayName: z.string(),
      email: z.string().nullable(),
      rollNumber: z.string().nullable(),
      careerIndividualScore: z.number(),
      eventsParticipatedCount: z.number().int(),
    }),
  ),
});
