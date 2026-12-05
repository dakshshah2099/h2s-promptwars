import type { ExpiryRiskItem, ExpiryUrgency } from '../engine/types.js';

interface ExpiryTabProps {
  expiryRisks: ExpiryRiskItem[];
}

const URGENCY_STYLE: Record<ExpiryUrgency, string> = {
  CRITICAL: 'border-red-200 bg-red-50 text-red-700',
  HIGH: 'border-amber-200 bg-amber-50 text-amber-800',
  MODERATE: 'border-blue-200 bg-blue-50 text-blue-700',
  LOW: 'border-slate-200 bg-slate-100 text-slate-700',
};

export function ExpiryTab({ expiryRisks }: ExpiryTabProps) {
  return (
    <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
      <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
        FEFO Expiry &amp; Wastage Prevention ({expiryRisks.length} batches monitored)
      </h2>

      <div
        tabIndex={0}
        role="region"
        aria-label="FEFO batch expiry risk table"
        className="table-wrapper mt-4 rounded-lg border border-[#E5DFD3]"
      >
        <table className="data-table text-left text-xs">
          <thead className="bg-[#F4F1EA] text-[#1C1917]">
            <tr>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Batch</th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Facility</th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Medicine</th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                Qty
              </th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                Days Left
              </th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                Local Use
              </th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                At-Risk
              </th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                Waste $
              </th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Urgency</th>
              <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5DFD3] bg-white">
            {expiryRisks.map((e) => (
              <tr key={e.batchId} className="hover:bg-[#FBFBF9]">
                <th className="px-3.5 py-2.5 font-mono-code font-semibold text-[#1C1917]">
                  {e.batchId}
                </th>
                <td className="px-3.5 py-2.5 text-[#1C1917]">{e.facilityName}</td>
                <td className="px-3.5 py-2.5 text-[#57534E]">{e.medicineName}</td>
                <td className="px-3.5 py-2.5 text-right tabular-nums">{e.quantity}</td>
                <td className="px-3.5 py-2.5 text-right tabular-nums">{e.daysRemaining}d</td>
                <td className="px-3.5 py-2.5 text-right tabular-nums">
                  {e.localConsumableUnits}
                </td>
                <td className="px-3.5 py-2.5 text-right tabular-nums font-bold text-amber-800">
                  {e.atRiskUnits}
                </td>
                <td className="px-3.5 py-2.5 text-right tabular-nums">${e.wasteValue}</td>
                <td className="px-3.5 py-2.5">
                  <span
                    className={`inline-block rounded-full border px-2 py-0.5 font-mono-code text-[11px] font-semibold ${URGENCY_STYLE[e.urgency]}`}
                  >
                    {e.urgency}
                  </span>
                </td>
                <td className="px-3.5 py-2.5 font-medium text-[#57534E]">
                  {e.recommendedAction.replaceAll('_', ' ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
