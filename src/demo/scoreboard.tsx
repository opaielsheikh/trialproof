import type { BenchmarkSnapshot } from "./types";
import { dollars, percent } from "./presentation";
import { Icon } from "./primitives";

const ms = (value: number | null) => value === null ? "—" : `${Math.round(value).toLocaleString("en-US")} ms`;
const faster = (jev: number | null, vlm: number | null, word: "faster" | "cheaper") => {
  if (jev === null || vlm === null || jev <= 0 || vlm <= 0 || vlm <= jev) return null;
  return `${(vlm / jev).toFixed(1)}× ${word}`;
};

export function Scoreboard({ snapshot }: { snapshot: BenchmarkSnapshot }) {
  const { before, after } = snapshot.beforeAfter;
  const { jev, vlmBaseline, realAppStore } = snapshot;
  const latencyDelta = faster(jev.medianLatencyMs, vlmBaseline?.metrics.medianLatencyMs ?? null, "faster");
  const costDelta = faster(jev.costPer100kUsd, vlmBaseline?.metrics.costPer100kUsd ?? null, "cheaper");
  const cards = [
    { icon: "target", label: "Accuracy progression", value: <>{before ? `${before.correct}/${before.total}` : "—"}<Icon name="arrow" className="mx-1.5 inline size-5 text-accent" />{after.correct}/{after.total}</>, note: jev.responses < after.total ? `Pass-1 coarse → Pass-2 calibrated · ${jev.responses}/${after.total} measured` : "Pass-1 coarse → Pass-2 calibrated" },
    { icon: "clock", label: "Median latency", value: ms(jev.medianLatencyMs), note: "End-to-end Jev audit" },
    { icon: "coins", label: "Cost per 100k audits", value: dollars(jev.costPer100kUsd), note: "Calculated from metered input tokens" },
    { icon: "scan", label: "Schema failure rate", value: percent(jev.schemaErrorRate, 2), note: "Native Noul, Choice, Score and Box" },
  ] as const;
  return <section aria-label="Executive scoreboard" className="space-y-3">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map(({ icon, label, value, note }, index) => <article key={label} className={`surface metric-card ${index === 0 ? "metric-accent" : ""}`}>
        <div className="flex items-center justify-between gap-2"><h2 className="text-[13px] font-semibold text-muted">{label}</h2><Icon name={icon} className="size-[17px] shrink-0 text-accent" /></div>
        <p className="metric-value">{value}</p><p className="text-xs leading-snug text-muted">{note}</p>
      </article>)}
    </div>
    {vlmBaseline && <div className="surface overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-3.5">
        <h2 className="font-semibold">Jev vs. Frontier VLM <span className="ml-1 font-mono text-xs font-normal text-muted">{vlmBaseline.model}</span></h2>
        {vlmBaseline.metrics.responses === 0 ? <span className="pill neutral">OpenRouter unavailable</span> :
          vlmBaseline.source === "recorded-live" && <span className="pill neutral">Recorded VLM results{vlmBaseline.metrics.responses < vlmBaseline.metrics.accuracy.total ? ` · ${vlmBaseline.metrics.responses}/${vlmBaseline.metrics.accuracy.total} measured` : ""}</span>}
      </div>
      <div className="overflow-x-auto"><table className="comparison-table w-full min-w-[620px] text-left text-sm">
        <thead><tr><th>Engine</th><th>Accuracy</th><th>Median latency</th><th>Cost per 100k</th><th>Schema errors</th></tr></thead>
        <tbody>
          <tr><th><span className="comparison-engine"><span className="system-dot" />Jev</span></th><td>{jev.responses ? `${jev.accuracy.correct}/${jev.accuracy.total}` : "—"}</td>
            <td>{ms(jev.medianLatencyMs)} {latencyDelta && <span className="comparison-delta">{latencyDelta}</span>}</td>
            <td>{dollars(jev.costPer100kUsd)} {costDelta && <span className="comparison-delta">{costDelta}</span>}</td><td>{jev.responses ? `${jev.schemaErrors}/${jev.responses}` : "—"}</td></tr>
          <tr><th><span className="comparison-engine"><span className="system-dot vlm-dot" />Frontier VLM</span></th>
            <td>{vlmBaseline.metrics.responses ? `${vlmBaseline.metrics.accuracy.correct}/${vlmBaseline.metrics.accuracy.total}` : "—"}</td>
            <td>{ms(vlmBaseline.metrics.medianLatencyMs)}</td><td>{dollars(vlmBaseline.metrics.costPer100kUsd)}</td>
            <td>{vlmBaseline.metrics.responses ? `${vlmBaseline.metrics.schemaErrors}/${vlmBaseline.metrics.responses}` : "—"}</td></tr>
        </tbody>
      </table></div>
    </div>}
    {!!realAppStore?.labeled && <div className="surface flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
      <h2 className="text-[13px] font-semibold">Real App Store Accuracy</h2>
      <p className="flex items-baseline gap-2 text-xs text-muted"><strong className="text-sm tabular-nums text-ink">
        {realAppStore.accuracy.total ? `${realAppStore.accuracy.correct}/${realAppStore.accuracy.total}` : "—"}
      </strong>{realAppStore.accuracy.total}/{realAppStore.labeled} labeled screenshots audited</p>
    </div>}
  </section>;
}
