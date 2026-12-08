import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Mail, Shield, UserCheck, UserPlus } from 'lucide-react';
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
  scope: string;
}> = [
  {
    num: '1',
    role: 'DIRECTOR',
    title: 'Regional Director',
    scope: 'Full access: approvals, clock stepping, shocks, imports & resets',
  },
  {
    num: '2',
    role: 'OFFICER',
    title: 'Supply Officer',
    scope: 'Approve/modify transfers & POs, advance simulation clock',
  },
  {
    num: '3',
    role: 'PHARMACIST',
    title: 'Facility Pharmacist',
    scope: 'Facility-scoped inventory, expiry tracking & operational exports',
  },
];

export function LoginView({ authMode, onAuthenticated }: LoginViewProps) {
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [showRegister, setShowRegister] = useState(false);
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pendingNotice, setPendingNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('authError') === 'pending_approval' || params.get('pending') === '1') {
      setPendingNotice(
        'Your account registration has been submitted and is awaiting approval by a Director or Officer.',
      );
      params.delete('authError');
      params.delete('pending');
      const next = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
    }
  }, []);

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

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: regName, email: regEmail }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Registration request failed');
        return;
      }
      setPendingNotice(
        data.message ??
          'Registration submitted. Please wait for a Director or Officer to approve your account.',
      );
      setShowRegister(false);
      setRegName('');
      setRegEmail('');
    } catch {
      setError('Network error while submitting registration');
    } finally {
      setSubmitting(false);
    }
  }

  const isDemo = authMode === 'demo';

  return (
    <main
      className={`mx-auto flex min-h-dvh w-full items-center justify-center px-4 py-10 sm:px-6 ${
        isDemo ? 'max-w-xl' : 'max-w-3xl'
      }`}
    >
      <section
        aria-labelledby="login-heading"
        className="w-full rounded-xl border border-[#D4CBBC] bg-white p-6 sm:p-8"
      >
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5DFD3] pb-5">
          <div className="flex items-center gap-3.5">
            <BrandLogo compact showHeading={false} />
            <div>
              <h1
                id="login-heading"
                className="font-display text-2xl font-bold tracking-tight text-[#1C1917]"
              >
                MedPulse AI Sign In
              </h1>
              <p className="text-sm text-[#57534E]">
                Medicine supply intelligence workspace · {authMode.toUpperCase()} mode
              </p>
            </div>
          </div>

          <span className="rounded-full border border-[#E5DFD3] bg-[#F4F1EA] px-2.5 py-0.5 font-mono-code text-xs font-medium text-[#8C5A2B]">
            AUTH: {authMode.toUpperCase()}
          </span>
        </header>

        {pendingNotice && (
          <div
            role="status"
            aria-live="polite"
            className="mt-5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          >
            {pendingNotice}
          </div>
        )}

        {error && (
          <div
            role="alert"
            aria-live="assertive"
            className="mt-5 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"
          >
            {error}
          </div>
        )}

        {isDemo ? (
          <div className="mt-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#1C1917]">
                <UserCheck className="h-4 w-4 text-[#7B2CBF]" aria-hidden="true" />
                Pre-Seeded Demo Roles
              </h2>
              <span className="text-xs text-[#57534E]">Select a role to enter</span>
            </div>

            <div className="divide-y divide-[#E5DFD3] overflow-hidden rounded-lg border border-[#D4CBBC] bg-[#FBFBF9]">
              {DEMO_ROLES.map((item) => (
                <button
                  key={item.role}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemoRole(item.role)}
                  className="group flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#F5EEFC]/60 focus-visible:bg-[#F5EEFC]/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#7B2CBF] disabled:opacity-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#7B2CBF] bg-[#F5EEFC] font-mono-code text-xs font-bold text-[#7B2CBF]">
                        {item.num}
                      </span>
                      <span className="text-sm font-semibold text-[#1C1917]">{item.title}</span>
                      <span className="inline-flex items-center gap-1 font-mono-code text-[11px] font-semibold text-[#57534E]">
                        <Shield className="h-3 w-3 text-[#8C5A2B]" aria-hidden="true" />
                        {item.role}
                      </span>
                    </div>
                    <p className="mt-1 pl-8.5 text-xs text-[#57534E]">{item.scope}</p>
                  </div>

                  <ArrowRight
                    className="mt-1 h-4 w-4 shrink-0 text-[#8C5A2B] transition-transform group-hover:translate-x-0.5 group-hover:text-[#7B2CBF]"
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-6 grid gap-7 md:grid-cols-[1.15fr_1fr]">
            <form onSubmit={otpSent ? handleVerifyOtp : handleRequestOtp} className="space-y-4">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#1C1917]">
                <Mail className="h-4 w-4 text-[#7B2CBF]" aria-hidden="true" />
                Email One-Time Passcode (Google SMTP)
              </h2>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="prod-email" className="block text-xs font-medium text-[#57534E]">
                    Work email address
                  </label>
                  {otpSent && (
                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setOtpCode('');
                        setError(null);
                      }}
                      className="text-xs font-medium text-[#7B2CBF] underline-offset-2 hover:underline"
                    >
                      Change email
                    </button>
                  )}
                </div>
                <input
                  id="prod-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  disabled={otpSent}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="officer@hospital.org"
                  className="mt-1.5 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 text-sm text-[#1C1917] placeholder:text-[#78716C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7B2CBF] disabled:bg-[#F4F1EA] disabled:text-[#57534E]"
                />
              </div>

              {otpSent && (
                <div>
                  <label htmlFor="prod-otp" className="block text-xs font-medium text-[#57534E]">
                    6-Digit Verification Code
                  </label>
                  <input
                    id="prod-otp"
                    name="otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    className="mt-1.5 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 font-mono-code text-sm tabular-nums text-[#1C1917] placeholder:text-[#78716C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7B2CBF]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-[#7B2CBF] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#6B21A8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7B2CBF] disabled:opacity-50"
              >
                {otpSent ? 'Verify & Sign In' : 'Send Verification Code'}
              </button>
            </form>

            <div className="flex flex-col justify-between gap-5 border-t border-[#E5DFD3] pt-6 md:border-t-0 md:border-l md:pt-0 md:pl-7">
              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-[#1C1917]">Single Sign-On</h2>
                <p className="text-xs leading-relaxed text-[#57534E]">
                  Authenticate with your organization Google Workspace account. Roles are assigned
                  via configured allowlists.
                </p>
                <a
                  href="/api/auth/google/start"
                  className="inline-flex w-full items-center justify-center rounded-lg border border-[#D4CBBC] bg-[#FBFBF9] px-4 py-2.5 text-sm font-semibold text-[#1C1917] transition-colors hover:border-[#7B2CBF] hover:bg-[#F5EEFC]/60 hover:text-[#7B2CBF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7B2CBF]"
                >
                  Continue with Google
                </a>
              </div>

              <div className="border-t border-[#E5DFD3] pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowRegister((prev) => !prev);
                    setError(null);
                  }}
                  aria-expanded={showRegister}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#57534E] hover:text-[#7B2CBF]"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  {showRegister ? 'Hide access request' : 'New operator? Request access'}
                </button>

                {showRegister && (
                  <form onSubmit={handleRegister} className="mt-3 space-y-2.5">
                    <div>
                      <label htmlFor="reg-name" className="block text-xs font-medium text-[#57534E]">
                        Full name
                      </label>
                      <input
                        id="reg-name"
                        type="text"
                        required
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="Dr. Asha Patel"
                        className="mt-1 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 text-sm text-[#1C1917] placeholder:text-[#78716C]"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-email" className="block text-xs font-medium text-[#57534E]">
                        Work email
                      </label>
                      <input
                        id="reg-email"
                        type="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="asha@hospital.org"
                        className="mt-1 w-full rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 text-sm text-[#1C1917] placeholder:text-[#78716C]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full rounded-lg border border-[#D4CBBC] bg-[#F4F1EA] px-3 py-2 text-xs font-semibold text-[#1C1917] hover:border-[#7B2CBF] hover:text-[#7B2CBF] disabled:opacity-50"
                    >
                      Submit Access Request
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
