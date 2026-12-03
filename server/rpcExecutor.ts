import type { PostgresGateway } from './db.ts';

type RpcArgs = Record<string, unknown>;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optionalUuid(val: unknown): string | null {
  if (val === null || val === undefined || val === '') {
    return null;
  }
  if (typeof val !== 'string' || !UUID_REGEX.test(val)) {
    throw new RpcBadRequestError('Expected valid UUID parameter');
  }
  return val;
}

function requiredUuid(val: unknown, name: string): string {
  const parsed = optionalUuid(val);
  if (!parsed) {
    throw new RpcBadRequestError(`Missing required UUID parameter: ${name}`);
  }
  return parsed;
}

function requiredUuidArray(val: unknown, name: string): Array<string> {
  if (!Array.isArray(val)) {
    throw new RpcBadRequestError(`Expected UUID array for ${name}`);
  }
  return val.map((item) => requiredUuid(item, name));
}

function optionalUuidArray(val: unknown, name: string): Array<string> {
  if (val === null || val === undefined) {
    return [];
  }
  return requiredUuidArray(val, name);
}

function requiredString(val: unknown, name: string): string {
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new RpcBadRequestError(`${name} must be a non-empty string`);
  }
  return val;
}

function optionalString(val: unknown): string {
  return typeof val === 'string' ? val : '';
}

function requiredFiniteNumber(val: unknown, name: string): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new RpcBadRequestError(`${name} must be a finite number`);
  }
  return val;
}

function optionalFiniteNumber(val: unknown, name: string): number | null {
  if (val === null || val === undefined) {
    return null;
  }
  return requiredFiniteNumber(val, name);
}

function asJsonString(val: unknown, fallback = '{}'): string {
  if (val === undefined || val === null) {
    return fallback;
  }
  return JSON.stringify(val);
}

export class RpcBadRequestError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'RpcBadRequestError';
  }
}

export class RpcNotFoundError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'RpcNotFoundError';
  }
}

async function callSingleDataRpc(
  gateway: PostgresGateway,
  role: 'anon' | 'authenticated',
  userId: string | undefined,
  sql: string,
  params: Array<unknown> = [],
): Promise<unknown> {
  return gateway.asRole({ role, userId }, async (c) => {
    const res = await c.query(sql, params);
    return res.rows[0]?.data;
  });
}

interface AllowlistedRpcSpec {
  allowAnon: boolean;
  execute: (
    gateway: PostgresGateway,
    role: 'anon' | 'authenticated',
    userId: string | undefined,
    args: RpcArgs,
  ) => Promise<unknown>;
}

