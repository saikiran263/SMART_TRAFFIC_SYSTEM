import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Bus,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  History,
  Map as MapIcon,
  Settings,
  Siren,
  TrafficCone,
} from 'lucide-react';
import { useCity } from '../store/cityStore';
import type { NavSection } from '../types/city';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Command Centre', icon: MapIcon },
  { id: 'transit', label: 'Transit Intelligence', icon: Bus },
  { id: 'emergency', label: 'Emergency Intelligence', icon: Siren },
  { id: 'traffic', label: 'Traffic Intelligence', icon: TrafficCone },
  { id: 'scenarios', label: 'Scenario Lab', icon: FlaskConical },
  { id: 'analytics', label: 'Impact Analytics', icon: BarChart3 },
  { id: 'decisions', label: 'Decision History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar() {
  const { state, activeSection, setActiveSection } = useCity();
  const [collapsed, setCollapsed] = useState(false);

  const openIncidents = Object.values(state.incidents).filter((i) => i.status !== 'resolved').length;
  const overcrowdedStops = Object.values(state.busStops).filter((s) => s.overcrowded).length;
  const pendingDecisions = state.decisions.filter((d) => d.status === 'pending_approval').length;

  const badgeCount = (id: NavSection): number | null => {
    if (id === 'emergency' && openIncidents > 0) return openIncidents;
    if (id === 'transit' && overcrowdedStops > 0) return overcrowdedStops;
    if (id === 'decisions' && pendingDecisions > 0) return pendingDecisions;
    return null;
  };

  return (
    <aside
      className={`shrink-0 hidden md:flex flex-col bg-[#111925] border-r border-[#263344] justify-between transition-[width] duration-150 ${
        collapsed ? 'w-14' : 'w-56'
      }`}
    >
      <div className="flex flex-col min-h-0">
        <nav aria-label="Primary sections" className="p-2 flex flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const count = badgeCount(item.id);
            return (
              <button
                key={item.id}
                type="button"
                title={collapsed ? item.label : undefined}
                onClick={() => setActiveSection(item.id)}
                className={`relative w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded text-left text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/40'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#182332] border border-transparent'
                } ${collapsed ? 'justify-center px-0' : ''}`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {count !== null && !collapsed && (
                  <span
                    className={`font-mono text-[10px] tabular-nums shrink-0 ${
                      item.id === 'emergency' ? 'text-[#EF4444]' : 'text-[#F59E0B]'
                    }`}
                  >
                    {count}
                  </span>
                )}
                {count !== null && collapsed && (
                  <span
                    className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${
                      item.id === 'emergency' ? 'bg-[#EF4444]' : 'bg-[#F59E0B]'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-2 border-t border-[#263344] space-y-2">
        {!collapsed && (
          <div className="px-1.5 space-y-1 text-[11px] text-[#94A3B8]">
            <div className="flex items-center justify-between">
              <span>Strategy</span>
              <span className="text-[#F1F5F9] font-medium">
                {state.config.strategyMode === 'integrated'
                  ? 'Integrated'
                  : state.config.strategyMode === 'independent'
                    ? 'Independent'
                    : 'Fixed Base'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Avg Risk</span>
              <span className="font-mono tabular-nums text-[#F1F5F9]">
                {state.metrics.overallRiskScore}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Hubs</span>
              <span className="font-mono tabular-nums text-[#F1F5F9]">
                {Object.keys(state.intersections).length}
              </span>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="w-full h-7 flex items-center justify-center gap-1.5 rounded border border-[#263344] bg-[#182332] hover:bg-[#1e2d40] text-[#94A3B8] hover:text-[#F1F5F9] text-[11px] transition-colors cursor-pointer"
        >
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5" />
          ) : (
            <>
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Collapse</span>
            </>
          )}
        </button>

        {!collapsed && (
          <div className="flex items-center gap-1.5 px-1 text-[10px] text-[#64748B] leading-snug">
            <Activity className="w-3 h-3 shrink-0" />
            <span>Prototype decision-support · not live dispatch</span>
          </div>
        )}
      </div>
    </aside>
  );
}
