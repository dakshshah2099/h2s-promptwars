import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Compass,
  FastForward,
  FileSpreadsheet,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { LoginView, type AuthUser } from './components/LoginView.js';
import { OverviewTab } from './components/OverviewTab.js';
import { InventoryTab } from './components/InventoryTab.js';
import { ExpiryTab } from './components/ExpiryTab.js';
import { RedistributionTab } from './components/RedistributionTab.js';
import { ProcurementTab } from './components/ProcurementTab.js';
import { AuditTab } from './components/AuditTab.js';
import { ShockDialog } from './components/ShockDialog.js';
import { ImportExportDialog } from './components/ImportExportDialog.js';
import type { ShockPayload } from './engine/shocks.js';
import type {
  AuditLogEntry,
  InTransitShipment,
  IntelligenceSnapshot,
  NetworkDataset,
  ScheduledPurchaseOrder,
} from './engine/types.js';

interface HealthStatus {
  status: string;
  schemaVersion: number;
  authMode: 'demo' | 'prod';
  scenarioId: string;
  currentSimDay: number;
  aiConfigured?: boolean;
  llmModel?: string;
}

interface DashboardResponse {
  scenarioId: string;
  currentSimDay: number;
  dataset: NetworkDataset;
  inTransit: InTransitShipment[];
  scheduledOrders: ScheduledPurchaseOrder[];
  auditLog: AuditLogEntry[];
  intelligence: IntelligenceSnapshot;
}

type ActiveTab =
  | 'overview'
  | 'inventory'
  | 'expiry'
  | 'redistribution'
  | 'procurement'
  | 'audit';

