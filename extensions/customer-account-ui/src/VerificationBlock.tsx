import {
  Banner,
  BlockStack,
  Button,
  InlineStack,
  Text,
  reactExtension,
  useApi,
  useCustomer,
  useMetafield,
  useOrder,
} from "@shopify/ui-extensions-react/customer-account";
import { useMemo, useState } from "react";

type KycStatus = "unverified" | "pending" | "verified" | "failed" | "expired";

const target = "customer-account.order-status.block.render";

export default reactExtension(target, () => <VerificationBlock />);

function daysUntil(deadline?: string): string | null {
  if (!deadline) return null;
  const diff = new Date(deadline).getTime() - Date.now();
  if (Number.isNaN(diff)) return null;
  const days = Math.max(0, Math.ceil(diff / 86_400_000));
  return `${days} day${days === 1 ? "" : "s"}`;
}

function VerificationBlock() {
  const api = useApi();
  const customer = useCustomer();
  const order = useOrder();
  const statusField = useMetafield({ namespace: "kyc", key: "status" });
  const sessionField = useMetafield({ namespace: "kyc", key: "latest_session_id" });
  const deadlineField = useMetafield({ namespace: "kyc", key: "deadline_at" });
  const [loading, setLoading] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const status = ((statusField?.value as KycStatus | undefined) ?? "unverified") as KycStatus;
  const deadline = deadlineField?.value ? String(deadlineField.value) : undefined;
  const remaining = useMemo(() => daysUntil(deadline), [deadline]);

  if (dismissed || status === "verified") {
    return status === "verified" ? <Banner tone="success" title="Identity verified">Your order is cleared for fulfillment.</Banner> : null;
  }

  async function startVerification() {
    if (!customer?.id) return;
    setLoading(true);
    try {
      const response = await fetch("/api/veriff/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shop: api.shop.myshopifyDomain,
          customerId: customer.id,
          orderId: order?.id,
          email: customer.email,
          firstName: customer.firstName,
          lastName: customer.lastName,
        }),
      });
      const payload = (await response.json()) as { verificationUrl?: string; error?: string };
      if (!response.ok || !payload.verificationUrl) {
        throw new Error(payload.error ?? "Unable to create verification session");
      }
      open(payload.verificationUrl, "_blank", "noopener,noreferrer");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Banner tone={status === "failed" || status === "expired" ? "critical" : "warning"} title="Identity verification required">
      <BlockStack spacing="base">
        <Text>
          {status === "pending" && sessionField?.value
            ? "Continue your Veriff identity check to release this order for fulfillment."
            : "Start a Veriff identity check to release this order for fulfillment."}
          {remaining ? ` Deadline: ${remaining}.` : ""}
        </Text>
        <InlineStack spacing="base">
          <Button loading={loading} onPress={startVerification} kind="primary">
            {status === "pending" && sessionField?.value ? "Continue verification" : "Start verification"}
          </Button>
          <Button onPress={() => setDismissed(true)}>I&apos;ll do it later</Button>
        </InlineStack>
      </BlockStack>
    </Banner>
  );
}
