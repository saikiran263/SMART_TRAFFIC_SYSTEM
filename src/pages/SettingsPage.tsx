import React, { useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { useCity } from '../store/cityStore';
import { CITY_PRESETS } from '../data/cityPresets';

export function SettingsPage() {
  const { state, updateConfig, resetConfigToDefaults, setCity, refreshApiStatus } = useCity();
  const [validationError, setValidationError] = useState<string | null>(null);
  const [testingConn, setTestingConn] = useState(false);

  const hasBrowserMapsKey = Boolean(
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY &&
      String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY).trim().length > 0
  );

  const handleTestConnection = async () => {
    setTestingConn(true);
    await refreshApiStatus();
    setTestingConn(false);
  };

  const updateSignal = (key: keyof typeof state.config.signalConstraints, value: number) => {
    const next = { ...state.config.signalConstraints, [key]: value };
    if (next.minGreenSec < 5 || next.maxGreenSec <= next.minGreenSec) {
      setValidationError('Signal timing invalid: Minimum green must be ≥ 5s and strictly less than maximum green.');
      return;
    }
    if (next.yellowSec < 2 || next.allRedSec < 1 || next.pedestrianSec < 5) {
      setValidationError('Safety clearance invalid: Yellow ≥ 2s, all-red ≥ 1s, pedestrian ≥ 5s.');
      return;
    }
    setValidationError(null);
    updateConfig({ signalConstraints: next });
  };

  return (
    <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#0B1018]">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#263344] pb-4">
        <div>
          <h1 className="text-lg font-semibold text-[#F1F5F9]">Settings &amp; Configuration</h1>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            Validated operational parameters persisted locally. Core algorithms run deterministically in both Simulation and Live-Assisted modes.
          </p>
        </div>
        <button
          type="button"
          onClick={resetConfigToDefaults}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset to Defaults</span>
        </button>
      </div>

      {validationError && (
        <div className="p-3 rounded border border-[#EF4444]/50 bg-red-950/40 text-xs text-red-200">
          {validationError}
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-4 text-xs">
        {/* City & Operating Mode */}
        <div className="p-4 rounded border border-[#263344] bg-[#111925] space-y-3">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">City Twin &amp; Operating Mode</h2>
          <label className="block space-y-1">
            <span className="text-[#94A3B8]">Demonstration City</span>
            <select
              value={state.config.cityId}
              onChange={(e) => setCity(e.target.value as 'visakhapatnam' | 'vizianagaram' | 'vijayawada')}
              className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 text-[#F1F5F9]"
            >
              {CITY_PRESETS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.stateLabel} ({c.centerGeo.lat}, {c.centerGeo.lng})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[#94A3B8]">Data Mode</span>
            <select
              value={state.config.operatingMode}
              onChange={(e) =>
                updateConfig({ operatingMode: e.target.value as 'simulation' | 'live_assisted' })
              }
              className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 text-[#F1F5F9]"
            >
              <option value="simulation">Mode A: Simulation (deterministic, no API keys needed)</option>
              <option value="live_assisted">Mode B: Live Traffic-Assisted (fallback if unconfigured)</option>
            </select>
          </label>

          <label className="flex items-center gap-2 text-[#F1F5F9] pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={state.config.autoFocusCritical}
              onChange={(e) => updateConfig({ autoFocusCritical: e.target.checked })}
              className="accent-[#38BDF8]"
            />
            <span>Auto-focus map on critical incidents (off by default to protect active workflow)</span>
          </label>

          <div className="p-3 rounded bg-[#0B1018] border border-[#263344] space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#F1F5F9]">External Integration Status</span>
              <button
                type="button"
                onClick={() => void handleTestConnection()}
                disabled={testingConn}
                className="flex items-center gap-1 px-2 py-0.5 rounded border border-[#263344] bg-[#182332] hover:bg-[#1e2d40] text-[#38BDF8] text-[10px] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${testingConn ? 'animate-spin' : ''}`} />
                <span>{testingConn ? 'Testing…' : 'Test Connection'}</span>
              </button>
            </div>
            <div className="space-y-1 text-[#94A3B8]">
              <div className="flex justify-between">
                <span>Google Maps JS API (Browser)</span>
                <span className={hasBrowserMapsKey ? 'text-[#22C55E]' : 'text-[#F59E0B]'}>
                  {hasBrowserMapsKey ? 'Configured' : 'Schematic fallback'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Google Routes API (Server / SDK)</span>
                <span className={state.lastApiStatus.routesApiConfigured ? 'text-[#22C55E]' : 'text-[#F59E0B]'}>
                  {state.lastApiStatus.routesApiConfigured ? 'Configured' : 'Simulated graph fallback'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Gemini Summary Endpoint</span>
                <span className={state.lastApiStatus.geminiConfigured ? 'text-[#22C55E]' : 'text-[#94A3B8]'}>
                  {state.lastApiStatus.geminiConfigured ? 'Configured' : 'Deterministic only'}
                </span>
              </div>
              <div className="flex justify-between pt-1 border-t border-[#182332]">
                <span>Refresh interval</span>
                <span className="font-mono text-[#F1F5F9]">{state.config.apiRefreshIntervalSec}s</span>
              </div>
            </div>
            <p className="text-[10px] text-[#64748B] leading-snug pt-1">
              For production deployments, restrict your API key by HTTP referrer and enabled APIs:{' '}
              <a
                href="https://docs.cloud.google.com/api-keys/docs/add-restrictions-api-keys?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#38BDF8] underline"
              >
                API Key Restriction Guide
              </a>
            </p>
          </div>
        </div>

        {/* Fleet & Asset Scale */}
        <div className="p-4 rounded border border-[#263344] bg-[#111925] space-y-3">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Fleet &amp; Simulation Scale</h2>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Bus Fleet Size (6–18)</span>
              <input
                type="number"
                min="6"
                max="18"
                value={state.config.fleetSize}
                onChange={(e) => updateConfig({ fleetSize: Math.max(6, Math.min(18, Number(e.target.value) || 12)) }, true)}
                className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 font-mono text-[#F1F5F9]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Bus Capacity (20–80)</span>
              <input
                type="number"
                min="20"
                max="80"
                value={state.config.busCapacity}
                onChange={(e) => updateConfig({ busCapacity: Math.max(20, Math.min(80, Number(e.target.value) || 45)) }, true)}
                className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 font-mono text-[#F1F5F9]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Ambulance Count (2–6)</span>
              <input
                type="number"
                min="2"
                max="6"
                value={state.config.ambulanceCount}
                onChange={(e) => updateConfig({ ambulanceCount: Math.max(2, Math.min(6, Number(e.target.value) || 4)) }, true)}
                className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 font-mono text-[#F1F5F9]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Random Seed</span>
              <input
                type="number"
                min="1"
                value={state.config.seed}
                onChange={(e) => updateConfig({ seed: Math.max(1, Number(e.target.value) || 202604) })}
                className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 font-mono text-[#F1F5F9]"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[#94A3B8]">API Refresh Interval (sec, ≥ 15)</span>
            <input
              type="number"
              min="15"
              max="300"
              value={state.config.apiRefreshIntervalSec}
              onChange={(e) => updateConfig({ apiRefreshIntervalSec: Math.max(15, Number(e.target.value) || 60) })}
              className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 font-mono text-[#F1F5F9]"
            />
          </label>
        </div>

        {/* Signal Timing Constraints */}
        <div className="p-4 rounded border border-[#263344] bg-[#111925] space-y-3">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Traffic Signal Safety Constraints</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {(
              [
                { key: 'minGreenSec', label: 'Min Green (s)' },
                { key: 'maxGreenSec', label: 'Max Green (s)' },
                { key: 'yellowSec', label: 'Yellow Clear (s)' },
                { key: 'allRedSec', label: 'All-Red Clear (s)' },
                { key: 'pedestrianSec', label: 'Pedestrian (s)' },
                { key: 'maxWaitSec', label: 'Max Wait (s)' },
              ] as const
            ).map((field) => (
              <label key={field.key} className="space-y-1">
                <span className="text-[#94A3B8]">{field.label}</span>
                <input
                  type="number"
                  value={state.config.signalConstraints[field.key]}
                  onChange={(e) => updateSignal(field.key, Number(e.target.value))}
                  className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 font-mono text-[#F1F5F9]"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Risk Weights & Thresholds */}
        <div className="p-4 rounded border border-[#263344] bg-[#111925] space-y-3">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Junction Risk Weights &amp; Thresholds</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {(
              [
                { key: 'congestion', label: 'Congestion' },
                { key: 'overcrowding', label: 'Overcrowding' },
                { key: 'emergencyUrgency', label: 'Emergency' },
                { key: 'resourceShortage', label: 'Shortage' },
                { key: 'roadDisruption', label: 'Disruption' },
              ] as const
            ).map((field) => (
              <label key={field.key} className="space-y-1">
                <span className="text-[#94A3B8]">{field.label}</span>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  value={state.config.riskWeights[field.key]}
                  onChange={(e) =>
                    updateConfig({
                      riskWeights: {
                        ...state.config.riskWeights,
                        [field.key]: Math.max(0, Math.min(1, Number(e.target.value) || 0)),
                      },
                    })
                  }
                  className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 font-mono text-[#F1F5F9]"
                />
              </label>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3 pt-1">
            {(
              [
                { key: 'warning', label: 'Warning ≥' },
                { key: 'high', label: 'High ≥' },
                { key: 'critical', label: 'Critical ≥' },
              ] as const
            ).map((t) => (
              <label key={t.key} className="space-y-1">
                <span className="text-[#94A3B8]">{t.label}</span>
                <input
                  type="number"
                  min="1"
                  max="99"
                  value={state.config.riskThresholds[t.key]}
                  onChange={(e) =>
                    updateConfig({
                      riskThresholds: {
                        ...state.config.riskThresholds,
                        [t.key]: Math.max(1, Math.min(99, Number(e.target.value) || 50)),
                      },
                    })
                  }
                  className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 font-mono text-[#F1F5F9]"
                />
              </label>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
