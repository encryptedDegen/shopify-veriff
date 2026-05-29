import type { KycCase } from "@prisma/client";
import {
  attachVeriffSession,
  createOrUpdateOrderCase,
  enforceOnePersonPerCustomer,
  getCaseBySession,
  getLatestCaseForCustomer,
  recordVeriffEvent,
  updateCaseStatus,
} from "~/models/kyc.server";
import {
  setCustomerKycMetafields,
  setOrderKycMetafields,
  toDateMetafield,
} from "~/models/metafields.server";
import {
  createVeriffSession,
  getDecisionStatus,
  getPersonId,
  getSessionId,
  parseVendorData,
  type VeriffWebhookPayload,
} from "~/models/veriff.server";
import { adminForShop, type AdminGraphql } from "~/utils/shopify.server";

type ShopifyOrderWebhook = {
  admin_graphql_api_id?: string;
  id?: number | string;
  name?: string;
  created_at?: string;
  customer?: {
    id?: number | string;
    admin_graphql_api_id?: string;
  } | null;
};

function gidOrNumericCustomer(payload: ShopifyOrderWebhook): string | null {
  return payload.customer?.admin_graphql_api_id ?? (payload.customer?.id ? String(payload.customer.id) : null);
}

function gidOrNumericOrder(payload: ShopifyOrderWebhook): string | null {
  return payload.admin_graphql_api_id ?? (payload.id ? String(payload.id) : null);
}

export async function handleOrderCreated(admin: AdminGraphql, shopDomain: string, payload: ShopifyOrderWebhook): Promise<KycCase | null> {
  const customerId = gidOrNumericCustomer(payload);
  const orderId = gidOrNumericOrder(payload);
  if (!customerId || !orderId) return null;

  const kycCase = await createOrUpdateOrderCase({
    shopDomain,
    customerId,
    orderId,
    orderName: payload.name,
    createdAt: payload.created_at,
  });

  await setCustomerKycMetafields(admin, customerId, {
    status: "pending",
    deadline_at: toDateMetafield(kycCase.deadlineAt),
    has_counted_order: true,
    first_order_id: orderId,
  });
  await setOrderKycMetafields(admin, orderId, {
    status: "pending",
    required: true,
    deadline_at: toDateMetafield(kycCase.deadlineAt),
    fulfillment_allowed: false,
  });

  return kycCase;
}

export async function startVerification(args: {
  admin: AdminGraphql;
  shop: string;
  customerId: string;
  orderId?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}): Promise<{ case: KycCase; verificationUrl: string; sessionId: string }> {
  const existingCase = await getLatestCaseForCustomer(args.shop, args.customerId);
  const kycCase = existingCase ?? (await createOrUpdateOrderCase({
    shopDomain: args.shop,
    customerId: args.customerId,
    orderId: args.orderId ?? `customer-${args.customerId}`,
  }));

  if (kycCase.status === "verified" && kycCase.veriffSessionId && kycCase.verificationUrl) {
    return { case: kycCase, verificationUrl: kycCase.verificationUrl, sessionId: kycCase.veriffSessionId };
  }

  const session = await createVeriffSession({
    shop: args.shop,
    customerId: args.customerId,
    orderId: kycCase.orderId,
    firstName: args.firstName,
    lastName: args.lastName,
    email: args.email,
  });
  const updatedCase = await attachVeriffSession({ caseId: kycCase.id, sessionId: session.id, verificationUrl: session.url });

  await setCustomerKycMetafields(args.admin, args.customerId, {
    status: "pending",
    latest_session_id: session.id,
    deadline_at: toDateMetafield(updatedCase.deadlineAt),
  });
  if (updatedCase.orderId) {
    await setOrderKycMetafields(args.admin, updatedCase.orderId, {
      status: "pending",
      veriff_session_id: session.id,
      deadline_at: toDateMetafield(updatedCase.deadlineAt),
      required: true,
      fulfillment_allowed: false,
    });
  }

  return { case: updatedCase, verificationUrl: session.url, sessionId: session.id };
}

