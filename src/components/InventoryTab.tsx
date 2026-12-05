import { useRef, useState } from 'react';
import { Layers, X } from 'lucide-react';
import type { FacilityMedicineForecast, StockoutRiskLevel } from '../engine/types.js';

interface InventoryTabProps {
  forecasts: FacilityMedicineForecast[];
}

const RISK_STYLE: Record<StockoutRiskLevel, string> = {
  CRITICAL: 'border-red-200 bg-red-50 text-red-700',
  WARNING: 'border-amber-200 bg-amber-50 text-amber-800',
  SURPLUS: 'border-blue-200 bg-blue-50 text-blue-700',
  HEALTHY: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};

export function InventoryTab({ forecasts }: InventoryTabProps) {
  const [riskFilter, setRiskFilter] = useState<'ALL' | StockoutRiskLevel>('ALL');
  const [selected, setSelected] = useState<FacilityMedicineForecast | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const filtered =
    riskFilter === 'ALL' ? forecasts : forecasts.filter((f) => f.riskLevel === riskFilter);

  function openBatches(item: FacilityMedicineForecast) {
    setSelected(item);
    dialogRef.current?.showModal();
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-900">
          Facility Inventory & Predictive Stockout Matrix
        </h2>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(['ALL', 'CRITICAL', 'WARNING', 'SURPLUS', 'HEALTHY'] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setRiskFilter(tier)}
              className={`rounded-full border px-2.5 py-1 font-medium ${
                riskFilter === tier
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {tier}
            </button>
          ))}
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="Facility inventory and stockout predictions"
        className="table-wrapper mt-4 rounded-lg border border-slate-200"
      >
        <table className="data-table text-left text-xs">
          <thead className="bg-slate-50 text-slate-700">
            <tr>
              <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold">Facility</th>
              <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold">Medicine</th>
              <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold text-right">
                On-Hand
              </th>
              <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold text-right">
                Usable
              </th>
              <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold text-right">
                Demand/d
              </th>
              <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold text-right">
                Supply (d)
              </th>
              <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold">Risk</th>
              <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold">Batches</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 bg-white">
            {filtered.map((f) => (
              <tr key={`${f.facilityId}-${f.medicineId}`} className="hover:bg-slate-50/80">
                <th className="px-3.5 py-2.5 font-medium text-slate-900">{f.facilityName}</th>
                <td className="px-3.5 py-2.5 text-slate-800">{f.medicineName}</td>
                <td className="px-3.5 py-2.5 text-right tabular-nums font-medium text-slate-900">
                  {f.onHandStock}
                </td>
                <td className="px-3.5 py-2.5 text-right tabular-nums text-slate-700">
                  {f.usableStock}
                </td>
                <td className="px-3.5 py-2.5 text-right tabular-nums text-slate-700">
                  {f.avgDailyDemand}
                </td>
                <td className="px-3.5 py-2.5 text-right tabular-nums font-semibold text-slate-900">
                  {f.daysOfSupply}d
                </td>
                <td className="px-3.5 py-2.5">
                  <span
                    className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${RISK_STYLE[f.riskLevel]}`}
                  >
                    {f.riskLevel}
                  </span>
                </td>
                <td className="px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => openBatches(f)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Layers className="h-3 w-3" aria-hidden="true" />
                    {f.batches.length}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="batch-dialog-title"
        className="m-auto w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-slate-900"
      >
        <div className="flex items-start justify-between gap-4">
          <h1 id="batch-dialog-title" className="text-base font-semibold text-slate-900">
            {selected ? `${selected.facilityName} — ${selected.medicineName} Batches` : 'Batches'}
          </h1>
          <form method="dialog">
            <button
              type="submit"
              aria-label="Close batch breakdown"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>

        {selected && (
          <div className="mt-4 space-y-2 text-xs">
            {selected.batches.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 tabular-nums"
              >
                <div>
                  <span className="font-semibold text-slate-900">{b.id}</span>
                  <span className="ml-2 text-slate-600">Expires Day {b.expiryDay} ({b.daysRemaining}d left)</span>
                </div>
                <div className="text-right">
                  <span className="font-semibold text-slate-900">{b.quantity} units</span>
                  {b.atRiskUnits > 0 && (
                    <span className="ml-2 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      {b.atRiskUnits} At-Risk
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </dialog>
    </section>
  );
}
