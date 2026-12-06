import type { MiddlewareHandler } from 'hono';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';
import type { IntelligenceSnapshot } from '../src/engine/types.js';
import type { SessionUser } from './auth.js';
import type { AppEnv } from './env.js';
import type { Store, StoreState } from './storeSchema.js';

export type AuthMiddleware = MiddlewareHandler<{ Variables: { user: SessionUser } }>;

export function hasFacilityAccess(actor: SessionUser, facilityId: string): boolean {
  if (actor.role !== 'PHARMACIST') return true;
  return Boolean(actor.facilityId && actor.facilityId === facilityId);
}

export function createRateLimiter(maxRequests: number, windowMs: number): MiddlewareHandler {
  const buckets = new Map<string, number[]>();
  return async (c, next) => {
    const ip =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'local';
    const key = `${ip}::${c.req.path}`;
    const now = Date.now();
    const recent = (buckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      return c.json({ error: 'Too many requests; please try again shortly.' }, 429);
    }
    recent.push(now);
    buckets.set(key, recent);
    await next();
  };
}

export function dashboardPayload(state: StoreState) {
  const intelligence = analyzeCoreIntelligence(
    state.dataset,
    state.inTransit,
    state.rejectedPairs,
    state.scheduledOrders,
  );
  return {
    scenarioId: state.scenarioId,
    currentSimDay: state.currentSimDay,
    dataset: state.dataset,
    inTransit: state.inTransit,
    scheduledOrders: state.scheduledOrders,
    auditLog: state.auditLog,
    intelligence,
  };
}

export function filterDashboardForActor(
  state: StoreState,
  intelligence: IntelligenceSnapshot,
  actor: SessionUser,
) {
  if (actor.role !== 'PHARMACIST') {
    return {
      dataset: state.dataset,
      inTransit: state.inTransit,
      scheduledOrders: state.scheduledOrders,
      auditLog: state.auditLog,
      intelligence,
    };
  }
  const facId = actor.facilityId ?? '';
  const facilities = state.dataset.facilities.filter((f) => f.id === facId);
  const batches = state.dataset.batches.filter((b) => b.facilityId === facId);
  const consumption = state.dataset.consumption.filter((c) => c.facilityId === facId);
  const routes = state.dataset.routes.filter(
    (r) => r.fromFacilityId === facId || r.toFacilityId === facId,
  );
  const forecasts = intelligence.forecasts.filter((f) => f.facilityId === facId);
  const expiryRisks = intelligence.expiryRisks.filter((e) => e.facilityId === facId);
  const proposals = intelligence.proposals.filter(
    (p) => p.fromFacilityId === facId || p.toFacilityId === facId,
  );
  const procurement = intelligence.procurement.filter((p) => p.facilityId === facId);
  const briefings = intelligence.briefings.filter((b) => b.affectedScope.includes(facId));
  return {
    dataset: { ...state.dataset, facilities, batches, consumption, routes },
    inTransit: state.inTransit.filter((s) => s.fromFacilityId === facId || s.toFacilityId === facId),
    scheduledOrders: state.scheduledOrders.filter((o) => o.facilityId === facId),
    auditLog: state.auditLog.filter((a) => a.actorName === actor.name || a.targetId.includes(facId)),
    intelligence: {
      ...intelligence,
      forecasts,
      expiryRisks,
      proposals,
      procurement,
      briefings,
      kpis: {
        criticalStockouts: forecasts.filter((f) => f.riskLevel === 'CRITICAL').length,
        warningStockouts: forecasts.filter((f) => f.riskLevel === 'WARNING').length,
        atRiskUnitsTotal: expiryRisks.reduce((sum, e) => sum + e.atRiskUnits, 0),
        atRiskValueTotal: Number(expiryRisks.reduce((sum, e) => sum + e.wasteValue, 0).toFixed(2)),
        totalOnHandUnits: Math.round(forecasts.reduce((sum, f) => sum + f.onHandStock, 0)),
        potentialRescueUnits: proposals.reduce((sum, p) => sum + p.wasteUnitsRescued, 0),
      },
    },
  };
}

export function isSafeWebhookUrl(rawUrl: string, env: AppEnv): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (env.AUTH_MODE !== 'prod') {
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  }
  if (parsed.protocol !== 'https:') return false;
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

export function dispatchCriticalAlerts(
  env: AppEnv,
  intelligence: IntelligenceSnapshot,
  fetchImpl: typeof fetch = fetch,
  waitUntil?: (p: Promise<unknown>) => void,
): void {
  if (!env.ALERT_WEBHOOK_URL || !isSafeWebhookUrl(env.ALERT_WEBHOOK_URL, env)) return;
  const criticalBriefings = intelligence.briefings.filter((b) => b.severity === 'CRITICAL');
  if (criticalBriefings.length === 0) return;

  const task = fetchImpl(env.ALERT_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(5000),
    body: JSON.stringify({
      source: 'medpulse-ai',
      simDay: intelligence.currentSimDay,
      kpis: intelligence.kpis,
      criticalAlerts: criticalBriefings.slice(0, 10).map((b) => ({
        id: b.id,
        category: b.category,
        title: b.title,
        affectedScope: b.affectedScope,
        recommendedAction: b.recommendedAction,
      })),
    }),
  }).catch(() => {
    // Outbound webhook failures must never block operational state transitions
  });

  if (waitUntil) {
    waitUntil(task);
  } else {
    void task;
  }
}

export async function mutateStore<T>(
  store: Store,
  fn: (current: StoreState) => { next: StoreState; result: T } | Promise<{ next: StoreState; result: T }>,
): Promise<T> {
  if (store.mutateState) {
    return store.mutateState(fn);
  }
  const current = await store.getState();
  const { next, result } = await fn(current);
  if (next !== current) {
    await store.setState(next);
  }
  return result;
}
