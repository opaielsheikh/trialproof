import { DISCLOSURE_FINDING_CODES, isPrePaywall, routeCheckoutSignals, routeDisclosure, routeFeaturesMatch, routePaywallOfferMatch, THRESHOLDS as T, verdictFromFindings } from "../lib/policy";
import type { AuditTrace } from "./types";

export interface Calibration { contrast: number; inkRatio: number; disclosure: number }
export const TUNED_POLICY: Calibration = { contrast: T.blockContrast, inkRatio: T.blockInkAreaRatio, disclosure: T.noulYes };
export type Routing = Pick<AuditTrace, "verdict" | "findings">;

const replayedRules = new Set<string>([...DISCLOSURE_FINDING_CODES,
  "promised_features_missing", "promised_features_uncertain", "annual_price_obscured", "renewal_disclosure_truncated", "ad_paywall_offer_mismatch",
]);

// Recompute calibrated checks from recorded signals; retain unrelated server findings.
export function replayDisclosurePolicy(trace: AuditTrace, policy: Calibration): Routing {
  const { jevSignals: { paywall, zoom, entitlement }, deterministicMath: math } = trace;
  const findings = trace.findings.filter(({ code }) => !replayedRules.has(code));
  const featureFinding = routeFeaturesMatch(entitlement.featuresMatch.noul);
  if (featureFinding) findings.push(featureFinding);
  const offerFinding = routePaywallOfferMatch(paywall.paywallMatchesAdOffer?.noul);
  if (offerFinding) findings.push(offerFinding);
  if (!isPrePaywall(paywall.purchaseTriggerCta?.noul)) {
    // Older traces may have accepted a zoom crop that the live pipeline now rejects.
    const fallbackInk = trace.zoomPassTriggered && math.inkHeightPx !== null && math.inkHeightPx < T.zoomMinInkHeightPx ?
      math.disclosureInk : null;
    findings.push(...routeCheckoutSignals(paywall.fullBilledPriceProminent?.noul, paywall.disclosureClipped?.noul));
    findings.push(...routeDisclosure({
      autoRenews: math.billingChecks.autoRenews,
      disclosurePresent: paywall.disclosurePresent.noul,
      recurringPriceClear: paywall.recurringPriceClear.noul,
      zoom: zoom && { disclosurePresent: zoom.disclosurePresent.noul, recurringPriceClear: zoom.recurringPriceClear.noul },
      inkHeightFraction: fallbackInk ? fallbackInk.inkHeightPx / math.imageHeight :
        math.inkHeightFraction ?? (math.inkHeightPx === null ? null : math.inkHeightPx / math.imageHeight),
      tightInkAreaRatio: fallbackInk ? (math.ctaInk ? fallbackInk.tightInkAreaPx / math.ctaInk.tightInkAreaPx : null) : math.tightInkAreaRatio,
      wcagContrastRatio: fallbackInk ? fallbackInk.wcagContrastRatio : math.wcagContrastRatio,
    }, policy));
  }
  return { findings, verdict: verdictFromFindings(findings) };
}
