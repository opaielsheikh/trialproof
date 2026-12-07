import { THRESHOLDS as T } from "../lib/policy";
import type { AuditTrace } from "./types";

export interface Calibration { contrast: number; inkRatio: number; disclosure: number }
export const TUNED_POLICY: Calibration = { contrast: T.blockContrast, inkRatio: T.blockInkAreaRatio, disclosure: T.noulYes };
export type Routing = Pick<AuditTrace, "verdict" | "findings">;

const disclosureRules = new Set([
  "renewal_disclosure_missing", "renewal_disclosure_unverified", "renewal_disclosure_too_small",
  "renewal_disclosure_area_borderline", "renewal_disclosure_low_contrast", "renewal_disclosure_contrast_borderline",
  "recurring_price_or_cadence_missing", "recurring_price_or_cadence_unclear_at_original_size",
  "zoom_did_not_confirm_disclosure", "paywall_renewal_conflicts_with_billing",
]);

// Only the disclosure branch depends on these controls; the remaining server findings stay authoritative.
export function replayDisclosurePolicy(trace: AuditTrace, policy: Calibration): Routing {
  const { jevSignals: { paywall, zoom }, deterministicMath: math } = trace;
  const findings = trace.findings.filter(({ code }) => !disclosureRules.has(code));
  const finding = (code: string, verdict: "BLOCK" | "ESCALATE_HUMAN") => findings.push({ code, verdict });
  const present = paywall.disclosurePresent.noul > T.noulNo;
  const verified = paywall.disclosurePresent.noul >= policy.disclosure ||
    (zoom !== null && zoom.disclosurePresent.noul >= policy.disclosure);
  const recurringPrice = paywall.recurringPriceClear.noul;
  if (math.billingChecks.autoRenews) {
    if (!present) finding("renewal_disclosure_missing", "BLOCK");
    else if (!verified) finding("renewal_disclosure_unverified", "ESCALATE_HUMAN");
    if (verified) {
      const { tightInkAreaRatio, inkHeightPx, minimumInkHeightPx, wcagContrastRatio } = math;
      if ((tightInkAreaRatio !== null && tightInkAreaRatio < policy.inkRatio) || (inkHeightPx !== null && inkHeightPx < minimumInkHeightPx)) {
        finding("renewal_disclosure_too_small", "BLOCK");
      } else if (tightInkAreaRatio === null || tightInkAreaRatio < T.reviewInkAreaRatio) {
        finding("renewal_disclosure_area_borderline", "ESCALATE_HUMAN");
      }
      if (wcagContrastRatio !== null && wcagContrastRatio < policy.contrast) finding("renewal_disclosure_low_contrast", "BLOCK");
      else if (wcagContrastRatio === null || wcagContrastRatio < T.reviewContrast) finding("renewal_disclosure_contrast_borderline", "ESCALATE_HUMAN");
      if (recurringPrice <= T.noulNo && zoom !== null && zoom.recurringPriceClear.noul <= T.noulNo) {
        finding("recurring_price_or_cadence_missing", "BLOCK");
      } else if (recurringPrice < T.noulYes) finding("recurring_price_or_cadence_unclear_at_original_size", "ESCALATE_HUMAN");
      if (zoom !== null && (zoom.disclosurePresent.noul < policy.disclosure || zoom.recurringPriceClear.noul < T.noulYes)) {
        finding("zoom_did_not_confirm_disclosure", "ESCALATE_HUMAN");
      }
    }
  } else if (verified && recurringPrice >= T.noulYes) {
    finding("paywall_renewal_conflicts_with_billing", "BLOCK");
  }
  return { findings, verdict: findings.some(item => item.verdict === "BLOCK") ? "BLOCK" : findings.length ? "ESCALATE_HUMAN" : "APPROVE" };
}
