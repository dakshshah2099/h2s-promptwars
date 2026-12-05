import { useEffect, useState } from 'react';
import { Activity, LogOut, ShieldCheck } from 'lucide-react';
import { LoginView, type AuthUser } from './components/LoginView.js';

interface HealthStatus {
  status: string;
  schemaVersion: number;
  authMode: 'demo' | 'prod';
  scenarioId: string;
  currentSimDay: number;
}

export function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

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

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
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
    <div className="min-h-dvh flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
            <h1 className="text-base font-semibold tracking-tight text-slate-900">
              MedPulse AI
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
            {health && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-700 tabular-nums">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                System Ready · Day {health.currentSimDay} · {health.authMode.toUpperCase()}
              </span>
            )}

            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-slate-800">
              <span>{user.name}</span>
              <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                {user.role}
              </span>
            </span>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-8">
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">
            Medicine Supply Intelligence Workspace
          </h2>
          <p className="mt-2 max-w-[70ch] text-sm text-slate-600">
            Signed in as <strong>{user.name}</strong> ({user.role}).
            {user.role === 'PHARMACIST'
              ? ' Read-only operational view active.'
              : ' Operational approvals enabled.'}
          </p>
        </section>
      </main>
    </div>
  );
}
