import React, { useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Play } from 'lucide-react';
import { useCity } from '../store/cityStore';
import { SCENARIO_PRESETS } from '../data/cityPresets';
import { downloadCsv, pctChange, round1 } from '../utils/rng';

export function ImpactAnalyticsPage() {
  const { state, experiments, runComparisonExperiment } = useCity();
  const [scenarioId, setScenarioId] = useState(state.config.activeScenarioId || 'peak_emergency');
  const [durationTicks, setDurationTicks] = useState(40);
  const [selectedRunIdx, setSelectedRunIdx] = useState(0);
  const [running, setRunning] = useState(false);

  const activeRun = experiments[selectedRunIdx] ?? experiments[0] ?? null;

  const handleRun = () => {
    setRunning(true);
    window.setTimeout(() => {
      runComparisonExperiment(scenarioId, durationTicks);
      setSelectedRunIdx(0);
      setRunning(false);
    }, 30);
  };

  const handleExportCsv = () => {
    if (!activeRun) return;
    const base = activeRun.results.fixed_baseline.metrics;
    const ind = activeRun.results.independent.metrics;
    const intg = activeRun.results.integrated.metrics;
    const rows: Array<Array<string | number>> = [
      ['Avg Passenger Wait (min)', base.avgPassengerWaitMin, ind.avgPassengerWaitMin, intg.avgPassengerWaitMin],
      ['Overcrowding Rate (%)', base.overcrowdingRate, ind.overcrowdingRate, intg.overcrowdingRate],
      ['Avg Vehicle Wait (sec)', base.avgVehicleWaitSec, ind.avgVehicleWaitSec, intg.avgVehicleWaitSec],
      ['Max Queue Length (veh)', base.maxQueueLength, ind.maxQueueLength, intg.maxQueueLength],
      ['Vehicle Throughput (veh)', base.vehicleThroughput, ind.vehicleThroughput, intg.vehicleThroughput],
      ['Avg Congestion (%)', base.avgCongestionPct, ind.avgCongestionPct, intg.avgCongestionPct],
      ['Avg Est. Response (min)', base.avgEstimatedResponseMin, ind.avgEstimatedResponseMin, intg.avgEstimatedResponseMin],
      ['Overall City Risk', base.overallRiskScore, ind.overallRiskScore, intg.overallRiskScore],
    ];
    downloadCsv(
      `nagarsetu-${activeRun.id}.csv`,
      ['Metric', 'Fixed Baseline', 'Independent Engines', 'NagarSetu Integrated'],
      rows
    );
  };

  const mergedSeries = activeRun
    ? activeRun.results.fixed_baseline.timeSeries.map((pt, idx) => ({
        label: pt.label,
        baseWait: pt.avgVehicleWaitSec,
        indWait: activeRun.results.independent.timeSeries[idx]?.avgVehicleWaitSec ?? pt.avgVehicleWaitSec,
        intWait: activeRun.results.integrated.timeSeries[idx]?.avgVehicleWaitSec ?? pt.avgVehicleWaitSec,
        baseRisk: pt.overallRiskScore,
        indRisk: activeRun.results.independent.timeSeries[idx]?.overallRiskScore ?? pt.overallRiskScore,
        intRisk: activeRun.results.integrated.timeSeries[idx]?.overallRiskScore ?? pt.overallRiskScore,
      }))
    : [];

  return (
    <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#0B1018]">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#263344] pb-4">
        <div>
          <h1 className="text-lg font-semibold text-[#F1F5F9]">Impact Analytics &amp; Experimentation</h1>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            Runs identical initial conditions, random seed, and exogenous events across Fixed Baseline, Independent Engines, and NagarSetu Integrated strategies.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={scenarioId}
            onChange={(e) => setScenarioId(e.target.value)}
            aria-label="Select scenario for comparison experiment"
            className="bg-[#182332] border border-[#263344] rounded px-2.5 py-1.5 text-xs text-[#F1F5F9]"
          >
            {SCENARIO_PRESETS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code}. {s.name}
              </option>
            ))}
          </select>
          <select
            value={durationTicks}
            onChange={(e) => setDurationTicks(Number(e.target.value))}
            aria-label="Experiment duration ticks"
            className="bg-[#182332] border border-[#263344] rounded px-2.5 py-1.5 text-xs text-[#F1F5F9]"
          >
            <option value={24}>24 ticks</option>
            <option value={40}>40 ticks</option>
            <option value={60}>60 ticks</option>
          </select>
          <button
            type="button"
            disabled={running}
            onClick={handleRun}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-teal-600 hover:bg-teal-500 text-white disabled:opacity-50 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{running ? 'Running...' : 'Run 3-Strategy Comparison'}</span>
          </button>
          {activeRun && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          )}
        </div>
      </div>

      {!activeRun ? (
        <div className="p-10 rounded border border-[#263344] bg-[#111925] text-center space-y-3">
          <p className="text-sm text-[#F1F5F9] font-medium">No comparison experiments recorded yet.</p>
          <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
            Select any scenario above and click <strong>Run 3-Strategy Comparison</strong> to execute Fixed Baseline, Independent Engines, and NagarSetu Integrated side by side using deterministic seeded arrivals.
          </p>
          <button
            type="button"
            onClick={handleRun}
            className="px-4 py-2 text-xs font-semibold rounded bg-teal-600 hover:bg-teal-500 text-white cursor-pointer"
          >
            Run First Comparison
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
            <span>
              Run <strong className="font-mono text-[#F1F5F9]">{activeRun.id}</strong> · {activeRun.scenarioName} · Seed{' '}
              <strong className="font-mono text-[#F1F5F9]">{activeRun.seed}</strong> · {activeRun.durationTicks} ticks
            </span>
            <span>Demand {activeRun.configSummary.demandMultiplier}× · Traffic {activeRun.configSummary.trafficMultiplier}× · Fleet {activeRun.configSummary.fleetSize} buses</span>
          </div>

          {/* Honest Delta Table */}
          <div className="rounded border border-[#263344] bg-[#111925] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#263344]">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Measured Comparison (Actual Simulation Outputs)</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#0B1018] text-[#94A3B8] text-left">
                  <tr>
                    <th className="px-4 py-2 font-medium">Metric</th>
                    <th className="px-4 py-2 font-medium text-right">A. Fixed Baseline</th>
                    <th className="px-4 py-2 font-medium text-right">B. Independent</th>
                    <th className="px-4 py-2 font-medium text-right">C. Integrated</th>
                    <th className="px-4 py-2 font-medium text-right">Delta (C vs A)</th>
                    <th className="px-4 py-2 font-medium text-right">% Change</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#182332]">
                  {(
                    [
                      {
                        label: 'Avg Passenger Wait (min)',
                        a: activeRun.results.fixed_baseline.metrics.avgPassengerWaitMin,
                        b: activeRun.results.independent.metrics.avgPassengerWaitMin,
                        c: activeRun.results.integrated.metrics.avgPassengerWaitMin,
                        lowerBetter: true,
                      },
                      {
                        label: 'Overcrowding Rate (%)',
                        a: activeRun.results.fixed_baseline.metrics.overcrowdingRate,
                        b: activeRun.results.independent.metrics.overcrowdingRate,
                        c: activeRun.results.integrated.metrics.overcrowdingRate,
                        lowerBetter: true,
                      },
                      {
                        label: 'Avg Vehicle Wait (sec)',
                        a: activeRun.results.fixed_baseline.metrics.avgVehicleWaitSec,
                        b: activeRun.results.independent.metrics.avgVehicleWaitSec,
                        c: activeRun.results.integrated.metrics.avgVehicleWaitSec,
                        lowerBetter: true,
                      },
                      {
                        label: 'Max Queue Length (veh)',
                        a: activeRun.results.fixed_baseline.metrics.maxQueueLength,
                        b: activeRun.results.independent.metrics.maxQueueLength,
                        c: activeRun.results.integrated.metrics.maxQueueLength,
                        lowerBetter: true,
                      },
                      {
                        label: 'Vehicle Throughput (veh)',
                        a: activeRun.results.fixed_baseline.metrics.vehicleThroughput,
                        b: activeRun.results.independent.metrics.vehicleThroughput,
                        c: activeRun.results.integrated.metrics.vehicleThroughput,
                        lowerBetter: false,
                      },
                      {
                        label: 'Avg Congestion (%)',
                        a: activeRun.results.fixed_baseline.metrics.avgCongestionPct,
                        b: activeRun.results.independent.metrics.avgCongestionPct,
                        c: activeRun.results.integrated.metrics.avgCongestionPct,
                        lowerBetter: true,
                      },
                      {
                        label: 'Avg Est. Response (min)',
                        a: activeRun.results.fixed_baseline.metrics.avgEstimatedResponseMin,
                        b: activeRun.results.independent.metrics.avgEstimatedResponseMin,
                        c: activeRun.results.integrated.metrics.avgEstimatedResponseMin,
                        lowerBetter: true,
                      },
                      {
                        label: 'Overall City Risk Score',
                        a: activeRun.results.fixed_baseline.metrics.overallRiskScore,
                        b: activeRun.results.independent.metrics.overallRiskScore,
                        c: activeRun.results.integrated.metrics.overallRiskScore,
                        lowerBetter: true,
                      },
                    ] as const
                  ).map((row) => {
                    const diff = round1(row.c - row.a);
                    const pct = round1(pctChange(row.a, row.c));
                    const improved = row.lowerBetter ? diff < 0 : diff > 0;
                    const worsened = row.lowerBetter ? diff > 0 : diff < 0;
                    return (
                      <tr key={row.label} className="hover:bg-[#182332]">
                        <td className="px-4 py-2 font-medium text-[#F1F5F9]">{row.label}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums text-[#94A3B8]">{row.a}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums text-[#F1F5F9]">{row.b}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums text-teal-300">{row.c}</td>
                        <td className={`px-4 py-2 text-right font-mono tabular-nums ${improved ? 'text-emerald-400' : worsened ? 'text-amber-300' : 'text-[#94A3B8]'}`}>
                          {diff > 0 ? `+${diff}` : diff}
                        </td>
                        <td className={`px-4 py-2 text-right font-mono tabular-nums ${improved ? 'text-emerald-400' : worsened ? 'text-amber-300' : 'text-[#94A3B8]'}`}>
                          {pct > 0 ? `+${pct}%` : `${pct}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Time-Series Comparison Charts */}
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="p-4 rounded border border-[#263344] bg-[#111925] space-y-2">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Avg Vehicle Waiting Time (sec)</h2>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={mergedSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1d2c48" />
                    <XAxis dataKey="label" stroke="#94A3B8" fontSize={10} />
                    <YAxis stroke="#94A3B8" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#0B1018', borderColor: '#263344', fontSize: 11 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line type="monotone" dataKey="baseWait" name="Fixed Baseline" stroke="#94a3b8" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="indWait" name="Independent" stroke="#f59e0b" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="intWait" name="Integrated" stroke="#14b8a6" strokeWidth={2.2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="p-4 rounded border border-[#263344] bg-[#111925] space-y-2">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Citywide Risk Score Trajectory</h2>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={mergedSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1d2c48" />
                    <XAxis dataKey="label" stroke="#94A3B8" fontSize={10} />
                    <YAxis stroke="#94A3B8" fontSize={10} domain={[0, 100]} />
                    <Tooltip contentStyle={{ backgroundColor: '#0B1018', borderColor: '#263344', fontSize: 11 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line type="monotone" dataKey="baseRisk" name="Fixed Baseline" stroke="#94a3b8" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="indRisk" name="Independent" stroke="#f59e0b" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="intRisk" name="Integrated" stroke="#38bdf8" strokeWidth={2.2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Zone Breakdown */}
          <div className="rounded border border-[#263344] bg-[#111925] p-4 space-y-2">
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Zone-Level Breakdown (Integrated Strategy)</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {(['north', 'east', 'south', 'west'] as const).map((zid) => {
                const zb = activeRun.results.integrated.zoneBreakdown[zid];
                return (
                  <div key={zid} className="p-3 rounded border border-[#263344] bg-[#0B1018] space-y-1">
                    <div className="font-semibold capitalize text-[#F1F5F9]">{zid} Zone</div>
                    <div className="text-[#94A3B8]">Risk: <span className="font-mono text-[#F1F5F9]">{zb.riskScore}</span></div>
                    <div className="text-[#94A3B8]">Congestion: <span className="font-mono text-[#F1F5F9]">{zb.avgCongestionPct}%</span></div>
                    <div className="text-[#94A3B8]">Bus Queue: <span className="font-mono text-[#F1F5F9]">{zb.waitingPassengers} pax</span></div>
                    <div className="text-[#94A3B8]">Avg Signal Q: <span className="font-mono text-[#F1F5F9]">{zb.avgQueueLength} veh</span></div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Experiment History */}
          {experiments.length > 1 && (
            <div className="rounded border border-[#263344] bg-[#111925] overflow-hidden">
              <div className="px-4 py-2 border-b border-[#263344] text-xs font-semibold text-[#F1F5F9]">
                Experiment History ({experiments.length})
              </div>
              <div className="divide-y divide-[#182332]">
                {experiments.map((exp, idx) => (
                  <button
                    key={exp.id}
                    type="button"
                    onClick={() => setSelectedRunIdx(idx)}
                    className={`w-full px-4 py-2 flex items-center justify-between text-xs text-left cursor-pointer ${
                      idx === selectedRunIdx ? 'bg-teal-600/15 text-teal-200' : 'hover:bg-[#182332] text-[#F1F5F9]'
                    }`}
                  >
                    <span>
                      <strong className="font-mono">{exp.id}</strong> · {exp.scenarioName} (seed {exp.seed})
                    </span>
                    <span className="font-mono text-[11px] text-[#94A3B8]">{exp.timestamp}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
