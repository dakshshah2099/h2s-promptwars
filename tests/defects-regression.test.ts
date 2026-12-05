import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { createRegionalPreset } from '../src/data/regionalPreset.js';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';
import { classifyRisk } from '../src/engine/forecast.js';
import { generateProcurementPlan } from '../src/engine/procurement.js';
import {
  generateTransferProposals,
  validateTransferQuantity,
} from '../src/engine/redistribution.js';
import { applyShockEvent } from '../src/engine/shocks.js';
import { advanceSimulationDays } from '../src/engine/simulator.js';
import type { NetworkDataset } from '../src/engine/types.js';

describe('Defects Regression Suite', () => {
  it('has no duplicate route registrations in server/app.ts', () => {
    const appSource = fs.readFileSync(
      path.resolve(process.cwd(), 'server/app.ts'),
      'utf8',
    );
    const matches = [...appSource.matchAll(/app\.(get|post|put|delete|patch)\(\s*['"]([^'"]+)['"]/g)];
    const keys = matches.map((m) => `${m[1]!.toUpperCase()} ${m[2]}`);
    const unique = new Set(keys);
    expect(keys.length).toBe(unique.size);
  });

  it('enforces recipient maxStorageUnits headroom and facility coldChainEnabled', () => {
    const dataset = createClassicPreset();
    // Cap Facility A at 115 total units (currently 5+80+20 = 105 => 10u headroom)
    const facA = dataset.facilities.find((f) => f.id === 'fac-a')!;
    facA.maxStorageUnits = 115;

    const intel = analyzeCoreIntelligence(dataset);
    const toFacA = intel.proposals.filter((p) => p.toFacilityId === 'fac-a');
    const fromFacA = intel.proposals.filter((p) => p.fromFacilityId === 'fac-a');
    const totalToA = toFacA.reduce((sum, p) => sum + p.quantity, 0);
    const totalFromA = fromFacA.reduce((sum, p) => sum + p.quantity, 0);
    // Net stock change at fac-a must not exceed initial 10u headroom (105 + totalToA - totalFromA <= 115)
    expect(totalToA - totalFromA).toBeLessThanOrEqual(10);

    const medX = dataset.medicines.find((m) => m.id === 'med-x')!;
    if (toFacA[0]) {
      const check = validateTransferQuantity(dataset, intel.forecasts, toFacA[0], 15, medX);
      expect(check.valid).toBe(false);
    }

    // Even when route.coldChainCapable is true, facility coldChainEnabled=false blocks cold-chain med
    const dataset2 = createClassicPreset();
    dataset2.medicines.find((m) => m.id === 'med-x')!.requiresColdChain = true;
    dataset2.facilities.find((f) => f.id === 'fac-a')!.coldChainEnabled = false;
    const intel2 = analyzeCoreIntelligence(dataset2);
    const coldToA = intel2.proposals.find(
      (p) => p.toFacilityId === 'fac-a' && p.medicineId === 'med-x',
    );
    expect(coldToA).toBeUndefined();
  });

  it('emits REDISTRIBUTION and PROCUREMENT briefings', () => {
    const dataset = createClassicPreset();
    const withTransfers = analyzeCoreIntelligence(dataset);
    expect(withTransfers.briefings.some((b) => b.category === 'REDISTRIBUTION')).toBe(true);

    const withoutTransfers = analyzeCoreIntelligence(dataset, [], ['fac-b::fac-a::med-x']);
    expect(withoutTransfers.briefings.some((b) => b.category === 'PROCUREMENT')).toBe(true);
  });

  it('classifies 11 days supply with at-risk stock as WARNING, not SURPLUS', () => {
    expect(classifyRisk(11, 5, 7)).toBe('WARNING');
    expect(classifyRisk(16, 5, 7)).toBe('SURPLUS');
    expect(classifyRisk(26, 0, 7)).toBe('SURPLUS');
  });

  it('splits a large deficit across multiple donors when one donor cannot cover it', () => {
    const dataset: NetworkDataset = {
      scenarioId: 'classic-3-facility',
      currentSimDay: 0,
      facilities: [
        { id: 'rec', name: 'Recipient', type: 'CLINIC', region: 'R', maxStorageUnits: 500, coldChainEnabled: true },
        { id: 'd1', name: 'Donor 1', type: 'HOSPITAL', region: 'D1', maxStorageUnits: 500, coldChainEnabled: true },
        { id: 'd2', name: 'Donor 2', type: 'HOSPITAL', region: 'D2', maxStorageUnits: 500, coldChainEnabled: true },
      ],
      medicines: [
        {
          id: 'med-1',
          name: 'Med 1',
          category: 'Critical',
          unit: 'units',
          unitCost: 10,
          criticality: 'LIFE_SAVING',
          requiresColdChain: false,
          supplierLeadTimeDays: 7,
          minOrderQty: 10,
        },
      ],
      batches: [
        { id: 'B-REC', facilityId: 'rec', medicineId: 'med-1', quantity: 0, expiryDay: 60, receivedDay: 0 },
        // Each donor uses 2/day => 10d safety floor = 20u; 45u on hand => 25u donatable each
        { id: 'B-D1', facilityId: 'd1', medicineId: 'med-1', quantity: 45, expiryDay: 60, receivedDay: 0 },
        { id: 'B-D2', facilityId: 'd2', medicineId: 'med-1', quantity: 45, expiryDay: 60, receivedDay: 0 },
      ],
      consumption: [
        { facilityId: 'rec', medicineId: 'med-1', dailyHistory: Array(14).fill(5) }, // 18d target = 90u deficit
        { facilityId: 'd1', medicineId: 'med-1', dailyHistory: Array(14).fill(2) },
        { facilityId: 'd2', medicineId: 'med-1', dailyHistory: Array(14).fill(2) },
      ],
      routes: [
        { fromFacilityId: 'd1', toFacilityId: 'rec', distanceKm: 10, transitDays: 1, maxTransferUnits: 100, coldChainCapable: true, costPerUnit: 1 },
        { fromFacilityId: 'd2', toFacilityId: 'rec', distanceKm: 12, transitDays: 1, maxTransferUnits: 100, coldChainCapable: true, costPerUnit: 1 },
      ],
    };

    const intel = analyzeCoreIntelligence(dataset);
    const legs = intel.proposals.filter((p) => p.toFacilityId === 'rec' && p.medicineId === 'med-1');
    expect(legs.length).toBe(2);
    expect(legs.map((l) => l.fromFacilityId).sort()).toEqual(['d1', 'd2']);
    void generateTransferProposals;
  });

  it('does not net inbound shipments arriving after predictedStockoutDay', () => {
    const dataset = createClassicPreset();
    const intel = analyzeCoreIntelligence(dataset);
    // Facility A med-x has predictedStockoutDay ~4; a PO arriving on Day 15 should NOT suppress a needed order
    const latePo = [
      {
        id: 'po-late',
        recommendationId: 'rec',
        facilityId: 'fac-a',
        facilityName: 'Facility A',
        medicineId: 'med-x',
        medicineName: 'Medicine X',
        quantity: 200,
        orderedDay: 0,
        arrivalDay: 15,
        estimatedCost: 3000,
      },
    ];
    const plan = generateProcurementPlan(dataset, intel.forecasts, [], [], latePo);
    const facAPlan = plan.find((p) => p.facilityId === 'fac-a' && p.medicineId === 'med-x');
    expect(facAPlan).toBeDefined();
    expect(facAPlan?.scheduledPoInbound).toBe(0);
  });

  it('applies BATCH_SPOILAGE to batches without disrupting routes', () => {
    const dataset = createClassicPreset();
    const beforeQty = dataset.batches
      .filter((b) => b.facilityId === 'fac-b' && b.medicineId === 'med-x')
      .reduce((s, b) => s + b.quantity, 0);

    const res = applyShockEvent(dataset, [], [], {
      type: 'BATCH_SPOILAGE',
      facilityId: 'fac-b',
      medicineId: 'med-x',
      spoilageFraction: 0.5,
    });
    const afterQty = res.dataset.batches
      .filter((b) => b.facilityId === 'fac-b' && b.medicineId === 'med-x')
      .reduce((s, b) => s + b.quantity, 0);

    expect(afterQty).toBeLessThan(beforeQty);
    expect(res.dataset.routes.every((r) => !r.disrupted)).toBe(true);
  });

  it('does not drain zero-consumption medicines during simulation steps', () => {
    const dataset = createClassicPreset();
    dataset.consumption = dataset.consumption.map((c) =>
      c.facilityId === 'fac-a' && c.medicineId === 'med-y'
        ? { ...c, dailyHistory: Array(14).fill(0) }
        : c,
    );
    const before = dataset.batches.find((b) => b.id === 'A-Y-01')!.quantity;
    const stepped = advanceSimulationDays(dataset, [], [], 3);
    const after = stepped.dataset.batches.find((b) => b.id === 'A-Y-01')!.quantity;
    expect(after).toBe(before);
  });

  it('skips phantom facility/medicine pairs in regional preset and does not synthesize consumption on step', () => {
    const regional = createRegionalPreset();
    const initialConsumptionCount = regional.consumption.length;
    const intel = analyzeCoreIntelligence(regional);

    // Every forecasted pair must have either batches or a consumption record
    for (const f of intel.forecasts) {
      const hasBatches = regional.batches.some(
        (b) => b.facilityId === f.facilityId && b.medicineId === f.medicineId,
      );
      const hasConsumption = regional.consumption.some(
        (c) => c.facilityId === f.facilityId && c.medicineId === f.medicineId,
      );
      expect(hasBatches || hasConsumption).toBe(true);
    }
    expect(intel.forecasts.length).toBeLessThan(
      regional.facilities.length * regional.medicines.length,
    );

    const stepped = advanceSimulationDays(regional, [], [], 1);
    expect(stepped.dataset.consumption.length).toBe(initialConsumptionCount);
  });

  it('splits a single large batch across multiple legs when capped by route.maxTransferUnits', () => {
    const dataset: NetworkDataset = {
      scenarioId: 'classic-3-facility',
      currentSimDay: 0,
      facilities: [
        { id: 'rec', name: 'Recipient', type: 'CLINIC', region: 'R', maxStorageUnits: 500, coldChainEnabled: true },
        { id: 'd1', name: 'Donor', type: 'HOSPITAL', region: 'D', maxStorageUnits: 500, coldChainEnabled: true },
      ],
      medicines: [
        {
          id: 'med-1',
          name: 'Med 1',
          category: 'Critical',
          unit: 'units',
          unitCost: 10,
          criticality: 'LIFE_SAVING',
          requiresColdChain: false,
          supplierLeadTimeDays: 7,
          minOrderQty: 10,
        },
      ],
      batches: [
        { id: 'B-REC', facilityId: 'rec', medicineId: 'med-1', quantity: 0, expiryDay: 60, receivedDay: 0 },
        { id: 'B-D1', facilityId: 'd1', medicineId: 'med-1', quantity: 200, expiryDay: 60, receivedDay: 0 },
      ],
      consumption: [
        { facilityId: 'rec', medicineId: 'med-1', dailyHistory: Array(14).fill(5) }, // 90u deficit
        { facilityId: 'd1', medicineId: 'med-1', dailyHistory: Array(14).fill(2) }, // 20u safety floor => 180u donatable
      ],
      routes: [
        { fromFacilityId: 'd1', toFacilityId: 'rec', distanceKm: 10, transitDays: 1, maxTransferUnits: 50, coldChainCapable: true, costPerUnit: 1 },
      ],
    };

    const intel = analyzeCoreIntelligence(dataset);
    const legs = intel.proposals.filter((p) => p.toFacilityId === 'rec' && p.medicineId === 'med-1');
    expect(legs.length).toBe(2);
    expect(legs.reduce((s, l) => s + l.quantity, 0)).toBe(90);
    expect(new Set(legs.map((l) => l.id)).size).toBe(2);
  });

  it('credits donor storage headroom when a facility both donates and receives', () => {
    const dataset: NetworkDataset = {
      scenarioId: 'classic-3-facility',
      currentSimDay: 0,
      facilities: [
        // fac-mid is at 100/100 storage (0 headroom initially), but donates 40u of med-a -> gains 40u headroom for med-b
        { id: 'fac-mid', name: 'Mid Hub', type: 'HOSPITAL', region: 'M', maxStorageUnits: 100, coldChainEnabled: true },
        { id: 'fac-sup', name: 'Supplier Hub', type: 'HOSPITAL', region: 'S', maxStorageUnits: 500, coldChainEnabled: true },
        { id: 'fac-end', name: 'End Clinic', type: 'CLINIC', region: 'E', maxStorageUnits: 500, coldChainEnabled: true },
      ],
      medicines: [
        {
          id: 'med-a',
          name: 'Med A',
          category: 'Critical',
          unit: 'units',
          unitCost: 20,
          criticality: 'LIFE_SAVING',
          requiresColdChain: false,
          supplierLeadTimeDays: 7,
          minOrderQty: 10,
        },
        {
          id: 'med-b',
          name: 'Med B',
          category: 'Critical',
          unit: 'units',
          unitCost: 10,
          criticality: 'LIFE_SAVING',
          requiresColdChain: false,
          supplierLeadTimeDays: 7,
          minOrderQty: 10,
        },
      ],
      batches: [
        { id: 'M-A', facilityId: 'fac-mid', medicineId: 'med-a', quantity: 100, expiryDay: 60, receivedDay: 0 },
        { id: 'S-B', facilityId: 'fac-sup', medicineId: 'med-b', quantity: 100, expiryDay: 60, receivedDay: 0 },
      ],
      consumption: [
        { facilityId: 'fac-mid', medicineId: 'med-a', dailyHistory: Array(14).fill(2) }, // 20u floor -> 80u donatable
        { facilityId: 'fac-end', medicineId: 'med-a', dailyHistory: Array(14).fill(5) }, // 90u deficit
        { facilityId: 'fac-mid', medicineId: 'med-b', dailyHistory: Array(14).fill(2) }, // 36u deficit
        { facilityId: 'fac-sup', medicineId: 'med-b', dailyHistory: Array(14).fill(2) }, // 80u donatable
      ],
      routes: [
        { fromFacilityId: 'fac-mid', toFacilityId: 'fac-end', distanceKm: 10, transitDays: 1, maxTransferUnits: 100, coldChainCapable: true, costPerUnit: 1 },
        { fromFacilityId: 'fac-sup', toFacilityId: 'fac-mid', distanceKm: 10, transitDays: 1, maxTransferUnits: 100, coldChainCapable: true, costPerUnit: 1 },
      ],
    };

    const intel = analyzeCoreIntelligence(dataset);
    const toMid = intel.proposals.find(
      (p) => p.toFacilityId === 'fac-mid' && p.medicineId === 'med-b',
    );
    expect(toMid).toBeDefined();
    expect(toMid?.quantity).toBe(36);
  });
});
