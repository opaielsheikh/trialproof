"use client";

import { useMemo, useState } from "react";
import { AuditView } from "./audit-view";
import { replayDisclosurePolicy, TUNED_POLICY, type Calibration } from "./calibration";
import { LiveUpload } from "./live-upload";
import { percent } from "./presentation";
import { EmptyState, Icon, VerdictBadge } from "./primitives";
import { Scoreboard } from "./scoreboard";
import { GROUPS, type AuditCase, type BenchmarkSnapshot } from "./types";

const controls = [
  { key: "contrast", label: "Min WCAG Contrast", min: 2, max: 7, step: 0.1, format: (value: number) => `${value.toFixed(1)}:1` },
  { key: "inkRatio", label: "Min Tight-Ink Area Ratio", min: 0.05, max: 0.60, step: 0.01, format: (value: number) => value.toFixed(2) },
  { key: "disclosure", label: "Disclosure Present Noul Threshold", min: 0.40, max: 0.90, step: 0.01, format: (value: number) => percent(value) },
] as const;

function Explorer({ cases }: { cases: AuditCase[] }) {
  const [policy, setPolicy] = useState<Calibration>(TUNED_POLICY);
  const [selectedId, setSelectedId] = useState(cases[0]?.id ?? "");
  const runs = useMemo(() => cases.map(entry => ({ entry, routing: entry.trace ? replayDisclosurePolicy(entry.trace, policy) : null })), [cases, policy]);
  const runnable = runs.filter(({ routing }) => routing !== null);
  const labelled = runnable.filter(({ entry }) => entry.expectedVerdict !== null);
  const active = runs.find(({ entry }) => entry.id === selectedId) ?? runs[0];
  const activeIndex = runs.indexOf(active);
  const rate = (verdict: string) => runnable.length ? runnable.filter(({ routing }) => routing?.verdict === verdict).length / runnable.length : null;
  const accuracy = labelled.length ? labelled.filter(({ entry, routing }) => routing?.verdict === entry.expectedVerdict).length / labelled.length : null;
  const tuned = controls.every(({ key }) => policy[key] === TUNED_POLICY[key]);
  const move = (offset: number) => { const next = runs[activeIndex + offset]; if (next) setSelectedId(next.entry.id); };

  return <div className="space-y-4">
    <section className="surface overflow-hidden" aria-labelledby="policy-title">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div className="flex items-center gap-3"><span className="feature-icon"><Icon name="sliders" className="size-5" /></span><div><h2 id="policy-title" className="font-semibold">Policy calibration</h2><p className="mt-0.5 text-xs text-muted">Changing risk appetite updates a float in code—zero prompt rewrites.</p></div></div>
        <button type="button" className="button-secondary text-xs" onClick={() => setPolicy(TUNED_POLICY)}><Icon name="reset" className="size-3.5" />Reset to Tuned Policy</button>
      </div>
      <div className="grid gap-5 px-5 py-4.5 sm:grid-cols-3 sm:gap-6">{controls.map(({ key, label, min, max, step, format }) => <label key={key} className="flex min-w-0 flex-col gap-2.5">
        <span className="flex items-start justify-between gap-2 text-xs font-semibold"><span>{label}</span><output className="pill blue tabular-nums">{format(policy[key])}</output></span>
        <input aria-label={label} aria-valuetext={format(policy[key])} className="slider" type="range" min={min} max={max} step={step} value={policy[key]}
          style={{ "--fill": `${(policy[key] - min) / (max - min) * 100}%` } as React.CSSProperties} onChange={event => setPolicy({ ...policy, [key]: Number(event.target.value) })} />
      </label>)}</div>
      <dl className="grid grid-cols-2 gap-y-3 border-t border-line bg-[#f7f9fd] px-5 py-3.5 sm:grid-cols-4" aria-live="polite">
        {[
          ["Auto-Approve %", rate("APPROVE"), "text-good"], ["Auto-Block %", rate("BLOCK"), "text-danger"],
          ["Human Escalation Queue %", rate("ESCALATE_HUMAN"), "text-warn"], ["Exact Match Accuracy", accuracy, "text-accent"],
        ].map(([label, value, color]) => <div key={label} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"><dt className="text-xs text-muted">{label}</dt><dd className={`text-sm font-bold tabular-nums ${color}`}>{percent(value as number | null, 1)}</dd></div>)}
      </dl>
    </section>
    {active ? <>
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div><h2 className="text-[19px] font-semibold tracking-tight">Visual audit</h2><p className="mt-0.5 text-xs text-muted">{cases.length} cases · {runnable.length} with evidence · {tuned ? "Tuned policy" : "Simulated policy"}</p></div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <label className="flex min-w-0 items-center gap-2"><span className="sr-only">Benchmark case</span>
            <span className="select-wrap"><select aria-label="Benchmark case" value={active.entry.id} onChange={event => setSelectedId(event.target.value)}>
              {GROUPS.map(group => { const members = runs.filter(({ entry }) => entry.group === group); return members.length > 0 && <optgroup key={group} label={group}>{members.map(({ entry, routing }) => <option value={entry.id} key={entry.id}>{entry.title} · {routing?.verdict.replaceAll("_", " ") ?? "Unavailable"}{entry.trace?.zoomPassTriggered ? " · Pass-2 Zoom" : ""}</option>)}</optgroup>; })}
            </select><Icon name="chevron" className="pointer-events-none absolute right-3 size-4 text-muted" /></span></label>
          <button type="button" className="icon-button" onClick={() => move(-1)} disabled={activeIndex === 0} aria-label="Previous case"><Icon name="previous" className="size-4" /></button>
          <button type="button" className="icon-button" onClick={() => move(1)} disabled={activeIndex === runs.length - 1} aria-label="Next case"><Icon name="next" className="size-4" /></button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs" aria-label="Selected case status"><span className="pill neutral">{active.entry.group}</span><VerdictBadge verdict={active.routing?.verdict} />
        {active.entry.trace?.zoomPassTriggered && <span className="pill blue"><Icon name="scan" className="size-3.5" />Pass-2 Zoom</span>}
        {active.entry.assumedBilling && <span className="pill warn">Assumed ad and billing</span>}
        {active.entry.expectedVerdict && <span className="text-muted">Expected {active.entry.expectedVerdict}</span>}
      </div>
      {active.entry.trace && active.routing ? <AuditView entry={{ ...active.entry, trace: active.entry.trace }} routing={active.routing} policy={policy} /> :
        <div className="surface grid gap-5 p-5 sm:grid-cols-[150px_1fr]"><img className="max-h-64 max-w-full rounded-lg border border-line object-contain" src={active.entry.imageSrc} alt="Paywall sample" /><div className="self-center"><h3 className="font-semibold">Audit evidence unavailable</h3><p className="mt-1 text-sm text-muted">{active.entry.error?.message ?? "This case has no benchmark trace yet."}</p><p className="mt-3 text-sm">{active.entry.adCopy}</p></div></div>}
    </> : <EmptyState title="No benchmark cases">Run the exporter to populate this workspace.</EmptyState>}
  </div>;
}

export function Workspace({ snapshot }: { snapshot: BenchmarkSnapshot }) {
  const [tab, setTab] = useState<"benchmark" | "live">("benchmark");
  const recorded = snapshot.cases.filter(entry => entry.source === "recorded-live").length;
  const fresh = snapshot.cases.filter(entry => entry.source === "live").length;
  const unavailable = snapshot.cases.filter(entry => !entry.trace).length;
  const status = recorded ? fresh ? "Mixed snapshot" : "Recorded live snapshot" : fresh ? "Live benchmark snapshot" : "Benchmark unavailable";
  return <>
    <header className="border-b border-line bg-white">
      <div className="workspace-width topbar flex flex-wrap items-center gap-x-8 gap-y-0">
        <div className="flex items-center gap-2.5 py-3"><span className="brand-icon"><Icon name="shield" className="size-5" /></span><span className="text-xl font-bold tracking-[-0.06em]">TrialProof</span></div>
        <nav className="order-3 flex w-full flex-1 items-stretch gap-6 sm:order-none sm:w-auto" aria-label="Workspace views">
          <button type="button" className="nav-button" aria-current={tab === "benchmark" ? "page" : undefined} onClick={() => setTab("benchmark")}><Icon name="chart" className="size-4" />Benchmark Explorer</button>
          <button type="button" className="nav-button" aria-current={tab === "live" ? "page" : undefined} onClick={() => setTab("live")}><Icon name="upload" className="size-4" />Live Upload Test</button>
        </nav>
        <span className="ml-auto flex items-center gap-1.5 rounded-md border border-line bg-[#f7f9fc] px-2.5 py-1.5 font-mono text-[11px] font-medium text-muted"><span className="status-dot text-accent" />{snapshot.model}</span>
      </div>
    </header>
    <main className="workspace-width space-y-5 pb-12 pt-6 sm:pt-8">
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[clamp(1.9rem,4vw,2.7rem)] leading-[1.07] font-bold tracking-[-0.055em]">Subscription trial audits</h1><p className="mt-2 text-sm leading-6 text-muted sm:text-[15px]">Verify the trial promise, the paywall disclosure, and what the customer actually gets.</p></div>
        <span className={`pill ${fresh && !unavailable ? "good" : "neutral"}`} title={unavailable ? `${unavailable} cases could not reach verification.` : undefined}><span className="status-dot" />{status}</span>
      </section>
      <Scoreboard snapshot={snapshot} />
      <section hidden={tab !== "benchmark"}><Explorer cases={snapshot.cases} /></section>
      <section hidden={tab !== "live"}><LiveUpload cases={snapshot.cases} /></section>
    </main>
  </>;
}
