import { forecastFacilityMedicine } from './forecast.js';
import { analyzeExpiry } from './expiry.js';
import { generateTransferProposals } from './redistribution.js';
import { generateProcurementPlan } from './procurement.js';
import type {
  DecisionBriefing,
  ExpiryRiskItem,
  FacilityMedicineForecast,
  InTransitShipment,
  IntelligenceSnapshot,
  NetworkDataset,
  ProcurementRecommendation,
  ScheduledPurchaseOrder,
  TransferProposal,
} from './types.js';

export function buildCoreBriefings(
  forecasts: FacilityMedicineForecast[],
  expiryRisks: ExpiryRiskItem[],
  proposals: TransferProposal[] = [],
  procurement: ProcurementRecommendation[] = [],
): DecisionBriefing[] {
  const briefings: DecisionBriefing[] = [];

  for (const f of forecasts) {
    if (f.riskLevel !== 'CRITICAL' && f.riskLevel !== 'WARNING') continue;
    const trendPhrase =
      f.trendDirection === 'RISING'
        ? `rising +${f.trendPct}%`
        : f.trendDirection === 'FALLING'
          ? `easing ${f.trendPct}%`
          : 'steady';

    briefings.push({
      id: `brief-stockout-${f.facilityId}-${f.medicineId}`,
      severity: f.riskLevel === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
      category: 'STOCKOUT',
      title: `${f.facilityName} projected to run out of ${f.medicineName} in ${f.daysOfSupply} days`,
      rootCause: `On-Hand Stock is ${f.onHandStock} units against ${f.avgDailyDemand}/day projected demand (${trendPhrase}), leaving ${f.usableStock} usable units.`,
      affectedScope: `${f.facilityName} (${f.medicineName})`,
      recommendedAction:
        'Prioritize inbound Transfer Proposal from surplus/expiring partner facilities before issuing emergency procurement.',
      counterfactual: `Do Nothing: stockout in ${f.daysOfSupply} days. Act Now: cover deficit via network redistribution.`,
    });
  }

  for (const e of expiryRisks) {
    if (e.atRiskUnits <= 0) continue;
    briefings.push({
      id: `brief-expiry-${e.batchId}`,
      severity: e.urgency === 'CRITICAL' || e.urgency === 'HIGH' ? 'WARNING' : 'INFO',
      category: 'EXPIRY',
      title: `${e.atRiskUnits} units of ${e.medicineName} at ${e.facilityName} face expiry waste`,
      rootCause: `Batch ${e.batchId} (${e.quantity} units) expires in ${e.daysRemaining} days; local FEFO demand consumes only ${e.localConsumableUnits} units before expiry.`,
      affectedScope: `${e.facilityName} · Batch ${e.batchId}`,
      recommendedAction: `Redistribute ${e.atRiskUnits} At-Risk units to deficit facilities before Day ${e.expiryDay}.`,
      counterfactual: `Do Nothing: ${e.atRiskUnits} units ($${e.wasteValue}) spoil. Act Now: rescue expiring stock.`,
    });
  }

  for (const p of proposals) {
    briefings.push({
      id: `brief-redist-${p.id}`,
      severity: p.wasteUnitsRescued > 0 || p.recipientPreDays < 5 ? 'WARNING' : 'INFO',
      category: 'REDISTRIBUTION',
      title: `Transfer ${p.quantity}u ${p.medicineName}: ${p.fromFacilityName} → ${p.toFacilityName}`,
      rootCause: p.reasoning,
      affectedScope: `${p.fromFacilityName} → ${p.toFacilityName} · ${p.medicineName} (Batch ${p.batchId})`,
      recommendedAction: `Approve ${p.quantity}u transfer (${p.transitDays}d transit, $${p.transportCost} cost) to extend ${p.toFacilityName} from ${p.recipientPreDays}d to ${p.recipientPostDays}d.`,
      counterfactual: `Do Nothing: ${p.toFacilityName} remains at ${p.recipientPreDays}d supply${p.wasteUnitsRescued > 0 ? ` and ${p.wasteUnitsRescued}u ($${p.wasteValueRescued}) expire` : ''}. Act Now: +${p.stockoutDaysSaved}d coverage gained.`,
    });
  }

  for (const po of procurement) {
    briefings.push({
      id: `brief-proc-${po.id}`,
      severity: po.urgency === 'EXPEDITE' ? 'CRITICAL' : 'WARNING',
      category: 'PROCUREMENT',
      title: `${po.urgency === 'EXPEDITE' ? 'Expedite' : 'Schedule'} ${po.recommendedOrderQty}u ${po.medicineName} PO for ${po.facilityName}`,
      rootCause: po.reasoning,
      affectedScope: `${po.facilityName} · ${po.medicineName} (ETA Day ${po.expectedArrivalDay})`,
      recommendedAction: `Approve ${po.recommendedOrderQty}u purchase order ($${po.estimatedCost}) arriving Day ${po.expectedArrivalDay}.`,
      counterfactual: `Do Nothing: net position (${po.netPosition}u) stays below ROP (${po.reorderPoint}u). Act Now: restores buffer after ${po.leadTimeDays}d lead time.`,
    });
  }

  return briefings.sort((a, b) => {
    const rank = { CRITICAL: 0, WARNING: 1, INFO: 2 };
    return rank[a.severity] - rank[b.severity];
  });
}

