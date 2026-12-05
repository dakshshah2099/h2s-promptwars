import { useRef, useState } from 'react';
import { ArrowRight, Check, CheckCircle2, FileText, Pencil, Truck, X } from 'lucide-react';
import type { InTransitShipment, OperatorRole, TransferProposal } from '../engine/types.js';

interface RedistributionTabProps {
  proposals: TransferProposal[];
  inTransit: InTransitShipment[];
  userRole: OperatorRole;
  onDecide: (
    proposalId: string,
    payload: { action: 'APPROVE' | 'MODIFY' | 'REJECT'; quantity?: number; note?: string },
  ) => Promise<{ ok: boolean; error?: string }>;
}

export function RedistributionTab({
  proposals,
  inTransit,
  userRole,
  onDecide,
}: RedistributionTabProps) {
  const canMutate = userRole === 'DIRECTOR' || userRole === 'OFFICER';
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [editing, setEditing] = useState<TransferProposal | null>(null);
  const [editQty, setEditQty] = useState<number>(1);
  const [modalError, setModalError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [memo, setMemo] = useState<{
    title: string;
    markdown: string;
    mode: string;
    modelUsed: string;
  } | null>(null);
  const [memoBusy, setMemoBusy] = useState(false);
  const memoDialogRef = useRef<HTMLDialogElement>(null);

  async function openMemo(proposalId?: string) {
    setMemoBusy(true);
    try {
      const res = await fetch('/api/ai/memo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proposalId }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          title: string;
          markdown: string;
          mode: string;
          modelUsed: string;
        };
        setMemo(data);
        memoDialogRef.current?.showModal();
      }
    } finally {
      setMemoBusy(false);
    }
  }

  async function handleQuickAction(proposalId: string, action: 'APPROVE' | 'REJECT') {
    setActionError(null);
    setBusyId(proposalId);
    const res = await onDecide(proposalId, { action });
    if (!res.ok) setActionError(res.error ?? 'Decision failed');
    setBusyId(null);
  }

  function openModify(p: TransferProposal) {
    setEditing(p);
    setEditQty(p.quantity);
    setModalError(null);
    dialogRef.current?.showModal();
  }

  async function submitModify(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setModalError(null);
    setBusyId(editing.id);
    const res = await onDecide(editing.id, { action: 'MODIFY', quantity: editQty });
    setBusyId(null);
    if (!res.ok) {
      setModalError(res.error ?? 'Invalid quantity');
      return;
    }
    dialogRef.current?.close();
    setEditing(null);
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5DFD3] pb-3.5">
          <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
            Smart Redistribution Proposals ({proposals.length})
          </h2>
          <span className="text-xs text-[#57534E]">
            {canMutate
              ? 'Authorized personnel can approve, modify, or reject course legs'
              : 'Read-only Pharmacist view (Officer or Director required to approve)'}
          </span>
        </div>

        {actionError && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800"
          >
            {actionError}
          </div>
        )}

        {proposals.length === 0 ? (
          <p className="mt-4 text-sm text-[#57534E]">
            No pending cross-facility transfers are currently needed or feasible.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {proposals.map((p, idx) => (
              <article
                key={p.id}
                className="rounded-xl border border-[#E5DFD3] bg-[#FBFBF9] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#1C1917]">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full border border-[#7B2CBF] bg-[#F5EEFC] font-display text-[11px] font-bold text-[#7B2CBF] tabular-nums">
                      {idx + 1}
                    </span>
                    <span>{p.fromFacilityName}</span>
                    <ArrowRight className="h-4 w-4 text-[#7B2CBF]" aria-hidden="true" />
                    <span>{p.toFacilityName}</span>
                    <span className="rounded-full border border-[#7B2CBF]/40 bg-[#F5EEFC] px-2.5 py-0.5 text-xs font-semibold text-[#7B2CBF] tabular-nums">
                      {p.quantity} units · {p.medicineName}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E] tabular-nums">
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#D4CBBC] bg-white px-2.5 py-0.5">
                      <Truck className="h-3 w-3 text-[#8C5A2B]" aria-hidden="true" />
                      {p.transitDays}d transit · ${p.transportCost}
                    </span>
                    <span className="rounded-full border border-[#D4CBBC] bg-white px-2.5 py-0.5 font-mono-code">
                      Batch {p.batchId}
                    </span>
                  </div>
                </div>

                <p className="mt-2.5 text-xs text-[#57534E]">{p.reasoning}</p>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#E5DFD3] pt-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4 tabular-nums">
                    <span>
                      Donor: <strong>{p.donorPreDays}d</strong> → <strong>{p.donorPostDays}d</strong>
                    </span>
                    <span>
                      Recipient: <strong className="text-red-700">{p.recipientPreDays}d</strong> →{' '}
                      <strong className="text-emerald-700">{p.recipientPostDays}d</strong>
                    </span>
                    {p.wasteUnitsRescued > 0 && (
                      <span className="font-semibold text-amber-800">
                        Rescues {p.wasteUnitsRescued} At-Risk units (${p.wasteValueRescued})
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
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
                    </div>

                    <button
                      type="button"
                      disabled={!canMutate || memoBusy}
                      onClick={() => void openMemo(p.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D4CBBC] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#7B2CBF] hover:bg-[#F5EEFC] disabled:opacity-45"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      AI Memo
                    </button>
                    <button
                      type="button"
                      disabled={!canMutate || busyId === p.id}
                      onClick={() => handleQuickAction(p.id, 'APPROVE')}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#7B2CBF] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#6B21A8] disabled:opacity-45"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={!canMutate || busyId === p.id}
                      onClick={() => openModify(p)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D4CBBC] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F4F1EA] disabled:opacity-45"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Modify
                    </button>
                    <button
                      type="button"
                      disabled={!canMutate || busyId === p.id}
                      onClick={() => handleQuickAction(p.id, 'REJECT')}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-45"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Reject
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
        <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
          Active In-Transit Shipments ({inTransit.length})
        </h2>
        {inTransit.length === 0 ? (
          <p className="mt-2 text-xs text-[#57534E]">
            No active shipments in transit. Approve a Transfer Proposal above to dispatch stock.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {inTransit.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E5DFD3] bg-[#FBFBF9] px-3.5 py-2.5 text-xs tabular-nums"
              >
                <div className="font-medium text-[#1C1917]">
                  {s.fromFacilityName} → {s.toFacilityName} ·{' '}
                  <span className="font-semibold text-[#7B2CBF]">
                    {s.quantity}u {s.medicineName}
                  </span>{' '}
                  <span className="font-mono-code text-[#57534E]">(Batch {s.batchId})</span>
                </div>
                <div className="text-[#57534E]">
                  Dispatched Day {s.dispatchedDay} · Arrives{' '}
                  <strong className="text-[#1C1917]">Day {s.arrivalDay}</strong>
                  {s.delayedDays > 0 && (
                    <span className="ml-2 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                      +{s.delayedDays}d delayed
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <dialog
        ref={dialogRef}
        aria-labelledby="modify-transfer-title"
        className="m-auto w-full max-w-md rounded-2xl border border-[#D4CBBC] bg-white p-6 text-[#1C1917]"
      >
        <div className="flex items-start justify-between gap-4">
          <h1 id="modify-transfer-title" className="text-base font-bold text-[#1C1917]">
            Modify Transfer Quantity
          </h1>
          <form method="dialog">
            <button
              type="submit"
              aria-label="Close modal"
              className="rounded-lg border border-[#D4CBBC] p-1.5 text-[#57534E] hover:bg-[#F4F1EA]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>

        {editing && (
          <form onSubmit={submitModify} className="mt-4 space-y-4">
            <p className="text-xs text-[#57534E]">
              {editing.fromFacilityName} → {editing.toFacilityName} · {editing.medicineName} (Batch{' '}
              {editing.batchId})
            </p>

            <div>
              <label htmlFor="modify-qty" className="block text-xs font-medium text-[#57534E]">
                Transfer Quantity (units)
              </label>
              <input
                id="modify-qty"
                type="number"
                min={1}
                required
                value={editQty}
                onChange={(e) => setEditQty(Number(e.target.value))}
                className="mt-1.5 w-full rounded-lg border border-[#D4CBBC] px-3 py-2 text-sm tabular-nums"
              />
            </div>

            {modalError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                {modalError}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#F4F1EA]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === editing.id}
                className="rounded-lg bg-[#7B2CBF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#6B21A8] disabled:opacity-50"
              >
                Confirm &amp; Dispatch
              </button>
            </div>
          </form>
        )}
      </dialog>

      <dialog
        ref={memoDialogRef}
        aria-labelledby="ai-memo-title"
        className="m-auto w-full max-w-xl rounded-2xl border border-[#D4CBBC] bg-white p-6 text-[#1C1917]"
      >
        <div className="flex items-start justify-between gap-4">
          <h1 id="ai-memo-title" className="text-base font-bold text-[#1C1917]">
            {memo?.title ?? 'Executive Authorization Memo'}
          </h1>
          <form method="dialog">
            <button
              type="submit"
              aria-label="Close memo modal"
              className="rounded-lg border border-[#D4CBBC] p-1.5 text-[#57534E] hover:bg-[#F4F1EA]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>

        {memo && (
          <div className="mt-4 space-y-3 text-xs">
            <div className="font-mono-code text-[11px] text-[#8C5A2B]">
              {memo.mode} · {memo.modelUsed}
            </div>
            <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-[#E5DFD3] bg-[#FBFBF9] p-4 font-sans text-xs text-[#1C1917]">
              {memo.markdown}
            </pre>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void navigator.clipboard?.writeText(memo.markdown)}
                className="rounded-lg bg-[#7B2CBF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#6B21A8]"
              >
                Copy Markdown
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
