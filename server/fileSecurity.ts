import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { extname } from 'node:path';

export type BucketKind = 'event_task_assets' | 'team_submissions';

const PROCESS_EPHEMERAL_HMAC_SECRET = randomBytes(32).toString('hex');

const EXTENSION_MIME_ALLOWLIST: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  zip: 'application/zip',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  csv: 'text/csv',
  json: 'application/json',
  txt: 'text/plain',
  md: 'text/markdown',
  py: 'text/x-python',
  js: 'text/javascript',
  ts: 'text/typescript',
  c: 'text/x-c',
  cpp: 'text/x-c++',
  java: 'text/x-java-source',
};

const TEXT_EXTENSIONS = new Set(['csv', 'json', 'txt', 'md', 'py', 'js', 'ts', 'c', 'cpp', 'java']);
const OOXML_OR_ZIP_EXTENSIONS = new Set(['zip', 'docx', 'xlsx', 'pptx']);

function getHmacKey(): string {
  const configured = process.env.TEKACE_STORAGE_HMAC_SECRET;
  if (configured && configured.trim().length >= 16) {
    return configured.trim();
  }
  return PROCESS_EPHEMERAL_HMAC_SECRET;
}

export function sanitizeOriginalFilename(rawName: string): string {
  const baseOnly = rawName.split(/[/\\]/).pop() ?? 'file';
  const cleaned = baseOnly.replace(/[^A-Za-z0-9._-]/g, '_').replace(/\.{2,}/g, '.');
  return cleaned.slice(0, 120) || 'upload.bin';
}

export function extractSafeExtension(filename: string): string {
  const raw = extname(filename).toLowerCase().replace(/^\./, '');
  if (!/^[a-z0-9]{1,16}$/.test(raw)) {
    return '';
  }
  return raw;
}

export function buildServerStoragePath(
  bucketKind: BucketKind,
  eventId: string,
  activityId: string | null,
  teamId: string | null,
  extension: string,
): string {
  const uuid = randomUUID();
  const safeActivity = activityId ?? 'general';
  if (bucketKind === 'event_task_assets') {
    return `event_task_assets/${eventId}/${safeActivity}/${uuid}.${extension}`;
  }
  const safeTeam = teamId ?? 'unassigned';
  return `team_submissions/${eventId}/${safeActivity}/${safeTeam}/${uuid}.${extension}`;
}

function hasExecutableMagic(buf: Buffer): boolean {
  if (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) {
    return true; // PE / MZ Windows executable
  }
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) {
    return true; // ELF binary
  }
  if (
    buf.length >= 4 &&
    ((buf[0] === 0xcf && buf[1] === 0xfa && buf[2] === 0xed && buf[3] === 0xfe) ||
      (buf[0] === 0xfe && buf[1] === 0xed && buf[2] === 0xfa && buf[3] === 0xce))
  ) {
    return true; // Mach-O binary
  }
  return false;
}

function isZipSignature(buf: Buffer): boolean {
  return (
    buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04
  );
}

function isPdfSignature(buf: Buffer): boolean {
  return buf.subarray(0, 5).toString('ascii') === '%PDF-';
}

