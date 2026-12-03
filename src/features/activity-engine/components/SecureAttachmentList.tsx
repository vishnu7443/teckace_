import { Download, FileText, Loader2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { fetchSignedDownloadUrl } from '@/services/storage';
import type { StoredFileMeta } from '@/types/activityEngine';

function formatByteSize(bytes: number): string {
  if (bytes < 1024) {
    return `${String(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SecureAttachmentList({
  files,
  emptyLabel = 'No attachments.',
  onRemove,
  canRemove = false,
}: {
  files: ReadonlyArray<StoredFileMeta>;
  emptyLabel?: string;
  onRemove?: (fileId: string) => void;
  canRemove?: boolean;
}) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const handleDownload = async (file: StoredFileMeta): Promise<void> => {
    setDownloadError(null);
    setDownloadingId(file.id);
    try {
      const signed = await fetchSignedDownloadUrl(file.id);
      const anchor = document.createElement('a');
      anchor.href = signed.signedUrl;
      anchor.download = signed.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Unable to authorize download.');
    } finally {
      setDownloadingId(null);
    }
  };

  if (files.length === 0) {
    return <p className="text-xs text-ink-400">{emptyLabel}</p>;
  }

  return (
    <div className="space-y-2">
      {downloadError ? (
        <p role="alert" className="text-xs text-status-danger">
          {downloadError}
        </p>
      ) : null}
      <ul className="space-y-1.5">
        {files.map((file) => (
          <li
            key={file.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-surface-800 bg-surface-900 px-3 py-2 text-xs"
          >
            <div className="flex min-w-0 items-center gap-2">
              <FileText className="h-3.5 w-3.5 shrink-0 text-brand-500" aria-hidden="true" />
              <span className="truncate font-medium text-ink-50">{file.originalFilename}</span>
              <span className="font-mono text-[11px] text-ink-400">
                .{file.fileExtension} · {formatByteSize(file.byteSize)}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={downloadingId === file.id}
                onClick={() => {
                  void handleDownload(file);
                }}
                className="inline-flex items-center gap-1 rounded border border-surface-700 bg-surface-850 px-2.5 py-1 text-[11px] font-medium text-ink-50 hover:border-brand-500 cursor-pointer"
              >
                {downloadingId === file.id ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-3 w-3" aria-hidden="true" />
                )}
                Download
              </button>
              {canRemove && onRemove ? (
                <button
                  type="button"
                  onClick={() => {
                    onRemove(file.id);
                  }}
                  aria-label={`Remove ${file.originalFilename}`}
                  className="inline-flex items-center rounded border border-surface-700 px-2 py-1 text-[11px] text-status-danger hover:bg-status-danger/10 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
