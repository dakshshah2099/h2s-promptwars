import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import { z } from 'zod';
import { buildDefaultRoutes } from '../src/engine/importExport.js';
import type {
  Batch,
  ConsumptionRecord,
  Facility,
  Medicine,
  NetworkDataset,
  TransportRoute,
} from '../src/engine/types.js';
import type { AppEnv } from './env.js';

const IDENTIFIER_RE = /^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)?$/;

export interface TableMapping {
  facilities?: string;
  medicines?: string;
  batches?: string;
  consumption?: string;
  routes?: string;
}

const boolLike = z.union([z.boolean(), z.number()]).transform((v) => Boolean(Number(v)));

const relFacilitySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(['CLINIC', 'HOSPITAL', 'DEPOT']).default('CLINIC'),
  region: z.string().default('Imported'),
  maxStorageUnits: z.coerce.number().int().positive().default(500),
  coldChainEnabled: boolLike.default(false),
});

const relMedicineSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().default('General'),
  unit: z.string().default('vials'),
  unitCost: z.coerce.number().nonnegative().default(10),
  criticality: z.enum(['LIFE_SAVING', 'ESSENTIAL', 'STANDARD']).default('ESSENTIAL'),
  requiresColdChain: boolLike.default(false),
  supplierLeadTimeDays: z.coerce.number().int().min(1).max(60).default(7),
  minOrderQty: z.coerce.number().int().positive().default(20),
});

const relBatchSchema = z.object({
  id: z.string().min(1),
  facilityId: z.string().min(1),
  medicineId: z.string().min(1),
  quantity: z.coerce.number().int().nonnegative(),
  expiryDay: z.coerce.number().int().positive(),
  receivedDay: z.coerce.number().int().nonnegative().default(0),
});

const relRouteSchema = z.object({
  fromFacilityId: z.string().min(1),
  toFacilityId: z.string().min(1),
  distanceKm: z.coerce.number().nonnegative().default(20),
  transitDays: z.coerce.number().int().nonnegative().default(1),
  maxTransferUnits: z.coerce.number().int().positive().default(100),
  coldChainCapable: boolLike.default(false),
  costPerUnit: z.coerce.number().nonnegative().default(1),
  disrupted: boolLike.optional(),
});

export type DbIngestResult =
  | {
      ok: true;
      dataset: NetworkDataset;
      summary: string;
      counts: { facilities: number; medicines: number; batches: number; routes: number };
    }
  | { ok: false; errors: string[] };

function mapFacilityRow(r: Record<string, unknown>) {
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    region: r.region,
    maxStorageUnits: r.maxStorageUnits ?? r.max_storage_units,
    coldChainEnabled: r.coldChainEnabled ?? r.cold_chain_enabled,
  };
}

function mapMedicineRow(r: Record<string, unknown>) {
  return {
    id: r.id,
    name: r.name,
    category: r.category,
    unit: r.unit,
    unitCost: r.unitCost ?? r.unit_cost,
    criticality: r.criticality,
    requiresColdChain: r.requiresColdChain ?? r.requires_cold_chain,
    supplierLeadTimeDays: r.supplierLeadTimeDays ?? r.supplier_lead_time_days,
    minOrderQty: r.minOrderQty ?? r.min_order_qty,
  };
}

function mapBatchRow(r: Record<string, unknown>) {
  return {
    id: r.id,
    facilityId: r.facilityId ?? r.facility_id,
    medicineId: r.medicineId ?? r.medicine_id,
    quantity: r.quantity,
    expiryDay: r.expiryDay ?? r.expiry_day,
    receivedDay: r.receivedDay ?? r.received_day ?? 0,
  };
}

