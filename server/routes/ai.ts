import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { analyzeCoreIntelligence } from '../../src/engine/briefings.js';
import { copilotCommandSchema, type AiRouterService, type CopilotCommand } from '../ai.js';
import { describeCopilotCommand, executeCopilotCommand } from '../aiExecutor.js';
import { requireRole } from '../auth.js';
import type { AppEnv } from '../env.js';
import {
  createRateLimiter,
  filterDashboardForActor,
  type AuthMiddleware,
} from '../middleware.js';
import type { Store } from '../storeSchema.js';

export function signConfirmToken(command: CopilotCommand, userId: string, secret: string): string {
  const payload = JSON.stringify({ command, userId, exp: Math.floor(Date.now() / 1000) + 300 });
  const encoded = Buffer.from(payload, 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyConfirmToken(
  token: string,
  command: CopilotCommand,
  userId: string,
  secret: string,
): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
      command?: unknown;
      userId?: string;
      exp?: number;
    };
    if (typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) return false;
    if (parsed.userId !== userId) return false;
    return JSON.stringify(parsed.command) === JSON.stringify(command);
  } catch {
    return false;
  }
}

export function registerAiRoutes(
  app: Hono,
  env: AppEnv,
  store: Store,
  auth: AuthMiddleware,
  aiRouter: AiRouterService,
): void {
  const aiLimiter = createRateLimiter(30, 60_000);

  app.post('/api/ai/copilot', auth, aiLimiter, async (c) => {
    const actor = c.get('user');
    if (actor.role === 'PHARMACIST' && !actor.facilityId) {
      return c.json({ error: 'Pharmacist account has no assigned facility' }, 403);
    }
    const parsed = z
      .object({
        question: z.string().min(2).max(500),
        requireConfirmation: z.boolean().optional().default(true),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Question must be 2–500 characters' }, 400);
    }
    const state = await store.getState();
    const snapshot = analyzeCoreIntelligence(
      state.dataset,
      state.inTransit,
      state.rejectedPairs,
      state.scheduledOrders,
    );
    const scoped = filterDashboardForActor(state, snapshot, actor);
    const result = await aiRouter.askSupplyCopilot(parsed.data.question, scoped.intelligence, scoped.dataset);
    if (
      parsed.data.requireConfirmation &&
      result.command &&
      result.command.type !== 'NONE'
    ) {
      const preview = describeCopilotCommand(result.command, scoped.intelligence) ?? 'Confirm voice action';
      return c.json({
        ...result,
        actionStatus: 'PENDING_CONFIRMATION',
        actionTaken: preview,
        pendingCommand: result.command,
        confirmToken: signConfirmToken(result.command, actor.id, env.SESSION_SECRET),
      });
    }
    const execResult = await executeCopilotCommand(result.command, store, actor, snapshot);
    return c.json({
      ...result,
      actionStatus: execResult.actionStatus,
      actionTaken: execResult.actionTaken,
      dashboard: execResult.dashboard,
    });
  });

  app.post('/api/ai/copilot/confirm', auth, aiLimiter, async (c) => {
    const parsed = z
      .object({
        command: copilotCommandSchema,
        confirmToken: z.string().min(1).optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid pending command payload' }, 400);
    }
    const actor = c.get('user');
    if (
      parsed.data.confirmToken &&
      !verifyConfirmToken(parsed.data.confirmToken, parsed.data.command, actor.id, env.SESSION_SECRET)
    ) {
      return c.json({ error: 'Invalid or expired confirmation token' }, 403);
    }
    const state = await store.getState();
    const snapshot = analyzeCoreIntelligence(
      state.dataset,
      state.inTransit,
      state.rejectedPairs,
      state.scheduledOrders,
    );
    const execResult = await executeCopilotCommand(parsed.data.command, store, actor, snapshot);
    return c.json(execResult);
  });

  app.post('/api/ai/transcribe', auth, aiLimiter, async (c) => {
    if (!aiRouter.isConfigured) {
      return c.json({ error: 'Cloud STT not configured', fallback: 'WEB_SPEECH_API' }, 503);
    }
    const body = await c.req.parseBody().catch(() => null);
    const audio = body?.audio;
    if (!(audio instanceof File)) {
      return c.json({ error: 'Missing audio file field' }, 400);
    }
    if (audio.size > 10 * 1024 * 1024) {
      return c.json({ error: 'Audio file exceeds 10 MB limit' }, 400);
    }
    try {
      const result = await aiRouter.transcribeAudio(audio);
      return c.json(result);
    } catch (err) {
      console.error('STT upstream error:', err);
      return c.json(
        { error: 'Upstream transcription service failed', fallback: 'WEB_SPEECH_API' },
        502,
      );
    }
  });

  app.post('/api/ai/speak', auth, aiLimiter, async (c) => {
    if (!aiRouter.isConfigured) {
      return c.json({ error: 'Cloud TTS not configured', fallback: 'SPEECH_SYNTHESIS' }, 503);
    }
    const parsed = z
      .object({ text: z.string().min(1).max(1000) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'text must be 1–1000 characters' }, 400);
    }
    try {
      const result = await aiRouter.synthesizeSpeech(parsed.data.text);
      return new Response(result.audioBuffer, {
        status: 200,
        headers: {
          'Content-Type': result.contentType,
          'X-LLM-Model': result.modelUsed,
        },
      });
    } catch (err) {
      console.error('TTS upstream error:', err);
      return c.json(
        { error: 'Upstream speech synthesis failed', fallback: 'SPEECH_SYNTHESIS' },
        502,
      );
    }
  });

  app.post('/api/ai/enrich', auth, aiLimiter, async (c) => {
    const actor = c.get('user');
    if (actor.role === 'PHARMACIST' && !actor.facilityId) {
      return c.json({ error: 'Pharmacist account has no assigned facility' }, 403);
    }
    const state = await store.getState();
    const snapshot = analyzeCoreIntelligence(
      state.dataset,
      state.inTransit,
      state.rejectedPairs,
      state.scheduledOrders,
    );
    const scoped = filterDashboardForActor(state, snapshot, actor);
    const result = await aiRouter.enrichIntelligenceWithAi(scoped.intelligence);
    return c.json(result);
  });

  app.post(
    '/api/ai/memo',
    auth,
    requireRole(['DIRECTOR', 'OFFICER']),
    async (c) => {
      const parsed = z
        .object({ proposalId: z.string().optional() })
        .safeParse(await c.req.json().catch(() => ({})));
      const state = await store.getState();
      const snapshot = analyzeCoreIntelligence(
        state.dataset,
        state.inTransit,
        state.rejectedPairs,
        state.scheduledOrders,
      );
      const memo = await aiRouter.draftExecutiveMemo(
        snapshot,
        parsed.success ? parsed.data.proposalId : undefined,
      );
      return c.json(memo);
    },
  );
}
