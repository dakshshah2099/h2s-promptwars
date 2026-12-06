import { z } from 'zod';
import type { IntelligenceSnapshot, NetworkDataset } from '../src/engine/types.js';
import type { AppEnv } from './env.js';

export type AiExecutionMode = 'LIVE' | 'FALLBACK';

export const copilotCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('NONE') }),
  z.object({
    type: z.literal('STEP_SIMULATION'),
    days: z.union([z.literal(1), z.literal(3), z.literal(7)]).default(1),
  }),
  z.object({
    type: z.literal('DECIDE_TRANSFER'),
    action: z.enum(['APPROVE', 'MODIFY', 'REJECT']).default('APPROVE'),
    proposalId: z.string().optional(),
    fromFacilityQuery: z.string().optional(),
    toFacilityQuery: z.string().optional(),
    medicineQuery: z.string().optional(),
    quantity: z.number().int().positive().optional(),
    note: z.string().optional(),
  }),
  z.object({
    type: z.literal('APPROVE_PROCUREMENT'),
    recommendationId: z.string().optional(),
    facilityQuery: z.string().optional(),
    medicineQuery: z.string().optional(),
  }),
  z.object({
    type: z.literal('INJECT_SHOCK'),
    shockType: z.enum(['DEMAND_SPIKE', 'SUPPLY_DELAY', 'BATCH_SPOILAGE']).default('DEMAND_SPIKE'),
    facilityQuery: z.string().optional(),
    medicineQuery: z.string().optional(),
    multiplier: z.number().min(1.2).max(5).optional(),
    delayDays: z.number().int().min(1).max(14).optional(),
  }),
  z.object({
    type: z.literal('LOAD_SCENARIO'),
    scenarioId: z.enum(['classic-3-facility', 'regional-6-facility']),
  }),
  z.object({ type: z.literal('RESET_SCENARIO') }),
]);

export type CopilotCommand = z.infer<typeof copilotCommandSchema>;

export interface CopilotResponse {
  answer: string;
  citedFacilities: string[];
  citedBatches: string[];
  suggestedAction: string;
  command?: CopilotCommand;
  actionStatus?: 'EXECUTED' | 'BLOCKED' | 'NONE';
  actionTaken?: string;
  modelUsed: string;
  mode: AiExecutionMode;
}

export interface EnrichResponse {
  briefings: IntelligenceSnapshot['briefings'];
  proposalNotes: Array<{ proposalId: string; narrative: string }>;
  modelUsed: string;
  mode: AiExecutionMode;
}

export interface MemoResponse {
  title: string;
  markdown: string;
  modelUsed: string;
  mode: AiExecutionMode;
}

const copilotJsonSchema = z.object({
  answer: z.string().min(1),
  citedFacilities: z
    .array(z.string())
    .nullish()
    .transform((v) => v ?? []),
  citedBatches: z
    .array(z.string())
    .nullish()
    .transform((v) => v ?? []),
  suggestedAction: z
    .string()
    .nullish()
    .transform((v) => v || 'Review Redistribution tab to act on top proposals.'),
  command: copilotCommandSchema
    .nullish()
    .transform((v) => v ?? ({ type: 'NONE' } as const)),
});

const enrichJsonSchema = z.object({
  briefings: z
    .array(
      z.object({
        id: z.string(),
        rootCause: z.string().min(1),
        recommendedAction: z.string().min(1),
        counterfactual: z.string().min(1),
      }),
    )
    .nullish()
    .transform((v) => v ?? []),
  proposalNotes: z
    .array(
      z.object({
        proposalId: z.string(),
        narrative: z.string().min(1),
      }),
    )
    .nullish()
    .transform((v) => v ?? []),
});

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

