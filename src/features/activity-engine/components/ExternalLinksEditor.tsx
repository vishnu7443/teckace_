import { Link2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ActivityExternalLink } from '@/types/activityEngine';

export function ExternalLinksEditor({
  links,
  onChange,
  disabled = false,
}: {
  links: ReadonlyArray<ActivityExternalLink>;
  onChange: (next: Array<ActivityExternalLink>) => void;
  disabled?: boolean;
}) {
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [linkType, setLinkType] = useState<ActivityExternalLink['linkType']>('repository');
  const [err, setErr] = useState<string | null>(null);

  const handleAdd = (): void => {
    setErr(null);
    const trimmedUrl = url.trim();
    const trimmedLabel = label.trim() || 'Project Link';
    if (!/^https:\/\/[A-Za-z0-9.-]+/i.test(trimmedUrl)) {
      setErr('Only valid https:// links are accepted.');
      return;
    }
    onChange([...links, { label: trimmedLabel, url: trimmedUrl, linkType }]);
    setLabel('');
    setUrl('');
  };

  return (
    <div className="space-y-2.5 rounded-lg border border-surface-800 bg-surface-950/60 p-3.5">
      <p className="text-xs font-medium text-ink-50">External Project / Video Links (HTTPS only)</p>

      <div className="grid gap-2 sm:grid-cols-12">
        <select
          aria-label="Link type"
          value={linkType}
          disabled={disabled}
          onChange={(e) => {
            setLinkType(e.target.value as ActivityExternalLink['linkType']);
          }}
          className="rounded border border-surface-700 bg-surface-900 px-2 py-1.5 text-xs text-ink-50 sm:col-span-3"
        >
          <option value="repository">Repository</option>
          <option value="video">Demo Video</option>
          <option value="demo">Live App URL</option>
          <option value="document">Document URL</option>
          <option value="other">Other HTTPS</option>
        </select>
        <input
          type="text"
          disabled={disabled}
          value={label}
          onChange={(e) => {
            setLabel(e.target.value);
          }}
          placeholder="Label (e.g. GitHub Repo)"
          className="rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50 sm:col-span-3"
        />
        <input
          type="url"
          disabled={disabled}
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
          }}
          placeholder="https://github.com/..."
          className="rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50 sm:col-span-4"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={handleAdd}
          className="inline-flex items-center justify-center gap-1 rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs font-medium text-ink-50 hover:border-brand-500 cursor-pointer sm:col-span-2"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Add Link
        </button>
      </div>

      {err ? (
        <p role="alert" className="text-xs text-status-danger">
          {err}
        </p>
      ) : null}

      {links.length > 0 ? (
        <ul className="space-y-1.5">
          {links.map((item, idx) => (
            <li
              key={`${item.url}-${String(idx)}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-surface-800 bg-surface-900 px-3 py-1.5 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Link2 className="h-3.5 w-3.5 shrink-0 text-brand-500" aria-hidden="true" />
                <span className="font-medium text-ink-50">{item.label}</span>
                <span className="rounded bg-surface-850 px-1.5 py-0.5 font-mono text-[10px] text-ink-400">
                  {item.linkType}
                </span>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="truncate font-mono text-[11px] text-brand-500 underline"
                >
                  {item.url}
                </a>
              </div>
              {!disabled ? (
                <button
                  type="button"
                  onClick={() => {
                    onChange(links.filter((_l, i) => i !== idx));
                  }}
                  aria-label={`Remove ${item.label}`}
                  className="text-status-danger hover:opacity-80 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
