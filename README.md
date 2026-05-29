# Shopify Veriff KYC Integration

Remix-based embedded Shopify app for adding Veriff KYC to a Shopify store after checkout. The intended flow is:

1. A customer completes checkout.
2. The app creates a KYC case with a 30-day deadline.
3. The order is marked as blocked for fulfillment until Veriff approves the customer.
4. The customer can verify immediately or later from their customer account page.
5. Admin users can review/filter KYC cases and only ship verified orders.
6. Future purchases are blocked when the customer already has a counted order or unresolved KYC case.

## What is included

- Embedded admin dashboard: `app/routes/app/index.tsx`
- Veriff session API: `POST /api/veriff/session`
- Veriff webhook handler: `POST /api/veriff/webhook`
- Shopify webhook handler: `POST /api/shopify/webhooks`
- Expiration endpoint for schedulers: `GET|POST /api/expiration`
- Prisma models for shops, KYC cases, Veriff events, and identity matches
- Customer Account UI extension for starting/continuing verification
- Admin block extension for order-level KYC visibility
- Cart and Checkout Validation Function for purchase blocking

## Repository layout

```text
app/
  models/                  Database, Veriff, and Shopify metafield helpers
  routes/api/veriff/        Veriff session + webhook endpoints
  routes/api/shopify/       Shopify webhook endpoint
  routes/api/expiration.tsx Expiration job endpoint
  routes/app/index.tsx      Admin KYC dashboard
  services/                 KYC workflow and expiration logic
extensions/
  admin-block/              Shopify Admin order block extension
  checkout-validation/      Cart and Checkout Validation Function
  customer-account-ui/      Customer account verification UI
prisma/schema.prisma        Database schema
shopify.app.toml            Shopify app config, scopes, and webhook subscriptions
```

## Requirements

- Node.js 20.10 or newer, matching `package.json`.
- Latest Shopify CLI.
- A Shopify development store.
- A Veriff account with API key/secret.
- A public HTTPS app URL for webhook-driven flows. `shopify app dev` provides a tunnel by default.

Install or update Shopify CLI:

```bash
npm install -g @shopify/cli@latest
shopify version
```

## Environment variables

Copy the example file and fill it in:

```bash
cp .env.example .env
```

```bash
SHOPIFY_API_KEY=
SHOPIFY_API_SECRET=
SHOPIFY_APP_URL=
DATABASE_URL="file:./dev.sqlite"
VERIFF_API_KEY=
VERIFF_API_SECRET=
VERIFF_BASE_URL=https://stationapi.veriff.com
```

Notes:

- `SHOPIFY_APP_URL` must be the same public base URL used by Shopify and Veriff callbacks.
- During `shopify app dev`, Shopify can update app URLs automatically when `automatically_update_urls_on_dev = true` is set in `shopify.app.toml`.
- `shopify.app.toml` intentionally uses `https://example.com` as a valid placeholder URL because Shopify CLI validates this file before some commands. Replace it through Shopify CLI/dev configuration or edit it to your deployed HTTPS URL before production deploy.
- `/api/expiration` uses `Authorization: Bearer $SHOPIFY_API_SECRET` so a scheduler can call it without another secret.

## Local setup

From the project root:

```bash
npm install
npx prisma db push
npm run prisma:generate
npm run prisma:validate
npm run typecheck
npm run build
```

Why `prisma db push` is required: this repository currently has `prisma/schema.prisma` but no committed Prisma migrations. Without `db push` or a migration, a fresh SQLite database will not have the required tables.

Run the Shopify app locally:

```bash
npm run dev
```

This runs `shopify app dev`, which is the main local path for testing the embedded app and extensions against a development store.

## Extension verification

The root `npm run typecheck` only covers `app/**/*.ts` and `app/**/*.tsx`. It does not typecheck every extension file.

The checkout validation function is scaffolded but not build-verified yet. The current source exists in `extensions/checkout-validation/src/run.ts`, but the project does not include a real TypeScript-to-WASM Shopify Function compiler pipeline. The extension package intentionally fails fast instead of recursively calling `shopify app function build`.

Current command and expected result:

```bash
npm --prefix extensions/checkout-validation run build
```

Expected: fails with a message telling you to add a real Shopify Function build toolchain before deploy.

Do not deploy the checkout validation function until this is replaced with a real compiler command that emits `extensions/checkout-validation/dist/function.wasm`.

