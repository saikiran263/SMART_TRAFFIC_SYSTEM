import React, { useMemo, useState } from 'react';
import { Bell, CheckCheck, MapPin, ShieldAlert, X } from 'lucide-react';
import { useCity } from '../store/cityStore';
import type { AlertLevel, AlertRecord } from '../types/city';

const CATEGORY_OPTIONS: Array<{ id: AlertRecord['category'] | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'emergency', label: 'Emergency' },
  { id: 'traffic', label: 'Traffic' },
  { id: 'transit', label: 'Transit' },
  { id: 'resource', label: 'Resource' },
  { id: 'road', label: 'Road' },
  { id: 'system', label: 'System' },
];

const SEVERITY_STYLE: Record<AlertLevel, string> = {
  critical: 'border-red-500/50 bg-red-950/30 text-red-200',
  high: 'border-orange-500/40 bg-orange-950/25 text-orange-200',
  warning: 'border-amber-500/40 bg-amber-950/20 text-amber-200',
  normal: 'border-[#263344] bg-[#182332] text-[#F1F5F9]',
};

const STATUS_TEXT: Record<AlertRecord['status'], string> = {
  new: 'New',
  acknowledged: 'Acknowledged',
  action_pending: 'Action Pending',
  response_underway: 'Response Underway',
  resolved: 'Resolved',
};

export function AlertCentreDrawer() {
  const {
    state,
    alerts,
    alertCentreOpen,
    setAlertCentreOpen,
    acknowledgeAlert,
    focusJunction,
    setSelectedAsset,
    setActiveSection,
    setRightDrawerOpen,
  } = useCity();

  const [categoryFilter, setCategoryFilter] = useState<AlertRecord['category'] | 'all'>('all');
  const [severityFilter, setSeverityFilter] = useState<AlertLevel | 'all'>('all');
  const [junctionFilter, setJunctionFilter] = useState<string>('all');

  const filteredAlerts = useMemo(() => {
    return alerts.filter((a) => {
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (severityFilter !== 'all' && a.severity !== severityFilter) return false;
      if (junctionFilter !== 'all' && a.junctionId !== junctionFilter) return false;
      return true;
    });
  }, [alerts, categoryFilter, severityFilter, junctionFilter]);

  if (!alertCentreOpen) return null;

  const junctions = Object.values(state.intersections);
  const unackedCount = alerts.filter(
    (a) => a.status !== 'acknowledged' && a.status !== 'resolved'
  ).length;

  const handleFocusAlert = (alert: AlertRecord) => {
    setActiveSection('overview');
    setRightDrawerOpen(true);
    if (alert.assetRef) {
      setSelectedAsset(alert.assetRef);
    }
    if (alert.junctionId) {
      focusJunction(alert.junctionId);
    }
    setAlertCentreOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50"
      role="dialog"
      aria-modal="true"
      aria-label="Alert Centre"
    >
      <button
        type="button"
        aria-label="Close Alert Centre backdrop"
        className="flex-1 cursor-default"
        onClick={() => setAlertCentreOpen(false)}
      />
      <aside className="w-full max-w-md h-full bg-[#111925] border-l border-[#263344] flex flex-col shadow-2xl">
        <div className="px-4 py-3 border-b border-[#263344] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#38BDF8]" />
            <div>
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Alert Centre</h2>
              <p className="text-[11px] text-[#94A3B8]">
                {unackedCount} active · {alerts.length} total tracked
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAlertCentreOpen(false)}
            aria-label="Close Alert Centre"
            className="p-1.5 rounded hover:bg-[#182332] text-[#94A3B8] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filters */}
        <div className="p-3 border-b border-[#263344] space-y-2 bg-[#0B1018]/60 shrink-0">
          <div className="flex flex-wrap gap-1">
            {CATEGORY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setCategoryFilter(opt.id)}
                className={`px-2 py-1 text-[10px] font-medium rounded border transition-colors cursor-pointer ${
                  categoryFilter === opt.id
                    ? 'border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#38BDF8]'
                    : 'border-[#263344] bg-[#111925] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as AlertLevel | 'all')}
              className="h-7 bg-[#111925] border border-[#263344] rounded px-2 text-[11px] text-[#F1F5F9]"
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="warning">Warning</option>
              <option value="normal">Normal</option>
            </select>

            <select
              aria-label="Filter by junction"
              value={junctionFilter}
              onChange={(e) => setJunctionFilter(e.target.value)}
              className="h-7 bg-[#111925] border border-[#263344] rounded px-2 text-[11px] text-[#F1F5F9]"
            >
              <option value="all">All Junctions</option>
              {junctions.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Alert list */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {filteredAlerts.length === 0 ? (
            <div className="p-4 rounded border border-[#263344] bg-[#0B1018]/60 text-xs text-[#94A3B8] text-center">
              No operational alerts match the selected filters.
            </div>
          ) : (
            filteredAlerts.map((alert) => (
              <div
                key={alert.id}
                className={`p-3 rounded border space-y-2 ${SEVERITY_STYLE[alert.severity]}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase opacity-80">
                      {alert.severity === 'critical' && <ShieldAlert className="w-3 h-3 shrink-0" />}
                      <span>{alert.category}</span>
                      <span>·</span>
                      <span>{STATUS_TEXT[alert.status]}</span>
                      <span>·</span>
                      <span>{alert.timestampLabel}</span>
                    </div>
                    <h3 className="text-xs font-semibold text-[#F1F5F9] mt-0.5 leading-snug">
                      {alert.title}
                    </h3>
                  </div>
                </div>

                <p className="text-[11px] text-[#94A3B8] leading-snug">{alert.description}</p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] text-[#94A3B8]">
                    {alert.locationLabel || 'Citywide Network'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {alert.status !== 'acknowledged' && alert.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => acknowledgeAlert(alert.id)}
                        className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium rounded border border-[#263344] bg-[#111925] text-[#F1F5F9] hover:bg-[#182332] cursor-pointer"
                      >
                        <CheckCheck className="w-3 h-3 text-[#22C55E]" />
                        <span>Ack</span>
                      </button>
                    )}
                    {(alert.junctionId || alert.assetRef) && (
                      <button
                        type="button"
                        onClick={() => handleFocusAlert(alert)}
                        className="flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded bg-[#38BDF8] hover:bg-sky-300 text-[#0B1018] cursor-pointer"
                      >
                        <MapPin className="w-3 h-3" />
                        <span>Focus</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
