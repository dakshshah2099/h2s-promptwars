import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Package, Sparkles } from 'lucide-react';
import type {
  DecisionBriefing,
  Facility,
  InTransitShipment,
  IntelligenceSnapshot,
  TransportRoute,
} from '../engine/types.js';
import { DepletionChart } from './DepletionChart.js';
import { NetworkFlowMap } from './NetworkFlowMap.js';
import { AiCopilotPanel } from './AiCopilotPanel.js';

interface OverviewTabProps {
  intelligence: IntelligenceSnapshot;
  facilities: Facility[];
  routes: TransportRoute[];
  inTransit: InTransitShipment[];
  selectedChartKey: string;
  onSelectChartKey: (key: string) => void;
  aiConfigured: boolean;
  liveVoiceConfigured?: boolean;
  llmModel: string;
  onDashboardUpdate?: (dashboard: unknown) => void;
}

const SEVERITY_TEXT: Record<'CRITICAL' | 'WARNING' | 'INFO', { text: string; dot: string }> = {
  CRITICAL: { text: 'text-red-700', dot: 'bg-red-600' },
  WARNING: { text: 'text-amber-800', dot: 'bg-amber-600' },
  INFO: { text: 'text-[#7B2CBF]', dot: 'bg-[#7B2CBF]' },
};

