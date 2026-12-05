import { describe, expect, it } from 'vitest';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';
import { fitDampedHolt, simulateFefoDepletion } from '../src/engine/forecast.js';

describe('Slice 03: Domain Engine (Simulated Clock, Holt Forecast, FEFO & Expiry)', () => {
  it('captures rising demand trends with damped Holt smoothing', () => {
    const steady = fitDampedHolt([2, 2, 2, 2, 2, 2, 2, 2]);
    const rising = fitDampedHolt([1, 1, 1, 2, 2, 3, 4, 5]);

    expect(steady.trendDirection).toBe('STABLE');
    expect(rising.trendDirection).toBe('RISING');
    expect(rising.trendPct).toBeGreaterThan(15);
    expect(rising.avgDailyDemand).toBeGreaterThan(3);
  });

  it('predicts Facility A running out of Medicine X in ~4 days and Facility B having At-Risk expiring stock', () => {
    const dataset = createClassicPreset();
    const snapshot = analyzeCoreIntelligence(dataset);

    const facAMedX = snapshot.forecasts.find(
      (f) => f.facilityId === 'fac-a' && f.medicineId === 'med-x',
    );
    expect(facAMedX).toBeDefined();
    expect(facAMedX?.onHandStock).toBe(5);
    expect(facAMedX?.daysOfSupply).toBeGreaterThanOrEqual(3.2);
    expect(facAMedX?.daysOfSupply).toBeLessThanOrEqual(4.5);
    expect(facAMedX?.riskLevel).toBe('CRITICAL');

    const facBMedX = snapshot.forecasts.find(
      (f) => f.facilityId === 'fac-b' && f.medicineId === 'med-x',
    );
    expect(facBMedX).toBeDefined();
    expect(facBMedX?.onHandStock).toBe(100);
    expect(facBMedX?.atRiskStock).toBe(24);
    expect(facBMedX?.usableStock).toBe(76);

    const expiryBX01 = snapshot.expiryRisks.find((e) => e.batchId === 'B-X-01');
    expect(expiryBX01).toBeDefined();
    expect(expiryBX01?.atRiskUnits).toBe(24);
    expect(expiryBX01?.recommendedAction).toBe('REDISTRIBUTE_SURPLUS');

    expect(snapshot.briefings.some((b) => b.category === 'STOCKOUT' && b.severity === 'CRITICAL')).toBe(true);
    expect(snapshot.briefings.some((b) => b.category === 'EXPIRY')).toBe(true);
  });

  it('respects explicit currentSimDay clock without wall-clock dependence', () => {
    const holt = fitDampedHolt([2, 2, 2, 2, 2, 2]);
    const batches = [
      { id: 'B1', facilityId: 'f1', medicineId: 'm1', quantity: 20, expiryDay: 15, receivedDay: 0 },
    ];

    const atDay0 = simulateFefoDepletion(batches, holt, 0);
    const atDay12 = simulateFefoDepletion(batches, holt, 12);

    expect(atDay0.daysOfSupply).toBe(10);
    expect(atDay0.atRiskStock).toBe(0);

    // At Day 12, only 3 days remain before Day 15 expiry => 6 units usable, 14 units at risk!
    expect(atDay12.usableStock).toBe(6);
    expect(atDay12.atRiskStock).toBe(14);
    expect(atDay12.daysOfSupply).toBe(3);
  });
});
