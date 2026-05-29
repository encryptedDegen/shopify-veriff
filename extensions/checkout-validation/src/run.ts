import type { FunctionRunResult, Input } from "./generated/api";

const NO_ERRORS: FunctionRunResult = { errors: [] };

export function run(input: Input): FunctionRunResult {
  const customer = input.cart.buyerIdentity?.customer;
  if (!customer) return NO_ERRORS;

  const status = customer.status?.value ?? "unverified";
  const hasCountedOrder = customer.hasCountedOrder?.value === "true";
  const hasExistingOrder = Boolean(customer.firstOrderId?.value);

  if (hasCountedOrder) {
    return block("You already have a counted order. Complete identity verification before placing another order.");
  }

  if (status === "pending" && hasExistingOrder) {
    return block("Your identity verification is pending for an existing order. Please complete it before checking out again.");
  }

  if ((status === "expired" || status === "failed") && hasExistingOrder) {
    return block("Your previous identity verification must be resolved before placing another order.");
  }

  return NO_ERRORS;
}

function block(message: string): FunctionRunResult {
  return {
    errors: [
      {
        localizedMessage: message,
        target: "cart",
      },
    ],
  };
}
