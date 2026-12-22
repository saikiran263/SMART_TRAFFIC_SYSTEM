import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpDown, Footprints, MapPin, Search } from 'lucide-react';
import { useCity } from '../store/cityStore';
import { IntersectionDiagram } from '../components/IntersectionDiagram';
import { getRiskColor, getRiskLabel } from '../engines/riskEngine';

type SortKey = 'name' | 'risk' | 'queue' | 'remaining' | 'wait';

export function TrafficPage() {
  const {
    state,
    toggleRoadBlock,
    toggleRoadLane,
    requestPedestrianCrossing,
    adjustApproachArrival,
    updateConfig,
    setActiveSection,
    focusJunction,
  } = useCity();

  const intersections = Object.values(state.intersections);
  const [selectedId, setSelectedId] = useState(intersections[2]?.id ?? intersections[0].id);
  const [zoneFilter, setZoneFilter] = useState<'all' | 'north' | 'east' | 'south' | 'west'>('all');
  const [junctionQuery, setJunctionQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('risk');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const selected = state.intersections[selectedId] ?? intersections[0];

  const queueChartData = intersections.map((inter) => {
    const clean = inter.name.replace(' Junction', '');
    return {
      name: clean.length > 10 ? `${clean.slice(0, 9)}…` : clean,
      fullName: inter.name,
      NS: inter.signal.approaches.N.queueLength + inter.signal.approaches.S.queueLength,
      EW: inter.signal.approaches.E.queueLength + inter.signal.approaches.W.queueLength,
    };
  });

  const sortedJunctions = useMemo(() => {
    const q = junctionQuery.trim().toLowerCase();
    const filtered = q
      ? intersections.filter((i) => i.name.toLowerCase().includes(q))
      : intersections;
    return [...filtered].sort((a, b) => {
      const getVal = (inter: typeof a) => {
        if (sortKey === 'name') return inter.name;
        if (sortKey === 'risk') return inter.risk?.score ?? 0;
        if (sortKey === 'queue') {
          return Object.values(inter.signal.approaches).reduce((s, ap) => s + ap.queueLength, 0);
        }
        if (sortKey === 'remaining') return inter.signal.phaseRemainingSec;
        return (
          Object.values(inter.signal.approaches).reduce((s, ap) => s + ap.avgWaitSec, 0) / 4
        );
      };
      const av = getVal(a);
      const bv = getVal(b);
      if (typeof av === 'string' && typeof bv === 'string') {
        return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      return sortDir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });
  }, [intersections, junctionQuery, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const roads = Object.values(state.roads).filter(
    (r) => zoneFilter === 'all' || r.zoneId === zoneFilter || r.crossZone === zoneFilter
  );
  const { minGreenSec, maxGreenSec, yellowSec, allRedSec, pedestrianSec, maxWaitSec } =
    state.config.signalConstraints;

  return (
    <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#0B1018]">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#263344] pb-4">
        <div>
          <h1 className="text-lg font-semibold text-[#F1F5F9]">Traffic Intelligence</h1>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            PS 10 · {intersections.length} monitored junctions &amp; {Object.keys(state.roads).length} road segments (SIMULATED parameters, not certified municipal signal control)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex bg-[#111925] border border-[#263344] rounded p-0.5 text-xs">
            <button
              type="button"
              onClick={() => updateConfig({ strategyMode: 'fixed_baseline' })}
              className={`px-2.5 py-1 rounded cursor-pointer ${
                state.config.strategyMode === 'fixed_baseline'
                  ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Fixed Timing
            </button>
            <button
              type="button"
              onClick={() => updateConfig({ strategyMode: 'integrated' })}
              className={`px-2.5 py-1 rounded cursor-pointer ${
                state.config.strategyMode !== 'fixed_baseline'
                  ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Adaptive
            </button>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('analytics')}
            className="px-3 py-1.5 text-xs font-medium rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
          >
            Fixed vs Adaptive Lab
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          { label: 'Avg Vehicle Wait', value: `${state.metrics.avgVehicleWaitSec}s` },
          { label: 'Max Queue Length', value: `${state.metrics.maxQueueLength} veh` },
          { label: 'Total Throughput', value: `${state.metrics.vehicleThroughput} veh` },
          { label: 'Avg Congestion', value: `${state.metrics.avgCongestionPct}%` },
          { label: 'Corridor Delay', value: `${state.metrics.emergencyCorridorDelaySec}s` },
          { label: 'Pedestrian Wait', value: `${state.metrics.pedestrianAvgWaitSec}s` },
        ].map((kpi) => (
          <div key={kpi.label} className="p-3 rounded border border-[#263344] bg-[#111925]">
            <div className="text-[11px] text-[#94A3B8]">{kpi.label}</div>
            <div className="text-base font-mono font-semibold tabular-nums text-[#F1F5F9] mt-0.5">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Safety Constraints Summary */}
      <div className="px-4 py-2.5 rounded border border-[#263344] bg-[#111925] flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-[#94A3B8]">
        <span>Min Green: <strong className="font-mono text-[#F1F5F9]">{minGreenSec}s</strong></span>
        <span>Max Green: <strong className="font-mono text-[#F1F5F9]">{maxGreenSec}s</strong></span>
        <span>Yellow: <strong className="font-mono text-[#F1F5F9]">{yellowSec}s</strong></span>
        <span>All-Red: <strong className="font-mono text-[#F1F5F9]">{allRedSec}s</strong></span>
        <span>Pedestrian Clear: <strong className="font-mono text-[#F1F5F9]">{pedestrianSec}s</strong></span>
        <span>Anti-Starvation Max Wait: <strong className="font-mono text-[#F1F5F9]">{maxWaitSec}s</strong></span>
      </div>

      {/* Searchable & Sortable 12-Junction Monitoring Table */}
      <div className="rounded border border-[#263344] bg-[#111925] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#263344] flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">
            Monitored Junction Registry ({sortedJunctions.length}/{intersections.length})
          </h2>
          <div className="flex items-center bg-[#0B1018] border border-[#263344] rounded px-2 h-8 w-56">
            <Search className="w-3.5 h-3.5 text-[#94A3B8]" />
            <input
              type="text"
              value={junctionQuery}
              onChange={(e) => setJunctionQuery(e.target.value)}
              placeholder="Filter junctions…"
              aria-label="Filter junctions"
              className="flex-1 bg-transparent px-2 text-xs text-[#F1F5F9] placeholder-[#64748B] outline-none min-w-0"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#0B1018] text-[#94A3B8] text-left">
              <tr>
                <th className="px-4 py-2 font-medium">
                  <button type="button" onClick={() => toggleSort('name')} className="flex items-center gap-1 cursor-pointer hover:text-[#F1F5F9]">
                    <span>Junction</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-4 py-2 font-medium text-right">
                  <button type="button" onClick={() => toggleSort('risk')} className="ml-auto flex items-center gap-1 cursor-pointer hover:text-[#F1F5F9]">
                    <span>Risk</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-4 py-2 font-medium">Phase</th>
                <th className="px-4 py-2 font-medium text-right">
                  <button type="button" onClick={() => toggleSort('remaining')} className="ml-auto flex items-center gap-1 cursor-pointer hover:text-[#F1F5F9]">
                    <span>Rem.</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-4 py-2 font-medium text-right">
                  <button type="button" onClick={() => toggleSort('queue')} className="ml-auto flex items-center gap-1 cursor-pointer hover:text-[#F1F5F9]">
                    <span>Queue</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-4 py-2 font-medium text-right">
                  <button type="button" onClick={() => toggleSort('wait')} className="ml-auto flex items-center gap-1 cursor-pointer hover:text-[#F1F5F9]">
                    <span>Avg Wait</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-4 py-2 font-medium">Primary Factor</th>
                <th className="px-4 py-2 font-medium text-right">Focus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#182332]">
              {sortedJunctions.map((inter) => {
                const totalQ = Object.values(inter.signal.approaches).reduce(
                  (s, ap) => s + ap.queueLength,
                  0
                );
                const avgW = Math.round(
                  Object.values(inter.signal.approaches).reduce((s, ap) => s + ap.avgWaitSec, 0) / 4
                );
                const level = inter.risk?.alertLevel ?? 'normal';
                const color = getRiskColor(level);
                return (
                  <tr
                    key={inter.id}
                    className={`hover:bg-[#182332] ${selectedId === inter.id ? 'bg-[#182332]/70' : ''}`}
                  >
                    <td className="px-4 py-2">
                      <button
                        type="button"
                        onClick={() => setSelectedId(inter.id)}
                        className="font-medium text-[#F1F5F9] hover:text-[#38BDF8] text-left cursor-pointer"
                      >
                        {inter.name}
                      </button>
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-semibold tabular-nums" style={{ color }}>
                      {Math.round(inter.risk?.score ?? 0)}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-[#38BDF8]">
                      {inter.signal.currentPhase}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-[#F1F5F9]">
                      {Math.ceil(inter.signal.phaseRemainingSec)}s
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-[#F1F5F9]">
                      {totalQ}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-[#94A3B8]">
                      {avgW}s
                    </td>
                    <td className="px-4 py-2 text-[11px] text-[#94A3B8]">
                      {inter.risk?.primaryFactor ?? getRiskLabel(level)}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          focusJunction(inter.id);
                          setActiveSection('overview');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium rounded border border-[#263344] bg-[#182332] hover:bg-[#1e2d40] text-[#38BDF8] cursor-pointer"
                      >
                        <MapPin className="w-3 h-3" />
                        <span>Map</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Main Split: Animated Intersection + Queue Bar Chart */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 p-4 rounded border border-[#263344] bg-[#111925] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Intersection Detail</h2>
              <p className="text-[11px] text-[#94A3B8]">{selected.name}</p>
            </div>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              aria-label="Select intersection"
              className="bg-[#0B1018] border border-[#263344] rounded px-2 py-1 text-xs text-[#F1F5F9]"
            >
              {intersections.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </div>

          <IntersectionDiagram intersection={selected} />

          <div className="grid grid-cols-2 gap-2 text-xs">
            {(['N', 'E', 'S', 'W'] as const).map((dir) => {
              const ap = selected.signal.approaches[dir];
              return (
                <div key={dir} className="p-2 rounded border border-[#263344] bg-[#0B1018] space-y-1">
                  <div className="flex justify-between">
                    <span className="font-semibold text-[#F1F5F9]">{dir}-bound</span>
                    <span className="font-mono tabular-nums text-[#38BDF8]">{ap.queueLength} veh</span>
                  </div>
                  <div className="text-[10px] text-[#94A3B8]">
                    Arr {ap.arrivalRate}/m · Wait {ap.avgWaitSec}s
                  </div>
                  <div className="flex gap-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => adjustApproachArrival(selected.id, dir, -2)}
                      className="flex-1 py-0.5 text-[10px] rounded border border-[#263344] text-[#F1F5F9] hover:bg-[#182332] cursor-pointer"
                    >
                      − Flow
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustApproachArrival(selected.id, dir, 3)}
                      className="flex-1 py-0.5 text-[10px] rounded border border-[#263344] text-[#F1F5F9] hover:bg-[#182332] cursor-pointer"
                    >
                      + Flow
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => requestPedestrianCrossing(selected.id)}
            className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded border border-[#38BDF8]/50 bg-[#38BDF8]/10 text-[#38BDF8] hover:bg-[#38BDF8]/20 cursor-pointer"
          >
            <Footprints className="w-3.5 h-3.5" />
            <span>Trigger Protected Pedestrian Request</span>
          </button>

          <p className="text-[11px] text-[#94A3B8]">
            <strong className="text-[#F1F5F9]">Timing rationale:</strong> {selected.signal.lastAdjustmentReason}
          </p>
        </div>

        <div className="lg:col-span-7 p-4 rounded border border-[#263344] bg-[#111925] space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Connected Intersection Queue Lengths</h2>
            <p className="text-[11px] text-[#94A3B8]">Vehicles departing one junction feed adjacent approaches downstream</p>
          </div>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={queueChartData} margin={{ bottom: 24 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#182332" />
                <XAxis
                  dataKey="name"
                  stroke="#94A3B8"
                  fontSize={10}
                  interval={0}
                  angle={-30}
                  textAnchor="end"
                  height={50}
                />
                <YAxis stroke="#94A3B8" fontSize={10} />
                <Tooltip
                  labelFormatter={(_label, payload) =>
                    (payload?.[0]?.payload as { fullName?: string } | undefined)?.fullName ?? String(_label)
                  }
                  contentStyle={{ backgroundColor: '#111925', borderColor: '#263344', fontSize: 11, color: '#F1F5F9' }}
                />
                <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
                <Bar dataKey="NS" name="North–South Queue" fill="#38BDF8" radius={[2, 2, 0, 0]} />
                <Bar dataKey="EW" name="East–West Queue" fill="#22C55E" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Road Segments & Lane Disruption Table */}
      <div className="rounded border border-[#263344] bg-[#111925] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#263344] flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">
            Road Segments &amp; Lane Disruptions{' '}
            <span className="text-xs font-normal font-mono text-[#94A3B8]">({roads.length})</span>
          </h2>
          <div className="flex items-center gap-1 text-[11px]">
            {(['all', 'north', 'east', 'south', 'west'] as const).map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoneFilter(z)}
                className={`px-2 py-0.5 rounded capitalize cursor-pointer border ${
                  zoneFilter === z
                    ? 'bg-[#38BDF8]/20 text-[#38BDF8] border-[#38BDF8]/40'
                    : 'text-[#94A3B8] border-transparent hover:bg-[#182332]'
                }`}
              >
                {z}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#0B1018] text-[#94A3B8] text-left">
              <tr>
                <th className="px-4 py-2 font-medium">Road Segment</th>
                <th className="px-4 py-2 font-medium text-right">Congestion</th>
                <th className="px-4 py-2 font-medium text-right">Speed</th>
                <th className="px-4 py-2 font-medium text-right">Lanes</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#182332]">
              {roads.map((r) => (
                <tr key={r.id} className="hover:bg-[#182332]">
                  <td className="px-4 py-2 font-medium text-[#F1F5F9]">{r.name}</td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums text-[#F1F5F9]">
                    {Math.round(r.congestionLevel * 100)}%
                  </td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums text-[#94A3B8]">
                    {r.blocked ? '0' : r.currentSpeedKmh} km/h
                  </td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums text-[#94A3B8]">
                    {r.lanesAvailable}/{r.lanesTotal}
                  </td>
                  <td className="px-4 py-2">
                    {r.blocked ? (
                      <span className="text-[#EF4444] font-medium">Blocked</span>
                    ) : r.lanesAvailable < r.lanesTotal ? (
                      <span className="text-[#F59E0B] font-medium">Restricted</span>
                    ) : (
                      <span className="text-[#22C55E]">Open</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-right space-x-1.5">
                    {!r.blocked && (
                      <button
                        type="button"
                        onClick={() => toggleRoadLane(r.id)}
                        className="px-2 py-1 text-[11px] rounded border border-[#263344] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
                      >
                        {r.lanesAvailable < r.lanesTotal ? 'Open Lane' : 'Close Lane'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleRoadBlock(r.id)}
                      className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
                        r.blocked
                          ? 'bg-[#22C55E] hover:bg-green-400 text-[#0B1018]'
                          : 'bg-[#EF4444] hover:bg-red-500 text-white'
                      }`}
                    >
                      {r.blocked ? 'Reopen' : 'Block Road'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
