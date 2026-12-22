import React from 'react';
import {
  Bell,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Settings,
  UserCheck,
} from 'lucide-react';
import { useCity } from '../store/cityStore';
import { CITY_PRESETS } from '../data/cityPresets';
import { formatSimTime } from '../utils/rng';
import { getRiskLabel } from '../engines/riskEngine';
import { PlacesSearchInput } from './PlacesSearchInput';

interface TopBarProps {
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export function TopBar({ isFullscreen, onToggleFullscreen }: TopBarProps) {
  const {
    state,
    alerts,
    setCity,
    setActiveSection,
    focusJunction,
    focusZone,
    alertCentreOpen,
    setAlertCentreOpen,
    rightDrawerOpen,
    setRightDrawerOpen,
    activeSection,
  } = useCity();

  const criticalJunctions = Object.values(state.intersections).filter(
    (j) => j.risk?.alertLevel === 'critical'
  );
  const activeAlertCount = alerts.filter(
    (a) => a.status !== 'resolved' && a.status !== 'acknowledged'
  ).length;

  const overallLevel =
    criticalJunctions.length > 0
      ? 'critical'
      : state.metrics.overallRiskScore >= state.config.riskThresholds.high
        ? 'high'
        : state.metrics.overallRiskScore >= state.config.riskThresholds.warning
          ? 'warning'
          : 'normal';

  const healthColor =
    overallLevel === 'critical'
      ? 'text-[#EF4444]'
      : overallLevel === 'high'
        ? 'text-orange-400'
        : overallLevel === 'warning'
          ? 'text-[#F59E0B]'
          : 'text-[#22C55E]';

  const hasBrowserMapsKey = Boolean(
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY &&
      String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY).trim().length > 0
  );

  const connectivityLabel = hasBrowserMapsKey
    ? state.lastApiStatus.routesApiConfigured
      ? 'MAPS LIVE · SIM DATA'
      : 'MAPS READY · SIM'
    : 'SCHEMATIC · SIM';

  return (
    <header className="h-14 shrink-0 bg-[#111925] border-b border-[#263344] px-3 sm:px-4 flex items-center justify-between gap-3">
      {/* Left: Brand + City selector + Global search */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => {
            setActiveSection('overview');
            focusJunction(null);
            focusZone(null);
          }}
          className="flex flex-col leading-none text-left shrink-0 cursor-pointer group"
        >
          <span className="text-sm font-bold tracking-tight text-[#F1F5F9] group-hover:text-[#38BDF8] transition-colors">
            NagarSetu
          </span>
          <span className="hidden sm:inline text-[9px] font-mono uppercase tracking-widest text-[#94A3B8]">
            Command Centre
          </span>
        </button>

        <span className="h-5 w-px bg-[#263344] shrink-0" aria-hidden="true" />

        <label className="sr-only" htmlFor="city-selector">
          Selected city
        </label>
        <select
          id="city-selector"
          value={state.config.cityId}
          onChange={(e) => setCity(e.target.value as 'visakhapatnam' | 'vizianagaram' | 'vijayawada')}
          className="h-8 bg-[#0B1018] text-xs font-medium text-[#F1F5F9] border border-[#263344] rounded px-2 focus:outline-none focus:border-[#38BDF8] shrink-0"
        >
          {CITY_PRESETS.map((city) => (
            <option key={city.id} value={city.id}>
              {city.name}, AP
            </option>
          ))}
        </select>

        <div className="hidden sm:block">
          <PlacesSearchInput />
        </div>
      </div>

      {/* Right: Connectivity/Status + Clock + Alert Centre + Drawer + Settings + Operator */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="hidden xl:flex items-center gap-2 text-[11px] text-[#94A3B8] whitespace-nowrap pr-1">
          <span className="font-mono text-[#38BDF8]">{connectivityLabel}</span>
          <span aria-hidden="true">·</span>
          <span className={`font-medium ${healthColor}`}>{getRiskLabel(overallLevel)}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-[#F1F5F9]">{formatSimTime(state.simTimeSec)}</span>
        </div>

        <button
          type="button"
          onClick={() => setAlertCentreOpen(!alertCentreOpen)}
          aria-label="Open Alert Centre"
          className={`flex items-center gap-1.5 px-2.5 h-8 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            criticalJunctions.length > 0
              ? 'border-[#EF4444]/60 bg-red-950/50 text-red-200 hover:bg-red-900/60'
              : activeAlertCount > 0
                ? 'border-[#F59E0B]/50 bg-amber-950/40 text-amber-200 hover:bg-amber-900/50'
                : 'border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40]'
          }`}
        >
          <Bell className="w-3.5 h-3.5" />
          <span className="tabular-nums font-mono">{activeAlertCount}</span>
          <span className="hidden sm:inline">Alerts</span>
        </button>

        {activeSection === 'overview' && !isFullscreen && (
          <button
            type="button"
            onClick={() => setRightDrawerOpen(!rightDrawerOpen)}
            title={rightDrawerOpen ? 'Hide contextual panel' : 'Show contextual panel'}
            aria-label={rightDrawerOpen ? 'Hide contextual panel' : 'Show contextual panel'}
            className="hidden xl:inline-flex items-center justify-center w-8 h-8 rounded border border-[#263344] bg-[#182332] hover:bg-[#1e2d40] text-[#F1F5F9] transition-colors shrink-0 cursor-pointer"
          >
            {rightDrawerOpen ? (
              <PanelRightClose className="w-3.5 h-3.5" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveSection('settings')}
          title="Settings"
          aria-label="Open Settings"
          className="w-8 h-8 flex items-center justify-center rounded border border-[#263344] bg-[#182332] hover:bg-[#1e2d40] text-[#F1F5F9] transition-colors shrink-0 cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleFullscreen}
          title={isFullscreen ? 'Exit fullscreen map' : 'Fullscreen map'}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen map'}
          className="hidden md:inline-flex items-center justify-center w-8 h-8 rounded border border-[#263344] bg-[#182332] hover:bg-[#1e2d40] text-[#F1F5F9] transition-colors shrink-0 cursor-pointer"
        >
          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>

        <div
          className="hidden lg:flex items-center gap-1.5 pl-2 border-l border-[#263344] text-[11px] text-[#94A3B8] shrink-0"
          title="Active operator role (prototype)"
        >
          <div className="w-7 h-7 rounded-full bg-[#182332] border border-[#263344] flex items-center justify-center text-[#38BDF8]">
            <UserCheck className="w-3.5 h-3.5" />
          </div>
          <span className="leading-tight">
            <span className="block text-[#F1F5F9] font-medium">Duty Op</span>
            <span className="block text-[9px] font-mono text-[#94A3B8]">IGNITE-26</span>
          </span>
        </div>
      </div>
    </header>
  );
}
