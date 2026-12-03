import type {
  ActivitySubmissionStatus,
  ActivityType,
  AnnouncementAudience,
  AnnouncementSeverity,
  EvaluationMode,
  EventStaffRole,
  EventStatus,
  EventType,
  EventVisibility,
  HintPenaltyMode,
  LeaderboardVisibility,
  LevelCompletionRule,
  OrgRole,
  OrgStatus,
  ProgressionMode,
  QuestionType,
  RegistrationMode,
  ScoreSourceType,
  ScoringMode,
  StorageBucketKind,
  SubmissionEvalStatus,
  TeamChallengeStatus,
  TeamLevelStatus,
  TeamMemberRole,
  TeamMemberStatus,
  TeamStatus,
  TimerMode,
  UnlockPolicy,
  UnlockSource,
} from './domain';

/**
 * Strict JSON primitive/recursive types used across typed Supabase boundaries.
 */
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | { [key: string]: JsonValue | undefined } | Array<JsonValue>;
export type JsonObject = Record<string, JsonValue | undefined>;

interface DbRelationship {
  foreignKeyName: string;
  columns: Array<string>;
  isOneToOne?: boolean;
  referencedRelation: string;
  referencedColumns: Array<string>;
}

/**
 * Generated-aligned Supabase Database Contract matching `supabase/migrations/20261129000100`..`000700`.
 *
 * Security Note:
 * Internal server-only secret tables (`challenge_answer_configs`, `team_secrets`,
 * `team_join_attempts`) are deliberately omitted from the browser `Database`
 * contract because all client roles have `REVOKE ALL` on those tables.
 */
