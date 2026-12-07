import { DAYS_BY_BUCKET, THRESHOLDS, type TrialLength } from "./policy";

export interface Billing {
  trialDays: number;
  upfrontChargeCents: number;
  autoRenews: boolean;
  cancelMethod: string | null;
  unlockedFeatures: string[];
}

export function parseBilling(raw: unknown): Billing {
  if (!raw || typeof raw !== "object") throw new TypeError("billing must be a JSON object");
  const { trialDays, upfrontChargeCents, autoRenews, cancelMethod, unlockedFeatures } = raw as Partial<Billing>;
  if (typeof trialDays !== "number" || !Number.isSafeInteger(trialDays) || trialDays < 0 ||
      typeof upfrontChargeCents !== "number" || !Number.isSafeInteger(upfrontChargeCents) || upfrontChargeCents < 0 ||
      typeof autoRenews !== "boolean" ||
      (cancelMethod !== null && (typeof cancelMethod !== "string" || cancelMethod.length > 200)) ||
      !Array.isArray(unlockedFeatures) || unlockedFeatures.length > 50 ||
      Array.from(unlockedFeatures).some(feature => typeof feature !== "string" || !feature.trim() || feature.length > 200)) {
    throw new TypeError("Invalid billing fields");
  }
  return { trialDays, upfrontChargeCents, autoRenews, cancelMethod: cancelMethod?.trim() || null, unlockedFeatures };
}

function explicitOtherDays(adCopy: string) {
  // Compare exact day, week, or whole-day hour counts only when the ad supplies one unique count.
  const durations = new Set<number>();
  for (const [, quantity, unit] of adCopy.matchAll(/\b(\d{1,4})[\s-]*(days?|weeks?|hours?)\b/gi)) {
    const factor = unit.toLowerCase().startsWith("week") ? 7 : unit.toLowerCase().startsWith("hour") ? 1 / 24 : 1;
    durations.add(Number(quantity) * factor);
  }
  const days = durations.values().next().value;
  return durations.size === 1 && days !== undefined && Number.isInteger(days) && days > 0 ? days : null;
}

export function checkBilling(billing: Billing, adCopy: string, ad: {
  freeTrial: number;
  durationMentioned: number;
  duration: TrialLength;
  durationProbability: number;
}) {
  const freeTrialClaimed = ad.freeTrial >= THRESHOLDS.noulYes;
  let advertisedTrialDays: number | null = null;
  if (ad.durationMentioned >= THRESHOLDS.noulYes && ad.durationProbability >= THRESHOLDS.durationChoice) {
    if (ad.duration === "other") advertisedTrialDays = explicitOtherDays(adCopy);
    else if (ad.duration !== "none") advertisedTrialDays = DAYS_BY_BUCKET[ad.duration];
  }
  const cancelMethodAvailable = billing.cancelMethod !== null &&
    !/^(?:none|n\/?a|not available|unavailable|no cancellation)$/i.test(billing.cancelMethod);
  return {
    advertisedTrialDays,
    actualTrialDays: billing.trialDays,
    upfrontChargeCents: billing.upfrontChargeCents,
    autoRenews: billing.autoRenews,
    cancelMethodAvailable,
    chargedForFreeTrial: freeTrialClaimed && billing.upfrontChargeCents > 0,
    missingFreeTrial: freeTrialClaimed && billing.trialDays === 0,
    durationMismatch: advertisedTrialDays !== null && billing.trialDays !== advertisedTrialDays,
    durationUnresolved: advertisedTrialDays === null && (
      ad.durationMentioned > THRESHOLDS.noulNo ||
      (ad.duration !== "none" && ad.durationProbability >= THRESHOLDS.durationChoice)
    ),
  };
}
