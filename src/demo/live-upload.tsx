"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { parseBilling } from "../lib/billing";
import { AuditView } from "./audit-view";
import { TUNED_POLICY } from "./calibration";
import { normalizedUpload } from "./pixel-preview";
import { EmptyState, Icon } from "./primitives";
import { isVerdict, type AuditCase, type AuditTrace } from "./types";

const presets = [
  { id: "calm", sampleId: "real:calm-paywall-6.webp", label: "Calm 7-Day Trial", imageSrc: "/real-samples/calm-paywall-6.webp" },
  { id: "headspace", sampleId: "real:headspace-sleep-meditation-paywall-6.webp", label: "Headspace 14-Day Trial", imageSrc: "/real-samples/headspace-sleep-meditation-paywall-6.webp" },
  { id: "mismatch", sampleId: "clean-7-day", label: "Bait & Switch Mismatch", imageSrc: "/real-samples/calm-paywall-6.webp" },
  { id: "immediate-charge", sampleId: "clean-7-day", label: "Sneaky Immediate Charge", imageSrc: "/fixtures/clean-7-day.png" },
] as const;
type Preset = typeof presets[number];
type ReadyCase = AuditCase & { trace: AuditTrace };
const MAX_FILE_BYTES = 16 * 1024 * 1024;

function isAuditTrace(value: unknown): value is AuditTrace {
  if (!value || typeof value !== "object") return false;
  const trace = value as Partial<AuditTrace>;
  return isVerdict(trace.verdict) && Array.isArray(trace.findings) && Array.isArray(trace.jevSignals?.calls) &&
    !!trace.jevSignals.ad && !!trace.jevSignals.paywall && !!trace.jevSignals.entitlement && !!trace.deterministicMath;
}

