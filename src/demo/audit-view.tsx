"use client";

import { useEffect, useState } from "react";
import { RUBRICS, THRESHOLDS as T } from "../lib/policy";
import type { Box } from "../lib/image";
import type { AuditCase, AuditTrace } from "./types";
import type { Calibration, Routing } from "./calibration";
import { dollars, explainFinding, percent, verdictTone } from "./presentation";
import { Icon } from "./primitives";
import { loadPixelPreview, normalizedRect } from "./pixel-preview";

function Probability({ label, probability, displayValue }: { label: string; probability: number; displayValue?: string }) {
  return <div><div className="mb-1.5 flex justify-between gap-2 text-[13px]"><span>{label}</span><strong className="tabular-nums">{displayValue ?? percent(probability)}</strong></div>
    <div className="h-1.5 overflow-hidden rounded-full bg-[#e8edf7]" role="meter" aria-label={label} aria-valuetext={displayValue} aria-valuenow={Math.round(probability * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none" style={{ width: percent(probability, 2) }} />
    </div></div>;
}

function StagePanel({ step, title, detail, children }: { step: string; title: string; detail: string; children: React.ReactNode }) {
  return <article className="surface flex min-w-0 flex-col overflow-hidden">
    <header className="flex min-h-[82px] items-center gap-3 border-b border-line px-5 py-4">
      <span className="step-number" aria-hidden="true">{step}</span><div><h3 className="font-semibold tracking-tight">{title}</h3><p className="mt-0.5 text-xs text-muted">{detail}</p></div>
    </header>
    <div className="flex flex-1 flex-col gap-5 p-5">{children}</div>
  </article>;
}

function AdPanel({ trace, adCopy }: { trace: AuditTrace; adCopy: string }) {
  const { ad } = trace.jevSignals;
  const bucket = ad.duration.choice;
  const duration = bucket === "none" ? "No duration" : bucket === "other" ? "Other duration" : bucket.replace("_", " ");
  return <StagePanel step="01" title="Ad Promise" detail="Jev · Text primitives">
    <div><h4 className="detail-label">Ad copy</h4><blockquote className="mt-2 whitespace-pre-wrap break-words rounded-lg border border-[#dce6fa] bg-[#f3f7ff] px-4 py-3.5 text-sm leading-6">{adCopy}</blockquote></div>
    <div><h4 className="detail-label">Noul · Probability of yes</h4><div className="mt-3 space-y-3.5">
      <Probability label="Advertises a free trial" probability={ad.freeTrial.noul} />
      <Probability label="Free claim lacks conditions" probability={ad.unqualifiedFree.noul} />
      <Probability label="Names a trial duration" probability={ad.durationMentioned.noul} />
    </div></div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4"><h4 className="detail-label">Choice · Trial length</h4><span className="pill blue">{duration} <span className="opacity-75">{percent(ad.duration.probabilities[bucket])}</span></span></div>
    <div className="border-t border-line pt-4"><Probability label="Score · Claim aggressiveness" probability={ad.aggressiveness.score / (RUBRICS.aggressiveness.length - 1)} displayValue={`${ad.aggressiveness.score.toFixed(2)} / ${RUBRICS.aggressiveness.length - 1}`} />
      <p className="mt-2 text-xs text-muted">Plain terms to forceful urgency</p></div>
  </StagePanel>;
}

function Overlay({ box, color, dashed }: { box: Box | null; color: string; dashed?: boolean }) {
  if (!box || box.right <= box.left || box.bottom <= box.top) return null;
  return <rect x={box.left * 100} y={box.top * 100} width={(box.right - box.left) * 100} height={(box.bottom - box.top) * 100}
    stroke={color} fill={dashed ? "none" : color} fillOpacity={0.075} strokeWidth="1.7" strokeDasharray={dashed ? "5 3" : undefined} vectorEffect="non-scaling-stroke" />;
}

function PaywallPanel({ trace, imageSrc }: { trace: AuditTrace; imageSrc: string }) {
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof loadPixelPreview>> | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [imageError, setImageError] = useState(false);
  useEffect(() => {
    let mounted = true;
    loadPixelPreview(imageSrc, trace).then(value => { if (mounted) setPreview(value); }).catch(() => undefined);
    return () => { mounted = false; };
  }, [imageSrc, trace]);
  const { paywall } = trace.jevSignals;
  const math = trace.deterministicMath;
  const showZoom = zoomed && !!preview?.zoom;
  const ink = normalizedRect(math.finalDisclosureInk?.inkBounds ?? null, math.imageWidth, math.imageHeight);
  const measuredInk = math.finalDisclosureInk;
  const rgb = (color: readonly number[]) => `#${color.map(channel => channel.toString(16).padStart(2, "0")).join("")}`;
  const swatches = measuredInk?.foregroundRgb && measuredInk.backgroundRgb ? {
    foreground: rgb(measuredInk.foregroundRgb), background: rgb(measuredInk.backgroundRgb),
  } : preview?.swatches;
  const inkFraction = math.inkHeightFraction ?? (math.inkHeightPx === null ? null : math.inkHeightPx / math.imageHeight);
  return <StagePanel step="02" title="Paywall Reality" detail="Jev Box · Deterministic pixel math">
    <div className="screenshot-stage">
      {imageError ? <div className="p-6 text-sm text-muted">Screenshot preview unavailable.</div> : <div className="relative max-w-full" style={{ width: showZoom ? "93%" : `min(100%, ${Math.round(295 * math.imageWidth / math.imageHeight)}px)` }}>
        <img suppressHydrationWarning src={showZoom ? preview!.zoom! : imageSrc} alt={showZoom ? "Zoomed renewal disclosure" : "Subscription paywall screenshot"} className="block h-auto w-full rounded-sm" onError={() => setImageError(true)} />
        {!showZoom && <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-label="Paywall evidence boxes" role="img">
          <Overlay box={math.ctaPixels ? paywall.cta.box : null} color="#11805e" />
          <Overlay box={trace.zoomPassTriggered && math.disclosurePixels ? paywall.disclosure.box : null} color="#c27808" dashed />
          <Overlay box={math.finalDisclosureBox} color="#d44754" />
          <Overlay box={ink} color="#295bdf" />
        </svg>}
      </div>}
    </div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[11px] text-muted">
      {math.ctaPixels && <span className="legend-item"><span className="legend-box cta" />CTA {percent(paywall.ctaPresent.noul)}</span>}
      {trace.zoomPassTriggered && <span className="legend-item"><span className="legend-box coarse" />Pass 1</span>}
      {math.finalDisclosureBox && <span className="legend-item"><span className="legend-box disclosure" />Disclosure {percent(paywall.disclosurePresent.noul)}</span>}
      {ink && <span className="legend-item"><span className="legend-box ink" />Tight ink</span>}
      {trace.zoomPassTriggered && <button type="button" className="link-button ml-auto" aria-pressed={showZoom} disabled={!preview?.zoom} onClick={() => setZoomed(!showZoom)}>{showZoom ? "Full screenshot" : "Preview zoom"}</button>}
    </div>
    <dl className="grid grid-cols-2 overflow-hidden rounded-lg border border-line">
      {[
        ["Raw box ratio", math.rawBoxAreaRatio === null ? "—" : math.rawBoxAreaRatio.toFixed(3)],
        ["Tight ink ratio", math.tightInkAreaRatio === null ? "—" : math.tightInkAreaRatio.toFixed(3)],
        ["Ink height", math.inkHeightPx === null ? "—" : `${math.inkHeightPx} px · ${percent(inkFraction, 1)}`],
        ["WCAG contrast", math.wcagContrastRatio === null ? "—" : `${math.wcagContrastRatio.toFixed(2)}:1`],
      ].map(([label, value], index) => <div key={label} className={`px-3 py-2.5 ${index % 2 ? "border-l border-line" : ""} ${index > 1 ? "border-t border-line" : ""}`}><dt className="text-[11px] text-muted">{label}</dt><dd className="mt-0.5 text-base font-semibold tabular-nums">{value}</dd></div>)}
    </dl>
    {swatches && <div className="-mt-1 flex flex-wrap gap-3 text-[11px] text-muted" aria-label="Sampled screenshot colors">
      {(["foreground", "background"] as const).map(label => <span className="flex items-center gap-1.5" key={label}><span className="size-3 rounded-sm border border-line" style={{ backgroundColor: swatches[label] }} />{label === "foreground" ? "Ink" : "Background"} <code>{swatches[label].toUpperCase()}</code></span>)}
    </div>}
    {paywall.purchaseTriggerCta && <div className="space-y-3 border-t border-line pt-4"><h4 className="detail-label">Noul · Checkout signals</h4>
      <Probability label="Button starts checkout" probability={paywall.purchaseTriggerCta.noul} />
      <Probability label="Full billed price is prominent" probability={paywall.fullBilledPriceProminent.noul} />
      <Probability label="Disclosure is clipped" probability={paywall.disclosureClipped.noul} />
      {paywall.paywallMatchesAdOffer && <Probability label="Paywall matches ad offer" probability={paywall.paywallMatchesAdOffer.noul} />}
    </div>}
  </StagePanel>;
}

function EntitlementPanel({ entry, trace, routing }: { entry: AuditCase; trace: AuditTrace; routing: Routing }) {
  const checks = trace.deterministicMath.billingChecks;
  const { billing } = entry;
  const { findings, verdict } = routing;
  const match = trace.jevSignals.entitlement.featuresMatch.noul;
  const paidIntroCents = checks.advertisedIntroChargeCents ?? null;
  const freeTrial = trace.jevSignals.ad.freeTrial.noul >= T.noulYes;
  const renewalFailed = findings.some(({ code, verdict }) => verdict === "BLOCK" && (code.startsWith("renewal_") || code.startsWith("paywall_renewal_")));
  const comparisons = [
    { label: "Trial length", promised: paidIntroCents !== null ? "Paid introductory period" : checks.advertisedTrialDays === null ? "Unspecified" : `${checks.advertisedTrialDays} days`, actual: `${billing.trialDays} days`, pass: paidIntroCents !== null ? billing.trialDays === 0 : checks.advertisedTrialDays === null ? null : !checks.durationMismatch },
    { label: "Upfront charge", promised: paidIntroCents !== null ? dollars(paidIntroCents / 100) : freeTrial ? "$0.00" : "Unverified", actual: dollars(billing.upfrontChargeCents / 100), pass: paidIntroCents !== null ? billing.upfrontChargeCents === paidIntroCents : freeTrial ? !checks.chargedForFreeTrial : null },
    { label: "Auto-renews", promised: "Disclosed terms", actual: billing.autoRenews ? "Yes" : "No", pass: renewalFailed ? false : billing.autoRenews && !mathHasRenewalEvidence(trace) ? null : true },
    { label: "Unlocked features", promised: "Features named in the ad", actual: billing.unlockedFeatures.join(", ") || "None", pass: match >= T.featuresMatchReviewBelow ? true : match < T.featuresMatchBlockBelow ? false : null },
  ];
  return <StagePanel step="03" title="Customer Entitlement" detail="Billing assertions · Jev semantic gate">
    <div className="overflow-hidden rounded-lg border border-line"><table className="billing-table w-full table-fixed text-left">
      <thead><tr><th>Ad promised</th><th>Billing record</th><th className="w-9"><span className="sr-only">Check</span></th></tr></thead>
      <tbody>{comparisons.map(({ label, promised, actual, pass }) => <tr key={label}>
        <td><span className="block font-semibold">{label}</span><span className="text-muted">{promised}</span></td><td>{actual}</td>
        <td><span className={`check-mark ${pass === true ? "good" : pass === false ? "danger" : "neutral"}`} aria-label={pass === true ? "Pass" : pass === false ? "Fail" : "Uncertain"} title={pass === true ? "Pass" : pass === false ? "Fail" : "Uncertain"}>{pass === null ? "–" : <Icon name={pass ? "check" : "close"} className="size-3" />}</span></td>
      </tr>)}</tbody>
    </table></div>
    <Probability label="Jev feature match" probability={match} />
    <div className={`verdict-panel ${verdictTone[verdict]}`}><div className="mb-2 flex items-center gap-2"><Icon name={verdict === "APPROVE" ? "shield" : "warning"} className="size-5" /><strong className="text-[15px] tracking-wide">{verdict}</strong></div>
      {findings.length ? <ul className="space-y-1.5 text-[13px] leading-5">{findings.map(({ code }) => <li key={code}>{explainFinding(code)}</li>)}</ul> : <p className="text-[13px] leading-5">The trial promise, visible renewal terms, and customer access align within policy.</p>}
    </div>
  </StagePanel>;
}

const mathHasRenewalEvidence = ({ deterministicMath }: AuditTrace) => !!deterministicMath.finalDisclosureBox;
const stages = { ad: "Ad promise", paywall: "Paywall", paywallZoom: "Pass-2 zoom", entitlement: "Entitlement" } as const;

function Inspector({ trace, routing, policy }: { trace: AuditTrace; routing: Routing; policy: Calibration }) {
  const { calls, ...signals } = trace.jevSignals;
  return <details className="surface inspector overflow-hidden">
    <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4.5"><Icon name="code" className="size-5 text-accent" /><span className="flex-1 font-semibold">System One (Jev) vs. Deterministic Code</span><span className="hidden text-xs text-muted sm:inline">Inspect audit trace</span><Icon name="chevron" className="inspector-chevron size-4 text-muted" /></summary>
    <div className="grid border-t border-line lg:grid-cols-2 lg:divide-x lg:divide-line">
      <section className="min-w-0 p-5"><h4 className="mb-3 font-semibold">System One (Jev)</h4>
        <div className="mb-4 overflow-x-auto"><table className="trace-table w-full text-left text-xs"><thead><tr><th>Stage</th><th>Request ID</th><th>Time</th><th>Input</th></tr></thead>
          <tbody>{calls.map(call => <tr key={call.stage}><td>{stages[call.stage]}</td><td><code title={call.requestId ?? undefined}>{call.requestId ?? "—"}</code></td><td>{call.latencyMs} ms</td><td>{call.inputTokens.toLocaleString("en-US")}</td></tr>)}</tbody></table></div>
        <pre className="trace-json">{JSON.stringify({ model: calls[0]?.model, ...signals }, null, 2)}</pre></section>
      <section className="min-w-0 border-t border-line p-5 lg:border-t-0"><h4 className="mb-3 font-semibold">Deterministic Code</h4>
        <p className="mb-4 text-sm leading-6 text-muted">WCAG contrast uses (lighter luminance + 0.05) ÷ (darker luminance + 0.05). Blocking findings take priority over human review.</p>
        <pre className="trace-json">{JSON.stringify({ policy, verdict: routing.verdict, triggeredRules: routing.findings,
          zoomReasons: trace.zoomReasons, ...trace.deterministicMath }, null, 2)}</pre></section>
    </div>
  </details>;
}

export function AuditView({ entry, routing, policy }: { entry: AuditCase & { trace: AuditTrace }; routing: Routing; policy: Calibration }) {
  return <div className="space-y-4">
    <div className="grid items-stretch gap-4 lg:grid-cols-[1fr_1.07fr_1fr]">
      <AdPanel trace={entry.trace} adCopy={entry.adCopy} /><PaywallPanel key={`${entry.id}:${entry.imageSrc}`} trace={entry.trace} imageSrc={entry.imageSrc} />
      <EntitlementPanel entry={entry} trace={entry.trace} routing={routing} />
    </div>
    <Inspector trace={entry.trace} routing={routing} policy={policy} />
  </div>;
}
