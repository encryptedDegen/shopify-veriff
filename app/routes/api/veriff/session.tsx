import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { startVerification } from "~/services/verification.server";
import { adminForShop, authenticate, type AdminGraphql } from "~/utils/shopify.server";

type SessionRequestBody = {
  shop?: string;
  customerId?: string;
  orderId?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
};

async function adminFromRequest(request: Request, shop?: string): Promise<{ admin: AdminGraphql; shop: string }> {
  if (shop) {
    return { admin: await adminForShop(shop), shop };
  }

  const authenticated = await authenticate.admin(request);
  return { admin: authenticated.admin, shop: authenticated.session.shop };
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  const body = (await request.json()) as SessionRequestBody;
  if (!body.customerId) {
    return json({ error: "customerId is required" }, { status: 400 });
  }

  const { admin, shop } = await adminFromRequest(request, body.shop);
  const result = await startVerification({
    admin,
    shop,
    customerId: body.customerId,
    orderId: body.orderId,
    firstName: body.firstName,
    lastName: body.lastName,
    email: body.email,
  });

  return json({
    sessionId: result.sessionId,
    verificationUrl: result.verificationUrl,
    status: result.case.status,
    deadlineAt: result.case.deadlineAt?.toISOString(),
  });
}
