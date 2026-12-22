import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useCity } from '../store/cityStore';

export function EventTimeline() {
  const { state, setSelectedAsset, focusJunction, focusZone, setTimelineOpen } = useCity();
  const [filter, setFilter] = useState<'all' | 'emergency' | 'transit' | 'traffic' | 'orchestrator'>('all');

  const events = state.timeline.filter((e) =>
    filter === 'all' ? true : e.category === filter || (filter === 'orchestrator' && e.category === 'operator')
  );

  return (
    <section
      aria-label="Event timeline"
      className="h-36 shrink-0 bg-[#111925] border-t border-[#263344] flex flex-col overflow-hidden"
    >
      <div className="h-8 px-3 border-b border-[#263344] flex items-center justify-between gap-4 shrink-0 bg-[#0B1018]/60">
        <span className="text-[11px] font-semibold text-[#F1F5F9] whitespace-nowrap">
          Event Timeline ({events.length})
        </span>
        <div className="flex items-center gap-1 overflow-x-auto">
          {(['all', 'emergency', 'transit', 'traffic', 'orchestrator'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`px-2 py-0.5 text-[10px] font-medium rounded capitalize transition-colors cursor-pointer whitespace-nowrap ${
                filter === cat
                  ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {cat}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setTimelineOpen(false)}
            aria-label="Close Event Timeline"
            className="ml-1 p-0.5 text-[#94A3B8] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[#182332]">
        {events.length === 0 ? (
          <div className="px-4 py-3 text-xs text-[#94A3B8]">No events recorded for this filter.</div>
        ) : (
          events.slice(0, 40).map((evt) => {
            const sevClass =
              evt.severity === 'critical'
                ? 'text-[#EF4444]'
                : evt.severity === 'warning'
                  ? 'text-[#F59E0B]'
                  : evt.severity === 'resolved'
                    ? 'text-[#22C55E]'
                    : 'text-[#38BDF8]';
            const junctionLabel =
              evt.assetRef?.kind === 'intersection' && state.intersections[evt.assetRef.id]
                ? state.intersections[evt.assetRef.id].name.replace(' Junction', '')
                : evt.zoneId;
            return (
              <button
                key={evt.id}
                type="button"
                onClick={() => {
                  if (evt.assetRef?.kind === 'intersection') {
                    focusJunction(evt.assetRef.id);
                  } else if (evt.assetRef) {
                    setSelectedAsset(evt.assetRef);
                  } else if (evt.zoneId !== 'citywide') {
                    focusZone(evt.zoneId);
                  }
                }}
                className="w-full px-3 py-1.5 flex items-center gap-3 text-left text-[11px] hover:bg-[#182332] transition-colors cursor-pointer"
              >
                <span className="font-mono tabular-nums text-[#94A3B8] shrink-0">
                  {evt.timestampLabel}
                </span>
                <span className={`font-medium shrink-0 w-24 truncate capitalize ${sevClass}`}>
                  {junctionLabel}
                </span>
                <span className="text-[#F1F5F9] truncate flex-1">{evt.message}</span>
                <span className="hidden sm:inline font-mono text-[10px] text-[#64748B] shrink-0">
                  {evt.eventType}
                </span>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}
