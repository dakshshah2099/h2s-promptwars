import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket, type RawData } from 'ws';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';
import { SESSION_COOKIE_NAME, verifySessionToken } from './auth.js';
import type { AppEnv } from './env.js';
import type { Store, StoreState } from './storeSchema.js';

export interface LiveSocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  addEventListener?(event: string, listener: (ev: { data?: unknown }) => void): void;
}

export function extractCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function buildGeminiLiveUrl(env: AppEnv): string {
  const key = encodeURIComponent(env.GEMINI_API_KEY.trim());
  return `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${key}`;
}

export function buildLiveSetupMessage(env: AppEnv, state: StoreState): string {
  const snap = analyzeCoreIntelligence(
    state.dataset,
    state.inTransit,
    state.rejectedPairs,
    state.scheduledOrders,
  );
  const topAlerts = snap.briefings
    .filter((b) => b.severity === 'CRITICAL')
    .slice(0, 3)
    .map((b) => b.title)
    .join('; ');
  const model = env.GEMINI_LIVE_MODEL.startsWith('models/')
    ? env.GEMINI_LIVE_MODEL
    : `models/${env.GEMINI_LIVE_MODEL}`;

  return JSON.stringify({
    setup: {
      model,
      generationConfig: {
        responseModalities: ['AUDIO'],
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      systemInstruction: {
        parts: [
          {
            text:
              `You are MedPulse AI Voice Agent on Sim Day ${snap.currentSimDay} ` +
              `(${snap.kpis.criticalStockouts} critical stockouts, ${snap.kpis.atRiskUnitsTotal}u expiring at-risk, ` +
              `${snap.proposals.length} transfer proposals). ` +
              (topAlerts ? `Top critical alerts: ${topAlerts}. ` : '') +
              'Keep spoken replies concise, clinical, and grounded in these numbers.',
          },
        ],
      },
    },
  });
}

function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

export function attachLiveVoiceServer(
  server: { on(event: 'upgrade', listener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void): unknown },
  env: AppEnv,
  store: Store,
  createUpstream: (url: string) => WebSocket = (url) => new WebSocket(url),
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (pathname !== '/api/ai/live') return;

    const token = extractCookie(req.headers.cookie, SESSION_COOKIE_NAME);
    const sessionUser = token ? verifySessionToken(token, env.SESSION_SECRET) : null;
    if (!sessionUser) {
      rejectUpgrade(socket, 401, 'Unauthorized');
      return;
    }

    if (!env.AI_ENABLED || !env.GEMINI_API_KEY.trim()) {
      rejectUpgrade(socket, 503, 'Gemini Live API not configured');
      return;
    }

    void Promise.resolve(store.getState())
      .then((state) => {
        const record = state.users.find(
          (u) => u.id === sessionUser.id || u.email.toLowerCase() === sessionUser.email.toLowerCase(),
        );
        if (
          (env.AUTH_MODE === 'demo' && !record) ||
          (record && (record.status ?? 'ACTIVE') !== 'ACTIVE')
        ) {
          rejectUpgrade(socket, 401, 'Session revoked');
          return;
        }

        wss.handleUpgrade(req, socket, head, (clientWs) => {
          const upstream = createUpstream(buildGeminiLiveUrl(env));
          const pendingClientFrames: string[] = [];
          let upstreamReady = false;

          upstream.on('open', () => {
            upstream.send(buildLiveSetupMessage(env, state));
            upstreamReady = true;
            for (const frame of pendingClientFrames.splice(0)) {
              upstream.send(frame);
            }
          });

          upstream.on('message', (data: RawData) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;
            const text = typeof data === 'string' ? data : data.toString('utf8');
            clientWs.send(text);
          });

          upstream.on('close', (code: number, reason: Buffer) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              const reasonText = reason?.toString('utf8') ?? '';
              if (code && code !== 1000) {
                clientWs.send(
                  JSON.stringify({
                    error: reasonText || `Gemini Live closed (${code})`,
                  }),
                );
              }
              clientWs.close(1000, 'Upstream closed');
            }
          });

          upstream.on('error', () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ error: 'Gemini Live upstream connection error' }));
              clientWs.close(1011, 'Upstream error');
            }
          });

          clientWs.on('message', (data: RawData) => {
            const text = typeof data === 'string' ? data : data.toString('utf8');
            if (!upstreamReady) {
              if (pendingClientFrames.length < 32) {
                pendingClientFrames.push(text);
              }
              return;
            }
            if (upstream.readyState === WebSocket.OPEN) {
              upstream.send(text);
            }
          });

          clientWs.on('close', () => {
            if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
              upstream.close();
            }
          });

          clientWs.on('error', () => {
            if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
              upstream.close();
            }
          });
        });
      })
      .catch(() => {
        rejectUpgrade(socket, 500, 'Internal Server Error');
      });
  });

  return wss;
}
