import { fitDampedHolt } from './forecast.js';
import type {
  Batch,
  InTransitShipment,
  NetworkDataset,
  ScheduledPurchaseOrder,
} from './types.js';

export interface StepResult {
  dataset: NetworkDataset;
  inTransit: InTransitShipment[];
  scheduledOrders: ScheduledPurchaseOrder[];
  deliveredShipments: number;
  deliveredOrders: number;
  expiredUnits: number;
  expiredValue: number;
}

export function advanceSimulationDays(
  initialDataset: NetworkDataset,
  initialInTransit: InTransitShipment[],
  initialOrders: ScheduledPurchaseOrder[],
  days: number,
): StepResult {
  let currentDay = initialDataset.currentSimDay;
  let batches: Batch[] = initialDataset.batches.map((b) => ({ ...b }));
  const consumption = initialDataset.consumption.map((c) => ({
    ...c,
    dailyHistory: [...c.dailyHistory],
  }));
  let inTransit = initialInTransit.map((s) => ({ ...s }));
  let scheduledOrders = initialOrders.map((o) => ({ ...o }));
  const medMap = new Map(initialDataset.medicines.map((m) => [m.id, m]));

  let deliveredShipments = 0;
  let deliveredOrders = 0;
  let expiredUnits = 0;
  let expiredValue = 0;

  for (let step = 0; step < days; step++) {
    currentDay += 1;

    // 1. Deliver arriving In-Transit Shipments
    const arrivingShipments = inTransit.filter((s) => s.arrivalDay <= currentDay);
    inTransit = inTransit.filter((s) => s.arrivalDay > currentDay);
    for (const shp of arrivingShipments) {
      deliveredShipments += 1;
      batches.push({
        id: `${shp.batchId}-T${currentDay}`,
        facilityId: shp.toFacilityId,
        medicineId: shp.medicineId,
        quantity: shp.quantity,
        expiryDay: shp.expiryDay,
        receivedDay: currentDay,
      });
    }

    // 2. Deliver arriving Scheduled Purchase Orders
    const arrivingOrders = scheduledOrders.filter((o) => o.arrivalDay <= currentDay);
    scheduledOrders = scheduledOrders.filter((o) => o.arrivalDay > currentDay);
    for (const po of arrivingOrders) {
      deliveredOrders += 1;
      batches.push({
        id: `PO-${po.id}`,
        facilityId: po.facilityId,
        medicineId: po.medicineId,
        quantity: po.quantity,
        expiryDay: currentDay + 90,
        receivedDay: currentDay,
      });
    }

    // 3. Expire batches reaching expiryDay <= currentDay
    const activeBatches: Batch[] = [];
    for (const b of batches) {
      if (b.quantity <= 0) continue;
      if (b.expiryDay <= currentDay) {
        expiredUnits += b.quantity;
        const med = medMap.get(b.medicineId);
        expiredValue += b.quantity * (med?.unitCost ?? 0);
      } else {
        activeBatches.push(b);
      }
    }
    batches = activeBatches;

    // 4. Consume daily demand in strict FEFO order
    const consMap = new Map(
      consumption.map((c) => [`${c.facilityId}::${c.medicineId}`, c]),
    );
    const batchesByKey = new Map<string, typeof batches>();
    for (const b of batches) {
      if (b.quantity <= 0) continue;
      const key = `${b.facilityId}::${b.medicineId}`;
      const list = batchesByKey.get(key);
      if (list) list.push(b);
      else batchesByKey.set(key, [b]);
    }
    for (const list of batchesByKey.values()) {
      list.sort((a, b) => a.expiryDay - b.expiryDay);
    }

    for (const fac of initialDataset.facilities) {
      for (const med of initialDataset.medicines) {
        const key = `${fac.id}::${med.id}`;
        const matching = batchesByKey.get(key) ?? [];
        let rec = consMap.get(key);
        if (!rec) {
          if (matching.length === 0) continue;
          rec = { facilityId: fac.id, medicineId: med.id, dailyHistory: [1] };
          consumption.push(rec);
          consMap.set(key, rec);
        }
        const fit = fitDampedHolt(rec.dailyHistory);
        const demanded = Math.max(0, Math.round(fit.avgDailyDemand));

        let remainingNeed = demanded;
        for (const b of matching) {
          if (remainingNeed <= 0) break;
          const take = Math.min(b.quantity, remainingNeed);
          b.quantity = Math.max(0, Math.round(b.quantity - take));
          remainingNeed = Math.max(0, Math.round(remainingNeed - take));
        }

        if (rec.dailyHistory.length >= 30) {
          rec.dailyHistory.shift();
        }
        rec.dailyHistory.push(demanded);
      }
    }

    batches = batches.filter((b) => b.quantity > 0.01);
  }

  return {
    dataset: {
      ...initialDataset,
      currentSimDay: currentDay,
      batches,
      consumption,
    },
    inTransit,
    scheduledOrders,
    deliveredShipments,
    deliveredOrders,
    expiredUnits: Math.round(expiredUnits),
    expiredValue: Number(expiredValue.toFixed(2)),
  };
}
