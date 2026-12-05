import { useState, type RefObject } from 'react';
import { X, Zap } from 'lucide-react';
import type { Facility, Medicine, TransportRoute } from '../engine/types.js';
import type { ShockPayload } from '../engine/shocks.js';

interface ShockDialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>;
  facilities: Facility[];
  medicines: Medicine[];
  routes: TransportRoute[];
  onSubmit: (shock: ShockPayload) => Promise<void>;
}

export function ShockDialog({
  dialogRef,
  facilities,
  medicines,
  routes,
  onSubmit,
}: ShockDialogProps) {
  const [shockType, setShockType] = useState<
    'DEMAND_SPIKE' | 'SUPPLIER_DELAY' | 'ROUTE_DISRUPTION' | 'BATCH_SPOILAGE'
  >('DEMAND_SPIKE');
  const [medicineId, setMedicineId] = useState<string>(medicines[0]?.id ?? '');
  const [facilityId, setFacilityId] = useState<string>('');
  const [routeKey, setRouteKey] = useState<string>(
    routes[0] ? `${routes[0].fromFacilityId}::${routes[0].toFacilityId}` : '',
  );
  const [busy, setBusy] = useState(false);

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (shockType === 'DEMAND_SPIKE') {
        await onSubmit({
          type: 'DEMAND_SPIKE',
          medicineId: medicineId || undefined,
          facilityId: facilityId || undefined,
          multiplier: 1.75,
        });
      } else if (shockType === 'SUPPLIER_DELAY') {
        await onSubmit({
          type: 'SUPPLIER_DELAY',
          medicineId: medicineId || (medicines[0]?.id ?? ''),
          extraDays: 5,
        });
      } else if (shockType === 'BATCH_SPOILAGE') {
        await onSubmit({
          type: 'BATCH_SPOILAGE',
          medicineId: medicineId || undefined,
          facilityId: facilityId || undefined,
          spoilageFraction: 0.5,
        });
      } else {
        const [fromFacilityId = '', toFacilityId = ''] = routeKey.split('::');
        await onSubmit({
          type: 'ROUTE_DISRUPTION',
          fromFacilityId,
          toFacilityId,
        });
      }
      dialogRef.current?.close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="shock-dialog-title"
      className="m-auto w-full max-w-md rounded-2xl border border-[#D4CBBC] bg-white p-6 text-[#1C1917]"
    >
      <div className="flex items-start justify-between gap-4">
        <h1 id="shock-dialog-title" className="flex items-center gap-2 text-base font-bold">
          <Zap className="h-4 w-4 text-amber-600" aria-hidden="true" />
          Inject Supply-Chain Shock
        </h1>
        <form method="dialog">
          <button
            type="submit"
            aria-label="Close shock dialog"
            className="rounded-lg border border-[#D4CBBC] p-1.5 text-[#57534E] hover:bg-[#F4F1EA]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>

      <form onSubmit={handleFormSubmit} className="mt-4 space-y-4 text-xs">
        <div>
          <label htmlFor="shock-type" className="block font-medium text-slate-700">
            Disruption Type
          </label>
          <select
            id="shock-type"
            value={shockType}
            onChange={(e) =>
              setShockType(
                e.target.value as
                  | 'DEMAND_SPIKE'
                  | 'SUPPLIER_DELAY'
                  | 'ROUTE_DISRUPTION'
                  | 'BATCH_SPOILAGE',
              )
            }
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="DEMAND_SPIKE">Demand Spike (+75% consumption)</option>
            <option value="SUPPLIER_DELAY">Supplier Lead-Time Delay (+5 days)</option>
            <option value="ROUTE_DISRUPTION">Route Disruption (blocks route &amp; +2d transit)</option>
            <option value="BATCH_SPOILAGE">Batch Spoilage (-50% batch stock)</option>
          </select>
        </div>

        {shockType !== 'ROUTE_DISRUPTION' ? (
          <>
            <div>
              <label htmlFor="shock-med" className="block font-medium text-slate-700">
                Target Medicine
              </label>
              <select
                id="shock-med"
                value={medicineId}
                onChange={(e) => setMedicineId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {(shockType === 'DEMAND_SPIKE' || shockType === 'BATCH_SPOILAGE') && (
                  <option value="">All Medicines</option>
                )}
                {medicines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            {(shockType === 'DEMAND_SPIKE' || shockType === 'BATCH_SPOILAGE') && (
              <div>
                <label htmlFor="shock-fac" className="block font-medium text-slate-700">
                  Target Facility
                </label>
                <select
                  id="shock-fac"
                  value={facilityId}
                  onChange={(e) => setFacilityId(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">All Facilities</option>
                  {facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        ) : (
          <div>
            <label htmlFor="shock-route" className="block font-medium text-slate-700">
              Target Transport Route
            </label>
            <select
              id="shock-route"
              value={routeKey}
              onChange={(e) => setRouteKey(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {routes.map((r) => {
                const key = `${r.fromFacilityId}::${r.toFacilityId}`;
                const fromName = facilities.find((f) => f.id === r.fromFacilityId)?.name ?? r.fromFacilityId;
                const toName = facilities.find((f) => f.id === r.toFacilityId)?.name ?? r.toFacilityId;
                return (
                  <option key={key} value={key}>
                    {fromName} → {toName}
                  </option>
                );
              })}
            </select>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-amber-600 px-3.5 py-1.5 font-medium text-white hover:bg-amber-700 disabled:opacity-50"
          >
            Trigger Shock
          </button>
        </div>
      </form>
    </dialog>
  );
}
