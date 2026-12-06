import { useRef, useState } from 'react';
import { Layers, X } from 'lucide-react';
import type { FacilityMedicineForecast, StockoutRiskLevel } from '../engine/types.js';
import { Pagination, usePagination } from './Pagination.js';

interface InventoryTabProps {
  forecasts: FacilityMedicineForecast[];
}

const RISK_TEXT: Record<StockoutRiskLevel, { text: string; dot: string }> = {
  CRITICAL: { text: 'text-red-700', dot: 'bg-red-600' },
  WARNING: { text: 'text-amber-800', dot: 'bg-amber-600' },
  SURPLUS: { text: 'text-blue-700', dot: 'bg-blue-600' },
  HEALTHY: { text: 'text-emerald-700', dot: 'bg-emerald-600' },
};

export function InventoryTab({ forecasts }: InventoryTabProps) {
  const [riskFilter, setRiskFilter] = useState<'ALL' | StockoutRiskLevel>('ALL');
  const [selected, setSelected] = useState<FacilityMedicineForecast | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const filtered =
    riskFilter === 'ALL' ? forecasts : forecasts.filter((f) => f.riskLevel === riskFilter);
  const pagination = usePagination(filtered, 10);

  function openBatches(item: FacilityMedicineForecast) {
    setSelected(item);
    dialogRef.current?.showModal();
  }

  return (
    <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
          Facility Inventory &amp; Predictive Stockout Matrix
        </h2>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(['ALL', 'CRITICAL', 'WARNING', 'SURPLUS', 'HEALTHY'] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setRiskFilter(tier)}
              className={`rounded-lg border px-2.5 py-1 font-semibold transition-colors ${
                riskFilter === tier
                  ? 'border-[#7B2CBF] bg-[#7B2CBF] text-white'
                  : 'border-[#D4CBBC] bg-white text-[#57534E] hover:bg-[#F4F1EA]'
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
        className="table-wrapper mt-4 rounded-lg border border-[#E5DFD3]"
      >
        <table className="data-table text-left text-xs">
          <thead className="bg-[#F4F1EA] text-[#1C1917]">
            <tr>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Facility</th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Medicine</th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                On-Hand
              </th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                Usable
              </th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                Demand/d
              </th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                Supply (d)
              </th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                Stockout Day
              </th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Risk</th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Batches</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5DFD3] bg-white">
            {pagination.pageItems.map((f) => (
              <tr key={`${f.facilityId}-${f.medicineId}`} className="hover:bg-[#FBFBF9]">
                <th className="px-3.5 py-2.5 font-semibold text-[#1C1917]">{f.facilityName}</th>
                <td className="px-3.5 py-2.5 text-[#57534E]">{f.medicineName}</td>
                <td className="px-3.5 py-2.5 text-right tabular-nums font-semibold text-[#1C1917]">
                  {f.onHandStock}
                </td>
                <td className="px-3.5 py-2.5 text-right tabular-nums text-[#57534E]">
                  {f.usableStock}
                </td>
                <td className="px-3.5 py-2.5 text-right tabular-nums text-[#57534E]">
                  {f.avgDailyDemand}
                </td>
                <td className="px-3.5 py-2.5 text-right tabular-nums font-bold text-[#1C1917]">
                  {f.daysOfSupply}d
                </td>
                <td className="px-3.5 py-2.5 text-right tabular-nums font-mono-code text-xs text-[#57534E]">
                  {f.predictedStockoutDay !== null ? `Day ${f.predictedStockoutDay}` : '—'}
                </td>
                <td className="px-3.5 py-2.5">
                  <span
                    className={`inline-flex items-center gap-1.5 font-mono-code text-[11px] font-semibold ${RISK_TEXT[f.riskLevel].text}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${RISK_TEXT[f.riskLevel].dot}`}
                      aria-hidden="true"
                    />
                    {f.riskLevel}
                  </span>
                </td>
                <td className="px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => openBatches(f)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#D4CBBC] bg-white px-2 py-1 font-mono-code text-[11px] font-semibold text-[#1C1917] hover:border-[#7B2CBF] hover:text-[#7B2CBF]"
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

      <Pagination
        label="Inventory table pagination"
        page={pagination.page}
        pageSize={pagination.pageSize}
        totalItems={pagination.totalItems}
        totalPages={pagination.totalPages}
        startIndex={pagination.startIndex}
        endIndex={pagination.endIndex}
        onPageChange={pagination.setPage}
        onPageSizeChange={pagination.setPageSize}
      />

      <dialog
        ref={dialogRef}
        aria-labelledby="batch-dialog-title"
        className="m-auto w-full max-w-lg rounded-2xl border border-[#D4CBBC] bg-white p-6 text-[#1C1917]"
      >
        <div className="flex items-start justify-between gap-4">
          <h1 id="batch-dialog-title" className="text-base font-bold text-[#1C1917]">
            {selected ? `${selected.facilityName} — ${selected.medicineName} Batches` : 'Batches'}
          </h1>
          <form method="dialog">
            <button
              type="submit"
              aria-label="Close batch breakdown"
              className="rounded-lg border border-[#D4CBBC] p-1.5 text-[#57534E] hover:bg-[#F4F1EA]"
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
                className="flex items-center justify-between rounded-lg border border-[#E5DFD3] bg-[#FBFBF9] px-3.5 py-2.5 tabular-nums"
              >
                <div>
                  <span className="font-mono-code font-semibold text-[#1C1917]">{b.id}</span>
                  <span className="ml-2 text-[#57534E]">
                    Expires Day {b.expiryDay} ({b.daysRemaining}d left)
                  </span>
                </div>
                <div className="text-right">
                  <span className="font-semibold text-[#1C1917]">{b.quantity} units</span>
                  {b.atRiskUnits > 0 && (
                    <span className="ml-2 font-mono-code text-[11px] font-semibold text-amber-800">
                      · {b.atRiskUnits} At-Risk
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
