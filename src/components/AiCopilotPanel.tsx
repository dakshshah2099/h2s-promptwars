import { useState, type FormEvent } from 'react';
import { CheckCircle2, Send, ShieldAlert, Sparkles } from 'lucide-react';

interface CopilotAnswer {
  answer: string;
  citedFacilities: string[];
  citedBatches: string[];
  suggestedAction: string;
  actionStatus?: 'EXECUTED' | 'BLOCKED' | 'NONE';
  actionTaken?: string;
  dashboard?: unknown;
  modelUsed: string;
  mode: 'LIVE' | 'FALLBACK';
}

interface AiCopilotPanelProps {
  aiConfigured: boolean;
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
  llmModel,
  onDashboardUpdate,
}: AiCopilotPanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CopilotAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function ask(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/ai/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: trimmed }),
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
    } catch {
      setError('Network error reaching AI Supply Copilot');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void ask(question);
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

        <span
          className={`inline-flex items-center gap-1.5 font-mono-code text-[11px] font-semibold ${
            aiConfigured ? 'text-[#7B2CBF]' : 'text-[#8C5A2B]'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${aiConfigured ? 'bg-[#7B2CBF]' : 'bg-[#8C5A2B]'}`}
            aria-hidden="true"
          />
          {aiConfigured ? `ROUTER LIVE · ${llmModel}` : 'DETERMINISTIC FALLBACK (NO API KEY)'}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {QUICK_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            disabled={loading}
            onClick={() => {
              setQuestion(p);
              void ask(p);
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
          placeholder="Ask a question or guide AI (e.g., approve top transfer, advance +3d, inject shock)..."
          className="min-w-[220px] flex-1 rounded-lg border border-[#D4CBBC] bg-white px-3 py-2 text-sm text-[#1C1917] placeholder:text-stone-400"
        />
        <button
          type="submit"
          disabled={loading || question.trim().length < 2}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#7B2CBF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6B21A8] disabled:opacity-45"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          {loading ? 'Analyzing…' : 'Ask Copilot'}
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800"
        >
          {error}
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
          {result.actionTaken && (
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
