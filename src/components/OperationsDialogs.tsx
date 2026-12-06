import { useState, type RefObject } from 'react';
import { PackagePlus, Pill, X } from 'lucide-react';
import type { Facility, Medicine } from '../engine/types.js';

interface DispenseDialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>;
  facilities: Facility[];
  medicines: Medicine[];
  assignedFacilityId?: string;
  onSubmit: (payload: {
    facilityId: string;
    medicineId: string;
    quantity: number;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export function DispenseDialog({
  dialogRef,
  facilities,
  medicines,
  assignedFacilityId,
  onSubmit,
}: DispenseDialogProps) {
  const scopedFacilities = assignedFacilityId
    ? facilities.filter((f) => f.id === assignedFacilityId)
    : facilities;
  const [facilityId, setFacilityId] = useState(scopedFacilities[0]?.id ?? '');
  const [medicineId, setMedicineId] = useState(medicines[0]?.id ?? '');
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeFacilityId = facilityId || (scopedFacilities[0]?.id ?? '');
  const activeMedicineId = medicineId || (medicines[0]?.id ?? '');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await onSubmit({
        facilityId: activeFacilityId,
        medicineId: activeMedicineId,
        quantity,
      });
      if (!res.ok) {
        setError(res.error ?? 'Failed to record dispensing');
        return;
      }
      setQuantity(1);
      dialogRef.current?.close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="dispense-dialog-title"
      className="m-auto w-full max-w-md rounded-2xl border border-[#D4CBBC] bg-white p-6 text-[#1C1917]"
    >
      <div className="flex items-start justify-between gap-4">
        <h1 id="dispense-dialog-title" className="flex items-center gap-2 text-base font-bold">
          <Pill className="h-4 w-4 text-[#7B2CBF]" aria-hidden="true" />
          Log Daily Dispensing
        </h1>
        <form method="dialog">
          <button
            type="submit"
            aria-label="Close dispense dialog"
            className="rounded-lg border border-[#D4CBBC] p-1.5 text-[#57534E] hover:bg-[#F4F1EA]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
        <div>
          <label htmlFor="dispense-fac" className="block font-medium text-[#57534E]">
            Facility
          </label>
          <select
            id="dispense-fac"
            value={activeFacilityId}
            onChange={(e) => setFacilityId(e.target.value)}
            disabled={Boolean(assignedFacilityId)}
            className="mt-1 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 text-sm"
          >
            {scopedFacilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="dispense-med" className="block font-medium text-[#57534E]">
            Medicine
          </label>
          <select
            id="dispense-med"
            value={activeMedicineId}
            onChange={(e) => setMedicineId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 text-sm"
          >
            {medicines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="dispense-qty" className="block font-medium text-[#57534E]">
            Units Dispensed (FEFO deduction)
          </label>
          <input
            id="dispense-qty"
            type="number"
            min={1}
            required
            value={quantity}
            onChange={(e) => setQuantity(Number(e.target.value))}
            className="mt-1 w-full rounded-lg border border-[#D4CBBC] px-3 py-2 text-sm tabular-nums"
          />
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 font-semibold text-[#57534E] hover:bg-[#F4F1EA]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-[#7B2CBF] px-3.5 py-1.5 font-semibold text-white hover:bg-[#6B21A8] disabled:opacity-50"
          >
            Record Dispense
          </button>
        </div>
      </form>
    </dialog>
  );
}

interface ReceiveBatchDialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>;
  facilities: Facility[];
  medicines: Medicine[];
  currentSimDay: number;
  assignedFacilityId?: string;
  onSubmit: (payload: {
    facilityId: string;
    medicineId: string;
    batchId: string;
    quantity: number;
    expiryDay: number;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export function ReceiveBatchDialog({
  dialogRef,
  facilities,
  medicines,
  currentSimDay,
  assignedFacilityId,
  onSubmit,
}: ReceiveBatchDialogProps) {
  const scopedFacilities = assignedFacilityId
    ? facilities.filter((f) => f.id === assignedFacilityId)
    : facilities;
  const [facilityId, setFacilityId] = useState(scopedFacilities[0]?.id ?? '');
  const [medicineId, setMedicineId] = useState(medicines[0]?.id ?? '');
  const [batchId, setBatchId] = useState('');
  const [quantity, setQuantity] = useState(25);
  const [expiryDay, setExpiryDay] = useState(currentSimDay + 60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeFacilityId = facilityId || (scopedFacilities[0]?.id ?? '');
  const activeMedicineId = medicineId || (medicines[0]?.id ?? '');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await onSubmit({
        facilityId: activeFacilityId,
        medicineId: activeMedicineId,
        batchId: batchId.trim(),
        quantity,
        expiryDay,
      });
      if (!res.ok) {
        setError(res.error ?? 'Failed to receive batch');
        return;
      }
      setBatchId('');
      dialogRef.current?.close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="receive-batch-dialog-title"
      className="m-auto w-full max-w-md rounded-2xl border border-[#D4CBBC] bg-white p-6 text-[#1C1917]"
    >
      <div className="flex items-start justify-between gap-4">
        <h1 id="receive-batch-dialog-title" className="flex items-center gap-2 text-base font-bold">
          <PackagePlus className="h-4 w-4 text-[#7B2CBF]" aria-hidden="true" />
          Receive Supplier Batch
        </h1>
        <form method="dialog">
          <button
            type="submit"
            aria-label="Close receive batch dialog"
            className="rounded-lg border border-[#D4CBBC] p-1.5 text-[#57534E] hover:bg-[#F4F1EA]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3 text-xs">
        <div>
          <label htmlFor="receive-fac" className="block font-medium text-[#57534E]">
            Receiving Facility
          </label>
          <select
            id="receive-fac"
            value={activeFacilityId}
            onChange={(e) => setFacilityId(e.target.value)}
            disabled={Boolean(assignedFacilityId)}
            className="mt-1 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 text-sm"
          >
            {scopedFacilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="receive-med" className="block font-medium text-[#57534E]">
            Medicine
          </label>
          <select
            id="receive-med"
            value={activeMedicineId}
            onChange={(e) => setMedicineId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 text-sm"
          >
            {medicines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="receive-lot" className="block font-medium text-[#57534E]">
              Batch / Lot ID
            </label>
            <input
              id="receive-lot"
              type="text"
              required
              placeholder="LOT-2026-01"
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D4CBBC] px-3 py-2 font-mono-code text-sm"
            />
          </div>
          <div>
            <label htmlFor="receive-qty" className="block font-medium text-[#57534E]">
              Quantity
            </label>
            <input
              id="receive-qty"
              type="number"
              min={1}
              required
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[#D4CBBC] px-3 py-2 text-sm tabular-nums"
            />
          </div>
        </div>

        <div>
          <label htmlFor="receive-exp" className="block font-medium text-[#57534E]">
            Expiry Day (relative to Day {currentSimDay})
          </label>
          <input
            id="receive-exp"
            type="number"
            min={currentSimDay + 1}
            required
            value={expiryDay}
            onChange={(e) => setExpiryDay(Number(e.target.value))}
            className="mt-1 w-full rounded-lg border border-[#D4CBBC] px-3 py-2 text-sm tabular-nums"
          />
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 font-semibold text-[#57534E] hover:bg-[#F4F1EA]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-[#7B2CBF] px-3.5 py-1.5 font-semibold text-white hover:bg-[#6B21A8] disabled:opacity-50"
          >
            Add to Stock
          </button>
        </div>
      </form>
    </dialog>
  );
}
