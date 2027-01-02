/**
 * Integration Test: Real PostgreSQL 18 Tenant Isolation & Security Invariants.
 * Runs against a real PostgreSQL 18 instance (via Testcontainers or TEST_DATABASE_URL_SUPERUSER).
 *
 * Verifies:
 * 1. Dynamic introspection of all oRPC admin and platform contract procedures.
 * 2. Cross-tenant access rejection (User A cannot access Tenant B).
 * 3. Role permission enforcement via hasPermission() (users lacking required permission receive 403 Forbidden).
 * 4. Authentication enforcement (customer and unauthenticated sessions rejected).
 * 5. Platform security invariants (non-platform staff rejected, platform staff accepted).
 * 6. True PostgreSQL Row Level Security (RLS) enforcement: direct queries across tenants
 *    return 0 rows, and queries without tenant context return 0 rows under app_rw.
 */
import {
  addDelhiveryPickupPoint,
  bookDelhiveryParcel,
  cancelDelhiveryParcel,
  checkDelhiveryBooking,
  checkDelhiveryPincode,
  clearDelhiveryToken,
  estimateDelhiveryCharge,
  getDelhiveryDraftOptions,
  getDelhiveryLabel,
  quoteDelhiveryForDraft,
  getDelhiveryOrderPanel,
  getDelhiveryOverview,
  getSupplierOverview,
  saveSupplierKey,
  clearSupplierKey,
  testSupplierConnection,
  listSupplierCatalog,
  importSupplierProducts,
  syncSupplierNow,
  listSupplierOrders,
  approveSupplierOrder,
  retrySupplierOrder,
  cancelSupplierOrder,
  listLookbooks,
  getLookbook,
  createLookbook,
  updateLookbook,
  removeLookbook,
  linkDelhiveryPickupPoint,
  refreshDelhiveryTracking,
  releaseDelhiveryBooking,
  removeDelhiveryPickupPoint,
  requestDelhiveryPickup,
  saveDelhiveryToken,
  testDelhiveryConnection,
} from "../src/index.ts";
import {
  getB2bSettings,
  saveB2bSettings,
  listPriceLists,
  savePriceList,
  deletePriceList,
  listPriceListItems,
  savePriceListItems,
  importPriceList,
  listCompanies,
  getCompany,
  getCompanyStatement,
  previewCompanyPrices,
  createOrderForCompany,
  exportTallyVouchers,
  saveCompany,
  deleteCompany,
  addContact,
  removeContact,
  listB2bOrders,
  archiveB2bOrders,
  cancelB2bOrders,
  deleteB2bOrders,
  getCompanyOrderCatalog,
  postB2bMessage,
  getB2bOrder,
  previewSalesOrder,
  sendSalesOrder,
  declineB2bOrder,
  retryPlaceB2bOrder,
  verifyB2bPayment,
  recordB2bPayment,
  decideB2bClaim,
  DEFAULT_PAYMENT_TERMS,
} from "../src/index.ts";
import { SYSTEM_STORE_ROLES } from "@bs/auth";
import { DEFAULT_CONSENT_SETTINGS } from "@bs/contracts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql, and } from "drizzle-orm";
import { platformContract, storeContract } from "@bs/contracts";
import {
  createDb,
  schema,
  withTenant,
  type DbHandle,
} from "@bs/db";
import { bootstrapRoles } from "@bs/db/bootstrap";
import { enableTenantFlags } from "./helpers/feature-flags.ts";
import { runMigrations } from "@bs/db/migrate";
import {
  getSettingsUpdate,
  applySettingsUpdate,
  SETTINGS_UPDATE_FEATURES,
  SETTINGS_UPDATE_OFFER_FLAG,
  getTaxSettings,
  searchAdminRecords,
  updateTaxSettings,
  listTaxClasses,
  createTaxClass,
  getTaxPlaces,
  setTaxRegistrations,
  testTaxPlace,
  updateTaxClass,
  deleteTaxClass,
  getNotificationSettings,
  getStoreNotificationRules,
  updateStoreNotificationRule,
  getStoreEmailBranding,
  updateStoreEmailBranding,
  previewStoreEmailBranding,
  listStoreInbox,
  markStoreInbox,
  listStoreActivity,
  getPushConfig,
  savePushSubscription,
  saveAppPushDevice,
  removePushSubscription,
  requestTestPush,
  updateNotificationSettings,
  listPolicies,
  getPolicy,
  savePolicyDraft,
  publishPolicy,
  getPolicyVersions,
  restorePolicyDraft,
  getPrivacySettings,
  updatePrivacySettings,
  listPrivacyRequests,
  updatePrivacyRequestStatus,
  executePrivacyExport,
  executePrivacyErasure,
  executePrivacyWithdrawConsent,
  getCookieInventory,
  previewShippingRate,
  getStorageUsage,
  getSeoHealth,
  getLinkHealth,
  listRedirects,
  createRedirect,
  updateRedirect,
  deleteRedirect,
  importRedirects,
  scheduleMaintenance,
  cancelScheduledMaintenance,
  endMaintenance,
  listStoreStatusTransitions,
  activateTheme,
  getCategoryStats,
  getCategory,
  getCollectionStats,
  getBrandStats,
  getBrand,
  getLocationStats,
  listLocations,
  getLocation,
  createLocation,
  updateLocation,
  deleteLocation,
  listAdminReviews,
  getAdminReviewStats,
  getAdminReviewDetail,
  publishAdminReview,
  holdAdminReview,
  deleteAdminReview,
  replyAdminReview,
  bulkPublishAdminReviews,
  bulkHoldAdminReviews,
  bulkDeleteAdminReviews,
  setAdminReviewStatus,
  listAdminFormSubmissions,
  listSavedForms,
  getSavedForm,
  createSavedForm,
  updateSavedForm,
  duplicateSavedForm,
  deleteSavedForms,
  setSavedFormsArchived,
  setAdminFormSubmissionStatus,
  deleteAdminFormSubmissions,
  listAdminLeads,
  unsubscribeAdminLead,
  createAdminReview,
  importAdminReviews,
  getPageVersion,
  listPageVersions,
  listThemeLibrary,
  previewPageRenderData,
  previewThemeTemplate,
  installTheme,
  getLiveTheme,
  updateLiveTheme,
  duplicateTheme,
  renameTheme,
  getThemeCopy,
  saveThemeCopyDesign,
  deleteThemeCopy,
  createThemePreviewToken,
  listThemeCopies,
  publishThemeCopy,
  addAdminOrderNote,
  adjustInventory,
  archiveOrders,
  unarchiveOrders,
  deleteOrders,
  assertPlatformStaff,
  buildTenantContext,
  cancelAdminOrder,
  createAdminDiscount,
  createAdminDraftOrder,
  createAdminFulfillment,
  createAdminOrderInvoice,
  createBrand,
  createCategory,
  createCollection,
  createMediaRecord,
  createMenu,
  createPage,
  ensureThemeTemplatePage,
  createProduct,
  exportProductRows,
  previewProductImport,
  startProductImportRun,
  commitProductImportBatch,
  getProductImportRun,
  listProductImportRuns,
  acceptInvitation,
  clearRazorpayCredentials,
  listStorePaymentProviders,
  listMarkets,
  listStoreApps,
  installApp,
  setAppStatus,
  uninstallApp,
  updateAppSettings,
  listIndianStates,
  getProductStatePricing,
  setVariantStatePrices,
  setAppPinned,
  listStatePricingGrid,
  setStatePricesBulk,
  lookupVariantsBySku,
  getMarketDetail,
  createMarket,
  updateMarket,
  setMarketCountries,
  setMarketStatus,
  deleteMarket,
  listMarketPricing,
  setFixedMarketPrices,
  setMarketPaymentMethods,
  setMarketPolicy,
  setMarketTaxRules,
  acknowledgeMarketCompliance,
  setMarketProductVisibility,
  listMarketProductVisibility,
  saveStripeCredentials,
  getStorePaymentProvider,
  clearProviderCredentials,
  testPaymentProviderConnection,
  setPaymentProviderActive,
  createRuntime,
  deleteAdminDiscount,
  generateDiscountCodes,
  getAdminDiscountStats,
  listDiscountCodes,
  deleteBrand,
  deleteCategory,
  deleteCollection,
  deleteMediaRecord,
  deleteMenu,
  deletePage,
  deleteProduct,
  getAdminCustomerDetail,
  getAdminWishlistSettings,
  updateWishlistSettings,
  getPopularWishlistProducts,
  getCustomerWishlistView,
  getCustomerWishlistCounts,
  getAdminMe,
  getPaymentsStatus,
  getAdminOrderDetail,
  getBrandSettings,
  getStoreStatus,
  attachProductMedia,
  detachProductMedia,
  updateStoreStatus,
  getCollection,
  getMenu,
  getPage,
  getPlatformTenant,
  getProduct,
  getAdminShippingSettings,
  getSettingsOverview,
  getStoreSettings,
  getCheckoutSettings,
  updateCheckoutSettings,
  getCustomerAccountSettings,
  updateCustomerAccountSettings,
  getTheme,
  inviteStaff,
  listAdminCustomers,
  listSegments,
  getSegment,
  createSegment,
  updateSegment,
  deleteSegment,
  previewSegmentRules,
  listSegmentMembers,
  addCustomersToSegment,
  removeCustomersFromSegment,
  refreshSegmentCount,
  getCustomerSegments,
  createPresetSegments,
  getSegmentActivity,
  getAdminCustomerStats,
  listAdminCustomerTags,
  setAdminCustomerStatus,
  setAdminCustomerTags,
  updateAdminCustomer,
  setAdminCustomerConsent,
  addAdminCustomerAddress,
  updateAdminCustomerAddress,
  deleteAdminCustomerAddress,
  listAdminCustomerOrders,
  getAdminCustomerActivity,
  listCustomerNotes,
  addCustomerNote,
  deleteCustomerNote,
  previewCustomerImport,
  commitCustomerImport,
  deleteAdminCustomer,
  listAdminDiscounts,
  listAdminOrders,
  listInvitations,
  listStoreRoles,
  updateRolePermissions,
  resetRolePermissions,
  setMemberStatus,
  listBrands,
  listCategories,
  listCollections,
  listInventoryLevels,
  listMedia,
  listMemberships,
  listSettingsActivity,
  listMenus,
  listPages,
  listPlatformTenants,
  listProducts,
  listStoreFeatureFlags,
  publishBrandSettings,
  publishPage,
  refundAdminOrder,
  removeMember,
  revokeInvitation,
  saveRazorpayCredentials,
  setMemberRole,
  requestMediaUpload,
  uploadMediaDirect,
  rollbackPage,
  duplicatePage,
  activateHomePage,
  unpublishPage,
  savePageDraft,
  updateAdminDiscount,
  getAdminDiscount,
  updateAdminShippingSettings,
  saveAdminShippingZones,
  updateBrand,
  updateBrandSettings,
  updateCategory,
  updateCollection,
  updateMenu,
  updatePage,
  updateProduct,
  bulkUpdateProducts,
  bulkUpdateCategories,
  bulkUpdateCollections,
  getProductsForBulkEdit,
  updateStoreSettings,
  updateTheme,
  updateVariant,
  listCustomFieldDefinitions,
  createCustomFieldDefinition,
  updateCustomFieldDefinition,
  setCustomFieldArchived,
  getResourceCustomFields,
  setResourceCustomFields,
  createVariant,
  deleteVariant,
  setProductOptions,
  getTenantSubscription,
  approveStoreSupportSession,
  denyStoreSupportSession,
  getStandingSupportConsent,
  listStoreSupportSessions,
  setStandingSupportConsent,
  startSupportSession,
  listTenantDomains,
  addCustomDomain,
  verifyCustomDomain,
  setPrimaryDomain,
  removeCustomDomain,
  getOnboardingProgress,
  dismissOnboardingProgress,
  assertPermission,
  type Runtime,
  type TenantContext,
  confirmAdminOrder,
  markAdminOrderPaid,
  setAdminOrderChannel,
  advanceAdminOrder,
  revertAdminOrderStatus,
  shipAdminOrderItems,
  listAdminReturns,
  listAdminRefunds,
  sendPendingRefund,
  approveRefund,
  checkRefundStatus,
  updateRefundReference,
  addRefundNote,
  resendRefundEmail,
  getAdminRefundSummary,
  getAdminRefund,
  markRefundPaid,
  resolveProcessingRefund,
  cancelPendingRefund,
  requestReturn,
  actOnReturn,
  cancelReturn,
  archiveAdminReturn,
  restoreAdminReturn,
  deleteAdminReturn,
  getMedia,
  getMediaUsage,
  findDuplicates,
  updateMedia,
  replaceMedia,
  reorderProductMedia,
  updateProductMedia,
  trashMedia,
  restoreMedia,
  deleteMediaPermanent,
  getAdminAbandonedCheckoutStats,
  getAbandonedRecoveryLink,
  listAbandonedRecoveryMessages,
  sendAbandonedRecoveryMessage,
  listReservedStock,
  clearUnlinkedReserved,
  getAnalyticsOverview,
  getAnalyticsReport,
  saveConversionCredentials,
  clearConversionCredentials,
  listAdminAbandonedCheckouts,
  createAdminCustomer,
  getOrderSettings,
  updateOrderSettings,
  estimateAdminDraftOrder,
  getAdminOrderStats,
  getAdminOrderProfit,
  addOrderAdjustment,
  removeOrderAdjustment,
  changePreorderShipDate,
  listPreorders,
  releasePreorderNow,
  getPreorderStats,
  deleteAdminQuote,
  getAdminQuoteDetail,
  linkOrderToQuote,
  listAdminQuotes,
  markAdminQuoteLost,
  reopenAdminQuote,
  getAdminQuoteStats,
  updateAdminQuoteNote,
  getReturnSettings,
  updateReturnSettings,
  getAdminReturnDetail,
  getAdminReturnStats,
  listPaymentMethods,
  updateCodMethod,
  getPlanAndBilling,
  getStoreClosure,
  closeStore,
  reactivateStore,
  addToStore,
  createReview,
  listPurchases,
  receiveStock,
  replyToReview,
  decideProof,
  getLabelFileUrl,
  getLabelJob,
  requestLabelUpload,
  sendProof,
  setProduction,
  submitLabel,
  getDropshipOverview,
  holdStock,
  setStorage,
  addDeposit,
  decideDeposit,
  refundBalance,
  sendNow,
  shipDispatch,
  finishDispatch,
  releaseStock,
  restockReturn,
  getOrderSplit, sendRefundedOrder,
  getSelling,
  saveSellerProfile,
  publishListing,
  unpublishListing,
  syncListing,
  decideRequest,
  searchMarketplace,
  getSellerProfile,
  joinSeller,
  leaveSeller,
  listMySellers,
  getCompliance,
  setSellsFood,
  requestCertificateUpload,
  submitCompliance,
  getOwnCertificateUrl,
  listAvailablePlans,
  getPlanCompare,
  requestPlanChange,
  subscribeToPlan,
  cancelPlanSubscription,
  redeemPlanPromo,
  cancelPlanChangeRequest,
  getFinanceOverview,
  getDistinctCurrencies,
  listLedgerEntriesForAdmin,
  getTrialBalanceForAdmin,
  listAdjustments,
  createAdjustment,
  listExpenses,
  createExpense,
  updateExpense,
  deleteExpense,
  settleExpense,
  unsettleExpense,
  createPresignedExpenseReceiptUpload,
  finalizeExpenseReceipt,
  getExpenseReceiptUrl,
  listFiscalPeriods,
  closeFiscalPeriod,
  reopenFiscalPeriod,
  listBlogCategories,
  createBlogCategory,
  updateBlogCategory,
  reorderBlogCategories,
  deleteBlogCategory,
  listBlogPosts,
  getBlogPost,
  createBlogPost,
  updateBlogPost,
  publishBlogPost,
  scheduleBlogPost,
  unpublishBlogPost,
  duplicateBlogPost,
  deleteBlogPost,
  previewBlogHtml,
  createBlogPreviewLink,
  getBlogSettings,
  updateBlogSettings,
  getStoreGoogleSignin,
  setStoreGoogleClientId,
  updateStoreGoogleSignin,
  startStoreGoogleVerification,
  disconnectStoreGoogle,
  getAiSettings,
  updateAiSettings,
  listAiConnections,
  revokeAiConnection,
  getAiUsage,
  listAiActivity,
  listAiChanges,
  getAiAuthorization,
  approveAuthorizationRequest,
  denyAuthorizationRequest,
  getDigitalSettings,
  updateDigitalSettings,
  getDigitalUsage,
  listDigitalAssets,
  listBookingClasses,
  saveBookingClass,
  archiveBookingClass,
  addClassSession,
  listClassSessions,
  cancelClassSession,
  listClassBookings,
  decideBookingRefund,
  setProductDigitalTerms,
  requestDigitalUpload,
  finalizeDigitalUpload,
  createDigitalAsset,
  updateDigitalAsset,
  deleteDigitalAsset,
  addLicenseKeys,
  listOrderEntitlements,
  listDownloadLog,
  resendDigitalEmail,
  resetDownloads,
  extendAccess,
  revokeAccess,
  restoreAccess,
  notifyProductBuyers,
} from "../src/index.ts";
import { createR2Client } from "../src/media/storage.ts";

const PW = { owner: "o_test", rw: "rw_test", platform: "p_test" };
let container: StartedPostgreSqlContainer | undefined;
let superUrl: string;

function as(role: "app_owner" | "app_rw" | "app_platform", password: string): string {
  const u = new URL(superUrl);
  u.username = role;
  u.password = password;
  return u.toString();
}

/**
 * Dynamically walks an oRPC contract object and extracts all procedure paths.
 * Guarantees that any new procedure added in M2+ is automatically discovered
 * and tested for tenant isolation.
 */
function extractProcedurePaths(obj: Record<string, unknown>, prefix = ""): string[] {
  const paths: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const currentPath = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") {
      if ("~orpc" in value || "route" in value) {
        paths.push(currentPath);
      } else {
        paths.push(...extractProcedurePaths(value as Record<string, unknown>, currentPath));
      }
    }
  }
  return paths;
}

