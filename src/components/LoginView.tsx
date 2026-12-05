import { useState, type FormEvent } from 'react';
import { Activity, KeyRound, Mail, Shield, UserCheck } from 'lucide-react';
import type { OperatorRole } from '../engine/types.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: OperatorRole;
}

interface LoginViewProps {
  authMode: 'demo' | 'prod';
  onAuthenticated: (user: AuthUser) => void;
}

const DEMO_ROLES: Array<{
  role: OperatorRole;
  title: string;
  email: string;
  scope: string;
}> = [
  {
    role: 'DIRECTOR',
    title: 'Regional Director',
    email: 'director@medpulse.local',
    scope: 'Full access: approvals, clock stepping, shocks, imports & resets',
  },
  {
    role: 'OFFICER',
    title: 'Supply Officer',
    email: 'officer@medpulse.local',
    scope: 'Approve/modify transfers & POs, advance simulation clock',
  },
  {
    role: 'PHARMACIST',
    title: 'Facility Pharmacist',
    email: 'pharmacist@medpulse.local',
    scope: 'Read-only access to intelligence briefings, expiry & exports',
  },
];

export function LoginView({ authMode, onAuthenticated }: LoginViewProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handlePasswordLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json()) as { user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error ?? 'Sign-in failed');
        return;
      }
      onAuthenticated(data.user);
    } catch {
      setError('Network error while signing in');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDemoRole(role: OperatorRole) {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      const data = (await res.json()) as { user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error ?? 'Demo sign-in failed');
        return;
      }
      onAuthenticated(data.user);
    } catch {
      setError('Network error while signing in');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestOtp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Could not send verification code');
        return;
      }
      setOtpSent(true);
    } catch {
      setError('Network error while requesting code');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code: otpCode }),
      });
      const data = (await res.json()) as { user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error ?? 'Verification failed');
        return;
      }
      onAuthenticated(data.user);
    } catch {
      setError('Network error while verifying code');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-4xl items-center justify-center px-6 py-12">
      <div className="w-full rounded-2xl border border-slate-200 bg-white p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-blue-600">
            <Activity className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              MedPulse AI Sign In
            </h1>
            <p className="text-sm text-slate-600">
              Authorized healthcare supply-chain intelligence workspace ({authMode.toUpperCase()} mode)
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {authMode === 'demo' ? (
          <div className="mt-8 grid gap-8 md:grid-cols-2">
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <KeyRound className="h-4 w-4 text-slate-500" aria-hidden="true" />
                Operator Credentials
              </h2>

              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-slate-700">
                  Email address
                </label>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="director@medpulse.local"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-slate-700"
                >
                  Password
                </label>
                <input
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {submitting ? 'Signing in…' : 'Sign In'}
              </button>
            </form>

            <div className="space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <UserCheck className="h-4 w-4 text-slate-500" aria-hidden="true" />
                Pre-Seeded Demo Roles
              </h2>

              <div className="space-y-2.5">
                {DEMO_ROLES.map((item) => (
                  <button
                    key={item.role}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDemoRole(item.role)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40 disabled:opacity-50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        <Shield className="h-3 w-3" aria-hidden="true" />
                        {item.role}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{item.scope}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-8 grid gap-8 md:grid-cols-2">
            <form onSubmit={otpSent ? handleVerifyOtp : handleRequestOtp} className="space-y-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Mail className="h-4 w-4 text-slate-500" aria-hidden="true" />
                Email One-Time Passcode (SMTP)
              </h2>

              <div>
                <label htmlFor="prod-email" className="block text-xs font-medium text-slate-700">
                  Work email address
                </label>
                <input
                  id="prod-email"
                  type="email"
                  required
                  disabled={otpSent}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="officer@hospital.org"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>

              {otpSent && (
                <div>
                  <label htmlFor="prod-otp" className="block text-xs font-medium text-slate-700">
                    6-Digit Verification Code
                  </label>
                  <input
                    id="prod-otp"
                    type="text"
                    inputMode="numeric"
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {otpSent ? 'Verify & Sign In' : 'Send Verification Code'}
              </button>
            </form>

            <div className="flex flex-col justify-center space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-5">
              <h2 className="text-sm font-semibold text-slate-900">Single Sign-On</h2>
              <p className="text-xs text-slate-600">
                Authenticate with your organization Google Workspace account. Roles are assigned via
                configured allowlists.
              </p>
              <a
                href="/api/auth/google/start"
                className="inline-flex w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-900 hover:bg-slate-100"
              >
                Continue with Google
              </a>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
