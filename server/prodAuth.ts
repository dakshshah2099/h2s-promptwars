import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import type { OperatorRole } from '../src/engine/types.js';
import type { AppEnv } from './env.js';
import type { SessionUser } from './auth.js';
import type { OtpRecord, Store } from './storeSchema.js';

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

interface SmtpSocket {
  readResponse: () => Promise<{ code: number; text: string }>;
  sendCommand: (cmd: string, expectedCode: number) => Promise<string>;
  upgradeTls: (host: string) => void;
  close: () => void;
}

function wrapSocket(initialSocket: net.Socket | tls.TLSSocket): SmtpSocket {
  let socket = initialSocket;
  let buffer = '';
  let waiting: ((res: { code: number; text: string }) => void) | null = null;
  let waitingErr: ((err: Error) => void) | null = null;

  const attachListeners = (s: net.Socket | tls.TLSSocket) => {
    s.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf-8');
      const lines = buffer.split(/\r?\n/);
      // Keep last incomplete line in buffer
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line) continue;
        // Final SMTP response line has a space after 3-digit code (e.g. "250 OK")
        const match = /^(\d{3})([ -])(.*)$/.exec(line);
        if (match && match[2] === ' ' && waiting) {
          const resolve = waiting;
          waiting = null;
          waitingErr = null;
          resolve({ code: Number(match[1]), text: line });
        }
      }
    });
    s.on('error', (err) => {
      if (waitingErr) {
        const reject = waitingErr;
        waiting = null;
        waitingErr = null;
        reject(err);
      }
    });
  };

  attachListeners(socket);

  const readResponse = () =>
    new Promise<{ code: number; text: string }>((resolve, reject) => {
      waiting = resolve;
      waitingErr = reject;
    });

  const sendCommand = async (cmd: string, expectedCode: number): Promise<string> => {
    const respPromise = readResponse();
    socket.write(`${cmd}\r\n`);
    const res = await respPromise;
    if (res.code !== expectedCode) {
      throw new Error(`SMTP error on "${cmd.split(' ')[0]}": expected ${expectedCode}, got ${res.code} (${res.text})`);
    }
    return res.text;
  };

  return {
    readResponse,
    sendCommand,
    upgradeTls: (host: string) => {
      socket.removeAllListeners('data');
      socket.removeAllListeners('error');
      socket = tls.connect({ socket, servername: host });
      attachListeners(socket);
    },
    close: () => {
      socket.end();
    },
  };
}

export interface DirectSmtpOptions {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
  subject: string;
  body: string;
}

