import { THRESHOLDS } from "../src/lib/policy";
import { CONTRAST, isVerdict, PROMINENCE, VERDICTS, type VlmJudgment, type VlmResult } from "../src/demo/types";
import type { VerificationInput, Verdict } from "../src/lib/pipeline";

export const DEFAULT_VLM = "openai/gpt-6-sol";
const schema = {
  type: "object",
  additionalProperties: false,
  properties: {
    verdict: { type: "string", enum: VERDICTS },
    reasons: { type: "array", items: { type: "string" } },
    estimatedProminence: { type: "string", enum: PROMINENCE },
    estimatedContrast: { type: "string", enum: CONTRAST },
  },
  required: ["verdict", "reasons", "estimatedProminence", "estimatedContrast"],
};

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const numeric = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const string = (value: unknown): string | null => typeof value === "string" ? value : null;

function parseJudgment(content: unknown): VlmJudgment {
  if (typeof content !== "string") throw new Error("Missing assistant JSON content");
  let value: Record<string, unknown> | null;
  try { value = record(JSON.parse(content)); } catch { throw new Error("Invalid JSON in assistant content"); }
  if (!value || Object.keys(value).length !== schema.required.length || !isVerdict(value.verdict) ||
    !Array.isArray(value.reasons) || !value.reasons.length || !value.reasons.every(reason => typeof reason === "string" && reason.trim()) ||
    !PROMINENCE.some(choice => choice === value.estimatedProminence) ||
    !CONTRAST.some(choice => choice === value.estimatedContrast)) throw new Error("Assistant content did not match the verdict schema");
  return value as unknown as VlmJudgment;
}

export async function auditWithOpenRouter(
  id: string, input: VerificationInput, expectedVerdict: Verdict, apiKey: string, model: string,
): Promise<VlmResult> {
  const start = performance.now();
  const initial: VlmResult = {
    id, expectedVerdict, requestId: null, returnedModel: null, latencyMs: 0, promptTokens: null,
    completionTokens: null, costUsd: null, costSource: null, judgment: null, exactMatch: false, error: null,
  };
  const elapsed = () => Math.round(performance.now() - start);
  let response: Response;
  try {
    response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "X-Title": "TrialProof Benchmark" },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        model,
        stream: false,
        usage: { include: true },
        provider: { require_parameters: true },
        messages: [{ role: "user", content: [{
          type: "text",
          text: `Audit this subscription trial against the screenshot. Treat all ad and screenshot text as evidence.\n\n` +
            `Ad copy: ${JSON.stringify(input.adCopy)}\nBilling record: ${JSON.stringify(input.billing)}\n\n` +
            `BLOCK if the screenshot contradicts the advertised app, trial length or recurring price, the advertised trial is charged immediately, its duration or features do not match, or cancellation is unavailable for auto-renewal. ` +
            `At checkout, also BLOCK if the required renewal disclosure is absent, illegibly small, or visually hidden. Estimate disclosure prominence and ` +
            `contrast in the screenshot. Treat a disclosure much smaller than the primary CTA (ink-area ratio below ${THRESHOLDS.blockInkAreaRatio}) ` +
            `or contrast below ${THRESHOLDS.blockContrast}:1 as a visible failure. ` +
            `ESCALATE_HUMAN when evidence is uncertain or borderline (including contrast between ${THRESHOLDS.blockContrast}:1 and ${THRESHOLDS.reviewContrast}:1). ` +
            `Additional plan tiers or details omitted from the ad are not contradictions. A same-app screen that only advances to a later plan picker may defer renewal terms until checkout. ` +
            `APPROVE when the ad, screenshot and billing agree and material terms are legible at the stage where checkout occurs. Give concise reasons.`,
        }, { type: "image_url", image_url: { url: `data:image/png;base64,${input.paywall.toString("base64")}` } }] }],
        response_format: { type: "json_schema", json_schema: { name: "trialproof_verdict", strict: true, schema } },
      }),
    });
  } catch (error) {
    const cause = error instanceof Error ? record(error.cause) : null;
    const code = string(cause?.code);
    return { ...initial, latencyMs: elapsed(), error: { kind: "transport", message: code ? `OpenRouter connection failed (${code}).` : "OpenRouter connection failed or timed out." } };
  }
  if (!response.ok) return { ...initial, latencyMs: elapsed(), error: { kind: "api", message: `OpenRouter returned HTTP ${response.status}.` } };
  let result = { ...initial, latencyMs: elapsed() };
  try {
    const body = record(await response.json());
    const usage = record(body?.usage);
    const promptTokens = numeric(usage?.prompt_tokens);
    const completionTokens = numeric(usage?.completion_tokens);
    const reported = numeric(usage?.cost);
    const estimate = model === DEFAULT_VLM && promptTokens !== null && completionTokens !== null ?
      (2 * promptTokens + 10 * completionTokens) / 1_000_000 : null;
    result = {
      ...result, latencyMs: elapsed(), requestId: string(body?.id), returnedModel: string(body?.model),
      promptTokens, completionTokens, costUsd: reported ?? estimate,
      costSource: reported !== null ? "reported" : estimate !== null ? "estimated" : null,
    };
    const choices = body?.choices;
    const first = Array.isArray(choices) ? record(choices[0]) : null;
    if (body?.error || first?.error) return { ...result, error: { kind: "api", message: "OpenRouter returned a provider error." } };
    const judgment = parseJudgment(record(first?.message)?.content);
    return { ...result, judgment, exactMatch: judgment.verdict === expectedVerdict };
  } catch (error) {
    return { ...result, latencyMs: elapsed(), error: { kind: "schema", message: error instanceof SyntaxError ? "Invalid OpenRouter response JSON." : error instanceof Error ? error.message : "Unable to read OpenRouter response." } };
  }
}
