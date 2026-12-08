import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Clock,
  FastForward,
  FileSpreadsheet,
  History,
  Keyboard,
  LayoutGrid,
  LogOut,
  PackagePlus,
  PackageSearch,
  PanelLeftClose,
  PanelLeftOpen,
  Pill,
  RotateCcw,
  ShoppingCart,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { BrandLogo } from './components/BrandLogo.js';
import { LoginView, type AuthUser } from './components/LoginView.js';
import { OverviewTab } from './components/OverviewTab.js';
import { ShockDialog } from './components/ShockDialog.js';
import { ImportExportDialog } from './components/ImportExportDialog.js';
import { DispenseDialog, ReceiveBatchDialog } from './components/OperationsDialogs.js';
const InventoryTab = lazy(() =>
  import('./components/InventoryTab.js').then((m) => ({ default: m.InventoryTab })),
);
const ExpiryTab = lazy(() =>
  import('./components/ExpiryTab.js').then((m) => ({ default: m.ExpiryTab })),
);
const RedistributionTab = lazy(() =>
  import('./components/RedistributionTab.js').then((m) => ({ default: m.RedistributionTab })),
);
const ProcurementTab = lazy(() =>
  import('./components/ProcurementTab.js').then((m) => ({ default: m.ProcurementTab })),
);
const AuditTab = lazy(() =>
  import('./components/AuditTab.js').then((m) => ({ default: m.AuditTab })),
);
const UsersTab = lazy(() =>
  import('./components/UsersTab.js').then((m) => ({ default: m.UsersTab })),
);
import { formatSimDate } from './engine/dates.js';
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
  liveVoiceConfigured?: boolean;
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
  | 'audit'
  | 'users';

