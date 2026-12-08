import { Hono } from 'hono';
import { z } from 'zod';
import { createClassicPreset } from '../../src/data/classicPreset.js';
import { createRegionalPreset } from '../../src/data/regionalPreset.js';
import { analyzeCoreIntelligence } from '../../src/engine/briefings.js';
import { exportDatasetCsv, parseAndApplyImport } from '../../src/engine/importExport.js';
import { applyShockEvent } from '../../src/engine/shocks.js';
import { advanceSimulationDays } from '../../src/engine/simulator.js';
import { appendAuditEntry } from '../audit.js';
import { requireRole } from '../auth.js';
import { ingestFromPostgresUrl, ingestFromSqliteBuffer, type TableMapping } from '../dbIngest.js';
import type { AppEnv } from '../env.js';
import { FACILITY_SCHEMA_DDL } from '../facilitySchema.js';
import {
  createRateLimiter,
  dashboardPayload,
  filterDashboardForActor,
  type AuthMiddleware,
} from '../middleware.js';
import type { Store } from '../storeSchema.js';

const stepSchema = z.object({
  days: z.union([z.literal(1), z.literal(3), z.literal(7)]),
});

const scenarioSchema = z.object({
  scenarioId: z.enum(['classic-3-facility', 'regional-6-facility']),
});

const shockSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('DEMAND_SPIKE'),
    facilityId: z.string().optional(),
    medicineId: z.string().optional(),
    multiplier: z.number().min(1.1).max(5).optional(),
  }),
  z.object({
    type: z.literal('SUPPLIER_DELAY'),
    medicineId: z.string().min(1),
    extraDays: z.number().int().min(1).max(30).optional(),
  }),
  z.object({
    type: z.literal('ROUTE_DISRUPTION'),
    fromFacilityId: z.string().min(1),
    toFacilityId: z.string().min(1),
  }),
  z.object({
    type: z.literal('BATCH_SPOILAGE'),
    facilityId: z.string().optional(),
    medicineId: z.string().optional(),
    spoilageFraction: z.number().min(0.05).max(1).optional(),
  }),
]);

const importSchema = z.object({
  format: z.enum(['csv', 'json']),
  mode: z.enum(['replace', 'upsert']).default('replace'),
  content: z.string().min(1).max(1_000_000),
});

const postgresIngestSchema = z.object({
  source: z.literal('postgres'),
  connectionUrl: z.string().min(10).max(1000),
  mode: z.enum(['replace', 'upsert']).default('replace'),
  facilityId: z.string().min(1).optional(),
  tables: z
    .object({
      facilities: z.string().optional(),
      medicines: z.string().optional(),
      batches: z.string().optional(),
      consumption: z.string().optional(),
      routes: z.string().optional(),
    })
    .optional(),
});

