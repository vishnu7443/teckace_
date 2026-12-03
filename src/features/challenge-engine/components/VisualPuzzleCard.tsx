import { Box, Compass, Grid2x2, Sparkles, Theater } from 'lucide-react';
import {
  type BuiltInLogoKey,
  resolveVisualAssetSrc,
  type VisualPuzzleSpec,
} from '@/config/eventFormatCatalog';

function renderBuiltInLogoSvg(logoKey: BuiltInLogoKey) {
  switch (logoKey) {
    case 'docker':
      return (
        <svg viewBox="0 0 120 88" className="h-24 w-32" aria-label="Tech software logo puzzle">
          <rect x="6" y="4" width="108" height="80" rx="14" fill="#0B2239" />
          <rect x="30" y="28" width="12" height="10" rx="2" fill="#38BDF8" />
          <rect x="45" y="28" width="12" height="10" rx="2" fill="#38BDF8" />
          <rect x="60" y="28" width="12" height="10" rx="2" fill="#38BDF8" />
          <rect x="45" y="15" width="12" height="10" rx="2" fill="#7DD3FC" />
          <path
            d="M22 43h58c7 0 12-5 15-10 5 2 8 6 7 12-2 14-14 23-36 23-24 0-40-10-44-25Z"
            fill="#0EA5E9"
          />
          <circle cx="74" cy="51" r="2.6" fill="#0B2239" />
        </svg>
      );
    case 'python':
      return (
        <svg
          viewBox="0 0 120 88"
          className="h-24 w-32"
          aria-label="Programming language logo puzzle"
        >
          <rect x="6" y="4" width="108" height="80" rx="14" fill="#131F2E" />
          <path
            d="M59 16c-14 0-13 6-13 6l.02 7h13v2H40s-9-1-9 13 8 14 8 14h5v-7s-.3-8 8-8h14s7 .1 7-7V23s1-7-14-7Zm-7 4.5a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6Z"
            fill="#3B82F6"
          />
          <path
            d="M61 72c14 0 13-6 13-6l-.02-7h-13v-2h19s9 1 9-13-8-14-8-14h-5v7s.3 8-8 8H54s-7-.1-7 7v11s-1 7 14 7Zm7-4.5a2.3 2.3 0 1 1 0-4.6 2.3 2.3 0 0 1 0 4.6Z"
            fill="#FACC15"
          />
        </svg>
      );
    case 'postgres':
      return (
        <svg viewBox="0 0 120 88" className="h-24 w-32" aria-label="Database engine logo puzzle">
          <rect x="6" y="4" width="108" height="80" rx="14" fill="#122136" />
          <ellipse
            cx="60"
            cy="40"
            rx="22"
            ry="20"
            fill="#336791"
            stroke="#E2E8F0"
            strokeWidth="2.5"
          />
          <path
            d="M42 36c-7-10 3-20 12-12m24 12c7-10-3-20-12-12"
            stroke="#E2E8F0"
            strokeWidth="2.5"
            fill="none"
          />
          <path
            d="M60 44c0 14 2 24 8 24 4 0 6-5 6-10"
            stroke="#E2E8F0"
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="52" cy="36" r="2.2" fill="#F8FAFC" />
          <circle cx="68" cy="36" r="2.2" fill="#F8FAFC" />
        </svg>
      );
    case 'linux':
      return (
        <svg viewBox="0 0 120 88" className="h-24 w-32" aria-label="Operating system logo puzzle">
          <rect x="6" y="4" width="108" height="80" rx="14" fill="#18181B" />
          <ellipse
            cx="60"
            cy="48"
            rx="18"
            ry="22"
            fill="#27272A"
            stroke="#F4F4F5"
            strokeWidth="2"
          />
          <ellipse cx="60" cy="51" rx="11" ry="15" fill="#F4F4F5" />
          <circle cx="54" cy="30" r="2.5" fill="#F4F4F5" />
          <circle cx="66" cy="30" r="2.5" fill="#F4F4F5" />
          <path d="M54 36l6 5 6-5z" fill="#F59E0B" />
          <ellipse cx="47" cy="68" rx="7" ry="3.5" fill="#F59E0B" />
          <ellipse cx="73" cy="68" rx="7" ry="3.5" fill="#F59E0B" />
        </svg>
      );
    case 'github':
      return (
        <svg viewBox="0 0 120 88" className="h-24 w-32" aria-label="Code hosting logo puzzle">
          <rect x="6" y="4" width="108" height="80" rx="14" fill="#111827" />
          <circle cx="60" cy="44" r="24" fill="#F9FAFB" />
          <path
            d="M46 27l5 7a16 16 0 0 1 18 0l5-7 3 10a15 15 0 0 1-11 21v10h-12v-10a15 15 0 0 1-11-21Z"
            fill="#111827"
          />
        </svg>
      );
    case 'kubernetes':
      return (
        <svg
          viewBox="0 0 120 88"
          className="h-24 w-32"
          aria-label="Cluster orchestrator logo puzzle"
        >
          <rect x="6" y="4" width="108" height="80" rx="14" fill="#172554" />
          <polygon
            points="60,16 84,28 88,55 60,72 32,55 36,28"
            fill="#2563EB"
            stroke="#DBEAFE"
            strokeWidth="2.5"
          />
          <circle cx="60" cy="44" r="10" fill="none" stroke="#F8FAFC" strokeWidth="2.5" />
          <path d="M60 22v44M39 34l42 20M81 34L39 54" stroke="#F8FAFC" strokeWidth="2.2" />
        </svg>
      );
    case 'react':
      return (
        <svg
          viewBox="0 0 120 88"
          className="h-24 w-32"
          aria-label="Frontend UI library logo puzzle"
        >
          <rect x="6" y="4" width="108" height="80" rx="14" fill="#0F172A" />
          <circle cx="60" cy="44" r="5" fill="#38BDF8" />
          <ellipse cx="60" cy="44" rx="26" ry="10" fill="none" stroke="#38BDF8" strokeWidth="2" />
          <ellipse
            cx="60"
            cy="44"
            rx="26"
            ry="10"
            fill="none"
            stroke="#38BDF8"
            strokeWidth="2"
            transform="rotate(60 60 44)"
          />
          <ellipse
            cx="60"
            cy="44"
            rx="26"
            ry="10"
            fill="none"
            stroke="#38BDF8"
            strokeWidth="2"
            transform="rotate(-60 60 44)"
          />
        </svg>
      );
    case 'rust':
    case 'git':
    case 'terminal':
    default:
      return (
        <svg viewBox="0 0 120 88" className="h-24 w-32" aria-label="Developer tool logo puzzle">
          <rect x="6" y="4" width="108" height="80" rx="14" fill="#14231A" />
          <polyline
            points="36,30 54,44 36,58"
            fill="none"
            stroke="#4ADE80"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1="58"
            y1="58"
            x2="84"
            y2="58"
            stroke="#4ADE80"
            strokeWidth="5"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

/**
 * Self-contained visual clue, uploaded logo image, SVG logo, mystery box, riddle, or charades card.
 * Supports authenticated uploaded raster assets (`/api/storage/asset/:id`) cleanly alongside
 * offline-safe built-in SVG logos.
 */
export function VisualPuzzleCard({
  visual,
  portal = 'team',
}: {
  visual: VisualPuzzleSpec;
  portal?: 'admin' | 'team';
}) {
  const uploadedAssetSrc = resolveVisualAssetSrc(visual, portal);

  if (visual.kind === 'logo_badge') {
    return (
      <div className="flex flex-col items-center gap-4 rounded-xl border border-brand-500/35 bg-surface-950/90 p-5 text-center shadow-2xs sm:flex-row sm:text-left">
        <div className="flex h-28 w-40 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-surface-800 bg-white p-2 shadow-2xs">
          {uploadedAssetSrc ? (
            <img
              src={uploadedAssetSrc}
              alt={visual.alt ?? visual.title ?? 'IT or software logo puzzle'}
              className="max-h-full max-w-full object-contain"
              loading="eager"
            />
          ) : (
            renderBuiltInLogoSvg(visual.logoKey ?? 'terminal')
          )}
        </div>
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-500">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{visual.title ?? 'Guess the IT / Software Logo'}</span>
          </div>
          {visual.caption ? <p className="text-xs text-ink-300">{visual.caption}</p> : null}
        </div>
      </div>
    );
  }

  if (visual.kind === 'connection_tiles') {
    return (
      <div className="space-y-3 rounded-xl border border-brand-500/35 bg-brand-500/8 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-50">
            <Grid2x2 className="h-4 w-4 text-brand-500" aria-hidden="true" />
            <span>{visual.title ?? 'Connection Clue Tiles'}</span>
          </div>
          {visual.subtitle ? (
            <span className="text-[11px] text-ink-300">{visual.subtitle}</span>
          ) : null}
        </div>
        {uploadedAssetSrc ? (
          <div className="flex justify-center rounded-lg border border-surface-800 bg-white p-2">
            <img
              src={uploadedAssetSrc}
              alt={visual.alt ?? visual.title ?? 'Connection visual clue'}
              className="max-h-44 rounded object-contain"
              loading="eager"
            />
          </div>
        ) : null}
        {visual.tiles && visual.tiles.length > 0 ? (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {visual.tiles.map((tile, tileIdx) => {
              const tileSrc = resolveVisualAssetSrc(tile, portal);
              return (
                <div
                  key={`${tile.badge ?? 'tile'}-${String(tileIdx)}-${tile.label}`}
                  className="space-y-1.5 rounded-lg border border-surface-800 bg-surface-900 px-3 py-2.5 shadow-2xs"
                >
                  {tile.badge ? (
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-500">
                      {tile.badge}
                    </p>
                  ) : null}
                  {tileSrc ? (
                    <div className="flex h-24 items-center justify-center overflow-hidden rounded border border-surface-800 bg-white p-1">
                      <img
                        src={tileSrc}
                        alt={
                          (tile.label.trim() ? tile.label : tile.badge) ?? 'Connection clue picture'
                        }
                        className="max-h-full max-w-full object-contain"
                        loading="eager"
                      />
                    </div>
                  ) : null}
                  {tile.label ? (
                    <p className="mt-0.5 text-sm font-medium text-ink-50">{tile.label}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  }

  const iconMap = {
    mystery_box: Box,
    riddle_clue: Compass,
    charades_prompt: Theater,
  } as const;
  const Icon = iconMap[visual.kind];

  return (
    <div className="space-y-3 rounded-xl border border-surface-800 bg-surface-950/75 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-ink-50">
          <Icon className="h-4 w-4 text-brand-500" aria-hidden="true" />
          <span>{visual.title ?? 'Challenge Cue Card'}</span>
        </div>
        {visual.subtitle ? (
          <span className="text-[11px] text-ink-300">{visual.subtitle}</span>
        ) : null}
      </div>
      {uploadedAssetSrc ? (
        <div className="flex justify-center rounded-lg border border-surface-800 bg-white p-2">
          <img
            src={uploadedAssetSrc}
            alt={visual.alt ?? visual.title ?? 'Visual challenge clue'}
            className="max-h-52 rounded object-contain"
            loading="eager"
          />
        </div>
      ) : null}
      {visual.clueCode ? (
        <div className="rounded border border-brand-500/30 bg-surface-900 px-3 py-2 font-mono text-xs font-semibold text-brand-500">
          {visual.clueCode}
        </div>
      ) : null}
      {visual.caption ? <p className="text-xs text-ink-300">{visual.caption}</p> : null}
    </div>
  );
}
