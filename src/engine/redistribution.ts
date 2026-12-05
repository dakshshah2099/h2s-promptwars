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
  const medMap = new Map(dataset.medicines.map((m) => [m.id, m]));
  const rejectedSet = new Set(rejectedPairs);
  const proposals: TransferProposal[] = [];

  for (const med of dataset.medicines) {
    const medForecasts = forecasts.filter((f) => f.medicineId === med.id);

    const recipients = medForecasts
      .map((f) => {
        const inboundQty = inTransit
          .filter((s) => s.toFacilityId === f.facilityId && s.medicineId === med.id)
          .reduce((sum, s) => sum + s.quantity, 0);
        const effectiveStock = f.usableStock + inboundQty;
        const effectiveDays = Number((effectiveStock / Math.max(0.1, f.avgDailyDemand)).toFixed(1));
        const deficitUnits = Math.max(
          0,
          Math.ceil(RECIPIENT_TARGET_DAYS * f.avgDailyDemand - effectiveStock),
        );
        return { forecast: f, effectiveDays, deficitUnits };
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
        batchPools,
      };
    });

    for (const rec of recipients) {
      let stillNeeded = rec.deficitUnits;
      if (stillNeeded <= 0) continue;

      const candidates: Array<{
        proposal: TransferProposal;
        donorIdx: number;
        batchIdx: number;
        qty: number;
        atRiskUsed: number;
      }> = [];

      for (let dIdx = 0; dIdx < donorPools.length; dIdx++) {
        const donor = donorPools[dIdx]!;
        if (donor.forecast.facilityId === rec.forecast.facilityId) continue;
        if (donor.donatableRemaining < 1) continue;

        const pairKey = `${donor.forecast.facilityId}::${rec.forecast.facilityId}::${med.id}`;
        if (rejectedSet.has(pairKey)) continue;

        const route = dataset.routes.find(
          (r) =>
            !r.disrupted &&
            r.fromFacilityId === donor.forecast.facilityId &&
            r.toFacilityId === rec.forecast.facilityId,
        );
        if (!route) continue;
        if (med.requiresColdChain && !route.coldChainCapable) continue;

        for (let bIdx = 0; bIdx < donor.batchPools.length; bIdx++) {
          const bp = donor.batchPools[bIdx]!;
          if (bp.remainingAvailable < 1) continue;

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
          );
          if (qty < 1) continue;

          const atRiskUsed = Math.min(qty, bp.atRiskRemaining);
          const wasteValueRescued = Number((atRiskUsed * med.unitCost).toFixed(2));
          const transportCost = Number((qty * route.costPerUnit).toFixed(2));
          const recipientPostDays = Number(
            (
              rec.effectiveDays +
              qty / Math.max(0.1, rec.forecast.avgDailyDemand)
            ).toFixed(1),
          );
          const stockoutDaysSaved = Number(
            Math.max(0, recipientPostDays - rec.effectiveDays).toFixed(1),
          );
          const donorPostStock = Math.max(0, donor.forecast.onHandStock - qty);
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
            id: `prop-${donor.forecast.facilityId}-${rec.forecast.facilityId}-${med.id}-${bp.batch.id}`,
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
            donorPreDays: donor.forecast.daysOfSupply,
            donorPostDays,
            recipientPreDays: rec.effectiveDays,
            recipientPostDays,
            score,
            constraints: {
              coldChainOk: !med.requiresColdChain || route.coldChainCapable,
              shelfLifeOk: remainingShelf > route.transitDays + 2,
              donorSafeOk: true,
              capacityOk: qty <= route.maxTransferUnits,
            },
            reasoning:
              atRiskUsed > 0
                ? `Moves ${qty} units from expiring Batch ${bp.batch.id} (${remainingShelf}d left) to cover ${rec.forecast.facilityName}'s ${rec.effectiveDays}d supply gap, extending coverage to ${recipientPostDays}d and rescuing ${atRiskUsed} At-Risk units ($${wasteValueRescued}).`
                : `Transfers ${qty} surplus units from ${donor.forecast.facilityName} (retaining ${donorPostDays}d local buffer) to extend ${rec.forecast.facilityName} coverage from ${rec.effectiveDays}d to ${recipientPostDays}d.`,
          };

          candidates.push({ proposal, donorIdx: dIdx, batchIdx: bIdx, qty, atRiskUsed });
        }
      }

      candidates.sort((a, b) => b.proposal.score - a.proposal.score);
      const best = candidates[0];
      if (best) {
        proposals.push(best.proposal);
        const donor = donorPools[best.donorIdx]!;
        const bp = donor.batchPools[best.batchIdx]!;
        donor.donatableRemaining -= best.qty;
        bp.remainingAvailable -= best.qty;
        bp.atRiskRemaining = Math.max(0, bp.atRiskRemaining - best.atRiskUsed);
        stillNeeded -= best.qty;
      }
    }
  }

  void medMap;
  return proposals.sort((a, b) => b.score - a.score);
}

export function validateTransferQuantity(
  dataset: NetworkDataset,
  forecasts: FacilityMedicineForecast[],
  proposal: TransferProposal,
  requestedQty: number,
  med: Medicine,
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
  if (med.requiresColdChain && !route.coldChainCapable) {
    return { valid: false, reason: 'Route does not support cold-chain transport.' };
  }
  if (requestedQty > route.maxTransferUnits) {
    return { valid: false, reason: `Exceeds route capacity (${route.maxTransferUnits} units).` };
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