function mapConsumptionRow(r: Record<string, unknown>): ConsumptionRecord | null {
  const facilityId = String(r.facilityId ?? r.facility_id ?? '');
  const medicineId = String(r.medicineId ?? r.medicine_id ?? '');
  if (!facilityId || !medicineId) return null;

  let dailyHistory: number[] = [1];
  const rawHist = r.dailyHistory ?? r.daily_history ?? r.daily_history_json;
  if (Array.isArray(rawHist)) {
    dailyHistory = rawHist.map((n) => Math.max(0, Number(n) || 0));
  } else if (typeof rawHist === 'string') {
    const trimmed = rawHist.trim();
    if (trimmed.startsWith('[')) {
      dailyHistory = (JSON.parse(trimmed) as unknown[]).map((n) => Math.max(0, Number(n) || 0));
    } else if (trimmed.length > 0) {
      dailyHistory = trimmed.split(';').map((n) => Math.max(0, Number(n) || 0));
    }
  }
  if (dailyHistory.length === 0) dailyHistory = [1];
  const lastDispense = r.lastDispenseDay ?? r.last_dispense_day;
  return {
    facilityId,
    medicineId,
    dailyHistory,
    ...(lastDispense !== null && lastDispense !== undefined
      ? { lastDispenseDay: Number(lastDispense) }
      : {}),
  };
}

function mapRouteRow(r: Record<string, unknown>) {
  return {
    fromFacilityId: r.fromFacilityId ?? r.from_facility_id,
    toFacilityId: r.toFacilityId ?? r.to_facility_id,
    distanceKm: r.distanceKm ?? r.distance_km,
    transitDays: r.transitDays ?? r.transit_days,
    maxTransferUnits: r.maxTransferUnits ?? r.max_transfer_units,
    coldChainCapable: r.coldChainCapable ?? r.cold_chain_capable,
    costPerUnit: r.costPerUnit ?? r.cost_per_unit,
    disrupted: r.disrupted,
  };
}

function normalizeSingleFacilityRaw(
  raw: {
    facilityProfile?: Record<string, unknown>[];
    facilities: Record<string, unknown>[];
    medicines: Record<string, unknown>[];
    batches: Record<string, unknown>[];
    consumption: Record<string, unknown>[];
    routes: Record<string, unknown>[];
  },
  fallbackFacilityId?: string,
) {
  if (raw.facilities.length > 0) return raw;
  const profile = raw.facilityProfile?.[0];
  const facId = String(profile?.id ?? fallbackFacilityId ?? '').trim();
  if (!facId) return raw;

  const injectedFacility: Record<string, unknown> = profile
    ? { ...profile, id: facId }
    : { id: facId, name: facId, type: 'CLINIC', region: 'Local', maxStorageUnits: 500, coldChainEnabled: 0 };

  return {
    facilities: [injectedFacility],
    medicines: raw.medicines,
    batches: raw.batches.map((b) => ({
      ...b,
      facilityId: b.facilityId ?? b.facility_id ?? facId,
    })),
    consumption: raw.consumption.map((c) => ({
      ...c,
      facilityId: c.facilityId ?? c.facility_id ?? facId,
    })),
    routes: raw.routes,
  };
}

