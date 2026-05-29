import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { verifyVeriffSignature, type VeriffWebhookPayload } from "~/models/veriff.server";
import { handleVeriffDecision } from "~/services/verification.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-hmac-signature") ?? request.headers.get("x-veriff-signature");
  const signatureValid = verifyVeriffSignature(rawBody, signature);
  if (!signatureValid) {
    return json({ error: "Invalid Veriff signature" }, { status: 401 });
  }

  const payload = JSON.parse(rawBody) as VeriffWebhookPayload;
  const kycCase = await handleVeriffDecision({ payload, signatureValid });

  return json({ ok: true, caseId: kycCase?.id ?? null });
}
