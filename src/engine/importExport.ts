import Papa from 'papaparse';
import { z } from 'zod';
import type {
  Batch,
  ConsumptionRecord,
  Facility,
  Medicine,
  NetworkDataset,
  TransportRoute,
} from './types.js';

const facilitySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(['CLINIC', 'HOSPITAL', 'DEPOT']),
  region: z.string().min(1),
  maxStorageUnits: z.number().positive(),
  coldChainEnabled: z.boolean(),
});

const medicineSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().min(1),
  unit: z.string().min(1),
  unitCost: z.number().nonnegative(),
  criticality: z.enum(['LIFE_SAVING', 'ESSENTIAL', 'STANDARD']),
  requiresColdChain: z.boolean(),
  supplierLeadTimeDays: z.number().int().positive(),
  minOrderQty: z.number().int().positive(),
});

const batchSchema = z.object({
  id: z.string().min(1),
  facilityId: z.string().min(1),
  medicineId: z.string().min(1),
  quantity: z.number().nonnegative(),
  expiryDay: z.number().int(),
  receivedDay: z.number().int(),
});

const datasetSchema = z.object({
  scenarioId: z.enum(['classic-3-facility', 'regional-6-facility', 'custom-import']).optional(),
  currentSimDay: z.number().int().nonnegative().default(0),
  facilities: z.array(facilitySchema).min(1).max(500),
  medicines: z.array(medicineSchema).min(1).max(500),
  batches: z.array(batchSchema).max(5000),
  consumption: z.array(
    z.object({
      facilityId: z.string().min(1),
      medicineId: z.string().min(1),
      dailyHistory: z.array(z.number().nonnegative()).min(1).max(365),
    }),
  ).max(5000),
  routes: z.array(
    z.object({
      fromFacilityId: z.string().min(1),
      toFacilityId: z.string().min(1),
      distanceKm: z.number().nonnegative(),
      transitDays: z.number().int().nonnegative(),
      maxTransferUnits: z.number().int().positive(),
      coldChainCapable: z.boolean(),
      costPerUnit: z.number().nonnegative(),
      disrupted: z.boolean().optional(),
    }),
  ).max(10_000),
});

const csvRowSchema = z.object({
  facilityId: z.string().min(1),
  facilityName: z.string().min(1),
  facilityType: z.enum(['CLINIC', 'HOSPITAL', 'DEPOT']).default('CLINIC'),
  medicineId: z.string().min(1),
  medicineName: z.string().min(1),
  criticality: z.enum(['LIFE_SAVING', 'ESSENTIAL', 'STANDARD']).default('ESSENTIAL'),
  requiresColdChain: z
    .enum(['true', 'false', 'TRUE', 'FALSE', '1', '0'])
    .optional()
    .transform((v) => v === 'true' || v === 'TRUE' || v === '1'),
  unitCost: z.coerce.number().positive().default(10),
  supplierLeadTimeDays: z.coerce.number().int().positive().default(7),
  batchId: z.string().min(1),
  quantity: z.coerce.number().positive(),
  expiryDaysRemaining: z.coerce.number().int().positive(),
  dailyDemandOrHistory: z.string().min(1),
});

function parseDemandHistory(raw: string): number[] | null {
  const parts = raw
    .split(';')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n >= 0);
  if (parts.length === 0) return null;
  if (parts.length === 1) {
    const val = parts[0]!;
    return [val, val, val, val, val, val, val];
  }
  return parts;
}

export function buildDefaultRoutes(facilities: Facility[]): TransportRoute[] {
  const routes: TransportRoute[] = [];
  for (const from of facilities) {
    for (const to of facilities) {
      if (from.id === to.id) continue;
      routes.push({
        fromFacilityId: from.id,
        toFacilityId: to.id,
        distanceKm: 25,
        transitDays: 1,
        maxTransferUnits: 100,
        coldChainCapable: from.coldChainEnabled && to.coldChainEnabled,
        costPerUnit: 1.0,
      });
    }
  }
  return routes;
}

export type ImportResult =
  | { ok: true; dataset: NetworkDataset; summary: string }
  | { ok: false; errors: string[] };

