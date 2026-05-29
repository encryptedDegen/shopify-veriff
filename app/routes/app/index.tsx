import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, useLoaderData, useNavigation } from "@remix-run/react";
import type { KycStatus } from "@prisma/client";
import {
  Badge,
  BlockStack,
  Button,
  Card,
  DataTable,
  InlineStack,
  Layout,
  Page,
  Select,
  Text,
} from "@shopify/polaris";
import { listCases } from "~/models/kyc.server";
import { manualOverride, startVerification } from "~/services/verification.server";
import { authenticate } from "~/utils/shopify.server";

const statusOptions = [
  { label: "All", value: "" },
  { label: "Pending", value: "pending" },
  { label: "Verified", value: "verified" },
  { label: "Failed", value: "failed" },
  { label: "Expired", value: "expired" },
  { label: "Unverified", value: "unverified" },
];

function isKycStatus(value: string | null): value is KycStatus {
  return value === "unverified" || value === "pending" || value === "verified" || value === "failed" || value === "expired";
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  const cases = await listCases(session.shop, isKycStatus(status) ? status : undefined);

  return json({
    shop: session.shop,
    status: status ?? "",
    cases: cases.map((kycCase) => ({
      id: kycCase.id,
      customerId: kycCase.customerId,
      orderId: kycCase.orderId,
      orderName: kycCase.orderName,
      status: kycCase.status,
      deadlineAt: kycCase.deadlineAt?.toISOString() ?? null,
      verifiedAt: kycCase.verifiedAt?.toISOString() ?? null,
      fulfillmentAllowed: kycCase.fulfillmentAllowed,
      verificationUrl: kycCase.verificationUrl,
      updatedAt: kycCase.updatedAt.toISOString(),
    })),
  });
}

export async function action({ request }: ActionFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");
  const caseId = String(formData.get("caseId") ?? "");
  const customerId = String(formData.get("customerId") ?? "");
  const orderId = String(formData.get("orderId") ?? "");

  if (intent === "override" && caseId) {
    await manualOverride(admin, caseId);
  }

  if (intent === "resend" && customerId) {
    await startVerification({ admin, shop: session.shop, customerId, orderId: orderId || undefined });
  }

  return redirect("/app");
}

export default function AdminDashboard() {
  const { cases, status } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state !== "idle";
  const rows = cases.map((kycCase) => [
    kycCase.orderName ?? kycCase.orderId ?? "-",
    kycCase.customerId,
    <Badge key={`${kycCase.id}-status`} tone={kycCase.status === "verified" ? "success" : kycCase.status === "pending" ? "attention" : "critical"}>{kycCase.status}</Badge>,
    kycCase.deadlineAt ? new Date(kycCase.deadlineAt).toLocaleString() : "-",
    kycCase.fulfillmentAllowed ? "Yes" : "No",
    <InlineStack key={`${kycCase.id}-actions`} gap="200">
      <Form method="post">
        <input type="hidden" name="intent" value="override" />
        <input type="hidden" name="caseId" value={kycCase.id} />
        <Button submit size="slim" disabled={isSubmitting || kycCase.status === "verified"}>Manual override</Button>
      </Form>
      <Form method="post">
        <input type="hidden" name="intent" value="resend" />
        <input type="hidden" name="customerId" value={kycCase.customerId} />
        <input type="hidden" name="orderId" value={kycCase.orderId ?? ""} />
        <Button submit size="slim" disabled={isSubmitting || kycCase.status === "verified"}>Resend link</Button>
      </Form>
    </InlineStack>,
  ]);

  return (
    <Page title="Veriff KYC">
      <Layout>
        <Layout.Section>
          <Card>
            <BlockStack gap="400">
              <Text as="p" variant="bodyMd">
                Customer metafields are the live source of truth. Order metafields are immutable snapshots used by admin views and fulfillment checks.
              </Text>
              <Form method="get">
                <InlineStack gap="300" blockAlign="end">
                  <Select label="KYC status" name="status" options={statusOptions} value={status} onChange={() => undefined} />
                  <Button submit>Filter</Button>
                </InlineStack>
              </Form>
              <DataTable
                columnContentTypes={["text", "text", "text", "text", "text", "text"]}
                headings={["Order", "Customer", "Status", "Deadline", "Fulfillment", "Actions"]}
                rows={rows}
              />
            </BlockStack>
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
