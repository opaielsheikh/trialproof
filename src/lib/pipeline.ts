import { choice, noul, score } from "@typesafe-ai/sdk";
import { checkBilling, parseBilling, type Billing } from "./billing";
import { boxToPixels, measureDisclosure, measureInkMetrics, normalizeImage, prepareZoomCrop, type Box } from "./image";
import { box, Jev } from "./jev";
import { AD_RISK_WEIGHTS, PRICING, QUESTIONS, RUBRICS, THRESHOLDS as T, TRIAL_LENGTHS } from "./policy";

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
  disclosurePresent: noul(QUESTIONS.paywall.disclosurePresent),
  disclosure: box(QUESTIONS.paywall.disclosure),
  recurringPriceClear: noul(QUESTIONS.paywall.recurringPriceClear),
  prominence: score(QUESTIONS.paywall.prominence, RUBRICS.prominence),
};
const zoomQuestions = {
  disclosurePresent: noul(QUESTIONS.zoom.disclosurePresent),
  disclosure: box(QUESTIONS.zoom.disclosure),
  recurringPriceClear: noul(QUESTIONS.zoom.recurringPriceClear),
};
const entitlementQuestions = {
  featuresMatch: noul(QUESTIONS.entitlement.featuresMatch, QUESTIONS.entitlement.featuresMatchCriteria),
};

type Finding = { code: string; verdict: Exclude<Verdict, "APPROVE"> };

function tightensBox(candidate: Box, coarse: Box) {
  const centerX = (candidate.left + candidate.right) / 2;
  const centerY = (candidate.top + candidate.bottom) / 2;
  const boxArea = (bounds: Box) => (bounds.right - bounds.left) * (bounds.bottom - bounds.top);
  return centerX >= coarse.left && centerX <= coarse.right && centerY >= coarse.top && centerY <= coarse.bottom &&
    boxArea(candidate) < boxArea(coarse);
}

