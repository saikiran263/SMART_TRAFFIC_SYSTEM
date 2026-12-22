import React, { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { AlertTriangle, X } from 'lucide-react';
import { CityProvider, useCity } from './store/cityStore';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { CityMap } from './components/CityMap';
import { RightPanel } from './components/RightPanel';
import { EventTimeline } from './components/EventTimeline';
import { BottomDock } from './components/BottomDock';
import { AlertCentreDrawer } from './components/AlertCentreDrawer';
import { DecisionModal } from './components/DecisionModal';
import { TransitPage } from './pages/TransitPage';
import { EmergencyPage } from './pages/EmergencyPage';
import { TrafficPage } from './pages/TrafficPage';
import { ScenarioLabPage } from './pages/ScenarioLabPage';
import { ImpactAnalyticsPage } from './pages/ImpactAnalyticsPage';
import { DecisionHistoryPage } from './pages/DecisionHistoryPage';
import { SettingsPage } from './pages/SettingsPage';
import type { NavSection } from './types/city';

const MOBILE_NAV: Array<{ id: NavSection; label: string }> = [
  { id: 'overview', label: 'Map' },
  { id: 'transit', label: 'Transit' },
  { id: 'emergency', label: 'Emergency' },
  { id: 'traffic', label: 'Traffic' },
  { id: 'scenarios', label: 'Scenarios' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'decisions', label: 'History' },
  { id: 'settings', label: 'Settings' },
];

function CommandCentreShell() {
  const {
    activeSection,
    setActiveSection,
    lastToast,
    dismissToast,
    rightDrawerOpen,
    timelineOpen,
  } = useCity();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const toggleFullscreen = () => {
    setIsFullscreen((prev) => !prev);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0B1018] text-[#F1F5F9] overflow-hidden">
      {/* Case A Demo Key Sticky Quota Banner */}
      {quotaExceeded && (
        <div
          role="alert"
          className="shrink-0 bg-[#F59E0B] text-[#0B1018] px-4 py-1.5 text-xs font-medium flex items-center justify-between gap-3 z-50"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="truncate">
              Google Maps Platform demo quota reached — NagarSetu switched to schematic fallback mode.{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold"
              >
                Learn how to resolve quota limits
              </a>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setQuotaExceeded(false)}
            aria-label="Dismiss quota banner"
            className="p-0.5 hover:bg-black/10 rounded cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <TopBar isFullscreen={isFullscreen} onToggleFullscreen={toggleFullscreen} />

      {/* Mobile section navigation strip */}
      <nav
        aria-label="Mobile section navigation"
        className="md:hidden shrink-0 flex items-center gap-1 overflow-x-auto px-2 py-1.5 bg-[#111925] border-b border-[#263344]"
      >
        {MOBILE_NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveSection(item.id)}
            className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
              activeSection === item.id
                ? 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40'
                : 'text-[#94A3B8]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* Main Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {!isFullscreen && <Sidebar />}

        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {activeSection === 'overview' && (
            <>
              <div className="flex-1 flex flex-col xl:flex-row min-h-0 overflow-hidden">
                <CityMap />
                {!isFullscreen && rightDrawerOpen && <RightPanel />}
              </div>
              {!isFullscreen && timelineOpen && <EventTimeline />}
            </>
          )}
          {activeSection === 'transit' && <TransitPage />}
          {activeSection === 'emergency' && <EmergencyPage />}
          {activeSection === 'traffic' && <TrafficPage />}
          {activeSection === 'scenarios' && <ScenarioLabPage />}
          {activeSection === 'analytics' && <ImpactAnalyticsPage />}
          {activeSection === 'decisions' && <DecisionHistoryPage />}
          {activeSection === 'settings' && <SettingsPage />}
        </main>
      </div>

      {/* Compact Bottom Simulation Control Dock */}
      {!isFullscreen && <BottomDock />}

      {/* Unified Alert Centre Drawer */}
      <AlertCentreDrawer />

      {/* Transient feedback banner */}
      {lastToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 max-w-md px-3.5 py-2 rounded border text-xs flex items-center gap-2.5 shadow-xl ${
            lastToast.type === 'error'
              ? 'bg-red-950/95 border-[#EF4444]/60 text-red-100'
              : lastToast.type === 'success'
                ? 'bg-emerald-950/95 border-[#22C55E]/60 text-emerald-100'
                : 'bg-[#182332]/95 border-[#38BDF8]/50 text-[#F1F5F9]'
          }`}
        >
          <span className="leading-snug">{lastToast.message}</span>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="text-current opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <DecisionModal />
    </div>
  );
}

export default function App() {
  const mapsApiKey = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim();

  if (mapsApiKey.length > 0) {
    return (
      <APIProvider apiKey={mapsApiKey} language="en" region="IN">
        <CityProvider>
          <CommandCentreShell />
        </CityProvider>
      </APIProvider>
    );
  }

  return (
    <CityProvider>
      <CommandCentreShell />
    </CityProvider>
  );
}
