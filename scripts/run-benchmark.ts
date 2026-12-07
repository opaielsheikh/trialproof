import { copyFile, mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { APIConnectionError, APIError } from "@typesafe-ai/sdk";
import sharp from "sharp";
import { parseBilling } from "../src/lib/billing";
import { IMAGE_LIMITS, normalizeImage } from "../src/lib/image";
import { Jev, JevRequestError } from "../src/lib/jev";
import { MODEL_ID } from "../src/lib/policy";
import { verifyTrial as verifyTrialFunnel, type VerificationInput, type Verdict } from "../src/lib/pipeline";
import { isVerdict, type Accuracy, type AuditCase, type AuditTrace, type BenchmarkMetrics, type BenchmarkSnapshot, type CaseGroup, type Failure } from "../src/demo/types";
import { FIXTURES, makeFixture, type FixtureSpec } from "./fixtures";
import { auditWithOpenRouter, DEFAULT_VLM } from "./openrouter";

const output = "src/data/benchmark-live.json";
const supportedImage = /\.(png|jpe?g|webp)$/i;
type CaseInput = Omit<AuditCase, "trace" | "source" | "error" | "refreshError">;
type Sample = { display: CaseInput; input: VerificationInput | null; error?: Failure };
type SmokeRow = { id: string; expected: Verdict; result: AuditTrace | null };

async function optionalRead(path: string) {
  try { return await readFile(path); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}

async function smokeRows(path: string): Promise<SmokeRow[]> {
  const file = await optionalRead(path);
  if (!file) return [];
  const data = JSON.parse(file.toString());
  if (!Array.isArray(data)) throw new Error(`Expected an array in ${path}`);
  return data;
}

function fixtureGroup(spec: FixtureSpec): CaseGroup {
  if (spec.group) return spec.group;
  if (spec.injection) return "Prompt Injection";
  if (spec.id === "billing-mismatch") return "Billing Mismatch";
  return { clear: "Clean", micro: "Micro-Print", pale: "Low Contrast", missing: "Missing Terms", borderline: "Borderline" }[spec.disclosure] as CaseGroup;
}

function title(value: string) {
  return value.split(/[-_ ]+/).filter(Boolean).map(piece => piece.charAt(0).toUpperCase() + piece.slice(1)).join(" ");
}

async function fixtureSample(spec: FixtureSpec): Promise<Sample> {
  const input = await makeFixture(spec);
  input.paywall = await optionalRead(`fixtures/${spec.id}.png`) ?? input.paywall;
  await writeFile(`public/fixtures/${spec.id}.png`, input.paywall);
  return {
    display: { id: spec.id, title: title(spec.id), group: fixtureGroup(spec), imageSrc: `/fixtures/${spec.id}.png`,
      adCopy: input.adCopy, billing: input.billing, assumedBilling: false, expectedVerdict: spec.expected },
    input,
  };
}

function readManifest(value: unknown): Map<string, Record<string, unknown>> {
  if (!value || typeof value !== "object") throw new Error("Expected a real-samples manifest object or array.");
  const entries = Array.isArray(value) ? value : "samples" in value && Array.isArray(value.samples) ? value.samples : null;
  const records = entries ? entries.map((entry: unknown) => {
    if (!entry || typeof entry !== "object") throw new Error("Invalid real-samples manifest entry.");
    const item = entry as Record<string, unknown>;
    return [item.filename ?? item.file ?? item.image ?? item.path, item] as const;
  }) : Object.entries(value);
  const manifest = new Map<string, Record<string, unknown>>();
  for (const [file, entry] of records) {
    if (typeof file !== "string" || !entry || typeof entry !== "object" || !supportedImage.test(file)) {
      throw new Error("Each real-samples manifest entry needs an image filename and a record.");
    }
    const key = basename(file);
    if (manifest.has(key)) throw new Error(`Duplicate real-samples manifest entry for ${key}.`);
    manifest.set(key, entry as Record<string, unknown>);
  }
  return manifest;
}

async function realSamples(): Promise<Sample[]> {
  const files = await readdir("real-samples", { withFileTypes: true }).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const manifestFile = await optionalRead("real-samples/manifest.json");
  const manifest = manifestFile ? readManifest(JSON.parse(manifestFile.toString())) : new Map<string, Record<string, unknown>>();
  const samples: Sample[] = [];
  for (const file of files.filter(file => file.isFile() && supportedImage.test(file.name)).sort((a, b) => a.name.localeCompare(b.name, "en"))) {
    const name = file.name;
    const label = title(basename(name, extname(name)));
    const product = title(basename(name, extname(name)).replace(/-?paywall.*$/i, "")) || label;
    const defaultDays = /strava/i.test(name) ? 30 : 7;
    const features = /strava/i.test(name) ? ["Activity tracking and training insights"] :
      /calm|headspace/i.test(name) ? ["Guided meditation and sleep content"] : [`${product} premium access`];
    const entry = manifest.get(name);
    const adCopy = `Try ${product} premium free for ${defaultDays} days. Your subscription renews unless you cancel.`;
    const billing = { trialDays: defaultDays, upfrontChargeCents: 0, autoRenews: true, cancelMethod: "App Store subscription settings", unlockedFeatures: features };
    const sourcePath = join("real-samples", name);
    await copyFile(sourcePath, join("public/real-samples", name));
    const display: CaseInput = {
      id: `real:${name}`, title: label, group: "Real App Store", imageSrc: `/real-samples/${encodeURIComponent(name)}`,
      adCopy, billing, assumedBilling: !entry, expectedVerdict: null,
    };
    try {
      if (entry) {
        if (typeof entry.adCopy !== "string" || !entry.adCopy.trim()) throw new Error("Expected adCopy in the manifest.");
        if (entry.expectedVerdict !== undefined && entry.expectedVerdict !== null && !isVerdict(entry.expectedVerdict)) {
          throw new Error("Invalid expectedVerdict in the manifest.");
        }
        display.adCopy = entry.adCopy;
        display.billing = parseBilling(entry.billing);
        display.expectedVerdict = isVerdict(entry.expectedVerdict) ? entry.expectedVerdict : null;
      }
      const source = await readFile(sourcePath);
      const firstFrame = sharp(source, { pages: 1, limitInputPixels: IMAGE_LIMITS.decodePixels });
      const metadata = await firstFrame.metadata();
      const normalized = await normalizeImage((metadata.pages ?? 1) > 1 ? await firstFrame.autoOrient().png().toBuffer() : source);
      const normalizedName = `${name}.png`;
      await writeFile(join("public/real-samples/normalized", normalizedName), normalized.buffer);
      display.imageSrc = `/real-samples/normalized/${encodeURIComponent(normalizedName)}`;
      samples.push({ display, input: { adCopy: display.adCopy, billing: display.billing, paywall: normalized.buffer } });
    } catch (error) {
      samples.push({ display, input: null, error: { kind: "input", message: error instanceof Error ? error.message : "Unable to read this sample." } });
    }
  }
  return samples;
}

async function batches<T, R>(values: readonly T[], size: number, task: (value: T) => Promise<R>) {
  const results: R[] = [];
  for (let index = 0; index < values.length; index += size) results.push(...await Promise.all(values.slice(index, index + size).map(task)));
  return results;
}

function jevFailure(error: unknown): Failure {
  if (error instanceof JevRequestError) {
    const cause = error.cause;
    if (cause instanceof APIConnectionError) return { kind: "transport", message: `TypeSafe connection failed at ${error.stage}.` };
    if (cause instanceof APIError) return { kind: "api", message: `TypeSafe returned HTTP ${cause.status} at ${error.stage}.` };
    if (cause instanceof Error && /invalid jev|other than the pinned model/i.test(cause.message)) return { kind: "schema", message: cause.message };
    return { kind: "api", message: error.message };
  }
  return { kind: "input", message: error instanceof Error ? error.message : "Audit could not run." };
}

function metrics(accuracy: Accuracy, rows: { latencyMs: number | null; costUsd: number | null; error: Failure | null }[]): BenchmarkMetrics {
  const latencies = rows.flatMap(row => row.latencyMs === null ? [] : [row.latencyMs]).sort((a, b) => a - b);
  const costs = rows.flatMap(row => row.costUsd === null ? [] : [row.costUsd]);
  const responses = rows.filter(row => row.error === null || row.error.kind === "schema").length;
  const schemaErrors = rows.filter(row => row.error?.kind === "schema").length;
  const middle = Math.floor(latencies.length / 2);
  return {
    accuracy, attempts: rows.length, responses,
    medianLatencyMs: latencies.length ? (latencies[middle] + latencies[Math.floor((latencies.length - 1) / 2)]) / 2 : null,
    costPer100kUsd: costs.length ? costs.reduce((sum, cost) => sum + cost, 0) * 100_000 / costs.length : null,
    costSamples: costs.length, schemaErrors, schemaErrorRate: responses ? schemaErrors / responses : null,
  };
}

async function main() {
  await Promise.all(["public/fixtures", "public/real-samples/normalized", "src/data"].map(path => mkdir(path, { recursive: true })));
  const [synthetic, real, beforeRows, recordedRows, priorFile] = await Promise.all([
    Promise.all(FIXTURES.map(fixtureSample)), realSamples(), smokeRows("verification/live-before.json"), smokeRows("fixtures/smoke-audit.json"),
    optionalRead(output),
  ]);
  const prior: BenchmarkSnapshot | null = priorFile ? JSON.parse(priorFile.toString()) : null;
  const priorCases = new Map(prior?.cases.map(item => [item.id, item]));
  const sameInputs = (item: CaseInput) => {
    const previous = priorCases.get(item.id);
    return previous?.adCopy === item.adCopy && previous.expectedVerdict === item.expectedVerdict && previous.imageSrc === item.imageSrc &&
      JSON.stringify(previous.billing) === JSON.stringify(item.billing);
  };
  const recorded = new Map(recordedRows.map(row => [row.id, row.result]));
  const recordedOnly = process.argv.includes("--recorded");
  const apiKey = process.env.TYPESAFE_API_KEY?.trim();
  const jev = apiKey && !recordedOnly ? new Jev(apiKey) : undefined;
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const vlmModel = process.env.VLM_MODEL?.trim() || DEFAULT_VLM;
  const vlmRun = openRouterKey && !recordedOnly ? batches(synthetic, 2, sample =>
    auditWithOpenRouter(sample.display.id, sample.input!, sample.display.expectedVerdict!, openRouterKey, vlmModel)) : Promise.resolve(null);
  const cases = await batches([...synthetic, ...real], 2, async ({ display, input, error }): Promise<AuditCase> => {
    let failure: Failure = error ?? { kind: "transport", message: recordedOnly ? "This case needs a live audit with its manifest inputs." : "TypeSafe key is unavailable." };
    if (input && jev) {
      try { return { ...display, trace: await verifyTrialFunnel(input, jev), source: "live", error: null }; }
      catch (error) { failure = jevFailure(error); }
    }
    const smoke = display.group === "Real App Store" ? null : recorded.get(display.id);
    const previous = sameInputs(display) ? priorCases.get(display.id)?.trace : null;
    const stored = smoke?.jevSignals.paywall.paywallMatchesAdOffer ? smoke : previous ?? smoke;
    if (failure.kind === "transport" && stored?.jevSignals.calls.length &&
      stored.jevSignals.calls.every(call => call.model === MODEL_ID && call.requestId) &&
      Object.hasOwn(stored.deterministicMath, "tightInkAreaRatio")) {
      return { ...display, trace: stored, source: "recorded-live", error: null, refreshError: failure };
    }
    return { ...display, trace: null, source: "unavailable", error: failure };
  });
  const vlm = await vlmRun;
  const fixtureCases = cases.slice(0, synthetic.length);
  const before = beforeRows.length ? {
    total: beforeRows.length, correct: beforeRows.filter(row => row.result?.verdict === row.expected).length,
  } : null;
  const after = { total: fixtureCases.length, correct: fixtureCases.filter(item => item.trace?.verdict === item.expectedVerdict).length };
  const labeled = cases.filter(item => item.group === "Real App Store" && item.expectedVerdict !== null);
  const evaluated = labeled.filter(item => item.trace !== null);
  const realAppStore = { labeled: labeled.length, accuracy: { total: evaluated.length, correct: evaluated.filter(item => item.trace?.verdict === item.expectedVerdict).length } };
  const priorVlm = prior?.vlmBaseline;
  const canKeepVlm = (recordedOnly || vlm?.every(item => item.error?.kind === "transport")) && priorVlm?.model === vlmModel;
  const previousVlm = new Map(canKeepVlm ? priorVlm.cases.map(item => [item.id, item]) : []);
  const liveVlm = new Map(vlm?.map(item => [item.id, item]));
  const vlmCases = synthetic.flatMap(({ display }) => {
    const result = (sameInputs(display) ? previousVlm.get(display.id) : undefined) ?? liveVlm.get(display.id);
    return result ? [result] : [];
  });
  const usedRecordedVlm = vlmCases.some(item => item === previousVlm.get(item.id));
  const report: BenchmarkSnapshot = {
    generatedAt: new Date().toISOString(), model: MODEL_ID,
    beforeAfter: { before, after, summary: `${before ? `${before.correct}/${before.total}` : "—"} Pass-1 Coarse → ${after.correct}/${after.total} Pass-2 Calibrated` },
    jev: metrics(after, fixtureCases.map(item => ({ latencyMs: item.trace?.latencyMs ?? null, costUsd: item.trace?.estimatedCostUsd ?? null, error: item.error }))),
    realAppStore,
    cases,
    vlmBaseline: vlmCases.length ? { model: vlmModel, cases: vlmCases, source: usedRecordedVlm ? "recorded-live" : "live", metrics: metrics({ total: fixtureCases.length, correct: vlmCases.filter(item => item.exactMatch).length }, vlmCases.map(item => ({
      latencyMs: item.error?.kind === "transport" || item.error?.kind === "api" ? null : item.latencyMs, costUsd: item.costUsd, error: item.error,
    }))) } : null,
  };
  const staged = `${output}.${process.pid}.tmp`;
  await writeFile(staged, `${JSON.stringify(report, null, 2)}\n`);
  await rename(staged, output);
  console.log(report.beforeAfter.summary);
  console.log(`Jev: ${cases.filter(item => item.source === "live").length} fresh, ${cases.filter(item => item.source === "recorded-live").length} recorded, ${cases.filter(item => !item.trace).length} unavailable.`);
  console.log(`Real App Store: ${realAppStore.accuracy.correct}/${realAppStore.accuracy.total} exact matches, ${realAppStore.accuracy.total}/${realAppStore.labeled} labeled screenshots audited.`);
  if (usedRecordedVlm) console.log(`OpenRouter: ${vlmCases.filter(item => item.judgment).length}/${fixtureCases.length} fixtures with available results, including recorded responses.`);
  if (vlm) console.log(`OpenRouter: ${vlm.filter(item => item.judgment).length}/${vlm.length} valid responses; ${vlm.filter(item => item.error?.kind === "transport").length} connection failures.`);
  console.log(`Wrote ${output}`);
  if (!recordedOnly && (cases.some(item => item.source !== "live") || vlm?.some(item => item.error))) process.exitCode = 1;
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Benchmark could not run.");
  process.exitCode = 1;
});
