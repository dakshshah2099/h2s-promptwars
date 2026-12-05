import { AlertTriangle, CheckCircle2, Clock, Package } from 'lucide-react';
import type {
  Facility,
  InTransitShipment,
  IntelligenceSnapshot,
  TransportRoute,
} from '../engine/types.js';
import { DepletionChart } from './DepletionChart.js';
import { NetworkFlowMap } from './NetworkFlowMap.js';

interface OverviewTabProps {
  intelligence: IntelligenceSnapshot;
  facilities: Facility[];
  routes: TransportRoute[];
  inTransit: InTransitShipment[];
  selectedChartKey: string;
  onSelectChartKey: (key: string) => void;
}

const SEVERITY_BADGE: Record<'CRITICAL' | 'WARNING' | 'INFO', string> = {
  CRITICAL: 'border-red-200 bg-red-50 text-red-700',
  WARNING: 'border-amber-200 bg-amber-50 text-amber-800',
  INFO: 'border-[#7B2CBF]/30 bg-[#F5EEFC] text-[#7B2CBF]',
};

export function OverviewTab({
  intelligence,
  facilities,
  routes,
  inTransit,
  selectedChartKey,
  onSelectChartKey,
}: OverviewTabProps) {
  const { kpis, briefings, forecasts } = intelligence;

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

      <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
        <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
          AI Decision Briefings ({briefings.length})
        </h2>
        <div className="mt-4 space-y-3">
          {briefings.length === 0 ? (
            <p className="text-sm text-[#57534E]">
              All facilities are within healthy safety buffers with no projected expiry waste.
            </p>
          ) : (
            briefings.map((b, idx) => (
              <article
                key={b.id}
                className="rounded-xl border border-[#E5DFD3] bg-[#FBFBF9] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-[#1C1917]">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full border border-[#7B2CBF] bg-[#F5EEFC] font-display text-[11px] font-bold text-[#7B2CBF] tabular-nums">
                      {idx + 1}
                    </span>
                    {b.title}
                  </h3>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 font-mono-code text-[11px] font-semibold ${SEVERITY_BADGE[b.severity]}`}
                  >
                    {b.severity} · {b.category}
                  </span>
                </div>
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
            ))
          )}
        </div>
      </section>
    </div>
  );
}
