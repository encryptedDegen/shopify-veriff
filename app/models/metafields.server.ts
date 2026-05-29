import type { KycStatus } from "@prisma/client";
import type { AdminGraphql } from "~/utils/shopify.server";

export const KYC_NAMESPACE = "kyc";

export type CustomerKycMetafields = {
  status: KycStatus;
  verified_at?: string;
  veriff_person_id?: string;
  latest_session_id?: string;
  deadline_at?: string;
  has_counted_order: boolean;
  first_order_id?: string;
};

export type OrderKycMetafields = {
  status: KycStatus;
  required: boolean;
  deadline_at?: string;
  verified_at?: string;
  veriff_session_id?: string;
  fulfillment_allowed: boolean;
};

type MetafieldInput = {
  ownerId: string;
  namespace: string;
  key: string;
  type: string;
  value: string;
};

type MetafieldsSetResponse = {
  data?: {
    metafieldsSet?: {
      userErrors: Array<{ field?: string[]; message: string; code?: string }>;
    };
  };
};

type MetafieldsQueryResponse = {
  data?: {
    node?: {
      metafields?: {
        nodes: Array<{ key: string; value: string }>;
      };
    };
  };
};

export function customerGid(id: string): string {
  return id.startsWith("gid://") ? id : `gid://shopify/Customer/${id}`;
}

export function orderGid(id: string): string {
  return id.startsWith("gid://") ? id : `gid://shopify/Order/${id}`;
}

function dateValue(date?: Date | string | null): string | undefined {
  if (!date) return undefined;
  return typeof date === "string" ? date : date.toISOString();
}

function metafield(ownerId: string, key: string, type: string, value: string): MetafieldInput {
  return { ownerId, namespace: KYC_NAMESPACE, key, type, value };
}

export async function setMetafields(admin: AdminGraphql, metafields: MetafieldInput[]): Promise<void> {
  if (metafields.length === 0) return;

  const response = await admin.graphql(
    `#graphql
      mutation SetKycMetafields($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          userErrors { field message code }
        }
      }
    `,
    { variables: { metafields } },
  );
  const payload = (await response.json()) as MetafieldsSetResponse;
  const errors = payload.data?.metafieldsSet?.userErrors ?? [];
  if (errors.length > 0) {
    throw new Error(`Unable to set KYC metafields: ${errors.map((error) => error.message).join(", ")}`);
  }
}

export async function setCustomerKycMetafields(
  admin: AdminGraphql,
  customerId: string,
  values: Partial<CustomerKycMetafields>,
): Promise<void> {
  const ownerId = customerGid(customerId);
  const fields: MetafieldInput[] = [];

  if (values.status) fields.push(metafield(ownerId, "status", "single_line_text_field", values.status));
  if (values.verified_at !== undefined) fields.push(metafield(ownerId, "verified_at", "date_time", values.verified_at));
  if (values.veriff_person_id !== undefined) fields.push(metafield(ownerId, "veriff_person_id", "single_line_text_field", values.veriff_person_id));
  if (values.latest_session_id !== undefined) fields.push(metafield(ownerId, "latest_session_id", "single_line_text_field", values.latest_session_id));
  if (values.deadline_at !== undefined) fields.push(metafield(ownerId, "deadline_at", "date_time", values.deadline_at));
  if (values.has_counted_order !== undefined) fields.push(metafield(ownerId, "has_counted_order", "boolean", String(values.has_counted_order)));
  if (values.first_order_id !== undefined) fields.push(metafield(ownerId, "first_order_id", "single_line_text_field", values.first_order_id));

  await setMetafields(admin, fields);
}

export async function setOrderKycMetafields(
  admin: AdminGraphql,
  orderId: string,
  values: Partial<OrderKycMetafields>,
): Promise<void> {
  const ownerId = orderGid(orderId);
  const fields: MetafieldInput[] = [];

  if (values.status) fields.push(metafield(ownerId, "status", "single_line_text_field", values.status));
  if (values.required !== undefined) fields.push(metafield(ownerId, "required", "boolean", String(values.required)));
  if (values.deadline_at !== undefined) fields.push(metafield(ownerId, "deadline_at", "date_time", values.deadline_at));
  if (values.verified_at !== undefined) fields.push(metafield(ownerId, "verified_at", "date_time", values.verified_at));
  if (values.veriff_session_id !== undefined) fields.push(metafield(ownerId, "veriff_session_id", "single_line_text_field", values.veriff_session_id));
  if (values.fulfillment_allowed !== undefined) fields.push(metafield(ownerId, "fulfillment_allowed", "boolean", String(values.fulfillment_allowed)));

  await setMetafields(admin, fields);
}

export async function getCustomerKycMetafields(admin: AdminGraphql, customerId: string): Promise<CustomerKycMetafields> {
  const response = await admin.graphql(
    `#graphql
      query CustomerKyc($id: ID!) {
        node(id: $id) {
          ... on Customer {
            metafields(first: 20, namespace: "kyc") { nodes { key value } }
          }
        }
      }
    `,
    { variables: { id: customerGid(customerId) } },
  );
  const payload = (await response.json()) as MetafieldsQueryResponse;
  const entries = Object.fromEntries((payload.data?.node?.metafields?.nodes ?? []).map((field) => [field.key, field.value]));

  return {
    status: (entries.status as KycStatus | undefined) ?? "unverified",
    verified_at: entries.verified_at,
    veriff_person_id: entries.veriff_person_id,
    latest_session_id: entries.latest_session_id,
    deadline_at: entries.deadline_at,
    has_counted_order: entries.has_counted_order === "true",
    first_order_id: entries.first_order_id,
  };
}

export function toDateMetafield(date?: Date | null): string | undefined {
  return dateValue(date);
}
