import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import type { OperatorRole } from '../src/engine/types.js';
import type { AppEnv } from './env.js';
import type { SessionUser } from './auth.js';

export type SendOtpMail = (to: string, code: string, ttlSeconds: number) => Promise<void>;

export interface ProdAuthDeps {
  sendOtpMail?: SendOtpMail;
  fetchImpl?: typeof fetch;
}

function parseEmailList(csv: string): Set<string> {
  return new Set(
    csv
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function resolveProdRole(email: string, env: AppEnv): OperatorRole {
  const norm = email.trim().toLowerCase();
  if (parseEmailList(env.PROD_DIRECTOR_EMAILS).has(norm)) return 'DIRECTOR';
  if (parseEmailList(env.PROD_OFFICER_EMAILS).has(norm)) return 'OFFICER';
  return env.PROD_DEFAULT_ROLE;
}

interface OtpRecord {
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

export function createDefaultMailer(env: AppEnv): SendOtpMail {
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    },
  });

  return async (to: string, code: string, ttlSeconds: number) => {
    await transporter.sendMail({
      from: env.SMTP_FROM,
      to,
      subject: 'MedPulse AI Verification Code',
      text: `Your MedPulse AI verification code is ${code}. It expires in ${Math.round(ttlSeconds / 60)} minutes.`,
    });
  };
}

export class OtpManager {
  private records = new Map<string, OtpRecord>();
  private readonly maxAttempts = 5;

  constructor(
    private readonly env: AppEnv,
    private readonly sendMail: SendOtpMail,
  ) {}

  private hashCode(email: string, code: string): string {
    return crypto
      .createHmac('sha256', this.env.SESSION_SECRET)
      .update(`${email.toLowerCase()}::${code}`)
      .digest('hex');
  }

  async requestOtp(email: string, nowMs = Date.now()): Promise<void> {
    const norm = email.trim().toLowerCase();
    const code = String(crypto.randomInt(100_000, 999_999));
    this.records.set(norm, {
      codeHash: this.hashCode(norm, code),
      expiresAt: nowMs + this.env.OTP_TTL_SECONDS * 1000,
      attempts: 0,
    });
    await this.sendMail(norm, code, this.env.OTP_TTL_SECONDS);
  }

  verifyOtp(
    email: string,
    code: string,
    nowMs = Date.now(),
  ): { ok: true; user: SessionUser } | { ok: false; error: string; status: 400 | 401 | 429 } {
    const norm = email.trim().toLowerCase();
    const rec = this.records.get(norm);
    if (!rec) {
      return { ok: false, error: 'No active verification code for this email', status: 401 };
    }
    if (nowMs > rec.expiresAt) {
      this.records.delete(norm);
      return { ok: false, error: 'Verification code expired', status: 401 };
    }
    if (rec.attempts >= this.maxAttempts) {
      this.records.delete(norm);
      return { ok: false, error: 'Too many failed verification attempts', status: 429 };
    }

    const expected = Buffer.from(rec.codeHash, 'hex');
    const actual = Buffer.from(this.hashCode(norm, code.trim()), 'hex');
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      rec.attempts += 1;
      return { ok: false, error: 'Invalid verification code', status: 401 };
    }

    this.records.delete(norm);
    const role = resolveProdRole(norm, this.env);
    return {
      ok: true,
      user: {
        id: `usr-${crypto.createHash('sha256').update(norm).digest('hex').slice(0, 10)}`,
        email: norm,
        name: norm.split('@')[0] ?? norm,
        role,
      },
    };
  }
}

export function buildGoogleAuthUrl(env: AppEnv, state: string): string {
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID ?? '',
    redirect_uri: env.GOOGLE_REDIRECT_URI ?? '',
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleCode(
  env: AppEnv,
  code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ email: string; name: string }> {
  const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID ?? '',
      client_secret: env.GOOGLE_CLIENT_SECRET ?? '',
      redirect_uri: env.GOOGLE_REDIRECT_URI ?? '',
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`Google token exchange failed (${tokenRes.status})`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new Error('Google token response missing access_token');
  }

  const profileRes = await fetchImpl('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  if (!profileRes.ok) {
    throw new Error(`Google userinfo fetch failed (${profileRes.status})`);
  }
  const profile = (await profileRes.json()) as { email?: string; name?: string; verified_email?: boolean };
  if (!profile.email) {
    throw new Error('Google profile missing email');
  }

  return {
    email: profile.email.toLowerCase(),
    name: profile.name ?? profile.email,
  };
}
