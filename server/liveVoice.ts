import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket, type RawData } from 'ws';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';
import { copilotCommandSchema, type CopilotCommand } from './ai.js';
import { describeCopilotCommand, executeCopilotCommand } from './aiExecutor.js';
import { SESSION_COOKIE_NAME, verifySessionToken, type SessionUser } from './auth.js';
import type { AppEnv } from './env.js';
import { filterDashboardForActor } from './middleware.js';
import { signConfirmToken } from './routes/ai.js';
import type { Store, StoreState } from './storeSchema.js';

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

export function buildLiveSetupMessage(
  env: AppEnv,
  state: StoreState,
  actor?: SessionUser,
): string {
  const rawSnap = analyzeCoreIntelligence(
    state.dataset,
    state.inTransit,
    state.rejectedPairs,
    state.scheduledOrders,
  );
  const snap = actor ? filterDashboardForActor(state, rawSnap, actor).intelligence : rawSnap;
  const topAlerts = snap.briefings
    .filter((b) => b.severity === 'CRITICAL')
    .slice(0, 4)
    .map((b) => `${b.title} (${b.affectedScope})`)
    .join('; ');
  const topProps = snap.proposals
    .slice(0, 4)
    .map(
      (p) =>
        `${p.id}: ${p.quantity}u ${p.medicineName} ${p.fromFacilityName}->${p.toFacilityName}`,
    )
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
      tools: [
        {
          functionDeclarations: [
            {
              name: 'get_supply_status',
              description:
                'Fetch fresh MedPulse supply KPIs, critical stockouts, expiry alerts, and redistribution proposals.',
              parameters: { type: 'OBJECT', properties: {} },
            },
            {
              name: 'stage_supply_action',
              description:
                'Stage a supply-chain action for operator confirmation before execution. Always stage and ask the user to confirm before calling execute_staged_action.',
              parameters: {
                type: 'OBJECT',
                properties: {
                  type: {
                    type: 'STRING',
                    enum: [
                      'STEP_SIMULATION',
                      'DECIDE_TRANSFER',
                      'APPROVE_PROCUREMENT',
                      'INJECT_SHOCK',
                      'LOAD_SCENARIO',
                      'RESET_SCENARIO',
                    ],
                  },
                  days: { type: 'INTEGER', description: '1, 3, or 7 for STEP_SIMULATION' },
                  action: { type: 'STRING', enum: ['APPROVE', 'MODIFY', 'REJECT'] },
                  proposalId: { type: 'STRING' },
                  fromFacilityQuery: { type: 'STRING' },
                  toFacilityQuery: { type: 'STRING' },
                  medicineQuery: { type: 'STRING' },
                  quantity: { type: 'INTEGER' },
                  note: { type: 'STRING' },
                  recommendationId: { type: 'STRING' },
                  facilityQuery: { type: 'STRING' },
                  shockType: { type: 'STRING', enum: ['DEMAND_SPIKE', 'SUPPLY_DELAY', 'BATCH_SPOILAGE'] },
                  multiplier: { type: 'NUMBER' },
                  delayDays: { type: 'INTEGER' },
                  scenarioId: { type: 'STRING', enum: ['classic-3-facility', 'regional-6-facility'] },
                },
                required: ['type'],
              },
            },
            {
              name: 'execute_staged_action',
              description:
                'Execute the previously staged supply-chain action ONLY after the user explicitly confirms.',
              parameters: { type: 'OBJECT', properties: {} },
            },
            {
              name: 'cancel_staged_action',
              description: 'Cancel the currently staged supply-chain action if the user declines.',
              parameters: { type: 'OBJECT', properties: {} },
            },
          ],
        },
      ],
      systemInstruction: {
        parts: [
          {
            text:
              `You are MedPulse AI, a real-time clinical supply-chain voice agent. ` +
              `Operator role: ${actor?.role ?? 'DIRECTOR'}. Sim Day ${snap.currentSimDay}, ` +
              `${snap.kpis.criticalStockouts} critical stockouts, ${snap.kpis.atRiskUnitsTotal}u expiring at-risk, ` +
              `${snap.proposals.length} transfer proposals. ` +
              (topAlerts ? `Critical alerts: ${topAlerts}. ` : '') +
              (topProps ? `Top proposals: ${topProps}. ` : '') +
              'When asked to perform an action (approve transfer, approve PO, advance simulation, inject shock, switch/reset scenario), ' +
              'call stage_supply_action first, summarize what will happen, and ask the user for confirmation. ' +
              'Only call execute_staged_action after the user confirms. Keep spoken responses concise and factual.',
          },
        ],
      },
    },
  });
}

interface GeminiFunctionCall {
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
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
          let stagedCommand: CopilotCommand | null = null;

