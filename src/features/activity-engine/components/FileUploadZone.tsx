import { Upload } from 'lucide-react';
import { type ChangeEvent, useState } from 'react';
import { softDeleteStoredFile, uploadProtectedFile } from '@/services/storage';
import type { StoredFileMeta } from '@/types/activityEngine';
import type { StorageBucketKind } from '@/types/domain';
import { SecureAttachmentList } from './SecureAttachmentList';

export function FileUploadZone({
  bucketKind,
  eventId,
  activityId,
  files,
  onFilesChange,
  allowedExtensions,
  maxSizeMb = 25,
  disabled = false,
  label = 'Upload Files',
}: {
  bucketKind: StorageBucketKind;
  eventId: string;
  activityId?: string | null;
  files: ReadonlyArray<StoredFileMeta>;
  onFilesChange: (nextFiles: Array<StoredFileMeta>) => void;
  allowedExtensions?: Array<string>;
  maxSizeMb?: number;
  disabled?: boolean;
  label?: string;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSelect = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (!selected) {
      return;
    }
    setError(null);
    if (selected.size > maxSizeMb * 1024 * 1024) {
      setError(`File exceeds ${String(maxSizeMb)} MB limit.`);
      return;
    }

    setUploading(true);
    try {
      const uploaded = await uploadProtectedFile({
        bucketKind,
        eventId,
        activityId: activityId ?? null,
        file: selected,
      });
      onFilesChange([...files, uploaded]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = async (fileId: string): Promise<void> => {
    try {
      await softDeleteStoredFile(fileId, 'Removed before submission');
    } catch {
      // Allow detaching from current draft list cleanly even if previously persisted
    }
    onFilesChange(files.filter((f) => f.id !== fileId));
  };

  return (
    <div className="space-y-3 rounded-lg border border-surface-800 bg-surface-950/60 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-xs font-medium text-ink-50">{label}</p>
          <p className="text-[11px] text-ink-400">
            Max {String(maxSizeMb)} MB
            {allowedExtensions && allowedExtensions.length > 0
              ? ` · Allowed: ${allowedExtensions.map((e) => `.${e}`).join(', ')}`
              : ''}
          </p>
        </div>

        <label
          className={`inline-flex items-center gap-1.5 rounded border border-surface-700 bg-surface-900 px-3 py-1.5 text-xs font-medium text-ink-50 ${
            disabled || uploading
              ? 'opacity-50 cursor-not-allowed'
              : 'hover:border-brand-500 cursor-pointer'
          }`}
        >
          <Upload className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
          <span>{uploading ? 'Verifying & Uploading...' : 'Select File'}</span>
          <input
            type="file"
            disabled={disabled || uploading}
            onChange={(e) => {
              void handleSelect(e);
            }}
            className="sr-only"
          />
        </label>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-status-danger">
          {error}
        </p>
      ) : null}

      <SecureAttachmentList
        files={files}
        emptyLabel="No files uploaded yet."
        canRemove={!disabled}
        onRemove={(id) => {
          void handleRemove(id);
        }}
      />
    </div>
  );
}
