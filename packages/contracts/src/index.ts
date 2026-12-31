import { platformListsContract } from "./platform-lists.ts";
import { platformChangelogContract } from "./changelog.ts";
import { platformComplianceContract } from "./compliance.ts";
import { platformMarketplaceSellersContract } from "./marketplace.ts";
import { oc } from "@orpc/contract";
import type { ContractRouterClient } from "@orpc/contract";
import { z } from "zod";
import { adminContract } from "./admin.ts";
import { platformMarketplaceContract } from "./apps.ts";
import { blogContract } from "./blog.ts";
import {
  platformTenantsContract,
  platformOverviewContract,
  platformDomainsContract,
  platformDomainActionsContract,
  platformPlansContract,
  platformLedgerContract,
  platformSignupsContract,
  platformTemplatesContract,
  platformSupportContract,
  platformMarketingContract,
  platformSystemContract,
  platformAccessContract,
  platformBackupsContract,
  platformQuotasContract,
  platformFeaturesContract,
  platformPromotionsContract,
  platformBillingResetContract,
  platformRefundsContract,
  platformBillingTestContract,
  platformStaffContract,
  platformAccountContract,
  platformAuditContract,
  platformEmailContract,
  platformStorageContract,
  platformIntegrationsContract,
  platformSettingsContract,
  platformBrandingContract,
  platformMobileAppsContract,
} from "./platform.ts";
import { storefrontContract } from "./storefront.ts";
import { platformSearchContract } from "./search.ts";
import { platformNotificationsContract } from "./notifications.ts";

export * from "./changelog.ts";
export * from "./compliance.ts";
export * from "./marketplace.ts";
export * from "./admin.ts";
export * from "./b2b.ts";
export * from "./markets.ts";
export * from "./apps.ts";
export * from "./delhivery.ts";
export * from "./bookings.ts";
export * from "./suppliers.ts";
export * from "./lookbooks.ts";
export * from "./ai.ts";
export * from "./finance.ts";
export * from "./analytics.ts";
export * from "./consent.ts";
export * from "./blog.ts";
export * from "./saved-forms.ts";
export * from "./notifications.ts";
export * from "./friendly-ids.ts";
export * from "./platform.ts";
export * from "./plan-content.ts";
export * from "./storefront.ts";

/**
 * oRPC contracts (PLAN §11).
 * Namespaces: storefront.* (tenant from host), admin.* (membership + X-Store-Id),
 * public.* (signup, plans), platform.* (platform container only).
 */
export const Health = z.object({
  status: z.literal("ok"),
  service: z.enum(["web", "platform", "worker"]),
  version: z.string(),
  db: z.object({ ok: z.boolean(), role: z.string() }),
  encryptionKeyConfigured: z.boolean().default(false),
});
export type Health = z.infer<typeof Health>;

const health = oc.route({ method: "GET", path: "/system/health" }).output(Health);

/** Store API, mounted inside Next at /api. */
export const storeContract = {
  system: { health },
  admin: adminContract,
  storefront: storefrontContract,
};

// The website has no theme templates to create and no homepage versions (those are a store-admin feature, so
// `activateHome` is left out; the platform handler in apps/platform has nothing to run for it).
const { activateHome: _storeOnlyActivateHome, ...sharedPagesContract } = adminContract.pages;
const sitePagesContract = {
  ...sharedPagesContract,
  // The website's header and footer are pages of their own; this creates the missing one from today's layout.
  ensureChrome: oc
    .route({ method: "POST", path: "/marketing/pages/chrome/{key}" })
    .input(z.object({ key: z.enum(["header", "footer"]) }))
    .output(z.object({ id: z.string().uuid(), created: z.boolean() })),
};

/** Platform API, served only by apps/platform (BYPASSRLS credentials). */
export const platformContract = {
  search: platformSearchContract,
  system: {
    health,
    data: platformSystemContract.data,
    retryJob: platformSystemContract.retryJob,
    retryWebhook: platformSystemContract.retryWebhook,
  },
  access: platformAccessContract,
  backups: platformBackupsContract,
  overview: platformOverviewContract,
  lists: platformListsContract,
  tenants: platformTenantsContract,
  domains: { ...platformDomainsContract, ...platformDomainActionsContract },
  plans: platformPlansContract,
  ledger: platformLedgerContract,
  signups: platformSignupsContract,
  templates: platformTemplatesContract,
  support: platformSupportContract,
  marketing: {
    ...platformMarketingContract,
    // The same contracts the store admin uses, so the shared screens in @bs/content-admin work on both (ADR-042).
    blog: blogContract,
    menus: adminContract.menus,
    media: adminContract.media,
    pages: sitePagesContract,
    storefront: adminContract.storefront,
    customerPrivacy: adminContract.customerPrivacy,
  },
  quotas: platformQuotasContract,
  features: platformFeaturesContract,
  billingReset: platformBillingResetContract,
  refunds: platformRefundsContract,
  billingTest: platformBillingTestContract,
  promotions: platformPromotionsContract,
  changelog: platformChangelogContract,
  compliance: platformComplianceContract,
  marketplaceSellers: platformMarketplaceSellersContract,
  marketplace: platformMarketplaceContract,
  staff: platformStaffContract,
  account: platformAccountContract,
  audit: platformAuditContract,
  email: platformEmailContract,
  notifications: platformNotificationsContract,
  storage: platformStorageContract,
  integrations: platformIntegrationsContract,
  settings: platformSettingsContract,
  branding: platformBrandingContract,
  mobileApps: platformMobileAppsContract,
};

export type StoreContract = typeof storeContract;
export type PlatformContract = typeof platformContract;
export type PlatformClient = ContractRouterClient<PlatformContract>;

export type { ContractRouterClient };
export type StoreClient = ContractRouterClient<StoreContract>;
export * from "./money.ts";
export * from "./countries.ts";
export * from "./units.ts";
export * from "./policy-links.ts";
export * from "./search.ts";
export * from "./platform-lists.ts";
