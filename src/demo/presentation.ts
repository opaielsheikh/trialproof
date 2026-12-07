import type { Verdict } from "../lib/pipeline";

export const verdictLabel: Record<Verdict, string> = { APPROVE: "Approve", BLOCK: "Block", ESCALATE_HUMAN: "Human review" };
export const verdictTone: Record<Verdict, string> = { APPROVE: "good", BLOCK: "danger", ESCALATE_HUMAN: "warn" };

const findings: Record<string, string> = {
  upfront_charge_on_free_trial: "Billing charges immediately for a trial advertised as free.",
  paid_intro_billing_mismatch: "The first billing charge or trial timing differs from the paid introductory offer.",
  promised_trial_missing: "Billing provides no trial period.",
  trial_duration_mismatch: "The advertised and actual trial durations differ.",
  trial_duration_unresolved: "The advertised trial length could not be verified.",
  free_trial_promise_unverified: "The ad's free-trial promise could not be verified.",
  unqualified_free_claim: "The ad emphasizes free access without clear conditions.",
  primary_cta_unverified: "The main subscription button could not be verified.",
  promised_features_missing: "Billing omits a feature promised for the trial.",
  promised_features_uncertain: "Access to the advertised features is uncertain.",
  renewal_has_no_cancellation_method: "The recurring subscription has no cancellation method.",
  renewal_disclosure_missing: "No renewal disclosure was found.",
  pre_paywall_navigation_screen: "This button advances to another screen before checkout.",
  annual_price_obscured: "The full amount charged for the selected billing cycle is not prominent on the offer.",
  ad_paywall_offer_mismatch: "The paywall may show a different product, trial, or recurring price from the ad.",
  renewal_disclosure_truncated: "Part of the billing or cancellation disclosure is cut off.",
  renewal_disclosure_unverified: "The renewal disclosure did not meet the presence threshold.",
  renewal_disclosure_too_small: "The renewal text falls below the ink-area or height minimum.",
  renewal_disclosure_area_borderline: "The renewal text area needs human review.",
  renewal_disclosure_low_contrast: "The disclosure falls below the minimum contrast ratio.",
  renewal_disclosure_contrast_borderline: "The disclosure contrast needs human review.",
  recurring_price_or_cadence_missing: "The recurring price or billing interval is missing.",
  recurring_price_or_cadence_unclear_at_original_size: "The recurring price or interval is unclear at original size.",
  zoom_did_not_confirm_disclosure: "The zoomed crop did not confirm the renewal terms.",
  paywall_renewal_conflicts_with_billing: "The paywall advertises a renewal that billing does not apply.",
};

export const explainFinding = (code: string) => findings[code] ?? `${code.replaceAll("_", " ")}.`;
export const percent = (value: number | null, digits = 0) => value === null ? "—" : `${(value * 100).toFixed(digits)}%`;
export const dollars = (value: number | null, digits = 2) => value === null ? "—" :
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);
