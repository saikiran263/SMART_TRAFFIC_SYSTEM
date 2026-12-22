import React from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  List,
  OctagonX,
  Pause,
  Play,
  RotateCcw,
  StepForward,
} from 'lucide-react';
import { useCity } from '../store/cityStore';
import { SCENARIO_PRESETS } from '../data/cityPresets';
import { formatSimTime } from '../utils/rng';

export function BottomDock() {
  const {
    state,
    startSimulation,
    pauseSimulation,
    stepOnce,
    resetSimulation,
    setSpeed,
    loadScenario,
    emergencyStop,
    timelineOpen,
    setTimelineOpen,
  } = useCity();

  const recentEvents = state.timeline.length;

  return (
    <footer
      aria-label="Simulation control dock"
      className="h-11 shrink-0 bg-[#111925] border-t border-[#263344] px-3 flex items-center justify-between gap-2 overflow-x-auto"
    >
      {/* Left: Transport controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {!state.running ? (
          <button
            type="button"
            onClick={startSimulation}
            className="flex items-center gap-1.5 px-2.5 h-7 text-xs font-semibold rounded bg-[#38BDF8] hover:bg-sky-300 text-[#0B1018] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{state.tick > 0 ? 'Resume' : 'Start'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={pauseSimulation}
            className="flex items-center gap-1.5 px-2.5 h-7 text-xs font-semibold rounded bg-[#F59E0B] hover:bg-amber-400 text-[#0B1018] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Pause className="w-3.5 h-3.5 fill-current" />
            <span>Pause</span>
          </button>
        )}

        <button
          type="button"
          onClick={stepOnce}
          title="Step forward one simulation tick"
          aria-label="Step forward"
          className="h-7 w-7 flex items-center justify-center rounded border border-[#263344] bg-[#182332] hover:bg-[#1e2d40] text-[#F1F5F9] transition-colors shrink-0 cursor-pointer"
        >
          <StepForward className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={resetSimulation}
          title="Reset simulation"
          aria-label="Reset simulation"
          className="h-7 w-7 flex items-center justify-center rounded border border-[#263344] bg-[#182332] hover:bg-[#1e2d40] text-[#F1F5F9] transition-colors shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <div className="hidden sm:flex items-center bg-[#0B1018] border border-[#263344] rounded p-0.5 ml-1">
          {([1, 2, 5, 10] as const).map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => setSpeed(sp)}
              className={`px-1.5 h-5 text-[11px] font-mono tabular-nums rounded transition-colors cursor-pointer whitespace-nowrap ${
                state.config.speedMultiplier === sp
                  ? 'bg-[#38BDF8]/20 text-[#38BDF8] font-semibold'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {sp}×
            </button>
          ))}
        </div>
      </div>

      {/* Center: Scenario selector & Simulation clock */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="hidden md:flex items-center gap-1.5">
          <label htmlFor="dock-scenario-select" className="text-[10px] uppercase tracking-wider text-[#94A3B8]">
            Scenario
          </label>
          <select
            id="dock-scenario-select"
            value={state.config.activeScenarioId}
            onChange={(e) => loadScenario(e.target.value)}
            className="h-7 max-w-[210px] bg-[#0B1018] border border-[#263344] rounded px-2 text-xs text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
          >
            {SCENARIO_PRESETS.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.code}: {sc.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-[#F1F5F9] bg-[#0B1018] border border-[#263344] rounded px-2 h-7 shrink-0">
          <Clock className="w-3 h-3 text-[#38BDF8]" />
          <span>{formatSimTime(state.simTimeSec)}</span>
          <span className="text-[#263344]">|</span>
          <span className="text-[10px] text-[#94A3B8]">T{state.tick}</span>
        </div>
      </div>

      {/* Right: Event Timeline toggle & Emergency Stop */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setTimelineOpen(!timelineOpen)}
          className={`flex items-center gap-1.5 px-2.5 h-7 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            timelineOpen
              ? 'border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#38BDF8]'
              : 'border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40]'
          }`}
        >
          <List className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Timeline</span>
          <span className="font-mono text-[10px] tabular-nums text-[#94A3B8]">{recentEvents}</span>
          {timelineOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
        </button>

        <button
          type="button"
          onClick={emergencyStop}
          title="Emergency stop simulation"
          className="flex items-center gap-1 px-2 h-7 text-[11px] font-semibold rounded border border-red-500/50 bg-red-950/40 text-red-200 hover:bg-red-900/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <OctagonX className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Stop</span>
        </button>
      </div>
    </footer>
  );
}