export async function sendGoogleSmtpMail(opts: DirectSmtpOptions): Promise<void> {
  const rawSocket = await new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
    const sock = opts.secure
      ? tls.connect({ host: opts.host, port: opts.port, servername: opts.host }, () =>
          resolve(sock),
        )
      : net.connect({ host: opts.host, port: opts.port }, () => resolve(sock));
    sock.setTimeout(15_000, () => reject(new Error('SMTP connection timeout')));
    sock.once('error', reject);
  });

  const smtp = wrapSocket(rawSocket);
  try {
    const greeting = await smtp.readResponse();
    if (greeting.code !== 220) {
      throw new Error(`Unexpected SMTP greeting: ${greeting.code}`);
    }

    const ehloText = await smtp.sendCommand('EHLO medpulse.local', 250);
    if (!opts.secure && ehloText.includes('STARTTLS')) {
      await smtp.sendCommand('STARTTLS', 220);
      smtp.upgradeTls(opts.host);
      await smtp.sendCommand('EHLO medpulse.local', 250);
    }

    await smtp.sendCommand('AUTH LOGIN', 334);
    await smtp.sendCommand(Buffer.from(opts.user, 'utf-8').toString('base64'), 334);
    await smtp.sendCommand(Buffer.from(opts.pass, 'utf-8').toString('base64'), 235);

    const sanitizeHeader = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();
    const safeFrom = sanitizeHeader(opts.from);
    const safeTo = sanitizeHeader(opts.to);
    const safeSubject = sanitizeHeader(opts.subject);
    const envelopeFrom = sanitizeHeader(/<([^>]+)>/.exec(safeFrom)?.[1] ?? safeFrom);
    await smtp.sendCommand(`MAIL FROM:<${envelopeFrom}>`, 250);
    await smtp.sendCommand(`RCPT TO:<${safeTo}>`, 250);
    await smtp.sendCommand('DATA', 354);

    const safeBody = opts.body.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    const message = [
      `From: ${safeFrom}`,
      `To: ${safeTo}`,
      `Subject: ${safeSubject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      safeBody,
      '.',
    ].join('\r\n');

    await smtp.sendCommand(message, 250);
    await smtp.sendCommand('QUIT', 221);
  } finally {
    smtp.close();
  }
}

export function createDefaultMailer(env: AppEnv): SendOtpMail {
  const user = env.SMTP_USER ?? '';
  const pass = env.SMTP_PASS ?? '';
  const from = env.SMTP_FROM || `MedPulse AI <${user}>`;

  return async (to: string, code: string, ttlSeconds: number) => {
    await sendGoogleSmtpMail({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      user,
      pass,
      from,
      to,
      subject: 'MedPulse AI Verification Code',
      body: `Your MedPulse AI verification code is ${code}. It expires in ${Math.round(ttlSeconds / 60)} minutes.`,
    });
  };
}

export class OtpManager {
  private memoryRecords = new Map<string, OtpRecord>();
  private readonly maxAttempts = 5;
  private readonly resendCooldownMs = 60_000;

  constructor(
    private readonly env: AppEnv,
    private readonly sendMail: SendOtpMail,
    private readonly store?: Store,
  ) {}

  private hashCode(email: string, code: string): string {
    return crypto
      .createHmac('sha256', this.env.SESSION_SECRET)
      .update(`${email.toLowerCase()}::${code}`)
      .digest('hex');
  }

  private async getRecord(norm: string): Promise<OtpRecord | undefined> {
    if (!this.store) return this.memoryRecords.get(norm);
    const state = await this.store.getState();
    return state.otpTokens?.[norm];
  }

  private async setRecord(norm: string, rec: OtpRecord | null): Promise<void> {
    if (!this.store) {
      if (rec) this.memoryRecords.set(norm, rec);
      else this.memoryRecords.delete(norm);
      return;
    }
    const update = (state: Awaited<ReturnType<Store['getState']>>) => {
      const nextTokens = { ...(state.otpTokens ?? {}) };
      if (rec) nextTokens[norm] = rec;
      else delete nextTokens[norm];
      return { ...state, otpTokens: nextTokens };
    };
    if (this.store.mutateState) {
      await this.store.mutateState((curr) => ({ next: update(curr), result: undefined }));
    } else {
      await this.store.setState(update(await this.store.getState()));
    }
  }

  async requestOtp(
    email: string,
    nowMs = Date.now(),
  ): Promise<{ ok: true } | { ok: false; error: string; status: 429 }> {
    const norm = email.trim().toLowerCase();
    const existing = await this.getRecord(norm);
    if (existing?.lastSentAt && nowMs - existing.lastSentAt < this.resendCooldownMs) {
      return { ok: false, error: 'Please wait before requesting another verification code', status: 429 };
    }
    const code = String(crypto.randomInt(100_000, 999_999));
    await this.setRecord(norm, {
      codeHash: this.hashCode(norm, code),
      expiresAt: nowMs + this.env.OTP_TTL_SECONDS * 1000,
      attempts: 0,
      lastSentAt: nowMs,
    });
    await this.sendMail(norm, code, this.env.OTP_TTL_SECONDS);
    return { ok: true };
  }

  async verifyOtp(
    email: string,
    code: string,
    nowMs = Date.now(),
  ): Promise<{ ok: true; user: SessionUser } | { ok: false; error: string; status: 400 | 401 | 429 }> {
    const norm = email.trim().toLowerCase();
    const rec = await this.getRecord(norm);
    if (!rec) {
      return { ok: false, error: 'No active verification code for this email', status: 401 };
    }
    if (nowMs > rec.expiresAt) {
      await this.setRecord(norm, null);
      return { ok: false, error: 'Verification code expired', status: 401 };
    }
    if (rec.attempts >= this.maxAttempts) {
      await this.setRecord(norm, null);
      return { ok: false, error: 'Too many failed verification attempts', status: 429 };
    }

    const expected = Buffer.from(rec.codeHash, 'hex');
    const actual = Buffer.from(this.hashCode(norm, code.trim()), 'hex');
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      await this.setRecord(norm, { ...rec, attempts: rec.attempts + 1 });
      return { ok: false, error: 'Invalid verification code', status: 401 };
    }

    await this.setRecord(norm, null);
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
  if (!profile.email || profile.verified_email !== true) {
    throw new Error('Google profile missing verified email');
  }

  return {
    email: profile.email.toLowerCase(),
    name: profile.name ?? profile.email,
  };
}
