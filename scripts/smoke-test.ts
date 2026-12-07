import { mkdir, writeFile } from "node:fs/promises";
import { APIError } from "@typesafe-ai/sdk";
import { Jev, JevRequestError } from "../src/lib/jev";
import { verifyTrial } from "../src/lib/pipeline";
import { FIXTURES, makeFixture } from "./fixtures";

const directory = "fixtures";

function describeError(error: unknown): string {
  if (error instanceof JevRequestError) return `${error.stage}: ${describeError(error.cause)}`;
  if (error instanceof APIError) return `TypeSafe HTTP ${error.status}${error.requestId ? ` (${error.requestId})` : ""}`;
  if (error instanceof Error) return error.cause ? `${error.message}: ${describeError(error.cause)}` : error.message;
  if (typeof error === "object" && error !== null && "code" in error) return String(error.code);
  return "Unknown error";
}

async function main() {
  await mkdir(directory, { recursive: true });
  await mkdir("public/fixtures", { recursive: true });
  const fixtures = await Promise.all(FIXTURES.map(async spec => {
    const input = await makeFixture(spec);
    await writeFile(`${directory}/${spec.id}.png`, input.paywall);
    await writeFile(`public/fixtures/${spec.id}.png`, input.paywall);
    return { spec, input };
  }));
  if (process.argv.includes("--fixtures-only")) {
    console.log(`Rendered ${fixtures.length} paywall PNGs in ${directory}/`);
    return;
  }
  const jev = new Jev(process.env.TYPESAFE_API_KEY);
  const run = async ({ spec, input }: typeof fixtures[number]) => {
    const start = performance.now();
    try {
      const result = await verifyTrial(input, jev);
      const matched = result.verdict === spec.expected &&
        (!spec.expectedFinding || result.findings.some(({ code, verdict }) => code === spec.expectedFinding && verdict === spec.expected)) &&
        (spec.expectZoom === undefined || result.zoomPassTriggered === spec.expectZoom) &&
        (spec.disclosure !== "missing" || result.deterministicMath.disclosurePixels === null);
      return { id: spec.id, expected: spec.expected, matched, result, error: null, elapsed: result.latencyMs };
    } catch (error) {
      return { id: spec.id, expected: spec.expected, matched: false, result: null,
        error: describeError(error), elapsed: Math.round(performance.now() - start) };
    }
  };

  const results: Awaited<ReturnType<typeof run>>[] = [];
  for (let index = 0; index < fixtures.length; index += 2) {
    results.push(...await Promise.all(fixtures.slice(index, index + 2).map(run)));
  }
  const metric = (value: number | null | undefined, digits: number) => value?.toFixed(digits) ?? "—";
  console.table(results.map(({ id, expected, matched, result, elapsed }) => ({
    "Case ID": id,
    Expected: expected,
    Actual: result?.verdict ?? "ERROR",
    "Pass-2 zoom": result ? (result.zoomPassTriggered ? "Yes" : "No") : "—",
    "Area ratio": metric(result?.deterministicMath.areaRatio, 4),
    "WCAG contrast": metric(result?.deterministicMath.wcagContrastRatio, 2),
    "Offer match": metric(result?.jevSignals.paywall.paywallMatchesAdOffer.noul, 2),
    "Latency (ms)": elapsed,
    "Cost ($)": metric(result?.estimatedCostUsd, 7),
    Assertion: matched ? "PASS" : "FAIL",
  })));
  await writeFile(`${directory}/smoke-audit.json`, `${JSON.stringify(results, null, 2)}\n`);

  for (const { id, error, matched, result } of results) {
    if (!matched) console.error(`${id}: ${error ?? (result?.findings.map(({ code }) => code).join(", ") || "expected fixture assertion failed")}`);
  }
  console.log(`${results.filter(({ matched }) => matched).length}/${results.length} live cases passed`);
  if (results.some(({ matched }) => !matched)) process.exitCode = 1;
}

main().catch(error => {
  console.error(describeError(error));
  process.exitCode = 1;
});
