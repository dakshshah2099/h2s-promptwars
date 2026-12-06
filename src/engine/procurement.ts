import type {
  FacilityMedicineForecast,
  InTransitShipment,
  NetworkDataset,
  ProcurementRecommendation,
  ScheduledPurchaseOrder,
  TransferProposal,
} from './types.js';

const REVIEW_COVERAGE_DAYS = 14;

export function generateProcurementPlan(
  dataset: NetworkDataset,
  forecasts: FacilityMedicineForecast[],
  proposals: TransferProposal[],
  inTransit: InTransitShipment[] = [],
  scheduledOrders: ScheduledPurchaseOrder[] = [],
): ProcurementRecommendation[] {
  const medMap = new Map(dataset.medicines.map((m) => [m.id, m]));
  const inTransitByKey = new Map<string, InTransitShipment[]>();
  for (const s of inTransit) {
    const key = `${s.toFacilityId}::${s.medicineId}`;
    const list = inTransitByKey.get(key);
    if (list) list.push(s);
    else inTransitByKey.set(key, [s]);
  }
  const proposalsByKey = new Map<string, TransferProposal[]>();
  for (const p of proposals) {
    const key = `${p.toFacilityId}::${p.medicineId}`;
    const list = proposalsByKey.get(key);
    if (list) list.push(p);
    else proposalsByKey.set(key, [p]);
  }
  const ordersByKey = new Map<string, ScheduledPurchaseOrder[]>();
  for (const po of scheduledOrders) {
    const key = `${po.facilityId}::${po.medicineId}`;
    const list = ordersByKey.get(key);
    if (list) list.push(po);
    else ordersByKey.set(key, [po]);
  }
  const recs: ProcurementRecommendation[] = [];

  for (const f of forecasts) {
    const med = medMap.get(f.medicineId);
    if (!med) continue;

    const leadTimeDays = med.supplierLeadTimeDays;
    const safetyStock = 1.645 * f.demandStdDev * Math.sqrt(leadTimeDays);
    const reorderPoint = Math.ceil(f.avgDailyDemand * leadTimeDays + safetyStock);
    const targetOrderUpTo = Math.ceil(
      f.avgDailyDemand * (leadTimeDays + REVIEW_COVERAGE_DAYS) + safetyStock,
    );

    const arrivesInTime = (arrivalDay: number) =>
      f.predictedStockoutDay === null || arrivalDay <= Math.ceil(f.predictedStockoutDay);

    const key = `${f.facilityId}::${med.id}`;
    const inTransitInbound = (inTransitByKey.get(key) ?? [])
      .filter((s) => arrivesInTime(s.arrivalDay))
      .reduce((sum, s) => sum + s.quantity, 0);

    const pendingRedistributionInbound = (proposalsByKey.get(key) ?? [])
      .filter((p) => arrivesInTime(dataset.currentSimDay + p.transitDays))
      .reduce((sum, p) => sum + p.quantity, 0);

    const scheduledPoInbound = (ordersByKey.get(key) ?? [])
      .filter((po) => arrivesInTime(po.arrivalDay))
      .reduce((sum, po) => sum + po.quantity, 0);

    const netPosition = Number(
      (
        f.usableStock +
        inTransitInbound +
        pendingRedistributionInbound +
        scheduledPoInbound
      ).toFixed(1),
    );

    if (netPosition > reorderPoint) continue;

    const netOrderNeeded = Math.max(0, targetOrderUpTo - netPosition);
    if (netOrderNeeded < 1) continue;

    const recommendedOrderQty = Math.max(med.minOrderQty, Math.ceil(netOrderNeeded));
    const grossWithoutRedistribution = Math.max(
      0,
      targetOrderUpTo - (f.usableStock + scheduledPoInbound),
    );
    const offsetByRedistributionUnits = Math.max(
      0,
      Math.round(grossWithoutRedistribution - netOrderNeeded),
    );

    const urgency = f.daysOfSupply < leadTimeDays ? 'EXPEDITE' : 'STANDARD';
    const expectedArrivalDay = dataset.currentSimDay + leadTimeDays;
    const estimatedCost = Number((recommendedOrderQty * med.unitCost).toFixed(2));

    const offsetNote =
      offsetByRedistributionUnits > 0
        ? ` Reduced by ${offsetByRedistributionUnits}u via inbound/pending redistribution.`
        : '';

    recs.push({
      id: `po-rec-${f.facilityId}-${f.medicineId}`,
      facilityId: f.facilityId,
      facilityName: f.facilityName,
      medicineId: f.medicineId,
      medicineName: f.medicineName,
      avgDailyDemand: f.avgDailyDemand,
      leadTimeDays,
      reorderPoint,
      usableOnHand: f.usableStock,
      inTransitInbound,
      pendingRedistributionInbound,
      scheduledPoInbound,
      netPosition,
      recommendedOrderQty,
      offsetByRedistributionUnits,
      estimatedCost,
      urgency,
      expectedArrivalDay,
      reasoning: `Net position (${netPosition}u) is below ROP (${reorderPoint}u) for ${leadTimeDays}d supplier lead time.${offsetNote}`,
    });
  }

  return recs.sort((a, b) => {
    if (a.urgency !== b.urgency) return a.urgency === 'EXPEDITE' ? -1 : 1;
    return b.estimatedCost - a.estimatedCost;
  });
}
