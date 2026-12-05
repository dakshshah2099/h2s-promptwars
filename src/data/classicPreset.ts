import type { NetworkDataset } from '../engine/types.js';

export function createClassicPreset(): NetworkDataset {
  return {
    scenarioId: 'classic-3-facility',
    currentSimDay: 0,
    facilities: [
      {
        id: 'fac-a',
        name: 'Facility A (Metro Clinic)',
        type: 'CLINIC',
        region: 'Metro',
        maxStorageUnits: 500,
        coldChainEnabled: true,
      },
      {
        id: 'fac-b',
        name: 'Facility B (District Hospital)',
        type: 'HOSPITAL',
        region: 'Central',
        maxStorageUnits: 1200,
        coldChainEnabled: true,
      },
      {
        id: 'fac-c',
        name: 'Facility C (Rural Center)',
        type: 'CLINIC',
        region: 'Rural North',
        maxStorageUnits: 600,
        coldChainEnabled: false,
      },
    ],
    medicines: [
      {
        id: 'med-x',
        name: 'Medicine X',
        category: 'Critical Care',
        unit: 'units',
        unitCost: 15,
        criticality: 'LIFE_SAVING',
        requiresColdChain: false,
        supplierLeadTimeDays: 7,
        minOrderQty: 20,
      },
      {
        id: 'med-y',
        name: 'Medicine Y',
        category: 'Antibiotic',
        unit: 'units',
        unitCost: 12,
        criticality: 'ESSENTIAL',
        requiresColdChain: false,
        supplierLeadTimeDays: 6,
        minOrderQty: 25,
      },
      {
        id: 'med-z',
        name: 'Medicine Z',
        category: 'Cardiology',
        unit: 'units',
        unitCost: 18,
        criticality: 'ESSENTIAL',
        requiresColdChain: false,
        supplierLeadTimeDays: 8,
        minOrderQty: 20,
      },
    ],
    batches: [
      // Facility A: X=5, Y=80, Z=20
      { id: 'A-X-01', facilityId: 'fac-a', medicineId: 'med-x', quantity: 5, expiryDay: 45, receivedDay: -10 },
      { id: 'A-Y-01', facilityId: 'fac-a', medicineId: 'med-y', quantity: 80, expiryDay: 65, receivedDay: -12 },
      { id: 'A-Z-01', facilityId: 'fac-a', medicineId: 'med-z', quantity: 20, expiryDay: 50, receivedDay: -8 },

      // Facility B: X=100 (60 expiring Day 18 + 40 Day 90), Y=10, Z=15
      { id: 'B-X-01', facilityId: 'fac-b', medicineId: 'med-x', quantity: 60, expiryDay: 18, receivedDay: -40 },
      { id: 'B-X-02', facilityId: 'fac-b', medicineId: 'med-x', quantity: 40, expiryDay: 90, receivedDay: -5 },
      { id: 'B-Y-01', facilityId: 'fac-b', medicineId: 'med-y', quantity: 10, expiryDay: 40, receivedDay: -14 },
      { id: 'B-Z-01', facilityId: 'fac-b', medicineId: 'med-z', quantity: 15, expiryDay: 45, receivedDay: -10 },

      // Facility C: X=20, Y=15, Z=120 (50 expiring Day 20 + 70 Day 95)
      { id: 'C-X-01', facilityId: 'fac-c', medicineId: 'med-x', quantity: 20, expiryDay: 55, receivedDay: -12 },
      { id: 'C-Y-01', facilityId: 'fac-c', medicineId: 'med-y', quantity: 15, expiryDay: 40, receivedDay: -10 },
      { id: 'C-Z-01', facilityId: 'fac-c', medicineId: 'med-z', quantity: 50, expiryDay: 20, receivedDay: -35 },
      { id: 'C-Z-02', facilityId: 'fac-c', medicineId: 'med-z', quantity: 70, expiryDay: 95, receivedDay: -4 },
    ],
    consumption: [
      // Facility A: Med X ~1.25/day => 5 / 1.25 = 4.0 days
      { facilityId: 'fac-a', medicineId: 'med-x', dailyHistory: [1, 1, 2, 1, 1, 1, 2, 1, 1, 2, 1, 1, 1, 2] },
      { facilityId: 'fac-a', medicineId: 'med-y', dailyHistory: [1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2] },
      { facilityId: 'fac-a', medicineId: 'med-z', dailyHistory: [2, 2, 2, 3, 2, 2, 2, 3, 2, 2, 2, 3, 2, 2] },

      // Facility B: Med X ~2.0/day => 18 * 2 = 36 consumed, 24 units expire on Day 18!
      { facilityId: 'fac-b', medicineId: 'med-x', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2] },
      { facilityId: 'fac-b', medicineId: 'med-y', dailyHistory: [2, 3, 2, 3, 2, 3, 2, 3, 2, 3, 2, 3, 2, 3] },
      { facilityId: 'fac-b', medicineId: 'med-z', dailyHistory: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3] },

      // Facility C
      { facilityId: 'fac-c', medicineId: 'med-x', dailyHistory: [2, 1, 2, 2, 2, 2, 1, 2, 2, 2, 2, 1, 2, 2] },
      { facilityId: 'fac-c', medicineId: 'med-y', dailyHistory: [2, 3, 2, 3, 2, 3, 2, 3, 2, 3, 2, 3, 2, 3] },
      { facilityId: 'fac-c', medicineId: 'med-z', dailyHistory: [1, 2, 2, 1, 2, 2, 1, 2, 2, 1, 2, 2, 1, 2] },
    ],
    routes: [
      { fromFacilityId: 'fac-b', toFacilityId: 'fac-a', distanceKm: 18, transitDays: 1, maxTransferUnits: 80, coldChainCapable: true, costPerUnit: 0.8 },
      { fromFacilityId: 'fac-a', toFacilityId: 'fac-b', distanceKm: 18, transitDays: 1, maxTransferUnits: 80, coldChainCapable: true, costPerUnit: 0.8 },
      { fromFacilityId: 'fac-b', toFacilityId: 'fac-c', distanceKm: 42, transitDays: 1, maxTransferUnits: 60, coldChainCapable: false, costPerUnit: 1.2 },
      { fromFacilityId: 'fac-c', toFacilityId: 'fac-b', distanceKm: 42, transitDays: 1, maxTransferUnits: 60, coldChainCapable: false, costPerUnit: 1.2 },
      { fromFacilityId: 'fac-a', toFacilityId: 'fac-c', distanceKm: 55, transitDays: 2, maxTransferUnits: 50, coldChainCapable: false, costPerUnit: 1.5 },
      { fromFacilityId: 'fac-c', toFacilityId: 'fac-a', distanceKm: 55, transitDays: 2, maxTransferUnits: 50, coldChainCapable: false, costPerUnit: 1.5 },
    ],
  };
}
