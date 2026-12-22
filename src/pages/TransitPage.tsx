import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  BarChart,
  Bar,
} from 'recharts';
import { AlertTriangle, Check, HelpCircle, RefreshCw } from 'lucide-react';
import { useCity } from '../store/cityStore';
import { evaluateRouteForecast } from '../engines/transitEngine';

export function TransitPage() {
  const {
    state,
    adjustDemandMultiplier,
    toggleRouteDisruption,
    recomputeTransitAllocation,
    updateConfig,
    handleApproveDecision,
    handleRejectDecision,
    setDecisionModalId,
    setActiveSection,
  } = useCity();

  const routes = Object.values(state.routes);
  const [selectedRouteId, setSelectedRouteId] = useState(routes[0]?.id ?? 'RT_N1');
  const selectedRoute = state.routes[selectedRouteId] ?? routes[0];

  const slotIdx = Math.floor(state.simTimeSec / 1800) % 24;
  const forecastEval = useMemo(
    () =>
      selectedRoute
        ? evaluateRouteForecast(selectedRoute, state.config.demandMultiplier, slotIdx)
        : null,
    [selectedRoute, state.config.demandMultiplier, slotIdx]
  );

  const stops = Object.values(state.busStops).sort((a, b) => b.waitingPassengers - a.waitingPassengers);
  const overcrowdedStops = stops.filter((s) => s.overcrowded);
  const buses = Object.values(state.buses);
  const fleetDecisions = state.decisions.filter(
    (d) => d.actionType === 'fleet_reallocation' && (d.status === 'pending_approval' || d.status === 'recommended')
  );

  const routeBarData = routes.map((r) => ({
    name: `Rt ${r.code}`,
    buses: r.assignedBusIds.length,
    baseline: r.baselineBuses,
    forecast60: r.forecast60Min,
  }));

  return (
    <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#0B1018]">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#263344] pb-4">
        <div>
          <h1 className="text-lg font-semibold text-[#F1F5F9]">Transit Intelligence</h1>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            PS 4 · Statistical seasonal-average demand forecasting with residual adjustment (not black-box ML) · Constrained fleet reallocation
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={recomputeTransitAllocation}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-teal-600 hover:bg-teal-500 text-white cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Recompute Allocation</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('analytics')}
            className="px-3 py-1.5 text-xs font-medium rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
          >
            Compare vs Fixed Baseline
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          { label: 'Avg Wait Time', value: `${state.metrics.avgPassengerWaitMin} min` },
          { label: 'Max Wait Time', value: `${state.metrics.maxPassengerWaitMin} min` },
          { label: 'Overcrowding Rate', value: `${state.metrics.overcrowdingRate}%` },
          { label: 'Served / Unserved', value: `${state.metrics.passengersServed} / ${state.metrics.unservedPassengers}` },
          { label: 'Fleet Utilization', value: `${state.metrics.fleetUtilization}%` },
          { label: 'Held-out MAE / RMSE', value: `${state.metrics.forecastMae} / ${state.metrics.forecastRmse}` },
        ].map((kpi) => (
          <div key={kpi.label} className="p-3 rounded border border-[#263344] bg-[#111925]">
            <div className="text-[11px] text-[#94A3B8]">{kpi.label}</div>
            <div className="text-base font-mono font-semibold tabular-nums text-[#F1F5F9] mt-0.5">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Interactive Controls Row */}
      <div className="grid md:grid-cols-3 gap-3 p-4 rounded border border-[#263344] bg-[#111925]">
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <label htmlFor="demand-mult" className="text-[#F1F5F9] font-medium">
              Passenger Demand Multiplier
            </label>
            <span className="font-mono text-teal-300 tabular-nums">
              {state.config.demandMultiplier.toFixed(1)}×
            </span>
          </div>
          <input
            id="demand-mult"
            type="range"
            min="0.5"
            max="3.0"
            step="0.1"
            value={state.config.demandMultiplier}
            onChange={(e) => adjustDemandMultiplier(Number(e.target.value))}
            className="w-full accent-teal-500"
          />
          <div className="text-[10px] text-[#94A3B8]">Values ≥ 1.6× trigger overcrowding &amp; fleet optimizer</div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <label htmlFor="bus-cap" className="text-[#F1F5F9] font-medium">
              Vehicle Capacity (pax/bus)
            </label>
            <span className="font-mono text-teal-300 tabular-nums">{state.config.busCapacity}</span>
          </div>
          <input
            id="bus-cap"
            type="range"
            min="25"
            max="75"
            step="5"
            value={state.config.busCapacity}
            onChange={(e) => updateConfig({ busCapacity: Number(e.target.value) }, true)}
            className="w-full accent-teal-500"
          />
          <div className="text-[10px] text-[#94A3B8]">Strictly enforced during boarding simulation</div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs">
            <label htmlFor="fleet-size" className="text-[#F1F5F9] font-medium">
              Active Fleet Size (buses)
            </label>
            <span className="font-mono text-teal-300 tabular-nums">{state.config.fleetSize}</span>
          </div>
          <input
            id="fleet-size"
            type="range"
            min="6"
            max="18"
            step="1"
            value={state.config.fleetSize}
            onChange={(e) => updateConfig({ fleetSize: Number(e.target.value) }, true)}
            className="w-full accent-teal-500"
          />
          <div className="text-[10px] text-[#94A3B8]">Rebuilds fleet distribution without double-booking</div>
        </div>
      </div>

      {/* Pending Fleet Recommendations */}
      {fleetDecisions.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold text-amber-300">
            Pending Fleet Allocation Recommendations ({fleetDecisions.length})
          </h2>
          <div className="grid md:grid-cols-2 gap-3">
            {fleetDecisions.map((d) => (
              <div key={d.id} className="p-3.5 rounded border border-amber-500/40 bg-[#151c2f] space-y-2">
                <div className="text-xs font-semibold text-[#F1F5F9]">{d.recommendedAction}</div>
                <p className="text-[11px] text-[#b5c4dc] leading-relaxed">{d.reasoning}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleApproveDecision(d.id)}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded bg-teal-600 hover:bg-teal-500 text-white cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDecisionModalId(d.id)}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-[#263344] text-[#F1F5F9] hover:bg-[#263344] cursor-pointer"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>Why This Decision</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRejectDecision(d.id)}
                    className="px-2.5 py-1 text-xs text-[#94A3B8] hover:text-red-300 cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Charts: Predicted vs Actual & Route Allocation */}
      <div className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 p-4 rounded border border-[#263344] bg-[#111925] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#F1F5F9]">
                Demand Forecast: Predicted vs Actual ({selectedRoute?.name})
              </h2>
              <p className="text-[11px] text-[#94A3B8]">
                Chronological 75% train / 25% held-out test · MAE {forecastEval?.mae} pax/hr · RMSE {forecastEval?.rmse} pax/hr
              </p>
            </div>
            <select
              value={selectedRouteId}
              onChange={(e) => setSelectedRouteId(e.target.value)}
              aria-label="Select transit route for forecast chart"
              className="bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1 text-xs text-[#F1F5F9]"
            >
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  Route {r.code}: {r.name}
                </option>
              ))}
            </select>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={forecastEval?.series ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1d2c48" />
                <XAxis dataKey="label" stroke="#94A3B8" fontSize={10} />
                <YAxis stroke="#94A3B8" fontSize={10} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0B1018', borderColor: '#263344', fontSize: 11 }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="actual" name="Actual (SIMULATED)" stroke="#14b8a6" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="predicted" name="Predicted (Seasonal Avg)" stroke="#f59e0b" strokeWidth={2} strokeDasharray="4 4" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          {selectedRoute && (
            <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
              <div className="p-2 rounded bg-[#0B1018] border border-[#263344]">
                <div className="text-[10px] text-[#94A3B8]">Next 15 min</div>
                <div className="font-mono text-[#F1F5F9] tabular-nums">{selectedRoute.forecast15Min} pax</div>
              </div>
              <div className="p-2 rounded bg-[#0B1018] border border-[#263344]">
                <div className="text-[10px] text-[#94A3B8]">Next 30 min</div>
                <div className="font-mono text-[#F1F5F9] tabular-nums">{selectedRoute.forecast30Min} pax</div>
              </div>
              <div className="p-2 rounded bg-[#0B1018] border border-[#263344]">
                <div className="text-[10px] text-[#94A3B8]">Next 60 min</div>
                <div className="font-mono text-[#F1F5F9] tabular-nums">{selectedRoute.forecast60Min} pax</div>
              </div>
            </div>
          )}
        </div>

        <div className="p-4 rounded border border-[#263344] bg-[#111925] space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Fleet vs 60m Demand</h2>
            <p className="text-[11px] text-[#94A3B8]">Assigned buses compared to forecast passenger load</p>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={routeBarData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1d2c48" />
                <XAxis dataKey="name" stroke="#94A3B8" fontSize={10} />
                <YAxis stroke="#94A3B8" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: '#0B1018', borderColor: '#263344', fontSize: 11 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="forecast60" name="60m Forecast (pax)" fill="#38bdf8" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Route Health Table */}
      <div className="rounded border border-[#263344] bg-[#111925] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#263344] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Route Health &amp; Disruption Control</h2>
          <span className="text-[11px] text-[#94A3B8]">Distance total: {state.metrics.totalBusDistanceKm} km</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#0B1018] text-[#94A3B8] text-left">
              <tr>
                <th className="px-4 py-2 font-medium">Route</th>
                <th className="px-4 py-2 font-medium">Zones</th>
                <th className="px-4 py-2 font-medium text-right">Buses</th>
                <th className="px-4 py-2 font-medium text-right">Min Req</th>
                <th className="px-4 py-2 font-medium text-right">60m Forecast</th>
                <th className="px-4 py-2 font-medium text-right">MAE / RMSE</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#182332]">
              {routes.map((rt) => (
                <tr key={rt.id} className="hover:bg-[#182332]">
                  <td className="px-4 py-2.5 font-medium text-[#F1F5F9]">
                    Route {rt.code} · {rt.name}
                  </td>
                  <td className="px-4 py-2.5 text-[#94A3B8] capitalize">{rt.zones.join(', ')}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F1F5F9]">
                    {rt.assignedBusIds.length}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#94A3B8]">
                    {rt.minBusesRequired}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-sky-300">
                    {rt.forecast60Min} pax
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#94A3B8]">
                    {rt.forecastMae} / {rt.forecastRmse}
                  </td>
                  <td className="px-4 py-2.5">
                    {rt.disrupted ? (
                      <span className="text-orange-400 font-medium">Disrupted / Detour</span>
                    ) : (
                      <span className="text-emerald-400 font-medium">Normal</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleRouteDisruption(rt.id)}
                      className="px-2.5 py-1 text-[11px] rounded border border-[#263344] hover:bg-[#1f3052] text-[#F1F5F9] cursor-pointer"
                    >
                      {rt.disrupted ? 'Restore' : 'Disrupt'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Overcrowded Stops & Fleet Availability */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="rounded border border-[#263344] bg-[#111925] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#263344] flex items-center gap-2">
            {overcrowdedStops.length > 0 && <AlertTriangle className="w-4 h-4 text-orange-400" />}
            <h2 className="text-sm font-semibold text-[#F1F5F9]">
              Bus Stop Queues ({overcrowdedStops.length} overcrowded)
            </h2>
          </div>
          <div className="divide-y divide-[#182332] max-h-64 overflow-y-auto">
            {stops.map((st) => (
              <div key={st.id} className="px-4 py-2 flex items-center justify-between text-xs">
                <div>
                  <div className="font-medium text-[#F1F5F9]">{st.name}</div>
                  <div className="text-[11px] text-[#94A3B8] capitalize">
                    {st.zoneId} · Avg wait {st.avgWaitMin}m · Served {st.passengersServed}
                  </div>
                </div>
                <div className={`font-mono tabular-nums font-semibold ${st.overcrowded ? 'text-orange-400' : 'text-teal-300'}`}>
                  {st.waitingPassengers} waiting
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded border border-[#263344] bg-[#111925] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#263344]">
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Fleet Availability ({buses.length} Buses)</h2>
          </div>
          <div className="divide-y divide-[#182332] max-h-64 overflow-y-auto">
            {buses.map((b) => {
              const pct = Math.round((b.occupancy / Math.max(1, b.capacity)) * 100);
              return (
                <div key={b.id} className="px-4 py-2 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-medium text-[#F1F5F9]">
                      {b.label} ({b.id}) · Route {state.routes[b.routeId]?.code}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] capitalize">
                      {b.availability.replace('_', ' ')}
                      {b.repositioningTargetRouteId ? ` → ${state.routes[b.repositioningTargetRouteId]?.code}` : ''}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <span className={pct >= 90 ? 'text-orange-400' : 'text-[#F1F5F9]'}>
                      {b.occupancy}/{b.capacity}
                    </span>
                    <span className="text-[#94A3B8] ml-1.5">({pct}%)</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
