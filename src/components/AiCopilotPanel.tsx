import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Mic,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useVoiceAgent, type LiveActionEvent } from '../hooks/useVoiceAgent.js';

interface CopilotAnswer {
  answer: string;
  citedFacilities: string[];
  citedBatches: string[];
  suggestedAction: string;
  actionStatus?: 'EXECUTED' | 'BLOCKED' | 'PENDING_CONFIRMATION' | 'NONE';
  actionTaken?: string;
  pendingCommand?: unknown;
  confirmToken?: string;
  dashboard?: unknown;
  modelUsed: string;
  mode: 'LIVE' | 'FALLBACK';
}

interface AiCopilotPanelProps {
  aiConfigured: boolean;
  liveVoiceConfigured?: boolean;
  llmModel: string;
  onDashboardUpdate?: (dashboard: unknown) => void;
}

const QUICK_PROMPTS = [
  'Why is Facility A projected to run out of Medicine X?',
  'Which expiry waste can we rescue via redistribution?',
  'Approve top critical transfer',
  'Advance simulation +3d',
];

export function AiCopilotPanel({
  aiConfigured,
  liveVoiceConfigured = false,
  llmModel,
  onDashboardUpdate,
}: AiCopilotPanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [result, setResult] = useState<CopilotAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ask = useCallback(
    async (q: string, viaVoice = false, speakFn?: (text: string) => Promise<void>) => {
      const trimmed = q.trim();
      if (!trimmed) return;
      setError(null);
      setLoading(true);
      try {
        const res = await fetch('/api/ai/copilot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: trimmed,
            requireConfirmation: viaVoice,
          }),
        });
        const data = (await res.json()) as CopilotAnswer & { error?: string };
        if (!res.ok) {
          setError(data.error ?? 'Copilot request failed');
          return;
        }
        setResult(data);
        if (data.dashboard && onDashboardUpdate) {
          onDashboardUpdate(data.dashboard);
        }
        if (autoSpeak && speakFn) {
          const spokenSummary =
            data.actionStatus === 'PENDING_CONFIRMATION' && data.actionTaken
              ? `${data.answer} Click Confirm Action to execute: ${data.actionTaken}`
              : data.answer;
          void speakFn(spokenSummary);
        }
      } catch {
        setError('Network error reaching AI Supply Copilot');
      } finally {
        setLoading(false);
      }
    },
    [autoSpeak, onDashboardUpdate],
  );

  const handleLiveActionEvent = useCallback(
    (ev: LiveActionEvent) => {
      if (ev.type === 'medpulse_pending_action') {
        setResult((prev) => ({
          answer: prev?.answer ?? 'Voice agent staged an action for your confirmation.',
          citedFacilities: prev?.citedFacilities ?? [],
          citedBatches: prev?.citedBatches ?? [],
          suggestedAction: ev.actionTaken,
          actionStatus: 'PENDING_CONFIRMATION',
          actionTaken: ev.actionTaken,
          pendingCommand: ev.pendingCommand,
          confirmToken: ev.confirmToken,
          modelUsed: 'gemini-live',
          mode: 'LIVE',
        }));
      } else if (ev.type === 'medpulse_action_executed') {
        setResult((prev) =>
          prev
            ? {
                ...prev,
                actionStatus: ev.actionStatus,
                actionTaken: ev.actionTaken ?? prev.actionTaken,
                pendingCommand: undefined,
                confirmToken: undefined,
              }
            : {
                answer: ev.actionTaken ?? 'Voice action processed.',
                citedFacilities: [],
                citedBatches: [],
                suggestedAction: ev.actionTaken ?? '',
                actionStatus: ev.actionStatus,
                actionTaken: ev.actionTaken,
                modelUsed: 'gemini-live',
                mode: 'LIVE',
              },
        );
        if (ev.dashboard && onDashboardUpdate) {
          onDashboardUpdate(ev.dashboard);
        }
      } else if (ev.type === 'medpulse_action_cancelled') {
        setResult((prev) =>
          prev
            ? {
                ...prev,
                actionStatus: 'NONE',
                actionTaken: 'Action cancelled.',
                pendingCommand: undefined,
                confirmToken: undefined,
              }
            : prev,
        );
      }
    },
    [onDashboardUpdate],
  );

  const {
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
  } = useVoiceAgent({
    aiConfigured,
    liveVoiceConfigured,
    onTranscript: (text) => {
      setQuestion(text);
      void ask(text, true, speak);
    },
    onLiveActionEvent: handleLiveActionEvent,
  });

  useEffect(() => {
    function handleToggleVoice() {
      if (voiceState === 'listening') {
        stopListening();
      } else if (voiceState === 'idle') {
        void startListening();
      }
    }
    window.addEventListener('medpulse:toggle-voice', handleToggleVoice);
    return () => window.removeEventListener('medpulse:toggle-voice', handleToggleVoice);
  }, [voiceState, startListening, stopListening]);

  async function handleConfirmPending() {
    if (!result?.pendingCommand) return;
    setConfirming(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/copilot/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: result.pendingCommand,
          ...(result.confirmToken ? { confirmToken: result.confirmToken } : {}),
        }),
      });
      const data = (await res.json()) as {
        actionStatus?: 'EXECUTED' | 'BLOCKED' | 'NONE';
        actionTaken?: string;
        dashboard?: unknown;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? 'Action confirmation failed');
        return;
      }
      setResult((prev) =>
        prev
          ? {
              ...prev,
              actionStatus: data.actionStatus ?? 'EXECUTED',
              actionTaken: data.actionTaken ?? prev.actionTaken,
              pendingCommand: undefined,
            }
          : prev,
      );
      if (data.dashboard && onDashboardUpdate) {
        onDashboardUpdate(data.dashboard);
      }
      if (liveConnected && data.actionTaken) {
        sendLiveContextNote(`Operator confirmed via UI: ${data.actionTaken}`);
      } else if (autoSpeak && data.actionTaken) {
        void speak(data.actionTaken);
      }
    } catch {
      setError('Network error confirming action');
    } finally {
      setConfirming(false);
    }
  }

  function handleCancelPending() {
    setResult((prev) =>
      prev
        ? {
            ...prev,
            actionStatus: 'NONE',
            actionTaken: undefined,
            pendingCommand: undefined,
          }
        : prev,
    );
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void ask(question, false, speak);
  }

  return (
    <section className="rounded-xl border border-[#D4CBBC] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5DFD3] pb-3.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#7B2CBF]" aria-hidden="true" />
          <h2 className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
            AI Supply Copilot
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            aria-pressed={autoSpeak}
            aria-label={autoSpeak ? 'Mute voice reply' : 'Enable voice reply'}
            onClick={() => {
              if (autoSpeak) stopSpeaking();
              setAutoSpeak((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
              autoSpeak
                ? 'border-[#7B2CBF]/30 bg-[#F5EEFC] text-[#7B2CBF]'
                : 'border-[#E5DFD3] bg-[#FBFBF9] text-[#57534E] hover:text-[#1C1917]'
            }`}
          >
            {autoSpeak ? (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{autoSpeak ? 'Voice Reply On' : 'Voice Reply Off'}</span>
          </button>

          <span
            className={`inline-flex items-center gap-1.5 font-mono-code text-[11px] font-semibold ${
              aiConfigured || liveVoiceConfigured ? 'text-[#7B2CBF]' : 'text-[#8C5A2B]'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                aiConfigured || liveVoiceConfigured ? 'bg-[#7B2CBF]' : 'bg-[#8C5A2B]'
              }`}
              aria-hidden="true"
            />
            {liveVoiceConfigured
              ? `GEMINI LIVE WS${aiConfigured ? ` · ${llmModel}` : ''}`
              : aiConfigured
                ? `ROUTER LIVE · ${llmModel}`
                : 'DETERMINISTIC FALLBACK (NO API KEY)'}
          </span>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {QUICK_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            disabled={loading}
            onClick={() => {
              setQuestion(p);
              void ask(p, false, speak);
            }}
            className="rounded-lg border border-[#E5DFD3] bg-[#FBFBF9] px-3 py-1 text-xs font-medium text-[#57534E] transition-colors hover:border-[#7B2CBF] hover:text-[#7B2CBF]"
          >
            {p}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="mt-3 flex flex-wrap gap-2">
        <input
          type="text"
          aria-label="Ask AI Supply Copilot"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask or click mic to speak (e.g., approve top transfer, advance +3d)..."
          className="min-w-[220px] flex-1 rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 text-sm text-[#1C1917] placeholder:text-stone-400"
        />
        <button
          type="button"
          disabled={!micSupported || loading || voiceState === 'transcribing'}
          aria-label={voiceState === 'listening' ? 'Stop listening' : 'Start voice command'}
          title={
            voiceState === 'listening'
              ? 'End live voice session (v)'
              : liveVoiceConfigured
                ? 'Start Gemini Live bidirectional voice agent (v)'
                : 'Speak command (v)'
          }
          onClick={() => {
            if (voiceState === 'listening') {
              stopListening();
            } else {
              void startListening();
            }
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-45 ${
            voiceState === 'listening'
              ? 'border-red-300 bg-red-50 text-red-700'
              : 'border-[#D4CBBC] bg-[#F4F1EA] text-[#1C1917] hover:border-[#7B2CBF] hover:text-[#7B2CBF]'
          }`}
        >
          {voiceState === 'listening' ? (
            <>
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>{liveConnected ? 'End Live Voice' : 'Listening…'}</span>
            </>
          ) : voiceState === 'transcribing' ? (
            <>
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Transcribing…</span>
            </>
          ) : (
            <>
              <Mic className="h-3.5 w-3.5 text-[#7B2CBF]" aria-hidden="true" />
              <span>{liveVoiceConfigured ? 'Live Voice' : 'Speak'}</span>
            </>
          )}
        </button>
        <button
          type="submit"
          disabled={loading || question.trim().length < 2}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#7B2CBF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6B21A8] disabled:opacity-45"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          {loading ? 'Analyzing…' : 'Ask Copilot'}
        </button>
      </form>

      {(error || voiceError) && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800"
        >
          {error ?? voiceError}
        </div>
      )}

      {liveConnected && (
        <div className="mt-3 rounded-lg border border-[#7B2CBF]/30 bg-[#F5EEFC]/60 px-3.5 py-2.5 text-xs">
          <div className="flex items-center justify-between gap-2 font-mono-code text-[11px] font-semibold text-[#7B2CBF]">
            <span>GEMINI LIVE SESSION ACTIVE · FULL-DUPLEX AUDIO</span>
            <span>Speak naturally or interrupt anytime</span>
          </div>
          {liveUserTranscript && (
            <p className="mt-1.5 text-[#1C1917]">
              <span className="font-semibold text-[#57534E]">You: </span>
              {liveUserTranscript}
            </p>
          )}
          {liveAgentTranscript && (
            <p className="mt-1 text-[#1C1917]">
              <span className="font-semibold text-[#7B2CBF]">MedPulse Live: </span>
              {liveAgentTranscript}
            </p>
          )}
        </div>
      )}

      {result && (
        <div className="mt-4 rounded-xl border border-[#E5DFD3] bg-[#FBFBF9] p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#1C1917]">Grounded Analysis</span>
            <span className="font-mono-code text-[11px] text-[#8C5A2B]">
              {result.mode} · {result.modelUsed}
            </span>
          </div>

          {result.actionStatus === 'PENDING_CONFIRMATION' && result.actionTaken && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#7B2CBF]/30 bg-[#F5EEFC] px-3.5 py-2.5 text-xs">
              <div className="font-semibold text-[#1C1917]">
                Confirm Voice Action: <span className="text-[#7B2CBF]">{result.actionTaken}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={confirming}
                  onClick={() => void handleConfirmPending()}
                  className="rounded-lg bg-[#7B2CBF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#6B21A8] disabled:opacity-50"
                >
                  {confirming ? 'Executing…' : 'Confirm Action'}
                </button>
                <button
                  type="button"
                  disabled={confirming}
                  onClick={handleCancelPending}
                  className="rounded-lg border border-[#D4CBBC] bg-white px-3 py-1.5 text-xs font-semibold text-[#57534E] hover:text-[#1C1917]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {result.actionTaken && result.actionStatus !== 'PENDING_CONFIRMATION' && (
            <div
              className={`mt-2.5 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${
                result.actionStatus === 'EXECUTED'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              {result.actionStatus === 'EXECUTED' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{result.actionTaken}</span>
            </div>
          )}

          <p className="mt-2 text-sm text-[#1C1917]">{result.answer}</p>
          <p className="mt-2 font-medium text-[#7B2CBF]">
            Suggested Action: {result.suggestedAction}
          </p>

          {(result.citedFacilities.length > 0 || result.citedBatches.length > 0) && (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-[#E5DFD3] pt-2.5">
              {result.citedFacilities.map((f) => (
                <span
                  key={f}
                  className="rounded-md border border-[#D4CBBC] bg-white px-2 py-0.5 text-[11px] font-medium text-[#1C1917]"
                >
                  {f}
                </span>
              ))}
              {result.citedBatches.map((b) => (
                <span
                  key={b}
                  className="rounded-md border border-[#7B2CBF]/30 bg-[#F5EEFC] px-2 py-0.5 font-mono-code text-[11px] font-semibold text-[#7B2CBF]"
                >
                  {b}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