The UI extensions use Shopify's `[[extensions]]` TOML format and are normally bundled and previewed through Shopify CLI during `shopify app dev` / `shopify app deploy`.

## Shopify app setup

`shopify.app.toml` defines the app name, embedded mode, scopes, auth callbacks, webhook subscriptions, and dev URL behavior.

Important setup items:

1. Create or connect the app in Shopify Partners / Dev Dashboard.
2. Confirm the app credentials match `.env`.
3. Confirm `SHOPIFY_APP_URL` points to the active HTTPS tunnel or deployed host.
4. Confirm `application_url` and `auth.redirect_urls` in `shopify.app.toml` point to the same deployed HTTPS host before production deploy. The committed `https://example.com` values are placeholders for CLI validation.
5. Run `npm run dev` and install the app on your development store.
6. Deploy production config and extensions with:

```bash
shopify app deploy
```

Current Shopify CLI behavior to know:

- `shopify app dev` applies config to the development store automatically.
- Production config and extensions are versioned/released through `shopify app deploy`.
- `shopify app config push` is deprecated/removed in current workflows.
- `shopify app dev --use-localhost` is not suitable for webhook-driven flows because Veriff and Shopify webhooks require a reachable HTTPS URL.

## Shopify scopes

`shopify.app.toml` currently declares:

```text
read_customers,write_customers,read_orders,write_orders,read_metaobjects,write_metaobjects,read_products
```

`app/utils/shopify.server.ts` currently requests:

```text
read_customers,write_customers,read_orders,write_orders,read_products
```

Before production, align these two scope lists so the app config and runtime auth request the same access scopes.

## Shopify webhooks

Configured in `shopify.app.toml`:

- `orders/create` → `/api/shopify/webhooks`
- `app/uninstalled` → `/api/shopify/webhooks`

The order webhook creates/updates a KYC case, writes customer/order metafields, and marks fulfillment as blocked until verification succeeds.

For production, deploy config with `shopify app deploy` and confirm webhook delivery in Shopify.

## Veriff setup

In Veriff:

1. Create or open your Veriff integration.
2. Copy API credentials into `.env`.
3. Configure the Decision Webhook URL:

```text
$SHOPIFY_APP_URL/api/veriff/webhook
```

4. Ensure the endpoint is public HTTPS. Veriff webhooks do not support custom local-only ports.
5. Test a session and verify the app receives the decision webhook.

The app creates Veriff sessions through `app/models/veriff.server.ts` and correlates them to Shopify data through Veriff vendor data.

Webhook security:

- The route validates `x-hmac-signature` or `x-veriff-signature` using `VERIFF_API_SECRET`.
- Signature verification uses the raw request body.
- If your Veriff account sends different signature headers, update `app/routes/api/veriff/webhook.tsx` and `app/models/veriff.server.ts` before production.

## Metafields

Customer metafields are the live source of truth in namespace `kyc`:

| Key | Purpose |
| --- | --- |
| `status` | `unverified`, `pending`, `verified`, `failed`, or `expired` |
| `verified_at` | Approval timestamp |
| `veriff_person_id` | Veriff identity/person reference |
| `latest_session_id` | Latest Veriff session ID |
| `deadline_at` | 30-day verification deadline |
| `has_counted_order` | Whether the customer has consumed the one-person allowance |
| `first_order_id` | Order associated with the allowance |

Order metafields are per-order fulfillment snapshots in namespace `kyc`:

| Key | Purpose |
| --- | --- |
| `status` | KYC status for the order |
| `required` | Whether KYC is required |
| `deadline_at` | Order verification deadline |
| `verified_at` | When the order became eligible to fulfill |
| `veriff_session_id` | Veriff session tied to the order |
| `fulfillment_allowed` | Whether operations should ship the order |

Before enabling checkout enforcement in production, create metafield definitions for these customer/order metafields in Shopify. If you use TOML-managed app-owned metafields, remember Shopify's TOML support is for `$app`-scoped app-owned definitions; merchant-owned definitions should be created through Admin GraphQL or the Shopify admin.

## Runtime flow