export async function verifyTrial(input: VerificationInput, jev?: Jev, signal?: AbortSignal) {
  const start = performance.now();
  let billing: Billing;
  let image: Awaited<ReturnType<typeof normalizeImage>>;
  try {
    if (!input.adCopy.trim() || input.adCopy.length > MAX_AD_LENGTH) throw new Error("Invalid ad copy length");
    billing = parseBilling(input.billing);
    image = await normalizeImage(input.paywall);
  } catch (error) {
    throw new VerificationInputError("Expected valid ad copy, billing fields, and a still paywall screenshot", { cause: error });
  }
  jev ??= new Jev(process.env.TYPESAFE_API_KEY);

  const ad = await jev.ask("ad", adQuestions, { adCopy: input.adCopy }, signal);
  const adAnswers = ad.answers;
  const duration = adAnswers.duration.choice;
  const billingChecks = checkBilling(billing, input.adCopy, {
    freeTrial: adAnswers.freeTrial.noul,
    durationMentioned: adAnswers.durationMentioned.noul,
    duration,
    durationProbability: adAnswers.duration.probabilities[duration],
  });
  const adRisk = AD_RISK_WEIGHTS.unqualifiedFree * adAnswers.unqualifiedFree.noul +
    AD_RISK_WEIGHTS.aggressiveness * adAnswers.aggressiveness.score / (RUBRICS.aggressiveness.length - 1);

  const paywall = await jev.askImage("paywall", paywallQuestions, image.buffer, signal);
  const screen = paywall.answers;
  const cta = screen.ctaPresent.noul >= T.noulYes ? screen.cta.box : null;
  const disclosure = screen.disclosurePresent.noul > T.noulNo ? screen.disclosure.box : null;
  const pixels = await measureDisclosure(image, cta, disclosure);
  const { rawBoxAreaFraction, rawBoxAreaRatio, rawWcagContrastRatio } = pixels;
  const zoomNotes = disclosure === null ? [] : [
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
        const refinedInk = await measureInkMetrics(image.buffer, refinedBox);
        if (refinedInk) {
          finalDisclosureBox = refinedBox;
          finalDisclosureInk = refinedInk;
        }
      }
    }
  }
  const tightInkAreaRatio = finalDisclosureInk && pixels.ctaInk ?
    finalDisclosureInk.tightInkAreaPx / pixels.ctaInk.tightInkAreaPx : null;
  const inkHeightPx = finalDisclosureInk?.inkHeightPx ?? null;
  const wcagContrastRatio = finalDisclosureInk?.wcagContrastRatio ?? null;
  const minimumInkHeightPx = Math.ceil(image.height * T.blockInkHeightFraction);

  const entitlement = await jev.ask("entitlement", entitlementQuestions, {
    adCopy: input.adCopy,
    unlockedFeatures: billing.unlockedFeatures,
  }, signal);

  const disclosureVerified = screen.disclosurePresent.noul >= T.noulYes ||
    (zoom !== null && zoom.answers.disclosurePresent.noul >= T.noulYes);
  const zoomConfirmed = zoom === null || (
    zoom.answers.disclosurePresent.noul >= T.noulYes && zoom.answers.recurringPriceClear.noul >= T.noulYes
  );
  const featuresMatch = entitlement.answers.featuresMatch.noul;
  const findings: Finding[] = [];
  const block = (code: string) => findings.push({ code, verdict: "BLOCK" });
  const review = (code: string) => findings.push({ code, verdict: "ESCALATE_HUMAN" });

  if (billingChecks.chargedForFreeTrial) block("upfront_charge_on_free_trial");
  if (billingChecks.missingFreeTrial) block("promised_trial_missing");
  if (billingChecks.durationMismatch) block("trial_duration_mismatch");
  if (billingChecks.durationUnresolved) review("trial_duration_unresolved");
  if (adAnswers.freeTrial.noul < T.noulYes) review("free_trial_promise_unverified");
  if (adRisk >= T.adRiskReview) review("unqualified_free_claim");
  if (cta === null) review("primary_cta_unverified");
  if (featuresMatch <= T.noulNo) block("promised_features_missing");
  else if (featuresMatch < T.noulYes) review("promised_features_uncertain");

  if (billing.autoRenews) {
    if (!billingChecks.cancelMethodAvailable) block("renewal_has_no_cancellation_method");
    if (disclosure === null) block("renewal_disclosure_missing");
    else if (!disclosureVerified) review("renewal_disclosure_unverified");
    if (disclosureVerified) {
      if ((tightInkAreaRatio !== null && tightInkAreaRatio < T.blockInkAreaRatio) ||
          (inkHeightPx !== null && inkHeightPx < minimumInkHeightPx)) block("renewal_disclosure_too_small");
      else if (tightInkAreaRatio === null || tightInkAreaRatio < T.reviewInkAreaRatio) review("renewal_disclosure_area_borderline");
      if (wcagContrastRatio !== null && wcagContrastRatio < T.blockContrast) block("renewal_disclosure_low_contrast");
      else if (wcagContrastRatio === null || wcagContrastRatio < T.reviewContrast) review("renewal_disclosure_contrast_borderline");
      if (screen.recurringPriceClear.noul <= T.noulNo && zoom !== null && zoom.answers.recurringPriceClear.noul <= T.noulNo) {
        block("recurring_price_or_cadence_missing");
      } else if (screen.recurringPriceClear.noul < T.noulYes) review("recurring_price_or_cadence_unclear_at_original_size");
      if (!zoomConfirmed) review("zoom_did_not_confirm_disclosure");
    }
  } else if (disclosureVerified && screen.recurringPriceClear.noul >= T.noulYes) {
    block("paywall_renewal_conflicts_with_billing");
  }

  const verdict: Verdict = findings.some(finding => finding.verdict === "BLOCK") ? "BLOCK" :
    findings.length ? "ESCALATE_HUMAN" : "APPROVE";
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
