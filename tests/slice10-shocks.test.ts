import { describe, expect, it } from 'vitest';
import { createRegionalPreset } from '../src/data/regionalPreset.js';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';
import { applyShockEvent } from '../src/engine/shocks.js';

describe('Slice 10: Disruption Shock Injector & 6-Facility Regional Grid', () => {
  it('evaluates 6-facility regional grid respecting cold-chain route constraints', () => {
    const regional = createRegionalPreset();
    const intel = analyzeCoreIntelligence(regional);

    expect(regional.facilities).toHaveLength(6);
    expect(intel.kpis.criticalStockouts).toBeGreaterThanOrEqual(4);
    // Cold-chain Insulin transfers only traverse cold-chain routes (never to Riverside or Hilltop)
    const insulinProposals = intel.proposals.filter((p) => p.medicineId === 'ins');
    expect(insulinProposals.length).toBeGreaterThanOrEqual(1);
    for (const p of insulinProposals) {
      expect(p.constraints.coldChainOk).toBe(true);
    }
  });

  it('route disruption blocks new proposals and delays active In-Transit Shipments by +2d', () => {
    const classic = createClassicPreset();
    const activeTransit = [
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
        quantity: 20,
        expiryDay: 18,
        dispatchedDay: 0,
        arrivalDay: 1,
        delayedDays: 0,
      },
    ];

    const shocked = applyShockEvent(classic, activeTransit, [], {
      type: 'ROUTE_DISRUPTION',
      fromFacilityId: 'fac-b',
      toFacilityId: 'fac-a',
    });

    expect(shocked.delayedShipmentsCount).toBe(1);
    expect(shocked.inTransit[0]?.arrivalDay).toBe(3);
    expect(shocked.inTransit[0]?.delayedDays).toBe(2);

    const intel = analyzeCoreIntelligence(shocked.dataset, shocked.inTransit);
    const blockedProp = intel.proposals.find(
      (p) => p.fromFacilityId === 'fac-b' && p.toFacilityId === 'fac-a',
    );
    expect(blockedProp).toBeUndefined();
  });
});