function isPngSignature(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

function isJpegSignature(buf: Buffer): boolean {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function isWebpSignature(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function isMp4Signature(buf: Buffer): boolean {
  return buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
}

function isWebmSignature(buf: Buffer): boolean {
  return (
    buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3
  );
}

function isLegacyOleSignature(buf: Buffer): boolean {
  return (
    buf.length >= 8 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0
  );
}

function isSafeTextPayload(buf: Buffer): boolean {
  if (buf.includes(0x00)) {
    return false;
  }
  // Check sample slice for unexpected binary control bytes outside tab/lf/cr
  const sampleLen = Math.min(buf.length, 8192);
  for (let i = 0; i < sampleLen; i++) {
    const byteVal = buf[i] ?? 0;
    if (byteVal < 0x09 || (byteVal > 0x0d && byteVal < 0x20)) {
      return false;
    }
  }
  return true;
}

export type FileValidationResult =
  | {
      ok: true;
      extension: string;
      verifiedMime: string;
      sha256Hex: string;
    }
  | {
      ok: false;
      code: string;
      message: string;
    };

export function validateUploadedFileBinary(
  buffer: Buffer,
  rawFilename: string,
  declaredMime: string,
): FileValidationResult {
  if (buffer.byteLength === 0) {
    return { ok: false, code: 'EMPTY_FILE', message: 'Uploaded file cannot be empty.' };
  }

  const ext = extractSafeExtension(rawFilename);
  if (!ext || !Object.hasOwn(EXTENSION_MIME_ALLOWLIST, ext)) {
    return {
      ok: false,
      code: 'DISALLOWED_EXTENSION',
      message: `File extension ".${ext || 'unknown'}" is not in the supported allowlist.`,
    };
  }

  if (hasExecutableMagic(buffer)) {
    return {
      ok: false,
      code: 'MIME_SPOOFING_DETECTED',
      message: 'Executable binary content rejected for competition storage security.',
    };
  }

  const expectedMime = EXTENSION_MIME_ALLOWLIST[ext] ?? 'application/octet-stream';

  if (ext === 'pdf' && !isPdfSignature(buffer)) {
    return {
      ok: false,
      code: 'MIME_SPOOFING_DETECTED',
      message: 'File content does not match PDF (%PDF-) magic signature.',
    };
  }
  if (ext === 'png' && !isPngSignature(buffer)) {
    return {
      ok: false,
      code: 'MIME_SPOOFING_DETECTED',
      message: 'File content does not match PNG magic signature.',
    };
  }
  if ((ext === 'jpg' || ext === 'jpeg') && !isJpegSignature(buffer)) {
    return {
      ok: false,
      code: 'MIME_SPOOFING_DETECTED',
      message: 'File content does not match JPEG magic signature.',
    };
  }
  if (ext === 'webp' && !isWebpSignature(buffer)) {
    return {
      ok: false,
      code: 'MIME_SPOOFING_DETECTED',
      message: 'File content does not match WEBP magic signature.',
    };
  }
  if (OOXML_OR_ZIP_EXTENSIONS.has(ext) && !isZipSignature(buffer)) {
    return {
      ok: false,
      code: 'MIME_SPOOFING_DETECTED',
      message: `File content does not match ZIP/OOXML container signature expected for .${ext}.`,
    };
  }
  if (ext === 'ppt' && !isLegacyOleSignature(buffer)) {
    return {
      ok: false,
      code: 'MIME_SPOOFING_DETECTED',
      message: 'File content does not match legacy PowerPoint OLE signature.',
    };
  }
  if (ext === 'mp4' && !isMp4Signature(buffer)) {
    return {
      ok: false,
      code: 'MIME_SPOOFING_DETECTED',
      message: 'File content does not match MP4 ftyp header signature.',
    };
  }
  if (ext === 'webm' && !isWebmSignature(buffer)) {
    return {
      ok: false,
      code: 'MIME_SPOOFING_DETECTED',
      message: 'File content does not match WEBM EBML signature.',
    };
  }
  if (TEXT_EXTENSIONS.has(ext) && !isSafeTextPayload(buffer)) {
    return {
      ok: false,
      code: 'MIME_SPOOFING_DETECTED',
      message: `Binary control bytes found inside text/code file (.${ext}).`,
    };
  }

  // Block blatantly contradictory non-empty declared executable MIME
  if (/x-msdownload|x-dosexec|x-sh|x-elf/i.test(declaredMime)) {
    return {
      ok: false,
      code: 'MIME_SPOOFING_DETECTED',
      message: 'Declared executable MIME type is prohibited.',
    };
  }

  const sha256Hex = createHash('sha256').update(buffer).digest('hex');

  return {
    ok: true,
    extension: ext,
    verifiedMime: expectedMime,
    sha256Hex,
  };
}

export function signDownloadToken(
  fileId: string,
  userId: string,
  expiresAtEpochSec: number,
): string {
  const payload = `${fileId}:${userId}:${String(expiresAtEpochSec)}`;
  return createHmac('sha256', getHmacKey()).update(payload).digest('hex');
}

export function verifyDownloadToken(
  fileId: string,
  userId: string,
  expiresAtEpochSec: number,
  providedSig: string,
): { ok: true } | { ok: false; status: 403 | 410; message: string } {
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(expiresAtEpochSec) || nowSec > expiresAtEpochSec) {
    return { ok: false, status: 410, message: 'Signed download URL has expired.' };
  }

  const expectedHex = signDownloadToken(fileId, userId, expiresAtEpochSec);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(providedSig, 'hex');

  if (expectedBuf.length !== providedBuf.length || !timingSafeEqual(expectedBuf, providedBuf)) {
    return { ok: false, status: 403, message: 'Invalid download signature or wrong user scope.' };
  }

  return { ok: true };
}