function buildCompactContext(snapshot: IntelligenceSnapshot, dataset?: NetworkDataset): string {
  return JSON.stringify({
    currentSimDay: snapshot.currentSimDay,
    kpis: snapshot.kpis,
    criticalOrWarningForecasts: snapshot.forecasts
      .filter((f) => f.riskLevel === 'CRITICAL' || f.riskLevel === 'WARNING')
      .slice(0, 12)
      .map((f) => ({
        facility: f.facilityName,
        medicine: f.medicineName,
        onHand: f.onHandStock,
        usable: f.usableStock,
        demandPerDay: f.avgDailyDemand,
        trendPct: f.trendPct,
        daysOfSupply: f.daysOfSupply,
        riskLevel: f.riskLevel,
      })),
    expiryRisks: snapshot.expiryRisks
      .filter((e) => e.atRiskUnits > 0)
      .slice(0, 10)
      .map((e) => ({
        batchId: e.batchId,
        facility: e.facilityName,
        medicine: e.medicineName,
        atRiskUnits: e.atRiskUnits,
        daysRemaining: e.daysRemaining,
        wasteValue: e.wasteValue,
      })),
    proposals: snapshot.proposals.slice(0, 10).map((p) => ({
      id: p.id,
      from: p.fromFacilityName,
      to: p.toFacilityName,
      medicine: p.medicineName,
      batchId: p.batchId,
      quantity: p.quantity,
      transitDays: p.transitDays,
      wasteUnitsRescued: p.wasteUnitsRescued,
      recipientPreDays: p.recipientPreDays,
      recipientPostDays: p.recipientPostDays,
      donorPostDays: p.donorPostDays,
    })),
    procurement: snapshot.procurement.slice(0, 8).map((po) => ({
      id: po.id,
      facility: po.facilityName,
      medicine: po.medicineName,
      orderQty: po.recommendedOrderQty,
      offsetSaved: po.offsetByRedistributionUnits,
      urgency: po.urgency,
      leadTimeDays: po.leadTimeDays,
    })),
    facilityCount: dataset?.facilities.length,
  });
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function sanitizeHumanText(
  text: string,
  snapshot: IntelligenceSnapshot,
  dataset?: NetworkDataset,
): string {
  let out = text;

  const replacements: Array<[string, string]> = [];
  for (const p of snapshot.proposals) {
    replacements.push([p.id, `${p.fromFacilityName} → ${p.toFacilityName} ${p.medicineName} transfer`]);
  }
  for (const po of snapshot.procurement) {
    replacements.push([po.id, `${po.facilityName} ${po.medicineName} purchase order`]);
  }
  if (dataset) {
    for (const f of dataset.facilities) {
      replacements.push([f.id, f.name]);
    }
    for (const m of dataset.medicines) {
      replacements.push([m.id, m.name]);
    }
  }

  // Replace longest IDs first so prefix IDs (like fac-a) don't clobber prop-fac-b-fac-a-...
  replacements.sort((a, b) => b[0].length - a[0].length);
  for (const [id, label] of replacements) {
    if (!id) continue;
    const quoted = new RegExp(`["'\`]${escapeRegExp(id)}["'\`]`, 'g');
    out = out.replace(quoted, label);
    const bare = new RegExp(`\\b${escapeRegExp(id)}\\b`, 'g');
    out = out.replace(bare, label);
  }

  // Catch any remaining unmapped internal IDs
  out = out
    .replace(/["'`]?(?:prop|po-rec)-[a-z0-9-]+["'`]?/gi, 'recommended action')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return out;
}

function stripJsonFences(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '');
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
}

export class AiRouterService {
  constructor(
    private readonly env: AppEnv,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
  ) {}

  get isConfigured(): boolean {
    return this.env.AI_ENABLED && this.env.LLM_API_KEY.trim().length > 0;
  }

  private async requestModel(
    model: string,
    messages: ChatMessage[],
    jsonMode: boolean,
  ): Promise<string> {
    const base = this.env.LLM_BASE_URL.replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.env.AI_TIMEOUT_MS);

    try {
      const doFetch = this.fetchImpl;
      const res = await doFetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.env.LLM_API_KEY}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.2,
          ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`LLM router HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error('LLM router returned empty content');
      return content;
    } finally {
      clearTimeout(timer);
    }
  }

  private async callWithFailover(
    messages: ChatMessage[],
    jsonMode: boolean,
  ): Promise<{ content: string; modelUsed: string }> {
    try {
      const content = await this.requestModel(this.env.LLM_MODEL, messages, jsonMode);
      return { content, modelUsed: this.env.LLM_MODEL };
    } catch (primaryErr) {
      const fallback = this.env.LLM_FALLBACK_MODEL.trim();
      if (!fallback || fallback === this.env.LLM_MODEL) {
        throw primaryErr;
      }
      const content = await this.requestModel(fallback, messages, jsonMode);
      return { content, modelUsed: fallback };
    }
  }

  async askSupplyCopilot(
    question: string,
    snapshot: IntelligenceSnapshot,
    dataset: NetworkDataset,
  ): Promise<CopilotResponse> {
    if (this.isConfigured) {
      try {
        const context = buildCompactContext(snapshot, dataset);
        const { content, modelUsed } = await this.callWithFailover(
          [
            {
              role: 'system',
              content: [
                'You are MedPulse AI Supply Copilot for hospital pharmacy and logistics operators.',
                'Write crisp, human-friendly plain English (2–3 sentences max). Lead with the bottom-line answer, then cite exact quantities, days of supply, and waste/cost impact using ONLY the supplied JSON telemetry.',
                'STRICT FORMATTING RULES:',
                '1. NEVER write internal system IDs (such as prop-*, po-rec-*, fac-*, med-*, reg-*, brief-*) in "answer", "suggestedAction", "citedFacilities", or "citedBatches". Always use human-readable facility names, medicine names, and batch codes (e.g., B-X-01).',
                '2. Internal IDs belong ONLY inside "command.proposalId" or "command.recommendationId".',
                '3. Omit zero-risk or non-actionable items; do not pad answers with irrelevant batch details.',
                '4. If the operator instructs you to execute an action (approve/modify/reject a transfer, approve a PO, advance simulation 1/3/7 days, inject a shock, switch scenario, or reset), populate "command" with one of: {"type":"NONE"}, {"type":"STEP_SIMULATION","days":1|3|7}, {"type":"DECIDE_TRANSFER","action":"APPROVE"|"MODIFY"|"REJECT","proposalId"?:string,"fromFacilityQuery"?:string,"toFacilityQuery"?:string,"medicineQuery"?:string,"quantity"?:number}, {"type":"APPROVE_PROCUREMENT","recommendationId"?:string,"facilityQuery"?:string,"medicineQuery"?:string}, {"type":"INJECT_SHOCK","shockType":"DEMAND_SPIKE"|"SUPPLY_DELAY"|"BATCH_SPOILAGE","facilityQuery"?:string,"medicineQuery"?:string,"multiplier"?:number,"delayDays"?:number}, {"type":"LOAD_SCENARIO","scenarioId":"classic-3-facility"|"regional-6-facility"}, {"type":"RESET_SCENARIO"}.',
                'Return valid JSON matching: {"answer": string, "citedFacilities": string[], "citedBatches": string[], "suggestedAction": string, "command": object}.',
              ].join('\n'),
            },
            {
              role: 'user',
              content: `Telemetry:\n${context}\n\nOperator Question: ${question}`,
            },
          ],
          true,
        );
        const parsed = copilotJsonSchema.parse(JSON.parse(stripJsonFences(content)));
        const validBatchIds = new Set(dataset.batches.map((b) => b.id));
        const facilityIdToName = new Map(dataset.facilities.map((f) => [f.id, f.name]));
        return {
          ...parsed,
          answer: sanitizeHumanText(parsed.answer, snapshot, dataset),
          suggestedAction: sanitizeHumanText(parsed.suggestedAction, snapshot, dataset),
          citedFacilities: parsed.citedFacilities.map((f) => facilityIdToName.get(f) ?? f),
          citedBatches: parsed.citedBatches.filter(
            (b) => validBatchIds.has(b) || !/^(?:prop|po-rec|fac|med|reg)-/i.test(b),
          ),
          modelUsed,
          mode: 'LIVE',
        };
      } catch (err) {
        console.warn('[AiRouter] askSupplyCopilot fallback:', err instanceof Error ? err.message : err);
      }
    }

    const q = question.toLowerCase();
    const topCritical = snapshot.forecasts.find((f) => f.riskLevel === 'CRITICAL');
    const topExpiry = snapshot.expiryRisks.find((e) => e.atRiskUnits > 0);
    const topProp = snapshot.proposals[0];
    const topPo = snapshot.procurement[0];

    let command: CopilotCommand = { type: 'NONE' };
    if (/(advance|step|\+1d|\+3d|\+7d)/.test(q) && /(sim|day|1d|3d|7d)/.test(q)) {
      const days: 1 | 3 | 7 = /\b7\b|\+7d|seven/.test(q) ? 7 : /\b3\b|\+3d|three/.test(q) ? 3 : 1;
      command = { type: 'STEP_SIMULATION', days };
    } else if (/(reset)/.test(q) && /(scenario|sim|network|state)/.test(q)) {
      command = { type: 'RESET_SCENARIO' };
    } else if (/(switch|load)/.test(q) && /(6-facility|regional|six)/.test(q)) {
      command = { type: 'LOAD_SCENARIO', scenarioId: 'regional-6-facility' };
    } else if (/(switch|load)/.test(q) && /(3-facility|classic|three)/.test(q)) {
      command = { type: 'LOAD_SCENARIO', scenarioId: 'classic-3-facility' };
    } else if (/(inject|trigger|simulate)/.test(q) && /(shock|spike|delay|spoilage)/.test(q)) {
      const shockType = /delay/.test(q)
        ? 'SUPPLY_DELAY'
        : /spoilage|expire/.test(q)
          ? 'BATCH_SPOILAGE'
          : 'DEMAND_SPIKE';
      command = { type: 'INJECT_SHOCK', shockType };
    } else if (/(approve|reject|modify)/.test(q) && /(transfer|proposal|redistribution)/.test(q)) {
      const action = /reject/.test(q) ? 'REJECT' : /modify/.test(q) ? 'MODIFY' : 'APPROVE';
      const qtyMatch = q.match(/(\d+)\s*(u|units?)?/);
      command = {
        type: 'DECIDE_TRANSFER',
        action,
        proposalId: topProp?.id,
        quantity: action === 'MODIFY' && qtyMatch ? Number(qtyMatch[1]) : undefined,
      };
    } else if (/(approve|place|create)/.test(q) && /(procurement|po|purchase|order)/.test(q)) {
      command = {
        type: 'APPROVE_PROCUREMENT',
        recommendationId: topPo?.id,
      };
    }

    const parts: string[] = [];
    const citedFacilities = new Set<string>();
    const citedBatches = new Set<string>();

    if (q.includes('expir') || q.includes('waste')) {
      if (topExpiry) {
        parts.push(
          `${topExpiry.facilityName} holds ${topExpiry.atRiskUnits} At-Risk units of ${topExpiry.medicineName} in Batch ${topExpiry.batchId} (${topExpiry.daysRemaining}d remaining, $${topExpiry.wasteValue} exposure).`,
        );
        citedFacilities.add(topExpiry.facilityName);
        citedBatches.add(topExpiry.batchId);
      }
    }
    if (topCritical) {
      parts.push(
        `${topCritical.facilityName} faces a CRITICAL ${topCritical.medicineName} shortage in ${topCritical.daysOfSupply} days (${topCritical.onHandStock}u on-hand vs ${topCritical.avgDailyDemand}/day demand).`,
      );
      citedFacilities.add(topCritical.facilityName);
    }
    if (topProp) {
      parts.push(
        `Recommended transfer: move ${topProp.quantity}u ${topProp.medicineName} (Batch ${topProp.batchId}) from ${topProp.fromFacilityName} to ${topProp.toFacilityName}, extending coverage to ${topProp.recipientPostDays}d.`,
      );
      citedFacilities.add(topProp.fromFacilityName);
      citedFacilities.add(topProp.toFacilityName);
      citedBatches.add(topProp.batchId);
    }

    return {
      answer:
        parts.join(' ') ||
        `Network Day ${snapshot.currentSimDay} has ${snapshot.kpis.criticalStockouts} critical stockouts and ${snapshot.kpis.atRiskUnitsTotal} At-Risk expiry units.`,
      citedFacilities: Array.from(citedFacilities),
      citedBatches: Array.from(citedBatches),
      suggestedAction: topProp
        ? `Approve Transfer ${topProp.fromFacilityName} -> ${topProp.toFacilityName} (${topProp.quantity}u ${topProp.medicineName})`
        : 'Monitor Inventory & Expiry tabs for changes.',
      command,
      modelUsed: 'deterministic-fallback',
      mode: 'FALLBACK',
    };
  }

  async enrichIntelligenceWithAi(snapshot: IntelligenceSnapshot): Promise<EnrichResponse> {
    if (this.isConfigured) {
      try {
        const context = buildCompactContext(snapshot);
        const targetBriefings = snapshot.briefings.slice(0, 8);
        const { content, modelUsed } = await this.callWithFailover(
          [
            {
              role: 'system',
              content:
                'You are MedPulse AI Decision Intelligence. Rewrite each briefing rootCause, recommendedAction, and counterfactual and top proposal narratives into crisp, plain-English clinical supply-chain prose using ONLY supplied numbers. NEVER include internal system IDs (prop-*, po-rec-*, fac-*, med-*, brief-*) in any text field; use facility names, medicine names, and batch codes. Return JSON: {"briefings":[{"id":string,"rootCause":string,"recommendedAction":string,"counterfactual":string}],"proposalNotes":[{"proposalId":string,"narrative":string}]}.',
            },
            {
              role: 'user',
              content: `Snapshot:\n${context}\n\nBriefing IDs to enrich: ${targetBriefings.map((b) => b.id).join(', ')}`,
            },
          ],
          true,
        );
        const parsed = enrichJsonSchema.parse(JSON.parse(stripJsonFences(content)));
        const briefOverride = new Map(parsed.briefings.map((b) => [b.id, b]));
        const enrichedBriefings = snapshot.briefings.map((b) => {
          const ov = briefOverride.get(b.id);
          return ov
            ? {
                ...b,
                rootCause: sanitizeHumanText(ov.rootCause, snapshot),
                recommendedAction: sanitizeHumanText(ov.recommendedAction, snapshot),
                counterfactual: sanitizeHumanText(ov.counterfactual, snapshot),
              }
            : b;
        });
        return {
          briefings: enrichedBriefings,
          proposalNotes: parsed.proposalNotes.map((n) => ({
            ...n,
            narrative: sanitizeHumanText(n.narrative, snapshot),
          })),
          modelUsed,
          mode: 'LIVE',
        };
      } catch (err) {
        console.warn('[AiRouter] enrichIntelligenceWithAi fallback:', err instanceof Error ? err.message : err);
      }
    }

    return {
      briefings: snapshot.briefings,
      proposalNotes: snapshot.proposals.map((p) => ({
        proposalId: p.id,
        narrative: p.reasoning,
      })),
      modelUsed: 'deterministic-fallback',
      mode: 'FALLBACK',
    };
  }

  async draftExecutiveMemo(
    snapshot: IntelligenceSnapshot,
    proposalId?: string,
  ): Promise<MemoResponse> {
    const targetProposal = proposalId
      ? snapshot.proposals.find((p) => p.id === proposalId)
      : snapshot.proposals[0];

    if (this.isConfigured) {
      try {
        const context = buildCompactContext(snapshot);
        const { content, modelUsed } = await this.callWithFailover(
          [
            {
              role: 'system',
              content:
                'Draft a concise clinical supply-chain authorization memo in Markdown for authorized personnel using ONLY the supplied telemetry. Include: Risk Summary, Recommended Transfer/Procurement Action, Constraints Verified, and Counterfactual Impact. NEVER write raw internal IDs (prop-*, po-rec-*, fac-*, med-*); refer to corridors by facility names, medicine names, quantities, and batch codes.',
            },
            {
              role: 'user',
              content: `Focus Proposal ID: ${targetProposal?.id ?? 'network-summary'}\n\nTelemetry:\n${context}`,
            },
          ],
          false,
        );
        return {
          title: targetProposal
            ? `Transfer Authorization Memo: ${targetProposal.medicineName} (${targetProposal.fromFacilityName} → ${targetProposal.toFacilityName})`
            : `Network Risk & Procurement Memo — Sim Day ${snapshot.currentSimDay}`,
          markdown: sanitizeHumanText(content.trim(), snapshot),
          modelUsed,
          mode: 'LIVE',
        };
      } catch (err) {
        console.warn('[AiRouter] draftExecutiveMemo fallback:', err instanceof Error ? err.message : err);
      }
    }

    const lines = [
      `# Supply Intelligence Authorization Memo (Sim Day ${snapshot.currentSimDay})`,
      '',
      `## Network Risk Summary`,
      `- **Critical Stockouts:** ${snapshot.kpis.criticalStockouts}`,
      `- **Warning Stockouts:** ${snapshot.kpis.warningStockouts}`,
      `- **At-Risk Expiry Exposure:** ${snapshot.kpis.atRiskUnitsTotal} units ($${snapshot.kpis.atRiskValueTotal})`,
      '',
    ];

    if (targetProposal) {
      lines.push(
        `## Recommended Transfer Authorization`,
        `- **Corridor:** ${targetProposal.fromFacilityName} → ${targetProposal.toFacilityName}`,
        `- **Medicine & Lot:** ${targetProposal.quantity} units of ${targetProposal.medicineName} (Batch \`${targetProposal.batchId}\`)`,
        `- **Transit & Cost:** ${targetProposal.transitDays} day(s) · $${targetProposal.transportCost}`,
        `- **Impact:** Extends recipient coverage from ${targetProposal.recipientPreDays}d to ${targetProposal.recipientPostDays}d while keeping donor at ${targetProposal.donorPostDays}d.`,
        `- **Rationale:** ${targetProposal.reasoning}`,
      );
    }

    return {
      title: targetProposal
        ? `Transfer Authorization Memo: ${targetProposal.medicineName}`
        : `Network Risk Memo — Day ${snapshot.currentSimDay}`,
      markdown: lines.join('\n'),
      modelUsed: 'deterministic-fallback',
      mode: 'FALLBACK',
    };
  }

  private async requestAudioTranscription(audioFile: File, model: string): Promise<string> {
    const base = this.env.LLM_BASE_URL.replace(/\/+$/, '');
    const form = new FormData();
    form.append('file', audioFile, audioFile.name || 'voice.webm');
    form.append('model', model);
    form.append('response_format', 'json');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.env.AI_TIMEOUT_MS);
    try {
      const doFetch = this.fetchImpl;
      const res = await doFetch(`${base}/audio/transcriptions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.env.LLM_API_KEY}`,
        },
        body: form,
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`STT HTTP ${res.status}`);
      }
      const data = (await res.json()) as { text?: string };
      return (data.text ?? '').trim();
    } finally {
      clearTimeout(timer);
    }
  }

  async transcribeAudio(
    audioFile: File,
  ): Promise<{ text: string; modelUsed: string; mode: AiExecutionMode }> {
    if (!this.isConfigured) {
      throw new Error('AI_NOT_CONFIGURED');
    }
    try {
      const text = await this.requestAudioTranscription(audioFile, this.env.LLM_STT_MODEL);
      return { text, modelUsed: this.env.LLM_STT_MODEL, mode: 'LIVE' };
    } catch (primaryErr) {
      const fallback = this.env.LLM_STT_FALLBACK_MODEL.trim();
      if (!fallback || fallback === this.env.LLM_STT_MODEL) {
        throw primaryErr;
      }
      const text = await this.requestAudioTranscription(audioFile, fallback);
      return { text, modelUsed: fallback, mode: 'LIVE' };
    }
  }

  async synthesizeSpeech(
    text: string,
  ): Promise<{ audioBuffer: ArrayBuffer; contentType: string; modelUsed: string }> {
    if (!this.isConfigured) {
      throw new Error('AI_NOT_CONFIGURED');
    }
    const base = this.env.LLM_BASE_URL.replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.env.AI_TIMEOUT_MS);
    try {
      const doFetch = this.fetchImpl;
      const res = await doFetch(`${base}/audio/speech`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.env.LLM_API_KEY}`,
        },
        body: JSON.stringify({
          model: this.env.LLM_TTS_MODEL,
          input: text.slice(0, 1000),
          voice: this.env.LLM_TTS_VOICE,
          response_format: 'wav',
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        let detail = '';
        try {
          const parsedErr = JSON.parse(errBody) as { error?: { message?: string } };
          detail = parsedErr.error?.message ? `: ${parsedErr.error.message}` : '';
        } catch {
          // ignore non-JSON upstream error
        }
        throw new Error(`TTS HTTP ${res.status}${detail}`);
      }
      const audioBuffer = await res.arrayBuffer();
      const contentType = res.headers.get('content-type') ?? 'audio/wav';
      return { audioBuffer, contentType, modelUsed: this.env.LLM_TTS_MODEL };
    } finally {
      clearTimeout(timer);
    }
  }
}
