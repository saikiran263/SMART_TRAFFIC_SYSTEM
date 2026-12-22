import React from 'react';
import type { Intersection } from '../types/city';

export function IntersectionDiagram({ intersection }: { intersection: Intersection }) {
  const sig = intersection.signal;
  const p = sig.currentPhase;

  const nsColor = p === 'NS_GREEN' ? '#10b981' : p === 'NS_YELLOW' ? '#f59e0b' : '#ef4444';
  const ewColor = p === 'EW_GREEN' ? '#10b981' : p === 'EW_YELLOW' ? '#f59e0b' : '#ef4444';
  const pedWalk = p === 'PEDESTRIAN';

  return (
    <div className="rounded border border-[#263344] bg-[#0a1222] p-3 space-y-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-mono text-teal-300">{p}</span>
        <span className="font-mono tabular-nums text-[#F1F5F9]">
          {Math.ceil(sig.phaseRemainingSec)}s remaining
        </span>
      </div>

      <svg viewBox="0 0 240 200" className="w-full h-44" role="img" aria-label={`Four-way signal diagram for ${intersection.name}`}>
        {/* Road cross */}
        <rect x="92" y="0" width="56" height="200" fill="#18253d" />
        <rect x="0" y="72" width="240" height="56" fill="#18253d" />
        {/* Center lane lines */}
        <line x1="120" y1="0" x2="120" y2="70" stroke="#3b537e" strokeDasharray="5 5" strokeWidth="1.5" />
        <line x1="120" y1="130" x2="120" y2="200" stroke="#3b537e" strokeDasharray="5 5" strokeWidth="1.5" />
        <line x1="0" y1="100" x2="90" y2="100" stroke="#3b537e" strokeDasharray="5 5" strokeWidth="1.5" />
        <line x1="150" y1="100" x2="240" y2="100" stroke="#3b537e" strokeDasharray="5 5" strokeWidth="1.5" />

        {/* Crosswalks when pedestrian active */}
        {pedWalk && (
          <g stroke="#38bdf8" strokeWidth="3" strokeDasharray="4 4">
            <line x1="94" y1="70" x2="146" y2="70" />
            <line x1="94" y1="130" x2="146" y2="130" />
            <line x1="90" y1="74" x2="90" y2="126" />
            <line x1="150" y1="74" x2="150" y2="126" />
          </g>
        )}

        {/* Signal heads */}
        <circle cx="120" cy="64" r="6" fill={nsColor} />
        <circle cx="120" cy="136" r="6" fill={nsColor} />
        <circle cx="84" cy="100" r="6" fill={ewColor} />
        <circle cx="156" cy="100" r="6" fill={ewColor} />

        {/* Queue counts by direction */}
        <text x="120" y="22" textAnchor="middle" fill="#F1F5F9" fontSize="11" fontFamily="IBM Plex Mono, monospace">
          N: {sig.approaches.N.queueLength}
        </text>
        <text x="120" y="186" textAnchor="middle" fill="#F1F5F9" fontSize="11" fontFamily="IBM Plex Mono, monospace">
          S: {sig.approaches.S.queueLength}
        </text>
        <text x="34" y="104" textAnchor="middle" fill="#F1F5F9" fontSize="11" fontFamily="IBM Plex Mono, monospace">
          W: {sig.approaches.W.queueLength}
        </text>
        <text x="206" y="104" textAnchor="middle" fill="#F1F5F9" fontSize="11" fontFamily="IBM Plex Mono, monospace">
          E: {sig.approaches.E.queueLength}
        </text>

        {/* Center label */}
        <text
          x="120"
          y="103"
          textAnchor="middle"
          fill={pedWalk ? '#7dd3fc' : '#94A3B8'}
          fontSize="8.5"
          fontWeight="600"
        >
          {pedWalk ? 'WALK' : `${Math.ceil(sig.phaseRemainingSec)}s`}
        </text>
      </svg>

      {/* Directional pressures */}
      <div className="grid grid-cols-2 gap-2 text-[10px]">
        <div className="space-y-1">
          <div className="flex justify-between text-[#94A3B8]">
            <span>NS Pressure</span>
            <span className="font-mono text-[#F1F5F9]">{sig.nsPressure.toFixed(2)}</span>
          </div>
          <div className="h-1.5 rounded bg-[#18253d] overflow-hidden">
            <div className="h-full bg-teal-400" style={{ width: `${Math.min(100, sig.nsPressure * 100)}%` }} />
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-[#94A3B8]">
            <span>EW Pressure</span>
            <span className="font-mono text-[#F1F5F9]">{sig.ewPressure.toFixed(2)}</span>
          </div>
          <div className="h-1.5 rounded bg-[#18253d] overflow-hidden">
            <div className="h-full bg-sky-400" style={{ width: `${Math.min(100, sig.ewPressure * 100)}%` }} />
          </div>
        </div>
      </div>

      {sig.priorityRequests.length > 0 && (
        <div className="px-2 py-1 rounded bg-blue-950/60 border border-blue-500/40 text-[10px] text-blue-200">
          Priority: {sig.priorityRequests[0].resourceId} ({sig.priorityRequests[0].requestedDir}) —{' '}
          {sig.priorityRequests[0].reason}
        </div>
      )}
    </div>
  );
}
