import { describe, expect, it } from 'vitest';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';

describe('Slice 05: Redistribution Optimizer & Constraint Enforcement', () => {
  it('proposes Facility B -> Facility A transfer for Medicine X rescuing expiring Batch B-X-01', () => {
    const dataset = createClassicPreset();
    const snapshot = analyzeCoreIntelligence(dataset);

    const medXProposal = snapshot.proposals.find(
      (p) =>
        p.fromFacilityId === 'fac-b' &&
        p.toFacilityId === 'fac-a' &&
        p.medicineId === 'med-x',
    );
    expect(medXProposal).toBeDefined();
    expect(medXProposal?.batchId).toBe('B-X-01');
    expect(medXProposal?.quantity).toBeGreaterThanOrEqual(15);
    expect(medXProposal?.wasteUnitsRescued).toBeGreaterThan(0);
    expect(medXProposal?.recipientPostDays).toBeGreaterThanOrEqual(14);
    expect(medXProposal?.donorPostDays).toBeGreaterThanOrEqual(10);
  });

  it('blocks cold-chain medicines on non-cold-chain routes and rejects short-expiry batches', () => {
    const dataset = createClassicPreset();
    // Make Medicine X require cold-chain; Route B->A is coldChainCapable=true, Route A->C is false
    const medX = dataset.medicines.find((m) => m.id === 'med-x')!;
    medX.requiresColdChain = true;

    // Make Batch B-X-01 expire in 2 days (<= transitDays 1 + buffer 2 = 3), so it cannot be transferred
    const bx01 = dataset.batches.find((b) => b.id === 'B-X-01')!;
    bx01.expiryDay = 2;

    const snapshot = analyzeCoreIntelligence(dataset);
    const shortBatchProposal = snapshot.proposals.find((p) => p.batchId === 'B-X-01');
    expect(shortBatchProposal).toBeUndefined();

    // Non-cold-chain route A -> C should never carry cold-chain med-x
    const nonColdProposal = snapshot.proposals.find(
      (p) => p.fromFacilityId === 'fac-a' && p.toFacilityId === 'fac-c' && p.medicineId === 'med-x',
    );
    expect(nonColdProposal).toBeUndefined();
  });
});
