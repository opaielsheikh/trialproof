# TrialProof

TrialProof verifies a subscription trial across ad copy, a flattened paywall screenshot, and the billing and entitlement record. The result includes a verdict, findings, Jev responses, screenshot measurements, zoom triggers, latency, token usage, and estimated cost.

## Run locally

Use Node.js 22.9 or newer. Set `TYPESAFE_API_KEY` in your environment or in `.env.local`.

```sh
npm install
npm run typecheck
npm run build
npm run smoke
```

The smoke suite renders 12 synthetic paywalls to `fixtures/`, calls Jev, prints the results, and writes `fixtures/smoke-audit.json`. It exits nonzero on failed verdicts, missing expected findings, or API errors. To render the fixtures without API calls, run `npm run smoke -- --fixtures-only`.

## API

Run `npm run dev`. Send a multipart POST to `/api/verify` with the `adCopy` text, the `paywall` image file, and a `billing` JSON string.

```sh
curl http://localhost:3000/api/verify \
  --form-string 'adCopy=Start a 3-day free trial with distraction blocking. Then $8.99 per month until cancelled.' \
  --form 'paywall=@fixtures/clean-3-day.png' \
  --form-string 'billing={"trialDays":3,"upfrontChargeCents":0,"autoRenews":true,"cancelMethod":"Account settings","unlockedFeatures":["Distraction blocking"]}'
```

Policy and the pinned model live in `src/lib/policy.ts`. The contrast result estimates foreground and background luminance from flattened screenshot pixels inside the detected disclosure. The zoom pass checks whether the cropped text states the renewal terms. Area and contrast still use the original screenshot.

## Benchmark workspace

Run `npm run dev` and open [localhost:3000](http://localhost:3000). Benchmark Explorer uses the benchmark export for policy previews. Live Upload Test sends a PNG or JPEG with ad copy and billing to the existing verification endpoint.

Run `npm run benchmark` to refresh `src/data/benchmark-live.json`. The exporter benchmarks the 12 synthetic fixtures with Jev and audits images from `real-samples/`. Define trusted sample inputs in `real-samples/manifest.json` as an array of `{ "filename", "adCopy", "billing", "expectedVerdict" }` records or as an object keyed by filename. Sample images without a manifest entry use assumed ad and billing inputs and have no accuracy label. Animated WebP samples use the first frame.

Set `OPENROUTER_API_KEY` to run the same 12 synthetic fixtures against OpenRouter. `VLM_MODEL` defaults to `openai/gpt-6-sol`. The exporter reads metered cost when available and uses the configured default model's token rates when usage omits cost. A failed refresh produces a nonzero exit status and preserves fixture evidence from the latest matching `fixtures/smoke-audit.json` for connection failures, labelled as recorded live evidence.
