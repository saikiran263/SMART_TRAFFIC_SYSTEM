import React, { useState } from 'react';
import { Check, Download, HelpCircle } from 'lucide-react';
import { useCity } from '../store/cityStore';
import { downloadCsv } from '../utils/rng';

export function DecisionHistoryPage() {
  const { state, setDecisionModalId, handleApproveDecision, handleRejectDecision } = useCity();
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending_approval' | 'executing' | 'completed' | 'rejected' | 'superseded'>('all');

  const filtered = state.decisions.filter((d) =>
    statusFilter === 'all' ? true : d.status === statusFilter
  );

  const exportDecisions = () => {
    downloadCsv(
      'nagarsetu-decision-history.csv',
      ['ID', 'Time', 'Engine', 'Zone', 'Trigger', 'Action', 'Status', 'Benefit', 'Override Reason'],
      state.decisions.map((d) => [
        d.id,
        d.timestampLabel,
        d.sourceEngine,
        d.zoneId,
        d.triggerEvent,
        d.recommendedAction,
        d.status,
        d.estimatedBenefit,
        d.overrideReason ?? '',
      ])
    );
  };

  return (
    <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#0B1018]">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#263344] pb-4">
        <div>
          <h1 className="text-lg font-semibold text-[#F1F5F9]">Decision History &amp; Audit Log</h1>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            Every recommendation includes its triggering event, constraints checked, alternatives considered, and approval lifecycle.
          </p>
        </div>
        <button
          type="button"
          onClick={exportDecisions}
          disabled={state.decisions.length === 0}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] disabled:opacity-40 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export CSV</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(['all', 'pending_approval', 'executing', 'completed', 'rejected', 'superseded'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-2.5 py-1 text-xs font-medium rounded border capitalize cursor-pointer ${
              statusFilter === st
                ? 'bg-teal-600/25 border-teal-500/50 text-teal-200'
                : 'bg-[#111925] border-[#263344] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {st.replace('_', ' ')}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="p-8 rounded border border-[#263344] bg-[#111925] text-center text-xs text-[#94A3B8]">
          No decisions recorded matching this filter. Trigger a demand surge, report an incident, or load a Scenario Lab preset.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((d) => (
            <div key={d.id} className="p-4 rounded border border-[#263344] bg-[#111925] space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-mono text-[#94A3B8]">
                    {d.id} · {d.timestampLabel} · {d.sourceEngine.toUpperCase()} · {d.zoneId.toUpperCase()} · v{d.stateVersion}
                  </div>
                  <div className="text-sm font-semibold text-[#F1F5F9] mt-0.5">{d.recommendedAction}</div>
                </div>
                <span className="text-xs font-mono capitalize text-teal-300">{d.status.replace('_', ' ')}</span>
              </div>
              <p className="text-xs text-[#b5c4dc] leading-relaxed">{d.reasoning}</p>
              {d.overrideReason && (
                <div className="text-[11px] text-amber-300">Note / override reason: {d.overrideReason}</div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {d.requiresApproval && (d.status === 'pending_approval' || d.status === 'recommended') && (
                  <>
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
                      onClick={() => handleRejectDecision(d.id)}
                      className="px-2.5 py-1 text-xs rounded border border-red-500/40 text-red-200 hover:bg-red-950/50 cursor-pointer"
                    >
                      Reject
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setDecisionModalId(d.id)}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-[#263344] text-[#F1F5F9] hover:bg-[#1a2944] cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>Why This Decision</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
