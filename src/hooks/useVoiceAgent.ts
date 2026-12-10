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

export type LiveActionEvent =
  | {
      type: 'medpulse_pending_action';
      actionStatus: 'PENDING_CONFIRMATION';
      actionTaken: string;
      pendingCommand: unknown;
      confirmToken: string;
    }
  | {
      type: 'medpulse_action_executed';
      actionStatus: 'EXECUTED' | 'BLOCKED' | 'NONE';
      actionTaken?: string;
      dashboard?: unknown;
    }
  | {
      type: 'medpulse_action_cancelled';
    };

interface GeminiLiveServerMessage {
  setupComplete?: unknown;
  error?: string;
  type?: string;
  actionStatus?: string;
  actionTaken?: string;
  pendingCommand?: unknown;
  confirmToken?: string;
  dashboard?: unknown;
  serverContent?: {
    interrupted?: boolean;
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
  onLiveActionEvent?: (event: LiveActionEvent) => void;
}

export function useVoiceAgent({
  aiConfigured,
  liveVoiceConfigured = false,
  onTranscript,
  onLiveActionEvent,
}: UseVoiceAgentOptions) {
  const [voiceState, setVoiceState] = useState<VoiceAgentState>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [liveConnected, setLiveConnected] = useState(false);
  const [liveUserTranscript, setLiveUserTranscript] = useState('');
  const [liveAgentTranscript, setLiveAgentTranscript] = useState('');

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
  const newTurnRef = useRef(true);

  const micSupported =
    typeof window !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia || getSpeechRecognitionCtor());

  const clearPlaybackQueue = useCallback(() => {
    if (playbackCtxRef.current) {
      void playbackCtxRef.current.close().catch(() => {});
      playbackCtxRef.current = null;
      nextPlayTimeRef.current = 0;
    }
  }, []);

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

  const closeLiveSession = useCallback(() => {
    stopLiveCapture();
    clearPlaybackQueue();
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
    setLiveConnected(false);
    setVoiceState('idle');
  }, [clearPlaybackQueue, stopLiveCapture]);

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    clearPlaybackQueue();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setVoiceState((s) => (s === 'speaking' ? (liveConnected ? 'listening' : 'idle') : s));
  }, [clearPlaybackQueue, liveConnected]);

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

  // Fallback TTS used only when REST / Groq text copilot responds (Gemini Live disabled/unavailable)
  const speak = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean || typeof window === 'undefined' || liveConnected) return;
      stopSpeaking();
      setVoiceState('speaking');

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
    [aiConfigured, liveConnected, stopSpeaking],
  );

  // Fallback REST STT + Web Speech API when Gemini Live is unavailable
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
    if (wsRef.current) {
      closeLiveSession();
      return;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
  }, [closeLiveSession]);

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
        setLiveUserTranscript('');
        setLiveAgentTranscript('');
        newTurnRef.current = true;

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
              setVoiceError(msg.error);
              const fellBackBeforeSetup = !setupDone;
              closeLiveSession();
              if (fellBackBeforeSetup) {
                void startRestOrBrowserListening();
              }
              return;
            }
            if (msg.setupComplete) {
              setupDone = true;
              setLiveConnected(true);
              setVoiceState('listening');
              return;
            }
            if (msg.type === 'medpulse_pending_action' && onLiveActionEvent) {
              onLiveActionEvent({
                type: 'medpulse_pending_action',
                actionStatus: 'PENDING_CONFIRMATION',
                actionTaken: msg.actionTaken ?? 'Confirm voice action',
                pendingCommand: msg.pendingCommand,
                confirmToken: msg.confirmToken ?? '',
              });
              return;
            }
            if (msg.type === 'medpulse_action_executed' && onLiveActionEvent) {
              onLiveActionEvent({
                type: 'medpulse_action_executed',
                actionStatus:
                  (msg.actionStatus as 'EXECUTED' | 'BLOCKED' | 'NONE') ?? 'EXECUTED',
                actionTaken: msg.actionTaken,
                dashboard: msg.dashboard,
              });
              return;
            }
            if (msg.type === 'medpulse_action_cancelled' && onLiveActionEvent) {
              onLiveActionEvent({ type: 'medpulse_action_cancelled' });
              return;
            }

            if (msg.serverContent?.interrupted) {
              clearPlaybackQueue();
              setVoiceState('listening');
            }

            const inputChunk = msg.serverContent?.inputTranscription?.text;
            if (inputChunk) {
              if (newTurnRef.current) {
                newTurnRef.current = false;
                setLiveUserTranscript(inputChunk);
                setLiveAgentTranscript('');
              } else {
                setLiveUserTranscript((prev) => prev + inputChunk);
              }
            }

            const outputChunk = msg.serverContent?.outputTranscription?.text;
            if (outputChunk) {
              setLiveAgentTranscript((prev) => prev + outputChunk);
            }

            const parts = msg.serverContent?.modelTurn?.parts ?? [];
            for (const part of parts) {
              if (part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/pcm')) {
                playPcmChunk(part.inlineData.data);
              }
            }

            if (msg.serverContent?.turnComplete) {
              newTurnRef.current = true;
            }
          } catch {
            // Ignore malformed frames
          }
        };

        ws.onerror = () => {
          const fellBackBeforeSetup = !setupDone;
          closeLiveSession();
          if (fellBackBeforeSetup) {
            void startRestOrBrowserListening();
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            closeLiveSession();
          }
        };

        setVoiceState('listening');
        return;
      } catch {
        closeLiveSession();
      }
    }

    await startRestOrBrowserListening();
  }, [
    clearPlaybackQueue,
    closeLiveSession,
    liveVoiceConfigured,
    onLiveActionEvent,
    playPcmChunk,
    startRestOrBrowserListening,
    stopSpeaking,
  ]);

  const sendLiveContextNote = useCallback((note: string) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          clientContent: {
            turns: [{ role: 'user', parts: [{ text: note }] }],
            turnComplete: true,
          },
        }),
      );
    }
  }, []);

  useEffect(() => {
    return () => {
      closeLiveSession();
      stopSpeaking();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
    };
  }, [closeLiveSession, stopSpeaking]);

  return {
    voiceState,
    voiceError,
    liveConnected,
    liveUserTranscript,
    liveAgentTranscript,
    micSupported,
    startListening,
    stopListening,
    sendLiveContextNote,
    speak,
    stopSpeaking,
  };
}
