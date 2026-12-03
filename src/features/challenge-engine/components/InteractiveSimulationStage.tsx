import { Sparkles } from 'lucide-react';
import type { InteractiveSimulationSpec } from '@/config/simulationSpecs';
import {
  CharadesStageSim,
  ConnectionBoardSim,
  LogoSpotlightSim,
  MinuteSprintArrangeSim,
  MysteryBoxTactileSim,
  TreasureRouteMapSim,
} from '@/features/challenge-engine/simulations/CoreSimulations';
import {
  AiDefenseCoreSim,
  AirgapRegisterLabSim,
  ForensicTerminalSim,
  HardwareParadoxBenchSim,
  SocCodeRedSim,
} from '@/features/challenge-engine/simulations/TechSimulations';

interface InteractiveSimulationStageProps {
  spec: InteractiveSimulationSpec;
  currentDraft: unknown;
  onSyncDraft: (value: string) => void;
  disabled: boolean;
  roundSecondsLeft: number | null;
}

export function InteractiveSimulationStage({
  spec,
  currentDraft,
  onSyncDraft,
  disabled,
  roundSecondsLeft,
}: InteractiveSimulationStageProps) {
  return (
    <section
      aria-label="Live interactive challenge simulation"
      className="space-y-2.5 rounded-xl border border-sage-200 bg-sage-100/35 p-3"
    >
      <div className="flex items-center justify-between px-1">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-accent-500">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Live Interactive Simulation Stage
        </span>
        <span className="font-mono text-[10px] uppercase tracking-wide text-ink-400">
          {spec.kind.replace(/_/g, ' ')}
        </span>
      </div>

      {spec.kind === 'connection_board' ? <ConnectionBoardSim spec={spec} /> : null}
      {spec.kind === 'charades_stage' ? <CharadesStageSim spec={spec} /> : null}
      {spec.kind === 'minute_sprint_arrange' ? (
        <MinuteSprintArrangeSim
          spec={spec}
          currentDraft={currentDraft}
          onSyncDraft={onSyncDraft}
          disabled={disabled}
          roundSecondsLeft={roundSecondsLeft}
        />
      ) : null}
      {spec.kind === 'logo_spotlight' ? <LogoSpotlightSim spec={spec} /> : null}
      {spec.kind === 'mystery_box_tactile' ? <MysteryBoxTactileSim spec={spec} /> : null}
      {spec.kind === 'treasure_route_map' ? <TreasureRouteMapSim spec={spec} /> : null}
      {spec.kind === 'forensic_terminal' ? <ForensicTerminalSim spec={spec} /> : null}
      {spec.kind === 'ai_defense_core' ? <AiDefenseCoreSim spec={spec} /> : null}
      {spec.kind === 'hardware_paradox_bench' ? <HardwareParadoxBenchSim spec={spec} /> : null}
      {spec.kind === 'airgap_register_lab' ? <AirgapRegisterLabSim spec={spec} /> : null}
      {spec.kind === 'soc_code_red' ? <SocCodeRedSim spec={spec} /> : null}
    </section>
  );
}
