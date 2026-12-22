import React from 'react';
import { ArrowRight, Play } from 'lucide-react';
import { useCity } from '../store/cityStore';
import { SCENARIO_PRESETS } from '../data/cityPresets';

export function ScenarioLabPage() {
  const {
    state,
    loadScenario,
    updateConfig,
    setSpeed,
    adjustDemandMultiplier,
    setActiveSection,
    startSimulation,
  } = useCity();

  return (
    <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#0B1018]">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#263344] pb-4">
        <div>
          <h1 className="text-lg font-semibold text-[#F1F5F9]">Scenario Lab</h1>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            Interactive testing environment with 8 reproducible stress-test presets (A–H) and live parameter sliders
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setActiveSection('overview');
            startSimulation();
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-teal-600 hover:bg-teal-500 text-white cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" />
          <span>Run Active Scenario on Map</span>
        </button>
      </div>

      {/* Custom Live Scenario Controls */}
      <div className="p-4 rounded border border-[#263344] bg-[#111925] grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <label className="space-y-1">
          <div className="flex justify-between text-[#F1F5F9]">
            <span>Demand Multiplier</span>
            <span className="font-mono text-teal-300 tabular-nums">{state.config.demandMultiplier.toFixed(1)}×</span>
          </div>
          <input
            type="range"
            min="0.5"
            max="3.0"
            step="0.1"
            value={state.config.demandMultiplier}
            onChange={(e) => adjustDemandMultiplier(Number(e.target.value))}
            className="w-full accent-teal-500"
          />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between text-[#F1F5F9]">
            <span>Traffic Volume Multiplier</span>
            <span className="font-mono text-teal-300 tabular-nums">{state.config.trafficMultiplier.toFixed(1)}×</span>
          </div>
          <input
            type="range"
            min="0.5"
            max="3.0"
            step="0.1"
            value={state.config.trafficMultiplier}
            onChange={(e) => updateConfig({ trafficMultiplier: Number(e.target.value) })}
            className="w-full accent-teal-500"
          />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between text-[#F1F5F9]">
            <span>Simulation Seed</span>
            <span className="font-mono text-teal-300 tabular-nums">{state.config.seed}</span>
          </div>
          <input
            type="number"
            min="1"
            max="9999999"
            value={state.config.seed}
            onChange={(e) => updateConfig({ seed: Math.max(1, Number(e.target.value) || 1) })}
            className="w-full bg-[#0B1018] border border-[#263344] rounded px-2 py-1 text-xs font-mono text-[#F1F5F9]"
          />
        </label>

        <div className="space-y-1">
          <div className="text-[#F1F5F9]">Simulation Speed</div>
          <div className="flex gap-1">
            {([1, 2, 5, 10] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpeed(sp)}
                className={`flex-1 py-1 text-xs font-mono rounded border cursor-pointer ${
                  state.config.speedMultiplier === sp
                    ? 'bg-teal-600/30 border-teal-500 text-teal-200'
                    : 'bg-[#0B1018] border-[#263344] text-[#94A3B8]'
                }`}
              >
                {sp}×
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Scenario Presets Grid */}
      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {SCENARIO_PRESETS.map((preset) => {
          const isActive = state.config.activeScenarioId === preset.id;
          return (
            <div
              key={preset.id}
              className={`p-4 rounded border flex flex-col justify-between gap-3 ${
                isActive
                  ? 'border-teal-500/70 bg-[#12243a]'
                  : 'border-[#263344] bg-[#111925]'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono text-teal-300">Scenario {preset.code}</span>
                  {isActive && <span className="text-[10px] font-semibold text-teal-300">Active</span>}
                </div>
                <h2 className="text-sm font-semibold text-[#F1F5F9]">{preset.name}</h2>
                <p className="text-[11px] text-[#94A3B8] leading-relaxed">{preset.description}</p>
                <div className="text-[10px] text-[#94A3B8] pt-1">
                  Demand {preset.demandMultiplier}× · Traffic {preset.trafficMultiplier}× · {preset.highlightFeature}
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    loadScenario(preset.id);
                    setActiveSection('overview');
                  }}
                  className="flex-1 flex items-center justify-center gap-1 py-1.5 text-xs font-semibold rounded bg-teal-600 hover:bg-teal-500 text-white cursor-pointer"
                >
                  <span>Load on Map</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
