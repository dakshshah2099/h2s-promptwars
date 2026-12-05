import type {
  ExpiryRiskItem,
  ExpiryUrgency,
  FacilityMedicineForecast,
  Medicine,
} from './types.js';

function getUrgency(daysRemaining: number): ExpiryUrgency {
  if (daysRemaining <= 7) return 'CRITICAL';
  if (daysRemaining <= 21) return 'HIGH';
  if (daysRemaining <= 45) return 'MODERATE';
  return 'LOW';
}

export function analyzeExpiry(
  forecasts: FacilityMedicineForecast[],
  medicines: Medicine[],
): ExpiryRiskItem[] {
  const medMap = new Map(medicines.map((m) => [m.id, m]));
  const items: ExpiryRiskItem[] = [];

  for (const f of forecasts) {
    const med = medMap.get(f.medicineId);
    if (!med) continue;

    for (const batch of f.batches) {
      if (batch.atRiskUnits <= 0 && batch.daysRemaining > 45) continue;

      const atRiskUnits = Math.round(batch.atRiskUnits);
      const localConsumableUnits = Math.max(0, batch.quantity - atRiskUnits);
      const urgency = getUrgency(batch.daysRemaining);
      const recommendedAction =
        atRiskUnits > 0 && batch.daysRemaining > 3
          ? 'REDISTRIBUTE_SURPLUS'
          : batch.daysRemaining <= 14
            ? 'PRIORITY_FEFO_DISPENSE'
            : 'SUPPLIER_ROTATION';

      items.push({
        batchId: batch.id,
        facilityId: f.facilityId,
        facilityName: f.facilityName,
        medicineId: f.medicineId,
        medicineName: f.medicineName,
        quantity: batch.quantity,
        expiryDay: batch.expiryDay,
        daysRemaining: batch.daysRemaining,
        localConsumableUnits,
        atRiskUnits,
        wasteValue: Number((atRiskUnits * med.unitCost).toFixed(2)),
        urgency,
        recommendedAction,
      });
    }
  }

  return items.sort((a, b) => b.atRiskUnits - a.atRiskUnits || a.daysRemaining - b.daysRemaining);
}
