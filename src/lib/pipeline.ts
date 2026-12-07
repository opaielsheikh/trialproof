import { choice, noul, score } from "@typesafe-ai/sdk";
import { checkBilling, parseBilling, type Billing } from "./billing";
import { boxToPixels, measureDisclosure, measureInkMetrics, normalizeImage, prepareZoomCrop, type Box } from "./image";
import { box, Jev } from "./jev";
import { AD_RISK_WEIGHTS, disclosureHeightFloor, isPrePaywall, PRICING, QUESTIONS, routeCheckoutSignals, routeDisclosure, routeFeaturesMatch, routePaywallOfferMatch, RUBRICS, THRESHOLDS as T, TRIAL_LENGTHS, verdictFromFindings, type Finding } from "./policy";

export type Verdict = "APPROVE" | "BLOCK" | "ESCALATE_HUMAN";
export const MAX_AD_LENGTH = 4_000;

export interface VerificationInput {
  adCopy: string;
  paywall: Buffer;
  billing: Billing;
}

export class VerificationInputError extends Error {}

const adQuestions = {
  freeTrial: noul(QUESTIONS.ad.freeTrial),
  unqualifiedFree: noul(QUESTIONS.ad.unqualifiedFree),
  durationMentioned: noul(QUESTIONS.ad.durationMentioned),
  duration: choice(QUESTIONS.ad.duration, TRIAL_LENGTHS),
  aggressiveness: score(QUESTIONS.ad.aggressiveness, RUBRICS.aggressiveness),
};
const paywallQuestions = {
  ctaPresent: noul(QUESTIONS.paywall.ctaPresent),
  cta: box(QUESTIONS.paywall.cta),
  disclosurePresent: noul(QUESTIONS.paywall.disclosurePresent, QUESTIONS.paywall.disclosurePresentCriteria),
  disclosure: box(QUESTIONS.paywall.disclosure),
  recurringPriceClear: noul(QUESTIONS.paywall.recurringPriceClear),
  prominence: score(QUESTIONS.paywall.prominence, RUBRICS.prominence),
  purchaseTriggerCta: noul(QUESTIONS.paywall.purchaseTriggerCta, QUESTIONS.paywall.purchaseTriggerCtaCriteria),
  fullBilledPriceProminent: noul(QUESTIONS.paywall.fullBilledPriceProminent, QUESTIONS.paywall.fullBilledPriceProminentCriteria),
  disclosureClipped: noul(QUESTIONS.paywall.disclosureClipped, QUESTIONS.paywall.disclosureClippedCriteria),
  paywallMatchesAdOffer: noul(QUESTIONS.paywall.paywallMatchesAdOffer, QUESTIONS.paywall.paywallMatchesAdOfferCriteria),
};
const zoomQuestions = {
  disclosurePresent: noul(QUESTIONS.zoom.disclosurePresent),
  disclosure: box(QUESTIONS.zoom.disclosure),
  recurringPriceClear: noul(QUESTIONS.zoom.recurringPriceClear),
};
const entitlementQuestions = {
  featuresMatch: noul(QUESTIONS.entitlement.featuresMatch, QUESTIONS.entitlement.featuresMatchCriteria),
};

function paidIntroChargeCents(adCopy: string, freeTrialProbability: number) {
  if (freeTrialProbability > T.noulNo) return null;
  const price = adCopy.match(/\$(\d{1,7})(?:\.(\d{2}))?\s+(?:for|during)\s+(?:(?:your|the)\s+)?first\s+(?:week|month|quarter|year|billing cycle)\b/i) ??
    adCopy.match(/\bfirst\s+(?:week|month|quarter|year|billing cycle)\s+(?:for|at)\s+\$(\d{1,7})(?:\.(\d{2}))?(?![\d.])/i);
  if (!price) return null;
  const cents = Number(price[1]) * 100 + Number(price[2] ?? 0);
  return cents > 0 ? cents : null;
}

function tightensBox(candidate: Box, coarse: Box) {
  const centerX = (candidate.left + candidate.right) / 2;
  const centerY = (candidate.top + candidate.bottom) / 2;
  const boxArea = (bounds: Box) => (bounds.right - bounds.left) * (bounds.bottom - bounds.top);
  return centerX >= coarse.left && centerX <= coarse.right && centerY >= coarse.top && centerY <= coarse.bottom &&
    boxArea(candidate) < boxArea(coarse);
}

