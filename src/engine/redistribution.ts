import type {
  FacilityMedicineForecast,
  InTransitShipment,
  Medicine,
  NetworkDataset,
  TransferProposal,
} from './types.js';

const DONOR_SAFETY_DAYS = 10;
const RECIPIENT_TARGET_DAYS = 18;
const RECIPIENT_TRIGGER_DAYS = 14;
const MIN_TRANSFER_LEG_UNITS = 2;
const CRITICALITY_WEIGHT = {
  LIFE_SAVING: 3,
  ESSENTIAL: 2,
  STANDARD: 1,
} as const;

export function generateTransferProposals(
  dataset: NetworkDataset,
  forecasts: FacilityMedicineForecast[],
  inTransit: InTransitShipment[] = [],
  rejectedPairs: string[] = [],
): TransferProposal[] {
  const facilityMap = new Map(dataset.facilities.map((f) => [f.id, f]));
  const rejectedSet = new Set(rejectedPairs);
  const proposals: TransferProposal[] = [];

  const onHandByFac = new Map<string, number>();
  for (const b of dataset.batches) {
    onHandByFac.set(b.facilityId, (onHandByFac.get(b.facilityId) ?? 0) + b.quantity);
  }
  const inboundByFac = new Map<string, number>();
  const inboundByFacMed = new Map<string, number>();
  for (const s of inTransit) {
    inboundByFac.set(s.toFacilityId, (inboundByFac.get(s.toFacilityId) ?? 0) + s.quantity);
    const fmKey = `${s.toFacilityId}::${s.medicineId}`;
    inboundByFacMed.set(fmKey, (inboundByFacMed.get(fmKey) ?? 0) + s.quantity);
  }
  const routeMap = new Map<string, (typeof dataset.routes)[number]>();
  for (const r of dataset.routes) {
    if (!r.disrupted) {
      routeMap.set(`${r.fromFacilityId}::${r.toFacilityId}`, r);
    }
  }
  const forecastsByMed = new Map<string, FacilityMedicineForecast[]>();
  for (const f of forecasts) {
    const list = forecastsByMed.get(f.medicineId);
    if (list) list.push(f);
    else forecastsByMed.set(f.medicineId, [f]);
  }

  const facilityHeadroom = new Map<string, number>();
  for (const fac of dataset.facilities) {
    const onHand = onHandByFac.get(fac.id) ?? 0;
    const inbound = inboundByFac.get(fac.id) ?? 0;
    facilityHeadroom.set(fac.id, Math.max(0, fac.maxStorageUnits - onHand - inbound));
  }

  for (const med of dataset.medicines) {
    const medForecasts = forecastsByMed.get(med.id) ?? [];

    const recipients = medForecasts
      .map((f) => {
        const inboundQty = inboundByFacMed.get(`${f.facilityId}::${med.id}`) ?? 0;
        const effectiveStock = f.usableStock + inboundQty;
        const effectiveDays = Number((effectiveStock / Math.max(0.1, f.avgDailyDemand)).toFixed(1));
        const deficitUnits = Math.max(
          0,
          Math.ceil(RECIPIENT_TARGET_DAYS * f.avgDailyDemand - effectiveStock),
        );
        return { forecast: f, inboundQty, effectiveStock, effectiveDays, deficitUnits };
      })
      .filter((r) => r.effectiveDays < RECIPIENT_TRIGGER_DAYS && r.deficitUnits >= 1)
      .sort((a, b) => a.effectiveDays - b.effectiveDays);

    if (recipients.length === 0) continue;

    // Build donor batch pools: expiring At-Risk units first, then surplus above 10-day safety floor
    const donorPools = medForecasts.map((f) => {
      const safetyFloorUnits = DONOR_SAFETY_DAYS * f.avgDailyDemand;
      const surplusAboveFloor = Math.max(0, Math.floor(f.usableStock - safetyFloorUnits));
      const totalDonatable = Math.floor(f.atRiskStock) + surplusAboveFloor;

      const batchPools = f.batches.map((b) => ({
        batch: b,
        remainingAvailable: b.quantity,
        atRiskRemaining: Math.floor(b.atRiskUnits),
      }));

      return {
        forecast: f,
        donatableRemaining: totalDonatable,
        onHandRemaining: f.onHandStock,
        batchPools,
      };
    });

    for (const rec of recipients) {
      let stillNeeded = rec.deficitUnits;
      let recEffectiveStock = rec.effectiveStock;
      let recHeadroom = facilityHeadroom.get(rec.forecast.facilityId) ?? Infinity;
      const batchLegCounts = new Map<string, number>();
      const recFac = facilityMap.get(rec.forecast.facilityId);

      while (stillNeeded > 0 && recHeadroom >= 1) {
        const recEffectiveDays = Number(
          (recEffectiveStock / Math.max(0.1, rec.forecast.avgDailyDemand)).toFixed(1),
        );

        const candidates: Array<{
          proposal: TransferProposal;
          donorIdx: number;
          batchIdx: number;
          batchKey: string;
          qty: number;
          atRiskUsed: number;
        }> = [];

        for (let dIdx = 0; dIdx < donorPools.length; dIdx++) {
          const donor = donorPools[dIdx]!;
          if (donor.forecast.facilityId === rec.forecast.facilityId) continue;
          if (donor.donatableRemaining < 1) continue;

          const pairKey = `${donor.forecast.facilityId}::${rec.forecast.facilityId}::${med.id}`;
          if (rejectedSet.has(pairKey)) continue;

          const route = routeMap.get(`${donor.forecast.facilityId}::${rec.forecast.facilityId}`);
          if (!route) continue;

          const donorFac = facilityMap.get(donor.forecast.facilityId);
          const coldChainCapable =
            route.coldChainCapable &&
            Boolean(donorFac?.coldChainEnabled) &&
            Boolean(recFac?.coldChainEnabled);
          if (med.requiresColdChain && !coldChainCapable) continue;

          for (let bIdx = 0; bIdx < donor.batchPools.length; bIdx++) {
            const bp = donor.batchPools[bIdx]!;
            if (bp.remainingAvailable < 1) continue;

            const batchKey = `${donor.forecast.facilityId}::${bp.batch.id}`;
            const legNum = (batchLegCounts.get(batchKey) ?? 0) + 1;

            const remainingShelf = bp.batch.expiryDay - dataset.currentSimDay;
            if (remainingShelf <= route.transitDays + 2) continue;

            const recipientConsumableBeforeExpiry = Math.floor(
              (remainingShelf - route.transitDays) * rec.forecast.avgDailyDemand,
            );
            if (recipientConsumableBeforeExpiry < 1) continue;

            const qty = Math.min(
              stillNeeded,
              donor.donatableRemaining,
              bp.remainingAvailable,
              route.maxTransferUnits,
              recipientConsumableBeforeExpiry,
              recHeadroom,
            );
            if (qty < MIN_TRANSFER_LEG_UNITS) continue;

            const atRiskUsed = Math.min(qty, bp.atRiskRemaining);
            const wasteValueRescued = Number((atRiskUsed * med.unitCost).toFixed(2));
            const transportCost = Number((qty * route.costPerUnit).toFixed(2));
            const recipientPostDays = Number(
              (
                recEffectiveDays +
                qty / Math.max(0.1, rec.forecast.avgDailyDemand)
              ).toFixed(1),
            );
            const stockoutDaysSaved = Number(
              Math.max(0, recipientPostDays - recEffectiveDays).toFixed(1),
            );
            const donorPreDays = Number(
              (donor.onHandRemaining / Math.max(0.1, donor.forecast.avgDailyDemand)).toFixed(1),
            );
            const donorPostStock = Math.max(0, donor.onHandRemaining - qty);
            const donorPostDays = Number(
              (donorPostStock / Math.max(0.1, donor.forecast.avgDailyDemand)).toFixed(1),
            );

            const critWeight = CRITICALITY_WEIGHT[med.criticality];
            const score = Number(
              (
                stockoutDaysSaved * critWeight * 15 +
                wasteValueRescued * 0.5 -
                transportCost
              ).toFixed(2),
            );

            const proposal: TransferProposal = {
              id: `prop-${donor.forecast.facilityId}-${rec.forecast.facilityId}-${med.id}-${bp.batch.id}${legNum > 1 ? `-leg${legNum}` : ''}`,
              fromFacilityId: donor.forecast.facilityId,
              fromFacilityName: donor.forecast.facilityName,
              toFacilityId: rec.forecast.facilityId,
              toFacilityName: rec.forecast.facilityName,
              medicineId: med.id,
              medicineName: med.name,
              batchId: bp.batch.id,
              quantity: qty,
              transitDays: route.transitDays,
              transportCost,
              wasteUnitsRescued: atRiskUsed,
              wasteValueRescued,
              stockoutDaysSaved,
              donorPreDays,
              donorPostDays,
              recipientPreDays: recEffectiveDays,
              recipientPostDays,
              score,
              constraints: {
                coldChainOk: !med.requiresColdChain || coldChainCapable,
                shelfLifeOk: remainingShelf > route.transitDays + 2,
                donorSafeOk: true,
                capacityOk: qty <= route.maxTransferUnits && qty <= recHeadroom,
              },
              reasoning:
                atRiskUsed > 0
                  ? `Moves ${qty} units from expiring Batch ${bp.batch.id} (${remainingShelf}d left) to cover ${rec.forecast.facilityName}'s ${recEffectiveDays}d supply gap, extending coverage to ${recipientPostDays}d and rescuing ${atRiskUsed} At-Risk units ($${wasteValueRescued}).`
                  : `Transfers ${qty} surplus units from ${donor.forecast.facilityName} (retaining ${donorPostDays}d local buffer) to extend ${rec.forecast.facilityName} coverage from ${recEffectiveDays}d to ${recipientPostDays}d.`,
            };

            candidates.push({ proposal, donorIdx: dIdx, batchIdx: bIdx, batchKey, qty, atRiskUsed });
          }
        }

        if (candidates.length === 0) break;
        let best = candidates[0]!;
        for (let i = 1; i < candidates.length; i++) {
          if (candidates[i]!.proposal.score > best.proposal.score) {
            best = candidates[i]!;
          }
        }
        proposals.push(best.proposal);
        batchLegCounts.set(best.batchKey, (batchLegCounts.get(best.batchKey) ?? 0) + 1);
        const donor = donorPools[best.donorIdx]!;
        const bp = donor.batchPools[best.batchIdx]!;
        donor.donatableRemaining -= best.qty;
        donor.onHandRemaining = Math.max(0, donor.onHandRemaining - best.qty);
        bp.remainingAvailable -= best.qty;
        bp.atRiskRemaining = Math.max(0, bp.atRiskRemaining - best.atRiskUsed);
        stillNeeded -= best.qty;
        recEffectiveStock += best.qty;
        recHeadroom -= best.qty;
        facilityHeadroom.set(rec.forecast.facilityId, recHeadroom);
        facilityHeadroom.set(
          donor.forecast.facilityId,
          (facilityHeadroom.get(donor.forecast.facilityId) ?? 0) + best.qty,
        );
      }
    }
  }

  return proposals.sort((a, b) => b.score - a.score);
}

