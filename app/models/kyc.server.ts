import type { KycCase, KycStatus, Shop, VeriffEvent } from "@prisma/client";
import prisma from "~/utils/db.server";

export const KYC_DEADLINE_DAYS = 30;

export type OrderCreatedInput = {
  shopDomain: string;
  customerId: string;
  orderId: string;
  orderName?: string | null;
  createdAt?: string | Date | null;
};

export type VeriffEventInput = {
  shopDomain: string;
  sessionId: string;
  action: string;
  eventId?: string | null;
  decisionStatus?: string | null;
  signatureValid: boolean;
  payload: unknown;
};

export function calculateDeadline(createdAt: Date = new Date()): Date {
  const deadline = new Date(createdAt);
  deadline.setDate(deadline.getDate() + KYC_DEADLINE_DAYS);
  return deadline;
}

export async function ensureShop(shopDomain: string): Promise<Shop> {
  return prisma.shop.upsert({
    where: { shop: shopDomain },
    create: { shop: shopDomain },
    update: {},
  });
}

export async function createOrUpdateOrderCase(input: OrderCreatedInput): Promise<KycCase> {
  const shop = await ensureShop(input.shopDomain);
  const createdAt = input.createdAt ? new Date(input.createdAt) : new Date();
  const deadlineAt = calculateDeadline(createdAt);

  return prisma.kycCase.upsert({
    where: {
      shopId_customerId_orderId: {
        shopId: shop.id,
        customerId: input.customerId,
        orderId: input.orderId,
      },
    },
    create: {
      shopId: shop.id,
      customerId: input.customerId,
      orderId: input.orderId,
      orderName: input.orderName,
      status: "pending",
      deadlineAt,
      fulfillmentAllowed: false,
    },
    update: {
      orderName: input.orderName,
      status: "pending",
      deadlineAt,
      fulfillmentAllowed: false,
    },
  });
}

export async function getLatestCaseForCustomer(shopDomain: string, customerId: string): Promise<KycCase | null> {
  const shop = await ensureShop(shopDomain);
  return prisma.kycCase.findFirst({
    where: { shopId: shop.id, customerId },
    orderBy: { createdAt: "desc" },
  });
}

export async function getCaseBySession(sessionId: string): Promise<(KycCase & { shop: Shop }) | null> {
  return prisma.kycCase.findUnique({
    where: { veriffSessionId: sessionId },
    include: { shop: true },
  });
}

export async function attachVeriffSession(args: {
  caseId: string;
  sessionId: string;
  verificationUrl: string;
}): Promise<KycCase> {
  return prisma.kycCase.update({
    where: { id: args.caseId },
    data: {
      status: "pending",
      veriffSessionId: args.sessionId,
      verificationUrl: args.verificationUrl,
    },
  });
}

export async function updateCaseStatus(args: {
  caseId: string;
  status: KycStatus;
  veriffPersonId?: string | null;
  verifiedAt?: Date | null;
  failedAt?: Date | null;
  expiredAt?: Date | null;
  fulfillmentAllowed?: boolean;
  manualOverride?: boolean;
}): Promise<KycCase> {
  return prisma.kycCase.update({
    where: { id: args.caseId },
    data: {
      status: args.status,
      veriffPersonId: args.veriffPersonId ?? undefined,
      verifiedAt: args.verifiedAt ?? undefined,
      failedAt: args.failedAt ?? undefined,
      expiredAt: args.expiredAt ?? undefined,
      fulfillmentAllowed: args.fulfillmentAllowed ?? args.status === "verified",
      manualOverride: args.manualOverride ?? undefined,
      reason: args.manualOverride ? "manual_override" : "webhook_update",
    },
  });
}

export async function recordVeriffEvent(input: VeriffEventInput): Promise<VeriffEvent> {
  const shop = await ensureShop(input.shopDomain);
  const kycCase = await prisma.kycCase.findUnique({ where: { veriffSessionId: input.sessionId } });
  const data = {
    shopId: shop.id,
    kycCaseId: kycCase?.id,
    eventId: input.eventId ?? undefined,
    sessionId: input.sessionId,
    action: input.action,
    decisionStatus: input.decisionStatus,
    payload: input.payload as object,
    signatureValid: input.signatureValid,
  };

  if (input.eventId) {
    return prisma.veriffEvent.upsert({
      where: { eventId: input.eventId },
      create: data,
      update: data,
    });
  }

  return prisma.veriffEvent.create({ data });
}

export async function enforceOnePersonPerCustomer(args: {
  shopId: string;
  customerId: string;
  personId: string;
  caseId: string;
}): Promise<void> {
  const existingPerson = await prisma.identityMatch.findUnique({
    where: { shopId_veriffPersonId: { shopId: args.shopId, veriffPersonId: args.personId } },
  });
  if (existingPerson && existingPerson.customerId !== args.customerId) {
    throw new Error("This Veriff identity is already attached to a different customer.");
  }

  const existingCustomer = await prisma.identityMatch.findUnique({
    where: { shopId_customerId: { shopId: args.shopId, customerId: args.customerId } },
  });
  if (existingCustomer && existingCustomer.veriffPersonId !== args.personId) {
    throw new Error("This customer is already attached to a different Veriff identity.");
  }

  await prisma.identityMatch.upsert({
    where: { shopId_veriffPersonId: { shopId: args.shopId, veriffPersonId: args.personId } },
    create: {
      shopId: args.shopId,
      veriffPersonId: args.personId,
      customerId: args.customerId,
      firstCaseId: args.caseId,
    },
    update: {
      customerId: args.customerId,
      firstCaseId: args.caseId,
    },
  });
}

export async function listCases(shopDomain: string, status?: KycStatus): Promise<KycCase[]> {
  const shop = await ensureShop(shopDomain);
  return prisma.kycCase.findMany({
    where: { shopId: shop.id, status },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });
}

export async function casesPastDeadline(now = new Date()): Promise<Array<KycCase & { shop: Shop }>> {
  return prisma.kycCase.findMany({
    where: {
      status: "pending",
      deadlineAt: { lt: now },
    },
    include: { shop: true },
  });
}