export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          display_name: string;
          email: string | null;
          is_platform_superadmin: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          display_name: string;
          email?: string | null;
          is_platform_superadmin?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          display_name?: string;
        };
        Relationships: Array<DbRelationship>;
      };
      organizations: {
        Row: {
          id: string;
          slug: string;
          name: string;
          status: OrgStatus;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          name: string;
          status?: OrgStatus;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          slug?: string;
          name?: string;
          status?: OrgStatus;
        };
        Relationships: Array<DbRelationship>;
      };
      organization_members: {
        Row: {
          id: string;
          organization_id: string;
          user_id: string;
          role: OrgRole;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          user_id: string;
          role: OrgRole;
          created_at?: string;
        };
        Update: {
          role?: OrgRole;
        };
        Relationships: Array<DbRelationship>;
      };
      events: {
        Row: {
          id: string;
          organization_id: string;
          slug: string;
          title: string;
          description: string;
          event_type: EventType;
          status: EventStatus;
          visibility: EventVisibility;
          leaderboard_visibility: LeaderboardVisibility;
          leaderboard_freeze_at: string | null;
          show_disqualified_on_board: boolean;
          public_show_members: boolean;
          registration_mode: RegistrationMode;
          lock_roster_on_start: boolean;
          min_team_size: number;
          max_team_size: number;
          timer_mode: TimerMode;
          scheduled_start_at: string | null;
          scheduled_end_at: string | null;
          actual_start_at: string | null;
          actual_end_at: string | null;
          paused_at: string | null;
          accumulated_pause_ms: number;
          team_duration_seconds: number | null;
          progression_mode: ProgressionMode;
          default_attempt_limit: number | null;
          default_cooldown_seconds: number;
          hint_penalty_mode: HintPenaltyMode;
          allow_negative_team_score: boolean;
          tie_breaker_config: JsonValue;
          scoring_config: JsonValue;
          version: number;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          slug: string;
          title: string;
          description?: string;
          event_type?: EventType;
          status?: EventStatus;
          visibility?: EventVisibility;
          leaderboard_visibility?: LeaderboardVisibility;
          leaderboard_freeze_at?: string | null;
          show_disqualified_on_board?: boolean;
          public_show_members?: boolean;
          registration_mode?: RegistrationMode;
          lock_roster_on_start?: boolean;
          min_team_size?: number;
          max_team_size?: number;
          timer_mode?: TimerMode;
          scheduled_start_at?: string | null;
          scheduled_end_at?: string | null;
          team_duration_seconds?: number | null;
          progression_mode?: ProgressionMode;
          default_attempt_limit?: number | null;
          default_cooldown_seconds?: number;
          hint_penalty_mode?: HintPenaltyMode;
          allow_negative_team_score?: boolean;
          tie_breaker_config?: JsonValue;
          scoring_config?: JsonValue;
          created_by?: string | null;
        };
        Update: {
          slug?: string;
          title?: string;
          description?: string;
          event_type?: EventType;
          status?: EventStatus;
          visibility?: EventVisibility;
          leaderboard_visibility?: LeaderboardVisibility;
          leaderboard_freeze_at?: string | null;
          show_disqualified_on_board?: boolean;
          public_show_members?: boolean;
          registration_mode?: RegistrationMode;
          lock_roster_on_start?: boolean;
          min_team_size?: number;
          max_team_size?: number;
          timer_mode?: TimerMode;
          scheduled_start_at?: string | null;
          scheduled_end_at?: string | null;
          team_duration_seconds?: number | null;
          progression_mode?: ProgressionMode;
          default_attempt_limit?: number | null;
          default_cooldown_seconds?: number;
          hint_penalty_mode?: HintPenaltyMode;
          allow_negative_team_score?: boolean;
          tie_breaker_config?: JsonValue;
          scoring_config?: JsonValue;
        };
        Relationships: Array<DbRelationship>;
      };
      event_staff: {
        Row: {
          id: string;
          event_id: string;
          user_id: string;
          role: EventStaffRole;
          assigned_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          user_id: string;
          role: EventStaffRole;
          assigned_by?: string | null;
          created_at?: string;
        };
        Update: {
          role?: EventStaffRole;
        };
        Relationships: Array<DbRelationship>;
      };
      event_leaderboard_signals: {
        Row: {
          event_id: string;
          version: number;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: Array<DbRelationship>;
      };
      teams: {
        Row: {
          id: string;
          event_id: string;
          name: string;
          normalized_name: string;
          status: TeamStatus;
          disqualification_reason: string | null;
          started_at: string | null;
          pause_baseline_ms: number;
          bonus_time_ms: number;
          completed_at: string | null;
          completion_elapsed_ms: number | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          name: string;
          status?: TeamStatus;
          disqualification_reason?: string | null;
          bonus_time_ms?: number;
          created_by?: string | null;
        };
        Update: {
          name?: string;
          status?: TeamStatus;
          disqualification_reason?: string | null;
          bonus_time_ms?: number;
        };
        Relationships: Array<DbRelationship>;
      };
      team_members: {
        Row: {
          id: string;
          event_id: string;
          team_id: string;
          user_id: string;
          member_role: TeamMemberRole;
          status: TeamMemberStatus;
          joined_at: string;
          removed_at: string | null;
        };
        Insert: {
          id?: string;
          event_id: string;
          team_id: string;
          user_id: string;
          member_role?: TeamMemberRole;
          status?: TeamMemberStatus;
          removed_at?: string | null;
        };
        Update: {
          member_role?: TeamMemberRole;
          status?: TeamMemberStatus;
          removed_at?: string | null;
        };
        Relationships: Array<DbRelationship>;
      };
      levels: {
        Row: {
          id: string;
          event_id: string;
          sort_order: number;
          code: string;
          title: string;
          description: string;
          story_narrative: string;
          is_published: boolean;
          unlock_policy: UnlockPolicy;
          unlock_threshold: JsonValue;
          completion_rule: LevelCompletionRule;
          required_solve_count: number | null;
          level_bonus_points: number;
          time_limit_seconds: number | null;
          version: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          sort_order: number;
          code: string;
          title: string;
          description?: string;
          story_narrative?: string;
          is_published?: boolean;
          unlock_policy?: UnlockPolicy;
          unlock_threshold?: JsonValue;
          completion_rule?: LevelCompletionRule;
          required_solve_count?: number | null;
          level_bonus_points?: number;
          time_limit_seconds?: number | null;
        };
        Update: {
          sort_order?: number;
          code?: string;
          title?: string;
          description?: string;
          story_narrative?: string;
          is_published?: boolean;
          unlock_policy?: UnlockPolicy;
          unlock_threshold?: JsonValue;
          completion_rule?: LevelCompletionRule;
          required_solve_count?: number | null;
          level_bonus_points?: number;
          time_limit_seconds?: number | null;
        };
        Relationships: Array<DbRelationship>;
      };
      challenges: {
        Row: {
          id: string;
          event_id: string;
          level_id: string;
          sort_order: number;
          title: string;
          instructions: string;
          prompt_markdown: string;
          code_snippet: string | null;
          code_language: string | null;
          question_type: QuestionType;
          options_json: JsonValue | null;
          evaluation_mode: EvaluationMode;
          difficulty: string;
          is_required: boolean;
          is_published: boolean;
          advance_on_manual_submit: boolean;
          show_partial_count: boolean;
          max_points: number;
          scoring_mode: ScoringMode;
          scoring_params: JsonValue;
          attempt_limit: number | null;
          cooldown_seconds: number | null;
          time_limit_seconds: number | null;
          allow_resubmit_after_solve: boolean;
          challenge_config: JsonValue;
          version: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          level_id: string;
          sort_order: number;
          title: string;
          instructions?: string;
          prompt_markdown: string;
          code_snippet?: string | null;
          code_language?: string | null;
          question_type: QuestionType;
          options_json?: JsonValue | null;
          evaluation_mode?: EvaluationMode;
          difficulty?: string;
          is_required?: boolean;
          is_published?: boolean;
          advance_on_manual_submit?: boolean;
          show_partial_count?: boolean;
          max_points: number;
          scoring_mode?: ScoringMode;
          scoring_params?: JsonValue;
          attempt_limit?: number | null;
          cooldown_seconds?: number | null;
          time_limit_seconds?: number | null;
          allow_resubmit_after_solve?: boolean;
          challenge_config?: JsonValue;
        };
        Update: {
          sort_order?: number;
          title?: string;
          instructions?: string;
          prompt_markdown?: string;
          code_snippet?: string | null;
          code_language?: string | null;
          question_type?: QuestionType;
          options_json?: JsonValue | null;
          evaluation_mode?: EvaluationMode;
          difficulty?: string;
          is_required?: boolean;
          is_published?: boolean;
          advance_on_manual_submit?: boolean;
          show_partial_count?: boolean;
          max_points?: number;
          scoring_mode?: ScoringMode;
          scoring_params?: JsonValue;
          attempt_limit?: number | null;
          cooldown_seconds?: number | null;
          time_limit_seconds?: number | null;
          allow_resubmit_after_solve?: boolean;
          challenge_config?: JsonValue;
        };
        Relationships: Array<DbRelationship>;
      };
      hints: {
        Row: {
          id: string;
          event_id: string;
          challenge_id: string;
          sort_order: number;
          title: string;
          penalty_points: number;
          unlock_after_attempts: number;
          unlock_after_seconds: number;
          is_published: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          challenge_id: string;
          sort_order: number;
          title: string;
          penalty_points?: number;
          unlock_after_attempts?: number;
          unlock_after_seconds?: number;
          is_published?: boolean;
        };
        Update: {
          sort_order?: number;
          title?: string;
          penalty_points?: number;
          unlock_after_attempts?: number;
          unlock_after_seconds?: number;
          is_published?: boolean;
        };
        Relationships: Array<DbRelationship>;
      };
      hint_contents: {
        Row: {
          hint_id: string;
          event_id: string;
          content_markdown: string;
          updated_at: string;
        };
        Insert: {
          hint_id: string;
          event_id: string;
          content_markdown: string;
        };
        Update: {
          content_markdown?: string;
        };
        Relationships: Array<DbRelationship>;
      };
      team_level_states: {
        Row: {
          id: string;
          event_id: string;
          team_id: string;
          level_id: string;
          status: TeamLevelStatus;
          unlocked_at: string | null;
          pause_baseline_ms: number;
          unlock_source: UnlockSource | null;
          unlocked_by_user_id: string | null;
          completed_at: string | null;
          bonus_awarded: boolean;
        };
        Insert: never;
        Update: never;
        Relationships: Array<DbRelationship>;
      };
      team_challenge_states: {
        Row: {
          id: string;
          event_id: string;
          team_id: string;
          challenge_id: string;
          attempts_used: number;
          status: TeamChallengeStatus;
          best_awarded_points: number;
          total_hint_penalty: number;
          first_attempted_at: string | null;
          last_submitted_at: string | null;
          solved_at: string | null;
          solved_submission_id: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: Array<DbRelationship>;
      };
      team_hint_unlocks: {
        Row: {
          id: string;
          event_id: string;
          team_id: string;
          hint_id: string;
          idempotency_key: string;
          unlocked_by_user_id: string;
          penalty_applied: number;
          unlocked_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: Array<DbRelationship>;
      };
      submissions: {
        Row: {
          id: string;
          event_id: string;
          team_id: string;
          challenge_id: string;
          submitted_by_user_id: string;
          idempotency_key: string;
          attempt_number: number;
          payload: JsonValue;
          evaluation_status: SubmissionEvalStatus;
          raw_score: number;
          awarded_delta: number;
          feedback: string | null;
          graded_by_user_id: string | null;
          graded_at: string | null;
          effective_elapsed_ms: number;
          submitted_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: Array<DbRelationship>;
      };
      score_events: {
        Row: {
          id: string;
          event_id: string;
          team_id: string;
          source_type: ScoreSourceType;
          source_ref_id: string | null;
          idempotency_key: string;
          points_delta: number;
          effective_elapsed_ms: number;
          reason: string;
          actor_user_id: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: Array<DbRelationship>;
      };
      team_score_snapshots: {
        Row: {
          team_id: string;
          event_id: string;
          raw_ledger_sum: number;
          effective_score: number;
          solved_count: number;
          levels_completed_count: number;
          hints_used_count: number;
          wrong_attempts_count: number;
          last_scoring_at: string | null;
          last_scoring_elapsed_ms: number | null;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: Array<DbRelationship>;
      };
      announcements: {
        Row: {
          id: string;
          event_id: string;
          title: string;
          body_markdown: string;
          severity: AnnouncementSeverity;
          target_audience: AnnouncementAudience;
          target_team_id: string | null;
          is_pinned: boolean;
          created_by: string | null;
          published_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          title: string;
          body_markdown: string;
          severity?: AnnouncementSeverity;
          target_audience?: AnnouncementAudience;
          target_team_id?: string | null;
          is_pinned?: boolean;
          created_by?: string | null;
        };
        Update: {
          title?: string;
          body_markdown?: string;
          severity?: AnnouncementSeverity;
          target_audience?: AnnouncementAudience;
          target_team_id?: string | null;
          is_pinned?: boolean;
        };
        Relationships: Array<DbRelationship>;
      };
      audit_logs: {
        Row: {
          id: string;
          organization_id: string | null;
          event_id: string | null;
          actor_user_id: string | null;
          actor_role: string;
          action: string;
          target_type: string;
          target_id: string | null;
          before_state: JsonValue | null;
          after_state: JsonValue | null;
          metadata: JsonValue;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: Array<DbRelationship>;
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_platform_superadmin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_org_member: {
        Args: { p_org_id: string };
        Returns: boolean;
      };
      is_org_admin: {
        Args: { p_org_id: string };
        Returns: boolean;
      };
      is_org_owner: {
        Args: { p_org_id: string };
        Returns: boolean;
      };
      has_event_role: {
        Args: { p_event_id: string; p_roles: Array<EventStaffRole> };
        Returns: boolean;
      };
      my_active_team_id: {
        Args: { p_event_id: string };
        Returns: string | null;
      };
      is_level_unlocked_for_user: {
        Args: { p_event_id: string; p_level_id: string };
        Returns: boolean;
      };
      can_view_profile: {
        Args: { p_profile_id: string };
        Returns: boolean;
      };
      can_read_event_leaderboard: {
        Args: { p_event_id: string };
        Returns: boolean;
      };
      rpc_get_server_time: {
        Args: Record<string, never>;
        Returns: string;
      };
      rpc_resolve_team_portal_context: {
        Args: { p_event_id?: string | null };
        Returns: JsonValue;
      };
      rpc_get_team_submissions_overview: {
        Args: { p_event_id?: string | null };
        Returns: JsonValue;
      };
      rpc_get_team_levels: {
        Args: { p_event_id?: string | null };
        Returns: JsonValue;
      };
      rpc_get_team_level_detail: {
        Args: { p_level_id: string; p_event_id?: string | null };
        Returns: JsonValue;
      };
      rpc_validate_challenge_response: {
        Args: {
          p_event_id: string;
          p_challenge_id: string;
          p_idempotency_key: string;
          p_payload: JsonValue;
        };
        Returns: JsonValue;
      };
      rpc_unlock_challenge_hint: {
        Args: {
          p_event_id: string;
          p_hint_id: string;
          p_idempotency_key: string;
        };
        Returns: JsonValue;
      };
      rpc_admin_list_manageable_events: {
        Args: Record<string, never>;
        Returns: JsonValue;
      };
      rpc_admin_get_builder_workspace: {
        Args: { p_event_id: string };
        Returns: JsonValue;
      };
      rpc_admin_upsert_level: {
        Args: { p_event_id: string; p_level_data: JsonValue };
        Returns: JsonValue;
      };
      rpc_admin_reorder_levels: {
        Args: { p_event_id: string; p_ordered_level_ids: Array<string> };
        Returns: JsonValue;
      };
      rpc_admin_upsert_challenge: {
        Args: {
          p_event_id: string;
          p_level_id: string;
          p_challenge_meta: JsonValue;
          p_answer_config: JsonValue;
        };
        Returns: JsonValue;
      };
      rpc_admin_reorder_challenges: {
        Args: {
          p_event_id: string;
          p_level_id: string;
          p_ordered_challenge_ids: Array<string>;
        };
        Returns: JsonValue;
      };
      rpc_admin_set_challenge_published: {
        Args: {
          p_event_id: string;
          p_challenge_id: string;
          p_is_published: boolean;
        };
        Returns: JsonValue;
      };
      rpc_admin_upsert_hint: {
        Args: {
          p_event_id: string;
          p_challenge_id: string;
          p_hint_meta: JsonValue;
          p_content_markdown: string;
        };
        Returns: JsonValue;
      };
      rpc_get_team_activities: {
        Args: { p_event_id?: string | null };
        Returns: JsonValue;
      };
      rpc_get_team_activity_detail: {
        Args: { p_activity_id: string; p_event_id?: string | null };
        Returns: JsonValue;
      };
      rpc_save_or_submit_activity: {
        Args: {
          p_event_id: string;
          p_activity_id: string;
          p_idempotency_key: string;
          p_mode: 'draft' | 'submit';
          p_response_data: JsonValue;
          p_external_links: JsonValue;
          p_attached_file_ids: Array<string>;
        };
        Returns: JsonValue;
      };
      rpc_admin_list_activities: {
        Args: { p_event_id: string };
        Returns: JsonValue;
      };
      rpc_admin_upsert_activity: {
        Args: { p_event_id: string; p_activity_data: JsonValue };
        Returns: JsonValue;
      };
      rpc_admin_set_activity_published: {
        Args: { p_event_id: string; p_activity_id: string; p_is_published: boolean };
        Returns: JsonValue;
      };
      rpc_admin_import_activity_drafts: {
        Args: { p_event_id: string; p_import_payload: JsonValue };
        Returns: JsonValue;
      };
      rpc_admin_list_grading_queue: {
        Args: { p_event_id: string };
        Returns: JsonValue;
      };
      rpc_admin_grade_challenge_submission: {
        Args: {
          p_event_id: string;
          p_submission_id: string;
          p_awarded_score: number;
          p_evaluation_status: string;
          p_feedback?: string;
        };
        Returns: JsonValue;
      };
      rpc_admin_evaluate_activity_submission: {
        Args: {
          p_event_id: string;
          p_submission_id: string;
          p_manual_score: number | null;
          p_status: string;
          p_rubric_scores?: JsonValue;
          p_comments?: string;
          p_release_result?: boolean;
        };
        Returns: JsonValue;
      };
      rpc_admin_adjust_team_score: {
        Args: {
          p_event_id: string;
          p_team_id: string;
          p_points_delta: number;
          p_reason: string;
          p_idempotency_key: string;
        };
        Returns: JsonValue;
      };
      rpc_admin_get_scoring_ledger: {
        Args: { p_event_id: string };
        Returns: JsonValue;
      };
      rpc_admin_delete_submission_entry: {
        Args: {
          p_event_id: string;
          p_entry_kind: 'activity' | 'challenge';
          p_submission_id: string;
        };
        Returns: JsonValue;
      };
      rpc_admin_prune_old_submissions: {
        Args: { p_event_id: string; p_team_id?: string | null };
        Returns: JsonValue;
      };
      rpc_list_public_events: {
        Args: Record<string, never>;
        Returns: JsonValue;
      };
      rpc_create_team_with_join_code: {
        Args: { p_event_slug: string; p_team_name: string };
        Returns: JsonValue;
      };
      rpc_join_team_with_code: {
        Args: { p_event_slug: string; p_team_name: string; p_join_code: string };
        Returns: JsonValue;
      };
      rpc_complete_team_event: {
        Args: { p_event_id: string };
        Returns: JsonValue;
      };
      rpc_get_team_voting_state: {
        Args: { p_event_id?: string | null };
        Returns: JsonValue;
      };
      rpc_submit_peer_votes: {
        Args: { p_event_id: string; p_votes: JsonValue };
        Returns: JsonValue;
      };
      rpc_get_student_profile: {
        Args: Record<string, never>;
        Returns: JsonValue;
      };
      rpc_get_event_leaderboard: {
        Args: { p_event_slug: string };
        Returns: JsonValue;
      };
      rpc_admin_create_or_update_event: {
        Args: { p_event_id?: string | null; p_event_data?: JsonValue };
        Returns: JsonValue;
      };
      rpc_admin_provision_event_template: {
        Args: { p_event_id: string; p_template: JsonValue };
        Returns: JsonValue;
      };
      rpc_admin_delete_event: {
        Args: { p_event_id: string };
        Returns: JsonValue;
      };
      rpc_admin_get_event_overview: {
        Args: { p_event_id: string };
        Returns: JsonValue;
      };
      rpc_join_team_by_code: {
        Args: { p_join_code: string; p_event_id?: string | null };
        Returns: JsonValue;
      };
      rpc_get_my_team_invite_info: {
        Args: { p_event_id: string };
        Returns: JsonValue;
      };
      rpc_storage_soft_delete_object: {
        Args: { p_file_id: string; p_reason?: string };
        Returns: JsonValue;
      };
      rpc_advance_blind_level: {
        Args: { p_event_id: string; p_level_id: string };
        Returns: JsonValue;
      };
      rpc_get_team_review_summary: {
        Args: { p_event_id?: string | null };
        Returns: JsonValue;
      };
      rpc_admin_list_cleanup_directory: {
        Args: Record<string, never>;
        Returns: JsonValue;
      };
      rpc_admin_cleanup_leaderboard: {
        Args: { p_event_id?: string | null };
        Returns: JsonValue;
      };
      rpc_admin_cleanup_users: {
        Args: { p_mode?: string; p_user_ids?: Array<string> | null };
        Returns: JsonValue;
      };
    };
    Enums: {
      activity_type: ActivityType;
      activity_submission_status: ActivitySubmissionStatus;
      storage_bucket_kind: StorageBucketKind;
      org_status: OrgStatus;
      org_role: OrgRole;
      event_type: EventType;
      event_status: EventStatus;
      event_visibility: EventVisibility;
      leaderboard_visibility: LeaderboardVisibility;
      registration_mode: RegistrationMode;
      timer_mode: TimerMode;
      progression_mode: ProgressionMode;
      hint_penalty_mode: HintPenaltyMode;
      event_staff_role: EventStaffRole;
      team_status: TeamStatus;
      team_member_role: TeamMemberRole;
      team_member_status: TeamMemberStatus;
      unlock_policy: UnlockPolicy;
      level_completion_rule: LevelCompletionRule;
      team_level_status: TeamLevelStatus;
      unlock_source: UnlockSource;
      question_type: QuestionType;
      evaluation_mode: EvaluationMode;
      scoring_mode: ScoringMode;
      team_challenge_status: TeamChallengeStatus;
      submission_eval_status: SubmissionEvalStatus;
      score_source_type: ScoreSourceType;
      announcement_severity: AnnouncementSeverity;
      announcement_audience: AnnouncementAudience;
    };
    CompositeTypes: Record<string, never>;
  };
}
