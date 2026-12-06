import type {
  Batch,
  ConsumptionRecord,
  InTransitShipment,
  NetworkDataset,
} from './types.js';

export interface DispenseResult {
  dataset: NetworkDataset;
  dispensedUnits: number;
  unfulfilledUnits: number;
}

export function recordDispensing(
  dataset: NetworkDataset,
  input: {
    facilityId: string;
    medicineId: string;
    quantity: number;
    batchId?: string;
  },
): DispenseResult {
  const requested = Math.max(0, Math.round(input.quantity));
  if (requested === 0) {
    return { dataset, dispensedUnits: 0, unfulfilledUnits: 0 };
  }

  let remaining = requested;
  const batches: Batch[] = dataset.batches.map((b) => ({ ...b }));

  const candidates = batches
    .filter(
      (b) =>
        b.facilityId === input.facilityId &&
        b.medicineId === input.medicineId &&
        b.quantity > 0 &&
        (!input.batchId || b.id === input.batchId),
    )
    .sort((a, b) => a.expiryDay - b.expiryDay);

  for (const batch of candidates) {
    if (remaining <= 0) break;
    const take = Math.min(batch.quantity, remaining);
    batch.quantity -= take;
    remaining -= take;
  }

  const dispensedUnits = requested - remaining;
  const nextBatches = batches.filter((b) => b.quantity > 0);

  const consumption: ConsumptionRecord[] = dataset.consumption.map((c) => ({
    ...c,
    dailyHistory: [...c.dailyHistory],
  }));

  if (dispensedUnits > 0) {
    const existing = consumption.find(
      (c) => c.facilityId === input.facilityId && c.medicineId === input.medicineId,
    );
    if (existing) {
      if (existing.lastDispenseDay === dataset.currentSimDay && existing.dailyHistory.length > 0) {
        const lastIdx = existing.dailyHistory.length - 1;
        existing.dailyHistory[lastIdx] = (existing.dailyHistory[lastIdx] ?? 0) + dispensedUnits;
      } else {
        existing.dailyHistory = [...existing.dailyHistory.slice(-29), dispensedUnits];
        existing.lastDispenseDay = dataset.currentSimDay;
      }
    } else {
      consumption.push({
        facilityId: input.facilityId,
        medicineId: input.medicineId,
        dailyHistory: [dispensedUnits],
        lastDispenseDay: dataset.currentSimDay,
      });
    }
  }

  return {
    dataset: {
      ...dataset,
      batches: nextBatches,
      consumption,
    },
    dispensedUnits,
    unfulfilledUnits: remaining,
  };
}

export function receiveBatch(
  dataset: NetworkDataset,
  input: {
    facilityId: string;
    medicineId: string;
    batchId: string;
    quantity: number;
    expiryDay: number;
  },
): NetworkDataset {
  const qty = Math.max(1, Math.round(input.quantity));
  const existing = dataset.batches.find(
    (b) =>
      b.id === input.batchId &&
      b.facilityId === input.facilityId &&
      b.medicineId === input.medicineId,
  );

  const nextBatches = existing
    ? dataset.batches.map((b) =>
        b === existing
          ? { ...b, quantity: b.quantity + qty, expiryDay: input.expiryDay }
          : b,
      )
    : [
        ...dataset.batches,
        {
          id: input.batchId,
          facilityId: input.facilityId,
          medicineId: input.medicineId,
          quantity: qty,
          expiryDay: input.expiryDay,
          receivedDay: dataset.currentSimDay,
        },
      ];

  return {
    ...dataset,
    batches: nextBatches,
  };
}

export function confirmTransferReceipt(
  dataset: NetworkDataset,
  inTransit: InTransitShipment[],
  shipmentId: string,
  receivedQty?: number,
): {
  dataset: NetworkDataset;
  inTransit: InTransitShipment[];
  shipment: InTransitShipment | null;
  receivedUnits: number;
  transitLossUnits: number;
} {
  const target = inTransit.find((s) => s.id === shipmentId) ?? null;
  if (!target) {
    return {
      dataset,
      inTransit,
      shipment: null,
      receivedUnits: 0,
      transitLossUnits: 0,
    };
  }

  const actualQty =
    receivedQty === undefined
      ? target.quantity
      : Math.min(target.quantity, Math.max(1, Math.round(receivedQty)));
  const transitLossUnits = Math.max(0, target.quantity - actualQty);

  const nextDataset = receiveBatch(dataset, {
    facilityId: target.toFacilityId,
    medicineId: target.medicineId,
    batchId: target.batchId,
    quantity: actualQty,
    expiryDay: target.expiryDay,
  });

  return {
    dataset: nextDataset,
    inTransit: inTransit.filter((s) => s.id !== shipmentId),
    shipment: target,
    receivedUnits: actualQty,
    transitLossUnits,
  };
}