export function OverviewTab({
  intelligence,
  facilities,
  routes,
  inTransit,
  selectedChartKey,
  onSelectChartKey,
  aiConfigured,
  liveVoiceConfigured = false,
  llmModel,
  onDashboardUpdate,
}: OverviewTabProps) {
  const { kpis, briefings, forecasts } = intelligence;
  const [enrichedBriefings, setEnrichedBriefings] = useState<DecisionBriefing[] | null>(null);
  const [enrichMode, setEnrichMode] = useState<'LIVE' | 'FALLBACK' | null>(null);
  const [enriching, setEnriching] = useState(false);

  const displayedBriefings = enrichedBriefings ?? briefings;
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | DecisionBriefing['category']>('ALL');
  const [showAllBriefings, setShowAllBriefings] = useState(false);

  const categoryCounts = useMemo(() => {
    const counts: Record<'ALL' | DecisionBriefing['category'], number> = {
      ALL: displayedBriefings.length,
      STOCKOUT: 0,
      EXPIRY: 0,
      REDISTRIBUTION: 0,
      PROCUREMENT: 0,
    };
    for (const b of displayedBriefings) {
      counts[b.category] += 1;
    }
    return counts;
  }, [displayedBriefings]);

  const filteredBriefings = useMemo(
    () =>
      categoryFilter === 'ALL'
        ? displayedBriefings
        : displayedBriefings.filter((b) => b.category === categoryFilter),
    [displayedBriefings, categoryFilter],
  );
  const visibleBriefings = showAllBriefings ? filteredBriefings : filteredBriefings.slice(0, 8);

  async function handleEnrichBriefings() {
    setEnriching(true);
    try {
      const res = await fetch('/api/ai/enrich', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as {
          briefings: DecisionBriefing[];
          mode: 'LIVE' | 'FALLBACK';
        };
        setEnrichedBriefings(data.briefings);
        setEnrichMode(data.mode);
      }
    } finally {
      setEnriching(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#D4CBBC] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#57534E]">
            <span>Critical Stockouts</span>
            <AlertTriangle className="h-4 w-4 text-red-600" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-red-700 tabular-nums">
            {kpis.criticalStockouts}
          </p>
          <p className="mt-1 text-xs text-[#57534E]">Below 5 days or lead time</p>
        </div>

        <div className="rounded-xl border border-[#D4CBBC] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#57534E]">
            <span>Warning Stockouts</span>
            <Clock className="h-4 w-4 text-amber-600" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-amber-700 tabular-nums">
            {kpis.warningStockouts}
          </p>
          <p className="mt-1 text-xs text-[#57534E]">5 to 10 days coverage</p>
        </div>

        <div className="rounded-xl border border-[#D4CBBC] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#57534E]">
            <span>At-Risk Expiry Stock</span>
            <Package className="h-4 w-4 text-[#8C5A2B]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-[#1C1917] tabular-nums">
            {kpis.atRiskUnitsTotal} units
          </p>
          <p className="mt-1 text-xs text-[#57534E] tabular-nums">
            ${kpis.atRiskValueTotal.toLocaleString()} waste exposure
          </p>
        </div>

        <div className="rounded-xl border border-[#D4CBBC] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[#57534E]">
            <span>Total On-Hand Stock</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-[#1C1917] tabular-nums">
            {kpis.totalOnHandUnits} units
          </p>
          <p className="mt-1 text-xs text-[#57534E] tabular-nums">
            Sim Day {intelligence.currentSimDay}
          </p>
        </div>
      </div>

      <NetworkFlowMap
        facilities={facilities}
        routes={routes}
        forecasts={forecasts}
        proposals={intelligence.proposals}
        inTransit={inTransit}
      />

      <DepletionChart
        forecasts={forecasts}
        selectedKey={selectedChartKey}
        onSelectKey={onSelectChartKey}
      />

      <AiCopilotPanel
        aiConfigured={aiConfigured}
        liveVoiceConfigured={liveVoiceConfigured}
        llmModel={llmModel}
        onDashboardUpdate={onDashboardUpdate}
      />

      <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
            AI Decision Briefings ({displayedBriefings.length})
          </h2>
          <div className="flex items-center gap-3">
            {enrichMode && (
              <span className="font-mono-code text-[11px] font-semibold text-[#8C5A2B]">
                {enrichMode}
              </span>
            )}
            <button
              type="button"
              disabled={enriching}
              onClick={() => void handleEnrichBriefings()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CBBC] bg-[#FBFBF9] px-3 py-1.5 text-xs font-semibold text-[#7B2CBF] transition-colors hover:border-[#7B2CBF] hover:bg-[#F5EEFC] disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {enriching ? 'Synthesizing…' : 'Enrich Briefings with AI'}
            </button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {(['ALL', 'STOCKOUT', 'EXPIRY', 'REDISTRIBUTION', 'PROCUREMENT'] as const).map((cat) => {
            const count = categoryCounts[cat];
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setCategoryFilter(cat);
                  setShowAllBriefings(false);
                }}
                className={`rounded-full border px-2.5 py-0.5 font-mono-code text-[11px] font-semibold transition-colors ${
                  active
                    ? 'border-[#7B2CBF] bg-[#F5EEFC] text-[#7B2CBF]'
                    : 'border-[#E5DFD3] bg-[#FBFBF9] text-[#57534E] hover:border-[#D4CBBC]'
                }`}
              >
                {cat} ({count})
              </button>
            );
          })}
        </div>
        <div className="mt-4 space-y-3">
          {filteredBriefings.length === 0 ? (
            <p className="text-sm text-[#57534E]">
              All facilities are within healthy safety buffers with no projected expiry waste.
            </p>
          ) : (
            <>
              {visibleBriefings.map((b, idx) => (
                <article
                  key={b.id}
                  className="rounded-xl border border-[#E5DFD3] bg-[#FBFBF9] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-[#1C1917]">
                      <span className="font-mono-code text-xs font-bold text-[#7B2CBF] tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                    </span>
                    {b.title}
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1.5 font-mono-code text-[11px] font-semibold ${SEVERITY_TEXT[b.severity].text}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${SEVERITY_TEXT[b.severity].dot}`}
                      aria-hidden="true"
                    />
                    {b.severity} · {b.category}
                  </span>
                </div>
                <p className="mt-1 font-mono-code text-[11px] text-[#78716C]">{b.affectedScope}</p>
                <dl className="mt-2.5 grid gap-3 text-xs text-[#57534E] sm:grid-cols-3">
                  <div>
                    <dt className="font-semibold text-[#1C1917]">Root Cause</dt>
                    <dd className="mt-0.5">{b.rootCause}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-[#1C1917]">Recommended Action</dt>
                    <dd className="mt-0.5">{b.recommendedAction}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-[#1C1917]">Counterfactual</dt>
                    <dd className="mt-0.5">{b.counterfactual}</dd>
                  </div>
                </dl>
                </article>
              ))}
              {filteredBriefings.length > 8 && (
                <button
                  type="button"
                  onClick={() => setShowAllBriefings((prev) => !prev)}
                  className="w-full rounded-lg border border-[#D4CBBC] bg-[#FBFBF9] py-2 text-xs font-semibold text-[#57534E] hover:border-[#7B2CBF] hover:text-[#7B2CBF]"
                >
                  {showAllBriefings
                    ? 'Show Top 8 Briefings'
                    : `Show All ${filteredBriefings.length} Briefings`}
                </button>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
