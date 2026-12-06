import type {
  Batch,
  DailyForecastPoint,
  Facility,
  FacilityMedicineForecast,
  Medicine,
  StockoutRiskLevel,
} from './types.js';

export interface HoltFit {
  avgDailyDemand: number;
  trendPct: number;
  trendDirection: 'RISING' | 'FALLING' | 'STABLE';
  demandStdDev: number;
  forecastCurve: (horizonDays: number) => number[];
}

export function fitDampedHolt(history: number[]): HoltFit {
  const alpha = 0.35;
  const beta = 0.15;
  const phi = 0.92;

  if (history.length === 0) {
    return {
      avgDailyDemand: 1,
      trendPct: 0,
      trendDirection: 'STABLE',
      demandStdDev: 0.25,
      forecastCurve: (h) => Array.from({ length: h }, () => 1),
    };
  }

  let level = history[0] ?? 1;
  let trend = history.length >= 2 ? ((history[1] ?? level) - level) * 0.5 : 0;
  const residuals: number[] = [];

  for (let i = 1; i < history.length; i++) {
    const y = history[i] ?? level;
    const oneStep = Math.max(0.05, level + phi * trend);
    residuals.push(y - oneStep);

    const prevLevel = level;
    level = alpha * y + (1 - alpha) * (level + phi * trend);
    trend = beta * (level - prevLevel) + (1 - beta) * (phi * trend);
  }

  const forecastAt = (h: number): number => {
    let dampedSum = 0;
    let p = phi;
    for (let i = 1; i <= h; i++) {
      dampedSum += p;
      p *= phi;
    }
    return Math.max(0.1, level + trend * dampedSum);
  };

  const avgDailyDemand = Number(forecastAt(1).toFixed(2));
  const variance =
    residuals.length > 1
      ? residuals.reduce((acc, r) => acc + r * r, 0) / (residuals.length - 1)
      : Math.pow(0.2 * avgDailyDemand, 2);
  const demandStdDev = Number(Math.max(0.15 * avgDailyDemand, Math.sqrt(variance)).toFixed(2));

  const trendPct = Number((((trend * 7) / Math.max(0.1, level)) * 100).toFixed(1));
  const trendDirection =
    trendPct >= 5 ? 'RISING' : trendPct <= -5 ? 'FALLING' : 'STABLE';

  return {
    avgDailyDemand,
    trendPct,
    trendDirection,
    demandStdDev,
    forecastCurve: (horizonDays: number) => {
      const out = new Array<number>(horizonDays);
      let dampedSum = 0;
      let p = phi;
      for (let h = 0; h < horizonDays; h++) {
        dampedSum += p;
        p *= phi;
        out[h] = Math.max(0.1, level + trend * dampedSum);
      }
      return out;
    },
  };
}

export interface FefoSimulationResult {
  onHandStock: number;
  atRiskStock: number;
  usableStock: number;
  daysOfSupply: number;
  predictedStockoutDay: number | null;
  batchAtRiskMap: Map<string, number>;
  series14d: DailyForecastPoint[];
}

