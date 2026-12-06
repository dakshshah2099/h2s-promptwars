export type OperatorRole = 'DIRECTOR' | 'OFFICER' | 'PHARMACIST';

export type FacilityType = 'CLINIC' | 'HOSPITAL' | 'DEPOT';
export type MedicineCriticality = 'LIFE_SAVING' | 'ESSENTIAL' | 'STANDARD';
export type StockoutRiskLevel = 'CRITICAL' | 'WARNING' | 'HEALTHY' | 'SURPLUS';
export type ExpiryUrgency = 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW';

export interface Facility {
  id: string;
  name: string;
  type: FacilityType;
  region: string;
  maxStorageUnits: number;
  coldChainEnabled: boolean;
}

export interface Medicine {
  id: string;
  name: string;
  category: string;
  unit: string;
  unitCost: number;
  criticality: MedicineCriticality;
  requiresColdChain: boolean;
  supplierLeadTimeDays: number;
  minOrderQty: number;
}

export interface Batch {
  id: string;
  facilityId: string;
  medicineId: string;
  quantity: number;
  expiryDay: number;
  receivedDay: number;
}

export interface ConsumptionRecord {
  facilityId: string;
  medicineId: string;
  dailyHistory: number[];
  lastDispenseDay?: number;
}

export interface TransportRoute {
  fromFacilityId: string;
  toFacilityId: string;
  distanceKm: number;
  transitDays: number;
  maxTransferUnits: number;
  coldChainCapable: boolean;
  costPerUnit: number;
  disrupted?: boolean;
}

export interface NetworkDataset {
  scenarioId: 'classic-3-facility' | 'regional-6-facility' | 'custom-import';
  currentSimDay: number;
  anchorDateIso?: string;
  facilities: Facility[];
  medicines: Medicine[];
  batches: Batch[];
  consumption: ConsumptionRecord[];
  routes: TransportRoute[];
}

export interface DailyForecastPoint {
  day: number;
  expectedDemand: number;
  upper90Demand: number;
  projectedOnHand: number;
}

export interface FacilityMedicineForecast {
  facilityId: string;
  facilityName: string;
  medicineId: string;
  medicineName: string;
  avgDailyDemand: number;
  trendPct: number;
  trendDirection: 'RISING' | 'FALLING' | 'STABLE';
  demandStdDev: number;
  onHandStock: number;
  atRiskStock: number;
  usableStock: number;
  daysOfSupply: number;
  predictedStockoutDay: number | null;
  riskLevel: StockoutRiskLevel;
  batches: Array<Batch & { daysRemaining: number; atRiskUnits: number }>;
  series14d: DailyForecastPoint[];
}

export interface ExpiryRiskItem {
  batchId: string;
  facilityId: string;
  facilityName: string;
  medicineId: string;
  medicineName: string;
  quantity: number;
  expiryDay: number;
  daysRemaining: number;
  localConsumableUnits: number;
  atRiskUnits: number;
  wasteValue: number;
  urgency: ExpiryUrgency;
  recommendedAction: 'REDISTRIBUTE_SURPLUS' | 'PRIORITY_FEFO_DISPENSE' | 'SUPPLIER_ROTATION';
}

export interface DecisionBriefing {
  id: string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  category: 'STOCKOUT' | 'EXPIRY' | 'REDISTRIBUTION' | 'PROCUREMENT';
  title: string;
  rootCause: string;
  affectedScope: string;
  recommendedAction: string;
  counterfactual: string;
}

export interface TransferProposal {
  id: string;
  fromFacilityId: string;
  fromFacilityName: string;
  toFacilityId: string;
  toFacilityName: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  quantity: number;
  transitDays: number;
  transportCost: number;
  wasteUnitsRescued: number;
  wasteValueRescued: number;
  stockoutDaysSaved: number;
  donorPreDays: number;
  donorPostDays: number;
  recipientPreDays: number;
  recipientPostDays: number;
  score: number;
  constraints: {
    coldChainOk: boolean;
    shelfLifeOk: boolean;
    donorSafeOk: boolean;
    capacityOk: boolean;
  };
  reasoning: string;
}

export interface InTransitShipment {
  id: string;
  proposalId: string;
  fromFacilityId: string;
  fromFacilityName: string;
  toFacilityId: string;
  toFacilityName: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  quantity: number;
  expiryDay: number;
  dispatchedDay: number;
  arrivalDay: number;
  delayedDays: number;
}

export type AuditAction =
  | 'TRANSFER_APPROVED'
  | 'TRANSFER_MODIFIED'
  | 'TRANSFER_REJECTED'
  | 'TRANSFER_RECEIVED'
  | 'PO_APPROVED'
  | 'PO_RECEIVED'
  | 'STOCK_DISPENSED'
  | 'BATCH_RECEIVED'
  | 'SIM_STEPPED'
  | 'SHOCK_INJECTED'
  | 'SCENARIO_CHANGED'
  | 'DATASET_IMPORTED'
  | 'INTEGRATION_SYNCED'
  | 'USER_UPDATED';

export interface AuditLogEntry {
  id: string;
  simDay: number;
  timestampIso: string;
  actorName: string;
  actorRole: OperatorRole;
  action: AuditAction;
  targetId: string;
  summary: string;
}

export interface ProcurementRecommendation {
  id: string;
  facilityId: string;
  facilityName: string;
  medicineId: string;
  medicineName: string;
  avgDailyDemand: number;
  leadTimeDays: number;
  reorderPoint: number;
  usableOnHand: number;
  inTransitInbound: number;
  pendingRedistributionInbound: number;
  scheduledPoInbound: number;
  netPosition: number;
  recommendedOrderQty: number;
  offsetByRedistributionUnits: number;
  estimatedCost: number;
  urgency: 'EXPEDITE' | 'STANDARD';
  expectedArrivalDay: number;
  reasoning: string;
}

export interface ScheduledPurchaseOrder {
  id: string;
  recommendationId: string;
  facilityId: string;
  facilityName: string;
  medicineId: string;
  medicineName: string;
  quantity: number;
  orderedDay: number;
  arrivalDay: number;
  estimatedCost: number;
}

export interface IntelligenceSnapshot {
  currentSimDay: number;
  forecasts: FacilityMedicineForecast[];
  expiryRisks: ExpiryRiskItem[];
  proposals: TransferProposal[];
  procurement: ProcurementRecommendation[];
  briefings: DecisionBriefing[];
  kpis: {
    criticalStockouts: number;
    warningStockouts: number;
    atRiskUnitsTotal: number;
    atRiskValueTotal: number;
    totalOnHandUnits: number;
    potentialRescueUnits: number;
  };
}
