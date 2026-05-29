import crypto from "node:crypto";
import { appUrl, requireEnv } from "~/utils/env.server";

export type VeriffSessionInput = {
  shop: string;
  customerId: string;
  orderId?: string | null;
  vendorData?: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
};

export type VeriffSession = {
  id: string;
  url: string;
  status?: string;
};

export type VeriffWebhookPayload = {
  id?: string;
  action?: string;
  verification?: {
    id?: string;
    status?: string;
    code?: number;
    reason?: string;
    person?: { id?: string };
    vendorData?: string;
  };
  sessionId?: string;
  status?: string;
  person?: { id?: string };
  vendorData?: string;
};

type VeriffCreateResponse = {
  status: string;
  verification?: {
    id?: string;
    url?: string;
    status?: string;
  };
};

function veriffBaseUrl(): string {
  return (process.env.VERIFF_BASE_URL ?? "https://stationapi.veriff.com").replace(/\/$/, "");
}

export function signVeriffPayload(rawBody: string): string {
  return crypto.createHmac("sha256", requireEnv("VERIFF_API_SECRET")).update(rawBody).digest("hex");
}

export function verifyVeriffSignature(rawBody: string, signature: string | null): boolean {
  if (!signature) return false;
  const expected = signVeriffPayload(rawBody);
  const signatureBuffer = Buffer.from(signature, "hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  return signatureBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(signatureBuffer, expectedBuffer);
}

export async function createVeriffSession(input: VeriffSessionInput): Promise<VeriffSession> {
  const vendorData = input.vendorData ?? JSON.stringify({ shop: input.shop, customerId: input.customerId, orderId: input.orderId });
  const response = await fetch(`${veriffBaseUrl()}/v1/sessions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-AUTH-CLIENT": requireEnv("VERIFF_API_KEY"),
    },
    body: JSON.stringify({
      verification: {
        callback: appUrl("/api/veriff/webhook"),
        person: {
          firstName: input.firstName ?? undefined,
          lastName: input.lastName ?? undefined,
        },
        vendorData,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`Veriff session creation failed with HTTP ${response.status}: ${await response.text()}`);
  }

  const payload = (await response.json()) as VeriffCreateResponse;
  const verification = payload.verification;
  if (!verification?.id || !verification.url) {
    throw new Error(`Veriff session creation returned an invalid response: ${JSON.stringify(payload)}`);
  }

  return { id: verification.id, url: verification.url, status: verification.status };
}

export function getSessionId(payload: VeriffWebhookPayload): string | undefined {
  return payload.verification?.id ?? payload.sessionId;
}

export function getDecisionStatus(payload: VeriffWebhookPayload): string {
  return payload.verification?.status ?? payload.status ?? payload.action ?? "unknown";
}

export function getPersonId(payload: VeriffWebhookPayload): string | undefined {
  return payload.verification?.person?.id ?? payload.person?.id;
}

export function parseVendorData(payload: VeriffWebhookPayload): { shop?: string; customerId?: string; orderId?: string } {
  const vendorData = payload.verification?.vendorData ?? payload.vendorData;
  if (!vendorData) return {};
  try {
    return JSON.parse(vendorData) as { shop?: string; customerId?: string; orderId?: string };
  } catch {
    return {};
  }
}