export function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [selectedChartKey, setSelectedChartKey] = useState('fac-a::ALL');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const shockDialogRef = useRef<HTMLDialogElement>(null);
  const importDialogRef = useRef<HTMLDialogElement>(null);
  const shortcutsDialogRef = useRef<HTMLDialogElement>(null);
  const dispenseDialogRef = useRef<HTMLDialogElement>(null);
  const receiveBatchDialogRef = useRef<HTMLDialogElement>(null);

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

  useEffect(() => {
    if (!user) return;
    const tabOrder: ActiveTab[] = [
      'overview',
      'inventory',
      'expiry',
      'redistribution',
      'procurement',
      'audit',
    ];

    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        tag === 'input' ||
        tag === 'textarea' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === 'Escape') {
        return;
      }
      if (e.key === '[') {
        e.preventDefault();
        setSidebarCollapsed((c) => !c);
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        setActiveTab('overview');
        requestAnimationFrame(() => {
          const input = document.querySelector<HTMLInputElement>(
            'input[aria-label="Ask AI Supply Copilot"]',
          );
          input?.focus();
        });
        return;
      }
      if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        setActiveTab('overview');
        requestAnimationFrame(() => {
          window.dispatchEvent(new CustomEvent('medpulse:toggle-voice'));
        });
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        if (shortcutsDialogRef.current?.open) {
          shortcutsDialogRef.current.close();
        } else {
          shortcutsDialogRef.current?.showModal();
        }
        return;
      }
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < tabOrder.length) {
        e.preventDefault();
        setActiveTab(tabOrder[idx]!);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user]);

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

  async function postOperational(
    url: string,
    payload: unknown,
  ): Promise<{ ok: boolean; error?: string }> {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = (await res.json()) as DashboardResponse & { error?: string };
    if (!res.ok) {
      return { ok: false, error: body.error ?? 'Operation failed' };
    }
    setDashboard(body);
    return { ok: true };
  }

  async function handleDispense(payload: {
    facilityId: string;
    medicineId: string;
    quantity: number;
  }) {
    return postOperational('/api/operations/dispense', payload);
  }

  async function handleReceiveBatch(payload: {
    facilityId: string;
    medicineId: string;
    batchId: string;
    quantity: number;
    expiryDay: number;
  }) {
    return postOperational('/api/operations/receive-batch', payload);
  }

  async function handleReceiveTransfer(shipmentId: string, receivedQty?: number) {
    return postOperational(`/api/transfers/${shipmentId}/receive`, { receivedQty });
  }

  async function handleReceivePo(poId: string, payload: { batchId: string; expiryDay: number }) {
    return postOperational(`/api/procurement/${poId}/receive`, payload);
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
        setSelectedChartKey(`${firstForecast.facilityId}::ALL`);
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

  async function handleImportDb(payload: {
    source: 'sqlite' | 'postgres';
    mode: 'replace' | 'upsert';
    file?: File;
    connectionUrl?: string;
    tables?: Record<string, string>;
  }): Promise<{ ok: boolean; errors?: string[] }> {
    let res: Response;
    if (payload.source === 'sqlite' && payload.file) {
      const form = new FormData();
      form.append('file', payload.file);
      form.append('mode', payload.mode);
      if (payload.tables && Object.keys(payload.tables).length > 0) {
        form.append('tables', JSON.stringify(payload.tables));
      }
      res = await fetch('/api/import/db', { method: 'POST', body: form });
    } else {
      res = await fetch('/api/import/db', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'postgres',
          connectionUrl: payload.connectionUrl,
          mode: payload.mode,
          tables: payload.tables,
        }),
      });
    }
    const body = (await res.json()) as DashboardResponse & { error?: string; errors?: string[] };
    if (!res.ok) {
      return { ok: false, errors: body.errors ?? [body.error ?? 'DB ingestion failed'] };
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

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    shortLabel: string;
    count?: number;
    icon: typeof LayoutGrid;
  }> = [
    { id: 'overview', label: 'Overview & AI Briefings', shortLabel: 'Overview', icon: LayoutGrid },
    { id: 'inventory', label: 'Inventory & Stockouts', shortLabel: 'Inventory', icon: PackageSearch },
    {
      id: 'expiry',
      label: `Expiry Prevention (${dashboard?.intelligence.kpis.atRiskUnitsTotal ?? 0}u)`,
      shortLabel: 'Expiry',
      count: dashboard?.intelligence.kpis.atRiskUnitsTotal ?? 0,
      icon: Clock,
    },
    {
      id: 'redistribution',
      label: `Redistribution (${dashboard?.intelligence.proposals.length ?? 0})`,
      shortLabel: 'Transfers',
      count: dashboard?.intelligence.proposals.length ?? 0,
      icon: ArrowLeftRight,
    },
    {
      id: 'procurement',
      label: `Procurement (${dashboard?.intelligence.procurement.length ?? 0})`,
      shortLabel: 'Orders',
      count: dashboard?.intelligence.procurement.length ?? 0,
      icon: ShoppingCart,
    },
    {
      id: 'audit',
      label: `Audit Log (${dashboard?.auditLog.length ?? 0})`,
      shortLabel: 'Audit Log',
      count: dashboard?.auditLog.length ?? 0,
      icon: History,
    },
  ];

  function selectTab(tabId: ActiveTab) {
    setActiveTab(tabId);
  }

  return (
    <div className="min-h-dvh flex bg-[#FBFBF9] text-[#1C1917]">
      {/* Collapsible Sidebar (Desktop only; mobile uses bottom navigation bar) */}
      <aside
        aria-label="Primary sidebar"
        className={`sidebar-transition hidden md:sticky md:top-0 md:flex md:h-dvh flex-col border-r border-[#D4CBBC] bg-white ${
          sidebarCollapsed ? 'md:w-[72px]' : 'md:w-64'
        }`}
      >
        <div
          className={`flex h-16 shrink-0 items-center border-b border-[#D4CBBC] px-3.5 ${
            sidebarCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <BrandLogo compact={sidebarCollapsed} />
        </div>

        <nav
          aria-label="Workspace views"
          className={`flex-1 space-y-1 p-2.5 ${
            sidebarCollapsed ? 'overflow-y-auto md:overflow-visible' : 'overflow-y-auto'
          }`}
        >
          {navItems.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-label={tab.label}
                aria-current={isActive ? 'page' : undefined}
                title={sidebarCollapsed ? tab.label : undefined}
                onClick={() => selectTab(tab.id)}
                className={`group relative flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-xs font-semibold transition-colors active:scale-[0.99] ${
                  sidebarCollapsed ? 'md:justify-center md:px-2' : 'justify-between'
                } ${
                  isActive
                    ? 'border-[#7B2CBF]/25 bg-[#F5EEFC] text-[#7B2CBF]'
                    : 'border-transparent text-[#57534E] hover:bg-[#F4F1EA] hover:text-[#1C1917]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-transform duration-150 ${
                      isActive ? 'text-[#7B2CBF]' : 'text-[#8C5A2B] group-hover:scale-105'
                    }`}
                    aria-hidden="true"
                  />
                  <span className={`truncate ${sidebarCollapsed ? 'md:hidden' : ''}`}>
                    {tab.label}
                  </span>
                </span>
                {sidebarCollapsed && (
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border border-[#D4CBBC] bg-[#1C1917] px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 md:block"
                  >
                    {tab.label}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-1.5 border-t border-[#E5DFD3] p-2.5">
          <button
            type="button"
            onClick={() => shortcutsDialogRef.current?.showModal()}
            aria-label="Keyboard shortcuts"
            title={sidebarCollapsed ? 'Keyboard shortcuts (?)' : undefined}
            className={`group relative hidden w-full items-center gap-2.5 rounded-lg border border-transparent px-3 py-1.5 text-xs font-medium text-[#57534E] transition-colors hover:bg-[#F4F1EA] hover:text-[#1C1917] md:flex ${
              sidebarCollapsed ? 'justify-center px-2' : 'justify-between'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Keyboard className="h-4 w-4 shrink-0 text-[#8C5A2B]" aria-hidden="true" />
              <span className={sidebarCollapsed ? 'hidden' : ''}>Shortcuts</span>
            </span>
            {!sidebarCollapsed && (
              <kbd className="rounded border border-[#D4CBBC] bg-[#FBFBF9] px-1.5 py-0.5 font-mono-code text-[10px] text-[#57534E]">
                ?
              </kbd>
            )}
            {sidebarCollapsed && (
              <span
                role="tooltip"
                className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border border-[#D4CBBC] bg-[#1C1917] px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 md:block"
              >
                Shortcuts (?)
              </span>
            )}
          </button>

          {(user.role === 'DIRECTOR' || user.role === 'OFFICER') && (
            <button
              type="button"
              onClick={() => selectTab('users')}
              aria-label="Users & Access"
              aria-current={activeTab === 'users' ? 'page' : undefined}
              title={sidebarCollapsed ? 'Users & Access' : undefined}
              className={`group relative hidden w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors active:scale-[0.99] md:flex ${
                sidebarCollapsed ? 'justify-center px-2' : 'justify-start'
              } ${
                activeTab === 'users'
                  ? 'border-[#7B2CBF]/25 bg-[#F5EEFC] text-[#7B2CBF]'
                  : 'border-transparent text-[#57534E] hover:bg-[#F4F1EA] hover:text-[#1C1917]'
              }`}
            >
              <Users
                className={`h-4 w-4 shrink-0 ${activeTab === 'users' ? 'text-[#7B2CBF]' : 'text-[#8C5A2B]'}`}
                aria-hidden="true"
              />
              <span className={sidebarCollapsed ? 'hidden' : ''}>Users &amp; Access</span>
              {sidebarCollapsed && (
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border border-[#D4CBBC] bg-[#1C1917] px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 md:block"
                >
                  Users &amp; Access
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`group relative hidden w-full items-center gap-2.5 rounded-lg border border-[#E5DFD3] bg-[#F4F1EA] px-3 py-2 text-xs font-semibold text-[#57534E] transition-colors hover:border-[#D4CBBC] hover:bg-white hover:text-[#1C1917] active:scale-[0.99] md:flex ${
              sidebarCollapsed ? 'justify-center px-2' : 'justify-start'
            }`}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className={sidebarCollapsed ? 'hidden' : ''}>Collapse sidebar</span>
            {sidebarCollapsed && (
              <span
                role="tooltip"
                className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border border-[#D4CBBC] bg-[#1C1917] px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 md:block"
              >
                Expand sidebar
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign Out"
            title={sidebarCollapsed ? 'Sign Out' : undefined}
            className={`group relative flex w-full items-center gap-2.5 rounded-lg border border-[#E5DFD3] bg-[#F4F1EA] px-3 py-2 text-xs font-semibold text-[#57534E] transition-colors hover:border-[#D4CBBC] hover:bg-white hover:text-[#1C1917] active:scale-[0.99] ${
              sidebarCollapsed ? 'md:justify-center md:px-2' : 'justify-start'
            }`}
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className={sidebarCollapsed ? 'md:hidden' : ''}>Sign Out</span>
            {sidebarCollapsed && (
              <span
                role="tooltip"
                className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border border-[#D4CBBC] bg-[#1C1917] px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 md:block"
              >
                Sign Out
              </span>
            )}
          </button>
        </div>
      </aside>

      {/* Main Workspace Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 min-h-16 border-b border-[#D4CBBC] bg-white/95 backdrop-blur-sm md:h-16">
          <div className="mx-auto flex h-full max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2 md:flex-nowrap md:py-0 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <h1 className="font-display text-base font-bold tracking-tight text-[#1C1917] md:hidden">
                MedPulse <span className="text-[#7B2CBF]">AI</span>
              </h1>

              {dashboard &&
                ((health?.authMode ?? 'demo') === 'prod' ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                      Live Operations
                    </span>
                    <span className="font-mono-code text-xs font-semibold text-[#8C5A2B] tabular-nums">
                      {formatSimDate(dashboard.currentSimDay, dashboard.dataset.anchorDateIso, 'prod')}
                    </span>
                  </div>
                ) : user.role === 'DIRECTOR' ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <select
                      aria-label="Active scenario preset"
                      value={dashboard.scenarioId}
                      onChange={(e) =>
                        void handleScenarioChange(
                          e.target.value as 'classic-3-facility' | 'regional-6-facility',
                        )
                      }
                      className="rounded-lg border border-[#D4CBBC] bg-[#F4F1EA] px-3 py-1.5 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#7B2CBF]"
                    >
                      <option value="classic-3-facility">classic-3-facility</option>
                      <option value="regional-6-facility">regional-6-facility</option>
                    </select>
                    <span className="font-mono-code text-xs font-semibold text-[#8C5A2B] tabular-nums">
                      Day {dashboard.currentSimDay}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 font-mono-code text-xs font-semibold text-[#8C5A2B] tabular-nums">
                    <span>{dashboard.scenarioId}</span>
                    <span aria-hidden="true">·</span>
                    <span>Day {dashboard.currentSimDay}</span>
                  </div>
                ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs font-medium">
              {(health?.authMode ?? 'demo') === 'demo' && user.role !== 'PHARMACIST' && (
                <div className="flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-[#F4F1EA] p-1">
                  {([1, 3, 7] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => void handleStep(d)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-[#1C1917] transition-colors hover:bg-white hover:text-[#7B2CBF] active:scale-[0.97] tabular-nums"
                    >
                      <FastForward className="h-3 w-3" aria-hidden="true" />+{d}d
                    </button>
                  ))}
                  {user.role === 'DIRECTOR' && (
                    <>
                      <button
                        type="button"
                        onClick={() => shockDialogRef.current?.showModal()}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-amber-800 transition-colors hover:bg-white active:scale-[0.97]"
                      >
                        <Zap className="h-3 w-3" aria-hidden="true" />
                        Shock
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReset()}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-[#57534E] transition-colors hover:bg-white hover:text-red-700 active:scale-[0.97]"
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
                onClick={() => dispenseDialogRef.current?.showModal()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CBBC] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#7B2CBF] hover:text-[#7B2CBF] active:scale-[0.98]"
              >
                <Pill className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Dispense</span>
              </button>

              <button
                type="button"
                onClick={() => receiveBatchDialogRef.current?.showModal()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CBBC] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#7B2CBF] hover:text-[#7B2CBF] active:scale-[0.98]"
              >
                <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Receive</span>
              </button>

              <button
                type="button"
                onClick={() => importDialogRef.current?.showModal()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4CBBC] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#7B2CBF] hover:text-[#7B2CBF] active:scale-[0.98]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Import / Export</span>
                <span className="sm:hidden">CSV</span>
              </button>

              <button
                type="button"
                onClick={handleLogout}
                aria-label="Sign Out"
                className="inline-flex items-center justify-center rounded-lg border border-[#D4CBBC] bg-white p-1.5 text-[#57534E] hover:border-[#7B2CBF] hover:text-[#1C1917] md:hidden"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <div className="hidden items-center gap-2 border-l border-[#E5DFD3] pl-3 sm:flex">
                <span className="font-semibold text-[#1C1917]">{user.name}</span>
                <span className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[#7B2CBF]">
                  {user.role}
                </span>
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 pb-20 sm:px-6 sm:py-6 md:pb-6">
          {!dashboard ? (
            <div className="rounded-xl border border-[#D4CBBC] bg-white p-6 text-sm text-[#57534E]">
              Loading supply intelligence…
            </div>
          ) : (
            <div key={activeTab} className="view-enter">
              <Suspense
                fallback={
                  <div className="rounded-xl border border-[#D4CBBC] bg-white p-6 text-sm text-[#57534E]">
                    Loading workspace module…
                  </div>
                }
              >
                {activeTab === 'overview' ? (
                  <OverviewTab
                    intelligence={dashboard.intelligence}
                    facilities={dashboard.dataset.facilities}
                    routes={dashboard.dataset.routes}
                    inTransit={dashboard.inTransit}
                    selectedChartKey={selectedChartKey}
                    onSelectChartKey={setSelectedChartKey}
                    aiConfigured={Boolean(health?.aiConfigured)}
                    liveVoiceConfigured={Boolean(health?.liveVoiceConfigured)}
                    llmModel={health?.llmModel ?? 'openai/gpt-oss-120b'}
                    onDashboardUpdate={(nextDash) => setDashboard(nextDash as DashboardResponse)}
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
                    userFacilityId={user.facilityId}
                    onDecide={handleTransferDecide}
                    onReceiveTransfer={handleReceiveTransfer}
                  />
                ) : activeTab === 'procurement' ? (
                  <ProcurementTab
                    recommendations={dashboard.intelligence.procurement}
                    scheduledOrders={dashboard.scheduledOrders}
                    userRole={user.role}
                    userFacilityId={user.facilityId}
                    currentSimDay={dashboard.currentSimDay}
                    onApprovePo={handleApprovePo}
                    onReceivePo={handleReceivePo}
                  />
                ) : activeTab === 'users' && (user.role === 'DIRECTOR' || user.role === 'OFFICER') ? (
                  <UsersTab
                    facilities={dashboard.dataset.facilities}
                    currentUserId={user.id}
                    userRole={user.role}
                  />
                ) : (
                  <AuditTab auditLog={dashboard.auditLog} />
                )}
              </Suspense>
            </div>
          )}
        </main>

        {/* Adaptive mobile bottom navigation bar */}
        <nav
          aria-label="Mobile quick navigation"
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-[#D4CBBC] bg-white/95 backdrop-blur-sm md:hidden"
        >
          {navItems.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-label={tab.label}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => selectTab(tab.id)}
                className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10px] font-semibold transition-colors ${
                  isActive ? 'text-[#7B2CBF]' : 'text-[#57534E]'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span className="truncate max-w-full">{tab.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>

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
            onImportDb={handleImportDb}
          />
          <DispenseDialog
            dialogRef={dispenseDialogRef}
            facilities={dashboard.dataset.facilities}
            medicines={dashboard.dataset.medicines}
            assignedFacilityId={user.facilityId}
            onSubmit={handleDispense}
          />
          <ReceiveBatchDialog
            dialogRef={receiveBatchDialogRef}
            facilities={dashboard.dataset.facilities}
            medicines={dashboard.dataset.medicines}
            currentSimDay={dashboard.currentSimDay}
            assignedFacilityId={user.facilityId}
            onSubmit={handleReceiveBatch}
          />
          <dialog
            ref={shortcutsDialogRef}
            aria-labelledby="shortcuts-dialog-title"
            className="m-auto w-full max-w-sm rounded-2xl border border-[#D4CBBC] bg-white p-5 text-[#1C1917]"
          >
            <div className="flex items-center justify-between border-b border-[#E5DFD3] pb-3">
              <h2 id="shortcuts-dialog-title" className="font-display text-lg font-bold">
                Keyboard Shortcuts
              </h2>
              <form method="dialog">
                <button
                  type="submit"
                  aria-label="Close shortcuts"
                  className="rounded-lg border border-[#D4CBBC] p-1 text-[#57534E] hover:bg-[#F4F1EA]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </form>
            </div>
            <dl className="mt-3 space-y-2 text-xs">
              {[
                ['1 – 6', 'Switch workspace views'],
                ['[', 'Collapse or expand sidebar'],
                ['/', 'Focus AI Supply Copilot'],
                ['v', 'Toggle Voice Supply Agent'],
                ['?', 'Toggle this shortcuts guide'],
                ['Esc', 'Close active modal or menu'],
              ].map(([keyLabel, desc]) => (
                <div key={keyLabel} className="flex items-center justify-between gap-3 py-1">
                  <dt className="text-[#57534E]">{desc}</dt>
                  <dd>
                    <kbd className="rounded border border-[#D4CBBC] bg-[#F4F1EA] px-2 py-0.5 font-mono-code text-[11px] font-semibold text-[#1C1917]">
                      {keyLabel}
                    </kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </dialog>
        </>
      )}
    </div>
  );
}
