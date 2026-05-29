import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { handleOrderCreated } from "~/services/verification.server";
import prisma from "~/utils/db.server";
import { adminForShop, authenticate, type AdminGraphql } from "~/utils/shopify.server";

export async function action({ request }: ActionFunctionArgs) {
  const { topic, shop, payload, admin } = await authenticate.webhook(request);

  if (topic === "APP_UNINSTALLED") {
    await prisma.shop.updateMany({
      where: { shop },
      data: { accessToken: null, uninstalledAt: new Date() },
    });
    return json({ ok: true });
  }

  if (topic === "ORDERS_CREATE") {
    const adminClient: AdminGraphql = admin ?? (await adminForShop(shop));
    const kycCase = await handleOrderCreated(adminClient, shop, payload as object);
    return json({ ok: true, caseId: kycCase?.id ?? null });
  }

  return json({ ok: true, ignored: topic });
}