let cachedIntelInput: {
  dataset: NetworkDataset;
  inTransit: InTransitShipment[];
  rejectedPairs: string[];
  scheduledOrders: ScheduledPurchaseOrder[];
  snapshot: IntelligenceSnapshot;
} | null = null;

export function analyzeCoreIntelligence(
  dataset: NetworkDataset,
  inTransit: InTransitShipment[] = [],
  rejectedPairs: string[] = [],
  scheduledOrders: ScheduledPurchaseOrder[] = [],
): IntelligenceSnapshot {
  if (
    cachedIntelInput &&
    cachedIntelInput.dataset === dataset &&
    cachedIntelInput.inTransit === inTransit &&
    cachedIntelInput.rejectedPairs === rejectedPairs &&
    cachedIntelInput.scheduledOrders === scheduledOrders
  ) {
    return cachedIntelInput.snapshot;
  }

  const batchesByKey = new Map<string, typeof dataset.batches>();
  for (const b of dataset.batches) {
    const key = `${b.facilityId}::${b.medicineId}`;
    const list = batchesByKey.get(key);
    if (list) list.push(b);
    else batchesByKey.set(key, [b]);
  }
  const consumptionByKey = new Map<string, (typeof dataset.consumption)[number]>();
  for (const c of dataset.consumption) {
    consumptionByKey.set(`${c.facilityId}::${c.medicineId}`, c);
  }

  const forecasts: FacilityMedicineForecast[] = [];

  for (const facility of dataset.facilities) {
    for (const medicine of dataset.medicines) {
      const key = `${facility.id}::${medicine.id}`;
      const batches = batchesByKey.get(key) ?? [];
      const record = consumptionByKey.get(key);
      if (!batches.some((b) => b.quantity > 0) && !record) continue;
      forecasts.push(
        forecastFacilityMedicine(
          facility,
          medicine,
          batches,
          record?.dailyHistory ?? [1],
          dataset.currentSimDay,
        ),
      );
    }
  }

  const expiryRisks = analyzeExpiry(forecasts, dataset.medicines);
  const proposals = generateTransferProposals(dataset, forecasts, inTransit, rejectedPairs);
  const procurement = generateProcurementPlan(
    dataset,
    forecasts,
    proposals,
    inTransit,
    scheduledOrders,
  );
  const briefings = buildCoreBriefings(forecasts, expiryRisks, proposals, procurement);

  const snapshot: IntelligenceSnapshot = {
    currentSimDay: dataset.currentSimDay,
    forecasts,
    expiryRisks,
    proposals,
    procurement,
    briefings,
    kpis: {
      criticalStockouts: forecasts.filter((f) => f.riskLevel === 'CRITICAL').length,
      warningStockouts: forecasts.filter((f) => f.riskLevel === 'WARNING').length,
      atRiskUnitsTotal: expiryRisks.reduce((sum, e) => sum + e.atRiskUnits, 0),
      atRiskValueTotal: Number(
        expiryRisks.reduce((sum, e) => sum + e.wasteValue, 0).toFixed(2),
      ),
      totalOnHandUnits: Math.round(forecasts.reduce((sum, f) => sum + f.onHandStock, 0)),
      potentialRescueUnits: proposals.reduce((sum, p) => sum + p.wasteUnitsRescued, 0),
    },
  };
  cachedIntelInput = { dataset, inTransit, rejectedPairs, scheduledOrders, snapshot };
  return snapshot;
}