export function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [selectedChartKey, setSelectedChartKey] = useState('fac-a::med-x');
  const shockDialogRef = useRef<HTMLDialogElement>(null);
  const importDialogRef = useRef<HTMLDialogElement>(null);

  const loadDashboard = useCallback(async () => {
    const res = await fetch('/api/dashboard');
    if (res.ok) {
      const data = (await res.json()) as DashboardResponse;
      setDashboard(data);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/health').then((r) => r.json() as Promise<HealthStatus>),
      fetch('/api/auth/me').then(async (r) =>
        r.ok ? ((await r.json()) as { user: AuthUser }).user : null,
      ),
    ])
      .then(([h, u]) => {
        if (!active) return;
        setHealth(h);
        setUser(u);
        setAuthChecked(true);
      })
      .catch(() => {
        if (active) setAuthChecked(true);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (user) {
      void loadDashboard();
    } else {
      setDashboard(null);
    }
  }, [user, loadDashboard]);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setActiveTab('overview');
  }

  async function handleTransferDecide(
    proposalId: string,
    payload: { action: 'APPROVE' | 'MODIFY' | 'REJECT'; quantity?: number; note?: string },
  ): Promise<{ ok: boolean; error?: string }> {
    const res = await fetch(`/api/transfers/${encodeURIComponent(proposalId)}/decide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = (await res.json()) as DashboardResponse & { error?: string };
    if (!res.ok) {
      return { ok: false, error: body.error ?? 'Decision failed' };
    }
    setDashboard(body);
    return { ok: true };
  }

  async function handleApprovePo(recId: string) {
    const res = await fetch(`/api/procurement/${encodeURIComponent(recId)}/approve`, {
      method: 'POST',
    });
    if (res.ok) {
      const body = (await res.json()) as DashboardResponse;
      setDashboard(body);
    }
  }

  async function handleStep(days: 1 | 3 | 7) {
    const res = await fetch('/api/simulate/step', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ days }),
    });
    if (res.ok) {
      setDashboard((await res.json()) as DashboardResponse);
    }
  }

  async function handleReset() {
    const res = await fetch('/api/scenario/reset', { method: 'POST' });
    if (res.ok) {
      setDashboard((await res.json()) as DashboardResponse);
    }
  }

  async function handleScenarioChange(scenarioId: 'classic-3-facility' | 'regional-6-facility') {
    const res = await fetch('/api/scenario/load', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenarioId }),
    });
    if (res.ok) {
      const next = (await res.json()) as DashboardResponse;
      setDashboard(next);
      const firstForecast = next.intelligence.forecasts[0];
      if (firstForecast) {
        setSelectedChartKey(`${firstForecast.facilityId}::${firstForecast.medicineId}`);
      }
    }
  }

  async function handleShock(shock: ShockPayload) {
    const res = await fetch('/api/simulate/shock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(shock),
    });
    if (res.ok) {
      setDashboard((await res.json()) as DashboardResponse);
    }
  }

  async function handleImport(payload: {
    format: 'csv' | 'json';
    mode: 'replace' | 'upsert';
    content: string;
  }): Promise<{ ok: boolean; errors?: string[] }> {
    const res = await fetch('/api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = (await res.json()) as DashboardResponse & { error?: string; errors?: string[] };
    if (!res.ok) {
      return { ok: false, errors: body.errors ?? [body.error ?? 'Import failed'] };
    }
    setDashboard(body);
    return { ok: true };
  }

  if (!authChecked) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 text-sm text-slate-600">
        Loading MedPulse AI…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-dvh bg-slate-50">
        <LoginView authMode={health?.authMode ?? 'demo'} onAuthenticated={setUser} />
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-[#FBFBF9] text-[#1C1917]">
      <header className="border-b border-[#D4CBBC] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#7B2CBF] bg-[#F5EEFC] text-[#7B2CBF]">
              <Compass className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <h1 className="whitespace-nowrap font-display text-xl font-bold tracking-tight text-[#1C1917]">
              MedPulse AI
            </h1>
            {dashboard &&
              (user.role === 'DIRECTOR' ? (
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Active scenario preset"
                    value={dashboard.scenarioId}
                    onChange={(e) =>
                      void handleScenarioChange(
                        e.target.value as 'classic-3-facility' | 'regional-6-facility',
                      )
                    }
                    className="rounded-full border border-[#D4CBBC] bg-[#F4F1EA] px-3 py-1 text-xs font-semibold text-[#1C1917]"
                  >
                    <option value="classic-3-facility">classic-3-facility</option>
                    <option value="regional-6-facility">regional-6-facility</option>
                  </select>
                  <span className="whitespace-nowrap rounded-full border border-[#E5DFD3] bg-[#F4F1EA] px-2.5 py-0.5 font-mono-code text-xs font-semibold text-[#8C5A2B] tabular-nums">
                    Day {dashboard.currentSimDay}
                  </span>
                </div>
              ) : (
                <span className="whitespace-nowrap rounded-full border border-[#E5DFD3] bg-[#F4F1EA] px-2.5 py-0.5 font-mono-code text-xs font-semibold text-[#8C5A2B] tabular-nums">
                  {dashboard.scenarioId} · Day {dashboard.currentSimDay}
                </span>
              ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
            {user.role !== 'PHARMACIST' && (
              <div className="flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-[#F4F1EA] p-1">
                {([1, 3, 7] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => void handleStep(d)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-[#1C1917] hover:bg-white hover:text-[#7B2CBF] tabular-nums"
                  >
                    <FastForward className="h-3 w-3" aria-hidden="true" />+{d}d
                  </button>
                ))}
                {user.role === 'DIRECTOR' && (
                  <>
                    <button
                      type="button"
                      onClick={() => shockDialogRef.current?.showModal()}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-amber-800 hover:bg-white"
                    >
                      <Zap className="h-3 w-3" aria-hidden="true" />
                      Shock
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReset()}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-[#57534E] hover:bg-white hover:text-red-700"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      Reset
                    </button>
                  </>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => importDialogRef.current?.showModal()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CBBC] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1917] hover:border-[#7B2CBF] hover:text-[#7B2CBF]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              Import / Export
            </button>

            {health && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono-code text-[11px] font-semibold text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {health.authMode.toUpperCase()}
              </span>
            )}

            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5DFD3] bg-[#F4F1EA] px-3 py-1 text-[#1C1917]">
              <span className="font-semibold">{user.name}</span>
              <span className="rounded bg-white px-1.5 py-0.5 font-mono-code text-[10px] font-semibold text-[#7B2CBF]">
                {user.role}
              </span>
            </span>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CBBC] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#F4F1EA] hover:text-[#1C1917]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </div>

        <nav
          aria-label="Workspace views"
          className="mx-auto flex max-w-7xl gap-4 overflow-x-auto border-t border-[#E5DFD3] px-6"
        >
          {(
            [
              { id: 'overview', label: 'Overview & AI Briefings' },
              { id: 'inventory', label: 'Inventory & Stockouts' },
              {
                id: 'expiry',
                label: `Expiry Prevention (${dashboard?.intelligence.kpis.atRiskUnitsTotal ?? 0}u)`,
              },
              {
                id: 'redistribution',
                label: `Redistribution (${dashboard?.intelligence.proposals.length ?? 0})`,
              },
              {
                id: 'procurement',
                label: `Procurement (${dashboard?.intelligence.procurement.length ?? 0})`,
              },
              {
                id: 'audit',
                label: `Audit Log (${dashboard?.auditLog.length ?? 0})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`whitespace-nowrap border-b-2 px-1 py-2.5 text-xs font-semibold transition-colors ${
                activeTab === tab.id
                  ? 'border-[#7B2CBF] text-[#7B2CBF]'
                  : 'border-transparent text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-6">
        {!dashboard ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            Loading supply intelligence…
          </div>
        ) : activeTab === 'overview' ? (
          <OverviewTab
            intelligence={dashboard.intelligence}
            facilities={dashboard.dataset.facilities}
            routes={dashboard.dataset.routes}
            inTransit={dashboard.inTransit}
            selectedChartKey={selectedChartKey}
            onSelectChartKey={setSelectedChartKey}
            aiConfigured={Boolean(health?.aiConfigured)}
            llmModel={health?.llmModel ?? 'gpt-4o-mini'}
          />
        ) : activeTab === 'inventory' ? (
          <InventoryTab forecasts={dashboard.intelligence.forecasts} />
        ) : activeTab === 'expiry' ? (
          <ExpiryTab expiryRisks={dashboard.intelligence.expiryRisks} />
        ) : activeTab === 'redistribution' ? (
          <RedistributionTab
            proposals={dashboard.intelligence.proposals}
            inTransit={dashboard.inTransit}
            userRole={user.role}
            onDecide={handleTransferDecide}
          />
        ) : activeTab === 'procurement' ? (
          <ProcurementTab
            recommendations={dashboard.intelligence.procurement}
            scheduledOrders={dashboard.scheduledOrders}
            userRole={user.role}
            onApprovePo={handleApprovePo}
          />
        ) : (
          <AuditTab auditLog={dashboard.auditLog} />
        )}
      </main>

      {dashboard && (
        <>
          <ShockDialog
            key={dashboard.scenarioId}
            dialogRef={shockDialogRef}
            facilities={dashboard.dataset.facilities}
            medicines={dashboard.dataset.medicines}
            routes={dashboard.dataset.routes}
            onSubmit={handleShock}
          />
          <ImportExportDialog
            dialogRef={importDialogRef}
            userRole={user.role}
            onImport={handleImport}
          />
        </>
      )}
    </div>
  );
}