export function simulateFefoDepletion(
  batches: Batch[],
  holt: HoltFit,
  currentSimDay: number,
  horizonDays = 90,
): FefoSimulationResult {
  const active = batches
    .filter((b) => b.quantity > 0 && b.expiryDay > currentSimDay)
    .map((b) => ({ ...b, remaining: b.quantity }))
    .sort((a, b) => a.expiryDay - b.expiryDay);

  const onHandStock = active.reduce((sum, b) => sum + b.remaining, 0);
  const batchAtRiskMap = new Map<string, number>();
  for (const b of active) batchAtRiskMap.set(b.id, 0);

  const curve = holt.forecastCurve(horizonDays);
  const series14d: DailyForecastPoint[] = [];

  let daysOfSupply = onHandStock === 0 ? 0 : horizonDays;
  let stockedOut = onHandStock === 0;
  let atRiskStock = 0;

  let totalRemaining = onHandStock;

  for (let h = 1; h <= horizonDays; h++) {
    const simDay = currentSimDay + h;

    // Expire any batches whose expiryDay is reached before day h consumption completes
    for (const b of active) {
      if (b.remaining > 0 && b.expiryDay <= simDay - 1) {
        const spoiled = Number(b.remaining.toFixed(2));
        atRiskStock += spoiled;
        batchAtRiskMap.set(b.id, (batchAtRiskMap.get(b.id) ?? 0) + spoiled);
        totalRemaining -= b.remaining;
        b.remaining = 0;
      }
    }

    const dailyDemand = curve[h - 1] ?? holt.avgDailyDemand;
    const totalBefore = totalRemaining;

    if (!stockedOut && totalBefore <= 0) {
      daysOfSupply = h - 1;
      stockedOut = true;
    }

    let need = dailyDemand;
    for (const b of active) {
      if (need <= 0) break;
      if (b.remaining <= 0) continue;
      const take = Math.min(b.remaining, need);
      b.remaining -= take;
      totalRemaining -= take;
      need -= take;
    }

    const totalAfter = totalRemaining;
    if (!stockedOut && totalAfter <= 0.0001) {
      const fraction = totalBefore > 0 ? Math.min(1, totalBefore / dailyDemand) : 0;
      daysOfSupply = Number((h - 1 + fraction).toFixed(1));
      stockedOut = true;
    }

    if (h <= 14) {
      series14d.push({
        day: simDay,
        expectedDemand: Number(dailyDemand.toFixed(2)),
        upper90Demand: Number((dailyDemand + 1.645 * holt.demandStdDev).toFixed(2)),
        projectedOnHand: Number(Math.max(0, totalAfter).toFixed(1)),
      });
    }
  }

  atRiskStock = Number(atRiskStock.toFixed(1));
  const usableStock = Number(Math.max(0, onHandStock - atRiskStock).toFixed(1));

  return {
    onHandStock,
    atRiskStock,
    usableStock,
    daysOfSupply: Number(daysOfSupply.toFixed(1)),
    predictedStockoutDay: stockedOut ? Number((currentSimDay + daysOfSupply).toFixed(1)) : null,
    batchAtRiskMap,
    series14d,
  };
}

export function classifyRisk(
  daysOfSupply: number,
  atRiskStock: number,
  leadTimeDays: number,
): StockoutRiskLevel {
  if (daysOfSupply < 5 || daysOfSupply < leadTimeDays) return 'CRITICAL';
  if (daysOfSupply < 10) return 'WARNING';
  if (daysOfSupply > 25) return 'SURPLUS';
  if (atRiskStock > 0) return daysOfSupply < 14 ? 'WARNING' : 'SURPLUS';
  return 'HEALTHY';
}

export function forecastFacilityMedicine(
  facility: Facility,
  medicine: Medicine,
  batches: Batch[],
  dailyHistory: number[],
  currentSimDay: number,
): FacilityMedicineForecast {
  const holt = fitDampedHolt(dailyHistory);
  const sim = simulateFefoDepletion(batches, holt, currentSimDay);
  const riskLevel = classifyRisk(sim.daysOfSupply, sim.atRiskStock, medicine.supplierLeadTimeDays);

  const enrichedBatches = batches
    .filter((b) => b.quantity > 0 && b.expiryDay > currentSimDay)
    .sort((a, b) => a.expiryDay - b.expiryDay)
    .map((b) => ({
      ...b,
      daysRemaining: b.expiryDay - currentSimDay,
      atRiskUnits: Number((sim.batchAtRiskMap.get(b.id) ?? 0).toFixed(1)),
    }));

  return {
    facilityId: facility.id,
    facilityName: facility.name,
    medicineId: medicine.id,
    medicineName: medicine.name,
    avgDailyDemand: holt.avgDailyDemand,
    trendPct: holt.trendPct,
    trendDirection: holt.trendDirection,
    demandStdDev: holt.demandStdDev,
    onHandStock: sim.onHandStock,
    atRiskStock: sim.atRiskStock,
    usableStock: sim.usableStock,
    daysOfSupply: sim.daysOfSupply,
    predictedStockoutDay: sim.predictedStockoutDay,
    riskLevel,
    batches: enrichedBatches,
    series14d: sim.series14d,
  };
}
