import type { EventStatus, LeaderboardVisibility, TeamMemberRole, TeamStatus } from './domain';

export interface PublicEventSummary {
  id: string;
  slug: string;
  title: string;
  description: string;
  eventType: string;
  status: EventStatus;
  leaderboardVisibility: LeaderboardVisibility;
  minTeamSize: number;
  maxTeamSize: number;
  peerVotingOpen: boolean;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  organizationName: string;
  teamCount: number;
  myTeamId: string | null;
  myTeamName: string | null;
}

export interface CreateTeamResult {
  eventId: string;
  teamId: string;
  teamName: string;
  joinCode: string;
  minTeamSize: number;
  maxTeamSize: number;
}

export interface EventCompletionNoticePayload {
  kind: 'auto_released' | 'pending_admin';
  eventTitle: string;
  teamName: string;
  score: number | null;
  sourceLabel?: string;
}

export interface JoinTeamResult {
  joined: boolean;
  eventId: string;
  eventSlug?: string;
  eventTitle?: string;
  teamId: string;
  teamName: string;
  memberCount: number;
  minTeamSize: number;
  maxTeamSize: number;
}

export interface TeamInviteMemberSummary {
  userId: string;
  displayName: string;
  email: string | null;
  memberRole: TeamMemberRole;
}

export interface TeamInviteInfoResponse {
  authorized: boolean;
  isCaptain?: boolean;
  shareJoinCode?: string | null;
  minTeamSize?: number;
  maxTeamSize?: number;
  memberCount?: number;
  members: Array<TeamInviteMemberSummary>;
}

export interface PeerVotingMemberItem {
  orderIndex: number;
  userId: string;
  displayName: string;
  email: string | null;
  rollNumber: string | null;
  memberRole: TeamMemberRole;
  isSelf: boolean;
  myVoteRating: number | null;
  myVoteComment: string;
  peerRatingAvg: number;
  peerMultiplier: number;
  individualScore: number;
  votesReceivedCount: number;
  votesCastCount: number;
}

export interface TeamVotingStateResponse {
  authorized: boolean;
  reason?: string;
  votingOpen?: boolean;
  teamCompleted?: boolean;
  hasSubmissions?: boolean;
  event?: {
    id: string;
    slug: string;
    title: string;
    status: EventStatus;
    peerVotingOpen: boolean;
    minTeamSize: number;
    maxTeamSize: number;
  };
  team?: {
    id: string;
    name: string;
    effectiveScore: number;
    completedAt: string | null;
  };
  members: Array<PeerVotingMemberItem>;
}

export interface StudentPastTeamEntry {
  eventId: string;
  eventSlug: string;
  eventTitle: string;
  eventStatus: EventStatus;
  teamId: string;
  teamName: string;
  teamStatus: TeamStatus;
  memberRole: TeamMemberRole;
  joinedAt: string;
  memberCount: number;
  teamScore: number;
  peerRatingAvg: number;
  peerMultiplier: number;
  individualScore: number;
  votesReceivedCount: number;
  teammates: Array<{
    displayName: string;
    email: string | null;
    memberRole: TeamMemberRole;
  }>;
}

export interface StudentProfileResponse {
  profile: {
    userId: string;
    displayName: string;
    email: string | null;
    rollNumber: string | null;
    careerIndividualScore: number;
    eventsParticipatedCount: number;
    averagePeerMultiplier: number;
  };
  teamHistory: Array<StudentPastTeamEntry>;
}

export interface DualLeaderboardTeamRow {
  rank: number;
  teamId: string;
  teamName: string;
  teamStatus: TeamStatus;
  memberCount: number;
  effectiveScore: number;
  solvedCount: number;
  levelsCompletedCount: number;
  completedAt: string | null;
  lastScoringElapsedMs: number | null;
}

export interface DualLeaderboardIndividualRow {
  rank: number;
  userId: string;
  displayName: string;
  email: string | null;
  rollNumber: string | null;
  teamId: string;
  teamName: string;
  teamScore: number;
  peerRatingAvg: number;
  peerMultiplier: number;
  individualScore: number;
  careerIndividualScore: number;
  votesReceivedCount: number;
}

export interface EventLeaderboardResponse {
  authorized: boolean;
  reason?: string;
  event?: {
    id: string;
    slug: string;
    title: string;
    status: EventStatus;
    minTeamSize: number;
    maxTeamSize: number;
    peerVotingOpen: boolean;
  };
  teamStandings: Array<DualLeaderboardTeamRow>;
  individualStandings: Array<DualLeaderboardIndividualRow>;
}

export interface AdminEventOverviewResponse {
  event: {
    id: string;
    slug: string;
    title: string;
    description: string;
    status: EventStatus;
    leaderboardVisibility: LeaderboardVisibility;
    minTeamSize: number;
    maxTeamSize: number;
    peerVotingOpen: boolean;
  };
  teams: Array<{
    teamId: string;
    teamName: string;
    status: TeamStatus;
    memberCount: number;
    effectiveScore: number;
    completedAt: string | null;
    votesCastCount: number;
  }>;
  campusRoster: Array<{
    userId: string;
    displayName: string;
    email: string | null;
    rollNumber: string | null;
    careerIndividualScore: number;
    eventsParticipatedCount: number;
  }>;
}
