import { Check, Copy, FileCode2 } from 'lucide-react';
import { useState } from 'react';

export interface CodeSnippetFrameProps {
  code: string;
  language?: string | null;
  label?: string;
}

export function CodeSnippetFrame({
  code,
  language,
  label = 'Reference Snippet',
}: CodeSnippetFrameProps) {
  const [copied, setCopied] = useState(false);
  const lines = code.replace(/\r\n/g, '\n').split('\n');

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
      }, 1500);
    } catch {
      // Clipboard API unavailable in non-HTTPS or headless contexts.
    }
  };

  return (
    <div className="overflow-hidden rounded-lg border border-code-border bg-code-bg text-code-ink">
      <div className="flex items-center justify-between border-b border-code-border px-3.5 py-2 text-xs">
        <div className="flex items-center gap-2 text-code-ink/80">
          <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="font-medium">{label}</span>
          {language ? (
            <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] uppercase">
              {language}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => {
            void handleCopy();
          }}
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-code-ink/80 hover:bg-white/10 hover:text-code-ink cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" aria-hidden="true" />
              Copy
            </>
          )}
        </button>
      </div>
      <div className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, index) => (
              <tr key={index}>
                <td className="w-8 select-none pr-3 text-right text-[11px] text-code-ink/40">
                  {index + 1}
                </td>
                <td className="whitespace-pre text-code-ink">{line.length > 0 ? line : ' '}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
