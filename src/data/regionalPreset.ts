import type { NetworkDataset } from '../engine/types.js';

export function createRegionalPreset(): NetworkDataset {
  return {
    scenarioId: 'regional-6-facility',
    currentSimDay: 0,
    facilities: [
      { id: 'reg-depot', name: 'Central Medical Depot', type: 'DEPOT', region: 'Central Hub', maxStorageUnits: 5000, coldChainEnabled: true },
      { id: 'reg-city', name: 'City General Hospital', type: 'HOSPITAL', region: 'Metro', maxStorageUnits: 2000, coldChainEnabled: true },
      { id: 'reg-north', name: 'Northside Trauma Center', type: 'HOSPITAL', region: 'North', maxStorageUnits: 1800, coldChainEnabled: true },
      { id: 'reg-river', name: 'Riverside Community Clinic', type: 'CLINIC', region: 'East', maxStorageUnits: 700, coldChainEnabled: false },
      { id: 'reg-hill', name: 'Hilltop Rural Health', type: 'CLINIC', region: 'Highlands', maxStorageUnits: 500, coldChainEnabled: false },
      { id: 'reg-coast', name: 'Coastal Care Clinic', type: 'CLINIC', region: 'Coast', maxStorageUnits: 650, coldChainEnabled: true },
    ],
    medicines: [
      { id: 'ins', name: 'Insulin Glargine', category: 'Endocrine', unit: 'vials', unitCost: 28, criticality: 'LIFE_SAVING', requiresColdChain: true, supplierLeadTimeDays: 6, minOrderQty: 30 },
      { id: 'epi', name: 'Epinephrine Auto-Injector', category: 'Emergency', unit: 'pens', unitCost: 45, criticality: 'LIFE_SAVING', requiresColdChain: false, supplierLeadTimeDays: 7, minOrderQty: 15 },
      { id: 'oxy', name: 'Oxytocin Injection', category: 'Maternal', unit: 'ampoules', unitCost: 14, criticality: 'LIFE_SAVING', requiresColdChain: true, supplierLeadTimeDays: 5, minOrderQty: 40 },
      { id: 'amx', name: 'Amoxicillin 500mg', category: 'Antibiotic', unit: 'packs', unitCost: 8, criticality: 'ESSENTIAL', requiresColdChain: false, supplierLeadTimeDays: 4, minOrderQty: 50 },
      { id: 'cef', name: 'Ceftriaxone IV', category: 'Antibiotic', unit: 'vials', unitCost: 16, criticality: 'ESSENTIAL', requiresColdChain: false, supplierLeadTimeDays: 5, minOrderQty: 30 },
      { id: 'sal', name: 'Salbutamol Inhaler', category: 'Respiratory', unit: 'inhalers', unitCost: 11, criticality: 'ESSENTIAL', requiresColdChain: false, supplierLeadTimeDays: 5, minOrderQty: 25 },
      { id: 'met', name: 'Metformin 850mg', category: 'Chronic', unit: 'packs', unitCost: 6, criticality: 'STANDARD', requiresColdChain: false, supplierLeadTimeDays: 6, minOrderQty: 60 },
      { id: 'hep', name: 'Heparin Sodium', category: 'Cardiology', unit: 'vials', unitCost: 22, criticality: 'LIFE_SAVING', requiresColdChain: false, supplierLeadTimeDays: 7, minOrderQty: 20 },
    ],
    batches: [
      // Central Depot (Surplus + near-expiry Insulin & Epinephrine)
      { id: 'D-INS-1', facilityId: 'reg-depot', medicineId: 'ins', quantity: 90, expiryDay: 16, receivedDay: -40 },
      { id: 'D-INS-2', facilityId: 'reg-depot', medicineId: 'ins', quantity: 140, expiryDay: 90, receivedDay: -5 },
      { id: 'D-EPI-1', facilityId: 'reg-depot', medicineId: 'epi', quantity: 60, expiryDay: 22, receivedDay: -35 },
      { id: 'D-OXY-1', facilityId: 'reg-depot', medicineId: 'oxy', quantity: 110, expiryDay: 30, receivedDay: -20 },
      { id: 'D-AMX-1', facilityId: 'reg-depot', medicineId: 'amx', quantity: 260, expiryDay: 75, receivedDay: -10 },
      { id: 'D-CEF-1', facilityId: 'reg-depot', medicineId: 'cef', quantity: 150, expiryDay: 60, receivedDay: -10 },
      { id: 'D-SAL-1', facilityId: 'reg-depot', medicineId: 'sal', quantity: 120, expiryDay: 80, receivedDay: -8 },
      { id: 'D-MET-1', facilityId: 'reg-depot', medicineId: 'met', quantity: 300, expiryDay: 110, receivedDay: -5 },
      { id: 'D-HEP-1', facilityId: 'reg-depot', medicineId: 'hep', quantity: 95, expiryDay: 45, receivedDay: -12 },

      // City General (Critical Epinephrine, healthy others)
      { id: 'C-INS-1', facilityId: 'reg-city', medicineId: 'ins', quantity: 45, expiryDay: 50, receivedDay: -10 },
      { id: 'C-EPI-1', facilityId: 'reg-city', medicineId: 'epi', quantity: 6, expiryDay: 40, receivedDay: -15 },
      { id: 'C-OXY-1', facilityId: 'reg-city', medicineId: 'oxy', quantity: 35, expiryDay: 45, receivedDay: -10 },
      { id: 'C-AMX-1', facilityId: 'reg-city', medicineId: 'amx', quantity: 180, expiryDay: 20, receivedDay: -30 },
      { id: 'C-CEF-1', facilityId: 'reg-city', medicineId: 'cef', quantity: 28, expiryDay: 55, receivedDay: -8 },
      { id: 'C-HEP-1', facilityId: 'reg-city', medicineId: 'hep', quantity: 14, expiryDay: 60, receivedDay: -6 },

      // Northside Trauma (Critical Insulin & Heparin)
      { id: 'N-INS-1', facilityId: 'reg-north', medicineId: 'ins', quantity: 8, expiryDay: 45, receivedDay: -12 },
      { id: 'N-EPI-1', facilityId: 'reg-north', medicineId: 'epi', quantity: 25, expiryDay: 60, receivedDay: -10 },
      { id: 'N-CEF-1', facilityId: 'reg-north', medicineId: 'cef', quantity: 9, expiryDay: 50, receivedDay: -14 },
      { id: 'N-HEP-1', facilityId: 'reg-north', medicineId: 'hep', quantity: 5, expiryDay: 45, receivedDay: -10 },

      // Riverside Clinic (no cold chain; Salbutamol & Amoxicillin)
      { id: 'R-AMX-1', facilityId: 'reg-river', medicineId: 'amx', quantity: 12, expiryDay: 40, receivedDay: -10 },
      { id: 'R-SAL-1', facilityId: 'reg-river', medicineId: 'sal', quantity: 7, expiryDay: 50, receivedDay: -12 },
      { id: 'R-MET-1', facilityId: 'reg-river', medicineId: 'met', quantity: 90, expiryDay: 90, receivedDay: -5 },

      // Hilltop Rural (Critical Salbutamol & Epinephrine)
      { id: 'H-EPI-1', facilityId: 'reg-hill', medicineId: 'epi', quantity: 4, expiryDay: 45, receivedDay: -10 },
      { id: 'H-AMX-1', facilityId: 'reg-hill', medicineId: 'amx', quantity: 30, expiryDay: 60, receivedDay: -8 },
      { id: 'H-SAL-1', facilityId: 'reg-hill', medicineId: 'sal', quantity: 6, expiryDay: 40, receivedDay: -10 },

      // Coastal Care (Critical Insulin & Oxytocin, cold-chain capable)
      { id: 'CO-INS-1', facilityId: 'reg-coast', medicineId: 'ins', quantity: 7, expiryDay: 40, receivedDay: -10 },
      { id: 'CO-OXY-1', facilityId: 'reg-coast', medicineId: 'oxy', quantity: 9, expiryDay: 35, receivedDay: -10 },
      { id: 'CO-MET-1', facilityId: 'reg-coast', medicineId: 'met', quantity: 25, expiryDay: 70, receivedDay: -8 },
    ],
    consumption: [
      { facilityId: 'reg-depot', medicineId: 'ins', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },
      { facilityId: 'reg-depot', medicineId: 'epi', dailyHistory: [1, 1, 1, 1, 1, 1, 1, 1] },
      { facilityId: 'reg-depot', medicineId: 'oxy', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },
      { facilityId: 'reg-depot', medicineId: 'amx', dailyHistory: [4, 4, 4, 4, 4, 4, 4, 4] },
      { facilityId: 'reg-depot', medicineId: 'cef', dailyHistory: [3, 3, 3, 3, 3, 3, 3, 3] },
      { facilityId: 'reg-depot', medicineId: 'sal', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },
      { facilityId: 'reg-depot', medicineId: 'met', dailyHistory: [4, 4, 4, 4, 4, 4, 4, 4] },
      { facilityId: 'reg-depot', medicineId: 'hep', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },

      { facilityId: 'reg-city', medicineId: 'ins', dailyHistory: [3, 3, 3, 3, 3, 3, 3, 3] },
      { facilityId: 'reg-city', medicineId: 'epi', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },
      { facilityId: 'reg-city', medicineId: 'oxy', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },
      { facilityId: 'reg-city', medicineId: 'amx', dailyHistory: [3, 3, 3, 3, 3, 3, 3, 3] },
      { facilityId: 'reg-city', medicineId: 'cef', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },
      { facilityId: 'reg-city', medicineId: 'hep', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },

      { facilityId: 'reg-north', medicineId: 'ins', dailyHistory: [2, 2, 3, 2, 2, 3, 2, 3] },
      { facilityId: 'reg-north', medicineId: 'epi', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },
      { facilityId: 'reg-north', medicineId: 'cef', dailyHistory: [2, 3, 2, 3, 2, 3, 2, 3] },
      { facilityId: 'reg-north', medicineId: 'hep', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },

      { facilityId: 'reg-river', medicineId: 'amx', dailyHistory: [3, 3, 4, 3, 3, 4, 3, 4] },
      { facilityId: 'reg-river', medicineId: 'sal', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },
      { facilityId: 'reg-river', medicineId: 'met', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },

      { facilityId: 'reg-hill', medicineId: 'epi', dailyHistory: [1, 1, 2, 1, 1, 2, 1, 1] },
      { facilityId: 'reg-hill', medicineId: 'amx', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },
      { facilityId: 'reg-hill', medicineId: 'sal', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },

      { facilityId: 'reg-coast', medicineId: 'ins', dailyHistory: [2, 2, 2, 2, 2, 2, 2, 2] },
      { facilityId: 'reg-coast', medicineId: 'oxy', dailyHistory: [2, 3, 2, 3, 2, 3, 2, 3] },
      { facilityId: 'reg-coast', medicineId: 'met', dailyHistory: [3, 3, 3, 3, 3, 3, 3, 3] },
    ],
    routes: [
      { fromFacilityId: 'reg-depot', toFacilityId: 'reg-city', distanceKm: 15, transitDays: 1, maxTransferUnits: 120, coldChainCapable: true, costPerUnit: 0.7 },
      { fromFacilityId: 'reg-depot', toFacilityId: 'reg-north', distanceKm: 28, transitDays: 1, maxTransferUnits: 100, coldChainCapable: true, costPerUnit: 0.9 },
      { fromFacilityId: 'reg-depot', toFacilityId: 'reg-coast', distanceKm: 45, transitDays: 2, maxTransferUnits: 80, coldChainCapable: true, costPerUnit: 1.3 },
      { fromFacilityId: 'reg-depot', toFacilityId: 'reg-river', distanceKm: 32, transitDays: 1, maxTransferUnits: 90, coldChainCapable: false, costPerUnit: 1.0 },
      { fromFacilityId: 'reg-depot', toFacilityId: 'reg-hill', distanceKm: 65, transitDays: 2, maxTransferUnits: 70, coldChainCapable: false, costPerUnit: 1.6 },
      { fromFacilityId: 'reg-city', toFacilityId: 'reg-river', distanceKm: 18, transitDays: 1, maxTransferUnits: 80, coldChainCapable: false, costPerUnit: 0.8 },
      { fromFacilityId: 'reg-north', toFacilityId: 'reg-hill', distanceKm: 40, transitDays: 1, maxTransferUnits: 60, coldChainCapable: false, costPerUnit: 1.2 },
    ],
  };
}