1. Shopify sends `orders/create` to `/api/shopify/webhooks`.
2. The app creates or updates a `KycCase` with a 30-day deadline.
3. Customer and order `kyc` metafields are set to `pending` and `fulfillment_allowed=false`.
4. The Customer Account UI extension prompts the customer to start or continue Veriff.
5. `POST /api/veriff/session` creates a Veriff session and stores the session URL/ID.
6. Veriff posts a decision to `/api/veriff/webhook`.
7. Approved decisions mark the customer/order `verified` and set `fulfillment_allowed=true`.
8. Failed, declined, abandoned, or expired decisions keep fulfillment blocked.
9. `/api/expiration` expires pending cases after the 30-day deadline.

## Purchase blocking rules

The checkout validation function reads customer metafields and blocks checkout when:

- `kyc.has_counted_order` is `true`.
- `kyc.status` is `pending` and `kyc.first_order_id` exists.
- `kyc.status` is `failed` or `expired` and `kyc.first_order_id` exists.

This enforces the current business rule: a customer may order only when they have no counted order. Verification is required for shipment, not for the first checkout.

After adding a real Function build toolchain and deploying successfully, activate the validation rule in Shopify admin under checkout rules for the target store.

## Customer account UI caveat

`extensions/customer-account-ui/src/VerificationBlock.tsx` currently calls:

```ts
fetch("/api/veriff/session", ...)
```

In a real customer account extension, a relative URL may resolve against Shopify's customer account origin rather than your app backend unless the extension/runtime provides the expected routing. Before production, verify this in a development store. If it fails, expose the backend through an app proxy or use an explicitly configured app endpoint that is allowed by the extension network policy.

Customer account UI extensions require Shopify's new customer accounts experience, not legacy customer accounts.

## Admin dashboard caveat

`app/routes/app/index.tsx` includes a KYC status filter, but the Polaris `Select` is controlled by loader state and does not keep local state on change. If filtering is needed operationally, wire the select value through React state before production.

## Scheduler setup

Call the expiration endpoint hourly or daily from your scheduler:

```bash
curl -X POST "$SHOPIFY_APP_URL/api/expiration" \
  -H "Authorization: Bearer $SHOPIFY_API_SECRET"
```

This marks pending KYC cases as expired when `deadline_at` has passed and keeps fulfillment blocked.

## Production checklist

- [ ] Fill `.env` with Shopify and Veriff credentials.
- [ ] Initialize the database with migrations or `npx prisma db push`.
- [ ] Align scopes in `shopify.app.toml` and `app/utils/shopify.server.ts`.
- [ ] Create Shopify customer/order metafield definitions for namespace `kyc`.
- [ ] Configure and verify Shopify webhook delivery.
- [ ] Configure Veriff Decision Webhook URL.
- [ ] Confirm Veriff webhook signature headers match the implementation.
- [ ] Verify Customer Account UI extension can reach the app backend.
- [ ] Add a real TypeScript-to-WASM build path for `extensions/checkout-validation`.
- [ ] Deploy and activate the checkout validation function in Shopify admin.
- [ ] Configure the expiration scheduler.
- [ ] Test the full order → KYC → fulfilled flow in a development store.

## Local verification performed

These commands were run successfully in this workspace:

```bash
DATABASE_URL="file:./dev.sqlite" npm run prisma:validate
npm run typecheck
npm run build
```

The checkout validation function is **not** build-verified yet. It currently fails fast because no real TypeScript-to-WASM Shopify Function compiler is configured:

```bash
npm --prefix extensions/checkout-validation run build
```

Additional verification recommended before production:

```bash
npx prisma db push
npm run dev
```

## Useful references

- Shopify CLI for apps: https://shopify.dev/docs/apps/build/cli-for-apps
- Shopify app configuration: https://shopify.dev/docs/apps/build/cli-for-apps/app-configuration
- Shopify app deployment: https://shopify.dev/docs/apps/launch/deployment/deploy-in-ci-cd-pipeline
- Customer account UI extensions: https://shopify.dev/docs/api/customer-account-ui-extensions/latest
- Shopify metafield definitions: https://shopify.dev/docs/apps/build/metafields/definitions
- Shopify webhook subscriptions: https://shopify.dev/docs/apps/build/webhooks/subscribe
- Cart and checkout validation: https://shopify.dev/docs/apps/build/checkout/cart-checkout-validation
- Veriff session creation: https://devdocs.veriff.com/docs/how-to-generate-sessions-manually
- Veriff webhooks: https://devdocs.veriff.com/docs/webhooks-guide
- Veriff webhook security: https://devdocs.veriff.com/docs/hmac-authentication-and-endpoint-security