export function LiveUpload({ cases }: { cases: AuditCase[] }) {
  const [file, setFile] = useState<File | null>(null);
  const [preset, setPreset] = useState<Preset | null>(null);
  const [adCopy, setAdCopy] = useState("");
  const [billingText, setBillingText] = useState(JSON.stringify({ trialDays: 3, upfrontChargeCents: 0, autoRenews: true, cancelMethod: "Account settings", unlockedFeatures: [] }, null, 2));
  const [result, setResult] = useState<ReadyCase | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => { pending.current?.abort(); }, []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.imageSrc); }, [result]);

  function selectFile(next: File | undefined) {
    if (!next || busy) return;
    if (!/\.(png|jpe?g|webp)$/i.test(next.name) && !["image/png", "image/jpeg", "image/webp"].includes(next.type)) {
      setError("Choose a PNG, JPEG, or WebP screenshot.");
      return;
    }
    if (!next.size || next.size > MAX_FILE_BYTES) { setError("Choose a non-empty image up to 16 MB."); return; }
    setError(null);
    setFile(next);
    setPreset(null);
  }

  function usePreset(choice: Preset, entry: AuditCase) {
    setError(null);
    setResult(null);
    setPreset(choice);
    setAdCopy(entry.adCopy);
    setBillingText(JSON.stringify(choice.id === "immediate-charge" ? {
      ...entry.billing, trialDays: 0, upfrontChargeCents: 6999,
    } : entry.billing, null, 2));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    setError(null);
    if (!file && !preset) { setError("Add a screenshot or select a preset."); return; }
    if (!adCopy.trim()) { setError("Enter the ad copy to audit."); return; }
    let billing;
    try { billing = parseBilling(JSON.parse(billingText)); }
    catch { setError("Enter valid billing JSON with trial days, upfront charge, auto-renewal, cancellation method, and unlocked features."); return; }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      let selected = file;
      if (!selected && preset) {
        const image = await fetch(preset.imageSrc, { signal: controller.signal });
        if (!image.ok) throw new Error("This preset screenshot could not be loaded.");
        const blob = await image.blob();
        selected = new File([blob], preset.imageSrc.split("/").at(-1)!, { type: blob.type });
      }
      if (!selected) throw new Error("Choose a screenshot to continue.");
      let image = selected;
      if (selected.type !== "image/webp" && !/\.webp$/i.test(selected.name)) {
        try { image = await normalizedUpload(selected); }
        catch { throw new Error("This screenshot could not be decoded. Choose a valid PNG, JPEG, or WebP."); }
      }
      const form = new FormData();
      form.set("paywall", image);
      form.set("adCopy", adCopy.trim());
      form.set("billing", JSON.stringify(billing));
      const response = await fetch("/api/verify", {
        method: "POST", body: form, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45_000)]),
      });
      const value: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const detail = value && typeof value === "object" && "error" in value && typeof value.error === "string" ? value.error : "The verification service is unavailable.";
        throw new Error(response.status === 502 ? "The verification service could not reach Jev. Try again shortly." : detail);
      }
      if (!isAuditTrace(value)) throw new Error("The verification service returned an unexpected response. Try again.");
      const { previewPngBase64, ...trace } = value as AuditTrace & { previewPngBase64?: string };
      const preview = typeof previewPngBase64 === "string" ?
        new Blob([Uint8Array.from(atob(previewPngBase64), character => character.charCodeAt(0))], { type: "image/png" }) : image;
      setResult({ id: "live-upload", title: image.name, group: "Real App Store", imageSrc: URL.createObjectURL(preview),
        adCopy: adCopy.trim(), billing, assumedBilling: false, expectedVerdict: null, trace, source: "live", error: null });
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error && error.name === "TimeoutError" ? "The audit timed out. Try again." :
        error instanceof Error ? error.message : "Unable to finish this audit.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      pending.current = null;
    }
  }

  return <div className="space-y-4">
    <section className="surface p-5 sm:p-6" aria-labelledby="live-title">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><h2 id="live-title" className="text-[19px] font-semibold tracking-tight">Live Upload Test</h2><p className="mt-1 text-sm text-muted">Audit a paywall and its billing record with Jev.</p></div><span className="pill blue"><span className="status-dot" />Live API</span></div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="flex flex-wrap gap-2" aria-label="Quick presets">{presets.map(choice => {
          const entry = cases.find(item => item.id === choice.sampleId);
          return <button type="button" className={`button-secondary text-xs ${preset?.id === choice.id ? "selected-button" : ""}`} disabled={busy || !entry} key={choice.id} onClick={() => entry && usePreset(choice, entry)}>{choice.label}</button>;
        })}</div>
        <div className="grid gap-4 lg:grid-cols-[0.85fr_1fr_1.2fr]">
          <div className="flex flex-col gap-1.5"><span className="field-label">Paywall screenshot</span>
            <button type="button" aria-label="Select paywall screenshot" onClick={() => inputRef.current?.click()} disabled={busy}
              className={`drop-zone ${dragging ? "dragging" : ""} ${file || preset ? "has-file" : ""}`}
              onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)}
              onDrop={event => { event.preventDefault(); setDragging(false); selectFile(event.dataTransfer.files[0]); }}>
              <Icon name={file || preset ? "image" : "upload"} className="size-6 text-accent" />
              <span className="max-w-full break-all font-semibold">{file?.name ?? (preset ? preset.imageSrc.split("/").at(-1) : "Drop a screenshot or browse")}</span>
              <span className="text-xs text-muted">PNG, JPEG or WebP · Up to 16 MB</span>
            </button>
            <input ref={inputRef} type="file" aria-label="Paywall screenshot file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} onChange={event => selectFile(event.target.files?.[0])} />
          </div>
          <label className="flex min-w-0 flex-col gap-1.5"><span className="field-label">Ad copy</span><textarea value={adCopy} onChange={event => setAdCopy(event.target.value)} maxLength={4000} placeholder="Start your 3-day free trial…" className="text-field" disabled={busy} /></label>
          <label className="flex min-w-0 flex-col gap-1.5"><span className="field-label">Billing JSON</span><textarea value={billingText} onChange={event => setBillingText(event.target.value)} aria-label="Billing JSON" className="text-field font-mono text-xs" spellCheck={false} disabled={busy} /></label>
        </div>
        {error && <p role="alert" className="verdict-panel danger flex items-center gap-2 text-sm"><Icon name="warning" className="size-4 shrink-0" />{error}</p>}
        <div className="flex flex-wrap items-center gap-3"><button className="button-primary" type="submit" disabled={busy}><Icon name={busy ? "clock" : "bolt"} className="size-4" />{busy ? "Running audit…" : "Run Live Audit"}</button>{busy && <span role="status" className="text-xs text-muted">Checking ad, screenshot, and billing evidence.</span>}</div>
      </form>
    </section>
    {result ? <AuditView entry={result} routing={result.trace} policy={TUNED_POLICY} /> : <EmptyState title="Your audit will appear here">Select a preset or submit your own funnel to inspect the evidence.</EmptyState>}
  </div>;
}
