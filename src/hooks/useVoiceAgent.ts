import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceAgentState = 'idle' | 'listening' | 'transcribing' | 'speaking';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function float32ToPcm16Base64(input: Float32Array): string {
  const buf = new ArrayBuffer(input.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < input.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, input[i] ?? 0));
    view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

export function pcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const out = new Float32Array(Math.floor(bytes.byteLength / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return out;
}

interface GeminiLiveServerMessage {
  setupComplete?: unknown;
  error?: string;
  serverContent?: {
    turnComplete?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    modelTurn?: {
      parts?: Array<{
        inlineData?: { mimeType?: string; data?: string };
        text?: string;
      }>;
    };
  };
}

interface UseVoiceAgentOptions {
  aiConfigured: boolean;
  liveVoiceConfigured?: boolean;
  onTranscript: (text: string) => void;
}

export function useVoiceAgent({
  aiConfigured,
  liveVoiceConfigured = false,
  onTranscript,
}: UseVoiceAgentOptions) {
  const [voiceState, setVoiceState] = useState<VoiceAgentState>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cloudTtsDisabledRef = useRef(false);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef(0);
  const liveTranscriptRef = useRef('');

  const micSupported =
    typeof window !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia || getSpeechRecognitionCtor());

  const stopLiveCapture = useCallback(() => {
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (captureCtxRef.current) {
      void captureCtxRef.current.close().catch(() => {});
      captureCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const closeLiveSocket = useCallback(() => {
    stopLiveCapture();
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onerror = null;
      wsRef.current.onclose = null;
      if (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING) {
        wsRef.current.close();
      }
      wsRef.current = null;
    }
  }, [stopLiveCapture]);

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (playbackCtxRef.current) {
      void playbackCtxRef.current.close().catch(() => {});
      playbackCtxRef.current = null;
      nextPlayTimeRef.current = 0;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setVoiceState((s) => (s === 'speaking' ? 'idle' : s));
  }, []);

  const playPcmChunk = useCallback((base64Data: string) => {
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return;
    if (!playbackCtxRef.current || playbackCtxRef.current.state === 'closed') {
      playbackCtxRef.current = new AudioContext({ sampleRate: 24000 });
      nextPlayTimeRef.current = playbackCtxRef.current.currentTime;
    }
    const ctx = playbackCtxRef.current;
    const samples = pcm16Base64ToFloat32(base64Data);
    if (samples.length === 0) return;
    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    const startAt = Math.max(ctx.currentTime, nextPlayTimeRef.current);
    source.start(startAt);
    nextPlayTimeRef.current = startAt + buffer.duration;
  }, []);

  const speakWithRestOrBrowser = useCallback(
    async (clean: string) => {
      if (aiConfigured && !cloudTtsDisabledRef.current) {
        try {
          const res = await fetch('/api/ai/speak', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: clean }),
          });
          if (res.status === 502 || res.status === 503) {
            cloudTtsDisabledRef.current = true;
          }
          if (res.ok) {
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const audio = new Audio(url);
            audioRef.current = audio;
            audio.onended = () => {
              URL.revokeObjectURL(url);
              audioRef.current = null;
              setVoiceState('idle');
            };
            audio.onerror = () => {
              URL.revokeObjectURL(url);
              audioRef.current = null;
              setVoiceState('idle');
            };
            await audio.play();
            return;
          }
        } catch {
          // Fall back to browser speechSynthesis
        }
      }

      if ('speechSynthesis' in window) {
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.rate = 1.02;
        utterance.onend = () => setVoiceState('idle');
        utterance.onerror = () => setVoiceState('idle');
        window.speechSynthesis.speak(utterance);
      } else {
        setVoiceState('idle');
      }
    },
    [aiConfigured],
  );

  const speak = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean || typeof window === 'undefined') return;
      stopSpeaking();
      setVoiceState('speaking');

      if (liveVoiceConfigured && typeof WebSocket !== 'undefined') {
        try {
          const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
          const ws = new WebSocket(`${proto}//${window.location.host}/api/ai/live`);
          wsRef.current = ws;

          const spokeViaWs = await new Promise<boolean>((resolve) => {
            let receivedAudio = false;
            let settled = false;
            const finish = (ok: boolean) => {
              if (settled) return;
              settled = true;
              resolve(ok);
            };

            const timer = window.setTimeout(() => {
              if (!receivedAudio) {
                ws.close();
                finish(false);
              }
            }, 8000);

            const sendSpeakTurn = () => {
              ws.send(
                JSON.stringify({
                  clientContent: {
                    turns: [
                      {
                        role: 'user',
                        parts: [{ text: `Read aloud concisely without adding extra facts: ${clean}` }],
                      },
                    ],
                    turnComplete: true,
                  },
                }),
              );
            };

            let sentTurn = false;
            ws.onmessage = (ev) => {
              try {
                const msg = JSON.parse(String(ev.data)) as GeminiLiveServerMessage;
                if (msg.error) {
                  window.clearTimeout(timer);
                  ws.close();
                  finish(false);
                  return;
                }
                if (msg.setupComplete && !sentTurn) {
                  sentTurn = true;
                  sendSpeakTurn();
                }
                const parts = msg.serverContent?.modelTurn?.parts ?? [];
                for (const part of parts) {
                  if (part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/pcm')) {
                    receivedAudio = true;
                    playPcmChunk(part.inlineData.data);
                  }
                }
                if (msg.serverContent?.turnComplete) {
                  window.clearTimeout(timer);
                  const remainingMs = playbackCtxRef.current
                    ? Math.max(150, (nextPlayTimeRef.current - playbackCtxRef.current.currentTime) * 1000)
                    : 150;
                  window.setTimeout(() => {
                    setVoiceState((s) => (s === 'speaking' ? 'idle' : s));
                    ws.close();
                  }, remainingMs);
                  finish(true);
                }
              } catch {
                // Ignore non-JSON frames
              }
            };

            ws.onerror = () => {
              window.clearTimeout(timer);
              finish(false);
            };

            ws.onclose = () => {
              window.clearTimeout(timer);
              if (!receivedAudio) {
                finish(false);
              }
            };
          });

          if (spokeViaWs) return;
        } catch {
          // Fall back to REST / browser speechSynthesis
        }
      }

      await speakWithRestOrBrowser(clean);
    },
    [liveVoiceConfigured, playPcmChunk, speakWithRestOrBrowser, stopSpeaking],
  );

  const startRestOrBrowserListening = useCallback(async () => {
    const SpeechCtor = getSpeechRecognitionCtor();
    const canCloudRecord =
      aiConfigured && typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

    if (canCloudRecord) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        chunksRef.current = [];
        const recorder = new MediaRecorder(stream);
        recorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunksRef.current.push(ev.data);
        };

        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
          const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          chunksRef.current = [];
          if (blob.size < 256) {
            setVoiceState('idle');
            return;
          }
          setVoiceState('transcribing');
          try {
            const form = new FormData();
            form.append('audio', blob, 'voice.webm');
            const res = await fetch('/api/ai/transcribe', { method: 'POST', body: form });
            const data = (await res.json()) as { text?: string; error?: string };
            if (!res.ok || !data.text) {
              setVoiceError(data.error ?? 'Could not transcribe audio');
              setVoiceState('idle');
              return;
            }
            setVoiceState('idle');
            onTranscript(data.text);
          } catch {
            setVoiceError('Network error transcribing audio');
            setVoiceState('idle');
          }
        };

        recorder.start();
        setVoiceState('listening');
        return;
      } catch {
        setVoiceError('Microphone permission denied or unavailable.');
        setVoiceState('idle');
        return;
      }
    }

    if (!SpeechCtor) {
      setVoiceError('Browser speech recognition is unavailable.');
      return;
    }

    const recognition = new SpeechCtor();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    recognition.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript?.trim() ?? '';
      setVoiceState('idle');
      if (transcript) {
        onTranscript(transcript);
      }
    };
    recognition.onerror = (ev) => {
      setVoiceError(
        ev.error === 'not-allowed'
          ? 'Microphone permission denied.'
          : 'Voice capture interrupted. Please try again.',
      );
      setVoiceState('idle');
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setVoiceState((s) => (s === 'listening' ? 'idle' : s));
    };

    try {
      recognition.start();
      setVoiceState('listening');
    } catch {
      setVoiceError('Could not start voice recognition.');
      setVoiceState('idle');
    }
  }, [aiConfigured, onTranscript]);

  const stopListening = useCallback(() => {
    if (wsRef.current && captureCtxRef.current) {
      stopLiveCapture();
      if (wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
      }
      const transcript = liveTranscriptRef.current.trim();
      liveTranscriptRef.current = '';
      setVoiceState('idle');
      closeLiveSocket();
      if (transcript) {
        onTranscript(transcript);
      }
      return;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
  }, [closeLiveSocket, onTranscript, stopLiveCapture]);

  const startListening = useCallback(async () => {
    setVoiceError(null);
    stopSpeaking();

    const canLiveWs =
      liveVoiceConfigured &&
      typeof WebSocket !== 'undefined' &&
      typeof AudioContext !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia);

    if (canLiveWs) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        liveTranscriptRef.current = '';

        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${proto}//${window.location.host}/api/ai/live`);
        wsRef.current = ws;

        const audioCtx = new AudioContext({ sampleRate: 16000 });
        captureCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        let setupDone = false;
        processor.onaudioprocess = (ev) => {
          if (ws.readyState !== WebSocket.OPEN || !setupDone) return;
          const samples = ev.inputBuffer.getChannelData(0);
          ws.send(
            JSON.stringify({
              realtimeInput: {
                mediaChunks: [
                  {
                    mimeType: 'audio/pcm;rate=16000',
                    data: float32ToPcm16Base64(samples),
                  },
                ],
              },
            }),
          );
        };

        source.connect(processor);
        processor.connect(audioCtx.destination);

        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as GeminiLiveServerMessage;
            if (msg.error) {
              closeLiveSocket();
              setVoiceState('idle');
              void startRestOrBrowserListening();
              return;
            }
            if (msg.setupComplete) {
              setupDone = true;
            }
            const inputChunk = msg.serverContent?.inputTranscription?.text;
            if (inputChunk) {
              liveTranscriptRef.current += inputChunk;
            }
            if (msg.serverContent?.turnComplete && liveTranscriptRef.current.trim()) {
              const finalTranscript = liveTranscriptRef.current.trim();
              liveTranscriptRef.current = '';
              stopLiveCapture();
              closeLiveSocket();
              setVoiceState('idle');
              onTranscript(finalTranscript);
            }
          } catch {
            // Ignore malformed frames
          }
        };

        ws.onerror = () => {
          closeLiveSocket();
          setVoiceState('idle');
          void startRestOrBrowserListening();
        };

        setVoiceState('listening');
        return;
      } catch {
        closeLiveSocket();
      }
    }

    await startRestOrBrowserListening();
  }, [
    closeLiveSocket,
    liveVoiceConfigured,
    onTranscript,
    startRestOrBrowserListening,
    stopLiveCapture,
    stopSpeaking,
  ]);

  useEffect(() => {
    return () => {
      closeLiveSocket();
      stopSpeaking();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
    };
  }, [closeLiveSocket, stopSpeaking]);

  return {
    voiceState,
    voiceError,
    micSupported,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
