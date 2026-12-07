import { IMAGE_LIMITS } from "../../../lib/image";
import { JevRequestError } from "../../../lib/jev";
import { VerificationInputError, verifyTrial } from "../../../lib/pipeline";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data;")) {
    return Response.json({ error: "Expected multipart/form-data" }, { status: 415 });
  }
  if (Number(request.headers.get("content-length")) > IMAGE_LIMITS.uploadBytes + 128 * 1024) {
    return Response.json({ error: "Paywall upload is too large" }, { status: 413 });
  }

  let form: FormData;
  let billing;
  try {
    form = await request.formData();
    const billingText = form.get("billing");
    if (typeof billingText !== "string") throw new Error("Missing billing");
    billing = JSON.parse(billingText);
  } catch {
    return Response.json({ error: "Expected a multipart request with JSON in the billing field" }, { status: 400 });
  }
  const adCopy = form.get("adCopy");
  const paywall = form.get("paywall");
  if (typeof adCopy !== "string" || !(paywall instanceof File)) {
    return Response.json({ error: "Expected the adCopy text and a paywall image file" }, { status: 400 });
  }
  if (paywall.size > IMAGE_LIMITS.uploadBytes) {
    return Response.json({ error: "Paywall upload is too large" }, { status: 413 });
  }

  try {
    const result = await verifyTrial({ adCopy, billing, paywall: Buffer.from(await paywall.arrayBuffer()) }, undefined, request.signal);
    return Response.json(result);
  } catch (error) {
    if (error instanceof VerificationInputError) return Response.json({ error: error.message }, { status: 400 });
    if (error instanceof JevRequestError) {
      return Response.json({ error: "TypeSafe verification failed", stage: error.stage }, { status: 502 });
    }
    console.error("[TrialProof] Verification unavailable", error instanceof Error ? error.name : "UnknownError");
    return Response.json({ error: "Verification is unavailable" }, { status: 500 });
  }
}
