import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, resolve, sep } from 'node:path';
import type { PostgresGateway } from './db.ts';
import {
  buildServerStoragePath,
  type BucketKind,
  sanitizeOriginalFilename,
  signDownloadToken,
  validateUploadedFileBinary,
  verifyDownloadToken,
} from './fileSecurity.ts';

const MAX_BINARY_UPLOAD_BYTES = 26 * 1024 * 1024; // 26 MB hard stream cap (enforced before disk write)
const SIGNED_URL_TTL_SECONDS = 120; // Short-lived 2-minute signed download URL
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_INLINE_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

interface AuthorizedAssetMetadata {
  bucketKind: string;
  storagePath: string;
  originalFilename: string;
  verifiedMime: string;
}

async function authorizeStorageFileAccess(
  gateway: PostgresGateway,
  userIds: Array<string>,
  fileId: string,
): Promise<AuthorizedAssetMetadata> {
  let lastError: unknown = null;
  for (const userId of userIds) {
    try {
      const authInfo = await gateway.asRole({ role: 'authenticated', userId }, async (c) => {
        const q = await c.query('SELECT public.rpc_storage_authorize_download($1::uuid) AS data', [
          fileId,
        ]);
        return q.rows[0]?.data;
      });
      if (authInfo && typeof authInfo === 'object') {
        const obj = authInfo as Record<string, unknown>;
        return {
          bucketKind: typeof obj.bucketKind === 'string' ? obj.bucketKind : '',
          storagePath: typeof obj.storagePath === 'string' ? obj.storagePath : '',
          originalFilename: sanitizeOriginalFilename(
            typeof obj.originalFilename === 'string' ? obj.originalFilename : 'download.bin',
          ),
          verifiedMime:
            typeof obj.verifiedMime === 'string' ? obj.verifiedMime : 'application/octet-stream',
        };
      }
    } catch (err) {
      lastError = err;
    }
  }
  if (lastError instanceof Error) {
    throw lastError;
  }
  throw new StorageHttpError(403, 'FORBIDDEN: file access revoked');
}

export class StorageHttpError extends Error {
  public readonly status: number;

  public constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'StorageHttpError';
  }
}

export async function readBinaryStream(
  req: IncomingMessage,
  maxBytes = MAX_BINARY_UPLOAD_BYTES,
): Promise<Buffer> {
  const chunks: Array<Buffer> = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buf.byteLength;
    if (total > maxBytes) {
      throw new StorageHttpError(
        413,
        `FILE_TOO_LARGE: uploaded stream exceeds ${String(Math.floor(maxBytes / (1024 * 1024)))} MB server limit`,
      );
    }
    chunks.push(buf);
  }

  return Buffer.concat(chunks);
}

function assertConfinedPath(storageRoot: string, relativePath: string): string {
  const rootResolved = resolve(storageRoot);
  const fullResolved = resolve(rootResolved, relativePath);
  if (!fullResolved.startsWith(rootResolved + sep)) {
    throw new StorageHttpError(403, 'SECURITY_ERROR: path traversal outside storage root rejected');
  }
  return fullResolved;
}

export async function handleStorageUpload(
  req: IncomingMessage,
  urlObj: URL,
  gateway: PostgresGateway,
  userId: string,
  storageRoot: string,
): Promise<unknown> {
  const bucketParam = urlObj.searchParams.get('bucket') ?? '';
  if (bucketParam !== 'event_task_assets' && bucketParam !== 'team_submissions') {
    throw new StorageHttpError(400, 'VALIDATION_ERROR: invalid bucket query parameter');
  }
  const bucketKind: BucketKind = bucketParam;

  const eventId = urlObj.searchParams.get('eventId') ?? '';
  if (!UUID_REGEX.test(eventId)) {
    throw new StorageHttpError(400, 'VALIDATION_ERROR: valid eventId query parameter is required');
  }

  const activityIdParam = urlObj.searchParams.get('activityId');
  const activityId = activityIdParam && UUID_REGEX.test(activityIdParam) ? activityIdParam : null;
  if (activityIdParam && !activityId) {
    throw new StorageHttpError(400, 'VALIDATION_ERROR: activityId must be a valid UUID');
  }

  const rawNameHeader = req.headers['x-file-name'];
  const decodedName =
    typeof rawNameHeader === 'string' && rawNameHeader.trim()
      ? decodeURIComponent(rawNameHeader)
      : (urlObj.searchParams.get('filename') ?? 'upload.bin');
  const originalFilename = sanitizeOriginalFilename(decodedName);

  const declaredMimeHeader = req.headers['x-declared-mime'];
  const declaredMime =
    typeof declaredMimeHeader === 'string' && declaredMimeHeader.trim()
      ? declaredMimeHeader.trim()
      : 'application/octet-stream';

  const buffer = await readBinaryStream(req, MAX_BINARY_UPLOAD_BYTES);
  const magicCheck = validateUploadedFileBinary(buffer, originalFilename, declaredMime);
  if (!magicCheck.ok) {
    throw new StorageHttpError(400, `${magicCheck.code}: ${magicCheck.message}`);
  }

  // Derive authoritative team_id strictly inside DB when uploading team submission
  let resolvedTeamId: string | null = null;
  if (bucketKind === 'team_submissions') {
    resolvedTeamId = await gateway.asRole({ role: 'authenticated', userId }, async (c) => {
      const res = await c.query('SELECT public.my_active_team_id($1::uuid) AS tid', [eventId]);
      const tid = res.rows[0]?.tid;
      return typeof tid === 'string' ? tid : null;
    });
    if (!resolvedTeamId) {
      throw new StorageHttpError(403, 'FORBIDDEN: active team membership required for upload');
    }
  }

  const storagePath = buildServerStoragePath(
    bucketKind,
    eventId,
    activityId,
    resolvedTeamId,
    magicCheck.extension,
  );
  const fullPath = assertConfinedPath(storageRoot, storagePath);

  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, buffer);

  try {
    const metadata = await gateway.asRole({ role: 'authenticated', userId }, async (c) => {
      const res = await c.query(
        `SELECT public.rpc_storage_register_object(
           $1::text, $2::uuid, $3::uuid, $4::text, $5::text, $6::text, $7::text, $8::text, $9::bigint, $10::text
         ) AS data`,
        [
          bucketKind,
          eventId,
          activityId,
          storagePath,
          originalFilename,
          declaredMime,
          magicCheck.verifiedMime,
          magicCheck.extension,
          buffer.byteLength,
          magicCheck.sha256Hex,
        ],
      );
      return res.rows[0]?.data;
    });
    return metadata;
  } catch (err) {
    // Clean up orphaned physical file when DB checks (authorization/limits/quota) reject upload
    try {
      unlinkSync(fullPath);
    } catch {
      // Ignore cleanup failure
    }
    throw err;
  }
}

