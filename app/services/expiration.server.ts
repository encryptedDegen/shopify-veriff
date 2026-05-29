import type { KycCase } from "@prisma/client";
import { casesPastDeadline, updateCaseStatus } from "~/models/kyc.server";
import { setCustomerKycMetafields, setOrderKycMetafields } from "~/models/metafields.server";
import { adminForShop } from "~/utils/shopify.server";

export async function expirePastDeadline(now = new Date()): Promise<KycCase[]> {
  const expiredCandidates = await casesPastDeadline(now);
  const expiredCases: KycCase[] = [];

  for (const kycCase of expiredCandidates) {
    const admin = await adminForShop(kycCase.shop.shop);
    const expiredAt = new Date();
    const updatedCase = await updateCaseStatus({
      caseId: kycCase.id,
      status: "expired",
      expiredAt,
      fulfillmentAllowed: false,
    });

    await setCustomerKycMetafields(admin, updatedCase.customerId, {
      status: "expired",
      latest_session_id: updatedCase.veriffSessionId ?? undefined,
      has_counted_order: true,
      first_order_id: updatedCase.orderId ?? undefined,
    });
    if (updatedCase.orderId) {
      await setOrderKycMetafields(admin, updatedCase.orderId, {
        status: "expired",
        required: true,
        fulfillment_allowed: false,
        veriff_session_id: updatedCase.veriffSessionId ?? undefined,
      });
    }

    expiredCases.push(updatedCase);
  }

  return expiredCases;
}
