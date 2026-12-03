import { ImagePlus, Trash2 } from 'lucide-react';
import { type ChangeEvent, useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import type {
  BuiltInLogoKey,
  VisualPuzzleSpec,
  VisualPuzzleTileSpec,
} from '@/config/eventFormatCatalog';
import {
  BUILTIN_LOGO_CHOICES,
  validateClientVisualImageFile,
} from '@/features/admin/utils/templateDraft';
import { VisualPuzzleCard } from '@/features/challenge-engine/components/VisualPuzzleCard';

export interface VisualPuzzleEditorSectionProps {
  value: VisualPuzzleSpec | null;
  onChange: (next: VisualPuzzleSpec | null) => void;
  /** Immediate mode (e.g. ChallengeBuilderEditor) uploads directly to backend storage. */
  onImmediateUpload?: (file: File) => Promise<{ assetFileId: string }>;
  /** Deferred mode (e.g. EventFormatTemplateEditor) queues File before event ID exists. */
  onQueueMainFile?: (file: File | null) => void;
  onQueueTileFile?: (tileIndex: number, file: File | null) => void;
  compact?: boolean;
}

const VISUAL_KINDS: ReadonlyArray<{ value: VisualPuzzleSpec['kind']; label: string }> = [
  { value: 'logo_badge', label: 'Logo / Image Card (Uploaded Logo or Tech SVG)' },
  { value: 'connection_tiles', label: 'Connection Clues (Words and/or Pictures)' },
  { value: 'mystery_box', label: 'Mystery Box Hardware Cue Card' },
  { value: 'riddle_clue', label: 'Treasure Hunt Riddle / Cipher Card' },
  { value: 'charades_prompt', label: 'Dumb Charades Silent Act Card' },
];

export function VisualPuzzleEditorSection({
  value,
  onChange,
  onImmediateUpload,
  onQueueMainFile,
  onQueueTileFile,
  compact = false,
}: VisualPuzzleEditorSectionProps) {
  const mainFileInputId = useId();
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadingMain, setUploadingMain] = useState(false);

  const handleKindChange = (rawKind: string): void => {
    setUploadError(null);
    if (!rawKind) {
      onQueueMainFile?.(null);
      onChange(null);
      return;
    }
    const kind = rawKind as VisualPuzzleSpec['kind'];
    const base: VisualPuzzleSpec = {
      ...(value ?? {}),
      kind,
    };
    if (kind === 'logo_badge' && !base.logoKey) {
      base.logoKey = 'docker';
    }
    if (kind === 'connection_tiles' && (!base.tiles || base.tiles.length === 0)) {
      base.tiles = [
        { badge: 'Clue 1', label: 'Word / Clue 1' },
        { badge: 'Clue 2', label: 'Word / Clue 2' },
        { badge: 'Clue 3', label: 'Word / Clue 3' },
        { badge: 'Clue 4', label: 'Word / Clue 4' },
      ];
    }
    onChange(base);
  };

  const handleMainImageSelect = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      return;
    }
    const err = validateClientVisualImageFile(file);
    if (err) {
      setUploadError(err);
      return;
    }
    setUploadError(null);
    const activeKind = value?.kind ?? 'logo_badge';

    if (onImmediateUpload) {
      setUploadingMain(true);
      try {
        const uploaded = await onImmediateUpload(file);
        onChange({
          ...(value ?? { kind: activeKind }),
          kind: activeKind,
          assetFileId: uploaded.assetFileId,
          imageUrl: undefined,
          alt: value?.alt ?? file.name,
        });
      } catch (uploadErr) {
        setUploadError(uploadErr instanceof Error ? uploadErr.message : 'Logo upload failed.');
      } finally {
        setUploadingMain(false);
      }
      return;
    }

    onQueueMainFile?.(file);
  };

  const handleTileImageSelect = async (
    tileIdx: number,
    e: ChangeEvent<HTMLInputElement>,
  ): Promise<void> => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !value) {
      return;
    }
    const err = validateClientVisualImageFile(file);
    if (err) {
      setUploadError(err);
      return;
    }
    setUploadError(null);

    if (onImmediateUpload) {
      setUploadingMain(true);
      try {
        const uploaded = await onImmediateUpload(file);
        const nextTiles = (value.tiles ?? []).map((t, i) =>
          i === tileIdx ? { ...t, assetFileId: uploaded.assetFileId, imageUrl: undefined } : t,
        );
        onChange({ ...value, tiles: nextTiles });
      } catch (uploadErr) {
        setUploadError(uploadErr instanceof Error ? uploadErr.message : 'Tile upload failed.');
      } finally {
        setUploadingMain(false);
      }
      return;
    }

    onQueueTileFile?.(tileIdx, file);
  };

  const updateTile = (idx: number, patch: Partial<VisualPuzzleTileSpec>): void => {
    if (!value) {
      return;
    }
    const nextTiles = (value.tiles ?? []).map((t, i) => (i === idx ? { ...t, ...patch } : t));
    onChange({ ...value, tiles: nextTiles });
  };

  const hasCustomImage = Boolean(value?.assetFileId ?? value?.imageUrl);

  return (
    <div className="space-y-3 rounded-lg border border-surface-800 bg-surface-950/60 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <ImagePlus className="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
          <span className="font-semibold text-ink-50">Visual Clue / Logo / Asset Display</span>
        </div>
        <select
          aria-label="Visual puzzle card type"
          value={value?.kind ?? ''}
          onChange={(e) => {
            handleKindChange(e.target.value);
          }}
          className="rounded border border-surface-700 bg-surface-900 px-2 py-1 text-xs text-ink-50"
        >
          <option value="">No Visual Card (Text Only)</option>
          {VISUAL_KINDS.map((vk) => (
            <option key={vk.value} value={vk.value}>
              {vk.label}
            </option>
          ))}
        </select>
      </div>

      {uploadError ? (
        <p
          role="alert"
          className="rounded border border-status-danger/40 bg-status-danger/10 p-2 text-status-danger"
        >
          {uploadError}
        </p>
      ) : null}

      {value ? (
        <div className="space-y-3">
          {!compact ? <VisualPuzzleCard visual={value} portal="admin" /> : null}

          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-ink-300">Visual Card Heading</span>
              <input
                type="text"
                value={value.title ?? ''}
                placeholder="e.g. Identify Software Logo #1"
                onChange={(e) => {
                  onChange({ ...value, title: e.target.value });
                }}
                className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-ink-50"
              />
            </label>
            <label className="space-y-1">
              <span className="text-ink-300">Subtitle / Clue Hint</span>
              <input
                type="text"
                value={value.caption ?? value.subtitle ?? ''}
                placeholder="Optional short clue caption"
                onChange={(e) => {
                  onChange({ ...value, caption: e.target.value, subtitle: e.target.value });
                }}
                className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-ink-50"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded border border-surface-800 bg-surface-900/70 p-2.5">
            <label
              htmlFor={mainFileInputId}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-brand-500/45 bg-brand-500/12 px-2.5 py-1.5 font-medium text-brand-500 hover:bg-brand-500/20"
            >
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              {uploadingMain
                ? 'Uploading...'
                : hasCustomImage
                  ? 'Replace Uploaded Logo / Image'
                  : 'Upload Logo / Clue Image (PNG, JPG, WebP)'}
            </label>
            <input
              id={mainFileInputId}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={uploadingMain}
              onChange={(e) => {
                void handleMainImageSelect(e);
              }}
              className="sr-only"
            />

            {hasCustomImage ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  onQueueMainFile?.(null);
                  onChange({ ...value, assetFileId: undefined, imageUrl: undefined });
                }}
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Remove Image
              </Button>
            ) : null}

            {value.kind === 'logo_badge' ? (
              <label className="ml-auto flex items-center gap-1.5 text-ink-300">
                <span>Built-in SVG Fallback:</span>
                <select
                  aria-label="Built-in tech SVG logo"
                  value={value.logoKey ?? 'docker'}
                  onChange={(e) => {
                    onChange({ ...value, logoKey: e.target.value as BuiltInLogoKey });
                  }}
                  className="rounded border border-surface-700 bg-surface-950 px-2 py-1 text-ink-50"
                >
                  {BUILTIN_LOGO_CHOICES.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          {value.kind === 'mystery_box' ||
          value.kind === 'riddle_clue' ||
          value.kind === 'charades_prompt' ? (
            <label className="block space-y-1">
              <span className="text-ink-300">Cue / Cipher Code Banner</span>
              <input
                type="text"
                value={value.clueCode ?? ''}
                placeholder="e.g. BLOCK-B-LAB2 or KEYWORDS CHECKED BY SERVER"
                onChange={(e) => {
                  onChange({ ...value, clueCode: e.target.value });
                }}
                className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-ink-50"
              />
            </label>
          ) : null}

          {value.kind === 'connection_tiles' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-ink-200">
                  Connection Clue Cards (Words &amp;/or Pictures)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const prevTiles = value.tiles ?? [];
                    onChange({
                      ...value,
                      tiles: [
                        ...prevTiles,
                        { badge: `Clue ${String(prevTiles.length + 1)}`, label: '' },
                      ],
                    });
                  }}
                >
                  + Add Clue Tile
                </Button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {(value.tiles ?? []).map((tile, idx) => (
                  <div
                    key={`tile-edit-${String(idx)}`}
                    className="space-y-1.5 rounded border border-surface-800 bg-surface-900 p-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={tile.badge ?? ''}
                        placeholder={`Clue ${String(idx + 1)}`}
                        aria-label={`Tile ${String(idx + 1)} badge`}
                        onChange={(e) => {
                          updateTile(idx, { badge: e.target.value });
                        }}
                        className="w-20 rounded border border-surface-700 bg-surface-950 px-2 py-1 text-[11px] text-ink-300"
                      />
                      <input
                        type="text"
                        value={tile.label}
                        placeholder="Word / concept clue"
                        aria-label={`Tile ${String(idx + 1)} word`}
                        onChange={(e) => {
                          updateTile(idx, { label: e.target.value });
                        }}
                        className="flex-1 rounded border border-surface-700 bg-surface-950 px-2 py-1 text-xs text-ink-50"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <label className="cursor-pointer text-brand-500 hover:underline">
                        <span>
                          {tile.imageUrl || tile.assetFileId ? 'Replace Picture' : '+ Picture'}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => {
                            void handleTileImageSelect(idx, e);
                          }}
                          className="sr-only"
                        />
                      </label>
                      {tile.imageUrl || tile.assetFileId ? (
                        <button
                          type="button"
                          onClick={() => {
                            onQueueTileFile?.(idx, null);
                            updateTile(idx, { assetFileId: undefined, imageUrl: undefined });
                          }}
                          className="text-ink-400 hover:text-status-danger"
                        >
                          Clear pic
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