function buildIngestedDataset(
  raw: {
    facilities: Record<string, unknown>[];
    medicines: Record<string, unknown>[];
    batches: Record<string, unknown>[];
    consumption: Record<string, unknown>[];
    routes: Record<string, unknown>[];
  },
  currentDataset: NetworkDataset,
  mode: 'replace' | 'upsert',
  sourceLabel: string,
): DbIngestResult {
  const errors: string[] = [];
  const facilities: Facility[] = [];
  raw.facilities.forEach((row, idx) => {
    const parsed = relFacilitySchema.safeParse(mapFacilityRow(row));
    if (!parsed.success) errors.push(`facilities[${idx}]: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
    else facilities.push(parsed.data);
  });

  const medicines: Medicine[] = [];
  raw.medicines.forEach((row, idx) => {
    const parsed = relMedicineSchema.safeParse(mapMedicineRow(row));
    if (!parsed.success) errors.push(`medicines[${idx}]: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
    else medicines.push(parsed.data);
  });

  const batches: Batch[] = [];
  raw.batches.forEach((row, idx) => {
    const parsed = relBatchSchema.safeParse(mapBatchRow(row));
    if (!parsed.success) errors.push(`batches[${idx}]: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
    else batches.push(parsed.data);
  });

  const consumption: ConsumptionRecord[] = [];
  raw.consumption.forEach((row, idx) => {
    try {
      const mapped = mapConsumptionRow(row);
      if (!mapped) errors.push(`consumption[${idx}]: missing facility_id or medicine_id`);
      else consumption.push(mapped);
    } catch {
      errors.push(`consumption[${idx}]: invalid daily_history_json`);
    }
  });

  const routes: TransportRoute[] = [];
  raw.routes.forEach((row, idx) => {
    const parsed = relRouteSchema.safeParse(mapRouteRow(row));
    if (!parsed.success) errors.push(`routes[${idx}]: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
    else routes.push(parsed.data);
  });

  if (facilities.length === 0) errors.push('facilities table returned 0 rows');
  if (medicines.length === 0) errors.push('medicines table returned 0 rows');
  if (errors.length > 0) {
    return { ok: false, errors: errors.slice(0, 12) };
  }

  if (mode === 'replace') {
    const finalRoutes = routes.length > 0 ? routes : buildDefaultRoutes(facilities);
    return {
      ok: true,
      dataset: {
        scenarioId: 'custom-import',
        currentSimDay: 0,
        anchorDateIso: currentDataset.anchorDateIso,
        facilities,
        medicines,
        batches,
        consumption,
        routes: finalRoutes,
      },
      summary: `Ingested ${facilities.length} facilities, ${medicines.length} medicines, ${batches.length} batches from ${sourceLabel}`,
      counts: {
        facilities: facilities.length,
        medicines: medicines.length,
        batches: batches.length,
        routes: finalRoutes.length,
      },
    };
  }

  const facMap = new Map(currentDataset.facilities.map((f) => [f.id, f]));
  for (const f of facilities) facMap.set(f.id, f);
  const medMap = new Map(currentDataset.medicines.map((m) => [m.id, m]));
  for (const m of medicines) medMap.set(m.id, m);
  const batchMap = new Map(currentDataset.batches.map((b) => [`${b.id}::${b.facilityId}::${b.medicineId}`, b]));
  for (const b of batches) batchMap.set(`${b.id}::${b.facilityId}::${b.medicineId}`, b);
  const consMap = new Map(currentDataset.consumption.map((c) => [`${c.facilityId}::${c.medicineId}`, c]));
  for (const c of consumption) consMap.set(`${c.facilityId}::${c.medicineId}`, c);
  const routeMap = new Map(currentDataset.routes.map((r) => [`${r.fromFacilityId}::${r.toFacilityId}`, r]));
  for (const r of routes) routeMap.set(`${r.fromFacilityId}::${r.toFacilityId}`, r);

  const mergedFacs = Array.from(facMap.values());
  const mergedRoutes =
    routeMap.size > 0 ? Array.from(routeMap.values()) : buildDefaultRoutes(mergedFacs);

  return {
    ok: true,
    dataset: {
      ...currentDataset,
      facilities: mergedFacs,
      medicines: Array.from(medMap.values()),
      batches: Array.from(batchMap.values()),
      consumption: Array.from(consMap.values()),
      routes: mergedRoutes,
    },
    summary: `Upserted ${batches.length} batches across ${facilities.length} facilities from ${sourceLabel}`,
    counts: {
      facilities: mergedFacs.length,
      medicines: medMap.size,
      batches: batchMap.size,
      routes: mergedRoutes.length,
    },
  };
}

function readSqliteTable(db: DatabaseSyncType, candidates: string[]): Record<string, unknown>[] {
  for (const name of candidates) {
    const exists = db
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?")
      .get(name);
    if (exists) {
      return db.prepare(`SELECT * FROM "${name}" LIMIT 5000`).all() as Record<string, unknown>[];
    }
  }
  return [];
}

export async function ingestFromSqliteBuffer(
  buffer: Uint8Array,
  currentDataset: NetworkDataset,
  mode: 'replace' | 'upsert',
  tables: TableMapping = {},
  facilityId?: string,
): Promise<DbIngestResult> {
  if (buffer.byteLength === 0 || buffer.byteLength > 10 * 1024 * 1024) {
    return { ok: false, errors: ['SQLite file must be between 1 byte and 10 MB'] };
  }

  const sqliteMod = (
    typeof process !== 'undefined' && typeof process.getBuiltinModule === 'function'
      ? process.getBuiltinModule('node:sqlite')
      : null
  ) as typeof import('node:sqlite') | null;
  if (!sqliteMod) {
    return { ok: false, errors: ['SQLite file ingestion is not supported in this runtime'] };
  }
  const { DatabaseSync } = sqliteMod;

  const tmpPath = path.join(os.tmpdir(), `medpulse-ingest-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  let db: DatabaseSyncType | null = null;
  try {
    fs.writeFileSync(tmpPath, buffer);
    db = new DatabaseSync(tmpPath, { readOnly: true });
    const raw = normalizeSingleFacilityRaw(
      {
        facilityProfile: readSqliteTable(db, ['facility_profile']),
        facilities: readSqliteTable(db, tables.facilities ? [tables.facilities] : ['facilities']),
        medicines: readSqliteTable(db, tables.medicines ? [tables.medicines] : ['medicines']),
        batches: readSqliteTable(db, tables.batches ? [tables.batches] : ['batches']),
        consumption: readSqliteTable(
          db,
          tables.consumption ? [tables.consumption] : ['consumption_history', 'consumption'],
        ),
        routes: readSqliteTable(
          db,
          tables.routes ? [tables.routes] : ['transport_routes', 'routes'],
        ),
      },
      facilityId,
    );
    return buildIngestedDataset(raw, currentDataset, mode, 'SQLite DB');
  } catch (err) {
    return {
      ok: false,
      errors: [err instanceof Error ? err.message : 'Failed to read SQLite database'],
    };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}

export function isSafeDbConnectionUrl(rawUrl: string, env: AppEnv): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    return false;
  }
  if (env.AUTH_MODE !== 'prod') return true;
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '::1' ||
    host.endsWith('.local') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return false;
  }
  return true;
}

function quotePgIdentifier(name: string): string {
  if (!IDENTIFIER_RE.test(name)) {
    throw new Error(`Invalid SQL table identifier: ${name}`);
  }
  return name
    .split('.')
    .map((part) => `"${part}"`)
    .join('.');
}

export async function ingestFromPostgresUrl(
  connectionUrl: string,
  env: AppEnv,
  currentDataset: NetworkDataset,
  mode: 'replace' | 'upsert',
  tables: TableMapping = {},
  facilityId?: string,
): Promise<DbIngestResult> {
  if (!isSafeDbConnectionUrl(connectionUrl, env)) {
    return {
      ok: false,
      errors: ['Invalid or disallowed PostgreSQL connection URL'],
    };
  }

  const { Client } = await import('pg');
  const client = new Client({
    connectionString: connectionUrl,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10_000,
    ...(env.AUTH_MODE === 'prod' ? { ssl: { rejectUnauthorized: true } } : {}),
  });

  try {
    await client.connect();
    await client.query('BEGIN READ ONLY');

    const queryTable = async (candidates: string[], optional = false): Promise<Record<string, unknown>[]> => {
      for (const name of candidates) {
        try {
          const res = await client.query(`SELECT * FROM ${quotePgIdentifier(name)} LIMIT 5000`);
          return res.rows as Record<string, unknown>[];
        } catch (err) {
          if (optional) continue;
          if (candidates.length > 1) continue;
          throw err;
        }
      }
      return [];
    };

    const raw = normalizeSingleFacilityRaw(
      {
        facilityProfile: await queryTable(['facility_profile'], true),
        facilities: await queryTable(tables.facilities ? [tables.facilities] : ['facilities'], true),
        medicines: await queryTable(tables.medicines ? [tables.medicines] : ['medicines']),
        batches: await queryTable(tables.batches ? [tables.batches] : ['batches']),
        consumption: await queryTable(
          tables.consumption ? [tables.consumption] : ['consumption_history', 'consumption'],
          true,
        ),
        routes: await queryTable(
          tables.routes ? [tables.routes] : ['transport_routes', 'routes'],
          true,
        ),
      },
      facilityId,
    );

    await client.query('ROLLBACK');
    return buildIngestedDataset(raw, currentDataset, mode, 'PostgreSQL');
  } catch (err) {
    return {
      ok: false,
      errors: [err instanceof Error ? err.message : 'PostgreSQL ingestion failed'],
    };
  } finally {
    await client.end().catch(() => {});
  }
}