export async function handleCreateSignedDownloadUrl(
  gateway: PostgresGateway,
  userId: string,
  fileId: string,
): Promise<{ signedUrl: string; expiresAt: string; filename: string }> {
  if (!UUID_REGEX.test(fileId)) {
    throw new StorageHttpError(400, 'VALIDATION_ERROR: valid fileId UUID required');
  }

  const authInfo = await gateway.asRole({ role: 'authenticated', userId }, async (c) => {
    const res = await c.query('SELECT public.rpc_storage_authorize_download($1::uuid) AS data', [
      fileId,
    ]);
    return res.rows[0]?.data;
  });

  if (!authInfo || typeof authInfo !== 'object') {
    throw new StorageHttpError(403, 'FORBIDDEN: file download unauthorized');
  }
  const infoObj = authInfo as Record<string, unknown>;
  const filename =
    typeof infoObj.originalFilename === 'string' ? infoObj.originalFilename : 'download';

  const expiresSec = Math.floor(Date.now() / 1000) + SIGNED_URL_TTL_SECONDS;
  const sig = signDownloadToken(fileId, userId, expiresSec);

  return {
    signedUrl: `/api/storage/download/${fileId}?expires=${String(expiresSec)}&sig=${sig}`,
    expiresAt: new Date(expiresSec * 1000).toISOString(),
    filename,
  };
}

export async function handleSignedStorageDownload(
  res: ServerResponse,
  urlObj: URL,
  gateway: PostgresGateway,
  userId: string,
  fileId: string,
  storageRoot: string,
): Promise<void> {
  if (!UUID_REGEX.test(fileId)) {
    throw new StorageHttpError(400, 'VALIDATION_ERROR: invalid file identifier');
  }

  const expiresParam = Number.parseInt(urlObj.searchParams.get('expires') ?? '', 10);
  const sigParam = urlObj.searchParams.get('sig') ?? '';
  const sigCheck = verifyDownloadToken(fileId, userId, expiresParam, sigParam);
  if (!sigCheck.ok) {
    throw new StorageHttpError(sigCheck.status, sigCheck.message);
  }

  // Re-verify live DB authorization (protects against mid-session disqualification or deletion!)
  const meta = await authorizeStorageFileAccess(gateway, [userId], fileId);
  const fullPath = assertConfinedPath(storageRoot, meta.storagePath);
  const bytes = readFileSync(fullPath);

  res.statusCode = 200;
  res.setHeader('Content-Type', meta.verifiedMime);
  res.setHeader('Content-Disposition', `attachment; filename="${meta.originalFilename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Length', String(bytes.byteLength));
  res.end(bytes);
}

/**
 * Serves verified raster images (PNG/JPEG/WebP) from event_task_assets inline for
 * challenge visual puzzles (e.g., uploaded logos, picture tiles, mystery box visuals).
 * Blocks SVGs, documents, and team submissions to prevent stored XSS or cross-team leaks.
 */
export async function handleAuthenticatedInlineAsset(
  res: ServerResponse,
  gateway: PostgresGateway,
  candidateUserIds: Array<string>,
  fileId: string,
  storageRoot: string,
): Promise<void> {
  if (!UUID_REGEX.test(fileId)) {
    throw new StorageHttpError(400, 'VALIDATION_ERROR: invalid file identifier');
  }
  if (candidateUserIds.length === 0) {
    throw new StorageHttpError(401, 'UNAUTHORIZED: login required');
  }

  const meta = await authorizeStorageFileAccess(gateway, candidateUserIds, fileId);
  if (meta.bucketKind !== 'event_task_assets' || !SAFE_INLINE_IMAGE_MIMES.has(meta.verifiedMime)) {
    throw new StorageHttpError(
      403,
      'FORBIDDEN: only verified raster event assets (PNG/JPEG/WebP) can render inline',
    );
  }

  const fullPath = assertConfinedPath(storageRoot, meta.storagePath);
  const bytes = readFileSync(fullPath);

  res.statusCode = 200;
  res.setHeader('Content-Type', meta.verifiedMime);
  res.setHeader('Content-Disposition', `inline; filename="${meta.originalFilename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Content-Length', String(bytes.byteLength));
  res.end(bytes);
}
