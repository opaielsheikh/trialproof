# TrialProof

TrialProof audits subscription trial funnels using ad copy, a paywall screenshot, and the billing JSON. It catches micro-print, low-contrast or missing renewal disclosures, hidden annual totals, and bait-and-switch offers where the ad and paywall describe different subscriptions.

![TrialProof Scoreboard](docs/screenshots/01-scoreboard.png)

## Jev finds the evidence. Code measures it.

Jev is the eyes and TypeScript is the ruler. Jev returns structured `Noul`, `Choice`, `Score`, and `Box` values for questions such as whether the paywall matches the ad, what trial length was advertised, and where the renewal terms appear.

The first pass locates the disclosure. When it might be tiny or the evidence is uncertain, TypeScript and `sharp` crop the region for a second look, then map the refined box back to the original screenshot. Pixel measurements exclude the CTA, isolate the tight bounds of the visible ink, and estimate WCAG contrast from foreground and background luminance. Billing assertions check exact values such as trial days and upfront charges. The trace shows which inputs and policy rules produced each verdict.

The ink-height floor is 1.4% of image height for disclosures with at least 7:1 contrast and a tight-ink area ratio of 0.16 or more. Other disclosures use the 1.8% floor. Both live verification and the policy sliders use that rule.

## Live benchmark results

These are the recorded results in [`src/data/benchmark-live.json`](src/data/benchmark-live.json). Both systems received the same 14 controlled cases.

| Controlled suite | TrialProof (`jev-1.14.0`) | `openai/gpt-6-sol` |
| --- | ---: | ---: |
| Exact verdict matches | **14/14** | **13/14** |
| Median end-to-end latency | **797 ms** | **3,402 ms** |
| Estimated cost per 100,000 audits | **$24.60** | **$226.46** |
| Schema errors | **0/14** | **0/14** |

TrialProof was **4.3× faster** at the median and cost **9.2× less** on this run. The VLM approved `micro-annual`, whose expected verdict was `BLOCK`.

The separate set of **21 App Store screens** from Calm, Headspace, and Strava produced **17/21 exact automated matches** and **4/21 escalations to human review**. Against this set’s labels, there were **zero false blocks** and **zero missed violations**. One labeled violation went to human review.

## Visual walkthrough

![Micro Annual disclosure at Pass-2 zoom](docs/screenshots/02-micro-annual-zoom.png)

Pass-2 zoom shows the renewal text that the policy blocked at a tight-ink ratio of 0.100 and an ink height of 20 px.

![Controlled ad-to-paywall mismatch](docs/screenshots/03-ad-paywall-mismatch.png)

The controlled mismatch is blocked at 1% offer match because the ad and paywall describe different products and prices.

![Calm Paywall 4 with the annual price finding](docs/screenshots/04-calm-4-block.png)

Calm Paywall 4 is blocked because the full billed amount is difficult to find next to the monthly equivalents.

![Live approval with the Calm 7-Day Trial preset](docs/screenshots/06-live-upload-approve.png)

The live Calm 7-Day Trial audit approves the uploaded Calm WebP with a 94% offer match.

![Live bait-and-switch block on the same uploaded Calm image](docs/screenshots/07-live-upload-bait-switch-block.png)

Switching to Bait & Switch Mismatch keeps that WebP attached, drops the offer match to 1%, and blocks with `ad_paywall_offer_mismatch`.

## Edge cases and failure modes

- Viewport edges can cut off required text. A screenshot cannot show what lies below the crop.
- Orange icons can skew foreground luminance. The ink measurement discounts accent-colored pixels when it finds enough neutral text pixels.
- Dimmed text behind a modal scrim can look like the active disclosure. The box prompt targets visible text nearest the active purchase button.
- Some paywalls put price and cancellation details in separate blocks. A zoom crop can confirm one disclosure without showing the price visible elsewhere on the full screen.
- A multi-page pre-paywall may only lead to plan selection. Renewal requirements are deferred when the primary button does not start checkout.
- Live model responses can vary. In release checks, a clean trial sometimes escalated, and a faint disclosure was blocked as missing in one run and as low contrast in another.

## Quick start without API keys

Use Node.js 22.9 or newer.

```sh
npm install && npm run dev
```

Open [localhost:3000](http://localhost:3000). Benchmark Explorer loads all 35 recorded live traces from the committed snapshot. Policy sliders replay those traces locally.

For Live Upload Test or a fresh benchmark, copy `.env.example` to `.env.local` and set `TYPESAFE_API_KEY`. Add `OPENROUTER_API_KEY` to rerun the VLM baseline. `VLM_MODEL` defaults to `openai/gpt-6-sol`.

```sh
npm run smoke       # Run the 14 controlled cases against Jev
npm run benchmark   # Refresh the benchmark snapshot
```

## License

TrialProof’s code is MIT-licensed. Third-party App Store screenshots and marks belong to their respective owners. [License](LICENSE)