describe("Generated Isolation Test Suite (M1 Real Postgres 18 Proof)", () => {
  const orgId = "0199a000-0000-7000-8000-000000000001";
  const tenantA = "0199a000-0000-7000-8000-000000000010";
  const tenantB = "0199a000-0000-7000-8000-000000000020";

  const userA = "0199a000-0000-7000-8000-000000000100";
  const userB = "0199a000-0000-7000-8000-000000000200";
  const userLimited = "0199a000-0000-7000-8000-000000000300";
  const userPlatform = "0199a000-0000-7000-8000-000000000400";

  const roleAdminA = "0199a000-0000-7000-8000-000000000011";
  const roleLimitedA = "0199a000-0000-7000-8000-000000000012";
  const roleAdminB = "0199a000-0000-7000-8000-000000000021";

  const testLocationA = "0199a000-0000-7000-8000-000000000501";
  const testBrandA = "0199a000-0000-7000-8000-000000000502";
  const testCategoryA = "0199a000-0000-7000-8000-000000000503";
  const testProductA = "0199a000-0000-7000-8000-000000000504";
  const testVariantA = "0199a000-0000-7000-8000-000000000505";
  const testCollectionA = "0199a000-0000-7000-8000-000000000506";
  const testMediaA = "0199a000-0000-7000-8000-000000000507";
  const testPageA = "0199a000-0000-7000-8000-000000000508";
  const testVersionA = "0199a000-0000-7000-8000-000000000509";
  const testMenuA = "0199a000-0000-7000-8000-000000000510";
  const testMenuHandleA = "main-menu";

  const testCustomerA = "0199a000-0000-7000-8000-000000000511";
  const testOrderA = "0199a000-0000-7000-8000-000000000512";
  const testOrderItemA = "0199a000-0000-7000-8000-000000000513";
  const testDiscountA = "0199a000-0000-7000-8000-000000000514";

  const testProductB = "0199a000-0000-7000-8000-000000000604";
  const testVariantB = "0199a000-0000-7000-8000-000000000605";

  let rtApp: Runtime;
  let rtPlatform: Runtime;
  let dbRw: DbHandle;
  let dbPlatform: DbHandle;
  let tempMediaDir: string;

  const adminProcedures = extractProcedurePaths(storeContract.admin as unknown as Record<string, unknown>);
  const platformProcedures = extractProcedurePaths(platformContract.tenants as unknown as Record<string, unknown>);

  // The suite adds rows case by case and nothing analyzes them, so the planner takes every table for empty and segment
  // counts repeat their aggregates per customer, past the preview time limit. A live database is autovacuumed.
  async function analyzeForSegments() {
    const client = new (await import("pg")).default.Client({ connectionString: as("app_owner", PW.owner) });
    await client.connect();
    try {
      await client.query("ANALYZE customers, orders, refunds");
    } finally {
      await client.end();
    }
  }

  beforeAll(async () => {
    tempMediaDir = path.join(os.tmpdir(), `bsec-isolation-media-${Date.now()}`);
    fs.mkdirSync(tempMediaDir, { recursive: true });
    process.env.MEDIA_LOCAL_DIR = tempMediaDir;

    if (process.env.TEST_DATABASE_URL_SUPERUSER) {
      superUrl = process.env.TEST_DATABASE_URL_SUPERUSER;
    } else {
      // .withReuse() only activates with TESTCONTAINERS_REUSE_ENABLE=true (opt-in for local dev
      // to skip container startup between runs); it's a no-op otherwise, so CI is unaffected.
      container = await new PostgreSqlContainer("postgres:18").withReuse().start();
      superUrl = container.getConnectionUri();
    }

    // 1. Bootstrap PostgreSQL roles (app_owner, app_rw, app_platform)
    await bootstrapRoles(superUrl, PW);

    // 2. Run Drizzle migrations as app_owner
    await runMigrations(as("app_owner", PW.owner));

    // Clean up previous runs' test tenant data with superuser (bypassing RLS and FK triggers)
    const pgClient = new (await import("pg")).default.Client({ connectionString: superUrl });
    await pgClient.connect();
    await pgClient.query("SET session_replication_role = 'replica'");
    const tenantTablesRes = await pgClient.query(`
      SELECT table_name FROM information_schema.columns 
      WHERE column_name = 'tenant_id' AND table_schema = 'public' AND table_name != 'tenants'
    `);
    const tables = tenantTablesRes.rows.map((r: { table_name: string }) => r.table_name);
    for (const t of tables) {
      await pgClient.query(`DELETE FROM "${t}" WHERE tenant_id IN ('${tenantA}', '${tenantB}')`);
    }
    await pgClient.query(`
      DELETE FROM domains WHERE tenant_id IN ('${tenantA}', '${tenantB}');
      DELETE FROM tenants WHERE id IN ('${tenantA}', '${tenantB}');
      DELETE FROM organizations WHERE id = '${orgId}';
      DELETE FROM users WHERE id IN ('${userA}', '${userB}', '${userLimited}', '${userPlatform}');
    `);
    await pgClient.query("SET session_replication_role = 'origin'");
    await pgClient.end();

    // 3. Connect runtimes
    rtApp = createRuntime({ service: "web", databaseUrl: as("app_rw", PW.rw), poolMax: 5 });
    rtPlatform = createRuntime({ service: "platform", databaseUrl: as("app_platform", PW.platform), poolMax: 5 });
    dbRw = createDb(as("app_rw", PW.rw));
    dbPlatform = createDb(as("app_platform", PW.platform));

    // 4. Seed non-tenant global records using platform connection
    await dbPlatform.db
      .insert(schema.organizations)
      .values({
        id: orgId,
        name: "Global Test Org",
      })
      .onConflictDoNothing();

    await dbPlatform.db
      .insert(schema.tenants)
      .values([
        {
          id: tenantA,
          slug: "store-alpha",
          name: "Store Alpha",
          organizationId: orgId,
          status: "active",
        },
        {
          id: tenantB,
          slug: "store-beta",
          name: "Store Beta",
          organizationId: orgId,
          status: "active",
        },
      ])
      .onConflictDoNothing();

    // Settings-rebuild features seed default-off; this suite exercises their live behaviour.
    await enableTenantFlags(dbPlatform.db, tenantA, ["settings.storage", "settings.maintenance"]);

    await dbPlatform.db
      .insert(schema.domains)
      .values([
        {
          tenantId: tenantA,
          hostname: "alpha.store.test",
          isPrimary: true,
          status: "active",
        },
        {
          tenantId: tenantB,
          hostname: "beta.store.test",
          isPrimary: true,
          status: "active",
        },
      ])
      .onConflictDoNothing();

    await dbRw.db
      .insert(schema.users)
      .values([
        { id: userA, email: "usera@alpha.test", name: "User A" },
        { id: userB, email: "userb@beta.test", name: "User B" },
        { id: userLimited, email: "limited@alpha.test", name: "User Limited" },
        { id: userPlatform, email: "platform@corp.test", name: "Platform Admin", twoFactorEnabled: true },
      ])
      .onConflictDoNothing();

    await dbPlatform.db
      .insert(schema.twoFactors)
      .values({ id: "isolation-2fa", userId: userPlatform, secret: "x", backupCodes: "x", verified: true })
      .onConflictDoNothing();

    await dbPlatform.db
      .insert(schema.platformStaff)
      .values({
        userId: userPlatform,
        role: "platform_owner",
        isActive: true,
        mfaVerifiedAt: new Date(Date.now() - 3600_000),
      })
      .onConflictDoNothing();

    await dbPlatform.db
      .insert(schema.featureFlags)
      .values([
        { key: "checkout_v2", defaultOn: true, killSwitch: false },
        { key: "experimental_search", defaultOn: false, killSwitch: false },
      ])
      .onConflictDoNothing();

    // Seed size tiers and plan details using platform connection
    await dbPlatform.db
      .insert(schema.tenantSizeTiers)
      .values([
        { tenantId: tenantA, tier: "L" },
        { tenantId: tenantB, tier: "L" },
      ])
      .onConflictDoUpdate({
        target: schema.tenantSizeTiers.tenantId,
        set: { tier: "L" },
      });

    await dbPlatform.db.execute(sql`
      UPDATE plans SET razorpay_plan_id_monthly = 'plan_test_growth_monthly' WHERE code = 'growth';
    `);

    // 5. Seed Tenant A records using withTenant()
    await withTenant(dbRw.db, tenantA, async (tx) => {
      await tx.insert(schema.roles).values([
        {
          id: roleAdminA,
          tenantId: tenantA,
          name: "store_admin",
          isSystem: true,
          // The admin role as it ships: everything but payments (ADR-058 stores it explicitly).
          permissions: [...SYSTEM_STORE_ROLES.store_admin],
        },
        {
          id: roleLimitedA,
          tenantId: tenantA,
          name: "store_viewer",
          isSystem: false,
          permissions: ["analytics.read"],
        },
      ]);

      await tx.insert(schema.memberships).values([
        {
          tenantId: tenantA,
          userId: userA,
          roleId: roleAdminA,
          status: "active",
        },
        {
          tenantId: tenantA,
          userId: userLimited,
          roleId: roleLimitedA,
          status: "active",
        },
      ]);

      await tx.insert(schema.storeSettings).values({
        tenantId: tenantA,
        storeName: "Alpha Store Settings",
        currency: "USD",
        timezone: "America/New_York",
      });

      await tx.insert(schema.locations).values({
        id: testLocationA,
        tenantId: tenantA,
        name: "Main Warehouse",
      });

      await tx.insert(schema.brands).values({
        id: testBrandA,
        tenantId: tenantA,
        name: "Acme",
        slug: "acme",
      });

      await tx.insert(schema.categories).values({
        id: testCategoryA,
        tenantId: tenantA,
        name: "Apparel",
        slug: "apparel",
      });

      await tx.insert(schema.products).values({
        id: testProductA,
        tenantId: tenantA,
        title: "Sample T-Shirt",
        slug: "sample-t-shirt",
        status: "active",
      });

      await tx.insert(schema.variants).values({
        id: testVariantA,
        tenantId: tenantA,
        productId: testProductA,
        sku: "TSHIRT-BLK-S",
        title: "Small / Black",
        price: 2999n,
      });

      await tx.insert(schema.collections).values({
        id: testCollectionA,
        tenantId: tenantA,
        title: "Summer Collection",
        slug: "summer-collection",
        published: true,
      });

      const sampleKey = `${tenantA}/products/sample.png`;
      const sampleFile = path.join(tempMediaDir, sampleKey);
      fs.mkdirSync(path.dirname(sampleFile), { recursive: true });
      const png1x1 = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        "base64",
      );
      fs.writeFileSync(sampleFile, png1x1);

      await tx.insert(schema.media).values({
        id: testMediaA,
        tenantId: tenantA,
        storageKey: sampleKey,
        mime: "image/png",
        bytes: png1x1.length,
        folder: "products",
      });

      await tx.insert(schema.pages).values({
        id: testPageA,
        tenantId: tenantA,
        title: "Home Page",
        slug: "home",
        status: "published",
      });

      await tx.insert(schema.pageVersions).values({
        id: testVersionA,
        tenantId: tenantA,
        pageId: testPageA,
        document: { version: 1, blocks: [] },
      });

      await tx
        .update(schema.pages)
        .set({
          publishedVersionId: testVersionA,
          draftVersionId: testVersionA,
        })
        .where(eq(schema.pages.id, testPageA));

      await tx.insert(schema.menus).values({
        id: testMenuA,
        tenantId: tenantA,
        title: "Main Menu",
        handle: testMenuHandleA,
        items: [],
      });

      // M5 seed records for Tenant A
      await tx.insert(schema.customers).values({
        id: testCustomerA,
        tenantId: tenantA,
        email: "customer-a@test.com",
        phone: "+919876543210",
        name: "Test Customer A",
      });

      await tx.insert(schema.orders).values({
        id: testOrderA,
        tenantId: tenantA,
        number: "ORD-ALPHA-1001",
        customerId: testCustomerA,
        email: "customer-a@test.com",
        phone: "+919876543210",
        status: "placed",
        paymentStatus: "captured",
        fulfillmentStatus: "unfulfilled",
        subtotal: 2999,
        discountTotal: 0,
        shippingTotal: 0,
        taxTotal: 0,
        grandTotal: 2999,
        shippingAddress: {
          line1: "123 MG Road",
          city: "Bengaluru",
          stateCode: "KA",
          pincode: "560001",
        },
      });

      await tx.insert(schema.orderItems).values({
        id: testOrderItemA,
        tenantId: tenantA,
        orderId: testOrderA,
        variantId: testVariantA,
        productTitle: "Sample T-Shirt",
        variantTitle: "Small / Black",
        sku: "TSHIRT-BLK-S",
        quantity: 1,
        unitPrice: 2999,
        total: 2999,
      });

      await tx.insert(schema.inventoryLevels).values({
        tenantId: tenantA,
        variantId: testVariantA,
        locationId: testLocationA,
        onHand: 1000,
        reserved: 0,
      });

      await tx.insert(schema.discounts).values({
        id: testDiscountA,
        tenantId: tenantA,
        code: "WELCOME10",
        title: "Welcome 10% Off",
        type: "percent",
        value: 10,
        status: "active",
      });
    });

    // 6. Seed Tenant B records using withTenant()
    await withTenant(dbRw.db, tenantB, async (tx) => {
      await tx.insert(schema.roles).values([
        {
          id: roleAdminB,
          tenantId: tenantB,
          name: "store_admin",
          isSystem: true,
          permissions: [...SYSTEM_STORE_ROLES.store_owner],
        },
      ]);

      await tx.insert(schema.memberships).values([
        {
          tenantId: tenantB,
          userId: userB,
          roleId: roleAdminB,
          status: "active",
        },
      ]);

      await tx.insert(schema.storeSettings).values({
        tenantId: tenantB,
        storeName: "Beta Store Settings",
        currency: "EUR",
        timezone: "Europe/Paris",
      });

      await tx.insert(schema.products).values({
        id: testProductB,
        tenantId: tenantB,
        title: "Beta Product",
        slug: "beta-product",
        status: "active",
      });

      await tx.insert(schema.variants).values({
        id: testVariantB,
        tenantId: tenantB,
        productId: testProductB,
        sku: "BETA-PROD",
        title: "Beta Default",
        price: 4999n,
      });
    });
  }, 180_000);

  afterAll(async () => {
    // The payment-provider cases switch Stripe on platform-wide; put the seed state back for files that share the database.
    await rtPlatform?._db.db.execute(sql`UPDATE platform_payment_providers SET enabled = false, live_mode_allowed = false WHERE provider = 'stripe'`).catch(() => undefined);
    delete process.env.MEDIA_LOCAL_DIR;
    if (tempMediaDir) {
      try {
        fs.rmSync(tempMediaDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }
    }
    await rtApp?.close();
    await rtPlatform?.close();
    await dbRw?.close();
    await dbPlatform?.close();
    await container?.stop();
  });

  it("dynamically discovers all registered admin procedures", () => {
    expect(adminProcedures.length).toBeGreaterThanOrEqual(40);
    expect(adminProcedures).toContain("memberships.list");
    expect(adminProcedures).toContain("memberships.invite");
    expect(adminProcedures).toContain("settingsOverview.get");
    expect(adminProcedures).toContain("settingsActivity.list");
    expect(adminProcedures).toContain("settings.get");
    expect(adminProcedures).toContain("settings.update");
    expect(adminProcedures).toContain("checkoutSettings.get");
    expect(adminProcedures).toContain("checkoutSettings.update");
    expect(adminProcedures).toContain("customerAccountSettings.get");
    expect(adminProcedures).toContain("customerAccountSettings.update");
    expect(adminProcedures).toContain("featureFlags.list");
    expect(adminProcedures).toContain("products.list");
    expect(adminProcedures).toContain("products.get");
    expect(adminProcedures).toContain("products.create");
    expect(adminProcedures).toContain("products.update");
    expect(adminProcedures).toContain("products.delete");
    expect(adminProcedures).toContain("variants.update");
    expect(adminProcedures).toContain("customFields.listDefinitions");
    expect(adminProcedures).toContain("customFields.createDefinition");
    expect(adminProcedures).toContain("customFields.updateDefinition");
    expect(adminProcedures).toContain("customFields.setArchived");
    expect(adminProcedures).toContain("customFields.getValues");
    expect(adminProcedures).toContain("customFields.setValues");
    expect(adminProcedures).toContain("variants.create");
    expect(adminProcedures).toContain("variants.delete");
    expect(adminProcedures).toContain("products.setOptions");
    expect(adminProcedures).toContain("categories.list");
    expect(adminProcedures).toContain("collections.list");
    expect(adminProcedures).toContain("brands.list");
    expect(adminProcedures).toContain("inventory.list");
    expect(adminProcedures).toContain("media.list");
    expect(adminProcedures).toContain("menus.list");
    expect(adminProcedures).toContain("orders.list");
    expect(adminProcedures).toContain("orders.get");
    expect(adminProcedures).toContain("orders.createDraft");
    expect(adminProcedures).toContain("orders.addNote");
    expect(adminProcedures).toContain("orders.cancel");
    expect(adminProcedures).toContain("orders.refund");
    expect(adminProcedures).toContain("orders.createFulfillment");
    expect(adminProcedures).toContain("orders.createInvoice");
    expect(adminProcedures).toContain("orders.confirm");
    expect(adminProcedures).toContain("orders.markPaid");
    expect(adminProcedures).toContain("orders.setChannel");
    expect(adminProcedures).toContain("orders.advance");
    expect(adminProcedures).toContain("orders.ship");
    expect(adminProcedures).toContain("refunds.list");
    expect(adminProcedures).toContain("refunds.get");
    expect(adminProcedures).toContain("refunds.summary");
    expect(adminProcedures).toContain("refunds.send");
    expect(adminProcedures).toContain("refunds.check");
    expect(adminProcedures).toContain("refunds.setReference");
    expect(adminProcedures).toContain("refunds.addNote");
    expect(adminProcedures).toContain("refunds.resendEmail");
    expect(adminProcedures).toContain("refunds.markPaid");
    expect(adminProcedures).toContain("refunds.resolve");
    expect(adminProcedures).toContain("refunds.cancel");
    expect(adminProcedures).toContain("refunds.approve");
    expect(adminProcedures).toContain("returns.list");
    expect(adminProcedures).toContain("returns.act");
    expect(adminProcedures).toContain("customers.list");
    expect(adminProcedures).toContain("customers.get");
    expect(adminProcedures).toContain("discounts.list");
    expect(adminProcedures).toContain("discounts.create");
    expect(adminProcedures).toContain("discounts.get");
    expect(adminProcedures).toContain("discounts.update");
    expect(adminProcedures).toContain("discounts.delete");
    expect(adminProcedures).toContain("discounts.stats");
    expect(adminProcedures).toContain("discounts.codes.generate");
    expect(adminProcedures).toContain("discounts.codes.list");
  });

  it("dynamically discovers all registered platform procedures", () => {
    expect(platformProcedures.length).toBeGreaterThanOrEqual(2);
    expect(platformProcedures).toContain("list");
    expect(platformProcedures).toContain("get");
  });

  /** These refunds have no online payment, so an authorised caller is told so; anything else is a real failure. */
  function expectNoGateway(err: unknown) {
    if (err instanceof Error && /no online payment|gave no refund id/.test(err.message)) return { success: false };
    throw err;
  }

  /** A refund of the caller's own store in the given state, for the refund actions (ADR-055). */
  async function openRefund(rt: Runtime, ctx: TenantContext, status: "pending" | "processing" | "succeeded") {
    const draft = await createAdminDraftOrder(rt, ctx, {
      email: `refund-${Date.now()}@test.com`,
      phone: "+919876543210",
      shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
      items: [{ variantId: testVariantA, quantity: 1 }],
    });
    return await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
      const [row] = await tx.insert(schema.refunds).values({ tenantId: ctx.tenantId, orderId: draft.orderId, amount: 100, status }).returning({ id: schema.refunds.id });
      return row!.id;
    });
  }

  /** Custom fields need the Growth plan (owner decision 2026-10-17): give store A one before exercising them. */
  async function ensureGrowthPlan(tenantId: string) {
    await dbPlatform.db.execute(sql`
      INSERT INTO subscriptions (tenant_id, plan_id, status, interval)
      SELECT ${tenantId}, p.id, 'active', 'monthly' FROM plans p
       WHERE p.code = 'growth' AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.tenant_id = ${tenantId});
    `);
  }

  /**
   * Helper to dispatch procedure calls to actual domain services against real DB.
   */
  /** Adds a second staff member to the store through the real invite + accept flow. */
  async function addTeamMember(rt: Runtime, ctx: TenantContext) {
    const email = `member-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.com`;
    const invite = await inviteStaff(rt, ctx, { email, roleId: roleLimitedA });
    await acceptInvitation(rt, { storeId: ctx.tenantId, token: invite.token!, name: "Team Member", password: "long-enough-password" });
    const member = (await listMemberships(rt, ctx)).find((m) => m.email === email);
    if (!member) throw new Error("member not created");
    return member;
  }

  /** Support access is the store OWNER's decision; the harness's store_admin user gets the owner role for these calls. */
  const asOwner = (ctx: TenantContext): TenantContext => ({ ...ctx, roles: ["store_owner"] });
  const missingId = "00000000-0000-4000-8000-000000000000";
  const notAvailable = (e: Error) => {
    if (/^Forbidden/.test(e.message)) throw e;
    return { error: e.message };
  };
  /** The harness stores have no Growth plan subscription, so a write behind the plan check reports that instead of succeeding. */
  const aiNotEntitled = (e: Error) => {
    if (/Growth plan/.test(e.message)) return { error: e.message };
    return notAvailable(e);
  };

  /** Gives the context's store a base market and one extra market (the plan limit), and returns the extra market's id. */
async function isoApp(rt: Runtime, ctx: TenantContext): Promise<void> {
  await listStoreApps(rt, ctx); // permission check first, so a caller without apps.manage is refused before anything is changed
  await rtPlatform._db.db.execute(sql`UPDATE platform_apps SET allowed_tenant_ids = array_append(allowed_tenant_ids, ${ctx.tenantId}::uuid)
    WHERE key = 'state-pricing' AND NOT (${ctx.tenantId}::uuid = ANY(allowed_tenant_ids))`);
  await installApp(rt, ctx, "state-pricing");
}

async function isoMarket(rt: Runtime, ctx: TenantContext): Promise<string> {
  await listMarkets(rt, ctx); // permission check first, so a caller without markets.manage is refused before anything is created
  await rtPlatform._db.db.execute(sql`INSERT INTO markets (tenant_id, name, handle, is_base, currency, tax_display)
    SELECT ${ctx.tenantId}::uuid, 'India', 'in', true, 'INR', 'inclusive'
    WHERE NOT EXISTS (SELECT 1 FROM markets WHERE tenant_id = ${ctx.tenantId}::uuid AND is_base)`);
  await rtPlatform._db.db.execute(sql`INSERT INTO market_countries (tenant_id, market_id, country)
    SELECT m.tenant_id, m.id, 'IN' FROM markets m WHERE m.tenant_id = ${ctx.tenantId}::uuid AND m.is_base
    ON CONFLICT DO NOTHING`);
  const { markets } = await listMarkets(rt, ctx);
  const extra = markets.find((m) => !m.isBase);
  if (extra) return extra.id;
  return (await createMarket(rt, ctx, { name: "Iso Market", currency: "USD", countries: ["US"], fxRate: 0.012 })).id;
}

async function isoVariant(ctx: TenantContext): Promise<{ productId: string; variantId: string }> {
  await rtPlatform._db.db.execute(sql`INSERT INTO products (tenant_id, title, slug, status) VALUES (${ctx.tenantId}::uuid, 'Iso Market Product', 'iso-market-product', 'published') ON CONFLICT (tenant_id, slug) DO NOTHING`);
  const prod = await rtPlatform._db.db.execute<{ id: string }>(sql`SELECT id FROM products WHERE tenant_id = ${ctx.tenantId}::uuid AND slug = 'iso-market-product'`);
  const productId = prod.rows[0]!.id;
  await rtPlatform._db.db.execute(sql`INSERT INTO variants (tenant_id, product_id, sku, title, price) VALUES (${ctx.tenantId}::uuid, ${productId}::uuid, ${"ISO-MK-" + ctx.tenantId.slice(-6)}, 'Default', 100000) ON CONFLICT DO NOTHING`);
  const v = await rtPlatform._db.db.execute<{ id: string }>(sql`SELECT id FROM variants WHERE tenant_id = ${ctx.tenantId}::uuid AND product_id = ${productId}::uuid LIMIT 1`);
  return { productId, variantId: v.rows[0]!.id };
}

/** An abandoned cart with one item and an email, for the recovery procedures. A permission failure needs none. */
async function abandonedCartFixture(rt: Runtime, ctx: TenantContext): Promise<string> {
  if (!ctx.permissions.includes("orders.write")) return "00000000-0000-7000-8000-00000000dead";
  return await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [cart] = await tx
      .insert(schema.carts)
      .values({ tenantId: ctx.tenantId, token: crypto.randomUUID(), email: `${crypto.randomUUID()}@test.com`, status: "abandoned" })
      .returning({ id: schema.carts.id });
    await tx.insert(schema.cartItems).values({ tenantId: ctx.tenantId, cartId: cart!.id, variantId: testVariantA, quantity: 1, unitPriceSnapshot: 1000 });
    return cart!.id;
  });
}

