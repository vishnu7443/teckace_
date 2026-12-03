import { useEffect, useMemo, useRef, useState } from 'react';
import { Clapperboard, ImagePlus, Pause, Play, RotateCcw, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { resolveVisualAssetSrc } from '@/config/eventFormatCatalog';
import { uploadProtectedFile } from '@/services/storage/storageService';
import type { StoredFileMeta } from '@/types/activityEngine';

interface MemeAndAdStudioProps {
  eventId: string;
  activityId: string;
  activityType: string;
  customTypeKey: string | null;
  taskAssets: Array<StoredFileMeta>;
  responseData: Record<string, unknown>;
  onResponseDataChange: (next: Record<string, unknown>) => void;
  onAttachUploadedFile: (meta: StoredFileMeta) => void;
  disabled: boolean;
}

const MEME_BACKGROUNDS = [
  {
    id: 'terminal_dark',
    label: 'Prod Bug Terminal',
    bgTop: '#142119',
    bgBottom: '#1e3526',
    badge: 'SYSTEM LOG · 02:00 AM',
  },
  {
    id: 'exam_night',
    label: 'Exam Viva Survival',
    bgTop: '#1f2937',
    bgBottom: '#111827',
    badge: 'LAB VIVA · 08:59 AM',
  },
  {
    id: 'deploy_friday',
    label: 'Friday Deploy Panic',
    bgTop: '#4c0519',
    bgBottom: '#18181b',
    badge: 'PROD RELEASE · 05:55 PM',
  },
] as const;

export function MemeAndAdStudio({
  eventId,
  activityId,
  activityType,
  customTypeKey,
  taskAssets,
  responseData,
  onResponseDataChange,
  onAttachUploadedFile,
  disabled,
}: MemeAndAdStudioProps) {
  const isMemeMode = customTypeKey === 'meme_submission';
  const isAdMode = activityType === 'presentation_project' && !isMemeMode;

  if (!isMemeMode && !isAdMode) {
    return null;
  }

  return isMemeMode ? (
    <MemeGeneratorPanel
      eventId={eventId}
      activityId={activityId}
      taskAssets={taskAssets}
      responseData={responseData}
      onResponseDataChange={onResponseDataChange}
      onAttachUploadedFile={onAttachUploadedFile}
      disabled={disabled}
    />
  ) : (
    <AdStoryboardPanel
      responseData={responseData}
      onResponseDataChange={onResponseDataChange}
      disabled={disabled}
    />
  );
}

function MemeGeneratorPanel({
  eventId,
  activityId,
  taskAssets,
  responseData,
  onResponseDataChange,
  onAttachUploadedFile,
  disabled,
}: Omit<MemeAndAdStudioProps, 'activityType' | 'customTypeKey'>) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageAssets = useMemo(
    () => taskAssets.filter((f) => f.verifiedMime.startsWith('image/')),
    [taskAssets],
  );
  const [selectedAssetId, setSelectedAssetId] = useState<string>('');
  const [themeId, setThemeId] = useState<string>('terminal_dark');
  const [topText, setTopText] = useState('WHEN YOUR CODE PASSES ALL LOCAL TESTS');
  const [bottomText, setBottomText] = useState('AND PROD SAYS: SEGMENTATION FAULT');
  const [fontSize, setFontSize] = useState(32);
  const [rendering, setRendering] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const activeTheme = MEME_BACKGROUNDS.find((t) => t.id === themeId) ?? MEME_BACKGROUNDS[0];

    const drawOverlayText = (context: CanvasRenderingContext2D) => {
      context.textAlign = 'center';
      context.lineJoin = 'round';
      context.font = `800 ${String(fontSize)}px Impact, "Arial Black", sans-serif`;
      context.strokeStyle = '#090d0b';
      context.lineWidth = Math.max(4, Math.round(fontSize / 6));
      context.fillStyle = '#ffffff';

      if (topText.trim()) {
        context.strokeText(topText.toUpperCase(), w / 2, fontSize + 24, w - 36);
        context.fillText(topText.toUpperCase(), w / 2, fontSize + 24, w - 36);
      }
      if (bottomText.trim()) {
        context.strokeText(bottomText.toUpperCase(), w / 2, h - 26, w - 36);
        context.fillText(bottomText.toUpperCase(), w / 2, h - 26, w - 36);
      }
    };

    const selectedAsset = imageAssets.find((a) => a.id === selectedAssetId);
    const assetSrc = selectedAsset
      ? resolveVisualAssetSrc({ assetFileId: selectedAsset.id }, 'team')
      : null;

    if (assetSrc) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        drawOverlayText(ctx);
      };
      img.src = assetSrc;
      return;
    }

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, activeTheme.bgTop);
    grad.addColorStop(1, activeTheme.bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(205, 230, 188, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 24; x < w; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '600 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(activeTheme.badge, w / 2, h / 2);

    drawOverlayText(ctx);
  }, [themeId, topText, bottomText, fontSize, selectedAssetId, imageAssets]);

  const handleRenderAndAttach = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setRendering(true);
    setStatusMessage(null);
    try {
      const blob = await new Promise<Blob | null>((resolve) => {
        if (typeof canvas.toBlob !== 'function') {
          resolve(null);
          return;
        }
        canvas.toBlob((result) => {
          resolve(result);
        }, 'image/png');
      });
      if (!blob) {
        throw new Error('Browser canvas PNG export is unavailable in this environment.');
      }
      const file = new File([blob], `tekace-meme-${String(Date.now())}.png`, {
        type: 'image/png',
      });
      const uploaded = await uploadProtectedFile({
        bucketKind: 'team_submissions',
        eventId,
        activityId,
        file,
      });
      onAttachUploadedFile(uploaded);
      onResponseDataChange({
        ...responseData,
        meme_caption: `${topText.trim()} / ${bottomText.trim()}`,
      });
      setStatusMessage(`Attached rendered meme (${uploaded.originalFilename}) to your submission.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to attach rendered meme.');
    } finally {
      setRendering(false);
    }
  };

  return (
    <section
      aria-label="Live interactive meme creation studio"
      className="space-y-4 rounded-xl border border-sage-300/80 bg-surface-900 p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-ink-50">
          <Sparkles className="h-4 w-4 text-accent-500" aria-hidden="true" />
          Live Meme Studio · Interactive Canvas
        </span>
        <span className="rounded-full bg-sage-100 px-2.5 py-0.5 text-[11px] font-medium text-ink-200">
          Render PNG &amp; auto-attach to submission
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <div className="overflow-hidden rounded-lg border border-surface-800 bg-code-bg p-2">
          <canvas
            ref={canvasRef}
            width={640}
            height={380}
            className="h-auto w-full rounded"
            aria-label="Live meme preview canvas"
          />
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {MEME_BACKGROUNDS.map((bg) => (
              <button
                key={bg.id}
                type="button"
                disabled={disabled}
                onClick={() => {
                  setSelectedAssetId('');
                  setThemeId(bg.id);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  !selectedAssetId && themeId === bg.id
                    ? 'bg-brand-500 text-surface-900'
                    : 'border border-surface-800 bg-surface-950 text-ink-200'
                }`}
              >
                {bg.label}
              </button>
            ))}
            {imageAssets.map((img) => (
              <button
                key={img.id}
                type="button"
                disabled={disabled}
                onClick={() => {
                  setSelectedAssetId(img.id);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  selectedAssetId === img.id
                    ? 'bg-brand-500 text-surface-900'
                    : 'border border-surface-800 bg-surface-950 text-ink-200'
                }`}
              >
                Template: {img.originalFilename}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <label className="block space-y-1 text-xs">
              <span className="font-medium text-ink-200">Top Caption</span>
              <input
                type="text"
                disabled={disabled}
                value={topText}
                onChange={(e) => {
                  setTopText(e.target.value);
                }}
                className="w-full rounded border border-surface-700 bg-surface-950 px-3 py-1.5 text-xs text-ink-50"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="font-medium text-ink-200">Bottom Punchline</span>
              <input
                type="text"
                disabled={disabled}
                value={bottomText}
                onChange={(e) => {
                  setBottomText(e.target.value);
                }}
                className="w-full rounded border border-surface-700 bg-surface-950 px-3 py-1.5 text-xs text-ink-50"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-xs text-ink-200">
              <span>Caption Font Size ({String(fontSize)}px)</span>
              <input
                type="range"
                min={22}
                max={48}
                disabled={disabled}
                value={fontSize}
                onChange={(e) => {
                  setFontSize(Number(e.target.value));
                }}
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={disabled || rendering}
              onClick={() => {
                void handleRenderAndAttach();
              }}
            >
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              {rendering ? 'Rendering PNG...' : 'Render & Attach Meme PNG'}
            </Button>
          </div>

          {statusMessage ? (
            <p className="rounded border border-sage-200 bg-sage-100/70 px-3 py-1.5 text-xs text-ink-50">
              {statusMessage}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function AdStoryboardPanel({
  responseData,
  onResponseDataChange,
  disabled,
}: {
  responseData: Record<string, unknown>;
  onResponseDataChange: (next: Record<string, unknown>) => void;
  disabled: boolean;
}) {
  const [productName, setProductName] = useState('VoltBook X1 Laptop');
  const [tagline, setTagline] = useState('Compile faster than your deadline.');
  const [actOne, setActOne] = useState('Student racing 0% battery before compiler finishes.');
  const [actTwo, setActTwo] = useState('Switches to VoltBook X1 -> 10x build in 3 seconds.');
  const [actThree, setActThree] = useState('Freeze-frame pose + team jingle + tagline.');
  const [secondsElapsed, setSecondsElapsed] = useState(0);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setSecondsElapsed((prev) => {
        if (prev >= 60) {
          setRunning(false);
          return 60;
        }
        return prev + 1;
      });
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [running]);

  const currentActLabel =
    secondsElapsed < 15
      ? 'ACT 1 · HOOK (0-15s)'
      : secondsElapsed < 45
        ? 'ACT 2 · PRODUCT TWIST (15-45s)'
        : 'ACT 3 · TAGLINE & CTA (45-60s)';

  const syncToResponse = () => {
    const formatted = [
      `Product: ${productName.trim()}`,
      `Tagline: "${tagline.trim()}"`,
      `[0-15s Hook] ${actOne.trim()}`,
      `[15-45s Demo/Humor] ${actTwo.trim()}`,
      `[45-60s Call-to-Action] ${actThree.trim()}`,
    ].join('\n');
    onResponseDataChange({
      ...responseData,
      product_name: productName.trim(),
      tagline: tagline.trim(),
      responseText: formatted,
    });
  };

  return (
    <section
      aria-label="Live interactive commercial storyboard studio"
      className="space-y-4 rounded-xl border border-sage-300/80 bg-surface-900 p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clapperboard className="h-4 w-4 text-accent-500" aria-hidden="true" />
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-ink-50">
            60-Second Ad Storyboard &amp; Pitch Rehearsal Studio
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded bg-brand-500 px-2.5 py-0.5 font-mono text-xs font-bold text-surface-900">
            {String(secondsElapsed)}s / 60s · {currentActLabel}
          </span>
          <Button
            type="button"
            variant={running ? 'secondary' : 'primary'}
            size="sm"
            onClick={() => {
              setRunning((r) => !r);
            }}
          >
            {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {running ? 'Pause Pitch' : 'Run 60s Rehearsal'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setRunning(false);
              setSecondsElapsed(0);
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs">
          <span className="font-medium text-ink-200">Tech Product Featured</span>
          <input
            type="text"
            disabled={disabled}
            value={productName}
            onChange={(e) => {
              setProductName(e.target.value);
            }}
            className="w-full rounded border border-surface-700 bg-surface-950 px-3 py-1.5 text-xs text-ink-50"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="font-medium text-ink-200">Catchy Commercial Tagline</span>
          <input
            type="text"
            disabled={disabled}
            value={tagline}
            onChange={(e) => {
              setTagline(e.target.value);
            }}
            className="w-full rounded border border-surface-700 bg-surface-950 px-3 py-1.5 text-xs text-ink-50"
          />
        </label>
      </div>

      <div className="grid gap-2.5 md:grid-cols-3">
        {[
          {
            label: 'Act 1 · 0-15s Hook',
            value: actOne,
            setValue: setActOne,
            active: secondsElapsed < 15,
          },
          {
            label: 'Act 2 · 15-45s Demo Twist',
            value: actTwo,
            setValue: setActTwo,
            active: secondsElapsed >= 15 && secondsElapsed < 45,
          },
          {
            label: 'Act 3 · 45-60s Finale',
            value: actThree,
            setValue: setActThree,
            active: secondsElapsed >= 45,
          },
        ].map((beat) => (
          <label
            key={beat.label}
            className={`space-y-1 rounded-lg border p-2.5 text-xs transition ${
              beat.active ? 'border-brand-500 bg-sage-100/70' : 'border-surface-800 bg-surface-950'
            }`}
          >
            <span className="block font-semibold text-ink-50">{beat.label}</span>
            <textarea
              rows={2}
              disabled={disabled}
              value={beat.value}
              onChange={(e) => {
                beat.setValue(e.target.value);
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 p-2 text-xs text-ink-50"
            />
          </label>
        ))}
      </div>

      <div className="flex justify-end">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={syncToResponse}
        >
          Sync Storyboard Script Into Pitch Response
        </Button>
      </div>
    </section>
  );
}
