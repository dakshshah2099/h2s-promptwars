import type {
  InTransitShipment,
  NetworkDataset,
  ScheduledPurchaseOrder,
} from './types.js';

export type ShockPayload =
  | { type: 'DEMAND_SPIKE'; medicineId?: string; facilityId?: string; multiplier?: number }
  | { type: 'SUPPLIER_DELAY'; medicineId: string; extraDays?: number }
  | { type: 'ROUTE_DISRUPTION'; fromFacilityId: string; toFacilityId: string }
  | { type: 'BATCH_SPOILAGE'; facilityId?: string; medicineId?: string; spoilageFraction?: number };

export interface ShockResult {
  dataset: NetworkDataset;
  inTransit: InTransitShipment[];
  scheduledOrders: ScheduledPurchaseOrder[];
  delayedShipmentsCount: number;
  summary: string;
}

export function applyShockEvent(
  dataset: NetworkDataset,
  inTransit: InTransitShipment[],
  scheduledOrders: ScheduledPurchaseOrder[],
  shock: ShockPayload,
): ShockResult {
  if (shock.type === 'DEMAND_SPIKE') {
    const mult = shock.multiplier ?? 1.75;
    const nextConsumption = dataset.consumption.map((rec) => {
      const matchFac = !shock.facilityId || rec.facilityId === shock.facilityId;
      const matchMed = !shock.medicineId || rec.medicineId === shock.medicineId;
      if (!matchFac || !matchMed) return rec;
      const tailCount = Math.min(5, rec.dailyHistory.length);
      const head = rec.dailyHistory.slice(0, rec.dailyHistory.length - tailCount);
      const spikedTail = rec.dailyHistory
        .slice(-tailCount)
        .map((v) => Number((v * mult).toFixed(2)));
      return { ...rec, dailyHistory: [...head, ...spikedTail] };
    });

    return {
      dataset: { ...dataset, consumption: nextConsumption },
      inTransit,
      scheduledOrders,
      delayedShipmentsCount: 0,
      summary: `Injected Demand Spike (${mult}x) on ${shock.facilityId ?? 'all facilities'} / ${shock.medicineId ?? 'all medicines'}`,
    };
  }

  if (shock.type === 'SUPPLIER_DELAY') {
    const extra = shock.extraDays ?? 5;
    const nextMedicines = dataset.medicines.map((m) =>
      m.id === shock.medicineId
        ? { ...m, supplierLeadTimeDays: m.supplierLeadTimeDays + extra }
        : m,
    );
    const nextOrders = scheduledOrders.map((o) =>
      o.medicineId === shock.medicineId ? { ...o, arrivalDay: o.arrivalDay + extra } : o,
    );

    return {
      dataset: { ...dataset, medicines: nextMedicines },
      inTransit,
      scheduledOrders: nextOrders,
      delayedShipmentsCount: 0,
      summary: `Injected Supplier Delay (+${extra}d lead time) on ${shock.medicineId}`,
    };
  }

  if (shock.type === 'BATCH_SPOILAGE') {
    const fraction = Math.min(1, Math.max(0.05, shock.spoilageFraction ?? 0.5));
    let spoiledUnits = 0;
    const nextBatches = dataset.batches
      .map((b) => {
        const matchFac = !shock.facilityId || b.facilityId === shock.facilityId;
        const matchMed = !shock.medicineId || b.medicineId === shock.medicineId;
        if (!matchFac || !matchMed || b.quantity <= 0) return b;
        const loss = Math.min(b.quantity, Math.max(1, Math.round(b.quantity * fraction)));
        spoiledUnits += loss;
        return { ...b, quantity: b.quantity - loss };
      })
      .filter((b) => b.quantity > 0);

    return {
      dataset: { ...dataset, batches: nextBatches },
      inTransit,
      scheduledOrders,
      delayedShipmentsCount: 0,
      summary: `Batch Spoilage destroyed ${spoiledUnits}u (${Math.round(fraction * 100)}%) at ${shock.facilityId ?? 'all facilities'} / ${shock.medicineId ?? 'all medicines'}`,
    };
  }

  // ROUTE_DISRUPTION: block new proposals on route + delay active in-transit shipments by +2 days
  const nextRoutes = dataset.routes.map((r) =>
    r.fromFacilityId === shock.fromFacilityId && r.toFacilityId === shock.toFacilityId
      ? { ...r, disrupted: true }
      : r,
  );

  let delayedCount = 0;
  const nextTransit = inTransit.map((s) => {
    if (s.fromFacilityId === shock.fromFacilityId && s.toFacilityId === shock.toFacilityId) {
      delayedCount += 1;
      return { ...s, arrivalDay: s.arrivalDay + 2, delayedDays: s.delayedDays + 2 };
    }
    return s;
  });

  return {
    dataset: { ...dataset, routes: nextRoutes },
    inTransit: nextTransit,
    scheduledOrders,
    delayedShipmentsCount: delayedCount,
    summary: `Disrupted route ${shock.fromFacilityId} -> ${shock.toFacilityId} (delayed ${delayedCount} active in-transit shipments by +2d)`,
  };
}