export async function handleVeriffDecision(args: {
  payload: VeriffWebhookPayload;
  signatureValid: boolean;
}): Promise<KycCase | null> {
  const sessionId = getSessionId(args.payload);
  if (!sessionId) throw new Error("Veriff webhook is missing a session id.");

  const vendorData = parseVendorData(args.payload);
  const existingCase = await getCaseBySession(sessionId);
  const shopDomain = existingCase?.shop.shop ?? vendorData.shop;
  if (!shopDomain) throw new Error("Veriff webhook could not be mapped to a shop.");

  const status = getDecisionStatus(args.payload).toLowerCase();
  await recordVeriffEvent({
    shopDomain,
    sessionId,
    action: args.payload.action ?? status,
    eventId: args.payload.id ?? `${sessionId}:${status}`,
    decisionStatus: status,
    signatureValid: args.signatureValid,
    payload: args.payload,
  });

  if (!existingCase) return null;

  const admin = await adminForShop(shopDomain);
  const personId = getPersonId(args.payload);

  if (["approved", "verified", "success"].includes(status)) {
    if (personId) {
      await enforceOnePersonPerCustomer({
        shopId: existingCase.shopId,
        customerId: existingCase.customerId,
        personId,
        caseId: existingCase.id,
      });
    }
    const verifiedAt = new Date();
    const updatedCase = await updateCaseStatus({
      caseId: existingCase.id,
      status: "verified",
      veriffPersonId: personId,
      verifiedAt,
      fulfillmentAllowed: true,
    });
    await setCustomerKycMetafields(admin, updatedCase.customerId, {
      status: "verified",
      verified_at: verifiedAt.toISOString(),
      veriff_person_id: personId,
      latest_session_id: sessionId,
      has_counted_order: true,
      first_order_id: updatedCase.orderId ?? undefined,
    });
    if (updatedCase.orderId) {
      await setOrderKycMetafields(admin, updatedCase.orderId, {
        status: "verified",
        verified_at: verifiedAt.toISOString(),
        veriff_session_id: sessionId,
        required: true,
        fulfillment_allowed: true,
      });
    }
    return updatedCase;
  }

  if (["declined", "failed", "resubmission_requested", "abandoned", "expired"].includes(status)) {
    const failedStatus = status === "expired" ? "expired" : "failed";
    const now = new Date();
    const updatedCase = await updateCaseStatus({
      caseId: existingCase.id,
      status: failedStatus,
      failedAt: failedStatus === "failed" ? now : null,
      expiredAt: failedStatus === "expired" ? now : null,
      fulfillmentAllowed: false,
    });
    await setCustomerKycMetafields(admin, updatedCase.customerId, {
      status: failedStatus,
      latest_session_id: sessionId,
      has_counted_order: true,
      first_order_id: updatedCase.orderId ?? undefined,
    });
    if (updatedCase.orderId) {
      await setOrderKycMetafields(admin, updatedCase.orderId, {
        status: failedStatus,
        veriff_session_id: sessionId,
        required: true,
        fulfillment_allowed: false,
      });
    }
    return updatedCase;
  }

  return existingCase;
}

export async function manualOverride(admin: AdminGraphql, caseId: string): Promise<KycCase> {
  const verifiedAt = new Date();
  const updatedCase = await updateCaseStatus({
    caseId,
    status: "verified",
    verifiedAt,
    fulfillmentAllowed: true,
    manualOverride: true,
  });
  await setCustomerKycMetafields(admin, updatedCase.customerId, {
    status: "verified",
    verified_at: verifiedAt.toISOString(),
    has_counted_order: true,
    first_order_id: updatedCase.orderId ?? undefined,
  });
  if (updatedCase.orderId) {
    await setOrderKycMetafields(admin, updatedCase.orderId, {
      status: "verified",
      verified_at: verifiedAt.toISOString(),
      required: true,
      fulfillment_allowed: true,
    });
  }
  return updatedCase;
}
