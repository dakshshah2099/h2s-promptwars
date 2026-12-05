import { describe, expect, it } from 'vitest';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { advanceSimulationDays } from '../src/engine/simulator.js';

describe('Slice 09: Time-Step Simulator (FEFO, Spoilage, Transit Arrivals)', () => {
  it('delivers In-Transit Shipments on arrivalDay and depletes batches in FEFO order', () => {
    const dataset = createClassicPreset();
    const result = advanceSimulationDays(
      dataset,
      [
        {
          id: 'shp-1',
          proposalId: 'prop-1',
          fromFacilityId: 'fac-b',
          fromFacilityName: 'Facility B',
          toFacilityId: 'fac-a',
          toFacilityName: 'Facility A',
          medicineId: 'med-x',
          medicineName: 'Medicine X',
          batchId: 'B-X-01',
          quantity: 22,
          expiryDay: 18,
          dispatchedDay: 0,
          arrivalDay: 1,
          delayedDays: 0,
        },
      ],
      [],
      3,
    );

    expect(result.dataset.currentSimDay).toBe(3);
    expect(result.deliveredShipments).toBe(1);
    expect(result.inTransit).toHaveLength(0);

    // Facility A received 22u on Day 1 and consumed ~3.75u over 3 days => >20u remaining
    const facAMedX = result.dataset.batches
      .filter((b) => b.facilityId === 'fac-a' && b.medicineId === 'med-x')
      .reduce((s, b) => s + b.quantity, 0);
    expect(facAMedX).toBeGreaterThan(20);
  });

  it('expires unconsumed batches when currentSimDay reaches expiryDay', () => {
    const dataset = createClassicPreset();
    // Force batch A-Y-01 (80 units) to expire at Day 2
    const ay = dataset.batches.find((b) => b.id === 'A-Y-01')!;
    ay.expiryDay = 2;

    const result = advanceSimulationDays(dataset, [], [], 3);
    expect(result.expiredUnits).toBeGreaterThan(70);
    expect(result.expiredValue).toBeGreaterThan(800);
    expect(result.dataset.batches.find((b) => b.id === 'A-Y-01')).toBeUndefined();
  });
});
