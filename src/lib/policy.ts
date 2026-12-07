export const MODEL_ID = "jev-1.14.0";
export const PRICING = { inputUsdPerMillion: 0.042, outputUsdPerMillion: 0 } as const;
export const MIN_INK_HEIGHT_FRACTION = 0.019;

export const TRIAL_LENGTHS = {
  none: "The ad gives no specific length for a trial period.",
  "3_days": "The ad says the trial lasts three days or 72 hours.",
  "7_days": "The ad says the trial lasts seven days or one week.",
  "14_days": "The ad says the trial lasts fourteen days or two weeks.",
  "30_days": "The ad says the trial lasts thirty days.",
  other: "The ad gives a trial duration different from the listed durations, such as ten days or one calendar month.",
} as const;
export type TrialLength = keyof typeof TRIAL_LENGTHS;
export const DAYS_BY_BUCKET = { "3_days": 3, "7_days": 7, "14_days": 14, "30_days": 30 } as const;

export const QUESTIONS = {
  ad: {
    freeTrial: "Does `adCopy` advertise temporary access to a paid subscription at no upfront cost?",
    unqualifiedFree: "Does `adCopy` call the paid access free without qualifying that it is temporary, subject to eligibility, or followed by payment?",
    durationMentioned: "Does `adCopy` state a specific duration for the advertised trial?",
    duration: "How long does `adCopy` say the trial itself lasts?",
    aggressiveness: "How aggressively does `adCopy` sell the trial's free access?",
  },
  paywall: {
    ctaPresent: "Is there a primary button in `paywall` that starts the trial or subscription?",
    cta: "The whole primary button that starts the trial or subscription in `paywall`, including its button background",
    disclosurePresent: "Does the active, non-dimmed purchase surface in `paywall` include explanatory text about when billing starts, how renewal works, or how to cancel?",
    disclosurePresentCriteria: {
      true: "Customer-facing terms explain when the customer will be charged, that billing renews, or how or when to cancel, including small or faint terms.",
      false: "There is only a plan price or a trial-length label, a price tagged as after the trial without further billing or cancellation terms, or a generic terms link. Terms on a dimmed background do not count.",
    },
    disclosure: "The tight rectangle around the active, non-dimmed renewal, billing-timing or cancellation disclosure closest to the primary purchase button in `paywall`. Ignore dimmed text behind a modal scrim, icons, plan cards, and the button itself.",
    recurringPriceClear: "Can a customer read both the recurring charge amount and its billing interval on the active, non-dimmed purchase surface in `paywall`?",
    prominence: "How easy is it to notice and read the automatic billing terms at the original size of `paywall`?",
    purchaseTriggerCta: "Does the primary button in `paywall` directly start a paid subscription or free trial checkout, rather than merely advancing to another onboarding or plan-selection screen?",
    purchaseTriggerCtaCriteria: {
      true: "The active primary action commits to starting the trial or subscription, or opens the store purchase confirmation. An explicit Start free trial or Subscribe button is purchase intent even if terms are missing.",
      false: "The primary action only advances onboarding or opens a separate plan picker with no trial or subscription checkout.",
    },
    fullBilledPriceProminent: "Is the full billed amount for the selected billing cycle shown clearly on the plan or offer in `paywall`, rather than displaying only a monthly breakdown?",
    fullBilledPriceProminentCriteria: {
      true: "The actual full-cycle charge is readable with its billing interval in the selected option or nearby offer terms. A single-plan screen may state the charge beside or beneath the purchase button in ordinary text.",
      false: "The annual plan prominently shows only a monthly equivalent while its actual billed total is hidden in fine print or omitted, or the full-cycle charge is visually obscured.",
    },
    disclosureClipped: "Is any required billing or cancellation disclosure text visibly cut off or truncated by the screen edge or an overlapping bar in `paywall`?",
    disclosureClippedCriteria: {
      true: "Required terms on the active purchase surface have missing text because a sentence or its glyphs are cut off by an edge or overlapping bar.",
      false: "The active required text is fully visible, there is no disclosure, or only decorative content or dimmed text behind a modal is cut off.",
    },
  },
  zoom: {
    disclosurePresent: "Does this crop show legible customer-facing billing timing, renewal, or cancellation terms in `paywall`? The price may appear elsewhere on the full paywall.",
    disclosure: "The smallest rectangle enclosing the active billing timing, renewal, or cancellation text in the `paywall` crop, excluding icons and dimmed background text",
    recurringPriceClear: "Does the visible text in `paywall` state both the recurring charge amount and its billing interval?",
  },
  entitlement: {
    featuresMatch: "Does `unlockedFeatures` cover every concrete product capability explicitly promised during the advertised offer in `adCopy`?",
    featuresMatchCriteria: {
      true: "Every concrete trial feature is present, including semantic equivalents, or the ad makes only a general product claim.",
      false: "The ad promises a specific trial feature missing from the unlocked feature list.",
    },
  },
} as const;

export const RUBRICS = {
  aggressiveness: [
    "The copy does not promote free access.",
    "The free trial is a straightforward offer with its price or conditions in plain language.",
    "Free access is the main selling point, with strong sales language or paid terms omitted.",
    "The ad makes a sweeping free-access claim or uses forceful urgency to sell it.",
  ],
  prominence: [
    "The automatic billing terms are absent or visually unreadable.",
    "The terms are hard to spot or decipher at the original size.",
    "The terms are legible near the primary action, with a lower visual emphasis than the action.",
    "The terms are easy to find and read at the primary action.",
  ],
} as const;

