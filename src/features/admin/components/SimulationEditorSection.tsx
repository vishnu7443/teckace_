import { SlidersHorizontal } from 'lucide-react';
import {
  createDefaultSimulationForKind,
  type InteractiveSimulationSpec,
  SIMULATION_KIND_OPTIONS,
  type SimulationKind,
} from '@/config/simulationSpecs';

interface SimulationEditorSectionProps {
  value: InteractiveSimulationSpec | null;
  onChange: (next: InteractiveSimulationSpec | null) => void;
  compact?: boolean;
}

export function SimulationEditorSection({
  value,
  onChange,
  compact = false,
}: SimulationEditorSectionProps) {
  return (
    <div
      className={`space-y-2.5 rounded-lg border border-surface-700 bg-surface-950/70 ${
        compact ? 'p-2.5' : 'p-3.5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-100">
          <SlidersHorizontal className="h-3.5 w-3.5 text-accent-500" aria-hidden="true" />
          Interactive Live Simulation Mode
        </span>
        <select
          aria-label="Interactive simulation mode"
          value={value?.kind ?? ''}
          onChange={(e) => {
            const nextKind = e.target.value;
            if (!nextKind) {
              onChange(null);
              return;
            }
            onChange(createDefaultSimulationForKind(nextKind as SimulationKind));
          }}
          className="rounded border border-surface-700 bg-surface-900 px-2.5 py-1 text-xs text-ink-50"
        >
          <option value="">None (Standard Prompt / Visual Only)</option>
          {SIMULATION_KIND_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {value?.kind === 'minute_sprint_arrange' ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="text-ink-300">
              Sortable Tile Items (comma-separated initial scrambled order)
            </span>
            <input
              type="text"
              value={value.initialItems.join(', ')}
              onChange={(e) => {
                const items = e.target.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean);
                onChange({ ...value, initialItems: items.length > 0 ? items : ['Item A'] });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-300">Join Separator</span>
            <input
              type="text"
              value={value.joinSeparator}
              onChange={(e) => {
                onChange({ ...value, joinSeparator: e.target.value });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-300">Sprint Duration (sec)</span>
            <input
              type="number"
              min={15}
              value={String(value.durationSeconds)}
              onChange={(e) => {
                onChange({
                  ...value,
                  durationSeconds: Math.max(15, Number(e.target.value) || 60),
                });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
            />
          </label>
        </div>
      ) : null}

      {value?.kind === 'charades_stage' ? (
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="space-y-1 text-xs">
            <span className="text-ink-300">Category Label</span>
            <input
              type="text"
              value={value.categoryLabel}
              onChange={(e) => {
                onChange({ ...value, categoryLabel: e.target.value });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-300">Word Count Cue</span>
            <input
              type="text"
              value={value.wordCountHint}
              onChange={(e) => {
                onChange({ ...value, wordCountHint: e.target.value });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-300">Stage Timer (sec)</span>
            <input
              type="number"
              min={15}
              value={String(value.durationSeconds)}
              onChange={(e) => {
                onChange({
                  ...value,
                  durationSeconds: Math.max(15, Number(e.target.value) || 90),
                });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
            />
          </label>
        </div>
      ) : null}

      {value?.kind === 'treasure_route_map' ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="text-ink-300">Cipher Decoder Mode</span>
            <select
              value={value.cipherTool}
              onChange={(e) => {
                onChange({
                  ...value,
                  cipherTool: e.target.value as typeof value.cipherTool,
                });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50"
            >
              <option value="ascii_binary">ASCII Binary Decoder</option>
              <option value="hex">Hexadecimal ASCII Decoder</option>
              <option value="caesar">Caesar Shift Decoder</option>
              <option value="none">Route Map Only</option>
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-300">Sample Cipher Input</span>
            <input
              type="text"
              value={value.sampleCipherInput ?? ''}
              onChange={(e) => {
                onChange({ ...value, sampleCipherInput: e.target.value });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
            />
          </label>
        </div>
      ) : null}

      {value?.kind === 'mystery_box_tactile' ? (
        <label className="block space-y-1 text-xs">
          <span className="text-ink-300">Mystery Box Identifier</span>
          <input
            type="text"
            value={value.boxCode}
            onChange={(e) => {
              onChange({ ...value, boxCode: e.target.value });
            }}
            className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
          />
        </label>
      ) : null}

      {value?.kind === 'connection_board' || value?.kind === 'logo_spotlight' ? (
        <label className="block space-y-1 text-xs">
          <span className="text-ink-300">Stage Console Title</span>
          <input
            type="text"
            value={value.title}
            onChange={(e) => {
              onChange({ ...value, title: e.target.value });
            }}
            className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 text-xs text-ink-50"
          />
        </label>
      ) : null}

      {value?.kind === 'forensic_terminal' ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="text-ink-300">Simulated Hostname</span>
            <input
              type="text"
              value={value.hostname}
              onChange={(e) => {
                onChange({ ...value, hostname: e.target.value });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-300">Forensic Case ID</span>
            <input
              type="text"
              value={value.caseId}
              onChange={(e) => {
                onChange({ ...value, caseId: e.target.value });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
            />
          </label>
        </div>
      ) : null}

      {value?.kind === 'ai_defense_core' ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="text-ink-300">Sentinel Core Name</span>
            <input
              type="text"
              value={value.coreName}
              onChange={(e) => {
                onChange({ ...value, coreName: e.target.value });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-300">Initial Threat Gauge (%)</span>
            <input
              type="number"
              min={10}
              max={100}
              value={String(value.initialThreatPct)}
              onChange={(e) => {
                onChange({
                  ...value,
                  initialThreatPct: Math.min(100, Math.max(10, Number(e.target.value) || 85)),
                });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
            />
          </label>
        </div>
      ) : null}

      {value?.kind === 'hardware_paradox_bench' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <label className="flex-1 space-y-1">
            <span className="text-ink-300">System Label</span>
            <input
              type="text"
              value={value.systemLabel}
              onChange={(e) => {
                onChange({ ...value, systemLabel: e.target.value });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
            />
          </label>
          <label className="inline-flex items-center gap-2 pt-4 text-ink-200">
            <input
              type="checkbox"
              checked={value.enableIeeeProbe}
              onChange={(e) => {
                onChange({ ...value, enableIeeeProbe: e.target.checked });
              }}
            />
            Enable Live IEEE-754 Bit Probe
          </label>
        </div>
      ) : null}

      {value?.kind === 'airgap_register_lab' ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="text-ink-300">Offline Terminal Banner</span>
            <input
              type="text"
              value={value.bannerLabel}
              onChange={(e) => {
                onChange({ ...value, bannerLabel: e.target.value });
              }}
              className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
            />
          </label>
          <label className="inline-flex items-center gap-2 pt-4 text-xs text-ink-200">
            <input
              type="checkbox"
              checked={value.enableXorLab}
              onChange={(e) => {
                onChange({ ...value, enableXorLab: e.target.checked });
              }}
            />
            Enable Interactive XOR Swap Scratchpad
          </label>
        </div>
      ) : null}

      {value?.kind === 'soc_code_red' ? (
        <label className="block space-y-1 text-xs">
          <span className="text-ink-300">SOC Incident Banner ID</span>
          <input
            type="text"
            value={value.incidentId}
            onChange={(e) => {
              onChange({ ...value, incidentId: e.target.value });
            }}
            className="w-full rounded border border-surface-700 bg-surface-900 px-2.5 py-1.5 font-mono text-xs text-ink-50"
          />
        </label>
      ) : null}
    </div>
  );
}
