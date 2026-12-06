import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Mail, Shield, UserCheck } from 'lucide-react';
import { BrandLogo } from './BrandLogo.js';
import type { OperatorRole } from '../engine/types.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: OperatorRole;
  facilityId?: string;
}

interface LoginViewProps {
  authMode: 'demo' | 'prod';
  onAuthenticated: (user: AuthUser) => void;
}

const DEMO_ROLES: Array<{
  num: string;
  role: OperatorRole;
  title: string;
  email: string;
  scope: string;
}> = [
  {
    num: '1',
    role: 'DIRECTOR',
    title: 'Regional Director',
    email: 'director@medpulse.local',
    scope: 'Full access: approvals, clock stepping, shocks, imports & resets',
  },
  {
    num: '2',
    role: 'OFFICER',
    title: 'Supply Officer',
    email: 'officer@medpulse.local',
    scope: 'Approve/modify transfers & POs, advance simulation clock',
  },
  {
    num: '3',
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
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('authError') === 'pending_approval') {
      setPendingNotice(
        'Your account registration has been submitted and is awaiting approval by a Director or Officer.',
      );
      params.delete('authError');
      const next = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
    }
  }, []);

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
      const data = (await res.json()) as { user?: AuthUser; error?: string; status?: string };
      if (!res.ok || !data.user) {
        if (data.status === 'PENDING_APPROVAL') {
          setPendingNotice(data.error ?? 'Account awaiting Director or Officer approval.');
        } else {
          setError(data.error ?? 'Sign-in failed');
        }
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
      const data = (await res.json()) as { user?: AuthUser; error?: string; status?: string };
      if (!res.ok || !data.user) {
        if (data.status === 'PENDING_APPROVAL') {
          setPendingNotice(data.error ?? 'Account awaiting Director or Officer approval.');
        } else {
          setError(data.error ?? 'Verification failed');
        }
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
      <div className="w-full rounded-xl border border-[#D4CBBC] bg-white p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5DFD3] pb-6">
          <div className="flex items-center gap-3.5">
            <BrandLogo compact showHeading={false} />
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#1C1917]">
                MedPulse AI Sign In
              </h1>
              <p className="text-sm text-[#57534E]">
                Medicine supply intelligence workspace · {authMode.toUpperCase()} mode
              </p>
            </div>
          </div>

          <span className="font-mono-code text-xs font-medium text-[#8C5A2B]">
            AUTH: {authMode.toUpperCase()}
          </span>
        </div>

        {pendingNotice && (
          <div
            role="status"
            className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
          >
            {pendingNotice}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {authMode === 'demo' ? (
          <div className="mt-7 grid gap-8 md:grid-cols-2">
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#1C1917]">
                <KeyRound className="h-4 w-4 text-[#8C5A2B]" aria-hidden="true" />
                Operator Credentials
              </h2>

              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-[#57534E]">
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
                  className="mt-1.5 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 text-sm text-[#1C1917] placeholder:text-stone-400"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-[#57534E]"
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
                  className="mt-1.5 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 text-sm text-[#1C1917] placeholder:text-stone-400"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-[#7B2CBF] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#6B21A8] disabled:opacity-50"
              >
                {submitting ? 'Signing in…' : 'Sign In'}
              </button>
            </form>

            <div className="space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#1C1917]">
                <UserCheck className="h-4 w-4 text-[#7B2CBF]" aria-hidden="true" />
                Pre-Seeded Demo Roles
              </h2>

              <div className="space-y-2.5">
                {DEMO_ROLES.map((item) => (
                  <button
                    key={item.role}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDemoRole(item.role)}
                    className="w-full rounded-xl border border-[#E5DFD3] bg-[#FBFBF9] p-3.5 text-left transition-colors hover:border-[#7B2CBF] hover:bg-[#F5EEFC]/60 disabled:opacity-50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2.5 text-sm font-semibold text-[#1C1917]">
                        <span className="font-mono-code text-xs font-bold text-[#7B2CBF]">
                          {item.num}
                        </span>
                        {item.title}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono-code text-[11px] font-semibold text-[#57534E]">
                        <Shield className="h-3 w-3" aria-hidden="true" />
                        {item.role}
                      </span>
                    </div>
                    <p className="mt-1.5 pl-8 text-xs text-[#57534E]">{item.scope}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-7 grid gap-8 md:grid-cols-2">
            <form onSubmit={otpSent ? handleVerifyOtp : handleRequestOtp} className="space-y-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#1C1917]">
                <Mail className="h-4 w-4 text-[#7B2CBF]" aria-hidden="true" />
                Email One-Time Passcode (Google SMTP)
              </h2>

              <div>
                <label htmlFor="prod-email" className="block text-xs font-medium text-[#57534E]">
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
                  className="mt-1.5 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 text-sm text-[#1C1917]"
                />
              </div>

              {otpSent && (
                <div>
                  <label htmlFor="prod-otp" className="block text-xs font-medium text-[#57534E]">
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
                    className="mt-1.5 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 font-mono-code text-sm tabular-nums text-[#1C1917]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-[#7B2CBF] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#6B21A8] disabled:opacity-50"
              >
                {otpSent ? 'Verify & Sign In' : 'Send Verification Code'}
              </button>
            </form>

            <div className="flex flex-col justify-center space-y-3 rounded-xl border border-[#E5DFD3] bg-[#F4F1EA] p-5">
              <h2 className="text-sm font-semibold text-[#1C1917]">Single Sign-On</h2>
              <p className="text-xs text-[#57534E]">
                Authenticate with your organization Google Workspace account. Roles are assigned via
                configured allowlists.
              </p>
              <a
                href="/api/auth/google/start"
                className="inline-flex w-full items-center justify-center rounded-lg border border-[#D4CBBC] bg-white px-4 py-2.5 text-sm font-semibold text-[#1C1917] hover:border-[#7B2CBF] hover:text-[#7B2CBF]"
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
