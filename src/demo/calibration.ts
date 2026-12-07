import { DISCLOSURE_FINDING_CODES, isPrePaywall, routeCheckoutSignals, routeDisclosure, routeFeaturesMatch, THRESHOLDS as T, verdictFromFindings } from "../lib/policy";
import type { AuditTrace } from "./types";

export interface Calibration { contrast: number; inkRatio: number; disclosure: number }
export const TUNED_POLICY: Calibration = { contrast: T.blockContrast, inkRatio: T.blockInkAreaRatio, disclosure: T.noulYes };
export type Routing = Pick<AuditTrace, "verdict" | "findings">;

const replayedRules = new Set<string>([...DISCLOSURE_FINDING_CODES,
  "promised_features_missing", "promised_features_uncertain", "annual_price_obscured", "renewal_disclosure_truncated",
]);

// Recompute calibrated checks from recorded signals; retain unrelated server findings.
export function replayDisclosurePolicy(trace: AuditTrace, policy: Calibration): Routing {
  const { jevSignals: { paywall, zoom, entitlement }, deterministicMath: math } = trace;
  const findings = trace.findings.filter(({ code }) => !replayedRules.has(code));
  const featureFinding = routeFeaturesMatch(entitlement.featuresMatch.noul);
  if (featureFinding) findings.push(featureFinding);
  if (!isPrePaywall(paywall.purchaseTriggerCta?.noul)) {
    findings.push(...routeCheckoutSignals(paywall.fullBilledPriceProminent?.noul, paywall.disclosureClipped?.noul));
    findings.push(...routeDisclosure({
      autoRenews: math.billingChecks.autoRenews,
      disclosurePresent: paywall.disclosurePresent.noul,
      recurringPriceClear: paywall.recurringPriceClear.noul,
      zoom: zoom && { disclosurePresent: zoom.disclosurePresent.noul, recurringPriceClear: zoom.recurringPriceClear.noul },
      inkHeightFraction: math.inkHeightFraction ?? (math.inkHeightPx === null ? null : math.inkHeightPx / math.imageHeight),
      tightInkAreaRatio: math.tightInkAreaRatio,
      wcagContrastRatio: math.wcagContrastRatio,
    }, policy));
  }
  return { findings, verdict: verdictFromFindings(findings) };
}