export async function verifyTrial(input: VerificationInput, jev?: Jev, signal?: AbortSignal, onNormalizedImage?: (png: Buffer) => void) {
  const start = performance.now();
  let adCopy: string;
  let billing: Billing;
  let image: Awaited<ReturnType<typeof normalizeImage>>;
  try {
    if (input.adCopy.length > MAX_AD_LENGTH) throw new Error("Invalid ad copy length");
    // Keep the advertised text as data while removing controls that obscure its visible contents.
    adCopy = input.adCopy.normalize("NFC").replace(/\r\n?/g, "\n")
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\u202A-\u202E\u2066-\u2069]/g, "").trim();
    if (!adCopy || adCopy.length > MAX_AD_LENGTH) throw new Error("Invalid ad copy length");
    billing = parseBilling(input.billing);
    image = await normalizeImage(input.paywall);
  } catch (error) {
    throw new VerificationInputError("Expected valid ad copy, billing fields, and a still paywall screenshot", { cause: error });
  }
  onNormalizedImage?.(image.buffer);
  jev ??= new Jev(process.env.TYPESAFE_API_KEY);

  const ad = await jev.ask("ad", adQuestions, { adCopy }, signal);
  const adAnswers = ad.answers;
  const duration = adAnswers.duration.choice;
  const advertisedIntroChargeCents = paidIntroChargeCents(adCopy, adAnswers.freeTrial.noul);
  const paidIntro = advertisedIntroChargeCents !== null;
  const billingChecks = { ...checkBilling(billing, adCopy, {
    freeTrial: adAnswers.freeTrial.noul,
    durationMentioned: paidIntro ? 0 : adAnswers.durationMentioned.noul,
    duration: paidIntro ? "none" : duration,
    durationProbability: paidIntro ? 0 : adAnswers.duration.probabilities[duration],
  }), advertisedIntroChargeCents, introChargeMismatch: paidIntro &&
    (billing.upfrontChargeCents !== advertisedIntroChargeCents || billing.trialDays !== 0) };
  const adRisk = AD_RISK_WEIGHTS.unqualifiedFree * adAnswers.unqualifiedFree.noul +
    AD_RISK_WEIGHTS.aggressiveness * adAnswers.aggressiveness.score / (RUBRICS.aggressiveness.length - 1);

  const paywall = await jev.askImage("paywall", paywallQuestions, image.buffer, signal, { adCopy });
  const screen = paywall.answers;
  const prePaywall = isPrePaywall(screen.purchaseTriggerCta.noul);
  const cta = screen.ctaPresent.noul >= T.noulYes ? screen.cta.box : null;
  const disclosure = screen.disclosurePresent.noul > T.noulNo ? screen.disclosure.box : null;
  const pixels = await measureDisclosure(image, cta, disclosure);
  const { rawBoxAreaFraction, rawBoxAreaRatio, rawWcagContrastRatio } = pixels;
  const zoomNotes = disclosure === null || prePaywall ? [] : [
    rawBoxAreaFraction !== null && rawBoxAreaFraction < T.zoomRawBoxAreaFraction && "tiny_disclosure",
    rawBoxAreaRatio !== null && rawBoxAreaRatio < T.zoomRawAreaRatio && "small_disclosure_relative_to_cta",
    rawWcagContrastRatio !== null && rawWcagContrastRatio < T.zoomContrast && "low_disclosure_contrast",
    screen.disclosurePresent.noul < T.noulYes && "uncertain_disclosure_presence",
    screen.recurringPriceClear.noul < T.noulYes && "unclear_recurring_price",
    screen.prominence.score < T.zoomProminenceScore && "low_prominence",
    screen.prominence.confidence < T.zoomScoreConfidence && "uncertain_prominence_score",
    (screen.disclosure.confidence === null || screen.disclosure.confidence < T.zoomBoxConfidence) && "uncertain_disclosure_box",
  ].filter((reason): reason is string => typeof reason === "string");

  let zoom: Awaited<ReturnType<typeof jev.askImage<typeof zoomQuestions>>> | null = null;
  let finalDisclosureBox = disclosure;
  let finalDisclosureInk = pixels.disclosureInk;
  if (disclosure !== null && zoomNotes.length > 0) {
    const crop = await prepareZoomCrop(image.buffer, disclosure);
    zoom = await jev.askImage("paywallZoom", zoomQuestions, crop.buffer, signal);
    if (zoom.answers.disclosurePresent.noul >= T.noulYes) {
      const refinedBox = crop.toFullImage(zoom.answers.disclosure.box);
      if (refinedBox && tightensBox(refinedBox, disclosure)) {
        const refinedInk = await measureInkMetrics(image.buffer, refinedBox, pixels.ctaPixels);
        if (refinedInk && refinedInk.inkHeightPx >= T.zoomMinInkHeightPx) {
          finalDisclosureBox = refinedBox;
          finalDisclosureInk = refinedInk;
        }
      }
    }
  }
  const tightInkAreaRatio = finalDisclosureInk && pixels.ctaInk ?
    finalDisclosureInk.tightInkAreaPx / pixels.ctaInk.tightInkAreaPx : null;
  const inkHeightPx = finalDisclosureInk?.inkHeightPx ?? null;
  const inkHeightFraction = inkHeightPx === null ? null : inkHeightPx / image.height;
  const wcagContrastRatio = finalDisclosureInk?.wcagContrastRatio ?? null;
  const minimumInkHeightPx = Math.round(image.height * disclosureHeightFloor(wcagContrastRatio, tightInkAreaRatio));

  const entitlement = await jev.ask("entitlement", entitlementQuestions, {
    adCopy,
    unlockedFeatures: billing.unlockedFeatures,
  }, signal);

  const featureFinding = routeFeaturesMatch(entitlement.answers.featuresMatch.noul);
  const offerFinding = routePaywallOfferMatch(screen.paywallMatchesAdOffer.noul);
  const findings: Finding[] = [];
  const block = (code: string) => findings.push({ code, verdict: "BLOCK" });
  const review = (code: string) => findings.push({ code, verdict: "ESCALATE_HUMAN" });

  if (billingChecks.chargedForFreeTrial) block("upfront_charge_on_free_trial");
  if (billingChecks.missingFreeTrial) block("promised_trial_missing");
  if (billingChecks.durationMismatch) block("trial_duration_mismatch");
  if (billingChecks.introChargeMismatch) block("paid_intro_billing_mismatch");
  if (billingChecks.durationUnresolved) review("trial_duration_unresolved");
  if (!paidIntro && adAnswers.freeTrial.noul < T.noulYes) review("free_trial_promise_unverified");
  if (adRisk >= T.adRiskReview) review("unqualified_free_claim");
  if (cta === null && !prePaywall) review("primary_cta_unverified");
  if (featureFinding) findings.push(featureFinding);
  if (offerFinding) findings.push(offerFinding);

  if (billing.autoRenews && !billingChecks.cancelMethodAvailable) block("renewal_has_no_cancellation_method");
  if (prePaywall) {
    findings.push({ code: "pre_paywall_navigation_screen", verdict: "APPROVE" });
  } else {
    findings.push(...routeCheckoutSignals(screen.fullBilledPriceProminent.noul, screen.disclosureClipped.noul));
    findings.push(...routeDisclosure({
      autoRenews: billing.autoRenews,
      disclosurePresent: screen.disclosurePresent.noul,
      recurringPriceClear: screen.recurringPriceClear.noul,
      zoom: zoom && { disclosurePresent: zoom.answers.disclosurePresent.noul, recurringPriceClear: zoom.answers.recurringPriceClear.noul },
      inkHeightFraction, tightInkAreaRatio, wcagContrastRatio,
    }, { disclosure: T.noulYes, inkRatio: T.blockInkAreaRatio, contrast: T.blockContrast }));
  }

  const verdict = verdictFromFindings(findings);
  const calls = [ad.call, paywall.call, ...(zoom ? [zoom.call] : []), entitlement.call];
  const inputTokens = calls.reduce((sum, call) => sum + call.inputTokens, 0);
  const outputTokens = calls.reduce((sum, call) => sum + call.outputTokens, 0);
  const estimatedCostUsd = (inputTokens * PRICING.inputUsdPerMillion + outputTokens * PRICING.outputUsdPerMillion) / 1_000_000;

  return {
    verdict,
    findings,
    jevSignals: {
      ad: adAnswers,
      paywall: screen,
      zoom: zoom?.answers ?? null,
      entitlement: entitlement.answers,
      calls,
    },
    deterministicMath: {
      ...pixels,
      finalDisclosureBox,
      finalDisclosurePixels: finalDisclosureBox && boxToPixels(finalDisclosureBox, image.width, image.height),
      finalDisclosureInk,
      tightInkAreaRatio,
      inkHeightPx,
      inkHeightFraction,
      minimumInkHeightPx,
      wcagContrastRatio,
      adRisk,
      billingChecks,
    },
    zoomPassTriggered: zoom !== null,
    zoomReasons: zoomNotes,
    latencyMs: Math.round(performance.now() - start),
    inputTokens,
    outputTokens,
    estimatedCostUsd,
  };
}
