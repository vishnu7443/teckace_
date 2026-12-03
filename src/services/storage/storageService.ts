import { assertValidEnv } from '@/config/env';
import { StoredFileMetaSchema } from '@/schemas/activityEngine';
import { getPortalRequestHeaders } from '@/services/api/pgApiClient';
import { parseChallengeServiceError } from '@/services/challenge/challengeService';
import { getSupabaseClient } from '@/services/supabase';
import type { StoredFileMeta } from '@/types/activityEngine';
import type { StorageBucketKind } from '@/types/domain';

function apiBase(): string {
  const cfg = assertValidEnv();
  return cfg.apiBaseUrl.replace(/\/+$/, '') || '/api';
}

export async function uploadProtectedFile(params: {
  bucketKind: StorageBucketKind;
  eventId: string;
  activityId?: string | null;
  file: File;
}): Promise<StoredFileMeta> {
  const qs = new URLSearchParams({
    bucket: params.bucketKind,
    eventId: params.eventId,
  });
  if (params.activityId) {
    qs.set('activityId', params.activityId);
  }

  const response = await fetch(`${apiBase()}/storage/upload?${qs.toString()}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(params.file.name),
      'X-Declared-Mime': params.file.type || 'application/octet-stream',
      ...getPortalRequestHeaders(),
    },
    body: await params.file.arrayBuffer(),
  });

  const payload = (await response.json()) as {
    data?: unknown;
    error?: { message: string } | null;
  };
  if (!response.ok || payload.error || !payload.data) {
    throw new Error(payload.error?.message ?? 'File upload failed.');
  }
  return StoredFileMetaSchema.parse(payload.data);
}

export async function fetchSignedDownloadUrl(
  fileId: string,
): Promise<{ signedUrl: string; expiresAt: string; filename: string }> {
  const response = await fetch(`${apiBase()}/storage/signed-url`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getPortalRequestHeaders(),
    },
    body: JSON.stringify({ fileId }),
  });

  const payload = (await response.json()) as {
    data?: { signedUrl: string; expiresAt: string; filename: string } | null;
    error?: { message: string } | null;
  };
  if (!response.ok || payload.error || !payload.data) {
    throw new Error(payload.error?.message ?? 'Unable to authorize secure file download.');
  }
  return payload.data;
}

export async function softDeleteStoredFile(fileId: string, reason?: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc('rpc_storage_soft_delete_object', {
    p_file_id: fileId,
    p_reason: reason ?? 'Removed attachment',
  });
  if (error) {
    throw parseChallengeServiceError(error.message);
  }
}
