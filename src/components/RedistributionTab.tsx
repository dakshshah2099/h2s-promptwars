import { ArrowRight, CheckCircle2, Truck } from 'lucide-react';
import type { TransferProposal } from '../engine/types.js';

interface RedistributionTabProps {
  proposals: TransferProposal[];
}

export function RedistributionTab({ proposals }: RedistributionTabProps) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">
          Smart Redistribution Proposals ({proposals.length})
        </h2>
        <span className="text-xs text-slate-600">
          Ranked by stockout days saved, expiry waste rescued, criticality &amp; transport cost
        </span>
      </div>

      {proposals.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600">
          No cross-facility transfers are currently needed or feasible under route constraints.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {proposals.map((p) => (
            <article
              key={p.id}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                  <span>{p.fromFacilityName}</span>
                  <ArrowRight className="h-4 w-4 text-blue-600" aria-hidden="true" />
                  <span>{p.toFacilityName}</span>
                  <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 tabular-nums">
                    {p.quantity} units · {p.medicineName}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700 tabular-nums">
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5">
                    <Truck className="h-3 w-3 text-slate-500" aria-hidden="true" />
                    {p.transitDays}d transit · ${p.transportCost}
                  </span>
                  <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5">
                    Batch {p.batchId}
                  </span>
                </div>
              </div>

              <p className="mt-2.5 text-xs text-slate-700">{p.reasoning}</p>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 text-xs">
                <div className="flex flex-wrap items-center gap-4 tabular-nums">
                  <span>
                    Donor coverage: <strong>{p.donorPreDays}d</strong> →{' '}
                    <strong>{p.donorPostDays}d</strong>
                  </span>
                  <span>
                    Recipient coverage: <strong className="text-red-700">{p.recipientPreDays}d</strong>{' '}
                    → <strong className="text-emerald-700">{p.recipientPostDays}d</strong>
                  </span>
                  {p.wasteUnitsRescued > 0 && (
                    <span className="font-semibold text-amber-800">
                      Rescues {p.wasteUnitsRescued} At-Risk units (${p.wasteValueRescued})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                  {p.constraints.coldChainOk && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Cold Chain OK
                    </span>
                  )}
                  {p.constraints.shelfLifeOk && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Shelf-Life OK
                    </span>
                  )}
                  {p.constraints.donorSafeOk && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Donor Safe
                    </span>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
