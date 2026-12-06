import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseEnv } from '../server/env.js';
import { initStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { sanitizeHumanText } from '../server/ai.js';
import { createClassicPreset } from '../src/data/classicPreset.js';
import { analyzeCoreIntelligence } from '../src/engine/briefings.js';

const tempDirs: string[] = [];
const openStores: Array<{ close?: () => void }> = [];

function setupTestApp(
  envOverrides: Record<string, string | undefined> = {},
  aiFetchImpl?: typeof fetch,
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-ai-'));
  tempDirs.push(dir);
  const env = parseEnv({
    DATA_FILE_PATH: path.join(dir, 'medpulse.db'),
    ...envOverrides,
  });
  const store = initStore(env);
  openStores.push(store);
  return createApp(env, store, aiFetchImpl ? { aiFetchImpl } : {});
}

async function loginAs(
  app: ReturnType<typeof createApp>,
  role: 'DIRECTOR' | 'OFFICER' | 'PHARMACIST',
): Promise<string> {
  const res = await app.request('/api/auth/demo-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  });
  expect(res.status).toBe(200);
  return res.headers.get('set-cookie')!.split(';')[0]!;
}

afterEach(() => {
  for (const s of openStores.splice(0)) s.close?.();
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('AI Multi-Provider Router & Endpoints', () => {
  it('uses deterministic FALLBACK when LLM_API_KEY is unset', async () => {
    const app = setupTestApp();
    const healthRes = await app.request('/api/health');
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { aiConfigured: boolean; llmModel: string };
    expect(health.aiConfigured).toBe(false);

    const cookie = await loginAs(app, 'DIRECTOR');

    const copilotRes = await app.request('/api/ai/copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ question: 'Which facility runs out first?' }),
    });
    expect(copilotRes.status).toBe(200);
    const copilot = (await copilotRes.json()) as {
      mode: string;
      modelUsed: string;
      answer: string;
      citedFacilities: string[];
    };
    expect(copilot.mode).toBe('FALLBACK');
    expect(copilot.modelUsed).toBe('deterministic-fallback');
    expect(copilot.answer).toContain('Facility A');

    const enrichRes = await app.request('/api/ai/enrich', {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(enrichRes.status).toBe(200);
    const enrich = (await enrichRes.json()) as {
      mode: string;
      briefings: Array<{ id: string }>;
    };
    expect(enrich.mode).toBe('FALLBACK');
    expect(enrich.briefings.length).toBeGreaterThan(0);

    const memoRes = await app.request('/api/ai/memo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({}),
    });
    expect(memoRes.status).toBe(200);
    const memo = (await memoRes.json()) as { mode: string; markdown: string };
    expect(memo.mode).toBe('FALLBACK');
    expect(memo.markdown).toContain('# Supply Intelligence Authorization Memo');
  });

  it('calls OpenAI-compatible /chat/completions and fails over to LLM_FALLBACK_MODEL on 500', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    answer: 'Facility A faces a critical shortage of Medicine X; transfer from Facility B.',
                    citedFacilities: ['Facility A', 'Facility B'],
                    citedBatches: ['B-X-01'],
                    suggestedAction: 'Approve Facility B -> Facility A transfer.',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(new Response('Primary model overloaded', { status: 500 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    answer: 'Fallback model confirms Facility A shortage of Medicine X.',
                    citedFacilities: ['Facility A'],
                    citedBatches: ['B-X-01'],
                    suggestedAction: 'Dispatch Batch B-X-01.',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const app = setupTestApp(
      {
        AI_ENABLED: 'true',
        LLM_BASE_URL: 'http://litellm.local:4000/v1',
        LLM_API_KEY: 'test-key',
        LLM_MODEL: 'openai/gpt-4o-mini',
        LLM_FALLBACK_MODEL: 'gemini/gemini-2.5-flash',
      },
      fetchMock,
    );

    const healthRes = await app.request('/api/health');
    const health = (await healthRes.json()) as { aiConfigured: boolean; llmModel: string };
    expect(health.aiConfigured).toBe(true);
    expect(health.llmModel).toBe('openai/gpt-4o-mini');

    const cookie = await loginAs(app, 'OFFICER');

    const firstRes = await app.request('/api/ai/copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ question: 'Why is Medicine X critical?' }),
    });
    expect(firstRes.status).toBe(200);
    const first = (await firstRes.json()) as {
      mode: string;
      modelUsed: string;
      citedFacilities: string[];
      citedBatches: string[];
    };
    expect(first.mode).toBe('LIVE');
    expect(first.modelUsed).toBe('openai/gpt-4o-mini');
    expect(first.citedFacilities).toContain('Facility A');
    expect(first.citedBatches).toContain('B-X-01');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [reqUrl, reqInit] = fetchMock.mock.calls[0]!;
    expect(reqUrl).toBe('http://litellm.local:4000/v1/chat/completions');
    expect((reqInit?.headers as Record<string, string>).Authorization).toBe('Bearer test-key');

    const secondRes = await app.request('/api/ai/copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ question: 'Test failover routing' }),
    });
    expect(secondRes.status).toBe(200);
    const second = (await secondRes.json()) as { mode: string; modelUsed: string };
    expect(second.mode).toBe('LIVE');
    expect(second.modelUsed).toBe('gemini/gemini-2.5-flash');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('enforces RBAC: PHARMACIST receives 403 on POST /api/ai/memo', async () => {
    const app = setupTestApp();
    const pharmCookie = await loginAs(app, 'PHARMACIST');
    const res = await app.request('/api/ai/memo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: pharmCookie },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(403);
  });

  it('executes guided AI Copilot commands with RBAC and keeps integer on-hand stock', async () => {
    const app = setupTestApp();
    const pharmCookie = await loginAs(app, 'PHARMACIST');
    const blockedRes = await app.request('/api/ai/copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: pharmCookie },
      body: JSON.stringify({ question: 'Advance simulation +3d', requireConfirmation: false }),
    });
    expect(blockedRes.status).toBe(200);
    const blocked = (await blockedRes.json()) as { actionStatus: string; actionTaken: string };
    expect(blocked.actionStatus).toBe('BLOCKED');
    expect(blocked.actionTaken).toContain('PHARMACIST');

    const directorCookie = await loginAs(app, 'DIRECTOR');
    const pendingRes = await app.request('/api/ai/copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: directorCookie },
      body: JSON.stringify({ question: 'Advance simulation +3d' }),
    });
    expect(pendingRes.status).toBe(200);
    const pending = (await pendingRes.json()) as { actionStatus: string };
    expect(pending.actionStatus).toBe('PENDING_CONFIRMATION');

    const stepRes = await app.request('/api/ai/copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: directorCookie },
      body: JSON.stringify({ question: 'Advance simulation +3d', requireConfirmation: false }),
    });
    expect(stepRes.status).toBe(200);
    const stepped = (await stepRes.json()) as {
      actionStatus: string;
      dashboard: {
        currentSimDay: number;
        intelligence: { kpis: { totalOnHandUnits: number } };
      };
    };
    expect(stepped.actionStatus).toBe('EXECUTED');
    expect(stepped.dashboard.currentSimDay).toBe(3);
    expect(Number.isInteger(stepped.dashboard.intelligence.kpis.totalOnHandUnits)).toBe(true);
  });

  it('stages pending voice actions for confirmation click and routes STT/TTS with failover', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      // Primary STT 500 -> fallback whisper-large-v3 200
      .mockResolvedValueOnce(new Response('STT busy', { status: 500 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: 'Advance simulation +3d' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      // Orpheus TTS 200
      .mockResolvedValueOnce(
        new Response(new Uint8Array([82, 73, 70, 70]), {
          status: 200,
          headers: { 'Content-Type': 'audio/wav' },
        }),
      );

    const app = setupTestApp(
      {
        AI_ENABLED: 'true',
        LLM_BASE_URL: 'https://api.groq.com/openai/v1',
        LLM_API_KEY: 'test-key',
        LLM_STT_MODEL: 'whisper-large-v3-turbo',
        LLM_STT_FALLBACK_MODEL: 'whisper-large-v3',
        LLM_TTS_MODEL: 'canopylabs/orpheus-v1-english',
      },
      fetchMock,
    );

    const directorCookie = await loginAs(app, 'DIRECTOR');

    const form = new FormData();
    form.append('audio', new File([new Uint8Array([1, 2, 3, 4])], 'voice.webm', { type: 'audio/webm' }));
    const sttRes = await app.request('/api/ai/transcribe', {
      method: 'POST',
      headers: { Cookie: directorCookie },
      body: form,
    });
    expect(sttRes.status).toBe(200);
    const stt = (await sttRes.json()) as { text: string; modelUsed: string };
    expect(stt.text).toBe('Advance simulation +3d');
    expect(stt.modelUsed).toBe('whisper-large-v3');

    const speakRes = await app.request('/api/ai/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: directorCookie },
      body: JSON.stringify({ text: 'Advancing simulation by 3 days.' }),
    });
    expect(speakRes.status).toBe(200);
    expect(speakRes.headers.get('content-type')).toContain('audio/wav');

    // Stage command with requireConfirmation: true (uses deterministic fallback when LLM chat call isn't mocked)
    const offlineApp = setupTestApp();
    const offlineCookie = await loginAs(offlineApp, 'DIRECTOR');
    const stageRes = await offlineApp.request('/api/ai/copilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: offlineCookie },
      body: JSON.stringify({ question: 'Advance simulation +3d', requireConfirmation: true }),
    });
    expect(stageRes.status).toBe(200);
    const staged = (await stageRes.json()) as {
      actionStatus: string;
      pendingCommand: unknown;
    };
    expect(staged.actionStatus).toBe('PENDING_CONFIRMATION');

    const confirmRes = await offlineApp.request('/api/ai/copilot/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: offlineCookie },
      body: JSON.stringify({ command: staged.pendingCommand }),
    });
    expect(confirmRes.status).toBe(200);
    const confirmed = (await confirmRes.json()) as {
      actionStatus: string;
      dashboard: { currentSimDay: number };
    };
    expect(confirmed.actionStatus).toBe('EXECUTED');
    expect(confirmed.dashboard.currentSimDay).toBe(3);
  });

  it('sanitizes leaked internal proposal, procurement, facility, and medicine IDs from AI text', () => {
    const dataset = createClassicPreset();
    const snapshot = analyzeCoreIntelligence(dataset);
    const prop = snapshot.proposals[0]!;
    const raw = `Approve "${prop.id}" to move med-x to fac-a before stockout.`;
    const clean = sanitizeHumanText(raw, snapshot, dataset);

    expect(clean).not.toContain(prop.id);
    expect(clean).not.toContain('med-x');
    expect(clean).not.toContain('fac-a');
    expect(clean).toContain('Medicine X');
    expect(clean).toContain('Facility A (Metro Clinic)');
  });
});
