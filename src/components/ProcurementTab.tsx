import { ShoppingCart } from 'lucide-react';
import type {
  OperatorRole,
  ProcurementRecommendation,
  ScheduledPurchaseOrder,
} from '../engine/types.js';

interface ProcurementTabProps {
  recommendations: ProcurementRecommendation[];
  scheduledOrders: ScheduledPurchaseOrder[];
  userRole: OperatorRole;
  onApprovePo: (recId: string) => Promise<void>;
}

export function ProcurementTab({
  recommendations,
  scheduledOrders,
  userRole,
  onApprovePo,
}: ProcurementTabProps) {
  const canApprove = userRole === 'DIRECTOR' || userRole === 'OFFICER';

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            Intelligent Procurement Plan ({recommendations.length} orders recommended)
          </h2>
          <span className="text-xs text-slate-600">
            Netted against In-Transit Shipments &amp; active Transfer Proposals
          </span>
        </div>

        {recommendations.length === 0 ? (
          <p className="mt-4 text-sm text-slate-600">
            All facilities are above their dynamic Reorder Points after redistribution offsets.
          </p>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label="Procurement recommendations table"
            className="table-wrapper mt-4 rounded-lg border border-slate-200"
          >
            <table className="data-table text-left text-xs">
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold">
                    Facility
                  </th>
                  <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold">
                    Medicine
                  </th>
                  <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold text-right">
                    Net Pos / ROP
                  </th>
                  <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold text-right">
                    Transfer Offset
                  </th>
                  <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold text-right">
                    Order Qty
                  </th>
                  <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold text-right">
                    Est. Cost
                  </th>
                  <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold">Urgency</th>
                  <th className="border-b border-slate-200 px-3.5 py-2.5 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {recommendations.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50/80">
                    <th className="px-3.5 py-2.5 font-medium text-slate-900">
                      {rec.facilityName}
                    </th>
                    <td className="px-3.5 py-2.5 text-slate-800">{rec.medicineName}</td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums">
                      {rec.netPosition}u / {rec.reorderPoint}u
                    </td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums">
                      {rec.offsetByRedistributionUnits > 0 ? (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          -{rec.offsetByRedistributionUnits}u saved
                        </span>
                      ) : (
                        <span className="text-slate-500">0u</span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums font-semibold text-slate-900">
                      {rec.recommendedOrderQty}u
                    </td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums">
                      ${rec.estimatedCost.toLocaleString()}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          rec.urgency === 'EXPEDITE'
                            ? 'border-red-200 bg-red-50 text-red-700'
                            : 'border-blue-200 bg-blue-50 text-blue-700'
                        }`}
                      >
                        {rec.urgency} ({rec.leadTimeDays}d)
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <button
                        type="button"
                        disabled={!canApprove}
                        onClick={() => void onApprovePo(rec.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-45"
                      >
                        <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                        Approve PO
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">
          Scheduled Purchase Orders ({scheduledOrders.length})
        </h2>
        {scheduledOrders.length === 0 ? (
          <p className="mt-2 text-xs text-slate-600">
            No purchase orders scheduled yet.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {scheduledOrders.map((po) => (
              <div
                key={po.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs tabular-nums"
              >
                <span className="font-medium text-slate-900">
                  {po.id} · {po.facilityName} · {po.quantity}u {po.medicineName}
                </span>
                <span className="text-slate-700">
                  Ordered Day {po.orderedDay} · Arrives <strong>Day {po.arrivalDay}</strong> ($
                  {po.estimatedCost})
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