          const sendToClient = (payload: unknown) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify(payload));
            }
          };

          const handleToolCalls = async (calls: GeminiFunctionCall[]) => {
            const functionResponses: Array<{
              id?: string;
              name: string;
              response: Record<string, unknown>;
            }> = [];

            for (const call of calls) {
              const name = call.name ?? '';
              const freshState = await store.getState();
              const rawSnap = analyzeCoreIntelligence(
                freshState.dataset,
                freshState.inTransit,
                freshState.rejectedPairs,
                freshState.scheduledOrders,
              );
              const scopedSnap = filterDashboardForActor(freshState, rawSnap, sessionUser).intelligence;

              if (name === 'get_supply_status') {
                functionResponses.push({
                  id: call.id,
                  name,
                  response: {
                    simDay: freshState.currentSimDay,
                    scenarioId: freshState.scenarioId,
                    kpis: scopedSnap.kpis,
                    criticalAlerts: scopedSnap.briefings
                      .filter((b) => b.severity === 'CRITICAL')
                      .slice(0, 5)
                      .map((b) => ({ title: b.title, scope: b.affectedScope })),
                    topProposals: scopedSnap.proposals.slice(0, 5).map((p) => ({
                      id: p.id,
                      medicine: p.medicineName,
                      qty: p.quantity,
                      from: p.fromFacilityName,
                      to: p.toFacilityName,
                    })),
                  },
                });
                continue;
              }

              if (name === 'stage_supply_action') {
                const parsed = copilotCommandSchema.safeParse(call.args ?? {});
                if (!parsed.success || parsed.data.type === 'NONE') {
                  functionResponses.push({
                    id: call.id,
                    name,
                    response: { status: 'INVALID', error: 'Invalid command arguments' },
                  });
                  continue;
                }
                if (sessionUser.role === 'PHARMACIST') {
                  const msg = 'Blocked: PHARMACIST role is read-only (requires OFFICER or DIRECTOR).';
                  sendToClient({
                    type: 'medpulse_action_executed',
                    actionStatus: 'BLOCKED',
                    actionTaken: msg,
                  });
                  functionResponses.push({
                    id: call.id,
                    name,
                    response: { status: 'BLOCKED', error: msg },
                  });
                  continue;
                }
                const directorOnly =
                  parsed.data.type === 'INJECT_SHOCK' ||
                  parsed.data.type === 'LOAD_SCENARIO' ||
                  parsed.data.type === 'RESET_SCENARIO';
                if (directorOnly && sessionUser.role !== 'DIRECTOR') {
                  const msg = `Blocked: ${parsed.data.type} requires DIRECTOR role.`;
                  sendToClient({
                    type: 'medpulse_action_executed',
                    actionStatus: 'BLOCKED',
                    actionTaken: msg,
                  });
                  functionResponses.push({
                    id: call.id,
                    name,
                    response: { status: 'BLOCKED', error: msg },
                  });
                  continue;
                }

                stagedCommand = parsed.data;
                const preview =
                  describeCopilotCommand(stagedCommand, rawSnap) ?? 'Confirm voice action';
                const confirmToken = signConfirmToken(
                  stagedCommand,
                  sessionUser.id,
                  env.SESSION_SECRET,
                );
                sendToClient({
                  type: 'medpulse_pending_action',
                  actionStatus: 'PENDING_CONFIRMATION',
                  actionTaken: preview,
                  pendingCommand: stagedCommand,
                  confirmToken,
                });
                functionResponses.push({
                  id: call.id,
                  name,
                  response: {
                    status: 'PENDING_CONFIRMATION',
                    preview,
                    instruction: 'Ask the user to confirm before calling execute_staged_action.',
                  },
                });
                continue;
              }

              if (name === 'execute_staged_action') {
                if (!stagedCommand) {
                  functionResponses.push({
                    id: call.id,
                    name,
                    response: {
                      status: 'NO_STAGED_ACTION',
                      error: 'No staged action found. Call stage_supply_action and ask the user first.',
                    },
                  });
                  continue;
                }
                const cmd = stagedCommand;
                stagedCommand = null;
                const execResult = await executeCopilotCommand(cmd, store, sessionUser, rawSnap);
                sendToClient({
                  type: 'medpulse_action_executed',
                  actionStatus: execResult.actionStatus,
                  actionTaken: execResult.actionTaken,
                  dashboard: execResult.dashboard,
                });
                functionResponses.push({
                  id: call.id,
                  name,
                  response: {
                    status: execResult.actionStatus,
                    actionTaken: execResult.actionTaken ?? 'Action processed',
                  },
                });
                continue;
              }

              if (name === 'cancel_staged_action') {
                stagedCommand = null;
                sendToClient({ type: 'medpulse_action_cancelled' });
                functionResponses.push({
                  id: call.id,
                  name,
                  response: { status: 'CANCELLED' },
                });
                continue;
              }

              functionResponses.push({
                id: call.id,
                name,
                response: { error: `Unknown tool: ${name}` },
              });
            }

            if (upstream.readyState === WebSocket.OPEN && functionResponses.length > 0) {
              upstream.send(JSON.stringify({ toolResponse: { functionResponses } }));
            }
          };

          upstream.on('open', () => {
            upstream.send(buildLiveSetupMessage(env, state, sessionUser));
            upstreamReady = true;
            for (const frame of pendingClientFrames.splice(0)) {
              upstream.send(frame);
            }
          });

          upstream.on('message', (data: RawData) => {
            const text = typeof data === 'string' ? data : data.toString('utf8');
            try {
              const parsed = JSON.parse(text) as { toolCall?: { functionCalls?: GeminiFunctionCall[] } };
              if (parsed.toolCall?.functionCalls && parsed.toolCall.functionCalls.length > 0) {
                void handleToolCalls(parsed.toolCall.functionCalls);
                return;
              }
            } catch {
              // Forward raw frame if non-JSON
            }
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(text);
            }
          });

          upstream.on('close', (code: number, reason: Buffer) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              const reasonText = reason?.toString('utf8') ?? '';
              if (code && code !== 1000) {
                sendToClient({ error: reasonText || `Gemini Live closed (${code})` });
              }
              clientWs.close(1000, 'Upstream closed');
            }
          });

          upstream.on('error', () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              sendToClient({ error: 'Gemini Live upstream connection error' });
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
