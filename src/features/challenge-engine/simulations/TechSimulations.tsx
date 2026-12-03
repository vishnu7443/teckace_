import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cpu,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  WifiOff,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type {
  AiDefenseCoreSimSpec,
  AirgapRegisterLabSimSpec,
  ForensicTerminalSimSpec,
  HardwareParadoxBenchSimSpec,
  SocCodeRedSimSpec,
} from '@/config/simulationSpecs';

export function ForensicTerminalSim({ spec }: { spec: ForensicTerminalSimSpec }) {
  const [activeTab, setActiveTab] = useState<'logs' | 'tree' | 'hex'>('logs');
  const [logFilter, setLogFilter] = useState<'ALL' | 'ALERT'>('ALL');
  const [selectedPid, setSelectedPid] = useState<number | null>(
    spec.processTree.find((p) => p.state === 'phantom')?.pid ?? spec.processTree[0]?.pid ?? null,
  );
  const [selectedHexOffset, setSelectedHexOffset] = useState<string>(spec.hexRows[0]?.offset ?? '');

  const visibleLogs =
    logFilter === 'ALERT' ? spec.logs.filter((l) => l.level === 'ALERT') : spec.logs;

  const selectedProcess = spec.processTree.find((p) => p.pid === selectedPid) ?? null;
  const selectedHex = spec.hexRows.find((r) => r.offset === selectedHexOffset) ?? null;

  return (
    <div className="space-y-3 rounded-xl border border-code-border bg-code-bg p-4 text-code-ink shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-code-border pb-2.5">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-emerald-300" aria-hidden="true" />
          <span className="font-mono text-xs font-semibold text-emerald-200">
            {spec.hostname} · {spec.caseId}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'logs', label: 'Syslog Stream' },
              { id: 'tree', label: 'Process Tree' },
              { id: 'hex', label: 'Hex Socket Inspector' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
              }}
              className={`rounded px-2.5 py-1 font-mono text-[11px] font-medium transition ${
                activeTab === tab.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'border border-code-border bg-slate-900/60 text-code-ink hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'logs' ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setLogFilter('ALL');
              }}
              className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                logFilter === 'ALL' ? 'bg-slate-700 text-white' : 'text-slate-400'
              }`}
            >
              ALL ({String(spec.logs.length)})
            </button>
            <button
              type="button"
              onClick={() => {
                setLogFilter('ALERT');
              }}
              className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                logFilter === 'ALERT' ? 'bg-rose-500/30 text-rose-200' : 'text-slate-400'
              }`}
            >
              ALERTS ONLY ({String(spec.logs.filter((l) => l.level === 'ALERT').length)})
            </button>
          </div>
          <div className="space-y-1.5 rounded-lg border border-code-border bg-black/40 p-3 font-mono text-xs">
            {visibleLogs.map((entry, idx) => (
              <div
                key={`${entry.ts}-${String(idx)}`}
                className={`flex gap-2 rounded px-2 py-1 ${
                  entry.level === 'ALERT'
                    ? 'border border-rose-500/40 bg-rose-950/50 text-rose-200'
                    : entry.level === 'WARN'
                      ? 'text-amber-200'
                      : 'text-slate-300'
                }`}
              >
                <span className="shrink-0 text-slate-400">{entry.ts}</span>
                <span className="shrink-0 font-bold">[{entry.level}]</span>
                <span className="break-all">{entry.line}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {activeTab === 'tree' ? (
        <div className="space-y-3">
          <svg
            viewBox="0 0 600 135"
            className="h-32 w-full rounded-lg border border-code-border bg-black/35"
            role="img"
            aria-label="Forensic Linux process tree graph"
          >
            {spec.processTree.map((proc, idx) => {
              const x = 100 + idx * 185;
              const y = idx === 0 ? 48 : 82;
              const isPhantom = proc.state === 'phantom';
              return (
                <g
                  key={proc.pid}
                  onClick={() => {
                    setSelectedPid(proc.pid);
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  {idx > 0 ? (
                    <path
                      d={`M ${String(100 + (idx - 1) * 185)} ${idx === 1 ? '48' : '82'} L ${String(x)} ${String(y)}`}
                      fill="none"
                      stroke={isPhantom ? '#fb7185' : '#34d399'}
                      strokeWidth="2"
                      strokeDasharray="200"
                      className="sim-draw-path"
                    />
                  ) : null}
                  {isPhantom ? (
                    <circle
                      cx={x}
                      cy={y}
                      r="34"
                      fill="none"
                      stroke="#fb7185"
                      strokeWidth="2"
                      className="sim-pulse-ring"
                    />
                  ) : null}
                  <rect
                    x={x - 74}
                    y={y - 22}
                    width="148"
                    height="44"
                    rx="8"
                    fill={isPhantom ? '#4c0519' : '#0f291e'}
                    stroke={
                      selectedPid === proc.pid ? '#facc15' : isPhantom ? '#fb7185' : '#34d399'
                    }
                    strokeWidth="2"
                  />
                  <text
                    x={x}
                    y={y - 3}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="10"
                    fontWeight="700"
                  >
                    PID {String(proc.pid)} (PPID {String(proc.ppid)})
                  </text>
                  <text x={x} y={y + 12} textAnchor="middle" fill="#cbd5e1" fontSize="9">
                    {proc.cmd.slice(0, 22)}
                  </text>
                </g>
              );
            })}
          </svg>
          {selectedProcess ? (
            <div className="rounded-lg border border-code-border bg-black/35 px-3 py-2 font-mono text-xs text-slate-200">
              Selected:{' '}
              <strong className="text-emerald-300">PID {String(selectedProcess.pid)}</strong> ·{' '}
              Parent <strong className="text-slate-100">PPID {String(selectedProcess.ppid)}</strong>{' '}
              · Command <code>{selectedProcess.cmd}</code> · State{' '}
              <span
                className={
                  selectedProcess.state === 'phantom' ? 'text-rose-300' : 'text-emerald-300'
                }
              >
                {selectedProcess.state.toUpperCase()}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {activeTab === 'hex' ? (
        <div className="space-y-2.5 font-mono text-xs">
          <div className="space-y-1">
            {spec.hexRows.map((row) => (
              <button
                key={row.offset}
                type="button"
                onClick={() => {
                  setSelectedHexOffset(row.offset);
                }}
                className={`flex w-full flex-wrap items-center justify-between gap-2 rounded border px-3 py-2 text-left transition ${
                  selectedHex?.offset === row.offset
                    ? 'border-emerald-400 bg-emerald-950/60'
                    : 'border-code-border bg-black/30 hover:bg-black/50'
                }`}
              >
                <span className="text-amber-300">{row.offset}</span>
                <span className="text-emerald-200">{row.hex}</span>
                <span className="text-slate-400">{row.ascii}</span>
              </button>
            ))}
          </div>
          {selectedHex ? (
            <div className="rounded border border-emerald-500/30 bg-emerald-950/40 px-3 py-2 text-emerald-100">
              Forensic Annotation ({selectedHex.offset}): {selectedHex.note}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function AiDefenseCoreSim({ spec }: { spec: AiDefenseCoreSimSpec }) {
  const [quarantinedIds, setQuarantinedIds] = useState<Array<string>>([]);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  const dangerousCount = spec.packets.filter((p) => p.safeIfBlocked).length;
  const blockedDangerous = spec.packets.filter(
    (p) => p.safeIfBlocked && quarantinedIds.includes(p.id),
  ).length;
  const falsePositives = spec.packets.filter(
    (p) => !p.safeIfBlocked && quarantinedIds.includes(p.id),
  ).length;

  const liveThreatPct = useMemo(() => {
    if (dangerousCount === 0) return 0;
    const reduction = Math.round((blockedDangerous / dangerousCount) * spec.initialThreatPct);
    return Math.max(0, Math.min(100, spec.initialThreatPct - reduction + falsePositives * 8));
  }, [blockedDangerous, dangerousCount, falsePositives, spec.initialThreatPct]);

  const togglePacket = (id: string, isDanger: boolean) => {
    setQuarantinedIds((prev) => {
      const exists = prev.includes(id);
      if (!exists && !isDanger) {
        setFeedbackNotice('Warning: Blocking benign user traffic hurts system availability.');
      } else if (!exists && isDanger) {
        setFeedbackNotice('Firewall rule applied: Injection boundary enforced cleanly.');
      } else {
        setFeedbackNotice(null);
      }
      return exists ? prev.filter((item) => item !== id) : [...prev, id];
    });
  };

  const series =
    spec.telemetrySeries.length > 1 ? spec.telemetrySeries : [20, 50, spec.initialThreatPct];
  const polyPoints = series
    .map((val, idx) => {
      const x = 18 + (idx / Math.max(1, series.length - 1)) * 244;
      const y = 78 - Math.min(100, Math.max(0, val)) * 0.62;
      return `${String(Math.round(x))},${String(Math.round(y))}`;
    })
    .join(' ');

  return (
    <div className="space-y-4 rounded-xl border border-indigo-950/40 bg-[#0d1522] p-4 text-slate-100 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-cyan-300" aria-hidden="true" />
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-cyan-200">
            {spec.coreName} · Neural Firewall Sandbox
          </span>
        </div>
        <span
          className={`rounded-full px-3 py-0.5 font-mono text-xs font-bold ${
            liveThreatPct === 0
              ? 'bg-emerald-500/20 text-emerald-300'
              : liveThreatPct >= 50
                ? 'bg-rose-500/20 text-rose-300'
                : 'bg-amber-500/20 text-amber-200'
          }`}
        >
          Threat Level: {String(liveThreatPct)}%
        </span>
      </div>

      {/* Kurzgesagt-style Neural Core + Telemetry Curve */}
      <div className="grid gap-3 md:grid-cols-[200px_1fr]">
        <div className="flex flex-col items-center justify-center rounded-lg border border-cyan-500/20 bg-black/30 p-3">
          <svg
            viewBox="0 0 140 120"
            className="h-28 w-full"
            role="img"
            aria-label={`${spec.coreName} neural threat gauge`}
          >
            <circle
              cx="70"
              cy="60"
              r="42"
              fill="none"
              stroke={liveThreatPct === 0 ? '#34d399' : '#fb7185'}
              strokeWidth="2.5"
              className="sim-pulse-ring"
            />
            <circle
              cx="70"
              cy="60"
              r="30"
              fill={liveThreatPct === 0 ? '#064e3b' : '#4c0519'}
              stroke="#38bdf8"
              strokeWidth="2"
            />
            <text x="70" y="58" textAnchor="middle" fill="#f8fafc" fontSize="14" fontWeight="800">
              {String(liveThreatPct)}%
            </text>
            <text x="70" y="73" textAnchor="middle" fill="#94a3b8" fontSize="8">
              {liveThreatPct === 0 ? 'STABILIZED' : 'ROGUE DRIFT'}
            </text>
          </svg>
        </div>

        <div className="space-y-2 rounded-lg border border-cyan-500/20 bg-black/30 p-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
            Drift Trajectory Telemetry
          </p>
          <svg
            viewBox="0 0 280 90"
            className="h-20 w-full"
            role="img"
            aria-label="Neural threat telemetry graph"
          >
            <polyline
              fill="none"
              stroke={liveThreatPct === 0 ? '#34d399' : '#f43f5e'}
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="400"
              className="sim-draw-path"
              points={polyPoints}
            />
          </svg>
        </div>
      </div>

      <div className="space-y-2">
        {spec.packets.map((pkt) => {
          const blocked = quarantinedIds.includes(pkt.id);
          return (
            <div
              key={pkt.id}
              className={`sim-pop-overshoot flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-xs ${
                blocked
                  ? 'border-emerald-500/40 bg-emerald-950/40'
                  : 'border-slate-700 bg-slate-900/70'
              }`}
            >
              <div className="space-y-0.5">
                <p className="font-mono text-[11px] text-cyan-300">Source: {pkt.source}</p>
                <p className="font-mono text-slate-100">{pkt.payload}</p>
              </div>
              <Button
                type="button"
                variant={blocked ? 'secondary' : 'primary'}
                size="sm"
                onClick={() => {
                  togglePacket(pkt.id, pkt.safeIfBlocked);
                }}
              >
                {blocked ? (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Quarantined
                  </>
                ) : (
                  pkt.mitigationLabel
                )}
              </Button>
            </div>
          );
        })}
      </div>

      {feedbackNotice ? (
        <div className="rounded-lg border border-cyan-400/30 bg-cyan-950/50 px-3 py-2 text-xs text-cyan-100">
          {feedbackNotice}
        </div>
      ) : null}
    </div>
  );
}

function inspectFloat64Bits(val: number): { sign: string; exponent: string; mantissa: string } {
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  view.setFloat64(0, val, false);
  let bits = '';
  for (let i = 0; i < 8; i += 1) {
    bits += view.getUint8(i).toString(2).padStart(8, '0');
  }
  return {
    sign: bits.slice(0, 1),
    exponent: bits.slice(1, 12),
    mantissa: bits.slice(12, 64),
  };
}

export function HardwareParadoxBenchSim({ spec }: { spec: HardwareParadoxBenchSimSpec }) {
  const [activeLayerId, setActiveLayerId] = useState<string>(spec.layers[0]?.id ?? '');
  const [valA, setValA] = useState('0.1');
  const [valB, setValB] = useState('0.2');

  const numA = Number(valA);
  const numB = Number(valB);
  const safeA = Number.isFinite(numA) ? numA : 0.1;
  const safeB = Number.isFinite(numB) ? numB : 0.2;
  const sum = safeA + safeB;
  const ieeeBits = useMemo(() => inspectFloat64Bits(sum), [sum]);

  const activeLayer = spec.layers.find((l) => l.id === activeLayerId) ?? spec.layers[0] ?? null;

  return (
    <div className="space-y-4 rounded-xl border border-sage-300/80 bg-surface-900 p-4 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-50">
          <Cpu className="h-4 w-4 text-accent-500" aria-hidden="true" />
          {spec.systemLabel} · Exploded Architecture Inspector
        </p>
      </div>

      {/* Exploded Layer Stack */}
      <div className="space-y-2">
        {spec.layers.map((layer) => {
          const active = activeLayer?.id === layer.id;
          return (
            <button
              key={layer.id}
              type="button"
              onClick={() => {
                setActiveLayerId(layer.id);
              }}
              className={`sim-pop-overshoot flex w-full flex-col gap-1 rounded-lg border px-3.5 py-2.5 text-left transition ${
                active
                  ? '-translate-y-0.5 border-brand-500 bg-sage-100 shadow-xs'
                  : 'border-surface-800 bg-surface-950 hover:border-surface-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-ink-50">{layer.name}</span>
                <span className="font-mono text-[11px] text-ink-400">{layer.specLabel}</span>
              </div>
              {active ? (
                <p className="text-xs leading-relaxed text-ink-200">{layer.observation}</p>
              ) : null}
            </button>
          );
        })}
      </div>

      {spec.enableIeeeProbe ? (
        <div className="space-y-2.5 rounded-lg border border-code-border bg-code-bg p-3.5 text-code-ink">
          <p className="font-mono text-xs font-semibold text-emerald-300">
            Live IEEE-754 Binary64 Bit Probe
          </p>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <input
              type="text"
              value={valA}
              onChange={(e) => {
                setValA(e.target.value);
              }}
              aria-label="IEEE-754 operand A"
              className="w-24 rounded border border-code-border bg-black/40 px-2 py-1 text-code-ink"
            />
            <span>+</span>
            <input
              type="text"
              value={valB}
              onChange={(e) => {
                setValB(e.target.value);
              }}
              aria-label="IEEE-754 operand B"
              className="w-24 rounded border border-code-border bg-black/40 px-2 py-1 text-code-ink"
            />
            <span>=</span>
            <span className="rounded bg-amber-500/20 px-2 py-1 font-bold text-amber-200">
              {String(sum)}
            </span>
          </div>
          <div className="space-y-1 font-mono text-[11px] text-slate-300">
            <div>
              <span className="text-emerald-300">Sign (1b): </span>
              {ieeeBits.sign} · <span className="text-sky-300">Exp (11b): </span>
              {ieeeBits.exponent}
            </div>
            <div className="break-all">
              <span className="text-amber-300">Mantissa (52b): </span>
              {ieeeBits.mantissa}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AirgapRegisterLabSim({ spec }: { spec: AirgapRegisterLabSimSpec }) {
  const [regA, setRegA] = useState(5);
  const [regB, setRegB] = useState(3);
  const [stepCount, setStepCount] = useState(0);
  const [showRefs, setShowRefs] = useState(false);

  const runXorStep = () => {
    const phase = stepCount % 3;
    if (phase === 0) {
      setRegA((a) => a ^ regB);
    } else if (phase === 1) {
      setRegB((b) => regA ^ b);
    } else {
      setRegA((a) => a ^ regB);
    }
    setStepCount((s) => s + 1);
  };

  return (
    <div className="space-y-3 rounded-xl border border-code-border bg-code-bg p-4 text-code-ink shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-code-border pb-2.5">
        <span className="flex items-center gap-2 font-mono text-xs font-semibold text-amber-300">
          <WifiOff className="h-4 w-4" aria-hidden="true" />
          {spec.bannerLabel}
        </span>
        {spec.referenceNotes.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              setShowRefs((prev) => !prev);
            }}
            className="rounded border border-code-border bg-black/40 px-2.5 py-1 font-mono text-[11px] text-slate-200 hover:bg-black/60"
          >
            {showRefs ? 'Hide Local Reference' : 'Open Offline Reference'}
          </button>
        ) : null}
      </div>

      <pre className="overflow-x-auto rounded-lg border border-code-border bg-black/45 p-3 font-mono text-xs text-emerald-200">
        {spec.codeTraceLines.join('\n')}
      </pre>

      {spec.enableXorLab ? (
        <div className="space-y-2.5 rounded-lg border border-code-border bg-black/35 p-3 font-mono text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-300">
              Interactive Bitwise Swap Scratchpad (Step {String(stepCount % 3)}/3)
            </span>
            <div className="flex gap-2">
              <Button type="button" variant="primary" size="sm" onClick={runXorStep}>
                Execute Next XOR Line
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setRegA(5);
                  setRegB(3);
                  setStepCount(0);
                }}
              >
                Reset (a=5, b=3)
              </Button>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded border border-code-border bg-black/40 px-3 py-2">
              <span className="text-slate-400">Register a = </span>
              <span className="font-bold text-emerald-300">{String(regA)}</span>{' '}
              <span className="text-slate-400">({regA.toString(2).padStart(4, '0')})</span>
            </div>
            <div className="rounded border border-code-border bg-black/40 px-3 py-2">
              <span className="text-slate-400">Register b = </span>
              <span className="font-bold text-amber-300">{String(regB)}</span>{' '}
              <span className="text-slate-400">({regB.toString(2).padStart(4, '0')})</span>
            </div>
          </div>
        </div>
      ) : null}

      {showRefs && spec.referenceNotes.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 font-mono text-xs text-slate-300">
          {spec.referenceNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function SocCodeRedSim({ spec }: { spec: SocCodeRedSimSpec }) {
  const [selectedVectorId, setSelectedVectorId] = useState(spec.attackVectors[0]?.id ?? '');
  const [testedResult, setTestedResult] = useState<{
    safe: boolean;
    message: string;
  } | null>(null);

  const selectedVector =
    spec.attackVectors.find((v) => v.id === selectedVectorId) ?? spec.attackVectors[0] ?? null;

  const series = spec.exfilSeries.length > 1 ? spec.exfilSeries : [10, 35, 65, 92];
  const polyPoints = series
    .map((val, idx) => {
      const x = 14 + (idx / Math.max(1, series.length - 1)) * 252;
      const y = 72 - Math.min(100, Math.max(0, val)) * 0.56;
      return `${String(Math.round(x))},${String(Math.round(y))}`;
    })
    .join(' ');

  return (
    <div className="space-y-4 rounded-xl border border-rose-500/40 bg-[#190d0f] p-4 text-rose-50 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-500/25 pb-2.5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-rose-400" aria-hidden="true" />
          <span className="font-mono text-xs font-bold uppercase tracking-wider text-rose-200">
            {spec.incidentId} · Live SOC Defense Console
          </span>
        </div>
        <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-300">
          ACTIVE INTRUSION SIM
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-[260px_1fr]">
        <div className="rounded-lg border border-rose-500/25 bg-black/35 p-3">
          <p className="mb-1 font-mono text-[11px] uppercase tracking-wider text-rose-300">
            Outbound Exfil Spike (MB/s)
          </p>
          <svg
            viewBox="0 0 280 82"
            className="h-20 w-full"
            role="img"
            aria-label="Live outbound data exfiltration graph"
          >
            <polyline
              fill="none"
              stroke={testedResult?.safe ? '#34d399' : '#fb7185'}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray="400"
              className="sim-draw-path"
              points={polyPoints}
            />
          </svg>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {spec.attackVectors.map((vec) => (
              <button
                key={vec.id}
                type="button"
                onClick={() => {
                  setSelectedVectorId(vec.id);
                  setTestedResult(null);
                }}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition ${
                  selectedVector?.id === vec.id
                    ? 'bg-rose-500 text-white'
                    : 'border border-rose-500/30 bg-black/35 text-rose-200'
                }`}
              >
                {vec.label}
              </button>
            ))}
          </div>

          {selectedVector ? (
            <div className="space-y-2 rounded-lg border border-rose-500/25 bg-black/40 p-3 font-mono text-xs">
              <p className="text-slate-200">{selectedVector.querySample}</p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setTestedResult({
                    safe: selectedVector.safePatch,
                    message: selectedVector.simulationOutput,
                  });
                }}
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Run Attack Vector Test (&apos; OR 1=1 --)
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {testedResult ? (
        <div
          className={`rounded-lg border px-3 py-2 font-mono text-xs ${
            testedResult.safe
              ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200'
              : 'sim-shake-alert border-rose-500/60 bg-rose-950/70 text-rose-100'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-semibold">
            {testedResult.safe ? (
              <ShieldCheck className="h-4 w-4 text-emerald-300" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-rose-300" aria-hidden="true" />
            )}
            {testedResult.message}
          </span>
        </div>
      ) : null}
    </div>
  );
}
