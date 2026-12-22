import React, { useState } from 'react';
import { Check, Loader2, Sparkles, X } from 'lucide-react';
import { useCity } from '../store/cityStore';
import { requestDecisionAiSummary } from '../services/api';

export function DecisionModal() {
  const {
    state,
    decisionModalId,
    setDecisionModalId,
    handleApproveDecision,
    handleRejectDecision,
    handleManualOverride,
    attachAiSummary,
  } = useCity();

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [overrideResId, setOverrideResId] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  if (!decisionModalId) return null;
  const dec = state.decisions.find((d) => d.id === decisionModalId);
  if (!dec) return null;

  const canAct = dec.status === 'pending_approval' || dec.status === 'recommended';
  const incidentId = dec.payload?.incidentId;

  const onGenerateSummary = async () => {
    setAiLoading(true);
    setAiError(null);
    const res = await requestDecisionAiSummary(dec);
    setAiLoading(false);
    if (res.ok && res.summary) {
      attachAiSummary(dec.id, res.summary);
    } else {
      setAiError(res.error ?? 'AI summary unavailable. Refer to deterministic reasoning below.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="decision-modal-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] bg-[#111925] border border-[#263344] rounded-lg flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#263344] flex items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-mono text-teal-300">
              {dec.id} · {dec.timestampLabel} · {dec.sourceEngine.toUpperCase()} · {dec.triggerEvent}
            </div>
            <h2 id="decision-modal-title" className="text-base font-semibold text-[#F1F5F9] mt-0.5">
              {dec.recommendedAction}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setDecisionModalId(null)}
            aria-label="Close decision explanation"
            className="p-1 text-[#94A3B8] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Status & Zone */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#94A3B8]">
            <span>
              Status: <strong className="text-[#F1F5F9] capitalize">{dec.status.replace('_', ' ')}</strong>
            </span>
            <span>·</span>
            <span>
              Affected zone: <strong className="text-[#F1F5F9] capitalize">{dec.zoneId}</strong>
            </span>
            <span>·</span>
            <span>
              State version: <strong className="font-mono text-[#F1F5F9]">v{dec.stateVersion}</strong>
            </span>
          </div>

          {/* Deterministic Reasoning */}
          <div className="p-3.5 rounded border border-[#263344] bg-[#182332] space-y-1.5">
            <div className="text-[11px] font-semibold text-teal-300">Deterministic Algorithmic Reasoning</div>
            <p className="text-[#F1F5F9] leading-relaxed">{dec.reasoning}</p>
          </div>

          {/* Optional Gemini Natural-Language Summary */}
          <div className="p-3 rounded border border-[#263344] bg-[#111925] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#F1F5F9]">
                Optional Operator Briefing (Gemini)
              </span>
              <button
                type="button"
                onClick={onGenerateSummary}
                disabled={aiLoading}
                className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border border-[#263344] bg-[#172642] text-teal-200 hover:bg-[#1e3257] disabled:opacity-50 cursor-pointer"
              >
                {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                <span>{dec.aiSummary ? 'Regenerate Summary' : 'Summarize Record'}</span>
              </button>
            </div>
            {dec.aiSummary && (
              <p className="text-[#dce6f5] leading-relaxed">{dec.aiSummary}</p>
            )}
            {aiError && <p className="text-amber-300 text-[11px]">{aiError}</p>}
            {!dec.aiSummary && !aiError && (
              <p className="text-[11px] text-[#94A3B8]">
                Optional natural-language summary generated strictly from the structured record above. Core decisions never rely on Gemini.
              </p>
            )}
          </div>

          {/* Input Snapshot */}
          <div className="space-y-1.5">
            <div className="font-semibold text-[#F1F5F9]">Input Data</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {Object.entries(dec.inputSummary).map(([k, v]) => (
                <div key={k} className="px-2.5 py-1.5 rounded border border-[#263344] bg-[#111925]">
                  <div className="text-[10px] text-[#94A3B8]">{k}</div>
                  <div className="font-mono tabular-nums text-[#F1F5F9]">{String(v)}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Constraints Checked */}
          <div className="space-y-1.5">
            <div className="font-semibold text-[#F1F5F9]">Constraints Checked</div>
            <ul className="space-y-1 text-[#F1F5F9]">
              {dec.constraintsChecked.map((c, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{c}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Alternatives Considered */}
          {dec.alternativesConsidered.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-semibold text-[#F1F5F9]">Alternatives Considered</div>
              <div className="border border-[#263344] rounded divide-y divide-[#263344] bg-[#111925]">
                {dec.alternativesConsidered.map((alt, idx) => (
                  <div key={idx} className="px-3 py-2 flex items-start justify-between gap-3">
                    <div>
                      <div className="font-medium text-[#F1F5F9]">{alt.label}</div>
                      <div className="text-[11px] text-[#94A3B8]">{alt.reasonRejected}</div>
                    </div>
                    <span className="font-mono text-[11px] text-[#94A3B8] shrink-0">
                      {alt.etaOrCost}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Estimated Benefit & Trade-offs */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="p-2.5 rounded border border-[#263344] bg-[#111925]">
              <div className="text-[10px] text-emerald-400 font-semibold mb-1">Estimated Benefit</div>
              <div className="text-[#F1F5F9]">{dec.estimatedBenefit}</div>
            </div>
            <div className="p-2.5 rounded border border-[#263344] bg-[#111925]">
              <div className="text-[10px] text-amber-300 font-semibold mb-1">Potential Trade-offs</div>
              <div className="text-[#F1F5F9]">{dec.potentialTradeOffs}</div>
            </div>
          </div>

          {/* Manual Override for emergency dispatches */}
          {canAct && incidentId && (
            <div className="p-3 rounded border border-[#263344] bg-[#111925] space-y-2">
              <div className="font-semibold text-[#F1F5F9]">Manual Resource Override</div>
              <div className="grid sm:grid-cols-3 gap-2">
                <select
                  value={overrideResId}
                  onChange={(e) => setOverrideResId(e.target.value)}
                  className="bg-[#0B1018] border border-[#263344] rounded px-2 py-1.5 text-xs text-[#F1F5F9]"
                >
                  <option value="">Select ambulance...</option>
                  {Object.values(state.resources).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.callsign} ({r.status})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Override reason (required)"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  className="sm:col-span-2 bg-[#0B1018] border border-[#263344] rounded px-2.5 py-1.5 text-xs text-[#F1F5F9]"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!overrideResId || !overrideReason.trim()) {
                    setActionError('Select a resource and provide an override reason.');
                    return;
                  }
                  const res = handleManualOverride(incidentId, overrideResId, overrideReason.trim());
                  if (!res.ok) {
                    setActionError(res.error ?? 'Override failed.');
                  } else {
                    setDecisionModalId(null);
                  }
                }}
                className="px-3 py-1.5 text-xs font-medium rounded border border-amber-500/50 text-amber-200 hover:bg-amber-950/50 cursor-pointer"
              >
                Apply Manual Override
              </button>
            </div>
          )}

          {actionError && (
            <div className="p-2.5 rounded border border-red-500/40 bg-red-950/40 text-red-200">
              {actionError}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="px-5 py-3 border-t border-[#263344] flex flex-wrap items-center justify-between gap-2 bg-[#0B1018]">
          {canAct && dec.requiresApproval ? (
            <>
              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                <input
                  type="text"
                  placeholder="Rejection reason (optional)"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  className="flex-1 bg-[#182332] border border-[#263344] rounded px-2.5 py-1.5 text-xs text-[#F1F5F9]"
                />
                <button
                  type="button"
                  onClick={() => {
                    handleRejectDecision(dec.id, rejectReason.trim() || undefined);
                    setDecisionModalId(null);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded border border-red-500/40 text-red-200 hover:bg-red-950/50 cursor-pointer"
                >
                  Reject
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  const res = handleApproveDecision(dec.id);
                  if (!res.ok) {
                    setActionError(res.error ?? 'Unable to approve.');
                  } else {
                    setDecisionModalId(null);
                  }
                }}
                className="px-4 py-1.5 text-xs font-semibold rounded bg-teal-600 hover:bg-teal-500 text-white cursor-pointer"
              >
                Approve &amp; Execute
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setDecisionModalId(null)}
              className="ml-auto px-4 py-1.5 text-xs font-medium rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
