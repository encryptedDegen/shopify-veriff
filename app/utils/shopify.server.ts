import "@shopify/shopify-app-remix/adapters/node";

import { ApiVersion, AppDistribution, shopifyApp } from "@shopify/shopify-app-remix/server";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import prisma from "./db.server";
import { requireEnv } from "./env.server";

const shopify = shopifyApp({
  apiKey: requireEnv("SHOPIFY_API_KEY"),
  apiSecretKey: requireEnv("SHOPIFY_API_SECRET"),
  apiVersion: ApiVersion.January25,
  scopes: ["read_customers", "write_customers", "read_orders", "write_orders", "read_products"],
  appUrl: requireEnv("SHOPIFY_APP_URL"),
  authPathPrefix: "/auth",
  sessionStorage: new PrismaSessionStorage(prisma),
  distribution: AppDistribution.AppStore,
  future: {
    unstable_newEmbeddedAuthStrategy: true,
  },
  hooks: {
    afterAuth: async ({ session }) => {
      await prisma.shop.upsert({
        where: { shop: session.shop },
        create: {
          shop: session.shop,
          accessToken: session.accessToken,
          scope: session.scope,
        },
        update: {
          accessToken: session.accessToken,
          scope: session.scope,
          uninstalledAt: null,
        },
      });
    },
  },
});

export default shopify;
export const apiVersion = ApiVersion.January25;
export const authenticate = shopify.authenticate;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const unauthenticated = shopify.unauthenticated;

export type AdminGraphql = {
  graphql: (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response>;
};

export async function adminForShop(shopDomain: string): Promise<AdminGraphql> {
  const { admin } = await unauthenticated.admin(shopDomain);
  return admin;
}