export function validateTransferQuantity(
  dataset: NetworkDataset,
  forecasts: FacilityMedicineForecast[],
  proposal: TransferProposal,
  requestedQty: number,
  med: Medicine,
  inTransit: InTransitShipment[] = [],
): { valid: boolean; reason?: string } {
  if (!Number.isInteger(requestedQty) || requestedQty < 1) {
    return { valid: false, reason: 'Quantity must be a positive integer.' };
  }
  const route = dataset.routes.find(
    (r) =>
      !r.disrupted &&
      r.fromFacilityId === proposal.fromFacilityId &&
      r.toFacilityId === proposal.toFacilityId,
  );
  if (!route) {
    return { valid: false, reason: 'Transport Route is unavailable or disrupted.' };
  }
  const donorFacility = dataset.facilities.find((f) => f.id === proposal.fromFacilityId);
  const recFacility = dataset.facilities.find((f) => f.id === proposal.toFacilityId);
  const coldChainCapable =
    route.coldChainCapable &&
    Boolean(donorFacility?.coldChainEnabled) &&
    Boolean(recFacility?.coldChainEnabled);
  if (med.requiresColdChain && !coldChainCapable) {
    return { valid: false, reason: 'Route or facility does not support cold-chain transport.' };
  }
  if (requestedQty > route.maxTransferUnits) {
    return { valid: false, reason: `Exceeds route capacity (${route.maxTransferUnits} units).` };
  }

  if (recFacility) {
    const recOnHand = dataset.batches
      .filter((b) => b.facilityId === recFacility.id)
      .reduce((sum, b) => sum + b.quantity, 0);
    const recInbound = inTransit
      .filter((s) => s.toFacilityId === recFacility.id)
      .reduce((sum, s) => sum + s.quantity, 0);
    const recHeadroom = Math.max(0, recFacility.maxStorageUnits - recOnHand - recInbound);
    if (requestedQty > recHeadroom) {
      return {
        valid: false,
        reason: `Exceeds recipient storage capacity (${recHeadroom} units headroom at ${recFacility.name}).`,
      };
    }
  }

  const donor = forecasts.find(
    (f) => f.facilityId === proposal.fromFacilityId && f.medicineId === proposal.medicineId,
  );
  const batch = donor?.batches.find((b) => b.id === proposal.batchId);
  if (!donor || !batch || requestedQty > batch.quantity) {
    return { valid: false, reason: `Insufficient stock in Batch ${proposal.batchId}.` };
  }

  const remainingShelf = batch.expiryDay - dataset.currentSimDay;
  if (remainingShelf <= route.transitDays + 2) {
    return { valid: false, reason: 'Batch shelf-life is too short for transit.' };
  }

  const nonAtRiskTaken = Math.max(0, requestedQty - Math.floor(batch.atRiskUnits));
  const remainingUsable = donor.usableStock - nonAtRiskTaken;
  if (remainingUsable < DONOR_SAFETY_DAYS * donor.avgDailyDemand - 0.5) {
    return {
      valid: false,
      reason: `Violates ${DONOR_SAFETY_DAYS}-day Donor Safety Floor at ${donor.facilityName}.`,
    };
  }

  return { valid: true };
}