export function parseAndApplyImport(
  format: 'csv' | 'json',
  mode: 'replace' | 'upsert',
  content: string,
  existing: NetworkDataset,
): ImportResult {
  if (format === 'json') {
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(content);
    } catch {
      return { ok: false, errors: ['Invalid JSON syntax'] };
    }

    // Support exporting full report JSON where dataset is nested under .dataset
    const candidate =
      rawJson && typeof rawJson === 'object' && 'dataset' in rawJson
        ? (rawJson as { dataset: unknown }).dataset
        : rawJson;

    const parsed = datasetSchema.safeParse(candidate);
    if (!parsed.success) {
      return {
        ok: false,
        errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`),
      };
    }

    if (mode === 'replace') {
      return {
        ok: true,
        dataset: { ...parsed.data, scenarioId: 'custom-import' },
        summary: `Replaced network via JSON (${parsed.data.facilities.length} facilities, ${parsed.data.batches.length} batches)`,
      };
    }

    // Upsert mode
    const nextBatches = [...existing.batches];
    for (const b of parsed.data.batches) {
      const idx = nextBatches.findIndex((eb) => eb.id === b.id);
      if (idx >= 0) nextBatches[idx] = b;
      else nextBatches.push(b);
    }
    return {
      ok: true,
      dataset: { ...existing, batches: nextBatches },
      summary: `Upserted ${parsed.data.batches.length} batches via JSON`,
    };
  }

  // Flat CSV parsing
  const csv = Papa.parse<Record<string, string>>(content.trim(), {
    header: true,
    skipEmptyLines: true,
  });

  if (csv.errors.length > 0) {
    return {
      ok: false,
      errors: csv.errors.map((e) => `Row ${(e.row ?? 0) + 2}: ${e.message}`),
    };
  }
  if (csv.data.length === 0) {
    return { ok: false, errors: ['CSV contains no data rows'] };
  }

  const errors: string[] = [];
  const facMap = new Map<string, Facility>();
  const medMap = new Map<string, Medicine>();
  const batches: Batch[] = [];
  const consumptionMap = new Map<string, ConsumptionRecord>();

  if (mode === 'upsert') {
    for (const f of existing.facilities) facMap.set(f.id, f);
    for (const m of existing.medicines) medMap.set(m.id, m);
    for (const c of existing.consumption) consumptionMap.set(`${c.facilityId}::${c.medicineId}`, c);
  }

  const baseDay = mode === 'upsert' ? existing.currentSimDay : 0;

  csv.data.forEach((rawRow, index) => {
    const rowNum = index + 2;
    const parsed = csvRowSchema.safeParse(rawRow);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors.push(`Row ${rowNum} (${issue.path.join('.')}): ${issue.message}`);
      }
      return;
    }

    const r = parsed.data;
    const history = parseDemandHistory(r.dailyDemandOrHistory);
    if (!history) {
      errors.push(`Row ${rowNum} (dailyDemandOrHistory): invalid numeric demand`);
      return;
    }

    if (!facMap.has(r.facilityId)) {
      facMap.set(r.facilityId, {
        id: r.facilityId,
        name: r.facilityName,
        type: r.facilityType,
        region: 'Imported',
        maxStorageUnits: 1500,
        coldChainEnabled: true,
      });
    }

    if (!medMap.has(r.medicineId)) {
      medMap.set(r.medicineId, {
        id: r.medicineId,
        name: r.medicineName,
        category: 'General',
        unit: 'units',
        unitCost: r.unitCost,
        criticality: r.criticality,
        requiresColdChain: r.requiresColdChain,
        supplierLeadTimeDays: r.supplierLeadTimeDays,
        minOrderQty: 20,
      });
    }

    batches.push({
      id: r.batchId,
      facilityId: r.facilityId,
      medicineId: r.medicineId,
      quantity: r.quantity,
      expiryDay: baseDay + r.expiryDaysRemaining,
      receivedDay: baseDay,
    });

    consumptionMap.set(`${r.facilityId}::${r.medicineId}`, {
      facilityId: r.facilityId,
      medicineId: r.medicineId,
      dailyHistory: history,
    });
  });

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const facilities = Array.from(facMap.values());
  const medicines = Array.from(medMap.values());
  const consumption = Array.from(consumptionMap.values());

  if (mode === 'replace') {
    return {
      ok: true,
      dataset: {
        scenarioId: 'custom-import',
        currentSimDay: 0,
        facilities,
        medicines,
        batches,
        consumption,
        routes: buildDefaultRoutes(facilities),
      },
      summary: `Imported CSV network (${facilities.length} facilities, ${batches.length} batches)`,
    };
  }

  const mergedBatches = [...existing.batches];
  for (const b of batches) {
    const idx = mergedBatches.findIndex((eb) => eb.id === b.id);
    if (idx >= 0) mergedBatches[idx] = b;
    else mergedBatches.push(b);
  }

  return {
    ok: true,
    dataset: {
      ...existing,
      facilities,
      medicines,
      batches: mergedBatches,
      consumption,
    },
    summary: `Upserted ${batches.length} batches via CSV`,
  };
}

export function exportDatasetCsv(dataset: NetworkDataset): string {
  const facMap = new Map(dataset.facilities.map((f) => [f.id, f]));
  const medMap = new Map(dataset.medicines.map((m) => [m.id, m]));
  const consMap = new Map(
    dataset.consumption.map((c) => [`${c.facilityId}::${c.medicineId}`, c]),
  );

  const rows = dataset.batches.map((b) => {
    const fac = facMap.get(b.facilityId);
    const med = medMap.get(b.medicineId);
    const cons = consMap.get(`${b.facilityId}::${b.medicineId}`);
    return {
      facilityId: b.facilityId,
      facilityName: fac?.name ?? b.facilityId,
      facilityType: fac?.type ?? 'CLINIC',
      medicineId: b.medicineId,
      medicineName: med?.name ?? b.medicineId,
      criticality: med?.criticality ?? 'ESSENTIAL',
      requiresColdChain: String(med?.requiresColdChain ?? false),
      unitCost: med?.unitCost ?? 10,
      supplierLeadTimeDays: med?.supplierLeadTimeDays ?? 7,
      batchId: b.id,
      quantity: b.quantity,
      expiryDaysRemaining: Math.max(1, b.expiryDay - dataset.currentSimDay),
      dailyDemandOrHistory: cons ? cons.dailyHistory.join(';') : '1',
    };
  });

  return Papa.unparse(rows, { escapeFormulae: true });
}

export const SAMPLE_CSV_TEMPLATE = `facilityId,facilityName,facilityType,medicineId,medicineName,criticality,requiresColdChain,unitCost,supplierLeadTimeDays,batchId,quantity,expiryDaysRemaining,dailyDemandOrHistory
fac-a,Facility A (Metro Clinic),CLINIC,med-x,Medicine X,LIFE_SAVING,false,15,7,A-X-01,5,45,1;1;2;1;1;2
fac-b,Facility B (District Hospital),HOSPITAL,med-x,Medicine X,LIFE_SAVING,false,15,7,B-X-01,60,18,2;2;2;2;2;2
fac-b,Facility B (District Hospital),HOSPITAL,med-x,Medicine X,LIFE_SAVING,false,15,7,B-X-02,40,90,2;2;2;2;2;2
`;