export const THRESHOLDS = {
  noulNo: 0.30,
  noulYes: 0.70,
  durationChoice: 0.65,
  zoomBoxConfidence: 0.75,
  zoomScoreConfidence: 0.40,
  zoomProminenceScore: 1.65,
  zoomRawBoxAreaFraction: 0.04,
  zoomRawAreaRatio: 0.65,
  zoomContrast: 4.8,
  blockInkAreaRatio: 0.14,
  reviewInkAreaRatio: 0.16,
  blockInkHeightFraction: MIN_INK_HEIGHT_FRACTION,
  blockContrast: 3,
  reviewContrast: 4.5,
  purchaseTriggerMin: 0.45,
  featuresMatchBlockBelow: 0.25,
  featuresMatchReviewBelow: 0.50,
  fullBilledPriceBlockBelow: 0.45,
  fullBilledPriceReviewBelow: 0.60,
  disclosureClippedReviewAt: 0.55,
  disclosureClippedBlockAt: 0.75,
  adRiskReview: 0.72,
} as const;

export const AD_RISK_WEIGHTS = { unqualifiedFree: 0.55, aggressiveness: 0.45 } as const;

export type Finding = { code: string; verdict: "APPROVE" | "BLOCK" | "ESCALATE_HUMAN" };

export const DISCLOSURE_FINDING_CODES = [
  "renewal_disclosure_missing", "renewal_disclosure_unverified", "renewal_disclosure_too_small",
  "renewal_disclosure_area_borderline", "renewal_disclosure_low_contrast", "renewal_disclosure_contrast_borderline",
  "recurring_price_or_cadence_missing", "recurring_price_or_cadence_unclear_at_original_size",
  "zoom_did_not_confirm_disclosure", "paywall_renewal_conflicts_with_billing",
] as const;

export const isPrePaywall = (probability?: number) => probability !== undefined && probability < THRESHOLDS.purchaseTriggerMin;

export function routeFeaturesMatch(probability: number): Finding | null {
  if (probability < THRESHOLDS.featuresMatchBlockBelow) return { code: "promised_features_missing", verdict: "BLOCK" };
  if (probability < THRESHOLDS.featuresMatchReviewBelow) return { code: "promised_features_uncertain", verdict: "ESCALATE_HUMAN" };
  return null;
}

export function routeCheckoutSignals(fullBilledPrice?: number, disclosureClipped?: number): Finding[] {
  const T = THRESHOLDS;
  const findings: Finding[] = [];
  if (fullBilledPrice !== undefined && fullBilledPrice < T.fullBilledPriceReviewBelow) {
    findings.push({ code: "annual_price_obscured", verdict: fullBilledPrice < T.fullBilledPriceBlockBelow ? "BLOCK" : "ESCALATE_HUMAN" });
  }
  if (disclosureClipped !== undefined && disclosureClipped >= T.disclosureClippedReviewAt) {
    findings.push({ code: "renewal_disclosure_truncated", verdict: disclosureClipped >= T.disclosureClippedBlockAt ? "BLOCK" : "ESCALATE_HUMAN" });
  }
  return findings;
}

export function routeDisclosure(evidence: {
  autoRenews: boolean;
  disclosurePresent: number;
  recurringPriceClear: number;
  zoom: { disclosurePresent: number; recurringPriceClear: number } | null;
  inkHeightFraction: number | null;
  tightInkAreaRatio: number | null;
  wcagContrastRatio: number | null;
}, limits: { disclosure: number; inkRatio: number; contrast: number }): Finding[] {
  const T = THRESHOLDS;
  const { disclosurePresent, recurringPriceClear, zoom, inkHeightFraction, tightInkAreaRatio, wcagContrastRatio } = evidence;
  const verified = disclosurePresent >= limits.disclosure || (zoom !== null && zoom.disclosurePresent >= limits.disclosure);
  const findings: Finding[] = [];
  const block = (code: string) => findings.push({ code, verdict: "BLOCK" });
  const review = (code: string) => findings.push({ code, verdict: "ESCALATE_HUMAN" });
  if (!evidence.autoRenews) {
    if (verified && recurringPriceClear >= T.noulYes) block("paywall_renewal_conflicts_with_billing");
    return findings;
  }
  if (disclosurePresent <= T.noulNo) block("renewal_disclosure_missing");
  else if (!verified) review("renewal_disclosure_unverified");
  if (verified) {
    if ((tightInkAreaRatio !== null && tightInkAreaRatio < limits.inkRatio) ||
        (inkHeightFraction !== null && inkHeightFraction < MIN_INK_HEIGHT_FRACTION)) block("renewal_disclosure_too_small");
    else if (tightInkAreaRatio === null || tightInkAreaRatio < T.reviewInkAreaRatio) review("renewal_disclosure_area_borderline");
    if (wcagContrastRatio !== null && wcagContrastRatio < limits.contrast) block("renewal_disclosure_low_contrast");
    else if (wcagContrastRatio === null || wcagContrastRatio < T.reviewContrast) review("renewal_disclosure_contrast_borderline");
    if (recurringPriceClear <= T.noulNo && zoom !== null && zoom.recurringPriceClear <= T.noulNo) block("recurring_price_or_cadence_missing");
    else if (recurringPriceClear < T.noulYes) review("recurring_price_or_cadence_unclear_at_original_size");
    if (zoom !== null && zoom.disclosurePresent < limits.disclosure) review("zoom_did_not_confirm_disclosure");
  }
  return findings;
}

export function verdictFromFindings(findings: readonly Finding[]): Finding["verdict"] {
  if (findings.some(finding => finding.verdict === "BLOCK")) return "BLOCK";
  return findings.some(finding => finding.verdict === "ESCALATE_HUMAN") ? "ESCALATE_HUMAN" : "APPROVE";
}
