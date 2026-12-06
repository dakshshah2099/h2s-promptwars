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

interface UseVoiceAgentOptions {
  aiConfigured: boolean;
  onTranscript: (text: string) => void;
}

export function useVoiceAgent({ aiConfigured, onTranscript }: UseVoiceAgentOptions) {
  const [voiceState, setVoiceState] = useState<VoiceAgentState>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cloudTtsDisabledRef = useRef(false);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const micSupported =
    typeof window !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia || getSpeechRecognitionCtor());

  const stopSpeaking = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setVoiceState((s) => (s === 'speaking' ? 'idle' : s));
  }, []);

  const stopListening = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
  }, []);

  const speak = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean || typeof window === 'undefined') return;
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
    [aiConfigured, stopSpeaking],
  );

  const startListening = useCallback(async () => {
    setVoiceError(null);
    stopSpeaking();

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
  }, [aiConfigured, onTranscript, stopSpeaking]);

  useEffect(() => {
    return () => {
      stopListening();
      stopSpeaking();
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [stopListening, stopSpeaking]);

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
