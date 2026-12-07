export const MODEL_ID = "jev-1.14.0";
export const PRICING = { inputUsdPerMillion: 0.042, outputUsdPerMillion: 0 } as const;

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
    disclosurePresent: "Is there a customer-facing statement about automatic billing after the trial in `paywall`, including very small or faint text?",
    disclosure: "The tight rectangle around the text of the automatic billing disclosure in `paywall`, including every line of that disclosure",
    recurringPriceClear: "Can a customer read both the recurring charge amount and its billing interval in `paywall`?",
    prominence: "How easy is it to notice and read the automatic billing terms at the original size of `paywall`?",
  },
  zoom: {
    disclosurePresent: "Does the visible customer-facing text in `paywall` say that billing will recur after the trial?",
    disclosure: "The smallest rectangle enclosing every line of the automatic billing disclosure in the `paywall` crop",
    recurringPriceClear: "Does the visible text in `paywall` state both the recurring charge amount and its billing interval?",
  },
  entitlement: {
    featuresMatch: "Does `unlockedFeatures` cover every concrete product capability explicitly promised during the trial in `adCopy`?",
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
  reviewInkAreaRatio: 0.24,
  blockInkHeightFraction: 0.025,
  blockContrast: 3,
  reviewContrast: 4.5,
  adRiskReview: 0.72,
} as const;

export const AD_RISK_WEIGHTS = { unqualifiedFree: 0.55, aggressiveness: 0.45 } as const;
