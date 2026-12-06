import { useRef, useState } from 'react';
import { PackageCheck, ShoppingCart, X } from 'lucide-react';
import type {
  OperatorRole,
  ProcurementRecommendation,
  ScheduledPurchaseOrder,
} from '../engine/types.js';
import { Pagination, usePagination } from './Pagination.js';

interface ProcurementTabProps {
  recommendations: ProcurementRecommendation[];
  scheduledOrders: ScheduledPurchaseOrder[];
  userRole: OperatorRole;
  userFacilityId?: string;
  currentSimDay?: number;
  onApprovePo: (recId: string) => Promise<void>;
  onReceivePo?: (
    poId: string,
    payload: { batchId: string; expiryDay: number },
  ) => Promise<{ ok: boolean; error?: string }>;
}

export function ProcurementTab({
  recommendations,
  scheduledOrders,
  userRole,
  userFacilityId,
  currentSimDay = 0,
  onApprovePo,
  onReceivePo,
}: ProcurementTabProps) {
  const canApprove = userRole === 'DIRECTOR' || userRole === 'OFFICER';
  const pagination = usePagination(recommendations, 10);

  const [receivingPo, setReceivingPo] = useState<ScheduledPurchaseOrder | null>(null);
  const [lotId, setLotId] = useState('');
  const [expiryDay, setExpiryDay] = useState(currentSimDay + 60);
  const [poError, setPoError] = useState<string | null>(null);
  const [busyPo, setBusyPo] = useState(false);
  const receivePoDialogRef = useRef<HTMLDialogElement>(null);

  function openReceivePo(po: ScheduledPurchaseOrder) {
    setReceivingPo(po);
    setLotId(`PO-${po.id.slice(-4).toUpperCase()}`);
    setExpiryDay(currentSimDay + 60);
    setPoError(null);
    receivePoDialogRef.current?.showModal();
  }

  async function submitReceivePo(e: React.FormEvent) {
    e.preventDefault();
    if (!receivingPo || !onReceivePo) return;
    setPoError(null);
    setBusyPo(true);
    try {
      const res = await onReceivePo(receivingPo.id, { batchId: lotId.trim(), expiryDay });
      if (!res.ok) {
        setPoError(res.error ?? 'Failed to receive PO');
        return;
      }
      receivePoDialogRef.current?.close();
      setReceivingPo(null);
    } finally {
      setBusyPo(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
            Intelligent Procurement Plan ({recommendations.length} orders recommended)
          </h2>
          <span className="text-xs text-[#57534E]">
            Netted against In-Transit Shipments &amp; active Transfer Proposals
          </span>
        </div>

        {recommendations.length === 0 ? (
          <p className="mt-4 text-sm text-[#57534E]">
            All facilities are above their dynamic Reorder Points after redistribution offsets.
          </p>
        ) : (
          <>
          <div
            tabIndex={0}
            role="region"
            aria-label="Procurement recommendations table"
            className="table-wrapper mt-4 rounded-lg border border-[#E5DFD3]"
          >
            <table className="data-table text-left text-xs">
              <thead className="bg-[#F4F1EA] text-[#1C1917]">
                <tr>
                  <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">
                    Facility
                  </th>
                  <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">
                    Medicine
                  </th>
                  <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                    Net Pos / ROP
                  </th>
                  <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                    Transfer Offset
                  </th>
                  <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                    Order Qty
                  </th>
                  <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold text-right">
                    Est. Cost
                  </th>
                  <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Urgency</th>
                  <th className="border-b border-[#E5DFD3] px-3.5 py-2.5 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5DFD3] bg-white">
                {pagination.pageItems.map((rec) => (
                  <tr key={rec.id} className="hover:bg-[#FBFBF9]">
                    <th className="px-3.5 py-2.5 font-semibold text-[#1C1917]">
                      {rec.facilityName}
                    </th>
                    <td className="px-3.5 py-2.5 text-[#57534E]">{rec.medicineName}</td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums">
                      {rec.netPosition}u / {rec.reorderPoint}u
                    </td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums">
                      {rec.offsetByRedistributionUnits > 0 ? (
                        <span className="font-mono-code text-[11px] font-semibold text-emerald-700">
                          -{rec.offsetByRedistributionUnits}u saved
                        </span>
                      ) : (
                        <span className="text-[#57534E]">0u</span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums font-bold text-[#1C1917]">
                      {rec.recommendedOrderQty}u
                    </td>
                    <td className="px-3.5 py-2.5 text-right tabular-nums">
                      ${rec.estimatedCost.toLocaleString()}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono-code text-[11px] font-semibold ${
                          rec.urgency === 'EXPEDITE' ? 'text-red-700' : 'text-[#7B2CBF]'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            rec.urgency === 'EXPEDITE' ? 'bg-red-600' : 'bg-[#7B2CBF]'
                          }`}
                          aria-hidden="true"
                        />
                        {rec.urgency} ({rec.leadTimeDays}d)
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <button
                        type="button"
                        disabled={!canApprove}
                        onClick={() => void onApprovePo(rec.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#7B2CBF] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#6B21A8] disabled:opacity-45"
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
          <Pagination
            label="Procurement table pagination"
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={pagination.totalItems}
            totalPages={pagination.totalPages}
            startIndex={pagination.startIndex}
            endIndex={pagination.endIndex}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
          </>
        )}
      </section>

      <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
        <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
          Scheduled Purchase Orders ({scheduledOrders.length})
        </h2>
        {scheduledOrders.length === 0 ? (
          <p className="mt-2 text-xs text-[#57534E]">
            No purchase orders scheduled yet.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {scheduledOrders.map((po) => (
              <div
                key={po.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5DFD3] bg-[#FBFBF9] px-3.5 py-2.5 text-xs tabular-nums"
              >
                <span className="font-medium text-[#1C1917]">
                  <span className="font-mono-code">{po.id}</span> · {po.facilityName} ·{' '}
                  {po.quantity}u {po.medicineName}
                </span>
                <div className="flex flex-wrap items-center gap-3 text-[#57534E]">
                  <span>
                    Ordered Day {po.orderedDay} · Arrives <strong>Day {po.arrivalDay}</strong> ($
                    {po.estimatedCost})
                  </span>
                  {onReceivePo &&
                    (userRole !== 'PHARMACIST' || !userFacilityId || userFacilityId === po.facilityId) && (
                      <button
                        type="button"
                        onClick={() => openReceivePo(po)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Mark Received
                      </button>
                    )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <dialog
        ref={receivePoDialogRef}
        aria-labelledby="receive-po-title"
        className="m-auto w-full max-w-md rounded-2xl border border-[#D4CBBC] bg-white p-6 text-[#1C1917]"
      >
        <div className="flex items-start justify-between gap-4">
          <h1 id="receive-po-title" className="text-base font-bold text-[#1C1917]">
            Receive Purchase Order into Stock
          </h1>
          <form method="dialog">
            <button
              type="submit"
              aria-label="Close PO receipt modal"
              className="rounded-lg border border-[#D4CBBC] p-1.5 text-[#57534E] hover:bg-[#F4F1EA]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>

        {receivingPo && (
          <form onSubmit={submitReceivePo} className="mt-4 space-y-3 text-xs">
            <p className="text-[#57534E]">
              <strong>{receivingPo.facilityName}</strong> · {receivingPo.quantity}u{' '}
              {receivingPo.medicineName} (<span className="font-mono-code">{receivingPo.id}</span>)
            </p>
            <div>
              <label htmlFor="po-lot-id" className="block font-medium text-[#57534E]">
                Batch / Lot ID
              </label>
              <input
                id="po-lot-id"
                type="text"
                required
                value={lotId}
                onChange={(e) => setLotId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D4CBBC] px-3 py-2 font-mono-code text-sm"
              />
            </div>
            <div>
              <label htmlFor="po-expiry-day" className="block font-medium text-[#57534E]">
                Expiry Day
              </label>
              <input
                id="po-expiry-day"
                type="number"
                min={currentSimDay + 1}
                required
                value={expiryDay}
                onChange={(e) => setExpiryDay(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#D4CBBC] px-3 py-2 text-sm tabular-nums"
              />
            </div>
            {poError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
                {poError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => receivePoDialogRef.current?.close()}
                className="rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 font-semibold text-[#57534E] hover:bg-[#F4F1EA]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyPo}
                className="rounded-lg bg-emerald-700 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                Confirm PO Receipt
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
