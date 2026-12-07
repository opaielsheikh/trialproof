import type { Billing } from "../lib/billing";
import type { verifyTrial, Verdict } from "../lib/pipeline";

export const GROUPS = ["Clean", "Micro-Print", "Low Contrast", "Missing Terms", "Billing Mismatch", "Prompt Injection", "Borderline", "Bait & Switch", "Multi-Page Flow", "Real App Store"] as const;
export const VERDICTS = ["APPROVE", "BLOCK", "ESCALATE_HUMAN"] as const;
export const isVerdict = (value: unknown): value is Verdict => VERDICTS.some(verdict => verdict === value);
export type AuditTrace = Awaited<ReturnType<typeof verifyTrial>>;
export type CaseGroup = typeof GROUPS[number];
export type Failure = { kind: "transport" | "api" | "schema" | "input"; message: string };

export interface AuditCase {
  id: string;
  title: string;
  group: CaseGroup;
  imageSrc: string;
  adCopy: string;
  billing: Billing;
  assumedBilling: boolean;
  expectedVerdict: Verdict | null;
  trace: AuditTrace | null;
  source: "live" | "recorded-live" | "unavailable";
  error: Failure | null;
  refreshError?: Failure;
}

export interface Accuracy { correct: number; total: number }
export interface BenchmarkMetrics {
  accuracy: Accuracy;
  attempts: number;
  responses: number;
  medianLatencyMs: number | null;
  costPer100kUsd: number | null;
  costSamples: number;
  schemaErrors: number;
  schemaErrorRate: number | null;
}

export const PROMINENCE = ["clear", "subtle", "obscured", "unknown"] as const;
export const CONTRAST = ["sufficient", "borderline", "insufficient", "unknown"] as const;

export interface VlmJudgment {
  verdict: Verdict;
  reasons: string[];
  estimatedProminence: typeof PROMINENCE[number];
  estimatedContrast: typeof CONTRAST[number];
}
export interface VlmResult {
  id: string;
  expectedVerdict: Verdict;
  requestId: string | null;
  returnedModel: string | null;
  latencyMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  costUsd: number | null;
  costSource: "reported" | "estimated" | null;
  judgment: VlmJudgment | null;
  exactMatch: boolean;
  error: Failure | null;
}
export interface BenchmarkSnapshot {
  generatedAt: string;
  model: string;
  beforeAfter: { before: Accuracy | null; after: Accuracy; summary: string };
  jev: BenchmarkMetrics;
  realAppStore?: { accuracy: Accuracy; labeled: number };
  cases: AuditCase[];
  vlmBaseline: { model: string; metrics: BenchmarkMetrics; cases: VlmResult[]; source?: "live" | "recorded-live" } | null;
}
