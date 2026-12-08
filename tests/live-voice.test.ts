import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { parseEnv } from '../server/env.js';
import { signSessionToken } from '../server/auth.js';
import { initStore } from '../server/store.js';
import {
  attachLiveVoiceServer,
  buildGeminiLiveUrl,
  buildLiveSetupMessage,
  extractCookie,
} from '../server/liveVoice.js';
import { float32ToPcm16Base64, pcm16Base64ToFloat32 } from '../src/hooks/useVoiceAgent.js';

const tempDirs: string[] = [];
const openStores: Array<{ close?: () => void }> = [];
const openWss: Array<{ close: () => void }> = [];
const openServers: http.Server[] = [];

afterEach(async () => {
  for (const wss of openWss.splice(0)) wss.close();
  for (const srv of openServers.splice(0)) {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
  for (const s of openStores.splice(0)) s.close?.();
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Gemini Live WebSocket Voice Proxy & PCM helpers', () => {
  it('roundtrips Float32 <-> 16-bit PCM base64 audio chunks', () => {
    const input = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const encoded = float32ToPcm16Base64(input);
    const decoded = pcm16Base64ToFloat32(encoded);
    expect(decoded.length).toBe(input.length);
    expect(decoded[1]!).toBeCloseTo(0.5, 3);
    expect(decoded[2]!).toBeCloseTo(-0.5, 3);
  });

  it('builds Gemini Live URL and setup payload with live supply context', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-live-'));
    tempDirs.push(dir);
    const env = parseEnv({
      DATA_FILE_PATH: path.join(dir, 'medpulse.db'),
      GEMINI_API_KEY: 'gem-test-key',
      GEMINI_LIVE_MODEL: 'gemini-2.0-flash-exp',
    });
    const store = initStore(env);
    openStores.push(store);

    expect(extractCookie('a=1; medpulse_session=tok123', 'medpulse_session')).toBe('tok123');
    expect(buildGeminiLiveUrl(env)).toContain('BidiGenerateContent?key=gem-test-key');

    const setup = JSON.parse(buildLiveSetupMessage(env, store.getState())) as {
      setup: {
        model: string;
        generationConfig: { responseModalities: string[] };
        inputAudioTranscription: object;
        outputAudioTranscription: object;
        systemInstruction: { parts: Array<{ text: string }> };
      };
    };
    expect(setup.setup.model).toBe('models/gemini-2.0-flash-exp');
    expect(setup.setup.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(setup.setup.inputAudioTranscription).toEqual({});
    expect(setup.setup.outputAudioTranscription).toEqual({});
    expect(setup.setup.systemInstruction.parts[0]!.text).toContain('MedPulse AI Voice Agent');
  });

  it('rejects unauthenticated upgrades and relays authenticated frames to Gemini upstream', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medpulse-live-ws-'));
    tempDirs.push(dir);
    const env = parseEnv({
      DATA_FILE_PATH: path.join(dir, 'medpulse.db'),
      GEMINI_API_KEY: 'gem-test-key',
    });
    const store = initStore(env);
    openStores.push(store);

    const upstreamMessages: string[] = [];
    class MockUpstreamWs extends EventEmitter {
      readyState: number = WebSocket.OPEN;
      constructor() {
        super();
        queueMicrotask(() => this.emit('open'));
      }
      send(data: string) {
        upstreamMessages.push(data);
        if (data.includes('realtimeInput')) {
          this.emit('message', JSON.stringify({ serverContent: { turnComplete: true } }));
        }
      }
      close() {
        this.readyState = WebSocket.CLOSED;
        this.emit('close');
      }
    }

    const server = http.createServer();
    openServers.push(server);
    openWss.push(
      attachLiveVoiceServer(server, env, store, () => new MockUpstreamWs() as unknown as WebSocket),
    );

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const wsUrl = `ws://127.0.0.1:${addr.port}/api/ai/live`;

    // Unauthenticated upgrade fails
    await expect(
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        ws.on('open', () => reject(new Error('Should not open without cookie')));
        ws.on('unexpected-response', () => resolve());
        ws.on('error', () => resolve());
      }),
    ).resolves.toBeUndefined();

    // Authenticated upgrade succeeds and relays setup + realtimeInput
    const director = store.getState().users.find((u) => u.role === 'DIRECTOR')!;
    const token = signSessionToken(
      { id: director.id, email: director.email, name: director.name, role: director.role },
      env.SESSION_SECRET,
    );

    const received = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(wsUrl, {
        headers: { Cookie: `medpulse_session=${encodeURIComponent(token)}` },
      });
      ws.on('open', () => {
        ws.send(JSON.stringify({ realtimeInput: { mediaChunks: [] } }));
      });
      ws.on('message', (data) => {
        ws.close();
        resolve(data.toString('utf8'));
      });
      ws.on('error', reject);
    });

    expect(received).toContain('turnComplete');
    expect(upstreamMessages.some((m) => m.includes('"setup"'))).toBe(true);
    expect(upstreamMessages.some((m) => m.includes('"realtimeInput"'))).toBe(true);
  });
});
