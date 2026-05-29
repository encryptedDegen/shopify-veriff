import {
  Badge,
  BlockStack,
  Button,
  InlineStack,
  Text,
  reactExtension,
  useApi,
  useMetafield,
} from "@shopify/ui-extensions-react/admin";

const target = "admin.order-details.block.render";

export default reactExtension(target, () => <OrderKycBlock />);

function OrderKycBlock() {
  const api = useApi(target);
  const status = String(useMetafield({ namespace: "kyc", key: "status" })?.value ?? "unverified");
  const required = String(useMetafield({ namespace: "kyc", key: "required" })?.value ?? "false") === "true";
  const deadline = useMetafield({ namespace: "kyc", key: "deadline_at" })?.value;
  const verifiedAt = useMetafield({ namespace: "kyc", key: "verified_at" })?.value;
  const fulfillmentAllowed = String(useMetafield({ namespace: "kyc", key: "fulfillment_allowed" })?.value ?? "false") === "true";

  return (
    <BlockStack gap="base">
      <InlineStack gap="base" blockAlignment="center">
        <Text fontWeight="bold">Veriff KYC</Text>
        <Badge tone={status === "verified" ? "success" : status === "pending" ? "attention" : "critical"}>{status}</Badge>
      </InlineStack>
      <Text>Required: {required ? "Yes" : "No"}</Text>
      <Text>Fulfillment allowed: {fulfillmentAllowed ? "Yes" : "No"}</Text>
      {deadline ? <Text>Deadline: {new Date(String(deadline)).toLocaleString()}</Text> : null}
      {verifiedAt ? <Text>Verified at: {new Date(String(verifiedAt)).toLocaleString()}</Text> : null}
      <Button onPress={() => api.navigation?.navigate?.("/app")}>Open KYC dashboard</Button>
    </BlockStack>
  );
}