const RPC_ALLOWLIST: Readonly<Record<string, AllowlistedRpcSpec>> = {
  rpc_get_server_time: {
    allowAnon: true,
    execute: (gateway, role, userId) =>
      callSingleDataRpc(gateway, role, userId, 'SELECT public.rpc_get_server_time() AS data'),
  },
  rpc_resolve_team_portal_context: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_resolve_team_portal_context($1::uuid) AS data',
        [optionalUuid(args.p_event_id)],
      ),
  },
  rpc_get_team_submissions_overview: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_get_team_submissions_overview($1::uuid) AS data',
        [optionalUuid(args.p_event_id)],
      ),
  },
  rpc_get_team_review_summary: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_get_team_review_summary($1::uuid) AS data',
        [optionalUuid(args.p_event_id)],
      ),
  },
  rpc_get_team_levels: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_get_team_levels($1::uuid) AS data',
        [optionalUuid(args.p_event_id)],
      ),
  },
  rpc_get_team_level_detail: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_get_team_level_detail($1::uuid, $2::uuid) AS data',
        [requiredUuid(args.p_level_id, 'p_level_id'), optionalUuid(args.p_event_id)],
      ),
  },
  rpc_validate_challenge_response: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_validate_challenge_response($1::uuid, $2::uuid, $3::uuid, $4::jsonb) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredUuid(args.p_challenge_id, 'p_challenge_id'),
          requiredUuid(args.p_idempotency_key, 'p_idempotency_key'),
          asJsonString(args.p_payload),
        ],
      ),
  },
  rpc_unlock_challenge_hint: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_unlock_challenge_hint($1::uuid, $2::uuid, $3::uuid) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredUuid(args.p_hint_id, 'p_hint_id'),
          requiredUuid(args.p_idempotency_key, 'p_idempotency_key'),
        ],
      ),
  },
  rpc_admin_list_manageable_events: {
    allowAnon: false,
    execute: (gateway, role, userId) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_list_manageable_events() AS data',
      ),
  },
  rpc_admin_get_builder_workspace: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_get_builder_workspace($1::uuid) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id')],
      ),
  },
  rpc_admin_upsert_level: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_upsert_level($1::uuid, $2::jsonb) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id'), asJsonString(args.p_level_data)],
      ),
  },
  rpc_admin_reorder_levels: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_reorder_levels($1::uuid, $2::uuid[]) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredUuidArray(args.p_ordered_level_ids, 'p_ordered_level_ids'),
        ],
      ),
  },
  rpc_admin_upsert_challenge: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_upsert_challenge($1::uuid, $2::uuid, $3::jsonb, $4::jsonb) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredUuid(args.p_level_id, 'p_level_id'),
          asJsonString(args.p_challenge_meta),
          asJsonString(args.p_answer_config),
        ],
      ),
  },
  rpc_admin_reorder_challenges: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_reorder_challenges($1::uuid, $2::uuid, $3::uuid[]) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredUuid(args.p_level_id, 'p_level_id'),
          requiredUuidArray(args.p_ordered_challenge_ids, 'p_ordered_challenge_ids'),
        ],
      ),
  },
  rpc_admin_set_challenge_published: {
    allowAnon: false,
    execute: (gateway, role, userId, args) => {
      if (typeof args.p_is_published !== 'boolean') {
        throw new RpcBadRequestError('p_is_published must be boolean');
      }
      return callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_set_challenge_published($1::uuid, $2::uuid, $3::boolean) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredUuid(args.p_challenge_id, 'p_challenge_id'),
          args.p_is_published,
        ],
      );
    },
  },
  rpc_admin_upsert_hint: {
    allowAnon: false,
    execute: (gateway, role, userId, args) => {
      if (typeof args.p_content_markdown !== 'string') {
        throw new RpcBadRequestError('p_content_markdown must be a string');
      }
      return callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_upsert_hint($1::uuid, $2::uuid, $3::jsonb, $4::text) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredUuid(args.p_challenge_id, 'p_challenge_id'),
          asJsonString(args.p_hint_meta),
          args.p_content_markdown,
        ],
      );
    },
  },
  // Phase 5 Universal Activity, Submission, Evaluation & Storage RPCs
  rpc_get_team_activities: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_get_team_activities($1::uuid) AS data',
        [optionalUuid(args.p_event_id)],
      ),
  },
  rpc_get_team_activity_detail: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_get_team_activity_detail($1::uuid, $2::uuid) AS data',
        [requiredUuid(args.p_activity_id, 'p_activity_id'), optionalUuid(args.p_event_id)],
      ),
  },
  rpc_save_or_submit_activity: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_save_or_submit_activity($1::uuid, $2::uuid, $3::uuid, $4::text, $5::jsonb, $6::jsonb, $7::uuid[]) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredUuid(args.p_activity_id, 'p_activity_id'),
          requiredUuid(args.p_idempotency_key, 'p_idempotency_key'),
          requiredString(args.p_mode, 'p_mode'),
          asJsonString(args.p_response_data, '{}'),
          asJsonString(args.p_external_links, '[]'),
          optionalUuidArray(args.p_attached_file_ids, 'p_attached_file_ids'),
        ],
      ),
  },
  rpc_admin_list_activities: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_list_activities($1::uuid) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id')],
      ),
  },
  rpc_admin_upsert_activity: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_upsert_activity($1::uuid, $2::jsonb) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id'), asJsonString(args.p_activity_data)],
      ),
  },
  rpc_admin_set_activity_published: {
    allowAnon: false,
    execute: (gateway, role, userId, args) => {
      if (typeof args.p_is_published !== 'boolean') {
        throw new RpcBadRequestError('p_is_published must be boolean');
      }
      return callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_set_activity_published($1::uuid, $2::uuid, $3::boolean) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredUuid(args.p_activity_id, 'p_activity_id'),
          args.p_is_published,
        ],
      );
    },
  },
  rpc_admin_import_activity_drafts: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_import_activity_drafts($1::uuid, $2::jsonb) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id'), asJsonString(args.p_import_payload)],
      ),
  },
  rpc_admin_list_grading_queue: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_list_grading_queue($1::uuid) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id')],
      ),
  },
  rpc_admin_grade_challenge_submission: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_grade_challenge_submission($1::uuid, $2::uuid, $3::numeric, $4::text, $5::text) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredUuid(args.p_submission_id, 'p_submission_id'),
          requiredFiniteNumber(args.p_awarded_score, 'p_awarded_score'),
          requiredString(args.p_evaluation_status, 'p_evaluation_status'),
          optionalString(args.p_feedback),
        ],
      ),
  },
  rpc_admin_evaluate_activity_submission: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_evaluate_activity_submission($1::uuid, $2::uuid, $3::numeric, $4::text, $5::jsonb, $6::text, $7::boolean) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredUuid(args.p_submission_id, 'p_submission_id'),
          optionalFiniteNumber(args.p_manual_score, 'p_manual_score'),
          requiredString(args.p_status, 'p_status'),
          asJsonString(args.p_rubric_scores, '{}'),
          optionalString(args.p_comments),
          Boolean(args.p_release_result),
        ],
      ),
  },
  rpc_admin_adjust_team_score: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_adjust_team_score($1::uuid, $2::uuid, $3::numeric, $4::text, $5::text) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredUuid(args.p_team_id, 'p_team_id'),
          requiredFiniteNumber(args.p_points_delta, 'p_points_delta'),
          requiredString(args.p_reason, 'p_reason'),
          requiredString(args.p_idempotency_key, 'p_idempotency_key'),
        ],
      ),
  },
  rpc_admin_get_scoring_ledger: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_get_scoring_ledger($1::uuid) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id')],
      ),
  },
  rpc_admin_delete_submission_entry: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_delete_submission_entry($1::uuid, $2::text, $3::uuid) AS data',
        [
          requiredUuid(args.p_event_id, 'p_event_id'),
          requiredString(args.p_entry_kind, 'p_entry_kind'),
          requiredUuid(args.p_submission_id, 'p_submission_id'),
        ],
      ),
  },
  rpc_admin_prune_old_submissions: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_prune_old_submissions($1::uuid, $2::uuid) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id'), optionalUuid(args.p_team_id)],
      ),
  },
  rpc_list_public_events: {
    allowAnon: true,
    execute: (gateway, role, userId) =>
      callSingleDataRpc(gateway, role, userId, 'SELECT public.rpc_list_public_events() AS data'),
  },
  rpc_create_team_with_join_code: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_create_team_with_join_code($1::text, $2::text) AS data',
        [
          requiredString(args.p_event_slug, 'p_event_slug'),
          requiredString(args.p_team_name, 'p_team_name'),
        ],
      ),
  },
  rpc_join_team_with_code: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_join_team_with_code($1::text, $2::text, $3::text) AS data',
        [
          requiredString(args.p_event_slug, 'p_event_slug'),
          requiredString(args.p_team_name, 'p_team_name'),
          requiredString(args.p_join_code, 'p_join_code'),
        ],
      ),
  },
  rpc_complete_team_event: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_complete_team_event($1::uuid) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id')],
      ),
  },
  rpc_advance_blind_level: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_advance_blind_level($1::uuid, $2::uuid) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id'), requiredUuid(args.p_level_id, 'p_level_id')],
      ),
  },
  rpc_get_team_voting_state: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_get_team_voting_state($1::uuid) AS data',
        [optionalUuid(args.p_event_id)],
      ),
  },
  rpc_submit_peer_votes: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_submit_peer_votes($1::uuid, $2::jsonb) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id'), asJsonString(args.p_votes, '[]')],
      ),
  },
  rpc_get_student_profile: {
    allowAnon: false,
    execute: (gateway, role, userId) =>
      callSingleDataRpc(gateway, role, userId, 'SELECT public.rpc_get_student_profile() AS data'),
  },
  rpc_get_event_leaderboard: {
    allowAnon: true,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_get_event_leaderboard($1::text) AS data',
        [requiredString(args.p_event_slug, 'p_event_slug')],
      ),
  },
  rpc_admin_create_or_update_event: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_create_or_update_event($1::uuid, $2::jsonb) AS data',
        [optionalUuid(args.p_event_id), asJsonString(args.p_event_data, '{}')],
      ),
  },
  rpc_admin_provision_event_template: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_provision_event_template($1::uuid, $2::jsonb) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id'), asJsonString(args.p_template, '{}')],
      ),
  },
  rpc_admin_delete_event: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_delete_event($1::uuid) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id')],
      ),
  },
  rpc_admin_get_event_overview: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_get_event_overview($1::uuid) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id')],
      ),
  },
  rpc_join_team_by_code: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_join_team_by_code($1::text, $2::uuid) AS data',
        [requiredString(args.p_join_code, 'p_join_code'), optionalUuid(args.p_event_id)],
      ),
  },
  rpc_get_my_team_invite_info: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_get_my_team_invite_info($1::uuid) AS data',
        [requiredUuid(args.p_event_id, 'p_event_id')],
      ),
  },
  rpc_storage_soft_delete_object: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_storage_soft_delete_object($1::uuid, $2::text) AS data',
        [
          requiredUuid(args.p_file_id, 'p_file_id'),
          optionalString(args.p_reason) || 'Removed by user',
        ],
      ),
  },
  rpc_admin_list_cleanup_directory: {
    allowAnon: false,
    execute: (gateway, role, userId) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_list_cleanup_directory() AS data',
      ),
  },
  rpc_admin_cleanup_leaderboard: {
    allowAnon: false,
    execute: (gateway, role, userId, args) =>
      callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_cleanup_leaderboard($1::uuid) AS data',
        [optionalUuid(args.p_event_id)],
      ),
  },
  rpc_admin_cleanup_users: {
    allowAnon: false,
    execute: (gateway, role, userId, args) => {
      const userIds = optionalUuidArray(args.p_user_ids, 'p_user_ids');
      return callSingleDataRpc(
        gateway,
        role,
        userId,
        'SELECT public.rpc_admin_cleanup_users($1::text, $2::uuid[]) AS data',
        [optionalString(args.p_mode) || 'unenrolled', userIds.length > 0 ? userIds : null],
      );
    },
  },
};

export async function executeAllowlistedRpc(
  gateway: PostgresGateway,
  fnName: string,
  userId: string | undefined,
  args: RpcArgs,
): Promise<unknown> {
  if (!Object.hasOwn(RPC_ALLOWLIST, fnName)) {
    throw new RpcNotFoundError(`Unknown or disallowed RPC function: ${fnName}`);
  }
  const spec = RPC_ALLOWLIST[fnName];
  if (!spec) {
    throw new RpcNotFoundError(`Unknown or disallowed RPC function: ${fnName}`);
  }
  if (!spec.allowAnon && !userId) {
    throw new Error('UNAUTHORIZED: authentication required');
  }
  const role: 'anon' | 'authenticated' = userId ? 'authenticated' : 'anon';
  return spec.execute(gateway, role, userId, args);
}
