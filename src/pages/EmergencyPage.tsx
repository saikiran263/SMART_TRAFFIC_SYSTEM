import React, { useState } from 'react';
import { Check, HelpCircle, MapPin, Plus, RefreshCw, Route as RouteIcon, ShieldAlert } from 'lucide-react';
import { useCity } from '../store/cityStore';
import type { EmergencyResourceType, IncidentType, ZoneId } from '../types/city';

export function EmergencyPage() {
  const {
    state,
    reportIncident,
    updateIncidentSeverity,
    toggleResourceAvailability,
    recomputeEmergencyAllocation,
    resolveIncident,
    handleApproveDecision,
    handleRejectDecision,
    setDecisionModalId,
    updateConfig,
    focusJunction,
    setReportIncidentMode,
    setActiveSection,
  } = useCity();

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [incType, setIncType] = useState<IncidentType>('road_accident');
  const [nodeId, setNodeId] = useState('I_C1');
  const [severity, setSeverity] = useState(4);
  const [escalation, setEscalation] = useState(0.75);
  const [peopleAffected, setPeopleAffected] = useState(3);
  const [reqCapacity, setReqCapacity] = useState(1);
  const [formError, setFormError] = useState<string | null>(null);

  const intersections = Object.values(state.intersections);
  const openIncidents = Object.values(state.incidents)
    .filter((i) => i.status !== 'resolved')
    .sort((a, b) => b.urgency.weightedScore - a.urgency.weightedScore);
  const unservedIncidents = openIncidents.filter(
    (i) => i.assignedResourceIds.length === 0 && i.unservedReason
  );
  const routedIncidents = openIncidents.filter((i) => i.plannedRoute);
  const resources = Object.values(state.resources);
  const pendingEmergencyDecisions = state.decisions.filter(
    (d) =>
      (d.actionType === 'emergency_dispatch' || d.actionType === 'incident_escalation') &&
      (d.status === 'pending_approval' || d.status === 'recommended')
  );

  const handleSubmitIncident = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('Enter an incident description.');
      return;
    }
    const targetNode = state.nodes[nodeId];
    reportIncident({
      title: title.trim(),
      type: incType,
      nodeId,
      zoneId: (targetNode?.zoneId ?? 'east') as ZoneId,
      severity,
      escalationRisk: escalation,
      peopleAffected,
      requiredResourceType: 'ambulance' as EmergencyResourceType,
      requiredCapacity: reqCapacity,
    });
    setTitle('');
    setFormError(null);
    setShowForm(false);
  };

  return (
    <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#0B1018]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#263344] pb-4">
        <div>
          <h1 className="text-lg font-semibold text-[#F1F5F9]">Emergency Intelligence</h1>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            PS 5 · Prototype operational prioritization model (not clinically validated medical triage) · Human approval required before dispatch
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setReportIncidentMode(true);
              setActiveSection('overview');
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#EF4444]/50 bg-red-950/35 text-red-200 hover:bg-red-900/50 cursor-pointer"
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>Report on Map</span>
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-[#EF4444] hover:bg-red-500 text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Report Incident</span>
          </button>
          <button
            type="button"
            onClick={recomputeEmergencyAllocation}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Recompute Plan</span>
          </button>
        </div>
      </div>

      {/* Report New Incident Form */}
      {showForm && (
        <form onSubmit={handleSubmitIncident} className="p-4 rounded border border-[#EF4444]/40 bg-[#182332] space-y-3">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Report New Emergency Incident</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="sm:col-span-2 space-y-1">
              <span className="text-[#94A3B8]">Incident Title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Multi-vehicle collision at NAD Junction"
                className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 text-[#F1F5F9]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Type</span>
              <select
                value={incType}
                onChange={(e) => setIncType(e.target.value as IncidentType)}
                className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 text-[#F1F5F9]"
              >
                <option value="road_accident">Road accident</option>
                <option value="medical_emergency">Medical emergency</option>
                <option value="fire_emergency">Fire emergency</option>
                <option value="road_obstruction">Road obstruction</option>
                <option value="infrastructure_disruption">Infrastructure disruption</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Junction Hub</span>
              <select
                value={nodeId}
                onChange={(e) => setNodeId(e.target.value)}
                className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 text-[#F1F5F9]"
              >
                {intersections.map((inter) => (
                  <option key={inter.id} value={inter.id}>
                    {inter.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Severity (1–5): {severity}</span>
              <input
                type="range"
                min="1"
                max="5"
                value={severity}
                onChange={(e) => setSeverity(Number(e.target.value))}
                className="w-full accent-[#EF4444]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Escalation Risk: {Math.round(escalation * 100)}%</span>
              <input
                type="range"
                min="0.1"
                max="1.0"
                step="0.05"
                value={escalation}
                onChange={(e) => setEscalation(Number(e.target.value))}
                className="w-full accent-[#EF4444]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">People Affected</span>
              <input
                type="number"
                min="1"
                max="100"
                value={peopleAffected}
                onChange={(e) => setPeopleAffected(Math.max(1, Number(e.target.value)))}
                className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 text-[#F1F5F9]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#94A3B8]">Required Capacity</span>
              <input
                type="number"
                min="1"
                max="2"
                value={reqCapacity}
                onChange={(e) => setReqCapacity(Math.max(1, Math.min(2, Number(e.target.value))))}
                className="w-full bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 text-[#F1F5F9]"
              />
            </label>
          </div>
          {formError && <div className="text-xs text-red-300">{formError}</div>}
          <div className="flex gap-2">
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-semibold rounded bg-[#EF4444] hover:bg-red-500 text-white cursor-pointer"
            >
              Submit Incident
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-1.5 text-xs rounded border border-[#263344] text-[#F1F5F9] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Active Incidents', value: String(openIncidents.length) },
          { label: 'Unassigned Incidents', value: String(state.metrics.unassignedIncidents) },
          { label: 'Critical Served', value: String(state.metrics.criticalIncidentsServed) },
          { label: 'Avg Est. Response', value: `${state.metrics.avgEstimatedResponseMin} min` },
          { label: 'Resource Utilization', value: `${state.metrics.emergencyResourceUtilization}%` },
        ].map((kpi) => (
          <div key={kpi.label} className="p-3 rounded border border-[#263344] bg-[#111925]">
            <div className="text-[11px] text-[#94A3B8]">{kpi.label}</div>
            <div className="text-base font-mono font-semibold tabular-nums text-[#F1F5F9] mt-0.5">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Adjustable Urgency Weights */}
      <div className="p-4 rounded border border-[#263344] bg-[#111925] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-[#F1F5F9]">
            Explainable Urgency Weights (Prototype Operational Prioritization)
          </h2>
          <span className="text-[11px] text-[#94A3B8] font-mono">
            Auto-normalized across all 4 bounded factors
          </span>
        </div>
        <div className="grid sm:grid-cols-4 gap-3 text-xs">
          {(
            [
              { key: 'severity', label: 'Severity' },
              { key: 'escalationRisk', label: 'Escalation Risk' },
              { key: 'peopleAffected', label: 'People Affected' },
              { key: 'waitingFactor', label: 'Waiting Factor' },
            ] as const
          ).map((f) => (
            <label key={f.key} className="space-y-1">
              <div className="flex justify-between text-[#F1F5F9]">
                <span>{f.label}</span>
                <span className="font-mono text-[#38BDF8] tabular-nums">
                  {state.config.urgencyWeights[f.key].toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={state.config.urgencyWeights[f.key]}
                onChange={(e) =>
                  updateConfig({
                    urgencyWeights: {
                      ...state.config.urgencyWeights,
                      [f.key]: Number(e.target.value),
                    },
                  })
                }
                className="w-full accent-[#38BDF8]"
              />
            </label>
          ))}
        </div>
      </div>

      {/* Route Comparison Panel (V2) */}
      {routedIncidents.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F1F5F9]">
            <RouteIcon className="w-4 h-4 text-[#38BDF8]" />
            <span>Route Comparison — Recommended vs Alternatives</span>
          </div>
          <div className="grid md:grid-cols-2 gap-3">
            {routedIncidents.slice(0, 4).map((inc) => {
              const options = [
                ...(inc.plannedRoute ? [{ ...inc.plannedRoute, recommended: true }] : []),
                ...(inc.alternativeRoutes ?? []).map((r) => ({ ...r, recommended: false })),
              ];
              return (
                <div key={inc.id} className="p-3.5 rounded border border-[#263344] bg-[#111925] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F1F5F9] truncate">
                      {inc.id}: {inc.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        focusJunction(inc.nodeId);
                        setActiveSection('overview');
                      }}
                      className="text-[10px] text-[#38BDF8] hover:underline shrink-0 cursor-pointer"
                    >
                      Show Corridor
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {options.map((rt) => (
                      <div
                        key={rt.id}
                        className={`p-2 rounded border text-[11px] flex items-start justify-between gap-3 ${
                          rt.recommended
                            ? 'border-[#3B82F6]/50 bg-blue-950/25'
                            : 'border-[#263344] bg-[#0B1018]/70'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[#F1F5F9] flex items-center gap-1.5">
                            <span>{rt.label}</span>
                            {rt.recommended && (
                              <span className="text-[9px] font-mono uppercase px-1 rounded bg-[#3B82F6] text-white">
                                Best
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-[#94A3B8] truncate">
                            {rt.signalizedIntersections.length} signals ·{' '}
                            {rt.blockedRoadsAvoided.length > 0
                              ? `Avoids ${rt.blockedRoadsAvoided.length} closure(s)`
                              : 'All segments open'}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className={rt.recommended ? 'text-[#38BDF8] font-semibold' : 'text-[#F1F5F9]'}>
                            {rt.travelTimeMin} min
                          </div>
                          <div className="text-[10px] text-[#94A3B8]">
                            {rt.distanceKm} km · {Math.round(rt.congestionScore * 100)}%
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Plan Diff Banner */}
      {state.activePlanDiff.length > 0 && (
        <div className="p-3 rounded border border-[#F59E0B]/40 bg-amber-950/25 text-xs space-y-1">
          <div className="font-semibold text-[#F59E0B]">Revised Plan Differences (Latest Recomputation)</div>
          <ul className="space-y-0.5 font-mono text-[11px] text-amber-100">
            {state.activePlanDiff.map((diff, i) => (
              <li key={i}>{diff}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Unserved Incidents Alert */}
      {unservedIncidents.length > 0 && (
        <div className="p-3.5 rounded border border-[#EF4444]/50 bg-red-950/35 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-red-200">
            <ShieldAlert className="w-4 h-4 text-[#EF4444]" />
            <span>Unserved Incidents Requiring Attention ({unservedIncidents.length})</span>
          </div>
          {unservedIncidents.map((inc) => (
            <div key={inc.id} className="text-xs text-red-100/90 flex flex-wrap justify-between gap-2">
              <span>
                <strong>{inc.id}</strong> ({inc.title}, urgency {inc.urgency.weightedScore}): {inc.unservedReason}
              </span>
              <button
                type="button"
                onClick={() => {
                  focusJunction(inc.nodeId);
                  setActiveSection('overview');
                }}
                className="text-[#38BDF8] underline cursor-pointer"
              >
                Focus Junction
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Pending Approvals */}
      {pendingEmergencyDecisions.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">
            Pending Dispatch Approvals ({pendingEmergencyDecisions.length})
          </h2>
          <div className="grid md:grid-cols-2 gap-3">
            {pendingEmergencyDecisions.map((d) => (
              <div key={d.id} className="p-3.5 rounded border border-[#3B82F6]/40 bg-[#182332] space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F1F5F9]">{d.recommendedAction}</span>
                  <span className="font-mono text-[10px] text-[#38BDF8] uppercase">{d.zoneId}</span>
                </div>
                <p className="text-[11px] text-[#94A3B8] leading-relaxed">{d.reasoning}</p>
                <div className="flex flex-wrap gap-2">
                  {d.requiresApproval && (
                    <button
                      type="button"
                      onClick={() => handleApproveDecision(d.id)}
                      className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded bg-[#22C55E] hover:bg-green-400 text-[#0B1018] cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approve Dispatch</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDecisionModalId(d.id)}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-[#263344] bg-[#111925] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>Why This Decision</span>
                  </button>
                  {d.requiresApproval && (
                    <button
                      type="button"
                      onClick={() => handleRejectDecision(d.id)}
                      className="px-2.5 py-1 text-xs text-[#94A3B8] hover:text-[#EF4444] cursor-pointer"
                    >
                      Reject
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Incident Priority Queue Table */}
      <div className="rounded border border-[#263344] bg-[#111925] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#263344] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Incident Priority Ranking</h2>
          <span className="text-[11px] text-[#94A3B8]">Sorted descending by weighted urgency</span>
        </div>
        {openIncidents.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#94A3B8]">
            No active incidents. Click <strong>Report Incident</strong>, <strong>Report on Map</strong>, or load Scenario C / H from Scenario Lab.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#0B1018] text-[#94A3B8] text-left">
                <tr>
                  <th className="px-4 py-2 font-medium">Incident</th>
                  <th className="px-4 py-2 font-medium">Junction</th>
                  <th className="px-4 py-2 font-medium text-right">Severity</th>
                  <th className="px-4 py-2 font-medium text-right">Urgency</th>
                  <th className="px-4 py-2 font-medium">Factor Split (S/E/P/W)</th>
                  <th className="px-4 py-2 font-medium">Assigned</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#182332]">
                {openIncidents.map((inc) => (
                  <tr key={inc.id} className="hover:bg-[#182332]">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[#F1F5F9]">{inc.id}: {inc.title}</div>
                      <div className="text-[11px] text-[#94A3B8] capitalize">
                        {inc.type.replace('_', ' ')} · {inc.peopleAffected} pax
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-[#F1F5F9]">
                      {state.intersections[inc.nodeId]?.name.replace(' Junction', '') ?? inc.zoneId}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <select
                        value={inc.severity}
                        onChange={(e) => updateIncidentSeverity(inc.id, Number(e.target.value))}
                        aria-label={`Severity for ${inc.id}`}
                        className="bg-[#0B1018] border border-[#263344] rounded px-1.5 py-0.5 text-xs font-mono text-[#F1F5F9]"
                      >
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>{n}/5</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#EF4444] tabular-nums">
                      {inc.urgency.weightedScore}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-[#94A3B8] tabular-nums">
                      {Math.round(inc.urgency.severityFactor * 100)}/{Math.round(inc.urgency.escalationFactor * 100)}/
                      {Math.round(inc.urgency.peopleAffectedFactor * 100)}/{Math.round(inc.urgency.waitingFactor * 100)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#38BDF8]">
                      {inc.assignedResourceIds.length > 0 ? inc.assignedResourceIds.join(', ') : 'Unassigned'}
                    </td>
                    <td className="px-4 py-2.5 capitalize text-[#F1F5F9]">
                      {inc.status.replace('_', ' ')}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => resolveIncident(inc.id)}
                        className="px-2.5 py-1 text-[11px] font-medium rounded bg-[#22C55E] hover:bg-green-400 text-[#0B1018] cursor-pointer"
                      >
                        Resolve
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Resource Fleet Table */}
      <div className="rounded border border-[#263344] bg-[#111925] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#263344]">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Emergency Resource Pool ({resources.length} units)</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#0B1018] text-[#94A3B8] text-left">
              <tr>
                <th className="px-4 py-2 font-medium">Unit</th>
                <th className="px-4 py-2 font-medium">Home Hub</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium text-right">Capacity</th>
                <th className="px-4 py-2 font-medium">Assignment</th>
                <th className="px-4 py-2 font-medium text-right">ETA</th>
                <th className="px-4 py-2 font-medium text-right">Availability</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#182332]">
              {resources.map((res) => (
                <tr key={res.id} className="hover:bg-[#182332]">
                  <td className="px-4 py-2.5 font-medium text-[#F1F5F9]">
                    {res.callsign} ({res.id})
                  </td>
                  <td className="px-4 py-2.5 text-[#94A3B8]">
                    {state.hospitals[res.homeNodeId]?.name ??
                      state.intersections[res.homeNodeId]?.name.replace(' Junction', '') ??
                      res.zoneId}
                  </td>
                  <td className="px-4 py-2.5 capitalize text-[#F1F5F9]">
                    {res.status.replace('_', ' ')}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F1F5F9]">
                    {res.capacity}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[#38BDF8]">
                    {res.assignedIncidentId ?? '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#22C55E]">
                    {res.etaMin !== undefined ? `${res.etaMin}m` : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleResourceAvailability(res.id)}
                      className="px-2.5 py-1 text-[11px] rounded border border-[#263344] hover:bg-[#1e2d40] text-[#F1F5F9] cursor-pointer"
                    >
                      {res.available ? 'Mark Offline' : 'Restore'}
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
