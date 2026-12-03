import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Binary,
  CheckCircle2,
  Compass,
  Eye,
  Hand,
  Link2,
  Pause,
  Play,
  RotateCcw,
  Scan,
  Sparkles,
  Timer,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type {
  CharadesStageSimSpec,
  ConnectionBoardSimSpec,
  LogoSpotlightSimSpec,
  MinuteSprintArrangeSimSpec,
  MysteryBoxTactileSimSpec,
  TreasureRouteMapSimSpec,
} from '@/config/simulationSpecs';

export function ConnectionBoardSim({ spec }: { spec: ConnectionBoardSimSpec }) {
  const defaultNodes = useMemo(
    () => [
      { id: 'node-a', label: 'Clue Signal #1', note: 'Inspect the first visual/term clue above.' },
      {
        id: 'node-b',
        label: 'Clue Signal #2',
        note: 'Look for shared OS / Network / Algorithm pattern.',
      },
      {
        id: 'node-c',
        label: 'Clue Signal #3',
        note: 'Eliminate literal meanings; connect the abstraction.',
      },
      {
        id: 'node-d',
        label: 'Synthesis Hub',
        note: 'Combine all linked signals into one canonical phrase.',
      },
    ],
    [],
  );

  const [revealedIds, setRevealedIds] = useState<Array<string>>(['node-a']);
  const [selectedId, setSelectedId] = useState<string>('node-a');

  const toggleNode = (id: string) => {
    setSelectedId(id);
    setRevealedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const selectedNode = defaultNodes.find((n) => n.id === selectedId) ?? defaultNodes[0];

  return (
    <div className="space-y-4 rounded-xl border border-sage-300/70 bg-surface-900 p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-accent-500" aria-hidden="true" />
          <span className="text-xs font-semibold uppercase tracking-wider text-ink-50">
            {spec.title}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {spec.categoryHint ? (
            <span className="rounded-full border border-sage-200 bg-sage-100 px-2.5 py-0.5 text-[11px] font-medium text-ink-200">
              Domain: {spec.categoryHint}
            </span>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setRevealedIds(defaultNodes.map((n) => n.id));
            }}
          >
            Reveal All Nodes
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setRevealedIds(['node-a']);
              setSelectedId('node-a');
            }}
          >
            Reset
          </Button>
        </div>
      </div>

      {/* SVG Neural Clue Web with stroke-dashoffset draw */}
      <div className="rounded-lg border border-surface-800 bg-surface-950 p-3">
        <svg
          viewBox="0 0 600 170"
          className="h-36 w-full select-none"
          role="img"
          aria-label="Interactive connection clue synthesis web"
        >
          <defs>
            <linearGradient id="conn-hub-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#182b1e" />
              <stop offset="100%" stopColor="#3a6b42" />
            </linearGradient>
          </defs>
          {/* Animated connecting spokes to central synthesis node */}
          <path
            d="M 110 42 Q 220 42 300 85"
            fill="none"
            stroke="#3a6b42"
            strokeWidth="2.5"
            strokeDasharray="240"
            className="sim-draw-path"
          />
          <path
            d="M 110 128 Q 220 128 300 85"
            fill="none"
            stroke="#3a6b42"
            strokeWidth="2.5"
            strokeDasharray="240"
            className="sim-draw-path"
          />
          <path
            d="M 490 42 Q 380 42 300 85"
            fill="none"
            stroke="#3a6b42"
            strokeWidth="2.5"
            strokeDasharray="240"
            className="sim-draw-path"
          />
          <path
            d="M 490 128 Q 380 128 300 85"
            fill="none"
            stroke="#b58d3d"
            strokeWidth="2.5"
            strokeDasharray="240"
            className="sim-draw-path"
          />

          {/* Central hub pulse */}
          <circle
            cx="300"
            cy="85"
            r="34"
            fill="none"
            stroke="#9fd184"
            strokeWidth="2"
            className="sim-pulse-ring"
          />
          <circle cx="300" cy="85" r="28" fill="url(#conn-hub-grad)" />
          <text x="300" y="89" textAnchor="middle" fill="#fcfbf8" fontSize="13" fontWeight="700">
            CONNECT
          </text>

          {[
            { id: 'node-a', x: 110, y: 42, short: 'Node 1' },
            { id: 'node-b', x: 110, y: 128, short: 'Node 2' },
            { id: 'node-c', x: 490, y: 42, short: 'Node 3' },
            { id: 'node-d', x: 490, y: 128, short: 'Synthesis' },
          ].map((pt) => {
            const active = selectedId === pt.id;
            const revealed = revealedIds.includes(pt.id);
            return (
              <g
                key={pt.id}
                onClick={() => {
                  toggleNode(pt.id);
                }}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  x={pt.x - 62}
                  y={pt.y - 20}
                  width="124"
                  height="40"
                  rx="10"
                  fill={revealed ? '#e7f3df' : '#eef2ea'}
                  stroke={active ? '#182b1e' : '#bec7ba'}
                  strokeWidth={active ? '2.5' : '1.5'}
                />
                <text
                  x={pt.x}
                  y={pt.y + 4}
                  textAnchor="middle"
                  fill="#182b1e"
                  fontSize="11"
                  fontWeight="600"
                >
                  {revealed ? pt.short : 'Click to Probe'}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {selectedNode ? (
        <div className="sim-pop-overshoot rounded-lg border border-sage-200 bg-sage-100/70 px-3.5 py-2.5 text-xs text-ink-200">
          <span className="font-semibold text-ink-50">{selectedNode.label}: </span>
          {selectedNode.note} ({String(revealedIds.length)}/{String(defaultNodes.length)} nodes
          pinned)
        </div>
      ) : null}
    </div>
  );
}

export function CharadesStageSim({ spec }: { spec: CharadesStageSimSpec }) {
  return <CharadesStageSimInner key={String(spec.durationSeconds)} spec={spec} />;
}

function CharadesStageSimInner({ spec }: { spec: CharadesStageSimSpec }) {
  const [secondsLeft, setSecondsLeft] = useState(spec.durationSeconds);
  const [running, setRunning] = useState(false);
  const [checkedRules, setCheckedRules] = useState<Array<number>>([]);

  useEffect(() => {
    if (!running) {
      return;
    }
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [running]);

  const progressPct = Math.max(
    0,
    Math.min(100, Math.round((secondsLeft / Math.max(1, spec.durationSeconds)) * 100)),
  );

  return (
    <div className="space-y-4 rounded-xl border border-sage-300/70 bg-surface-900 p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-50">
            <Sparkles className="h-4 w-4 text-accent-500" aria-hidden="true" />
            {spec.title}
          </p>
          <p className="text-xs text-ink-400">
            Category: <strong className="text-ink-50">{spec.categoryLabel}</strong> · Cue Length:{' '}
            <strong className="text-ink-50">{spec.wordCountHint}</strong>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`rounded-lg px-3 py-1 font-mono text-base font-bold tabular-nums ${
              secondsLeft <= 15
                ? 'bg-status-danger/15 text-status-danger'
                : 'bg-brand-500 text-surface-900'
            }`}
          >
            {String(secondsLeft)}s
          </span>
          <Button
            type="button"
            variant={running ? 'secondary' : 'primary'}
            size="sm"
            onClick={() => {
              setRunning((r) => !r);
            }}
          >
            {running ? (
              <>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Start Stage Timer
              </>
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setRunning(false);
              setSecondsLeft(spec.durationSeconds);
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset
          </Button>
        </div>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-850">
        <div
          className="h-full rounded-full bg-accent-500 transition-all duration-300"
          style={{ width: `${String(progressPct)}%` }}
        />
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {spec.actDirectives.map((rule, idx) => {
          const checked = checkedRules.includes(idx);
          return (
            <button
              key={rule}
              type="button"
              onClick={() => {
                setCheckedRules((prev) =>
                  prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx],
                );
              }}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                checked
                  ? 'border-status-success/40 bg-sage-100 text-status-success'
                  : 'border-surface-800 bg-surface-950 text-ink-200 hover:border-surface-700'
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{rule}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface OrderTile {
  uid: string;
  label: string;
}

interface MinuteSprintArrangeSimProps {
  spec: MinuteSprintArrangeSimSpec;
  currentDraft: unknown;
  onSyncDraft: (value: string) => void;
  disabled: boolean;
  roundSecondsLeft: number | null;
}

export function MinuteSprintArrangeSim(props: MinuteSprintArrangeSimProps) {
  const resetKey = `${props.spec.initialItems.join('|')}::${props.spec.joinSeparator}`;
  return <MinuteSprintArrangeSimInner key={resetKey} {...props} />;
}

function MinuteSprintArrangeSimInner({
  spec,
  currentDraft,
  onSyncDraft,
  disabled,
  roundSecondsLeft,
}: MinuteSprintArrangeSimProps) {
  const buildInitialTiles = (): Array<OrderTile> => {
    const rawStr = typeof currentDraft === 'string' ? currentDraft.trim() : '';
    const parsedFromDraft =
      rawStr.length > 0
        ? rawStr
            .split(spec.joinSeparator)
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
    const source =
      parsedFromDraft.length === spec.initialItems.length ? parsedFromDraft : spec.initialItems;
    return source.map((label, idx) => ({ uid: `tile-${String(idx)}-${label}`, label }));
  };

  const [tiles, setTiles] = useState<Array<OrderTile>>(buildInitialTiles);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);

  const commitOrder = (nextTiles: Array<OrderTile>) => {
    setTiles(nextTiles);
    if (spec.syncToAnswer && !disabled) {
      onSyncDraft(nextTiles.map((t) => t.label).join(spec.joinSeparator));
    }
  };

  const moveTile = (index: number, delta: -1 | 1) => {
    if (disabled) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= tiles.length) return;
    const next = [...tiles];
    const currentItem = next[index];
    const swapItem = next[targetIdx];
    if (!currentItem || !swapItem) return;
    next[index] = swapItem;
    next[targetIdx] = currentItem;
    commitOrder(next);
  };

  const handleTileClick = (uid: string) => {
    if (disabled) return;
    if (!selectedUid) {
      setSelectedUid(uid);
      return;
    }
    if (selectedUid === uid) {
      setSelectedUid(null);
      return;
    }
    const idxA = tiles.findIndex((t) => t.uid === selectedUid);
    const idxB = tiles.findIndex((t) => t.uid === uid);
    if (idxA === -1 || idxB === -1) {
      setSelectedUid(null);
      return;
    }
    const next = [...tiles];
    const tileA = next[idxA];
    const tileB = next[idxB];
    if (!tileA || !tileB) return;
    next[idxA] = tileB;
    next[idxB] = tileA;
    setSelectedUid(null);
    commitOrder(next);
  };

  const joinedSequence = tiles.map((t) => t.label).join(spec.joinSeparator);
  const activeSeconds = roundSecondsLeft ?? spec.durationSeconds;

  return (
    <div className="space-y-4 rounded-xl border border-sage-300/80 bg-surface-900 p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-50">
            <Timer className="h-4 w-4 text-accent-500" aria-hidden="true" />
            {spec.title}
          </p>
          <p className="text-xs text-ink-400">{spec.instructionLabel}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-sage-100 px-2.5 py-1 font-mono text-xs font-semibold text-ink-50">
            Sprint Cap: {String(activeSeconds)}s
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => {
              const reset = spec.initialItems.map((label, idx) => ({
                uid: `tile-${String(idx)}-${label}`,
                label,
              }));
              setSelectedUid(null);
              commitOrder(reset);
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset Blocks
          </Button>
        </div>
      </div>

      <div className="space-y-2" role="list" aria-label="Interactive sortable sequence blocks">
        {tiles.map((tile, idx) => {
          const isSelected = selectedUid === tile.uid;
          return (
            <div
              key={tile.uid}
              role="listitem"
              className={`sim-pop-overshoot flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 transition ${
                isSelected
                  ? 'border-brand-500 bg-sage-100 ring-2 ring-brand-500/20'
                  : 'border-surface-800 bg-surface-950 hover:border-surface-700'
              }`}
            >
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  handleTileClick(tile.uid);
                }}
                className="flex flex-1 items-center gap-3 text-left"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-brand-500 font-mono text-xs font-bold text-surface-900">
                  {String(idx + 1)}
                </span>
                <span className="font-mono text-sm font-medium text-ink-50">{tile.label}</span>
                {isSelected ? (
                  <span className="rounded bg-brand-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-brand-500">
                    Click another tile to swap
                  </span>
                ) : null}
              </button>

              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Move ${tile.label} up`}
                  disabled={disabled || idx === 0}
                  onClick={() => {
                    moveTile(idx, -1);
                  }}
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Move ${tile.label} down`}
                  disabled={disabled || idx === tiles.length - 1}
                  onClick={() => {
                    moveTile(idx, 1);
                  }}
                >
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-surface-800 bg-surface-950 px-3 py-2 text-xs">
        <div className="font-mono text-ink-200">
          <span className="font-sans font-medium text-ink-400">Assembled Order: </span>
          <span className="font-semibold text-ink-50">{joinedSequence}</span>
        </div>
        {spec.syncToAnswer ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={disabled}
            onClick={() => {
              onSyncDraft(joinedSequence);
            }}
          >
            Sync Order to Response
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function LogoSpotlightSim({ spec }: { spec: LogoSpotlightSimSpec }) {
  const [lensMode, setLensMode] = useState<'spotlight' | 'blueprint'>(
    spec.effectMode === 'spotlight' ? 'spotlight' : 'blueprint',
  );

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-800 bg-surface-900 px-4 py-3 text-xs">
      <div className="flex items-center gap-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sage-100 text-accent-500">
          <Eye className="h-4 w-4" aria-hidden="true" />
        </span>
        <div>
          <p className="font-semibold text-ink-50">{spec.title}</p>
          <p className="text-[11px] text-ink-400">Sector Hint: {spec.clueTag}</p>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setLensMode('spotlight');
          }}
          className={`rounded-md px-2.5 py-1 font-medium transition ${
            lensMode === 'spotlight'
              ? 'bg-brand-500 text-surface-900'
              : 'border border-surface-800 bg-surface-950 text-ink-200'
          }`}
        >
          Spotlight Mode
        </button>
        <button
          type="button"
          onClick={() => {
            setLensMode('blueprint');
          }}
          className={`rounded-md px-2.5 py-1 font-medium transition ${
            lensMode === 'blueprint'
              ? 'bg-brand-500 text-surface-900'
              : 'border border-surface-800 bg-surface-950 text-ink-200'
          }`}
        >
          Vector Grid Cue
        </button>
      </div>
    </div>
  );
}

export function MysteryBoxTactileSim({ spec }: { spec: MysteryBoxTactileSimSpec }) {
  const [scannedIds, setScannedIds] = useState<Array<string>>([]);
  const [activeZoneId, setActiveZoneId] = useState<string>(spec.probeZones[0]?.id ?? '');

  const handleProbe = (zoneId: string) => {
    setActiveZoneId(zoneId);
    setScannedIds((prev) => (prev.includes(zoneId) ? prev : [...prev, zoneId]));
  };

  const activeZone =
    spec.probeZones.find((z) => z.id === activeZoneId) ?? spec.probeZones[0] ?? null;

  return (
    <div className="space-y-4 rounded-xl border border-sage-300/80 bg-surface-900 p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-50">
          <Hand className="h-4 w-4 text-accent-500" aria-hidden="true" />
          {spec.title} · {spec.boxCode}
        </p>
        <span className="rounded-full bg-sage-100 px-2.5 py-0.5 font-mono text-[11px] font-medium text-ink-50">
          {String(scannedIds.length)}/{String(spec.probeZones.length)} tactile zones probed
        </span>
      </div>

      <div className="grid gap-4 md:grid-cols-[200px_1fr]">
        {/* Sealed Blind Box SVG */}
        <div className="flex flex-col items-center justify-center rounded-lg border border-surface-800 bg-code-bg p-3 text-code-ink">
          <svg
            viewBox="0 0 180 140"
            className="h-32 w-full"
            role="img"
            aria-label={`Sealed mystery box ${spec.boxCode}`}
          >
            <rect
              x="28"
              y="26"
              width="124"
              height="88"
              rx="10"
              fill="#1b2c21"
              stroke="#9fd184"
              strokeWidth="2"
            />
            <line x1="28" y1="54" x2="152" y2="54" stroke="#3a6b42" strokeWidth="1.5" />
            <circle
              cx="90"
              cy="82"
              r="22"
              fill="none"
              stroke="#9fd184"
              strokeWidth="2"
              className="sim-pulse-ring"
            />
            <circle cx="90" cy="82" r="14" fill="#285232" />
            <text x="90" y="86" textAnchor="middle" fill="#eaf1eb" fontSize="11" fontWeight="700">
              ?
            </text>
            <text x="90" y="44" textAnchor="middle" fill="#cde6bc" fontSize="9">
              SEALED · BLIND TOUCH
            </text>
          </svg>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {spec.probeZones.map((zone) => {
              const selected = activeZone?.id === zone.id;
              const scanned = scannedIds.includes(zone.id);
              return (
                <button
                  key={zone.id}
                  type="button"
                  onClick={() => {
                    handleProbe(zone.id);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                    selected
                      ? 'border-brand-500 bg-brand-500 text-surface-900'
                      : scanned
                        ? 'border-sage-300 bg-sage-100 text-ink-50'
                        : 'border-surface-800 bg-surface-950 text-ink-200 hover:border-surface-700'
                  }`}
                >
                  <Scan className="h-3.5 w-3.5" aria-hidden="true" />
                  {zone.zoneName}
                </button>
              );
            })}
          </div>

          {activeZone ? (
            <div className="sim-pop-overshoot rounded-lg border border-sage-200 bg-surface-950 p-3 text-xs text-ink-200">
              <p className="font-semibold text-ink-50">{activeZone.zoneName} Sensor Reading:</p>
              <p className="mt-1 leading-relaxed">{activeZone.sensorNote}</p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function decodeCipherLive(mode: TreasureRouteMapSimSpec['cipherTool'], input: string): string {
  const cleaned = input.trim();
  if (!cleaned) return '';
  if (mode === 'ascii_binary') {
    return cleaned
      .split(/\s+/)
      .map((chunk) => {
        if (!/^[01]{4,8}$/.test(chunk)) return '?';
        return String.fromCharCode(Number.parseInt(chunk, 2));
      })
      .join('');
  }
  if (mode === 'hex') {
    return cleaned
      .split(/\s+/)
      .map((chunk) => {
        const cleanHex = chunk.replace(/^0x/i, '');
        if (!/^[0-9a-f]{2}$/i.test(cleanHex)) return '?';
        return String.fromCharCode(Number.parseInt(cleanHex, 16));
      })
      .join('');
  }
  return cleaned;
}

function decodeCaesar(input: string, shift: number): string {
  return input.replace(/[a-zA-Z]/g, (ch) => {
    const base = ch <= 'Z' ? 65 : 97;
    const code = ch.charCodeAt(0) - base;
    return String.fromCharCode(((code - shift + 26) % 26) + base);
  });
}

export function TreasureRouteMapSim({ spec }: { spec: TreasureRouteMapSimSpec }) {
  const [selectedWaypoint, setSelectedWaypoint] = useState(
    spec.waypoints.find((w) => w.active)?.code ?? spec.waypoints[0]?.code ?? '',
  );
  const [cipherInput, setCipherInput] = useState(spec.sampleCipherInput ?? '');
  const [caesarShift, setCaesarShift] = useState(3);

  const decodedText = useMemo(() => {
    if (spec.cipherTool === 'caesar') {
      return decodeCaesar(cipherInput, caesarShift);
    }
    return decodeCipherLive(spec.cipherTool, cipherInput);
  }, [spec.cipherTool, cipherInput, caesarShift]);

  const count = Math.max(2, spec.waypoints.length);
  const spacing = 520 / (count - 1);

  return (
    <div className="space-y-4 rounded-xl border border-sage-300/80 bg-surface-900 p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-50">
          <Compass className="h-4 w-4 text-accent-500" aria-hidden="true" />
          {spec.title}
        </p>
        <span className="rounded-full bg-sage-100 px-2.5 py-0.5 text-[11px] font-medium text-ink-200">
          Selected Stop: {selectedWaypoint || 'Start'}
        </span>
      </div>

      {/* Animated SVG Trail Route */}
      <div className="rounded-lg border border-surface-800 bg-surface-950 p-3">
        <svg
          viewBox="0 0 600 115"
          className="h-28 w-full select-none"
          role="img"
          aria-label="Campus treasure route map checkpoints"
        >
          <path
            d={`M 40 52 L ${String(40 + spacing * (count - 1))} 52`}
            fill="none"
            stroke="#3a6b42"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray="600"
            className="sim-draw-path"
          />
          {spec.waypoints.map((wp, idx) => {
            const cx = 40 + idx * spacing;
            const isSelected = selectedWaypoint === wp.code;
            const fill = wp.cleared ? '#165b33' : wp.active ? '#b58d3d' : '#eef2ea';
            const textColor = wp.cleared || wp.active ? '#fcfbf8' : '#182b1e';
            return (
              <g
                key={wp.code}
                onClick={() => {
                  setSelectedWaypoint(wp.code);
                }}
                style={{ cursor: 'pointer' }}
              >
                {wp.active ? (
                  <circle
                    cx={cx}
                    cy={52}
                    r="21"
                    fill="none"
                    stroke="#b58d3d"
                    strokeWidth="2"
                    className="sim-pulse-ring"
                  />
                ) : null}
                <circle
                  cx={cx}
                  cy={52}
                  r="16"
                  fill={fill}
                  stroke={isSelected ? '#182b1e' : '#bec7ba'}
                  strokeWidth={isSelected ? '3' : '1.5'}
                />
                <text
                  x={cx}
                  y={56}
                  textAnchor="middle"
                  fill={textColor}
                  fontSize="9.5"
                  fontWeight="700"
                >
                  {wp.code}
                </text>
                <text
                  x={cx}
                  y={90}
                  textAnchor="middle"
                  fill="#334237"
                  fontSize="10"
                  fontWeight="600"
                >
                  {wp.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {spec.cipherTool !== 'none' ? (
        <div className="space-y-2.5 rounded-lg border border-surface-800 bg-surface-950 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-ink-50">
              <Binary className="h-4 w-4 text-accent-500" aria-hidden="true" />
              Live {spec.cipherTool === 'ascii_binary' ? 'ASCII Binary' : spec.cipherTool} Decoder
              Workbench
            </span>
            {spec.cipherTool === 'caesar' ? (
              <label className="flex items-center gap-2 text-xs text-ink-200">
                Shift: <span className="font-mono font-bold">{String(caesarShift)}</span>
                <input
                  type="range"
                  min={1}
                  max={25}
                  value={caesarShift}
                  onChange={(e) => {
                    setCaesarShift(Number(e.target.value));
                  }}
                />
              </label>
            ) : null}
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={cipherInput}
              onChange={(e) => {
                setCipherInput(e.target.value);
              }}
              placeholder="Paste clue bits / hex / ciphertext to inspect..."
              aria-label="Treasure cipher workbench input"
              className="rounded-md border border-surface-700 bg-surface-900 px-3 py-1.5 font-mono text-xs text-ink-50 focus:border-brand-500 focus:outline-none"
            />
            <div className="flex items-center justify-between rounded-md border border-sage-200 bg-sage-100/70 px-3 py-1.5 font-mono text-xs">
              <span className="text-ink-400">Decoded:</span>
              <span className="font-bold text-ink-50">{decodedText || '—'}</span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
