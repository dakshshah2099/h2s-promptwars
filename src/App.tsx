import { useEffect, useState } from 'react';
import { Activity, ShieldCheck } from 'lucide-react';

interface HealthStatus {
  status: string;
  schemaVersion: number;
  authMode: 'demo' | 'prod';
  scenarioId: string;
  currentSimDay: number;
}

export function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<HealthStatus>;
      })
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Health check failed');
      });
    return () => {
      active = false;
    };
  }, []);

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

          <div className="flex items-center gap-3 text-xs font-medium">
            {health ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-700 tabular-nums">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                System Ready · Day {health.currentSimDay} · {health.authMode.toUpperCase()}
              </span>
            ) : error ? (
              <span className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-red-700">
                API Offline ({error})
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-slate-600">
                Connecting…
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-8">
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">
            Medicine Supply Intelligence Workspace
          </h2>
          <p className="mt-2 max-w-[70ch] text-sm text-slate-600">
            Proactive stockout prediction, FEFO batch expiry prevention, and constraint-aware
            redistribution across healthcare facilities.
          </p>
        </section>
      </main>
    </div>
  );
}
