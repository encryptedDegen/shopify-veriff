import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { expirePastDeadline } from "~/services/expiration.server";

function assertSchedulerSecret(request: Request): void {
  const expected = process.env.SHOPIFY_API_SECRET;
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!expected || token !== expected) {
    throw new Response("Unauthorized", { status: 401 });
  }
}

export async function loader({ request }: LoaderFunctionArgs) {
  assertSchedulerSecret(request);
  const expired = await expirePastDeadline();
  return json({ expired: expired.length, caseIds: expired.map((kycCase) => kycCase.id) });
}

export async function action({ request }: ActionFunctionArgs) {
  assertSchedulerSecret(request);
  const expired = await expirePastDeadline();
  return json({ expired: expired.length, caseIds: expired.map((kycCase) => kycCase.id) });
}