export function registerScenarioRoutes(
  app: Hono,
  env: AppEnv,
  store: Store,
  auth: AuthMiddleware,
): void {
  const importLimiter = createRateLimiter(20, 60_000);
  app.post(
    '/api/simulate/step',
    auth,
    requireRole(['DIRECTOR', 'OFFICER']),
    async (c) => {
      const parsed = stepSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json({ error: 'days must be 1, 3, or 7' }, 400);
      }

      const state = await store.getState();
      const actor = c.get('user');
      const result = advanceSimulationDays(
        state.dataset,
        state.inTransit,
        state.scheduledOrders,
        parsed.data.days,
      );

      const nextAudit = appendAuditEntry(
        state.auditLog,
        result.dataset.currentSimDay,
        actor,
        'SIM_STEPPED',
        `day-${result.dataset.currentSimDay}`,
        `Advanced +${parsed.data.days}d to Day ${result.dataset.currentSimDay} (delivered ${result.deliveredShipments} transfers, ${result.deliveredOrders} POs; expired ${result.expiredUnits}u)`,
      );

      const nextState = {
        ...state,
        currentSimDay: result.dataset.currentSimDay,
        dataset: result.dataset,
        inTransit: result.inTransit,
        scheduledOrders: result.scheduledOrders,
        rejectedPairs: [],
        auditLog: nextAudit,
      };
      await store.setState(nextState);
      return c.json(dashboardPayload(nextState));
    },
  );

  app.post('/api/scenario/reset', auth, requireRole(['DIRECTOR']), async (c) => {
    const state = await store.getState();
    const actor = c.get('user');
    const dataset =
      state.scenarioId === 'regional-6-facility'
        ? createRegionalPreset()
        : createClassicPreset();
    const nextAudit = appendAuditEntry(
      state.auditLog,
      0,
      actor,
      'SCENARIO_CHANGED',
      state.scenarioId,
      `Reset simulation to ${state.scenarioId} Day 0 baseline`,
    );

    const nextState = {
      ...state,
      currentSimDay: 0,
      dataset,
      inTransit: [],
      rejectedPairs: [],
      scheduledOrders: [],
      auditLog: nextAudit,
    };
    await store.setState(nextState);
    return c.json(dashboardPayload(nextState));
  });

  app.post('/api/scenario/load', auth, requireRole(['DIRECTOR']), async (c) => {
    const parsed = scenarioSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid scenarioId' }, 400);
    }

    const state = await store.getState();
    const actor = c.get('user');
    const dataset =
      parsed.data.scenarioId === 'regional-6-facility'
        ? createRegionalPreset()
        : createClassicPreset();
    const nextAudit = appendAuditEntry(
      state.auditLog,
      0,
      actor,
      'SCENARIO_CHANGED',
      parsed.data.scenarioId,
      `Switched active scenario to ${parsed.data.scenarioId}`,
    );

    const nextState = {
      ...state,
      scenarioId: parsed.data.scenarioId,
      currentSimDay: 0,
      dataset,
      inTransit: [],
      rejectedPairs: [],
      scheduledOrders: [],
      auditLog: nextAudit,
    };
    await store.setState(nextState);
    return c.json(dashboardPayload(nextState));
  });

  app.post('/api/simulate/shock', auth, requireRole(['DIRECTOR']), async (c) => {
    const parsed = shockSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid shock payload' }, 400);
    }

    const state = await store.getState();
    const actor = c.get('user');
    const result = applyShockEvent(
      state.dataset,
      state.inTransit,
      state.scheduledOrders,
      parsed.data,
    );
    const nextAudit = appendAuditEntry(
      state.auditLog,
      state.currentSimDay,
      actor,
      'SHOCK_INJECTED',
      parsed.data.type,
      result.summary,
    );

    const nextState = {
      ...state,
      dataset: result.dataset,
      inTransit: result.inTransit,
      scheduledOrders: result.scheduledOrders,
      auditLog: nextAudit,
    };
    await store.setState(nextState);
    return c.json(dashboardPayload(nextState));
  });

  app.post('/api/import', auth, requireRole(['DIRECTOR']), async (c) => {
    const parsed = importSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid import payload', errors: ['Invalid request body'] }, 400);
    }

    const state = await store.getState();
    const actor = c.get('user');
    const result = parseAndApplyImport(
      parsed.data.format,
      parsed.data.mode,
      parsed.data.content,
      state.dataset,
    );

    if (!result.ok) {
      return c.json({ error: result.errors[0] ?? 'Validation failed', errors: result.errors }, 400);
    }

    const nextAudit = appendAuditEntry(
      state.auditLog,
      result.dataset.currentSimDay,
      actor,
      'DATASET_IMPORTED',
      `${parsed.data.format}-${parsed.data.mode}`,
      result.summary,
    );

    const nextState = {
      ...state,
      currentSimDay: result.dataset.currentSimDay,
      dataset: result.dataset,
      inTransit: parsed.data.mode === 'replace' ? [] : state.inTransit,
      rejectedPairs: parsed.data.mode === 'replace' ? [] : state.rejectedPairs,
      scheduledOrders: parsed.data.mode === 'replace' ? [] : state.scheduledOrders,
      auditLog: nextAudit,
    };
    await store.setState(nextState);
    return c.json(dashboardPayload(nextState));
  });

  app.get('/api/import/facility-schema.sql', auth, () => {
    return new Response(FACILITY_SCHEMA_DDL, {
      status: 200,
      headers: {
        'Content-Type': 'application/sql; charset=utf-8',
        'Content-Disposition': 'attachment; filename="medpulse-facility-schema.sql"',
      },
    });
  });

  app.post('/api/import/db', auth, importLimiter, requireRole(['DIRECTOR']), async (c) => {
    const contentType = c.req.header('content-type') ?? '';
    const state = await store.getState();
    const actor = c.get('user');

    let mode: 'replace' | 'upsert' = 'replace';
    let result: Awaited<ReturnType<typeof ingestFromPostgresUrl>>;

    if (contentType.includes('multipart/form-data')) {
      const body = await c.req.parseBody().catch(() => null);
      const file = body?.file;
      const rawMode = body?.mode;
      const facilityId = typeof body?.facilityId === 'string' && body.facilityId.trim() ? body.facilityId.trim() : undefined;
      mode = rawMode === 'upsert' ? 'upsert' : 'replace';
      if (!(file instanceof File)) {
        return c.json({ error: 'Missing SQLite database file', errors: ['Missing file field'] }, 400);
      }
      const buffer = new Uint8Array(await file.arrayBuffer());
      let tables: TableMapping = {};
      if (typeof body?.tables === 'string' && body.tables.trim()) {
        try {
          tables = JSON.parse(body.tables) as TableMapping;
        } catch {
          return c.json({ error: 'Invalid table mapping JSON', errors: ['Invalid table mapping'] }, 400);
        }
      }
      result = await ingestFromSqliteBuffer(buffer, state.dataset, mode, tables, facilityId);
    } else {
      const parsed = postgresIngestSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        return c.json(
          { error: 'Invalid PostgreSQL ingestion payload', errors: ['Invalid request body'] },
          400,
        );
      }
      mode = parsed.data.mode;
      result = await ingestFromPostgresUrl(
        parsed.data.connectionUrl,
        env,
        state.dataset,
        mode,
        parsed.data.tables,
        parsed.data.facilityId,
      );
    }

    if (!result.ok) {
      return c.json({ error: result.errors[0] ?? 'DB ingestion failed', errors: result.errors }, 400);
    }

    const nextAudit = appendAuditEntry(
      state.auditLog,
      result.dataset.currentSimDay,
      actor,
      'DATASET_IMPORTED',
      `db-${mode}`,
      result.summary,
    );

    const nextState = {
      ...state,
      currentSimDay: result.dataset.currentSimDay,
      dataset: result.dataset,
      inTransit: mode === 'replace' ? [] : state.inTransit,
      rejectedPairs: mode === 'replace' ? [] : state.rejectedPairs,
      scheduledOrders: mode === 'replace' ? [] : state.scheduledOrders,
      auditLog: nextAudit,
    };
    await store.setState(nextState);
    return c.json({ ...dashboardPayload(nextState), counts: result.counts });
  });

  app.get('/api/export', auth, async (c) => {
    const actor = c.get('user');
    if (actor.role === 'PHARMACIST' && !actor.facilityId) {
      return c.json({ error: 'Pharmacist account has no assigned facility' }, 403);
    }
    const format = c.req.query('format') === 'csv' ? 'csv' : 'json';
    const state = await store.getState();
    const intelligence = analyzeCoreIntelligence(
      state.dataset,
      state.inTransit,
      state.rejectedPairs,
      state.scheduledOrders,
    );
    const filtered = filterDashboardForActor(state, intelligence, actor);

    if (format === 'csv') {
      const csv = exportDatasetCsv(filtered.dataset);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="medpulse-inventory.csv"',
        },
      });
    }

    return new Response(
      JSON.stringify(
        {
          scenarioId: state.scenarioId,
          currentSimDay: state.currentSimDay,
          ...filtered,
        },
        null,
        2,
      ),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="medpulse-report.json"',
        },
      },
    );
  });
}