async function executeAdminProcedure(procPath: string, rt: Runtime, ctx: TenantContext) {
    switch (procPath) {
      case "memberships.roles":
        return await listStoreRoles(rt, ctx);
      case "memberships.updateRole": {
        // Not roleLimitedA: other cases rely on it holding only analytics.read.
        const role = (await listStoreRoles(rt, ctx)).find((r) => r.name === "store_marketer")!;
        return await updateRolePermissions(rt, ctx, { id: role.id, permissions: role.permissions });
      }
      case "memberships.resetRole": {
        const staffRole = (await listStoreRoles(rt, ctx)).find((r) => r.name === "store_staff")!;
        return await resetRolePermissions(rt, ctx, { id: staffRole.id });
      }
      case "memberships.setStatus": {
        const m = await addTeamMember(rt, ctx);
        return await setMemberStatus(rt, ctx, { id: m.id, status: "suspended" });
      }
      case "memberships.setRole": {
        const m = await addTeamMember(rt, ctx);
        return await setMemberRole(rt, ctx, { id: m.id, roleId: roleLimitedA });
      }
      case "memberships.remove": {
        const m = await addTeamMember(rt, ctx);
        return await removeMember(rt, ctx, { id: m.id });
      }
      case "memberships.invitations":
        return await listInvitations(rt, ctx);
      case "memberships.revokeInvitation": {
        const invite = await inviteStaff(rt, ctx, {
          email: `revoke-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.com`,
          roleId: roleLimitedA,
        });
        return await revokeInvitation(rt, ctx, { id: invite.id });
      }
      case "payments.get":
        return await getPaymentsStatus(rt, ctx);
      case "payments.saveRazorpay":
        return await saveRazorpayCredentials(rt, ctx, { keyId: "rzp_test_IsolationKey1", keySecret: "isolation-secret-value" });
      case "payments.clearRazorpay":
        return await clearRazorpayCredentials(rt, ctx);
      case "memberships.list":
        return await listMemberships(rt, ctx);
      case "support.list":
        return await listStoreSupportSessions(rt, asOwner(ctx));
      case "support.getStandingConsent":
        return await getStandingSupportConsent(rt, asOwner(ctx));
      case "support.setStandingConsent":
        return await setStandingSupportConsent(rt, asOwner(ctx), true);
      case "support.approve":
      case "support.deny": {
        const own = await startSupportSession(rtPlatform, userPlatform, { tenantId: ctx.tenantId, reason: "isolation check", ticketRef: "ISO-1", consent: "owner_approved" });
        // a request for ANOTHER store can be neither seen nor decided by this store's owner
        const foreign = await startSupportSession(rtPlatform, userPlatform, { tenantId: tenantB, reason: "isolation check", ticketRef: "ISO-2", consent: "owner_approved" });
        const decide = procPath === "support.approve" ? approveStoreSupportSession : denyStoreSupportSession;
        const result = await decide(rt, asOwner(ctx), own.id);
        // the request for ANOTHER store can be neither decided nor seen by this store's owner
        await expect(decide(rt, asOwner(ctx), foreign.id)).rejects.toThrow(/no pending support request/i);
        expect((await listStoreSupportSessions(rt, asOwner(ctx))).map((x) => x.id)).not.toContain(foreign.id);
        return result;
      }
      case "memberships.invite":
        return await inviteStaff(rt, ctx, {
          email: `invite-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.com`,
          roleId: roleLimitedA,
        });
      case "settingsOverview.get":
        return await getSettingsOverview(rt, ctx);
      case "settingsActivity.list":
        return await listSettingsActivity(rt, ctx);
      case "settings.get":
        return await getStoreSettings(rt, ctx);
      case "settings.update":
        return await updateStoreSettings(rt, ctx, { storeName: "Updated Alpha Store" });
      case "featureFlags.list":
        return await listStoreFeatureFlags(rt, ctx);
      case "products.list":
        return await listProducts(rt, ctx);
      case "products.get":
        return await getProduct(rt, ctx, { id: testProductA });
      case "products.create":
        return await createProduct(rt, ctx, {
          title: `Product-${Date.now()}`,
          variants: [{ sku: `SKU-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title: "Default", price: 1000 }],
        });
      case "products.update":
        return await updateProduct(rt, ctx, { id: testProductA, title: "Updated Product A" });
      case "products.exportRows":
        return await exportProductRows(rt, ctx, { fields: ["title"], limit: 5 });
      case "products.importPreview":
        return await previewProductImport(rt, ctx, { products: [{ row: 2, handle: `iso-imp-${Date.now()}`, title: "Iso Import", optionNames: [], variants: [{ row: 2, optionValues: [], price: 100 }], imageUrls: [], customFields: {}, fields: ["title"] }] });
      case "products.importStart":
        return await startProductImportRun(rt, ctx, { total: 1, conflictPolicy: "skip", mode: "create_and_update" });
      case "products.importBatch": {
        const run = await startProductImportRun(rt, ctx, { total: 1, conflictPolicy: "skip", mode: "create_and_update" });
        return await commitProductImportBatch(rt, ctx, { runId: run.id, products: [{ row: 2, handle: `iso-imp-b-${Date.now()}`, title: "Iso Import Batch", optionNames: [], variants: [{ row: 2, optionValues: [], price: 100 }], imageUrls: [], customFields: {}, fields: ["title"] }] });
      }
      case "products.importRun": {
        const run = await startProductImportRun(rt, ctx, { total: 1, conflictPolicy: "skip", mode: "create_and_update" });
        return await getProductImportRun(rt, ctx, { id: run.id });
      }
      case "products.importRuns":
        return await listProductImportRuns(rt, ctx);
      case "products.delete": {
        const p = await createProduct(rt, ctx, {
          title: `To Delete-${Date.now()}`,
          variants: [{ sku: `DEL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title: "Default", price: 500 }],
        });
        return await deleteProduct(rt, ctx, { id: p.id });
      }
      case "products.getMany":
        return await getProductsForBulkEdit(rt, ctx, { ids: [testProductA] });
      case "products.bulkUpdate":
        return await bulkUpdateProducts(rt, ctx, { items: [{ id: testProductA, product: { title: "Bulk Updated Product A" } }] });
      case "variants.update":
        return await updateVariant(rt, ctx, { id: testVariantA, price: 2500 });
      case "customFields.listDefinitions":
        return await listCustomFieldDefinitions(rt, ctx, { resourceType: "product" });
      case "customFields.createDefinition":
        await ensureGrowthPlan(ctx.tenantId);
        return await createCustomFieldDefinition(rt, ctx, { resourceType: "product", name: `Iso Field ${Date.now()}`, type: "text" });
      case "customFields.updateDefinition": {
        await ensureGrowthPlan(ctx.tenantId);
        const d = await createCustomFieldDefinition(rt, ctx, { resourceType: "product", name: `Iso Upd ${Date.now()}`, type: "text" });
        return await updateCustomFieldDefinition(rt, ctx, { id: d.id, name: "Renamed" });
      }
      case "customFields.setArchived": {
        await ensureGrowthPlan(ctx.tenantId);
        const d = await createCustomFieldDefinition(rt, ctx, { resourceType: "product", name: `Iso Arc ${Date.now()}`, type: "text" });
        return await setCustomFieldArchived(rt, ctx, { id: d.id, archived: true });
      }
      case "customFields.getValues":
        return await getResourceCustomFields(rt, ctx, { resourceType: "product", resourceId: testProductA });
      case "customFields.setValues":
        await ensureGrowthPlan(ctx.tenantId);
        return await setResourceCustomFields(rt, ctx, { resourceType: "product", resourceId: testProductA, values: {} });
      case "variants.create":
        return await createVariant(rt, ctx, { productId: testProductA, sku: `ISO-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title: "Extra", price: 100 });
      case "variants.delete": {
        const v = await createVariant(rt, ctx, { productId: testProductA, sku: `ISO-DEL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title: "Extra", price: 100 });
        return await deleteVariant(rt, ctx, { id: v.id });
      }
      case "products.setOptions":
        return await setProductOptions(rt, ctx, { productId: testProductA, options: [{ name: "Size", values: ["S"] }] });
      case "categories.list":
        return await listCategories(rt, ctx);
      case "categories.create":
        return await createCategory(rt, ctx, { name: `Cat-${Date.now()}` });
      case "categories.update":
        return await updateCategory(rt, ctx, { id: testCategoryA, name: "Updated Category" });
      case "categories.bulkUpdate":
        return await bulkUpdateCategories(rt, ctx, { items: [{ id: testCategoryA, name: "Bulk Category" }] });
      case "categories.delete": {
        const c = await createCategory(rt, ctx, { name: `Del Cat-${Date.now()}` });
        return await deleteCategory(rt, ctx, { id: c.id });
      }
      case "collections.list":
        return await listCollections(rt, ctx);
      case "collections.get":
        return await getCollection(rt, ctx, { id: testCollectionA });
      case "collections.create":
        return await createCollection(rt, ctx, { title: `Col-${Date.now()}` });
      case "collections.update":
        return await updateCollection(rt, ctx, { id: testCollectionA, title: "Updated Collection" });
      case "collections.bulkUpdate":
        return await bulkUpdateCollections(rt, ctx, { items: [{ id: testCollectionA, title: "Bulk Collection" }] });
      case "collections.delete": {
        const col = await createCollection(rt, ctx, { title: `Del Col-${Date.now()}` });
        return await deleteCollection(rt, ctx, { id: col.id });
      }
      case "brands.list":
        return await listBrands(rt, ctx);
      case "brands.create":
        return await createBrand(rt, ctx, { name: `Brand-${Date.now()}` });
      case "brands.update":
        return await updateBrand(rt, ctx, { id: testBrandA, name: "Updated Brand" });
      case "brands.delete": {
        const b = await createBrand(rt, ctx, { name: `Del Brand-${Date.now()}` });
        return await deleteBrand(rt, ctx, { id: b.id });
      }
      case "inventory.list":
        return await listInventoryLevels(rt, ctx);
      case "inventory.reservations":
        return await listReservedStock(rt, ctx, { variantId: testVariantA, locationId: "00000000-0000-7000-8000-00000000dead" });
      case "inventory.clearReserved":
        return await clearUnlinkedReserved(rt, ctx, { variantId: testVariantA, locationId: testLocationA });
      case "inventory.adjust":
        return await adjustInventory(rt, ctx, {
          variantId: testVariantA,
          locationId: testLocationA,
          quantityDelta: 10,
          reason: "received",
        });
      case "media.list":
        return await listMedia(rt, ctx);
      case "media.get":
        return await getMedia(rt, ctx, { id: testMediaA });
      case "media.usage":
        return await getMediaUsage(rt, ctx);
      case "media.findDuplicates":
        return await findDuplicates(rt, ctx, { hashes: ["0".repeat(64)] });
      case "media.requestUpload": {
        return await requestMediaUpload(rt, ctx, {
          filename: "test.png",
          mime: "image/png",
          bytes: 1024,
        });
      }
      case "media.create": {
        const key = `${ctx.tenantId}/products/iso-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
        const localTarget = path.join(tempMediaDir, key);
        fs.mkdirSync(path.dirname(localTarget), { recursive: true });
        const png1x1 = Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          "base64",
        );
        fs.writeFileSync(localTarget, png1x1);
        return await createMediaRecord(rt, ctx, {
          storageKey: key,
          mime: "image/png",
          bytes: png1x1.length,
          filename: "iso.png",
        });
      }
      case "media.upload": {
        const png1x1 = Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          "base64",
        );
        return await uploadMediaDirect(rt, ctx, {
          filename: "iso-upload.png",
          mime: "image/png",
          fileBytes: png1x1,
          folder: "products",
        });
      }
      case "media.update":
        return await updateMedia(rt, ctx, { id: testMediaA, alt: "Updated alt" });
      case "media.replace": {
        const oldKey = `${ctx.tenantId}/products/rep-old-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
        const newKey = `${ctx.tenantId}/products/rep-new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
        const localOld = path.join(tempMediaDir, oldKey);
        const localNew = path.join(tempMediaDir, newKey);
        fs.mkdirSync(path.dirname(localOld), { recursive: true });
        const png1x1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
        fs.writeFileSync(localOld, png1x1);
        fs.writeFileSync(localNew, png1x1);
        const m = await createMediaRecord(rt, ctx, { storageKey: oldKey, mime: "image/png", bytes: png1x1.length, filename: "old.png" });
        return await replaceMedia(rt, ctx, {
          id: m.id,
          storageKey: newKey,
          mime: "image/png",
          bytes: png1x1.length,
          filename: "new.png",
        });
      }
      case "media.trash":
        return await trashMedia(rt, ctx, { ids: [testMediaA] });
      case "media.restore":
        return await restoreMedia(rt, ctx, { ids: [testMediaA] });
      case "media.deletePermanent": {
        const m = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
          const [ins] = await tx
            .insert(schema.media)
            .values({
              tenantId: ctx.tenantId,
              storageKey: `${ctx.tenantId}/products/del-perm-${Date.now()}.png`,
              mime: "image/png",
              bytes: 1024,
              status: "trashed",
              trashedAt: new Date(),
            })
            .returning();
          return ins!;
        });
        return await deleteMediaPermanent(rt, ctx, { ids: [m.id] });
      }
      case "media.delete": {
        return await deleteMediaRecord(rt, ctx, { id: testMediaA });
      }
      case "branding.get":
        return await getBrandSettings(rt, ctx);
      case "branding.update":
        return await updateBrandSettings(rt, ctx, { primaryColor: "#112233" });
      case "branding.publish":
        return await publishBrandSettings(rt, ctx);
      case "themes.get":
        return await getTheme(rt, ctx);
      case "themes.update":
        return await updateTheme(rt, ctx, { tokens: { primary: "#000" } });
      case "themes.library":
        return await listThemeLibrary(rt, ctx);
      case "themes.preview":
        return await previewThemeTemplate(rt, ctx, { code: "essential-commerce" });
      // Installed themes need a themed store and something installed.
      case "themes.copies":
        return await listThemeCopies(rt, ctx);
      case "themes.install":
        return await installTheme(rt, ctx, { code: "essential-commerce" });
      case "themes.live":
        return await getLiveTheme(rt, ctx);
      case "themes.upgrade":
        await activateTheme(rt, ctx, { code: "essential-commerce" });
        return await updateLiveTheme(rt, ctx);
      case "themes.duplicate":
        await activateTheme(rt, ctx, { code: "essential-commerce" });
        return await duplicateTheme(rt, ctx, { id: null });
      case "themes.rename":
        await activateTheme(rt, ctx, { code: "essential-commerce" });
        return await renameTheme(rt, ctx, { id: null, name: "Renamed" });
      case "themes.previewLink":
        return { url: createThemePreviewToken(ctx, { kind: "live", ref: "", adminOrigin: "" }, "isolation-secret") };
      case "themes.getCopy":
      case "themes.saveCopy":
      case "themes.publishCopy":
      case "themes.deleteCopy": {
        const { id } = await installTheme(rt, ctx, { code: "essential-commerce" });
        if (procPath === "themes.getCopy") return await getThemeCopy(rt, ctx, { id });
        if (procPath === "themes.saveCopy") return await saveThemeCopyDesign(rt, ctx, { id, pages: (await getThemeCopy(rt, ctx, { id })).pages });
        if (procPath === "themes.publishCopy") return await publishThemeCopy(rt, ctx, { id });
        return await deleteThemeCopy(rt, ctx, { id });
      }
      case "themes.activate":
        return await activateTheme(rt, ctx, { code: "essential-commerce" });
      case "pages.versions":
        return await listPageVersions(rt, ctx, { id: testPageA });
      case "pages.version":
        return await getPageVersion(rt, ctx, { id: testPageA, versionId: testVersionA });
      case "pages.blockData":
        return await previewPageRenderData(rt, ctx, { blocks: [] });
      case "pages.list":
        return await listPages(rt, ctx);
      case "pages.get":
        return await getPage(rt, ctx, { id: testPageA });
      case "pages.create":
        return await createPage(rt, ctx, { title: `Page-${Date.now()}`, slug: `page-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` });
      case "pages.ensureTemplate":
        return await ensureThemeTemplatePage(rt, ctx, { key: "blog-post" });
      case "pages.update":
        return await updatePage(rt, ctx, { id: testPageA, title: "Updated Page" });
      case "pages.saveDraft":
        return await savePageDraft(rt, ctx, { id: testPageA, blocks: [] });
      case "pages.publish":
        return await publishPage(rt, ctx, { id: testPageA, versionId: testVersionA });
      case "pages.rollback":
        return await rollbackPage(rt, ctx, { id: testPageA, targetVersionId: testVersionA });
      case "pages.delete": {
        const p = await createPage(rt, ctx, { title: "To Delete", slug: `del-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` });
        return await deletePage(rt, ctx, { id: p.id });
      }
      case "pages.unpublish": {
        const p = await createPage(rt, ctx, { title: "To Unpublish", slug: `unpub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` });
        await publishPage(rt, ctx, { id: p.id });
        return await unpublishPage(rt, ctx, { id: p.id });
      }
      case "pages.activateHome": {
        // This tenant has no home page row, so seed one homepage version directly, then make it active.
        const versionId = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
          const [v] = await tx
            .insert(schema.pages)
            .values({ tenantId: ctx.tenantId, title: "Home (Version 9)", slug: `home-version-${Date.now()}`, type: "home_variant", status: "draft" })
            .returning({ id: schema.pages.id });
          const [ver] = await tx
            .insert(schema.pageVersions)
            .values({ tenantId: ctx.tenantId, pageId: v!.id, document: { version: 1, blocks: [] } })
            .returning({ id: schema.pageVersions.id });
          await tx.update(schema.pages).set({ draftVersionId: ver!.id }).where(eq(schema.pages.id, v!.id));
          return v!.id;
        });
        return await activateHomePage(rt, ctx, { id: versionId });
      }
      case "pages.duplicate": {
        const p = await createPage(rt, ctx, { title: "To Duplicate", slug: `dup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` });
        return await duplicatePage(rt, ctx, { id: p.id });
      }
      case "menus.list":
        return await listMenus(rt, ctx);
      case "menus.get":
        return await getMenu(rt, ctx, { handle: testMenuHandleA });
      case "menus.create":
        return await createMenu(rt, ctx, { name: `Menu-${Date.now()}`, handle: `menu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` });
      case "menus.update":
        return await updateMenu(rt, ctx, { id: testMenuA, name: "Updated Menu" });
      case "menus.delete": {
        const menu = await createMenu(rt, ctx, { name: "Del Menu", handle: `del-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` });
        return await deleteMenu(rt, ctx, { id: menu.id });
      }
      // --- M5 Orders Admin ---
      case "orders.list":
        return await listAdminOrders(rt, ctx);
      case "orders.get":
        return await getAdminOrderDetail(rt, ctx, { id: testOrderA });
      case "orders.createDraft":
        return await createAdminDraftOrder(rt, ctx, {
          email: `draft-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
      case "orders.addNote":
        return await addAdminOrderNote(rt, ctx, { id: testOrderA, body: "Customer requested gift wrap" });
      case "orders.cancel": {
        // Create a standalone order to cancel
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `cancel-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
        return await cancelAdminOrder(rt, ctx, { id: draft.orderId, reason: "Customer request" });
      }
      case "orders.refund": {
        // Create and refund a paid order
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `refund-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
          paymentOutcome: "paid",
        });
        return await refundAdminOrder(rt, ctx, { id: draft.orderId, amount: 500 });
      }
      case "orders.createFulfillment": {
        // Create an unfulfilled draft order and fulfill it
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `fulfill-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
        return await createAdminFulfillment(rt, ctx, {
          id: draft.orderId,
          carrier: "Shiprocket",
          awb: `AWB-${Date.now()}`,
        });
      }
      case "orders.createInvoice": {
        return await createAdminOrderInvoice(rt, ctx, { id: testOrderA });
      }
      case "orders.archive": {
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `archive-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
        return await archiveOrders(rt, ctx, { ids: [draft.orderId] });
      }
      case "orders.unarchive": {
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `unarchive-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
        await archiveOrders(rt, ctx, { ids: [draft.orderId] });
        return await unarchiveOrders(rt, ctx, { ids: [draft.orderId] });
      }
      case "orders.delete": {
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `del-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
        await cancelAdminOrder(rt, ctx, { id: draft.orderId, reason: "Cancel for delete" });
        await archiveOrders(rt, ctx, { ids: [draft.orderId] });
        return await deleteOrders(rt, ctx, { ids: [draft.orderId] });
      }
      case "refunds.list":
        return await listAdminRefunds(rt, ctx);
      case "refunds.summary":
        return await getAdminRefundSummary(rt, ctx);
      case "refunds.get":
        return await getAdminRefund(rt, ctx, { id: await openRefund(rt, ctx, "pending") });
      case "refunds.setReference":
        return await updateRefundReference(rt, ctx, { id: await openRefund(rt, ctx, "pending"), reference: "UTR1" });
      case "refunds.addNote":
        return await addRefundNote(rt, ctx, { id: await openRefund(rt, ctx, "pending"), note: "checked" });
      case "refunds.resendEmail":
        return await resendRefundEmail(rt, ctx, { id: await openRefund(rt, ctx, "succeeded") });
      case "refunds.send":
        return await sendPendingRefund(rt, ctx, { id: await openRefund(rt, ctx, "pending") }).catch(expectNoGateway);
      case "refunds.check":
        return await checkRefundStatus(rt, ctx, { id: await openRefund(rt, ctx, "processing") }).catch(expectNoGateway);
      case "refunds.markPaid":
        return await markRefundPaid(rt, ctx, { id: await openRefund(rt, ctx, "pending"), method: "cash" });
      case "refunds.resolve":
        return await resolveProcessingRefund(rt, ctx, { id: await openRefund(rt, ctx, "processing"), outcome: "failed" });
      case "refunds.approve":
        return await approveRefund(rt, ctx, { id: await openRefund(rt, ctx, "pending") });
      case "refunds.cancel":
        return await cancelPendingRefund(rt, ctx, { id: await openRefund(rt, ctx, "pending") });
      case "orders.confirm":
      case "orders.markPaid":
      case "orders.setChannel":
      case "orders.advance":
      case "orders.revertStatus":
      case "orders.ship":
      case "returns.list":
      case "returns.act": {
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `life-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
        if (procPath === "orders.confirm") return await confirmAdminOrder(rt, ctx, { id: draft.orderId });
        if (procPath === "orders.setChannel") return await setAdminOrderChannel(rt, ctx, { id: draft.orderId, channel: "online" });
        if (procPath === "orders.markPaid") return await markAdminOrderPaid(rt, ctx, { id: draft.orderId, method: "bank_transfer" });
        if (procPath === "orders.advance") return await advanceAdminOrder(rt, ctx, { id: draft.orderId, to: "shipped" });
        if (procPath === "orders.revertStatus") {
          await confirmAdminOrder(rt, ctx, { id: draft.orderId });
          return await revertAdminOrderStatus(rt, ctx, { id: draft.orderId, to: "unfulfilled" });
        }
        if (procPath === "orders.ship") {
          const [line] = await getAdminOrderDetail(rt, ctx, { id: draft.orderId }).then((d) => d.items);
          return await shipAdminOrderItems(rt, ctx, { id: draft.orderId, items: [{ orderItemId: line!.id, quantity: 1 }] });
        }
        if (procPath === "returns.list") return await listAdminReturns(rt, ctx);
        await advanceAdminOrder(rt, ctx, { id: draft.orderId, to: "delivered" });
        const [line] = await getAdminOrderDetail(rt, ctx, { id: draft.orderId }).then((d) => d.items);
        const req = await requestReturn(rt, ctx, { orderId: draft.orderId, reason: "Changed my mind", items: [{ orderItemId: line!.id, quantity: 1 }] });
        return await actOnReturn(rt, ctx, { id: req.returnId, action: "approve" });
      }

      // --- Digital products (ADR-060) ---
      case "digital.getSettings":
        return await getDigitalSettings(rt, ctx);
      case "digital.updateSettings":
        return await updateDigitalSettings(rt, ctx, { defaultDownloadLimit: 5, defaultAccessDays: null, requireConsent: true, consentText: "", emailOnDelivery: true, deliveryEmail: { subject: "", body: null } });
      case "digital.usage":
        return await getDigitalUsage(rt, ctx);
      case "digital.listAssets":
        return await listDigitalAssets(rt, ctx, testProductA);
      case "digital.setProductTerms":
        return await setProductDigitalTerms(rt, ctx, { productId: testProductA, overrides: {} });
      case "digital.requestUpload":
        return await requestDigitalUpload(rt, ctx, { productId: testProductA, variantId: null, filename: "book.pdf", mime: "application/pdf", bytes: 1000 }).catch(notAvailable);
      case "digital.finalizeUpload":
        return await finalizeDigitalUpload(rt, ctx, "00000000-0000-4000-8000-000000000000").catch(notAvailable);
      case "digital.createAsset":
        return await createDigitalAsset(rt, ctx, { productId: testProductA, variantId: null, kind: "message", name: "Welcome", body: "Thanks" });
      case "digital.updateAsset":
        return await updateDigitalAsset(rt, ctx, { id: "00000000-0000-4000-8000-000000000000" }).catch(notAvailable);
      case "digital.deleteAsset":
        return await deleteDigitalAsset(rt, ctx, "00000000-0000-4000-8000-000000000000").catch(notAvailable);
      case "digital.addLicenseKeys":
        return await addLicenseKeys(rt, ctx, { assetId: "00000000-0000-4000-8000-000000000000", keys: ["AAA-111"] }).catch(notAvailable);
      case "digital.orderEntitlements":
        return await listOrderEntitlements(rt, ctx, testOrderA);
      case "digital.downloadLog":
        return await listDownloadLog(rt, ctx, "00000000-0000-4000-8000-000000000000").catch(notAvailable);
      case "digital.resend":
        return await resendDigitalEmail(rt, ctx, "00000000-0000-4000-8000-000000000000").catch(notAvailable);
      case "digital.resetDownloads":
        return await resetDownloads(rt, ctx, "00000000-0000-4000-8000-000000000000").catch(notAvailable);
      case "digital.extend":
        return await extendAccess(rt, ctx, { id: "00000000-0000-4000-8000-000000000000", extraDownloads: 1 }).catch(notAvailable);
      case "digital.revoke":
        return await revokeAccess(rt, ctx, { id: "00000000-0000-4000-8000-000000000000", reason: "test" }).catch(notAvailable);
      case "digital.restore":
        return await restoreAccess(rt, ctx, "00000000-0000-4000-8000-000000000000").catch(notAvailable);
      case "digital.notifyBuyers":
        return await notifyProductBuyers(rt, ctx, testProductA).catch(notAvailable);

      // --- Wishlist (ADR-059) ---
      case "wishlist.getSettings":
        return await getAdminWishlistSettings(rt, ctx);
      case "wishlist.updateSettings":
        return await updateWishlistSettings(rt, ctx, { enabled: true, label: "wishlist", backInStockAlerts: false, priceDropAlerts: false, sharing: false });
      case "wishlist.popular":
        return await getPopularWishlistProducts(rt, ctx, { page: 1, limit: 25 });
      case "wishlist.customer":
        return await getCustomerWishlistView(rt, ctx, { id: testCustomerA });
      case "wishlist.customerCounts":
        return await getCustomerWishlistCounts(rt, ctx, [testCustomerA]);

      // --- M5 Customers Admin ---
      case "customers.list":
        return await listAdminCustomers(rt, ctx);
      case "customers.stats":
        return await getAdminCustomerStats(rt, ctx);
      case "customers.tags":
        return await listAdminCustomerTags(rt, ctx);
      case "customers.get":
        return await getAdminCustomerDetail(rt, ctx, { id: testCustomerA });
      case "customers.setStatus":
        return await setAdminCustomerStatus(rt, ctx, { id: testCustomerA, status: "active" });
      case "customers.setTags":
        return await setAdminCustomerTags(rt, ctx, { id: testCustomerA, tags: ["vip"] });
      case "customers.update":
        return await updateAdminCustomer(rt, ctx, { id: testCustomerA, name: "Isolation Update" });
      case "customers.orders":
        return await listAdminCustomerOrders(rt, ctx, { customerId: testCustomerA });
      case "customers.activity":
        return await getAdminCustomerActivity(rt, ctx, { customerId: testCustomerA });
      case "customers.consentSet":
        return await setAdminCustomerConsent(rt, ctx, { id: testCustomerA, state: "subscribed" });
      case "customers.addresses.add":
        return await addAdminCustomerAddress(rt, ctx, {
          customerId: testCustomerA,
          address: { name: "Iso Staff", phone: "9600011111", line1: "1 Iso Road", city: "Bengaluru", stateCode: "KA", pincode: "560001", isDefault: true },
        });
      case "customers.addresses.update": {
        const added = await addAdminCustomerAddress(rt, ctx, {
          customerId: testCustomerA,
          address: { name: "Iso Staff", phone: "9600011112", line1: "2 Iso Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
        });
        return await updateAdminCustomerAddress(rt, ctx, {
          customerId: testCustomerA,
          addressId: added.id,
          address: { name: "Iso Staff Updated", phone: "9600011112", line1: "2 Iso Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
        });
      }
      case "customers.addresses.delete": {
        const added = await addAdminCustomerAddress(rt, ctx, {
          customerId: testCustomerA,
          address: { name: "Iso Staff", phone: "9600011113", line1: "3 Iso Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
        });
        return await deleteAdminCustomerAddress(rt, ctx, { customerId: testCustomerA, addressId: added.id });
      }
      case "customers.notes.list":
        return await listCustomerNotes(rt, ctx, { customerId: testCustomerA });
      case "customers.notes.add":
        return await addCustomerNote(rt, ctx, { customerId: testCustomerA, body: "Isolation note" });
      case "customers.notes.delete": {
        const note = await addCustomerNote(rt, ctx, { customerId: testCustomerA, body: "Isolation note to delete" });
        return await deleteCustomerNote(rt, ctx, { id: note.id });
      }
      case "customers.importPreview":
        return await previewCustomerImport(rt, ctx, {
          rows: [{ name: "Iso Import", email: `iso-import-${Date.now()}@test.com`, tags: ["iso"], marketingConsent: "no" }],
        });
      case "customers.importCommit":
        return await commitCustomerImport(rt, ctx, {
          rows: [{ name: "Iso Import", email: `iso-import-commit-${Date.now()}@test.com`, tags: ["iso"], marketingConsent: "no" }],
        });
      case "customers.delete": {
        // A customer without orders is hard-deleted, so create a throwaway row for this check.
        const [row] = await withTenant(rt._db.db, ctx.tenantId, (tx) =>
          tx.insert(schema.customers).values({ tenantId: ctx.tenantId, email: `iso-delete-${Date.now()}@test.com`, name: "Iso Delete" }).returning(),
        );
        return await deleteAdminCustomer(rt, ctx, { id: row!.id });
      }

      // --- Customers Segments (Phase 2) ---
      case "segments.list":
        return await listSegments(rt, ctx);
      case "segments.get": {
        const created = await createSegment(rt, ctx, { name: `Iso Seg ${Date.now()}`, kind: "manual" });
        return await getSegment(rt, ctx, { id: created.id });
      }
      case "segments.create":
        return await createSegment(rt, ctx, { name: `Iso Seg Create ${Date.now()}`, kind: "manual" });
      case "segments.update": {
        const created = await createSegment(rt, ctx, { name: `Iso Seg Upd ${Date.now()}`, kind: "manual" });
        return await updateSegment(rt, ctx, { id: created.id, description: "updated by isolation" });
      }
      case "segments.delete": {
        const created = await createSegment(rt, ctx, { name: `Iso Seg Del ${Date.now()}`, kind: "manual" });
        return await deleteSegment(rt, ctx, { id: created.id });
      }
      case "segments.preview":
        await analyzeForSegments();
        return await previewSegmentRules(rt, ctx, { rules: { match: "all", conditions: [{ field: "orders_count", op: "gte", value: 0 }] } });
      case "segments.members.list": {
        const created = await createSegment(rt, ctx, { name: `Iso Seg Members ${Date.now()}`, kind: "manual" });
        await addCustomersToSegment(rt, ctx, { segmentId: created.id, customerIds: [testCustomerA] });
        return await listSegmentMembers(rt, ctx, { segmentId: created.id });
      }
      case "segments.members.add": {
        const created = await createSegment(rt, ctx, { name: `Iso Seg Add ${Date.now()}`, kind: "manual" });
        return await addCustomersToSegment(rt, ctx, { segmentId: created.id, customerIds: [testCustomerA] });
      }
      case "segments.members.remove": {
        const created = await createSegment(rt, ctx, { name: `Iso Seg Rem ${Date.now()}`, kind: "manual" });
        await addCustomersToSegment(rt, ctx, { segmentId: created.id, customerIds: [testCustomerA] });
        return await removeCustomersFromSegment(rt, ctx, { segmentId: created.id, customerIds: [testCustomerA] });
      }
      case "segments.refreshCount": {
        await analyzeForSegments();
        const created = await createSegment(rt, ctx, { name: `Iso Seg Ref ${Date.now()}`, kind: "automatic", rules: { match: "all", conditions: [{ field: "orders_count", op: "gte", value: 0 }] } });
        return await refreshSegmentCount(rt, ctx, { id: created.id });
      }
      case "segments.forCustomer":
        return await getCustomerSegments(rt, ctx, { customerId: testCustomerA });
      case "segments.presets.create":
        await analyzeForSegments();
        return await createPresetSegments(rt, ctx);
      case "segments.activity": {
        const created = await createSegment(rt, ctx, { name: `Iso Seg Act ${Date.now()}`, kind: "manual" });
        return await getSegmentActivity(rt, ctx, { segmentId: created.id });
      }

      // --- M5 Discounts Admin ---
      case "discounts.list":
        return await listAdminDiscounts(rt, ctx);
      case "discounts.create":
        return await createAdminDiscount(rt, ctx, {
          title: `Flash Sale ${Date.now()}`,
          code: `FLASH${Date.now().toString().slice(-4)}`,
          type: "percent",
          value: 15,
        });
      case "discounts.get":
        return await getAdminDiscount(rt, ctx, { id: testDiscountA });
      case "discounts.update":
        return await updateAdminDiscount(rt, ctx, { id: testDiscountA, title: "Updated Welcome 10%" });
      case "discounts.delete": {
        const disc = await createAdminDiscount(rt, ctx, {
          title: `Del Discount ${Date.now()}`,
          type: "fixed",
          value: 100,
        });
        return await deleteAdminDiscount(rt, ctx, { id: disc.id });
      }
      case "discounts.stats":
        return await getAdminDiscountStats(rt, ctx, { id: testDiscountA });
      case "discounts.codes.generate": {
        const list = await createAdminDiscount(rt, ctx, { title: `Code list ${Date.now()}`, type: "percent", value: 10, usesCodeList: true });
        return await generateDiscountCodes(rt, ctx, { id: list.id, count: 3, prefix: "ISO" });
      }
      case "discounts.codes.list": {
        const list = await createAdminDiscount(rt, ctx, { title: `Code list ${Date.now()}`, type: "percent", value: 10, usesCodeList: true });
        await generateDiscountCodes(rt, ctx, { id: list.id, count: 2 });
        return await listDiscountCodes(rt, ctx, { id: list.id });
      }
      // --- M7 Shipping Settings Admin ---
      case "shipping.get":
        return await getAdminShippingSettings(rt, ctx);
      case "shipping.saveZones": {
        const current = await getAdminShippingSettings(rt, ctx);
        return await saveAdminShippingZones(rt, ctx, {
          zones: current.zones.map((z) => ({
            id: z.id,
            name: z.name,
            countries: z.countries,
            states: z.states ?? [],
            isDefault: z.isDefault,
            rates: z.rates.map((r) => ({
              id: r.id,
              name: r.name,
              method: r.method as "standard" | "express",
              rateType: r.rateType as "flat" | "free_above_threshold" | "price_tier" | "weight_tier",
              pricePaise: r.pricePaise,
              thresholdPaise: r.thresholdPaise ?? null,
              minDays: r.minDays ?? null,
              maxDays: r.maxDays ?? null,
            })),
          })),
        });
      }
      case "shipping.update":
        return await updateAdminShippingSettings(rt, ctx, {
          zoneName: "Domestic (India)",
          standardRatePaise: 0,
          expressRatePaise: 15000,
          freeShippingThresholdPaise: null,
        });

      // --- M8 Billing & Subscriptions ---
      case "billing.getSubscription":
        assertPermission(ctx, "settings.read");
        return await getTenantSubscription(rt, ctx.tenantId);

      // --- Phase 4 slice D: platform-gated payment providers ---
      case "paymentProviders.list":
        return await listStorePaymentProviders(rt, ctx);
      case "paymentProviders.saveCredentials":
      case "paymentProviders.clearCredentials":
      case "paymentProviders.test":
      case "paymentProviders.setActive": {
        // Stripe ships disabled; switch it on for this suite (the platform role bypasses RLS and owns this table).
        await rtPlatform._db.db.execute(sql`UPDATE platform_payment_providers SET enabled = true WHERE provider = 'stripe'`);
        await saveStripeCredentials(rt, ctx, { secretKey: "sk_test_IsolationKey123456", webhookSecret: "whsec_isolationsecret1" });
        if (procPath === "paymentProviders.saveCredentials") return await getStorePaymentProvider(rt, ctx, "stripe");
        if (procPath === "paymentProviders.clearCredentials") return await clearProviderCredentials(rt, ctx, "stripe");
        const okFetch = (async () => new Response(JSON.stringify({ livemode: false }), { status: 200 })) as unknown as typeof fetch;
        const tested = await testPaymentProviderConnection(rt, ctx, "stripe", { fetchFn: okFetch });
        if (procPath === "paymentProviders.test") return tested;
        return await setPaymentProviderActive(rt, ctx, "stripe", true);
      }

      // --- Settings Phase 5: Payment Methods Catalogue & COD ---
      case "paymentMethods.list":
        return await listPaymentMethods(rt, ctx);
      case "paymentMethods.updateCod":
        return await updateCodMethod(rt, ctx, {
          enabled: true,
          displayName: "Cash on Delivery",
          feePaise: 5000,
          minOrderPaise: 10000,
          maxOrderPaise: 500000,
        });

      // --- Settings Phase 5: Plan and Billing View & Request Flow ---
      // --- Store closure (ADR-075). The service writes through the self-service role; the platform runtime stands in for it here.
      // Close and reactivate are refused before any write (wrong name; not closed); the real flows are in store-closure.int.test.ts.
      case "storeClosure.get":
        return await getStoreClosure(rtPlatform, ctx);
      case "storeClosure.close":
        return await closeStore(rtPlatform, asOwner(ctx), { confirmName: "not-the-store-name", password: "x", reasonCode: "other" }).catch(notAvailable);
      case "storeClosure.reactivate":
        return await reactivateStore(rtPlatform, asOwner(ctx)).catch(notAvailable);

      // --- Marketplace (ADR-080). The harness stores have not installed the app, so every call is refused before it reads
      // anything; cross-store rules are proved in marketplace.int.test.ts.
      case "marketplace.selling":
        return await getSelling(rt, ctx).catch(notAvailable);
      case "marketplace.saveProfile":
        return await saveSellerProfile(rt, ctx, { displayName: "Iso", about: "", city: "Pune", state: "Maharashtra" }).catch(notAvailable);
      case "marketplace.publish":
        return await publishListing(rt, ctx, { priceListId: missingId, mode: "wholesale", joinPolicy: "open", categoryCode: "other", terms: { returns: "", cancellation: "", notes: "" } }).catch(aiNotEntitled);
      case "marketplace.unpublish":
        return await unpublishListing(rt, ctx, { id: missingId }).catch(notAvailable);
      case "marketplace.sync":
        return await syncListing(rt, ctx, { id: missingId }).catch(notAvailable);
      case "marketplace.decide":
        return await decideRequest(rt, ctx, { id: missingId, decision: "approve" }).catch(notAvailable);
      case "marketplace.search":
        return await searchMarketplace(rt, ctx, { mode: "wholesale" }).catch(notAvailable);
      case "marketplace.seller":
        return await getSellerProfile(rt, ctx, { id: missingId }).catch(notAvailable);
      case "marketplace.join":
        return await joinSeller(rt, ctx, { sellerId: missingId, listingId: missingId, contact: { email: "iso@example.test", name: "Iso" } }).catch(notAvailable);
      case "marketplace.leave":
        return await leaveSeller(rt, ctx, { sellerId: missingId }).catch(notAvailable);
      case "marketplace.mySellers":
        return await listMySellers(rt, ctx).catch(notAvailable);
      case "marketplace.addToStore":
        return await addToStore(rt, ctx, { sellerId: missingId, listingProductIds: [missingId] }).catch(notAvailable);
      case "marketplace.purchases":
        return await listPurchases(rt, ctx).catch(notAvailable);
      case "marketplace.receive":
        return await receiveStock(rt, ctx, { sellerId: missingId, b2bOrderId: missingId }).catch(notAvailable);
      case "marketplace.review":
        return await createReview(rt, ctx, { sellerId: missingId, b2bOrderId: missingId, rating: 5, body: "" }).catch(notAvailable);
      case "marketplace.label":
        return await getLabelJob(rt, ctx, { sellerId: missingId, b2bOrderId: missingId }).catch(notAvailable);
      case "marketplace.labelUpload":
        return await requestLabelUpload(rt, ctx, { sellerId: missingId, b2bOrderId: missingId, mime: "application/pdf", bytes: 10 }).catch(notAvailable);
      case "marketplace.labelSubmit":
        return await submitLabel(rt, ctx, { sellerId: missingId, b2bOrderId: missingId, brandName: "x", contactLine: "", notes: "", artwork: [] }).catch(notAvailable);
      case "marketplace.labelProof":
        return await sendProof(rt, ctx, { b2bOrderId: missingId, files: [{ key: "x", name: "x" }], note: "" }).catch(notAvailable);
      case "marketplace.labelDecide":
        return await decideProof(rt, ctx, { sellerId: missingId, b2bOrderId: missingId, version: 1, decision: "approve", note: "" }).catch(notAvailable);
      case "marketplace.labelProduction":
        return await setProduction(rt, ctx, { b2bOrderId: missingId, stage: "in_production" }).catch(notAvailable);
      case "marketplace.labelFile":
        return await getLabelFileUrl(rt, ctx, { sellerId: missingId, b2bOrderId: missingId, key: "x" }).catch(notAvailable);
      case "marketplace.dropship":
        return await getDropshipOverview(rt, ctx).catch(notAvailable);
      case "marketplace.holdStock":
        return await holdStock(rt, ctx, { b2bOrderId: missingId }).catch(notAvailable);
      case "marketplace.setStorage":
        return await setStorage(rt, ctx, { listingProductId: missingId, storageDays: 1, warnDays: 1 }).catch(notAvailable);
      case "marketplace.deposit":
        return await addDeposit(rt, ctx, { sellerId: missingId, amount: 1000, reference: "x" }).catch(notAvailable);
      case "marketplace.decideDeposit":
        return await decideDeposit(rt, ctx, { id: missingId, decision: "confirm" }).catch(notAvailable);
      case "marketplace.refundDeposit":
        return await refundBalance(rt, ctx, { resellerId: missingId, amount: 1, reference: "x" }).catch(notAvailable);
      case "marketplace.releaseStock":
        return await releaseStock(rt, ctx, { sellerId: missingId }).catch(notAvailable);
      case "marketplace.orderSplit":
        return await getOrderSplit(rt, ctx, { orderId: missingId }).catch(notAvailable);
      case "marketplace.restockReturn":
        return await restockReturn(rt, ctx, { id: missingId, add: true }).catch(notAvailable);
      case "marketplace.sendRefunded":
        return await sendRefundedOrder(rt, ctx, { orderId: missingId, lines: [] }).catch(notAvailable);
      case "marketplace.sendNow":
        return await sendNow(rt, ctx).catch(notAvailable);
      case "marketplace.shipParcel":
        return await shipDispatch(rt, ctx, { id: missingId, carrier: "x", trackingNumber: "x" }).catch(notAvailable);
      case "marketplace.finishParcel":
        return await finishDispatch(rt, ctx, { id: missingId, outcome: "delivered" }).catch(notAvailable);
      case "marketplace.reply":
        return await replyToReview(rt, ctx, { id: missingId, reply: "x" }).catch(notAvailable);

      // --- Business compliance (ADR-077). Each call is refused or reads only this store; uploads have no bucket here.
      case "compliance.get":
        return await getCompliance(rt, ctx);
      case "compliance.setSellsFood":
        return await setSellsFood(rt, ctx, false);
      case "compliance.requestUpload":
        return await requestCertificateUpload(rt, ctx, { kind: "gst", mime: "application/pdf", bytes: 10 }).catch(notAvailable);
      case "compliance.submit":
        return await submitCompliance(rt, ctx, { kind: "gst", number: "NOT-A-GSTIN", certificateKey: "x", legalName: "x", state: "Delhi" }).catch(notAvailable);
      case "compliance.certificateUrl":
        return await getOwnCertificateUrl(rt, ctx, "gst").catch(notAvailable);

      case "planAndBilling.get":
        return await getPlanAndBilling(rt, ctx);
      case "planAndBilling.availablePlans":
        return await listAvailablePlans(rt, ctx);
      case "planAndBilling.compare":
        return await getPlanCompare(rt, ctx);
      case "planAndBilling.requestChange": {
        const plans = await listAvailablePlans(rt, ctx);
        const target = plans[0];
        if (!target) throw new Error("No available plans");
        return await requestPlanChange(rt, asOwner(ctx), {
          toPlanId: target.id,
          interval: "monthly",
          note: "Isolation test request",
        });
      }
      // (A permission failure must still reject; only "billing is not available" is turned into a value.)
      // Online billing is not enabled in this suite, so both answer with their "not available" message (no tenant data involved).
      case "planAndBilling.subscribe":
        return await subscribeToPlan(rt, asOwner(ctx), { planCode: "starter", interval: "monthly" }).catch(notAvailable);
      case "planAndBilling.redeemPromo":
        // An unknown code is refused before any tenant data is written.
        return await redeemPlanPromo(rt, asOwner(ctx), { code: "NO-SUCH-CODE" }).catch(notAvailable);
      case "planAndBilling.cancelSubscription":
        return await cancelPlanSubscription(rt, asOwner(ctx)).catch(notAvailable);
      case "planAndBilling.cancelRequest": {
        // Need an open request to cancel
        const plans = await listAvailablePlans(rt, ctx);
        const target = plans[0];
        if (!target) throw new Error("No available plans");
        let reqId: string;
        try {
          const req = await requestPlanChange(rt, asOwner(ctx), {
            toPlanId: target.id,
            interval: "monthly",
            note: "To cancel",
          });
          reqId = req.id;
        } catch {
          // If already open, get it from view
          const view = await getPlanAndBilling(rt, ctx);
          reqId = view.openPlanChangeRequest!.id;
        }
        return await cancelPlanChangeRequest(rt, asOwner(ctx), { id: reqId });
      }

      // --- M8 Custom Domains ---
      case "domains.list":
        return await listTenantDomains(rt, ctx);
      case "domains.add": {
        return await addCustomDomain(rt, ctx, {
          hostname: `iso-add-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.storetest.org`,
          provider: {
            isConfigured: () => true,
            createCustomHostname: async (h: string) => ({
              providerHostnameId: "cf_hn_iso_add",
              hostname: h,
              cnameTarget: "stores.bcom.si",
              status: "awaiting_dns",
              sslStatus: "initializing",
            }),
            getCustomHostnameStatus: async () => ({ providerHostnameId: "cf_hn_iso_add", hostname: "", status: "awaiting_dns", sslStatus: "initializing" }),
            deleteCustomHostname: async () => ({ deleted: true }),
          },
        });
      }
      case "domains.verify": {
        const d = await addCustomDomain(rt, ctx, {
          hostname: `iso-ver-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.storetest.org`,
          provider: {
            isConfigured: () => true,
            createCustomHostname: async (h: string) => ({
              providerHostnameId: "cf_hn_iso_ver",
              hostname: h,
              cnameTarget: "stores.bcom.si",
              status: "awaiting_dns",
              sslStatus: "initializing",
            }),
            getCustomHostnameStatus: async () => ({ providerHostnameId: "cf_hn_iso_ver", hostname: "", status: "awaiting_dns", sslStatus: "initializing" }),
            deleteCustomHostname: async () => ({ deleted: true }),
          },
        });
        return await verifyCustomDomain(rt, ctx, d.id);
      }
      case "domains.setPrimary": {
        const [activeDomain] = await rt._db.db
          .select()
          .from(schema.domains)
          .where(and(eq(schema.domains.tenantId, ctx.tenantId), eq(schema.domains.status, "active")))
          .limit(1);
        if (!activeDomain) throw new Error("No active domain found");
        return await setPrimaryDomain(rt, ctx, activeDomain.id);
      }
      case "domains.remove": {
        const d = await addCustomDomain(rt, ctx, {
          hostname: `iso-rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.storetest.org`,
          provider: {
            isConfigured: () => true,
            createCustomHostname: async (h: string) => ({
              providerHostnameId: "cf_hn_iso_rem",
              hostname: h,
              cnameTarget: "stores.bcom.si",
              status: "awaiting_dns",
              sslStatus: "initializing",
            }),
            getCustomHostnameStatus: async () => ({ providerHostnameId: "cf_hn_iso_rem", hostname: "", status: "awaiting_dns", sslStatus: "initializing" }),
            deleteCustomHostname: async () => ({ deleted: true }),
          },
        });
        return await removeCustomDomain(rt, ctx, d.id);
      }

      // --- Product images ---
      case "products.attachMedia": {
        const key = `${ctx.tenantId}/products/attach-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
        const localTarget = path.join(tempMediaDir, key);
        fs.mkdirSync(path.dirname(localTarget), { recursive: true });
        const png1x1 = Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          "base64",
        );
        fs.writeFileSync(localTarget, png1x1);
        const m = await createMediaRecord(rt, ctx, { storageKey: key, mime: "image/png", bytes: png1x1.length, filename: "attach.png" });
        const prod = await createProduct(rt, ctx, { title: `Attach ${Date.now()}`, variants: [{ sku: `ATT-${Date.now()}`, title: "D", price: 100 }] });
        return await attachProductMedia(rt, ctx, { productId: prod.id, mediaId: m.id });
      }
      case "products.detachMedia": {
        const key = `${ctx.tenantId}/products/detach-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
        const localTarget = path.join(tempMediaDir, key);
        fs.mkdirSync(path.dirname(localTarget), { recursive: true });
        const png1x1 = Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          "base64",
        );
        fs.writeFileSync(localTarget, png1x1);
        const m = await createMediaRecord(rt, ctx, { storageKey: key, mime: "image/png", bytes: png1x1.length, filename: "detach.png" });
        const prod = await createProduct(rt, ctx, { title: `Detach ${Date.now()}`, variants: [{ sku: `DET-${Date.now()}`, title: "D", price: 100 }] });
        const link = await attachProductMedia(rt, ctx, { productId: prod.id, mediaId: m.id });
        return await detachProductMedia(rt, ctx, { productId: prod.id, productMediaId: link.id });
      }
      case "products.reorderMedia": {
        const key1 = `${ctx.tenantId}/products/reorder-1-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
        const key2 = `${ctx.tenantId}/products/reorder-2-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
        const local1 = path.join(tempMediaDir, key1);
        const local2 = path.join(tempMediaDir, key2);
        fs.mkdirSync(path.dirname(local1), { recursive: true });
        const png1x1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
        fs.writeFileSync(local1, png1x1);
        fs.writeFileSync(local2, png1x1);
        const m1 = await createMediaRecord(rt, ctx, { storageKey: key1, mime: "image/png", bytes: png1x1.length, filename: "1.png" });
        const m2 = await createMediaRecord(rt, ctx, { storageKey: key2, mime: "image/png", bytes: png1x1.length, filename: "2.png" });
        const prod = await createProduct(rt, ctx, { title: `Reorder ${Date.now()}`, variants: [{ sku: `REO-${Date.now()}`, title: "D", price: 100 }] });
        const link1 = await attachProductMedia(rt, ctx, { productId: prod.id, mediaId: m1.id });
        const link2 = await attachProductMedia(rt, ctx, { productId: prod.id, mediaId: m2.id });
        return await reorderProductMedia(rt, ctx, {
          id: prod.id,
          order: [link2.id, link1.id],
        });
      }
      case "products.updateMedia": {
        const key = `${ctx.tenantId}/products/updmed-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`;
        const local = path.join(tempMediaDir, key);
        fs.mkdirSync(path.dirname(local), { recursive: true });
        const png1x1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
        fs.writeFileSync(local, png1x1);
        const m = await createMediaRecord(rt, ctx, { storageKey: key, mime: "image/png", bytes: png1x1.length, filename: "upd.png" });
        const prod = await createProduct(rt, ctx, { title: `UpdMed ${Date.now()}`, variants: [{ sku: `UM-${Date.now()}`, title: "D", price: 100 }] });
        const link = await attachProductMedia(rt, ctx, { productId: prod.id, mediaId: m.id });
        return await updateProductMedia(rt, ctx, {
          id: prod.id,
          productMediaId: link.id,
          alt: "Updated alt",
        });
      }

      // --- Storefront mode ---
      case "storefront.getStatus":
        return await getStoreStatus(rt, ctx);
      case "storefront.updateStatus":
        return await updateStoreStatus(rt, ctx, { headline: "Isolation check" });

      // --- M8 Onboarding ---
      case "onboarding.get":
        assertPermission(ctx, "settings.write");
        return await getOnboardingProgress(rt, ctx);
      case "onboarding.dismiss":
        assertPermission(ctx, "settings.write");
        return await dismissOnboardingProgress(rt, ctx);

      // --- Analytics ---
      case "analytics.overview":
        return await getAnalyticsOverview(rt, ctx, { from: "2026-01-01", to: "2026-01-31" });
      case "analytics.report":
        return await getAnalyticsReport(rt, ctx, { id: "sales_over_time", from: "2026-01-01", to: "2026-01-31" });

      // --- Dashboard search ---
      case "search.global":
        return await searchAdminRecords(rt, ctx, { q: "test", types: ["order", "customer", "product"], limit: 5 });

      // --- Abandoned checkouts ---
      case "abandonedCheckouts.list":
        return await listAdminAbandonedCheckouts(rt, ctx);
      case "abandonedCheckouts.stats":
        return await getAdminAbandonedCheckoutStats(rt, ctx);
      case "abandonedCheckouts.recoveryLink":
        return await getAbandonedRecoveryLink(rt, ctx, { cartId: await abandonedCartFixture(rt, ctx) });
      case "abandonedCheckouts.messages":
        return await listAbandonedRecoveryMessages(rt, ctx, { cartId: "00000000-0000-7000-8000-00000000dead" });
      case "abandonedCheckouts.sendMessage":
        return await sendAbandonedRecoveryMessage(rt, ctx, { cartId: await abandonedCartFixture(rt, ctx), subject: "Still here", message: "Your items are waiting." });

      // --- Customers create ---
      case "customers.create":
        return await createAdminCustomer(rt, ctx, {
          name: `Customer-${Date.now()}`,
          email: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.com`,
          phone: `+9198${Math.floor(10000000 + Math.random() * 90000000)}`,
        });

      // --- Order settings & stats & draft estimate ---
      case "orderSettings.get":
        return await getOrderSettings(rt, ctx);
      case "orderSettings.update":
        return await updateOrderSettings(rt, ctx, { prefix: "ORD-" });
      case "checkoutSettings.get":
        return await getCheckoutSettings(rt, ctx);
      case "checkoutSettings.update":
        return await updateCheckoutSettings(rt, ctx, { guestCheckout: true });
      // --- Tier B: a store's own Google sign-in for its customers ---
      case "socialAuth.get":
        return await getStoreGoogleSignin(rt, ctx);
      case "socialAuth.setClientId":
      case "socialAuth.update":
      case "socialAuth.startVerification":
      case "socialAuth.disconnect": {
        // The store needs Super Admin's customer switch and a live custom domain (platform role owns both tables).
        await rtPlatform._db.db.execute(sql`UPDATE platform_auth_providers SET customer_signin_allowed = true WHERE provider = 'google'`);
        await rtPlatform._db.db.execute(
          sql`INSERT INTO domains (tenant_id, hostname, type, status, is_primary) VALUES (${ctx.tenantId}, ${`iso-${ctx.tenantId.slice(0, 8)}.example.test`}, 'custom', 'active', false) ON CONFLICT (hostname) DO NOTHING`,
        );
        const saved = await setStoreGoogleClientId(rt, ctx, { clientId: "123456789012-isolationclient.apps.googleusercontent.com" });
        if (procPath === "socialAuth.setClientId") return saved;
        if (procPath === "socialAuth.update") return await updateStoreGoogleSignin(rt, ctx, { oneTapEnabled: false });
        if (procPath === "socialAuth.startVerification") return await startStoreGoogleVerification(rt, ctx, "isolation-secret-0123456789abcdef0123");
        return await disconnectStoreGoogle(rt, ctx);
      }
      case "customerAccountSettings.get":
        return await getCustomerAccountSettings(rt, ctx);
      case "customerAccountSettings.update":
        return await updateCustomerAccountSettings(rt, ctx, { showSignInLinks: true });
      case "orders.estimateDraft":
        return await estimateAdminDraftOrder(rt, ctx, {
          shippingAddress: { state: "Delhi", pincode: "110001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
      case "orders.stats":
        return await getAdminOrderStats(rt, ctx);
      case "orders.profit": {
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `profit-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
        return await getAdminOrderProfit(rt, ctx, { id: draft.orderId });
      }
      case "orders.addAdjustment":
      case "orders.removeAdjustment": {
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `adj-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
        const added = await addOrderAdjustment(rt, ctx, { id: draft.orderId, type: "shipping", direction: "subtract", amount: 100 });
        if (procPath === "orders.addAdjustment") return added;
        return await removeOrderAdjustment(rt, ctx, { id: draft.orderId, adjustmentId: added.adjustments[0]!.id });
      }

      // --- Preorders ---
      case "preorders.list":
        return await listPreorders(rt, ctx);
      case "preorders.stats":
        return await getPreorderStats(rt, ctx);
      case "preorders.changeShipDate": {
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `pre-change-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
        await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
          await tx
            .update(schema.orders)
            .set({ shipsOn: "2026-12-01" })
            .where(eq(schema.orders.id, draft.orderId));
          await tx
            .update(schema.orderItems)
            .set({ shipsOn: "2026-12-01" })
            .where(eq(schema.orderItems.orderId, draft.orderId));
        });
        return await changePreorderShipDate(rt, ctx, {
          orderIds: [draft.orderId],
          shipsOn: "2026-12-15",
          reason: "Factory delay",
        });
      }
      case "preorders.releaseNow": {
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `pre-rel-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
        await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
          await tx
            .update(schema.orders)
            .set({ shipsOn: "2026-12-01" })
            .where(eq(schema.orders.id, draft.orderId));
        });
        return await releasePreorderNow(rt, ctx, { id: draft.orderId });
      }

      // --- B2B (ADR-062): every procedure runs on records made in the caller's own store ---
      case "b2b.settings.get":
      case "b2b.settings.save":
      case "b2b.priceLists.list":
      case "b2b.priceLists.save":
      case "b2b.priceLists.delete":
      case "b2b.priceLists.items":
      case "b2b.priceLists.saveItems":
      case "b2b.priceLists.import":
      case "b2b.companies.list":
      case "b2b.companies.get":
      case "b2b.companies.statement":
      case "b2b.companies.prices":
      case "b2b.companies.createOrder":
      case "b2b.companies.tally":
      case "b2b.companies.save":
      case "b2b.companies.delete":
      case "b2b.companies.addContact":
      case "b2b.companies.removeContact":
      case "b2b.companies.catalog":
      case "b2b.orders.cancel":
      case "b2b.orders.archive":
      case "b2b.orders.delete":
      case "b2b.orders.message":
      case "b2b.orders.list":
      case "b2b.orders.get":
      case "b2b.orders.preview":
      case "b2b.orders.send":
      case "b2b.orders.decline":
      case "b2b.orders.place":
      case "b2b.orders.verifyPayment":
      case "b2b.orders.recordPayment":
      case "b2b.orders.decideClaim": {
        const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        // B2B needs a plan that includes it. The store has no subscription for the rest of the suite, so this one is removed again.
        const [growth] = await dbPlatform.db.select({ id: schema.plans.id }).from(schema.plans).where(eq(schema.plans.code, "growth"));
        const [subscription] = await dbPlatform.db.insert(schema.subscriptions).values({ tenantId: ctx.tenantId, planId: growth!.id, status: "active" }).returning({ id: schema.subscriptions.id });
        try {
        const address = { fullName: "Iso Traders", phone: "+919876543210", addressLine1: "1 Road", city: "Pune", state: "Maharashtra", pincode: "411001", country: "IN" };
        const fx = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
          const tenantId = ctx.tenantId;
          const [list] = await tx.insert(schema.priceLists).values({ tenantId, name: `ISO ${stamp}` }).returning({ id: schema.priceLists.id });
          const [company] = await tx.insert(schema.b2bCompanies).values({ tenantId, name: `ISO ${stamp}`, priceListId: list!.id }).returning({ id: schema.b2bCompanies.id });
          const [customer] = await tx.insert(schema.customers).values({ tenantId, email: `b2b-${stamp}@test.com`, name: "Iso", emailVerified: true }).returning({ id: schema.customers.id });
          const [contact] = await tx.insert(schema.b2bContacts).values({ tenantId, companyId: company!.id, customerId: customer!.id }).returning({ id: schema.b2bContacts.id });
          const placed = procPath === "b2b.orders.decideClaim";
          if (placed) await tx.delete(schema.b2bOrders).where(eq(schema.b2bOrders.orderId, testOrderA));
          const sent = procPath === "b2b.orders.place" || procPath === "b2b.orders.verifyPayment" || procPath === "b2b.orders.recordPayment";
          const [order] = await tx.insert(schema.b2bOrders).values({
            tenantId, number: `ISO-${stamp}`, companyId: company!.id, customerId: customer!.id,
            status: placed ? "placed" : sent ? "so_sent" : "po_submitted", orderId: placed ? testOrderA : null,
            advancePercent: procPath === "b2b.orders.place" ? 0 : 100, grandTotal: 100000, shippingAddress: address,
          }).returning({ id: schema.b2bOrders.id });
          const [line] = await tx.insert(schema.b2bOrderLines).values({ tenantId, b2bOrderId: order!.id, variantId: testVariantA, productTitle: "Sample T-Shirt", requestedQty: 1, quantity: 1, listUnitPrice: 100000, unitPrice: 100000 }).returning({ id: schema.b2bOrderLines.id });
          const [payment] = procPath === "b2b.orders.verifyPayment"
            ? await tx.insert(schema.b2bPayments).values({ tenantId, b2bOrderId: order!.id, amount: 1000, method: "bank_transfer", status: "submitted", reference: stamp, submittedBy: "buyer" }).returning({ id: schema.b2bPayments.id })
            : [];
          const [claim] = placed
            ? await tx.insert(schema.b2bClaims).values({ tenantId, b2bOrderId: order!.id, type: "damaged", lines: [], amount: 500, note: "iso" }).returning({ id: schema.b2bClaims.id })
            : [];
          return { listId: list!.id, companyId: company!.id, contactId: contact!.id, orderId: order!.id, lineId: line!.id, paymentId: payment?.id ?? "", claimId: claim?.id ?? "" };
        });
        const salesOrder = {
          id: fx.orderId, lines: [{ id: fx.lineId, quantity: 1, unitPrice: 100000 }], shippingAmount: 0, packagingAmount: 0, otherAmount: 0, termName: "Full advance",
          advancePercent: 100, balanceDue: "before_dispatch" as const, balanceDays: 0, allowOnline: false, allowBankTransfer: true, validDays: 7,
        };
        switch (procPath) {
          case "b2b.settings.get": return await getB2bSettings(rt, ctx);
          case "b2b.settings.save": return await saveB2bSettings(rt, ctx, { enabled: false, paymentTerms: DEFAULT_PAYMENT_TERMS, defaultTermId: "full-advance", allowOnline: false, allowBankTransfer: true, bankDetails: "", claimWindowDays: 7, validityDays: 7 });
          case "b2b.priceLists.list": return await listPriceLists(rt, ctx);
          case "b2b.priceLists.save": return await savePriceList(rt, ctx, { id: fx.listId, name: `ISO renamed ${stamp}`, basePriceListId: null, adjustmentBps: -100 });
          case "b2b.priceLists.delete": {
            const free = await savePriceList(rt, ctx, { name: `ISO free ${stamp}`, basePriceListId: null, adjustmentBps: 0 });
            return await deletePriceList(rt, ctx, { id: free.id });
          }
          case "b2b.priceLists.items": return await listPriceListItems(rt, ctx, { id: fx.listId });
          case "b2b.priceLists.saveItems": return await savePriceListItems(rt, ctx, { id: fx.listId, items: [{ variantId: testVariantA, fixedPrice: 90000, minQty: null, step: null, hidden: false, breaks: [] }] });
          case "b2b.priceLists.import": return await importPriceList(rt, ctx, { id: fx.listId, apply: false, rows: [] });
          case "b2b.companies.list": return await listCompanies(rt, ctx);
          case "b2b.companies.get": return await getCompany(rt, ctx, { id: fx.companyId });
          case "b2b.companies.tally": return await exportTallyVouchers(rt, ctx, { from: "2026-01-01", to: "2027-12-31" });
          case "b2b.companies.createOrder": {
            // Needs a buyer who can order: a verified contact, the feature on and a product with a known SKU.
            await saveB2bSettings(rt, ctx, { enabled: true, paymentTerms: DEFAULT_PAYMENT_TERMS, defaultTermId: "full-advance", allowOnline: false, allowBankTransfer: true, bankDetails: "", claimWindowDays: 7, validityDays: 7 });
            const sku = `ISO-B2B-${stamp}`;
            await withTenant(rt._db.db, tenantA, async (tx) => {
              await tx.update(schema.customers).set({ emailVerified: true }).where(sql`id in (select customer_id from b2b_contacts where company_id = ${fx.companyId})`);
              await tx.update(schema.variants).set({ sku }).where(sql`id = ${testVariantA}`);
              await tx.update(schema.products).set({ status: "active", deletedAt: null }).where(sql`id = (select product_id from variants where id = ${testVariantA})`);
              await tx.update(schema.b2bCompanies).set({ status: "active", shippingAddress: { fullName: "ISO", addressLine1: "1 Road", city: "Pune", state: "Maharashtra", pincode: "411001" } }).where(sql`id = ${fx.companyId}`);
            });
            return await createOrderForCompany(rt, ctx, { id: fx.companyId, lines: [{ variantId: testVariantA, quantity: 1 }] });
          }
          case "b2b.companies.prices": return await previewCompanyPrices(rt, ctx, { id: fx.companyId });
          case "b2b.companies.statement": return await getCompanyStatement(rt, ctx, { id: fx.companyId });
          case "b2b.companies.save": return await saveCompany(rt, ctx, { id: fx.companyId, name: "Renamed", status: "active", priceListId: fx.listId, termId: null, shippingAddress: null, billingAddress: null });
          case "b2b.companies.delete": {
            const empty = await saveCompany(rt, ctx, { name: `ISO empty ${stamp}`, status: "active", priceListId: null, termId: null, shippingAddress: null, billingAddress: null });
            return await deleteCompany(rt, ctx, { id: empty.id });
          }
          case "b2b.companies.addContact": return await addContact(rt, ctx, { companyId: fx.companyId, email: `new-${stamp}@test.com`, name: "New" });
          case "b2b.companies.removeContact": return await removeContact(rt, ctx, { id: fx.contactId });
          case "b2b.companies.catalog": return await getCompanyOrderCatalog(rt, ctx, { id: fx.companyId });
          case "b2b.orders.cancel": return requireAll(await cancelB2bOrders(rt, ctx, { ids: [fx.orderId], reason: "Iso" }));
          case "b2b.orders.archive":
          case "b2b.orders.delete": {
            await withTenant(rt._db.db, ctx.tenantId, (tx) => tx.update(schema.b2bOrders).set({ status: "cancelled", archivedAt: procPath === "b2b.orders.delete" ? new Date() : null }).where(sql`id = ${fx.orderId}`));
            return requireAll(procPath === "b2b.orders.delete"
              ? await deleteB2bOrders(rt, ctx, { ids: [fx.orderId] })
              : await archiveB2bOrders(rt, ctx, { ids: [fx.orderId], archived: true }));
          }
          case "b2b.orders.message": return await postB2bMessage(rt, ctx, { id: fx.orderId, body: "Iso" });
          case "b2b.orders.list": return await listB2bOrders(rt, ctx);
          case "b2b.orders.get": return await getB2bOrder(rt, ctx, { id: fx.orderId });
          case "b2b.orders.preview": return await previewSalesOrder(rt, ctx, salesOrder);
          case "b2b.orders.send": return await sendSalesOrder(rt, ctx, salesOrder);
          case "b2b.orders.decline": return await declineB2bOrder(rt, ctx, { id: fx.orderId, reason: "Out of stock" });
          case "b2b.orders.place": {
            try {
              return await retryPlaceB2bOrder(rt, ctx, { id: fx.orderId });
            } catch (err) {
              // The hand-made totals do not match today's tax settings; reaching that check proves the call was allowed.
              if (/settings changed|enough stock/.test(String(err))) return null;
              throw err;
            }
          }
          case "b2b.orders.verifyPayment": return await verifyB2bPayment(rt, ctx, { paymentId: fx.paymentId, approve: false, reason: "Not found" });
          case "b2b.orders.recordPayment": return await recordB2bPayment(rt, ctx, { id: fx.orderId, amount: 1000, method: "cash" });
          case "b2b.orders.decideClaim": return await decideB2bClaim(rt, ctx, { claimId: fx.claimId, decision: "rejected", note: "Checked" });
        }
        throw new Error(`Unhandled b2b proc: ${procPath}`);
        } finally {
          await dbPlatform.db.delete(schema.subscriptions).where(eq(schema.subscriptions.id, subscription!.id));
        }
      }

      // --- Quotes ---
      case "quotes.list":
        return await listAdminQuotes(rt, ctx);
      case "quotes.stats":
        return await getAdminQuoteStats(rt, ctx);
      case "quotes.get":
      case "quotes.updateNote":
      case "quotes.markLost":
      case "quotes.reopen":
      case "quotes.delete":
      case "quotes.linkOrder": {
        let quoteId = "";
        await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
          const [q] = await tx
            .insert(schema.quoteRequests)
            .values({
              tenantId: ctx.tenantId,
              number: `QT-ISO-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              productId: testProductA,
              variantId: testVariantA,
              productTitle: "Sample T-Shirt",
              variantTitle: "Small / Black",
              quantity: 5,
              name: "Quote Lead",
              email: `quote-${Date.now()}@test.com`,
              phone: "+919876543210",
              status: "new",
            })
            .returning({ id: schema.quoteRequests.id });
          quoteId = q!.id;
        });

        if (procPath === "quotes.get") return await getAdminQuoteDetail(rt, ctx, { id: quoteId });
        if (procPath === "quotes.updateNote") return await updateAdminQuoteNote(rt, ctx, { id: quoteId, adminNote: "Follow up" });
        if (procPath === "quotes.markLost") return await markAdminQuoteLost(rt, ctx, { id: quoteId, reason: "Too expensive" });
        if (procPath === "quotes.reopen") {
          await markAdminQuoteLost(rt, ctx, { id: quoteId, reason: "Test lost" });
          return await reopenAdminQuote(rt, ctx, { id: quoteId });
        }
        if (procPath === "quotes.delete") return await deleteAdminQuote(rt, ctx, { id: quoteId });
        if (procPath === "quotes.linkOrder") return await linkOrderToQuote(rt, ctx, { id: quoteId, orderId: testOrderA });
        throw new Error(`Unhandled quotes proc: ${procPath}`);
      }

      // --- Return settings & return details/stats ---
      case "returnSettings.get":
        return await getReturnSettings(rt, ctx);
      case "returnSettings.update":
        return await updateReturnSettings(rt, ctx, { acceptReturns: true, returnWindowDays: 14 });
      case "returns.stats":
        return await getAdminReturnStats(rt, ctx);
      case "returns.archive":
      case "returns.restore":
      case "returns.delete": {
        // The shared fixture variant runs low on stock across the generated cases; top it up first.
        await adjustInventory(rt, ctx, { variantId: testVariantA, locationId: testLocationA, quantityDelta: 5, reason: "received" });
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `ret-arch-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
        await advanceAdminOrder(rt, ctx, { id: draft.orderId, to: "delivered" });
        const [line] = await getAdminOrderDetail(rt, ctx, { id: draft.orderId }).then((d) => d.items);
        const req = await requestReturn(rt, ctx, {
          orderId: draft.orderId,
          reason: "Size or fit",
          items: [{ orderItemId: line!.id, quantity: 1 }],
        });
        // Only closed-out returns can be archived, so cancel first.
        await cancelReturn(rt, ctx, { returnId: req.returnId, reason: "Customer changed mind" });
        if (procPath === "returns.archive") return await archiveAdminReturn(rt, ctx, { id: req.returnId });
        await archiveAdminReturn(rt, ctx, { id: req.returnId });
        if (procPath === "returns.restore") return await restoreAdminReturn(rt, ctx, { id: req.returnId });
        return await deleteAdminReturn(rt, ctx, { id: req.returnId });
      }
      case "returns.get": {
        const draft = await createAdminDraftOrder(rt, ctx, {
          email: `ret-get-${Date.now()}@test.com`,
          phone: "+919876543210",
          shippingAddress: { line1: "123 MG Road", city: "Bengaluru", stateCode: "KA", pincode: "560001" },
          items: [{ variantId: testVariantA, quantity: 1 }],
        });
        await advanceAdminOrder(rt, ctx, { id: draft.orderId, to: "delivered" });
        const [line] = await getAdminOrderDetail(rt, ctx, { id: draft.orderId }).then((d) => d.items);
        const req = await requestReturn(rt, ctx, {
          orderId: draft.orderId,
          reason: "Size or fit",
          items: [{ orderItemId: line!.id, quantity: 1 }],
        });
        return await getAdminReturnDetail(rt, ctx, { id: req.returnId });
      }

      case "categories.stats":
        return await getCategoryStats(rt, ctx);
      case "categories.get":
        return await getCategory(rt, ctx, { id: testCategoryA });
      case "collections.stats":
        return await getCollectionStats(rt, ctx);
      case "brands.stats":
        return await getBrandStats(rt, ctx);
      case "brands.get":
        return await getBrand(rt, ctx, { id: testBrandA });
      case "locations.stats":
        return await getLocationStats(rt, ctx);
      case "locations.list":
        return await listLocations(rt, ctx);
      case "locations.get":
        return await getLocation(rt, ctx, { id: testLocationA });
      case "locations.create":
        return await createLocation(rt, ctx, { name: `Loc-${Date.now()}` });
      case "locations.update":
        return await updateLocation(rt, ctx, { id: testLocationA, name: "Updated Location" });
      case "locations.delete": {
        const l = await createLocation(rt, ctx, { name: `Del Loc-${Date.now()}` });
        return await deleteLocation(rt, ctx, { id: l.id });
      }
      case "reviews.list":
        return await listAdminReviews(rt, ctx);
      case "reviews.stats":
        return await getAdminReviewStats(rt, ctx);
      case "reviews.get":
      case "reviews.publish":
      case "reviews.hold":
      case "reviews.delete":
      case "reviews.reply":
      case "reviews.bulkPublish":
      case "reviews.bulkHold":
      case "reviews.bulkDelete":
      case "reviews.setStatus": {
        let reviewId = "";
        await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
          const [r] = await tx
            .insert(schema.reviews)
            .values({ tenantId: ctx.tenantId, productId: testProductA, reviewerName: "Iso Reviewer", rating: 4, body: "Isolation review", status: "on_hold" })
            .returning({ id: schema.reviews.id });
          reviewId = r!.id;
        });
        if (procPath === "reviews.get") return await getAdminReviewDetail(rt, ctx, reviewId);
        if (procPath === "reviews.publish") return await publishAdminReview(rt, ctx, reviewId);
        if (procPath === "reviews.hold") return await holdAdminReview(rt, ctx, reviewId);
        if (procPath === "reviews.delete") return await deleteAdminReview(rt, ctx, reviewId);
        if (procPath === "reviews.reply") return await replyAdminReview(rt, ctx, { id: reviewId, replyText: "Thanks" });
        if (procPath === "reviews.bulkPublish") return await bulkPublishAdminReviews(rt, ctx, [reviewId]);
        if (procPath === "reviews.bulkHold") return await bulkHoldAdminReviews(rt, ctx, [reviewId]);
        if (procPath === "reviews.setStatus") return await setAdminReviewStatus(rt, ctx, { ids: [reviewId], status: "spam" });
        return await bulkDeleteAdminReviews(rt, ctx, [reviewId]);
      }
      case "forms.list":
        return await listAdminFormSubmissions(rt, ctx);
      case "forms.setStatus":
      case "forms.delete": {
        let id = "";
        await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
          const [r] = await tx.insert(schema.formSubmissions).values({ tenantId: ctx.tenantId, name: "Iso", email: "iso-form@example.com" }).returning({ id: schema.formSubmissions.id });
          id = r!.id;
        });
        return procPath === "forms.setStatus" ? await setAdminFormSubmissionStatus(rt, ctx, { ids: [id], status: "read" }) : await deleteAdminFormSubmissions(rt, ctx, { ids: [id] });
      }
      case "savedForms.list":
        return await listSavedForms(rt, ctx);
      case "savedForms.create":
        return await createSavedForm(rt, ctx, { name: "Iso form", kind: "contact" });
      case "savedForms.get":
      case "savedForms.update":
      case "savedForms.duplicate":
      case "savedForms.setArchived":
      case "savedForms.delete": {
        const made = await createSavedForm(rt, ctx, { name: "Iso form", kind: "subscribe" });
        if (procPath === "savedForms.get") return await getSavedForm(rt, ctx, { id: made.id });
        if (procPath === "savedForms.update") return await updateSavedForm(rt, ctx, { id: made.id, name: "Iso form 2" });
        if (procPath === "savedForms.duplicate") return await duplicateSavedForm(rt, ctx, { id: made.id });
        if (procPath === "savedForms.setArchived") return await setSavedFormsArchived(rt, ctx, { ids: [made.id], archived: true });
        await setSavedFormsArchived(rt, ctx, { ids: [made.id], archived: true });
        return await deleteSavedForms(rt, ctx, { ids: [made.id] });
      }
      case "leads.list":
        return await listAdminLeads(rt, ctx);
      case "leads.unsubscribe": {
        let id = "";
        await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
          const [r] = await tx.insert(schema.newsletterSubscribers).values({ tenantId: ctx.tenantId, email: `iso-lead-${Date.now()}@example.com`, source: "footer" }).returning({ id: schema.newsletterSubscribers.id });
          id = r!.id;
        });
        return await unsubscribeAdminLead(rt, ctx, { id });
      }
      case "reviews.create":
        return await createAdminReview(rt, ctx, { productId: testProductA, reviewerName: "Iso Manual", rating: 5, body: "Manual isolation review" });
      case "reviews.import":
        return await importAdminReviews(rt, ctx, { rows: [{ productHandle: "no-such-handle", reviewerName: "x", rating: 5, body: "y", status: "published" }] });
      // --- Settings rebuild phases 4-8: every procedure runs through the real permission and tenant checks ---
      case "taxSettings.get":
        return await getTaxSettings(rt, ctx);
      case "taxSettings.update":
        return await updateTaxSettings(rt, ctx, { pricesIncludeTax: true });
      case "taxClasses.list":
        return await listTaxClasses(rt, ctx);
      case "taxClasses.create":
        return await createTaxClass(rt, ctx, { name: `Iso Class ${Date.now()}`, rateBps: 500, isDefault: false });
      case "taxPlaces.get":
        return await getTaxPlaces(rt, ctx);
      case "taxPlaces.setRegistrations":
        return await setTaxRegistrations(rt, ctx, { country: "CA", rows: [{ region: "BC", number: "ISO-1" }] });
      case "taxPlaces.test": {
        const c = await createTaxClass(rt, ctx, { name: `Iso Place ${Date.now()}`, rateBps: 500, isDefault: false });
        return await testTaxPlace(rt, ctx, { country: "US", region: "CA", taxClassId: c.id, amount: 1000 });
      }
      case "taxClasses.update":
      case "taxClasses.delete": {
        const c = await createTaxClass(rt, ctx, { name: `Iso Class ${Date.now()}`, rateBps: 500, isDefault: false });
        if (procPath === "taxClasses.update") return await updateTaxClass(rt, ctx, { id: c.id, name: `${c.name} v2` });
        return await deleteTaxClass(rt, ctx, c.id);
      }
      case "notifications.rules":
        return await getStoreNotificationRules(rt, ctx);
      case "notifications.updateRule":
        return await updateStoreNotificationRule(rt, ctx, { eventKey: "store_new_order", channel: "email", extraEmails: ["iso@iso.test"] });
      case "notifications.branding":
        return await getStoreEmailBranding(rt, ctx);
      case "notifications.updateBranding":
        return await updateStoreEmailBranding(rt, ctx, { accent: "#0b6b42" });
      case "notifications.previewBranding":
        return await previewStoreEmailBranding(rt, ctx, { accent: "#0b6b42" });
      case "notifications.inbox":
        return await listStoreInbox(rt, ctx);
      case "notifications.markInbox":
        return await markStoreInbox(rt, ctx, { all: true });
      case "notifications.activity":
        return await listStoreActivity(rt, ctx);
      case "notifications.pushConfig":
        return await getPushConfig(rt, ctx);
      case "notifications.pushSubscribe":
        await savePushSubscription(rt, ctx, { endpoint: "https://fcm.googleapis.com/fcm/send/iso", p256dh: "p", auth: "a" });
        return { ok: true };
      case "notifications.pushRegisterApp":
        await saveAppPushDevice(rt, ctx, { token: "iso-app-token-0123456789" });
        return { ok: true };
      case "notifications.pushUnsubscribe":
        await removePushSubscription(rt, ctx, "https://fcm.googleapis.com/fcm/send/iso");
        return { ok: true };
      case "notifications.pushTest":
        await requestTestPush(rt, ctx);
        return { ok: true };
      case "notificationSettings.get":
        return await getNotificationSettings(rt, ctx);
      case "notificationSettings.update":
        return await updateNotificationSettings(rt, ctx, { staff: { newOrder: { enabled: true, recipients: ["ops@iso.test"] } } });
      case "policies.list":
        return await listPolicies(rt, ctx);
      case "policies.get":
        return await getPolicy(rt, ctx, "privacy");
      case "policies.versions":
        return await getPolicyVersions(rt, ctx, "privacy");
      case "policies.saveDraft":
      case "policies.publish":
      case "policies.restoreDraft": {
        const content = { v: 1, blocks: [{ type: "heading", level: 2, text: "Iso" }, { type: "paragraph", text: "Isolation policy body." }] };
        const saved = await savePolicyDraft(rt, ctx, { handle: "privacy", title: "Privacy Policy", content });
        if (procPath === "policies.saveDraft") return saved;
        const pub = await publishPolicy(rt, ctx, "privacy");
        if (procPath === "policies.publish") return pub;
        return await restorePolicyDraft(rt, ctx, { handle: "privacy", versionId: pub.publishedVersion!.id });
      }
      case "customerPrivacy.getSettings":
        return await getPrivacySettings(rt, ctx);
      case "customerPrivacy.updateSettings":
        return await updatePrivacySettings(rt, ctx, { requestSlaDays: 30 });
      case "customerPrivacy.saveConversionCredentials": {
        // Saving needs a Pixel ID and the server encryption key; both are set up here so the authorised path can succeed.
        process.env.TENANT_SECRETS_KEY ??= "isolation-test-secret-key-32-chars!!";
        await updatePrivacySettings(rt, { ...ctx, permissions: [...ctx.permissions, "privacy.manage"] }, {
          consent: { ...DEFAULT_CONSENT_SETTINGS, enabled: true, integrations: { ga4MeasurementId: null, metaPixelId: "1234567890123456", metaTestEventCode: null } },
        });
        return await saveConversionCredentials(rt, ctx, { metaAccessToken: "isolation-token-0123456789-abcdef" });
      }
      case "customerPrivacy.clearConversionCredentials":
        return await clearConversionCredentials(rt, ctx, "meta");
      case "customerPrivacy.listRequests":
        return await listPrivacyRequests(rt, ctx);
      case "customerPrivacy.cookieInventory":
        return getCookieInventory(ctx);
      case "customerPrivacy.updateRequestStatus":
      case "customerPrivacy.exportCustomerData":
      case "customerPrivacy.eraseCustomerData":
      case "customerPrivacy.withdrawConsent": {
        let requestId = "";
        await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
          const [r] = await tx
            .insert(schema.privacyRequests)
            .values({
              tenantId: ctx.tenantId,
              requesterEmail: `iso-priv-${Date.now()}@nobody.test`,
              kind: procPath === "customerPrivacy.eraseCustomerData" ? "erasure" : procPath === "customerPrivacy.withdrawConsent" ? "withdraw_consent" : "access",
              status: "open",
              verifiedAt: new Date(),
              dueAt: new Date(Date.now() + 30 * 86_400_000),
            })
            .returning({ id: schema.privacyRequests.id });
          requestId = r!.id;
        });
        if (procPath === "customerPrivacy.updateRequestStatus") return await updatePrivacyRequestStatus(rt, ctx, { id: requestId, status: "in_progress" });
        if (procPath === "customerPrivacy.exportCustomerData") return await executePrivacyExport(rt, ctx, requestId);
        if (procPath === "customerPrivacy.eraseCustomerData") return await executePrivacyErasure(rt, ctx, requestId);
        return await executePrivacyWithdrawConsent(rt, ctx, requestId);
      }
      case "shipping.preview":
        return await previewShippingRate(rt, ctx, { subtotalPaise: 100000 });
      case "settingsUpdate.get":
        return await getSettingsUpdate(rt, ctx);
      case "settingsUpdate.apply": {
        // Owner-only. Opens the offer, applies, then removes the overrides so tenant A's flags are as they were.
        const keys = [SETTINGS_UPDATE_OFFER_FLAG, ...SETTINGS_UPDATE_FEATURES.map((f) => f.key)];
        const before = await dbPlatform.db.select().from(schema.tenantFeatureOverrides).where(eq(schema.tenantFeatureOverrides.tenantId, ctx.tenantId));
        await enableTenantFlags(dbPlatform.db, ctx.tenantId, [SETTINGS_UPDATE_OFFER_FLAG]);
        try {
          return await applySettingsUpdate(rt, ctx);
        } finally {
          const kept = new Set(before.map((r) => r.key));
          for (const key of keys) {
            if (!kept.has(key)) {
              await dbPlatform.db
                .delete(schema.tenantFeatureOverrides)
                .where(and(eq(schema.tenantFeatureOverrides.tenantId, ctx.tenantId), eq(schema.tenantFeatureOverrides.key, key)));
            }
          }
        }
      }
      case "storageUsage.get":
        return await getStorageUsage(rt, ctx);
      case "seo.health":
        return await getSeoHealth(rt, ctx);
      case "seo.links":
        return await getLinkHealth(rt, ctx);
      case "redirects.list":
        return await listRedirects(rt, ctx);
      case "redirects.create":
        return await createRedirect(rt, ctx, { from: `/iso-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, to: "/iso-target" });
      case "redirects.update": {
        const r = await createRedirect(rt, ctx, { from: `/iso-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, to: "/iso-target" });
        return await updateRedirect(rt, ctx, r.id, { to: "/iso-target-2" });
      }
      case "redirects.delete": {
        const r = await createRedirect(rt, ctx, { from: `/iso-d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, to: "/iso-target" });
        return await deleteRedirect(rt, ctx, r.id);
      }
      case "redirects.import":
        return await importRedirects(rt, ctx, [{ from: `/iso-i-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, to: "/iso-target" }]);
      case "storefront.listTransitions":
        return await listStoreStatusTransitions(rt, ctx, { limit: 5 });
      case "storefront.scheduleMaintenance":
      case "storefront.cancelScheduledMaintenance":
      case "storefront.endMaintenance": {
        // Owner-only; leaves the store as it found it so later procedures see a live store.
        const win = { startsAt: new Date(Date.now() + 3_600_000).toISOString(), endsAt: new Date(Date.now() + 7_200_000).toISOString() };
        if (procPath === "storefront.scheduleMaintenance") {
          const r = await scheduleMaintenance(rt, ctx, win);
          await cancelScheduledMaintenance(rt, ctx);
          return r;
        }
        if (procPath === "storefront.cancelScheduledMaintenance") {
          await scheduleMaintenance(rt, ctx, win);
          return await cancelScheduledMaintenance(rt, ctx);
        }
        return await endMaintenance(rt, ctx);
      }
      // --- Finance (docs/FINANCE-PLAN.md) ---
      case "finance.overview":
        return await getFinanceOverview(rt._db, ctx, { named: "30d" });
      case "finance.currencies":
        return await getDistinctCurrencies(rt._db, ctx);
      case "finance.ledger.list":
        return await listLedgerEntriesForAdmin(rt._db, ctx, {});
      case "finance.ledger.trialBalance":
        return await getTrialBalanceForAdmin(rt._db, ctx, {});
      case "finance.adjustments.list":
        return await listAdjustments(rt._db, ctx, {});
      case "finance.adjustments.create":
        return await createAdjustment(rt._db, ctx, {
          date: new Date().toISOString().slice(0, 10),
          accountDebit: "cash_bank",
          accountCredit: "cash_gateway",
          amount: 1000,
          currency: "INR",
          reason: "Isolation test adjustment",
        });
      case "finance.expenses.list":
        return await listExpenses(rt._db, ctx, {});
      case "finance.expenses.create":
      case "finance.expenses.update":
      case "finance.expenses.delete":
      case "finance.expenses.settle":
      case "finance.expenses.unsettle": {
        const created = await createExpense(rt._db, ctx, {
          date: new Date().toISOString().slice(0, 10),
          amount: 5000,
          currency: "INR",
          category: "other",
          paidFrom: procPath === "finance.expenses.settle" || procPath === "finance.expenses.unsettle" ? "unpaid" : "cash_bank",
          payee: "Isolation Test Vendor",
        });
        if (procPath === "finance.expenses.create") return created;
        if (procPath === "finance.expenses.update") return await updateExpense(rt._db, ctx, { id: created.id, note: "edited" });
        if (procPath === "finance.expenses.delete") return await deleteExpense(rt._db, ctx, created.id);
        const settleInput = {
          id: created.id,
          settledAt: new Date().toISOString().slice(0, 10),
          paidFrom: "cash_bank" as const,
        };
        if (procPath === "finance.expenses.settle") return await settleExpense(rt._db, ctx, settleInput);
        await settleExpense(rt._db, ctx, settleInput);
        return await unsettleExpense(rt._db, ctx, created.id);
      }
      case "finance.expenses.receiptPresign":
        return await createPresignedExpenseReceiptUpload(ctx, {
          fileName: "receipt.png",
          contentType: "image/png",
          sizeBytes: 1024,
          r2Config: { accessKeyId: "isolation-test-key", secretAccessKey: "isolation-test-secret", accountId: "isolation", bucketName: "isolation-private" },
        });
      case "finance.expenses.receiptUrl": {
        // an expense without a receipt resolves to null; the signed-URL path is covered in finance-expenses.int.test.ts
        const e = await createExpense(rt._db, ctx, {
          date: new Date().toISOString().slice(0, 10),
          amount: 1000,
          currency: "INR",
          category: "other",
          paidFrom: "cash_bank",
        });
        return await getExpenseReceiptUrl(rt._db, ctx, { expenseId: e.id });
      }
      case "finance.expenses.receiptFinalize": {
        const mediaId = crypto.randomUUID();
        // stub storage: a tiny PNG header so the magic-byte check passes without real R2
        const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
        const r2Config = { accessKeyId: "isolation-test-key", secretAccessKey: "isolation-test-secret", accountId: "isolation", bucketName: "isolation-private" };
        // real client config (needed to presign the view URL) with only the network calls stubbed
        const s3Client = createR2Client(r2Config);
        s3Client.send = (async (cmd: { constructor: { name: string } }) =>
          cmd.constructor.name === "HeadObjectCommand"
            ? { ContentLength: png.length }
            : { Body: { transformToByteArray: async () => png } }) as never;
        return await finalizeExpenseReceipt(rt._db, ctx, {
          mediaId,
          key: `tenants/${ctx.tenantId}/expense-receipts/${mediaId}.png`,
          s3Client,
          r2Config,
        });
      }
      case "finance.periods.list":
        return await listFiscalPeriods(rt._db, ctx);
      case "finance.periods.close":
      case "finance.periods.reopen": {
        const label = "2024-01";
        const closed = await closeFiscalPeriod(rt._db, ctx, { label, note: "isolation" });
        // leave the tenant open so both procedures can run in any order
        const reopened = await reopenFiscalPeriod(rt._db, ctx, { label, reason: "Isolation test reopen" });
        return procPath === "finance.periods.close" ? closed : reopened;
      }

      case "blog.categories.list":
        return await listBlogCategories(rt, ctx);
      case "blog.categories.create":
        return await createBlogCategory(rt, ctx, { name: `BlogCat-${Date.now()}` });
      case "blog.categories.update": {
        const c = await createBlogCategory(rt, ctx, { name: `BlogCatU-${Date.now()}` });
        await updateBlogCategory(rt, ctx, c.id, { name: "Renamed" });
        return { ok: true };
      }
      case "blog.categories.reorder": {
        const c = await createBlogCategory(rt, ctx, { name: `BlogCatR-${Date.now()}` });
        await reorderBlogCategories(rt, ctx, [c.id]);
        return { ok: true };
      }
      case "blog.categories.delete": {
        const c = await createBlogCategory(rt, ctx, { name: `BlogCatD-${Date.now()}` });
        await deleteBlogCategory(rt, ctx, c.id, null);
        return { ok: true };
      }
      case "blog.posts.list":
        return await listBlogPosts(rt, ctx);
      case "blog.posts.get": {
        const p = await createBlogPost(rt, ctx, { title: `BlogG-${Date.now()}` });
        return await getBlogPost(rt, ctx, p.id);
      }
      case "blog.posts.create":
        return await createBlogPost(rt, ctx, { title: `BlogC-${Date.now()}` });
      case "blog.posts.update": {
        const p = await createBlogPost(rt, ctx, { title: `BlogU-${Date.now()}` });
        return await updateBlogPost(rt, ctx, p.id, { title: "Updated post" });
      }
      case "blog.posts.publish": {
        const p = await createBlogPost(rt, ctx, { title: `BlogP-${Date.now()}` });
        return await publishBlogPost(rt, ctx, p.id);
      }
      case "blog.posts.schedule": {
        const p = await createBlogPost(rt, ctx, { title: `BlogS-${Date.now()}` });
        return await scheduleBlogPost(rt, ctx, p.id, new Date(Date.now() + 86_400_000));
      }
      case "blog.posts.unpublish": {
        const p = await createBlogPost(rt, ctx, { title: `BlogN-${Date.now()}`, status: "published" });
        return await unpublishBlogPost(rt, ctx, p.id);
      }
      case "blog.posts.duplicate": {
        const p = await createBlogPost(rt, ctx, { title: `BlogDup-${Date.now()}` });
        return await duplicateBlogPost(rt, ctx, p.id);
      }
      case "blog.posts.delete": {
        const p = await createBlogPost(rt, ctx, { title: `BlogX-${Date.now()}` });
        await deleteBlogPost(rt, ctx, p.id);
        return { ok: true };
      }
      case "blog.posts.previewLink": {
        const p = await createBlogPost(rt, ctx, { title: `BlogL-${Date.now()}` });
        await rt._db.db.insert(schema.domains).values({ tenantId: ctx.tenantId, hostname: `blog-${ctx.tenantId.slice(-6)}.isolation.test`, status: "active" }).onConflictDoNothing();
        return await createBlogPreviewLink(rt, ctx, p.id);
      }
      case "blog.posts.previewHtml":
        return await previewBlogHtml(rt, ctx, "<p>Hello</p>");
      case "blog.settings.get":
        return await getBlogSettings(rt, ctx);
      case "blog.settings.update":
        return await updateBlogSettings(rt, ctx, { postsPerPage: 9 });
      // --- Supplier apps (ADR-078): stores here have no supplier account, so each call stops at its own check ---
      case "suppliers.overview":
        return await getSupplierOverview(rt, ctx, "supliful").catch(notAvailable);
      case "suppliers.saveKey":
        return await saveSupplierKey(rt, ctx, "supliful", "isolation-test-key").catch(notAvailable);
      case "suppliers.clearKey":
        return await clearSupplierKey(rt, ctx, "supliful").catch(notAvailable);
      case "suppliers.testConnection":
        return await testSupplierConnection(rt, ctx, "supliful").catch(notAvailable);
      case "suppliers.catalog":
        return await listSupplierCatalog(rt, ctx, { provider: "supliful" }).catch(notAvailable);
      case "suppliers.importProducts":
        return await importSupplierProducts(rt, ctx, { provider: "supliful", items: [{ id: missingId, price: 100 }] }).catch(notAvailable);
      case "suppliers.sync":
        return await syncSupplierNow(rt, ctx, "supliful").catch(notAvailable);
      case "suppliers.orders":
        return await listSupplierOrders(rt, ctx, { provider: "supliful", view: "all" });
      case "suppliers.approveOrder":
        return await approveSupplierOrder(rt, ctx, missingId).catch(notAvailable);
      case "suppliers.retryOrder":
        return await retrySupplierOrder(rt, ctx, missingId).catch(notAvailable);
      case "suppliers.cancelOrder":
        return await cancelSupplierOrder(rt, ctx, missingId).catch(notAvailable);
      // --- Delhivery app (ADR-067): stores here have no courier account, so each call stops at its own check after the permission check ---
      // --- Lookbook app (ADR-079): the app is off for these stores, so changes stop at that check ---
      case "lookbooks.list":
        return await listLookbooks(rt, ctx);
      case "lookbooks.get":
        return await getLookbook(rt, ctx, missingId).catch(notAvailable);
      case "lookbooks.create":
        return await createLookbook(rt, ctx, { name: "Iso", kind: "looks" }).catch(notAvailable);
      case "lookbooks.update":
        return await updateLookbook(rt, ctx, { id: missingId, name: "Iso" }).catch(notAvailable);
      case "lookbooks.remove":
        return await removeLookbook(rt, ctx, missingId).catch(notAvailable);
      case "delhivery.draftOptions":
        return await getDelhiveryDraftOptions(rt, ctx, []).catch(notAvailable);
      case "delhivery.quoteDraft":
        return await quoteDelhiveryForDraft(rt, ctx, { pickupPointId: missingId, destinationPincode: "411001", weightGrams: 500, lengthCm: 10, breadthCm: 10, heightCm: 5, mode: "Surface", paymentMode: "Prepaid" }).catch(notAvailable);
      case "delhivery.overview":
        return await getDelhiveryOverview(rt, ctx).catch(notAvailable);
      case "delhivery.saveToken":
        return await saveDelhiveryToken(rt, ctx, "isolation-test-token", "test").catch(notAvailable);
      case "delhivery.clearToken":
        return await clearDelhiveryToken(rt, ctx, "test").catch(notAvailable);
      case "delhivery.testConnection":
        return await testDelhiveryConnection(rt, ctx).catch(notAvailable);
      case "delhivery.addPickupPoint":
        return await addDelhiveryPickupPoint(rt, ctx, { locationId: missingId, name: "Iso", phone: "9876543210", email: "iso@example.com", registeredName: "Iso" }).catch(notAvailable);
      case "delhivery.linkPickupPoint":
        return await linkDelhiveryPickupPoint(rt, ctx, { locationId: missingId, name: "Iso" }).catch(notAvailable);
      case "delhivery.removePickupPoint":
        return await removeDelhiveryPickupPoint(rt, ctx, missingId).catch(notAvailable);
      case "delhivery.checkPincode":
        return await checkDelhiveryPincode(rt, ctx, "411001").catch(notAvailable);
      case "delhivery.orderPanel":
        return await getDelhiveryOrderPanel(rt, ctx, missingId).catch(notAvailable);
      case "delhivery.estimate":
        return await estimateDelhiveryCharge(rt, ctx, { pickupPointId: missingId, destinationPincode: "411001", weightGrams: 500, lengthCm: 10, breadthCm: 10, heightCm: 5, mode: "Surface" }).catch(notAvailable);
      case "delhivery.book":
        return await bookDelhiveryParcel(rt, ctx, { orderId: missingId, pickupPointId: missingId, items: [{ orderItemId: missingId, quantity: 1 }], weightGrams: 500, lengthCm: 10, breadthCm: 10, heightCm: 5, shippingMode: "Surface", notify: false }).catch(notAvailable);
      case "delhivery.checkBooking":
        return await checkDelhiveryBooking(rt, ctx, missingId).catch(notAvailable);
      case "delhivery.releaseBooking":
        return await releaseDelhiveryBooking(rt, ctx, missingId).catch(notAvailable);
      case "delhivery.cancel":
        return await cancelDelhiveryParcel(rt, ctx, missingId).catch(notAvailable);
      case "delhivery.requestPickup":
        return await requestDelhiveryPickup(rt, ctx, { bookingId: missingId, date: "2026-12-23", time: "11:00" }).catch(notAvailable);
      case "delhivery.label":
        return await getDelhiveryLabel(rt, ctx, missingId).catch(notAvailable);
      case "delhivery.refresh":
        return await refreshDelhiveryTracking(rt, ctx, missingId).catch(notAvailable);
      // --- Bookings (ADR-073) ---
      case "bookings.classes":
        return await listBookingClasses(rt, ctx);
      case "bookings.saveClass":
        return await saveBookingClass(rt, ctx, { productId: testProductA, joinUrl: "https://meet.example/x", durationMinutes: 30, capacity: 5 }).catch(notAvailable);
      case "bookings.archiveClass":
        return await archiveBookingClass(rt, ctx, "00000000-0000-4000-8000-000000000000").catch(notAvailable);
      case "bookings.addSession":
        return await addClassSession(rt, ctx, { classId: "00000000-0000-4000-8000-000000000000", date: "2031-01-06", time: "10:00" }).catch(notAvailable);
      case "bookings.sessions":
        return await listClassSessions(rt, ctx, { from: "2027-01-01T00:00:00.000Z", to: "2027-02-01T00:00:00.000Z" });
      case "bookings.cancelSession":
        return await cancelClassSession(rt, ctx, "00000000-0000-4000-8000-000000000000").catch(notAvailable);
      case "bookings.list":
        return await listClassBookings(rt, ctx, {});
      case "bookings.decideRefund":
        return await decideBookingRefund(rt, ctx, { id: "00000000-0000-4000-8000-000000000000", approve: false }).catch(notAvailable);
      // --- Apps and State Pricing (ADR-043, ADR-044) ---
      case "apps.list":
        return await listStoreApps(rt, ctx);
      case "apps.install": {
        await isoApp(rt, ctx);
        return await installApp(rt, ctx, "state-pricing");
      }
      case "apps.setStatus": {
        await isoApp(rt, ctx);
        return await setAppStatus(rt, ctx, "state-pricing", "installed");
      }
      case "apps.uninstall": {
        await isoApp(rt, ctx);
        return await uninstallApp(rt, ctx, "state-pricing");
      }
      case "apps.updateSettings": {
        await isoApp(rt, ctx);
        return await updateAppSettings(rt, ctx, "state-pricing", { mode: "auto" });
      }
      case "apps.setPinned": {
        await isoApp(rt, ctx);
        return await setAppPinned(rt, ctx, "state-pricing", true);
      }
      case "apps.listGrid":
        return await listStatePricingGrid(rt, ctx, { limit: 10, offset: 0 });
      case "apps.setPricesBulk": {
        await isoApp(rt, ctx);
        const v = await isoVariant(ctx);
        return await setStatePricesBulk(rt, ctx, [{ variantId: v.variantId, state: "MH", price: 1234 }]);
      }
      case "apps.lookupSkus":
        return await lookupVariantsBySku(rt, ctx, ["ISO-SKU"]);
      case "apps.states":
        await listStoreApps(rt, ctx);
        return await listIndianStates(rt);
      case "apps.getProductPricing": {
        await isoApp(rt, ctx);
        const v = await isoVariant(ctx);
        return await getProductStatePricing(rt, ctx, v.productId);
      }
      case "apps.setVariantPricing": {
        await isoApp(rt, ctx);
        const v = await isoVariant(ctx);
        return await setVariantStatePrices(rt, ctx, { variantId: v.variantId, prices: [{ state: "MH", price: 1234 }] });
      }
      // --- Markets (ADR-040) ---
      case "markets.list":
        return await listMarkets(rt, ctx);
      case "markets.get":
        return await getMarketDetail(rt, ctx, await isoMarket(rt, ctx));
      case "markets.create": {
        await isoMarket(rt, ctx); // the plan allows one extra market: reuse it when it already exists
        return await listMarkets(rt, ctx);
      }
      case "markets.update":
        return await updateMarket(rt, ctx, await isoMarket(rt, ctx), { name: "Iso Market" });
      case "markets.setCountries":
        return await setMarketCountries(rt, ctx, await isoMarket(rt, ctx), ["US"]);
      case "markets.setStatus":
        return await setMarketStatus(rt, ctx, await isoMarket(rt, ctx), "disabled");
      case "markets.delete": {
        const id = await isoMarket(rt, ctx);
        const r = await deleteMarket(rt, ctx, id);
        await isoMarket(rt, ctx);
        return r;
      }
      case "markets.listPrices":
        return await listMarketPricing(rt, ctx, { marketId: await isoMarket(rt, ctx) });
      case "markets.setFixedPrices": {
        const id = await isoMarket(rt, ctx);
        const v = await isoVariant(ctx);
        return await setFixedMarketPrices(rt, ctx, { marketId: id, items: [{ variantId: v.variantId, price: 1234 }] });
      }
      case "markets.setPaymentMethods":
        return await setMarketPaymentMethods(rt, ctx, await isoMarket(rt, ctx), []);
      case "markets.setPolicy":
        return await setMarketPolicy(rt, ctx, await isoMarket(rt, ctx), { returnSettings: null, cancellation: null, policyText: "Iso policy" });
      case "markets.setTaxRules":
        return await setMarketTaxRules(rt, ctx, await isoMarket(rt, ctx), [{ country: "US", region: "CA", taxName: "Tax", rateBps: 700 }]);
      case "markets.acknowledgeCompliance":
        return await acknowledgeMarketCompliance(rt, ctx, await isoMarket(rt, ctx));
      case "markets.listProductVisibility":
        return await listMarketProductVisibility(rt, ctx, await isoMarket(rt, ctx));
      case "markets.setProductVisibility": {
        const id = await isoMarket(rt, ctx);
        const v = await isoVariant(ctx);
        return await setMarketProductVisibility(rt, ctx, id, [{ productId: v.productId, published: true }]);
      }
      // --- AI access (ADR-050): every procedure checks ai.manage first; the request id below does not exist, so the happy path stops at "not found" ---
      case "ai.settings.get":
      case "ai.setupCheck":
        return await getAiSettings(rt, ctx);
      case "ai.settings.update":
        return await updateAiSettings(rt, ctx, { allowPublishing: false }).catch(aiNotEntitled);
      case "ai.connections.list":
        return await listAiConnections(rt, ctx);
      case "ai.connections.revoke":
        return await revokeAiConnection(rt, ctx, "00000000-0000-4000-8000-000000000000").catch(notAvailable);
      case "ai.usage":
        return await getAiUsage(rt, ctx);
      case "ai.activity":
        return await listAiActivity(rt, ctx, 10);
      case "ai.changes":
        return await listAiChanges(rt, ctx, 10);
      case "ai.authorization.get":
        return await getAiAuthorization(rt, ctx, "00000000-0000-4000-8000-000000000000").catch(notAvailable);
      case "ai.authorization.approve":
        return await approveAuthorizationRequest(rt, ctx, "00000000-0000-4000-8000-000000000000").catch(aiNotEntitled);
      case "ai.authorization.deny":
        return await denyAuthorizationRequest(rt, ctx, "00000000-0000-4000-8000-000000000000").catch(notAvailable);
      default:
        throw new Error(`Unmapped procedure in isolation test: ${procPath}`);
    }
  }

  // me.get needs a signed-in staff session but no store; acceptInvite is public (invite token + IP rate limit).
  // Both are covered by dedicated tests below instead of the store-scoped permission checks.
  // account.* acts only on the signed-in user's own row (covered by account.int.test.ts).
  const SESSION_ONLY = new Set([
    "me.get",
    "account.get",
    "account.update",
    "account.requestEmailChange",
    "account.confirmEmailChange",
    "account.sessions",
    "account.revokeSession",
    "account.revokeOtherSessions",
    "account.securityEvents",
    "account.alerts",
    "account.setAlertMuted",
    "account.whatsNew",
    "account.markWhatsNewSeen",
  ]);
  const PUBLIC = new Set(["memberships.acceptInvite"]);

  describe("Session-only and public admin procedures", () => {
    it("me.get lists only the stores the signed-in user belongs to", async () => {
      const meA = await getAdminMe(rtApp, userA);
      expect(meA.stores.map((s) => s.tenantId)).toEqual([tenantA]);
      expect(meA.stores.map((s) => s.tenantId)).not.toContain(tenantB);
    });

    it("me.get rejects an unknown user", async () => {
      await expect(getAdminMe(rtApp, "00000000-0000-7000-8000-00000000dead")).rejects.toThrow(/unauthorized/i);
    });

    it("acceptInvite rejects a wrong token and a token used against another store", async () => {
      const ctxA = await buildTenantContext(rtApp._db.db, {
        entryPath: "admin",
        headers: { "x-store-id": tenantA },
        session: { user: { id: userA }, type: "staff" },
      });
      const invite = await inviteStaff(rtApp, ctxA!, {
        email: `cross-${Date.now()}@test.com`,
        roleId: roleLimitedA,
      });
      await expect(
        acceptInvitation(rtApp, { storeId: tenantA, token: "definitely-not-the-right-token-value", name: "X", password: "long-enough-password" }),
      ).rejects.toThrow(/invalid or has expired/i);
      await expect(
        acceptInvitation(rtApp, { storeId: tenantB, token: invite.token!, name: "X", password: "long-enough-password" }),
      ).rejects.toThrow(/invalid or has expired/i);
      await expect(
        acceptInvitation(rtApp, { storeId: tenantA, token: invite.token!, name: "Y", password: "short" }),
      ).rejects.toThrow(/at least 10/i);
      const ok = await acceptInvitation(rtApp, { storeId: tenantA, token: invite.token!, name: "Y", password: "long-enough-password" });
      expect(ok.ok).toBe(true);
      // single use
      await expect(
        acceptInvitation(rtApp, { storeId: tenantA, token: invite.token!, name: "Y", password: "long-enough-password" }),
      ).rejects.toThrow(/invalid or has expired/i);
    });
  });

  describe("settingsOverview.get tenant-scoped readiness", () => {
    it("derives facts per tenant and never mixes readiness state across tenants", async () => {
      // Distinct state: tenant A goes live with a default shipping rate; tenant B stays coming_soon without one.
      await withTenant(rtApp._db.db, tenantA, async (tx) => {
        await tx.insert(schema.storeStatus).values({ tenantId: tenantA, mode: "live" });
        const [zone] = await tx
          .insert(schema.shippingZones)
          .values({ tenantId: tenantA, name: "Default zone", isDefault: true, countries: ["IN"] })
          .returning();
        await tx.insert(schema.shippingRates).values({ tenantId: tenantA, zoneId: zone!.id, name: "Standard", pricePaise: 5000 });
      });

      const ctxABuilt = await buildTenantContext(rtApp._db.db, {
        entryPath: "admin",
        headers: { "x-store-id": tenantA },
        session: { user: { id: userA }, type: "staff" },
      });
      const ctxBBuilt = await buildTenantContext(rtApp._db.db, {
        entryPath: "admin",
        headers: { "x-store-id": tenantB },
        session: { user: { id: userB }, type: "staff" },
      });
      expect(ctxABuilt).not.toBeNull();
      expect(ctxBBuilt).not.toBeNull();
      const ctxA = ctxABuilt!;
      const ctxB = ctxBBuilt!;

      const a = await getSettingsOverview(rtApp, ctxA);
      const b = await getSettingsOverview(rtApp, ctxB);

      expect(a.storeStatus.mode).toBe("live");
      expect(a.shipping.hasDefaultRate).toBe(true);
      expect(a.products.hasProducts).toBe(true);
      expect(a.payments.codEnabled).toBe(true); // parseStoreConfig default: COD enabled
      expect(a.actions.map((x) => x.id)).not.toContain("no_shipping_rate");
      expect(a.actions.map((x) => x.id)).not.toContain("no_payment_method");

      expect(b.storeStatus.mode).toBe("coming_soon");
      expect(b.shipping.hasDefaultRate).toBe(false);
      expect(b.actions.map((x) => x.id)).toContain("store_not_live");
      expect(b.actions.map((x) => x.id)).toContain("no_shipping_rate");
      // Tenant B must never observe tenant A's live status or shipping rate.
      expect(b.storeStatus.mode).not.toBe(a.storeStatus.mode);
      expect(b.shipping.hasDefaultRate).not.toBe(a.shipping.hasDefaultRate);
    });
  });

  describe("settingsActivity.list tenant-scoped audit projection and redaction", () => {
    it("returns only caller's tenant rows, redacts secret-shaped diff values, and handles filters", async () => {
      // Seed audit rows in tenant A and tenant B
      await withTenant(rtApp._db.db, tenantA, async (tx) => {
        await tx.insert(schema.auditLogs).values([
          {
            tenantId: tenantA,
            actorType: "staff",
            actorId: userA,
            action: "store_settings.update",
            targetType: "store_settings",
            targetId: tenantA,
            diff: {
              storeName: { before: "Old Name", after: "New Name" },
              apiKey: { before: "secret-key-123", after: "secret-key-456" },
            },
          },
          {
            tenantId: tenantA,
            actorType: "staff",
            actorId: userA,
            action: "order_settings.update",
            targetType: "order_settings",
            targetId: tenantA,
            diff: {
              prefix: { before: "ORD-", after: "INV-" },
            },
          },
        ]);
      });

      await withTenant(rtApp._db.db, tenantB, async (tx) => {
        await tx.insert(schema.auditLogs).values({
          tenantId: tenantB,
          actorType: "staff",
          actorId: userB,
          action: "store_settings.update",
          targetType: "store_settings",
          targetId: tenantB,
          diff: {
            storeName: { before: "Beta Old", after: "Beta New" },
          },
        });
      });

      const ctxA = await buildTenantContext(rtApp._db.db, {
        entryPath: "admin",
        headers: { "x-store-id": tenantA },
        session: { user: { id: userA }, type: "staff" },
      });
      const ctxB = await buildTenantContext(rtApp._db.db, {
        entryPath: "admin",
        headers: { "x-store-id": tenantB },
        session: { user: { id: userB }, type: "staff" },
      });

      expect(ctxA).not.toBeNull();
      expect(ctxB).not.toBeNull();

      // Tenant A only sees tenant A logs
      const resA = await listSettingsActivity(rtApp, ctxA!);
      expect(resA.items.length).toBeGreaterThanOrEqual(2);
      expect(resA.total).toBeGreaterThanOrEqual(2);
      // The property that matters: nothing of tenant B shows up for tenant A. (Rows may also be about other actors of tenant A,
      // for example the person who accepted an invitation, so "the actor is userA" is not a valid test of ownership.)
      for (const item of resA.items) {
        expect(item.targetId).not.toBe(tenantB);
        expect(item.actorId).not.toBe(userB);
      }
      expect(resA.items.some((i) => i.action === "store_settings.update" && i.diff?.storeName && JSON.stringify(i.diff.storeName).includes("Beta"))).toBe(false);

      // Check redaction of secret key
      const storeUpdateItem = resA.items.find((i) => i.action === "store_settings.update");
      expect(storeUpdateItem).toBeDefined();
      expect(storeUpdateItem!.diff?.storeName).toEqual({ before: "Old Name", after: "New Name" });
      expect(storeUpdateItem!.diff?.apiKey).toEqual({ before: "[REDACTED]", after: "[REDACTED]" });

      // Filter by area
      const ordersOnly = await listSettingsActivity(rtApp, ctxA!, { area: "Orders" });
      expect(ordersOnly.items.every((i) => i.area === "Orders")).toBe(true);

      // Tenant B sees only tenant B rows
      const resB = await listSettingsActivity(rtApp, ctxB!);
      for (const item of resB.items) {
        expect(item.targetId).not.toBe(tenantA);
      }
    });
  });

  describe("Admin Procedures Dynamic Isolation & Authorization Invariants", () => {
    for (const proc of adminProcedures.filter((p) => !SESSION_ONLY.has(p) && !PUBLIC.has(p))) {
      describe(`Procedure: admin.${proc}`, () => {
        it("rejects when staff user on tenant A attempts to access tenant B (X-Store-Id: B)", async () => {
          // Real DB query: userA has no membership in tenantB
          await expect(
            buildTenantContext(rtApp._db.db, {
              entryPath: "admin",
              headers: { "x-store-id": tenantB },
              session: {
                user: { id: userA },
                type: "staff",
              },
            }),
          ).rejects.toThrow(/membership/i);
        });

        it("rejects when called with a customer session", async () => {
          await expect(
            buildTenantContext(rtApp._db.db, {
              entryPath: "admin",
              headers: { "x-store-id": tenantA },
              session: {
                user: { id: "cust-123" },
                type: "customer",
              },
            }),
          ).rejects.toThrow(/forbidden.*customer/i);
        });

        it("rejects when called without an authenticated session", async () => {
          await expect(
            buildTenantContext(rtApp._db.db, {
              entryPath: "admin",
              headers: { "x-store-id": tenantA },
              session: null,
            }),
          ).rejects.toThrow(/unauthorized/i);
        });

        it("rejects with 403 Forbidden when staff user lacks the required permission (hasPermission check)", async () => {
          // userLimited has active membership in tenantA, but only possesses ["analytics.read"]
          const limitedCtx = await buildTenantContext(rtApp._db.db, {
            entryPath: "admin",
            headers: { "x-store-id": tenantA },
            session: {
              user: { id: userLimited },
              type: "staff",
            },
          });
          expect(limitedCtx).not.toBeNull();
          expect(limitedCtx!.permissions).toEqual(["analytics.read"]);

          // Procedure execution fails because userLimited lacks required permissions.
          // Analytics procedures need exactly analytics.read, so for those the denial is proven with a different single permission.
          const deniedCtx = proc.startsWith("analytics.") ? { ...limitedCtx!, permissions: ["orders.read" as const] } : limitedCtx!;
          await expect(
            executeAdminProcedure(proc, rtApp, deniedCtx),
          ).rejects.toThrow(/forbidden: missing required permission/i);
        });

        it("succeeds against real PostgreSQL when authorized staff user accesses authorized tenant A", async () => {
          const authCtx = await buildTenantContext(rtApp._db.db, {
            entryPath: "admin",
            headers: { "x-store-id": tenantA },
            session: {
              user: { id: userA },
              type: "staff",
            },
          });
          expect(authCtx).not.toBeNull();
          expect(authCtx!.tenantId).toBe(tenantA);
          expect(authCtx!.actor).toEqual({ type: "staff", userId: userA });
          expect([...authCtx!.permissions].sort()).toEqual([...SYSTEM_STORE_ROLES.store_admin].sort());

          // Credential writes are owner-only (ADR-020): store_admin's set lacks payments.manage, so prove the
          // denial first, then run the procedure as an owner-level context.
          const ownerOnly = proc === "payments.saveRazorpay" || proc === "payments.clearRazorpay" || proc === "paymentMethods.updateCod" || proc === "paymentProviders.saveCredentials" || proc === "paymentProviders.clearCredentials" || proc === "paymentProviders.test" || proc === "paymentProviders.setActive";
          // Maintenance mutations additionally require the store_owner role (decision 10), not just the family.
          const maintenanceOwnerOnly = proc === "settingsUpdate.apply" || proc === "storefront.scheduleMaintenance" || proc === "storefront.cancelScheduledMaintenance" || proc === "storefront.endMaintenance";
          const marketsOnly = false;
          // ai.manage is a standalone permission (owner and admin): the legacy settings.write does not stand in for it.
          const aiOnly = proc.startsWith("ai.");
          if (ownerOnly) {
            await expect(executeAdminProcedure(proc, rtApp, authCtx!)).rejects.toThrow(/payments\.manage/);
          }
          if (maintenanceOwnerOnly) {
            await expect(executeAdminProcedure(proc, rtApp, authCtx!)).rejects.toThrow(/only (the )?store owners?/i);
          }
          const exportOnly = proc === "products.exportRows";
          if (exportOnly) {
            await expect(executeAdminProcedure(proc, rtApp, { ...authCtx!, permissions: authCtx!.permissions.filter((p) => p !== "exports.run") })).rejects.toThrow(/exports\.run/);
          }
          const analyticsOnly = proc.startsWith("analytics.");
          if (analyticsOnly) {
            await expect(executeAdminProcedure(proc, rtApp, { ...authCtx!, permissions: authCtx!.permissions.filter((p) => p !== "analytics.read") })).rejects.toThrow(/analytics\.read/);
          }
          const runCtx = analyticsOnly
            ? { ...authCtx!, permissions: [...authCtx!.permissions, "analytics.read"] }
            : exportOnly
            ? { ...authCtx!, roles: ["store_owner"], permissions: [...authCtx!.permissions, "exports.run"] }
            : marketsOnly
            ? { ...authCtx!, permissions: [...authCtx!.permissions, "markets.manage"] }
            : aiOnly
            ? { ...authCtx!, permissions: [...authCtx!.permissions, "ai.manage"] }
            : ownerOnly
            ? { ...authCtx!, permissions: [...authCtx!.permissions, "payments.manage"] }
            : maintenanceOwnerOnly
              ? { ...authCtx!, roles: ["store_owner"] }
              : authCtx!;
          const result = await executeAdminProcedure(proc, rtApp, runCtx);
          expect(result).toBeDefined();
        });
      });
    }
  });

  describe("Platform Procedures Security Invariants", () => {
    for (const proc of platformProcedures) {
      describe(`Procedure: platform.tenants.${proc}`, () => {
        it("rejects non-platform staff session against real PostgreSQL", async () => {
          // userA is in users table but NOT in platform_staff table
          await expect(assertPlatformStaff(rtPlatform, userA)).rejects.toThrow(/forbidden/i);
        });

        it("accepts authenticated platform staff member and executes procedure", async () => {
          const staff = await assertPlatformStaff(rtPlatform, userPlatform, { createdAt: new Date() });
          expect(staff.role).toBe("platform_owner");

          if (proc === "list") {
            const list = await listPlatformTenants(rtPlatform);
            expect(list.length).toBeGreaterThanOrEqual(2);
            const slugs = list.map((t) => t.slug);
            expect(slugs).toContain("store-alpha");
            expect(slugs).toContain("store-beta");
          } else if (proc === "get") {
            const tenant = await getPlatformTenant(rtPlatform, tenantA);
            expect(tenant.id).toBe(tenantA);
            expect(tenant.slug).toBe("store-alpha");
          }
        });
      });
    }
  });

  describe("Cross-Tenant Direct Database Query Invariant (RLS Engine Verification)", () => {
    it("proves direct query under tenant A cannot read rows belonging to tenant B", async () => {
      // 1. Direct query filtering for tenant B under tenant A context returns 0 rows
      const rowsBUnderA = await withTenant(dbRw.db, tenantA, async (tx) => {
        return await tx
          .select()
          .from(schema.storeSettings)
          .where(eq(schema.storeSettings.tenantId, tenantB));
      });
      expect(rowsBUnderA).toEqual([]);

      // 2. Direct unfiltered query under tenant A context returns ONLY tenant A rows
      const allRowsUnderA = await withTenant(dbRw.db, tenantA, async (tx) => {
        return await tx.select().from(schema.storeSettings);
      });
      expect(allRowsUnderA.length).toBe(1);
      expect(allRowsUnderA[0]?.tenantId).toBe(tenantA);
      expect(allRowsUnderA[0]?.storeName).toContain("Alpha Store");

      // 3. Memberships table RLS: under tenant A, tenant B memberships are completely hidden
      const bMembershipsUnderA = await withTenant(dbRw.db, tenantA, async (tx) => {
        return await tx
          .select()
          .from(schema.memberships)
          .where(eq(schema.memberships.tenantId, tenantB));
      });
      expect(bMembershipsUnderA).toEqual([]);

      // 4. Roles table RLS: under tenant A, tenant B roles are completely hidden
      const bRolesUnderA = await withTenant(dbRw.db, tenantA, async (tx) => {
        return await tx
          .select()
          .from(schema.roles)
          .where(eq(schema.roles.tenantId, tenantB));
      });
      expect(bRolesUnderA).toEqual([]);
    });

    it("proves direct insert under tenant A with tenant B ID is rejected by Postgres RLS WITH CHECK", async () => {
      let threw = false;
      try {
        await withTenant(dbRw.db, tenantA, async (tx) => {
          await tx.insert(schema.storeSettings).values({
            tenantId: tenantB, // Poisoned tenant ID
            storeName: "Malicious Cross-Tenant Insert",
            currency: "USD",
            timezone: "UTC",
          });
        });
      } catch (err: unknown) {
        threw = true;
        const msg = String(err) + " " + String((err as { cause?: { message?: string } })?.cause?.message ?? "");
        expect(msg).toMatch(/violates row-level security policy/i);
      }
      expect(threw).toBe(true);
    });

    it("proves app_rw query with unset tenant context returns 0 rows (nullif setting turns empty to NULL)", async () => {
      // Direct query without withTenant(): app.tenant_id is unset
      const unisolatedSettings = await dbRw.db.select().from(schema.storeSettings);
      expect(unisolatedSettings).toEqual([]);

      const unisolatedMemberships = await dbRw.db.select().from(schema.memberships);
      expect(unisolatedMemberships).toEqual([]);

      const unisolatedProducts = await dbRw.db.select().from(schema.products);
      expect(unisolatedProducts).toEqual([]);

      const unisolatedPages = await dbRw.db.select().from(schema.pages);
      expect(unisolatedPages).toEqual([]);
    });

    it("proves direct query under tenant A cannot read M2 rows belonging to tenant B", async () => {
      const bProductsUnderA = await withTenant(dbRw.db, tenantA, async (tx) => {
        return await tx
          .select()
          .from(schema.products)
          .where(eq(schema.products.tenantId, tenantB));
      });
      expect(bProductsUnderA).toEqual([]);

      const allProductsUnderA = await withTenant(dbRw.db, tenantA, async (tx) => {
        return await tx.select().from(schema.products);
      });
      expect(allProductsUnderA.length).toBeGreaterThanOrEqual(1);
      for (const p of allProductsUnderA) {
        expect(p.tenantId).toBe(tenantA);
      }
    });

    it("proves direct insert of M2 records under tenant A with tenant B ID is rejected by Postgres RLS WITH CHECK", async () => {
      let threw = false;
      try {
        await withTenant(dbRw.db, tenantA, async (tx) => {
          await tx.insert(schema.products).values({
            tenantId: tenantB, // Poisoned tenant ID
            title: "Malicious Cross-Tenant Product",
            slug: "malicious-cross-tenant-product",
          });
        });
      } catch (err: unknown) {
        threw = true;
        const msg = String(err) + " " + String((err as { cause?: { message?: string } })?.cause?.message ?? "");
        expect(msg).toMatch(/violates row-level security policy/i);
      }
      expect(threw).toBe(true);
    });

    it("proves app_platform (BYPASSRLS) can view all tenants across stores", async () => {
      const allSettings = await dbPlatform.db.select().from(schema.storeSettings);
      expect(allSettings.length).toBeGreaterThanOrEqual(2);

      const tenantIds = allSettings.map((s) => s.tenantId);
      expect(tenantIds).toContain(tenantA);
      expect(tenantIds).toContain(tenantB);
    });
  });
});

/** A bulk action reports failures in its result; the suite needs them thrown like any other procedure. */
function requireAll<T extends { results: Array<{ ok: boolean; reason?: string | undefined }> }>(result: T): T {
  const failed = result.results.find((r) => !r.ok);
  if (failed) throw new Error(failed.reason ?? "failed");
  return result;
}
