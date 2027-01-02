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
} from "@bs/domain";
import "server-only";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { implement, onError, ORPCError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { storeContract } from "@bs/contracts";
import { hasPermission, withClientIp, type StorePermission } from "@bs/auth";
import {
  approveAuthorizationRequest,
  denyAuthorizationRequest,
  getAiAuthorization,
  getAiSettings,
  getAiUsage,
  listAiActivity,
  listAiChanges,
  listAiConnections,
  revokeAiConnection,
  updateAiSettings,
} from "@bs/domain";
import { aiBase, handleAuthorize, handleMcp, handleRegister, handleRevoke, handleToken, runSetupCheck } from "./ai-http.ts";
import {
  adjustInventory,
  assertPermission,
  b2bVoucherPdf,
  tradeOrderPdf,
  buildTenantContext,
  getAdminMe,
  getAccountProfile,
  getWhatsNew,
  markWhatsNewSeen,
  updateAccountProfile,
  requestEmailChange,
  confirmEmailChange,
  listSessions,
  revokeSession,
  revokeOtherSessions,
  listSecurityEvents,
  listAccountAlerts,
  setAccountAlertMuted,
  recordSecurityEvent,
  getStoreStatus,
  getStoreStatusInternal,
  attachProductMedia,
  detachProductMedia,
  reorderProductMedia,
  updateProductMedia,
  listStorePaymentProviders,
  saveStripeCredentials,
  savePayPalCredentials,
  listMarkets,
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
  saveCashfreeCredentials,
  getStorePaymentProvider,
  clearProviderCredentials,
  testPaymentProviderConnection,
  setPaymentProviderActive,
  uploadMediaDirect,
  replaceMediaDirect,
  MAX_MEDIA_BYTES,
  updateStoreStatus,
  getSupportAdminMe,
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
  getOrderSplit,
  sendRefundedOrder,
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
  listStoreSupportSessions,
  approveStoreSupportSession,
  denyStoreSupportSession,
  getStandingSupportConsent,
  setStandingSupportConsent,
  acceptInvitation,
  checkRateLimit,
  checkStaffEmailCodeRateLimit,
  isPlatformEmailReady,
  clearLoginFailures,
  loginRetryAfter,
  recordLoginFailure,
  clearRazorpayCredentials,
  getPaymentsStatus,
  listInvitations,
  listStoreRoles,
  removeMember,
  revokeInvitation,
  saveRazorpayCredentials,
  setMemberRole,
  setMemberStatus,
  updateRolePermissions,
  resetRolePermissions,
  checkHealth,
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
  deleteBrand,
  deleteCategory,
  deleteCollection,
  deleteMediaPermanent,
  deleteMediaRecord,
  deleteMenu,
  deletePage,
  deleteProduct,
  duplicatePage,
  activateHomePage,
  findDuplicates,
  unpublishPage,
  getBrandSettings,
  getCollection,
  getMedia,
  getMediaUsage,
  getMenu,
  getPage,
  getProduct,
  getSettingsOverview,
  listSettingsActivity,
  getStoreSettings,
  getTheme,
  inviteStaff,
  listBrands,
  listCategories,
  listCollections,
  listInventoryLevels,
  listReservedStock,
  clearUnlinkedReserved,
  listMedia,
  listMemberships,
  listMenus,
  listPages,
  getPageVersion,
  listPageVersions,
  listThemeLibrary,
  activateTheme,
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
  previewPageRenderData,
  listProducts,
  listStoreFeatureFlags,
  publishBrandSettings,
  publishPage,
  requestLogger,
  requestMediaUpload,
  resolveRequestId,
  rollbackPage,
  savePageDraft,
  updateBrand,
  getBrand,
  getBrandStats,
  updateBrandSettings,
  getCategory,
  getCategoryStats,
  updateCategory,
  getCollectionStats,
  updateCollection,
  listLocations,
  getLocationStats,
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
  setAdminFormSubmissionStatus,
  deleteAdminFormSubmissions,
  listAdminLeads,
  unsubscribeAdminLead,
  createAdminReview,
  importAdminReviews,
  getStorefrontReviews,
  submitProductReview,
  updateMedia,
  replaceMedia,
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
  trashMedia,
  restoreMedia,
  QuotaExceededError,
  merchantMediaError,
  MEDIA_GENERIC_ERROR,
  getAdminShippingSettings,
  updateAdminShippingSettings,
  saveAdminShippingZones,
  searchStorefrontProducts,
  getSearchSuggestions,
  getOrCreateCart,
  listStoreApps,
  installApp,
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
  linkDelhiveryPickupPoint,
  refreshDelhiveryTracking,
  releaseDelhiveryBooking,
  removeDelhiveryPickupPoint,
  requestDelhiveryPickup,
  saveDelhiveryToken,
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
  testDelhiveryConnection,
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
  addToCart,
  updateCartItemQuantity,
  removeCartItem,
  clearCart,
  estimateCartShipping,
  subscribeNewsletter,
  verifyStorefrontPassword,
  listAdminOrders,
  getAdminOrderStats,
  getAdminOrderProfit,
  addOrderAdjustment,
  removeOrderAdjustment,
  getAdminOrderDetail,
  estimateAdminDraftOrder,
  createAdminDraftOrder,
  getOrderSettings,
  updateOrderSettings,
  getCheckoutSettings,
  updateCheckoutSettings,
  getCustomerAccountSettings,
  updateCustomerAccountSettings,
  addAdminOrderNote,
  cancelAdminOrder,
  refundAdminOrder,
  createAdminFulfillment,
  confirmAdminOrder,
  markAdminOrderPaid,
  setAdminOrderChannel,
  revertAdminOrderStatus,
  advanceAdminOrder,
  shipAdminOrderItems,
  archiveOrders,
  unarchiveOrders,
  deleteOrders,
  listPreorders,
  getPreorderStats,
  changePreorderShipDate,
  releasePreorderNow,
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
  getAdminReturnStats,
  getAdminReturnDetail,
  actOnReturn,
  archiveAdminReturn,
  restoreAdminReturn,
  deleteAdminReturn,
  getReturnSettings,
  updateReturnSettings,
  submitQuoteRequest,
  getAdminQuoteStats,
  listAdminQuotes,
  getAdminQuoteDetail,
  updateAdminQuoteNote,
  markAdminQuoteLost,
  reopenAdminQuote,
  deleteAdminQuote,
  linkOrderToQuote,
  getAdminAbandonedCheckoutStats,
  listAdminAbandonedCheckouts,
  getAbandonedRecoveryLink,
  listAbandonedRecoveryMessages,
  sendAbandonedRecoveryMessage,
  createAdminOrderInvoice,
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
  getAdminCustomerDetail,
  getAdminWishlistSettings,
  getDigitalSettings,
  listBookingClasses,
  saveBookingClass,
  archiveBookingClass,
  addClassSession,
  listClassSessions,
  cancelClassSession,
  listClassBookings,
  decideBookingRefund,
  updateDigitalSettings,
  getDigitalUsage,
  listDigitalAssets,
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
  updateWishlistSettings,
  getPopularWishlistProducts,
  getCustomerWishlistView,
  getCustomerWishlistCounts,
  createAdminCustomer,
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
  createAdminDiscount,
  updateAdminDiscount,
  getAdminDiscount,
  deleteAdminDiscount,
  getAdminDiscountStats,
  generateDiscountCodes,
  listDiscountCodes,
  checkAdminApiRateLimit,
  checkStorefrontRateLimit,
  RateLimitExceededError,
  searchAdminRecords,
  FeatureDisabledError,
  checkSubdomainAvailability,
  reserveSubdomain,
  saasDb,
  SaasNotConfiguredError,
  saveSignupLead,
  completeSignup,
  AccountExistsError,
  ownerEmailExists,
  createOwnerAccount,
  listOwnerStores,
  createStoreForOwner,
  previewPromoCode,
  acceptTenantOwnerInvite,
  listPublicPlans,
  listPublicPlanCompare,
  listPlatformCountries,
  loadTrialPolicy,
  listPublicThemeTemplates,
  getOnboardingProgress,
  dismissOnboardingProgress,
  getTenantSubscription,
  listTenantDomains,
  getRoutingTargets,
  toRoutingView,
  addCustomDomain,
  verifyCustomDomain,
  setPrimaryDomain,
  removeCustomDomain,
  checkInviteAcceptRateLimit,
  checkReserveSubdomainRateLimit,
  checkLeadCaptureRateLimit,
  checkPasswordResetRateLimit,
  checkStaffTwoFactorRateLimit,
  checkResetPasswordConfirmRateLimit,
  sendPlatformEmail,
  platformEmailBrand,
  renderEmail,
  hashIpWithSalt,
  listPaymentMethods,
  updateCodMethod,
  getPlanAndBilling,
  subscribeToPlan,
  loadInvoicePdfData,
  loadCreditNoteData,
  renderCreditNotePdf,
  loadOrderInvoicePdfData,
  renderOrderInvoicePdf,
  renderPlatformInvoicePdf,
  cancelPlanSubscription,
  redeemPlanPromo,
  listAvailablePlans,
  getPlanCompare,
  requestPlanChange,
  cancelPlanChangeRequest,
  previewShippingRate,
  getTaxSettings,
  updateTaxSettings,
  listTaxClasses,
  createTaxClass,
  updateTaxClass,
  deleteTaxClass,
  getTaxPlaces,
  setTaxRegistrations,
  testTaxPlace,
  getNotificationSettings,
  updateNotificationSettings,
  getStoreNotificationRules,
  updateStoreNotificationRule,
  getStoreEmailBranding,
  updateStoreEmailBranding,
  previewStoreEmailBranding,
  listStoreInbox,
  listSavedForms,
  getSavedForm,
  createSavedForm,
  updateSavedForm,
  duplicateSavedForm,
  deleteSavedForms,
  setSavedFormsArchived,
  markStoreInbox,
  listStoreActivity,
  getPushConfig,
  savePushSubscription,
  saveAppPushDevice,
  removePushSubscription,
  requestTestPush,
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
  scheduleMaintenance,
  cancelScheduledMaintenance,
  endMaintenance,
  listStoreStatusTransitions,
  getStorageUsage,
  getSeoHealth,
  getLinkHealth,
  listRedirects,
  createRedirect,
  updateRedirect,
  deleteRedirect,
  importRedirects,
  getSettingsUpdate,
  applySettingsUpdate,
  getCookieInventory,
  resolvePeriod,
  getFinanceOverview,
  getAnalyticsOverview,
  getAnalyticsReport,
  saveConversionCredentials,
  clearConversionCredentials,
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
  assertCanExportFinance,
  listFiscalPeriods,
  closeFiscalPeriod,
  reopenFiscalPeriod,
  type Logger,
  type Runtime,
  type TenantContext,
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
  getPublicGoogleSignin,
  getPublicLoginPanel,
  getStoreGoogleSignin,
  setStoreGoogleClientId,
  updateStoreGoogleSignin,
  startStoreGoogleVerification,
  disconnectStoreGoogle,
  issueGoogleSignupNonce,
  verifyGoogleForSignup,
} from "@bs/domain";
import { server } from "./runtime.ts";
import { allowedApiOrigins, ensureStaffAuthFresh, getStaffAuth, readAuthSettings, resolveStaffSession } from "./auth.ts";
import { isForbiddenStaffOrigin } from "./csrf.ts";
import { escapeCsv, quoteCsv } from "./csv.ts";
import { clientIp } from "./client-ip.ts";

/**
 * Store API mounted inside Next at /api (PLAN §3). Route handlers never touch the DB:
 * procedures call domain services with the runtime and TenantContext.
 */
export interface ApiContext {
  rt: Runtime;
  log: Logger;
  headers?: Headers | undefined;
  /** Method and path of the request (recorded when a platform support token is used). */
  requestInfo?: { method: string; path: string } | undefined;
  session?: {
    user: { id: string; email?: string | undefined };
    session?: { id: string; userId: string; [key: string]: unknown } | undefined;
    type?: "staff" | "customer" | undefined;
  } | null | undefined;
  tenantCtx?: TenantContext | undefined;
}

const os = implement(storeContract).$context<ApiContext>();

/** Domain code signals auth problems with "Unauthorized:/Forbidden:/Bad Request:" prefixes; map them to real HTTP-level codes. */
function mapAuthError(err: unknown): unknown {
  if (err instanceof FeatureDisabledError) {
    return new ORPCError("SERVICE_UNAVAILABLE", {
      message: err.message,
      data: {
        code: "FEATURE_DISABLED",
        featureKey: err.featureKey,
      },
    });
  }
  if (err instanceof QuotaExceededError) {
    return new ORPCError("FORBIDDEN", {
      message: err.message,
      data: {
        code: "QUOTA_EXCEEDED",
        quotaKey: err.quotaKey,
        limit: err.limit,
        current: err.current,
      },
    });
  }
  if (err instanceof Error) {
    const m = err.message;
    if (m.startsWith("Unauthorized")) return new ORPCError("UNAUTHORIZED", { message: m.replace(/^Unauthorized:\s*/, "") });
    if (m.startsWith("Forbidden")) return new ORPCError("FORBIDDEN", { message: m.replace(/^Forbidden:\s*/, "") });
    if (m.startsWith("Bad Request")) return new ORPCError("BAD_REQUEST", { message: m.replace(/^Bad Request:\s*/, "") });
    if (m.startsWith("Not Found")) return new ORPCError("NOT_FOUND", { message: m.replace(/^Not Found:\s*/, "") });
    if (m.startsWith("Conflict")) return new ORPCError("CONFLICT", { message: m.replace(/^Conflict:\s*/, "") });
    if (/^Invalid (order|fulfillment|return|payment)? ?(state )?transition/i.test(m)) return new ORPCError("PRECONDITION_FAILED", { message: m });
    if (m.startsWith("Precondition")) return new ORPCError("PRECONDITION_FAILED", { message: m.replace(/^Precondition:\s*/, "") });
  }
  return err;
}

/**
 * Errors from the billing actions (subscribe, cancel) shown to the store owner. A known domain error keeps its own message;
 * anything unexpected is logged and shown as a short reason (a database error shows the database's own message, never the
 * query text), so a failed payment setup is diagnosable instead of a generic "Something went wrong".
 */
function billingError(err: unknown): unknown {
  const mapped = mapAuthError(err);
  if (mapped instanceof ORPCError || !(mapped instanceof Error)) return mapped;
  console.error("[billing] payment action failed", mapped);
  const cause = (mapped as { cause?: unknown }).cause;
  const reason = /^Failed query/.test(mapped.message) && cause instanceof Error ? cause.message : mapped.message;
  return new ORPCError("BAD_REQUEST", { message: `Billing problem: ${reason.slice(0, 220)}` });
}

const requireAdmin = os.middleware(async ({ context, next }) => {
  const headers = context.headers ?? new Headers();
  // Anonymous callers are refused before anything about the store is looked at (a missing store header must not turn a 401 into a 400).
  if ((!context.session || context.session.type === "customer") && !headers.get("x-support-token")) {
    throw new ORPCError("UNAUTHORIZED", { message: "Sign in required" });
  }
  let tenantCtx: TenantContext | null;
  try {
    tenantCtx = await buildTenantContext(context.rt, {
      entryPath: "admin",
      headers,
      session: context.session,
      request: context.requestInfo,
    });
  } catch (err) {
    throw mapAuthError(err);
  }

  if (!tenantCtx) {
    throw new ORPCError("UNAUTHORIZED", { message: "Unable to resolve admin tenant context" });
  }

  // Quota enforcement: Admin/API requests / min (PLAN §14)
  try {
    await checkAdminApiRateLimit(context.rt._db.db, tenantCtx.tenantId);
  } catch (err: unknown) {
    if (err instanceof RateLimitExceededError) {
      throw new ORPCError("TOO_MANY_REQUESTS", {
        message: err.message,
        data: { retryAfter: err.retryAfter },
      });
    }
    throw err;
  }

  try {
    return await next({
      context: {
        ...context,
        tenantCtx,
      },
    });
  } catch (err) {
    throw mapAuthError(err);
  }
});

/**
 * Media requests: show merchants the validation messages written for them, never server internals. Anything else
 * (file system paths, bucket or database details) is logged here and replaced by one plain sentence.
 */
const mediaErrorGuard = os.middleware(async ({ context, next }) => {
  try {
    return await next();
  } catch (err) {
    if (err instanceof ORPCError) throw err;
    if (err instanceof QuotaExceededError) throw mapAuthError(err);
    const safe = merchantMediaError(err);
    if (safe.expose) {
      const mapped = mapAuthError(err);
      if (mapped instanceof ORPCError) throw mapped;
      throw new ORPCError("BAD_REQUEST", { message: safe.message });
    }
    context.log?.error({ err }, "media request failed");
    throw new ORPCError("INTERNAL_SERVER_ERROR", { message: MEDIA_GENERIC_ERROR });
  }
});

const requireStorefront = os.middleware(async ({ context, next }) => {
  const headers = context.headers ?? new Headers();
  const tenantCtx = await buildTenantContext(context.rt, {
    entryPath: "storefront",
    headers,
    session: context.session,
  });
  if (!tenantCtx) {
    throw new Error("Unable to resolve storefront tenant from host");
  }

  // Quota enforcement: Uncached storefront requests / min (PLAN §14)
  try {
    await checkStorefrontRateLimit(context.rt._db.db, tenantCtx.tenantId);
  } catch (err: unknown) {
    if (err instanceof RateLimitExceededError) {
      throw new ORPCError("TOO_MANY_REQUESTS", {
        message: err.message,
        data: { retryAfter: err.retryAfter },
      });
    }
    throw err;
  }

  return next({
    context: {
      ...context,
      tenantCtx,
    },
  });
});

const requirePermission = (needed: StorePermission) =>
  os.middleware(async ({ context, next }) => {
    if (!context.tenantCtx) {
      throw new Error("Unauthorized: missing tenant context");
    }
    if (!hasPermission(context.tenantCtx.permissions, needed)) {
      throw new ORPCError("FORBIDDEN", { message: `Missing required permission '${needed}'` });
    }
    return next({
      context: {
        ...context,
        tenantCtx: context.tenantCtx as TenantContext,
      },
    });
  });

/** The signed-in staff user for account routes. A support session or a customer login has no account page. */
function staffUserId(context: ApiContext): string {
  if (context.headers?.get("x-support-token")) throw new ORPCError("FORBIDDEN", { message: "Not available in a support session" });
  if (!context.session || context.session.type === "customer") throw new ORPCError("UNAUTHORIZED", { message: "Sign in required" });
  return context.session.user.id;
}

function accountRequestInfo(headers: Headers | undefined): { ip: string | null; userAgent: string | null } {
  return { ip: headers ? clientIp(headers) : null, userAgent: headers?.get("user-agent") ?? null };
}

export const storeRouter = os.router({
  system: {
    health: os.system.health.handler(({ context }) => checkHealth(context.rt)),
  },
  admin: {
    me: {
      get: os.admin.me.get.handler(async ({ context }) => {
        // A platform support session identifies itself with X-Support-Token instead of a store login.
        if (context.headers?.get("x-support-token")) {
          let tenantCtx: TenantContext | null;
          try {
            tenantCtx = await buildTenantContext(context.rt, {
              entryPath: "admin",
              headers: context.headers,
              session: null,
              request: context.requestInfo,
            });
          } catch (err) {
            throw mapAuthError(err);
          }
          if (!tenantCtx) throw new ORPCError("UNAUTHORIZED", { message: "Unable to resolve admin tenant context" });
          return getSupportAdminMe(context.rt, tenantCtx);
        }
        if (!context.session || context.session.type === "customer") {
          throw new ORPCError("UNAUTHORIZED", { message: "Sign in required" });
        }
        return getAdminMe(context.rt, context.session.user.id);
      }),
    },
    account: {
      whatsNew: os.admin.account.whatsNew.handler(({ context }) => getWhatsNew(context.rt, staffUserId(context))),
      markWhatsNewSeen: os.admin.account.markWhatsNewSeen.handler(({ context }) => markWhatsNewSeen(context.rt, staffUserId(context))),
      get: os.admin.account.get.handler(({ context }) => getAccountProfile(context.rt, staffUserId(context))),
      update: os.admin.account.update.handler(({ context, input }) =>
        updateAccountProfile(context.rt, staffUserId(context), input).catch((e) => {
          throw new ORPCError("BAD_REQUEST", { message: e instanceof Error ? e.message : "Could not save" });
        }),
      ),
      requestEmailChange: os.admin.account.requestEmailChange.handler(({ context, input }) =>
        requestEmailChange(context.rt, staffUserId(context), input, accountRequestInfo(context.headers)).catch((e) => {
          throw new ORPCError("BAD_REQUEST", { message: e instanceof Error ? e.message : "Could not send the code" });
        }),
      ),
      confirmEmailChange: os.admin.account.confirmEmailChange.handler(({ context, input }) =>
        confirmEmailChange(context.rt, staffUserId(context), input, context.session?.session?.id, accountRequestInfo(context.headers)).catch((e) => {
          throw new ORPCError("BAD_REQUEST", { message: e instanceof Error ? e.message : "Could not change the email" });
        }),
      ),
      sessions: os.admin.account.sessions.handler(({ context }) => listSessions(context.rt, staffUserId(context), context.session?.session?.id)),
      revokeSession: os.admin.account.revokeSession.handler(({ context, input }) =>
        revokeSession(context.rt, staffUserId(context), input.id, context.session?.session?.id, accountRequestInfo(context.headers)).catch((e) => {
          throw new ORPCError("BAD_REQUEST", { message: e instanceof Error ? e.message : "Could not sign that device out" });
        }),
      ),
      revokeOtherSessions: os.admin.account.revokeOtherSessions.handler(({ context }) =>
        revokeOtherSessions(context.rt, staffUserId(context), context.session?.session?.id, accountRequestInfo(context.headers)),
      ),
      securityEvents: os.admin.account.securityEvents.handler(({ context }) => listSecurityEvents(context.rt, staffUserId(context))),
      alerts: os.admin.account.alerts.handler(({ context }) => listAccountAlerts(context.rt, staffUserId(context))),
      setAlertMuted: os.admin.account.setAlertMuted.handler(async ({ context, input }) => {
        await setAccountAlertMuted(context.rt, staffUserId(context), input.key, input.muted).catch((e) => {
          throw new ORPCError("BAD_REQUEST", { message: e instanceof Error ? e.message : "Could not save" });
        });
        return { ok: true as const };
      }),
    },
    support: {
      list: os.admin.support.list
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listStoreSupportSessions(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      approve: os.admin.support.approve
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return approveStoreSupportSession(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      deny: os.admin.support.deny
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return denyStoreSupportSession(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      getStandingConsent: os.admin.support.getStandingConsent
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getStandingSupportConsent(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setStandingConsent: os.admin.support.setStandingConsent
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setStandingSupportConsent(context.rt, context.tenantCtx, input.enabled).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    socialAuth: {
      get: os.admin.socialAuth.get
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getStoreGoogleSignin(context.rt, context.tenantCtx);
        }),
      setClientId: os.admin.socialAuth.setClientId
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setStoreGoogleClientId(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.socialAuth.update
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateStoreGoogleSignin(context.rt, context.tenantCtx, input);
        }),
      startVerification: os.admin.socialAuth.startVerification
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const secret = readAuthSettings()?.secret;
          if (!secret) throw new Error("Bad Request: sign-in is not configured on this server");
          return startStoreGoogleVerification(context.rt, context.tenantCtx, secret);
        }),
      disconnect: os.admin.socialAuth.disconnect
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return disconnectStoreGoogle(context.rt, context.tenantCtx);
        }),
    },
    ai: {
      settings: {
        get: os.admin.ai.settings.get
          .use(requireAdmin)
          .use(requirePermission("ai.manage"))
          .handler(async ({ context }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            const view = await getAiSettings(context.rt, context.tenantCtx).catch((e) => {
              throw mapAuthError(e);
            });
            return { ...view, mcpUrl: `${aiBase() ?? ""}/api/mcp` };
          }),
        update: os.admin.ai.settings.update
          .use(requireAdmin)
          .use(requirePermission("ai.manage"))
          .handler(async ({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            const view = await updateAiSettings(context.rt, context.tenantCtx, input).catch((e) => {
              throw mapAuthError(e);
            });
            return { ...view, mcpUrl: `${aiBase() ?? ""}/api/mcp` };
          }),
      },
      connections: {
        list: os.admin.ai.connections.list
          .use(requireAdmin)
          .use(requirePermission("ai.manage"))
          .handler(({ context }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return listAiConnections(context.rt, context.tenantCtx).catch((e) => {
              throw mapAuthError(e);
            });
          }),
        revoke: os.admin.ai.connections.revoke
          .use(requireAdmin)
          .use(requirePermission("ai.manage"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return revokeAiConnection(context.rt, context.tenantCtx, input.id).catch((e) => {
              throw mapAuthError(e);
            });
          }),
      },
      usage: os.admin.ai.usage
        .use(requireAdmin)
        .use(requirePermission("ai.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAiUsage(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      activity: os.admin.ai.activity
        .use(requireAdmin)
        .use(requirePermission("ai.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAiActivity(context.rt, context.tenantCtx, input.limit).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      changes: os.admin.ai.changes
        .use(requireAdmin)
        .use(requirePermission("ai.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAiChanges(context.rt, context.tenantCtx, input.limit).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setupCheck: os.admin.ai.setupCheck
        .use(requireAdmin)
        .use(requirePermission("ai.manage"))
        .handler(() => runSetupCheck()),
      authorization: {
        get: os.admin.ai.authorization.get
          .use(requireAdmin)
          .use(requirePermission("ai.manage"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return getAiAuthorization(context.rt, context.tenantCtx, input.requestId).catch((e) => {
              throw mapAuthError(e);
            });
          }),
        approve: os.admin.ai.authorization.approve
          .use(requireAdmin)
          .use(requirePermission("ai.manage"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return approveAuthorizationRequest(context.rt, context.tenantCtx, input.requestId, aiBase() ?? undefined).catch((e) => {
              throw mapAuthError(e);
            });
          }),
        deny: os.admin.ai.authorization.deny
          .use(requireAdmin)
          .use(requirePermission("ai.manage"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return denyAuthorizationRequest(context.rt, context.tenantCtx, input.requestId, aiBase() ?? undefined).catch((e) => {
              throw mapAuthError(e);
            });
          }),
      },
    },
    apps: {
      list: os.admin.apps.list
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listStoreApps(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      install: os.admin.apps.install
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return installApp(context.rt, context.tenantCtx, input.key).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setStatus: os.admin.apps.setStatus
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setAppStatus(context.rt, context.tenantCtx, input.key, input.status).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      uninstall: os.admin.apps.uninstall
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return uninstallApp(context.rt, context.tenantCtx, input.key).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      updateSettings: os.admin.apps.updateSettings
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateAppSettings(context.rt, context.tenantCtx, input.key, input.settings).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setPinned: os.admin.apps.setPinned
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setAppPinned(context.rt, context.tenantCtx, input.key, input.pinned).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      listGrid: os.admin.apps.listGrid
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listStatePricingGrid(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setPricesBulk: os.admin.apps.setPricesBulk
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setStatePricesBulk(context.rt, context.tenantCtx, input.items).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      lookupSkus: os.admin.apps.lookupSkus
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return lookupVariantsBySku(context.rt, context.tenantCtx, input.skus).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      states: os.admin.apps.states
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context }) => listIndianStates(context.rt)),
      getProductPricing: os.admin.apps.getProductPricing
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getProductStatePricing(context.rt, context.tenantCtx, input.productId).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setVariantPricing: os.admin.apps.setVariantPricing
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setVariantStatePrices(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    delhivery: {
      overview: os.admin.delhivery.overview
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getDelhiveryOverview(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      saveToken: os.admin.delhivery.saveToken
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return saveDelhiveryToken(context.rt, context.tenantCtx, input.token, input.environment).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      clearToken: os.admin.delhivery.clearToken
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return clearDelhiveryToken(context.rt, context.tenantCtx, input.environment).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      testConnection: os.admin.delhivery.testConnection
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return testDelhiveryConnection(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      addPickupPoint: os.admin.delhivery.addPickupPoint
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return addDelhiveryPickupPoint(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      linkPickupPoint: os.admin.delhivery.linkPickupPoint
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return linkDelhiveryPickupPoint(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      removePickupPoint: os.admin.delhivery.removePickupPoint
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return removeDelhiveryPickupPoint(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      checkPincode: os.admin.delhivery.checkPincode
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return checkDelhiveryPincode(context.rt, context.tenantCtx, input.pincode).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      draftOptions: os.admin.delhivery.draftOptions
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getDelhiveryDraftOptions(context.rt, context.tenantCtx, input.items).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      quoteDraft: os.admin.delhivery.quoteDraft
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return quoteDelhiveryForDraft(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      orderPanel: os.admin.delhivery.orderPanel
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getDelhiveryOrderPanel(context.rt, context.tenantCtx, input.orderId).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      estimate: os.admin.delhivery.estimate
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return estimateDelhiveryCharge(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      book: os.admin.delhivery.book
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return bookDelhiveryParcel(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      checkBooking: os.admin.delhivery.checkBooking
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return checkDelhiveryBooking(context.rt, context.tenantCtx, input.bookingId).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      releaseBooking: os.admin.delhivery.releaseBooking
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return releaseDelhiveryBooking(context.rt, context.tenantCtx, input.bookingId).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      cancel: os.admin.delhivery.cancel
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return cancelDelhiveryParcel(context.rt, context.tenantCtx, input.bookingId).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      requestPickup: os.admin.delhivery.requestPickup
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return requestDelhiveryPickup(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      label: os.admin.delhivery.label
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getDelhiveryLabel(context.rt, context.tenantCtx, input.bookingId).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      refresh: os.admin.delhivery.refresh
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return refreshDelhiveryTracking(context.rt, context.tenantCtx, input.orderId).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    suppliers: {
      overview: os.admin.suppliers.overview
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getSupplierOverview(context.rt, context.tenantCtx, input.provider).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      saveKey: os.admin.suppliers.saveKey
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return saveSupplierKey(context.rt, context.tenantCtx, input.provider, input.key).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      clearKey: os.admin.suppliers.clearKey
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return clearSupplierKey(context.rt, context.tenantCtx, input.provider).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      testConnection: os.admin.suppliers.testConnection
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return testSupplierConnection(context.rt, context.tenantCtx, input.provider).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      catalog: os.admin.suppliers.catalog
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listSupplierCatalog(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      importProducts: os.admin.suppliers.importProducts
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return importSupplierProducts(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      sync: os.admin.suppliers.sync
        .use(requireAdmin)
        .use(requirePermission("apps.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return syncSupplierNow(context.rt, context.tenantCtx, input.provider).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      orders: os.admin.suppliers.orders
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listSupplierOrders(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      approveOrder: os.admin.suppliers.approveOrder
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return approveSupplierOrder(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      retryOrder: os.admin.suppliers.retryOrder
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return retrySupplierOrder(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      cancelOrder: os.admin.suppliers.cancelOrder
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return cancelSupplierOrder(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    lookbooks: {
      list: os.admin.lookbooks.list
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listLookbooks(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      get: os.admin.lookbooks.get
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getLookbook(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      create: os.admin.lookbooks.create
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createLookbook(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      update: os.admin.lookbooks.update
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateLookbook(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      remove: os.admin.lookbooks.remove
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return removeLookbook(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    markets: {
      list: os.admin.markets.list
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listMarkets(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      get: os.admin.markets.get
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getMarketDetail(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      create: os.admin.markets.create
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createMarket(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      update: os.admin.markets.update
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const { id, ...patch } = input;
          return updateMarket(context.rt, context.tenantCtx, id, patch).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setCountries: os.admin.markets.setCountries
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setMarketCountries(context.rt, context.tenantCtx, input.id, input.countries).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setStatus: os.admin.markets.setStatus
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setMarketStatus(context.rt, context.tenantCtx, input.id, input.status).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      delete: os.admin.markets.delete
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteMarket(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      listPrices: os.admin.markets.listPrices
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listMarketPricing(context.rt, context.tenantCtx, { marketId: input.id, search: input.search, limit: input.limit, offset: input.offset }).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setFixedPrices: os.admin.markets.setFixedPrices
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setFixedMarketPrices(context.rt, context.tenantCtx, { marketId: input.id, items: input.items }).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setPaymentMethods: os.admin.markets.setPaymentMethods
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setMarketPaymentMethods(context.rt, context.tenantCtx, input.id, input.methods).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setPolicy: os.admin.markets.setPolicy
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setMarketPolicy(context.rt, context.tenantCtx, input.id, input.policy).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setTaxRules: os.admin.markets.setTaxRules
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setMarketTaxRules(context.rt, context.tenantCtx, input.id, input.rules, input.suggestedAsOf).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      acknowledgeCompliance: os.admin.markets.acknowledgeCompliance
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return acknowledgeMarketCompliance(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      listProductVisibility: os.admin.markets.listProductVisibility
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listMarketProductVisibility(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setProductVisibility: os.admin.markets.setProductVisibility
        .use(requireAdmin)
        .use(requirePermission("markets.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setMarketProductVisibility(context.rt, context.tenantCtx, input.id, input.items).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    paymentProviders: {
      list: os.admin.paymentProviders.list
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listStorePaymentProviders(context.rt, context.tenantCtx);
        }),
      saveCredentials: os.admin.paymentProviders.saveCredentials
        .use(requireAdmin)
        .use(requirePermission("payments.manage"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            if (input.provider === "stripe") {
              return await saveStripeCredentials(context.rt, context.tenantCtx, {
                secretKey: input.keySecret,
                webhookSecret: input.webhookSecret,
                publishableKey: input.keyId,
              });
            }
            if (input.provider === "paypal") {
              if (!input.keyId) throw new Error("Bad Request: the PayPal Client ID is required");
              return await savePayPalCredentials(context.rt, context.tenantCtx, {
                clientId: input.keyId,
                clientSecret: input.keySecret,
                webhookId: input.webhookSecret,
                mode: input.mode ?? "test",
              });
            }
            if (input.provider === "cashfree") {
              if (!input.keyId) throw new Error("Bad Request: the Cashfree App ID is required");
              return await saveCashfreeCredentials(context.rt, context.tenantCtx, { appId: input.keyId, secretKey: input.keySecret });
            }
            if (!input.keyId) throw new Error("Bad Request: Razorpay key id is required");
            await saveRazorpayCredentials(context.rt, context.tenantCtx, {
              keyId: input.keyId,
              keySecret: input.keySecret,
              webhookSecret: input.webhookSecret,
            });
            return await getStorePaymentProvider(context.rt, context.tenantCtx, "razorpay");
          } catch (e) {
            throw mapAuthError(e);
          }
        }),
      clearCredentials: os.admin.paymentProviders.clearCredentials
        .use(requireAdmin)
        .use(requirePermission("payments.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return clearProviderCredentials(context.rt, context.tenantCtx, input.provider).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      test: os.admin.paymentProviders.test
        .use(requireAdmin)
        .use(requirePermission("payments.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return testPaymentProviderConnection(context.rt, context.tenantCtx, input.provider).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      setActive: os.admin.paymentProviders.setActive
        .use(requireAdmin)
        .use(requirePermission("payments.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setPaymentProviderActive(context.rt, context.tenantCtx, input.provider, input.active).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    payments: {
      get: os.admin.payments.get
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getPaymentsStatus(context.rt, context.tenantCtx);
        }),
      saveRazorpay: os.admin.payments.saveRazorpay
        .use(requireAdmin)
        .use(requirePermission("payments.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return saveRazorpayCredentials(context.rt, context.tenantCtx, input);
        }),
      clearRazorpay: os.admin.payments.clearRazorpay
        .use(requireAdmin)
        .use(requirePermission("payments.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return clearRazorpayCredentials(context.rt, context.tenantCtx);
        }),
    },
    memberships: {
      roles: os.admin.memberships.roles
        .use(requireAdmin)
        .use(requirePermission("staff.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listStoreRoles(context.rt, context.tenantCtx);
        }),
      updateRole: os.admin.memberships.updateRole
        .use(requireAdmin)
        .use(requirePermission("staff.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateRolePermissions(context.rt, context.tenantCtx, input);
        }),
      resetRole: os.admin.memberships.resetRole
        .use(requireAdmin)
        .use(requirePermission("staff.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return resetRolePermissions(context.rt, context.tenantCtx, input);
        }),
      setStatus: os.admin.memberships.setStatus
        .use(requireAdmin)
        .use(requirePermission("staff.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setMemberStatus(context.rt, context.tenantCtx, input);
        }),
      setRole: os.admin.memberships.setRole
        .use(requireAdmin)
        .use(requirePermission("staff.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setMemberRole(context.rt, context.tenantCtx, input);
        }),
      remove: os.admin.memberships.remove
        .use(requireAdmin)
        .use(requirePermission("staff.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return removeMember(context.rt, context.tenantCtx, input);
        }),
      invitations: os.admin.memberships.invitations
        .use(requireAdmin)
        .use(requirePermission("staff.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listInvitations(context.rt, context.tenantCtx);
        }),
      revokeInvitation: os.admin.memberships.revokeInvitation
        .use(requireAdmin)
        .use(requirePermission("staff.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return revokeInvitation(context.rt, context.tenantCtx, input);
        }),
      // Public: the invite link carries the store id and a one-time token. Rate limited per IP.
      acceptInvite: os.admin.memberships.acceptInvite.handler(async ({ context, input }) => {
        const ip = clientIp(context.headers ?? new Headers());
        const limit = await checkRateLimit(context.rt._db.db, { key: `invite:accept:ip:${ip}`, limit: 10, windowSeconds: 900 });
        if (!limit.allowed) {
          throw new ORPCError("TOO_MANY_REQUESTS", { message: "Too many attempts. Try again later.", data: { retryAfter: limit.retryAfter } });
        }
        try {
          return await acceptInvitation(context.rt, input);
        } catch (err) {
          throw mapAuthError(err);
        }
      }),
      list: os.admin.memberships.list
        .use(requireAdmin)
        .use(requirePermission("staff.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listMemberships(context.rt, context.tenantCtx);
        }),
      invite: os.admin.memberships.invite
        .use(requireAdmin)
        .use(requirePermission("staff.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return inviteStaff(context.rt, context.tenantCtx, input);
        }),
    },
    settings: {
      get: os.admin.settings.get
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getStoreSettings(context.rt, context.tenantCtx);
        }),
      update: os.admin.settings.update
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateStoreSettings(context.rt, context.tenantCtx, input);
        }),
    },
    settingsOverview: {
      get: os.admin.settingsOverview.get
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getSettingsOverview(context.rt, context.tenantCtx);
        }),
    },
    settingsActivity: {
      list: os.admin.settingsActivity.list
        .use(requireAdmin)
        .use(requirePermission("audit.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listSettingsActivity(context.rt, context.tenantCtx, input);
        }),
    },
    orderSettings: {
      get: os.admin.orderSettings.get
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getOrderSettings(context.rt, context.tenantCtx);
        }),
      update: os.admin.orderSettings.update
        .use(requireAdmin)
        .use(requirePermission("orders.settings.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateOrderSettings(context.rt, context.tenantCtx, input);
        }),
    },
    checkoutSettings: {
      get: os.admin.checkoutSettings.get
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getCheckoutSettings(context.rt, context.tenantCtx);
        }),
      update: os.admin.checkoutSettings.update
        .use(requireAdmin)
        .use(requirePermission("checkout.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateCheckoutSettings(context.rt, context.tenantCtx, input);
        }),
    },
    customerAccountSettings: {
      get: os.admin.customerAccountSettings.get
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getCustomerAccountSettings(context.rt, context.tenantCtx);
        }),
      update: os.admin.customerAccountSettings.update
        .use(requireAdmin)
        .use(requirePermission("checkout.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateCustomerAccountSettings(context.rt, context.tenantCtx, input);
        }),
    },
    paymentMethods: {
      list: os.admin.paymentMethods.list
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listPaymentMethods(context.rt, context.tenantCtx);
        }),
      updateCod: os.admin.paymentMethods.updateCod
        .use(requireAdmin)
        .use(requirePermission("payments.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateCodMethod(context.rt, context.tenantCtx, input);
        }),
    },
    taxSettings: {
      get: os.admin.taxSettings.get
        .use(requireAdmin)
        .use(requirePermission("taxes.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getTaxSettings(context.rt, context.tenantCtx);
        }),
      update: os.admin.taxSettings.update
        .use(requireAdmin)
        .use(requirePermission("taxes.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateTaxSettings(context.rt, context.tenantCtx, input);
        }),
    },
    taxPlaces: {
      get: os.admin.taxPlaces.get
        .use(requireAdmin)
        .use(requirePermission("taxes.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getTaxPlaces(context.rt, context.tenantCtx);
        }),
      setRegistrations: os.admin.taxPlaces.setRegistrations
        .use(requireAdmin)
        .use(requirePermission("taxes.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setTaxRegistrations(context.rt, context.tenantCtx, input).catch((e) => { throw mapAuthError(e); });
        }),
      test: os.admin.taxPlaces.test
        .use(requireAdmin)
        .use(requirePermission("taxes.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return testTaxPlace(context.rt, context.tenantCtx, input).catch((e) => { throw mapAuthError(e); });
        }),
    },
    taxClasses: {
      list: os.admin.taxClasses.list
        .use(requireAdmin)
        .use(requirePermission("taxes.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listTaxClasses(context.rt, context.tenantCtx);
        }),
      create: os.admin.taxClasses.create
        .use(requireAdmin)
        .use(requirePermission("taxes.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createTaxClass(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.taxClasses.update
        .use(requireAdmin)
        .use(requirePermission("taxes.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateTaxClass(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.taxClasses.delete
        .use(requireAdmin)
        .use(requirePermission("taxes.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteTaxClass(context.rt, context.tenantCtx, input.id, input.replacementId);
        }),
    },
    notificationSettings: {
      get: os.admin.notificationSettings.get
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getNotificationSettings(context.rt, context.tenantCtx);
        }),
      update: os.admin.notificationSettings.update
        .use(requireAdmin)
        .use(requirePermission("notifications.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateNotificationSettings(context.rt, context.tenantCtx, input);
        }),
    },
    notifications: {
      rules: os.admin.notifications.rules
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getStoreNotificationRules(context.rt, context.tenantCtx);
        }),
      updateRule: os.admin.notifications.updateRule
        .use(requireAdmin)
        .use(requirePermission("notifications.manage"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          await updateStoreNotificationRule(context.rt, context.tenantCtx, input);
          return { ok: true as const };
        }),
      branding: os.admin.notifications.branding
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getStoreEmailBranding(context.rt, context.tenantCtx);
        }),
      updateBranding: os.admin.notifications.updateBranding
        .use(requireAdmin)
        .use(requirePermission("notifications.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateStoreEmailBranding(context.rt, context.tenantCtx, input);
        }),
      previewBranding: os.admin.notifications.previewBranding
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return previewStoreEmailBranding(context.rt, context.tenantCtx, input);
        }),
      inbox: os.admin.notifications.inbox
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listStoreInbox(context.rt, context.tenantCtx);
        }),
      markInbox: os.admin.notifications.markInbox
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          await markStoreInbox(context.rt, context.tenantCtx, input);
          return { ok: true as const };
        }),
      activity: os.admin.notifications.activity
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listStoreActivity(context.rt, context.tenantCtx);
        }),
      pushConfig: os.admin.notifications.pushConfig
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getPushConfig(context.rt, context.tenantCtx);
        }),
      pushSubscribe: os.admin.notifications.pushSubscribe
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          await savePushSubscription(context.rt, context.tenantCtx, { ...input, userAgent: context.headers?.get("user-agent") });
          return { ok: true as const };
        }),
      pushRegisterApp: os.admin.notifications.pushRegisterApp
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          await saveAppPushDevice(context.rt, context.tenantCtx, { token: input.token, userAgent: context.headers?.get("user-agent") });
          return { ok: true as const };
        }),
      pushUnsubscribe: os.admin.notifications.pushUnsubscribe
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          await removePushSubscription(context.rt, context.tenantCtx, input.endpoint);
          return { ok: true as const };
        }),
      pushTest: os.admin.notifications.pushTest
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(async ({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          await requestTestPush(context.rt, context.tenantCtx);
          return { ok: true as const };
        }),
    },
    policies: {
      list: os.admin.policies.list
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listPolicies(context.rt, context.tenantCtx);
        }),
      get: os.admin.policies.get
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getPolicy(context.rt, context.tenantCtx, input.handle);
        }),
      saveDraft: os.admin.policies.saveDraft
        .use(requireAdmin)
        .use(requirePermission("policies.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return savePolicyDraft(context.rt, context.tenantCtx, input);
        }),
      publish: os.admin.policies.publish
        .use(requireAdmin)
        .use(requirePermission("policies.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return publishPolicy(context.rt, context.tenantCtx, input.handle);
        }),
      versions: os.admin.policies.versions
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getPolicyVersions(context.rt, context.tenantCtx, input.handle);
        }),
      restoreDraft: os.admin.policies.restoreDraft
        .use(requireAdmin)
        .use(requirePermission("policies.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return restorePolicyDraft(context.rt, context.tenantCtx, input);
        }),
    },
    customerPrivacy: {
      getSettings: os.admin.customerPrivacy.getSettings
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getPrivacySettings(context.rt, context.tenantCtx);
        }),
      saveConversionCredentials: os.admin.customerPrivacy.saveConversionCredentials
        .use(requireAdmin)
        .use(requirePermission("privacy.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return saveConversionCredentials(context.rt, context.tenantCtx, input);
        }),
      clearConversionCredentials: os.admin.customerPrivacy.clearConversionCredentials
        .use(requireAdmin)
        .use(requirePermission("privacy.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return clearConversionCredentials(context.rt, context.tenantCtx, input.provider);
        }),
      updateSettings: os.admin.customerPrivacy.updateSettings
        .use(requireAdmin)
        .use(requirePermission("privacy.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updatePrivacySettings(context.rt, context.tenantCtx, input);
        }),
      listRequests: os.admin.customerPrivacy.listRequests
        .use(requireAdmin)
        .use(requirePermission("privacy.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listPrivacyRequests(context.rt, context.tenantCtx, input);
        }),
      updateRequestStatus: os.admin.customerPrivacy.updateRequestStatus
        .use(requireAdmin)
        .use(requirePermission("privacy.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updatePrivacyRequestStatus(context.rt, context.tenantCtx, input);
        }),
      exportCustomerData: os.admin.customerPrivacy.exportCustomerData
        .use(requireAdmin)
        .use(requirePermission("privacy.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return executePrivacyExport(context.rt, context.tenantCtx, input.id);
        }),
      eraseCustomerData: os.admin.customerPrivacy.eraseCustomerData
        .use(requireAdmin)
        .use(requirePermission("privacy.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return executePrivacyErasure(context.rt, context.tenantCtx, input.id);
        }),
      withdrawConsent: os.admin.customerPrivacy.withdrawConsent
        .use(requireAdmin)
        .use(requirePermission("privacy.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return executePrivacyWithdrawConsent(context.rt, context.tenantCtx, input.id);
        }),
      cookieInventory: os.admin.customerPrivacy.cookieInventory
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getCookieInventory(context.tenantCtx);
        }),
    },
    featureFlags: {
      list: os.admin.featureFlags.list
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listStoreFeatureFlags(context.rt, context.tenantCtx);
        }),
    },

    // Catalog: Products
    products: {
      exportRows: os.admin.products.exportRows
        .use(requireAdmin)
        .use(requirePermission("exports.run"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return exportProductRows(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      importPreview: os.admin.products.importPreview
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return previewProductImport(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      importStart: os.admin.products.importStart
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return startProductImportRun(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      importBatch: os.admin.products.importBatch
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return commitProductImportBatch(context.rt, context.tenantCtx, input).then((r) => r.run).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      importRun: os.admin.products.importRun
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getProductImportRun(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      importRuns: os.admin.products.importRuns
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listProductImportRuns(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      attachMedia: os.admin.products.attachMedia
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return attachProductMedia(context.rt, context.tenantCtx, { productId: input.id, mediaId: input.mediaId, alt: input.alt }).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      detachMedia: os.admin.products.detachMedia
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return detachProductMedia(context.rt, context.tenantCtx, { productId: input.id, productMediaId: input.productMediaId }).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      reorderMedia: os.admin.products.reorderMedia
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return reorderProductMedia(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      updateMedia: os.admin.products.updateMedia
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateProductMedia(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      list: os.admin.products.list
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listProducts(context.rt, context.tenantCtx, input);
        }),
      get: os.admin.products.get
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getProduct(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.products.create
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createProduct(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.products.update
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateProduct(context.rt, context.tenantCtx, input);
        }),
      getMany: os.admin.products.getMany
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getProductsForBulkEdit(context.rt, context.tenantCtx, input);
        }),
      bulkUpdate: os.admin.products.bulkUpdate
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return bulkUpdateProducts(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.products.delete
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteProduct(context.rt, context.tenantCtx, input);
        }),
      setOptions: os.admin.products.setOptions
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setProductOptions(context.rt, context.tenantCtx, { productId: input.id, options: input.options, defaultPriceMinor: input.defaultPriceMinor });
        }),
    },

    // Catalog: Custom fields (ADR-034)
    customFields: {
      listDefinitions: os.admin.customFields.listDefinitions
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listCustomFieldDefinitions(context.rt, context.tenantCtx, input);
        }),
      createDefinition: os.admin.customFields.createDefinition
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createCustomFieldDefinition(context.rt, context.tenantCtx, input);
        }),
      updateDefinition: os.admin.customFields.updateDefinition
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateCustomFieldDefinition(context.rt, context.tenantCtx, input);
        }),
      setArchived: os.admin.customFields.setArchived
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setCustomFieldArchived(context.rt, context.tenantCtx, input);
        }),
      getValues: os.admin.customFields.getValues
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getResourceCustomFields(context.rt, context.tenantCtx, input);
        }),
      setValues: os.admin.customFields.setValues
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setResourceCustomFields(context.rt, context.tenantCtx, input);
        }),
    },

    // Catalog: Variants
    variants: {
      update: os.admin.variants.update
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateVariant(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.variants.create
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createVariant(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.variants.delete
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteVariant(context.rt, context.tenantCtx, input);
        }),
    },

    // Catalog: Categories
    categories: {
      list: os.admin.categories.list
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listCategories(context.rt, context.tenantCtx, input);
        }),
      stats: os.admin.categories.stats
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getCategoryStats(context.rt, context.tenantCtx);
        }),
      get: os.admin.categories.get
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getCategory(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.categories.create
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createCategory(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.categories.update
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateCategory(context.rt, context.tenantCtx, input);
        }),
      bulkUpdate: os.admin.categories.bulkUpdate
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return bulkUpdateCategories(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.categories.delete
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteCategory(context.rt, context.tenantCtx, input);
        }),
    },

    // Catalog: Collections
    collections: {
      list: os.admin.collections.list
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listCollections(context.rt, context.tenantCtx, input);
        }),
      stats: os.admin.collections.stats
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getCollectionStats(context.rt, context.tenantCtx);
        }),
      get: os.admin.collections.get
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getCollection(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.collections.create
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createCollection(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.collections.update
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateCollection(context.rt, context.tenantCtx, input);
        }),
      bulkUpdate: os.admin.collections.bulkUpdate
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return bulkUpdateCollections(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.collections.delete
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteCollection(context.rt, context.tenantCtx, input);
        }),
    },

    // Catalog: Brands
    brands: {
      list: os.admin.brands.list
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listBrands(context.rt, context.tenantCtx);
        }),
      stats: os.admin.brands.stats
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getBrandStats(context.rt, context.tenantCtx);
        }),
      get: os.admin.brands.get
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getBrand(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.brands.create
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createBrand(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.brands.update
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateBrand(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.brands.delete
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteBrand(context.rt, context.tenantCtx, input);
        }),
    },

    // Catalog: Locations
    locations: {
      list: os.admin.locations.list
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listLocations(context.rt, context.tenantCtx);
        }),
      stats: os.admin.locations.stats
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getLocationStats(context.rt, context.tenantCtx);
        }),
      get: os.admin.locations.get
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getLocation(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.locations.create
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createLocation(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.locations.update
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateLocation(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.locations.delete
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteLocation(context.rt, context.tenantCtx, input);
        }),
    },

    // Reviews (Phase E)
    reviews: {
      list: os.admin.reviews.list
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAdminReviews(context.rt, context.tenantCtx, input);
        }),
      stats: os.admin.reviews.stats
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminReviewStats(context.rt, context.tenantCtx, input);
        }),
      get: os.admin.reviews.get
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminReviewDetail(context.rt, context.tenantCtx, input.id);
        }),
      publish: os.admin.reviews.publish
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return publishAdminReview(context.rt, context.tenantCtx, input.id);
        }),
      hold: os.admin.reviews.hold
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return holdAdminReview(context.rt, context.tenantCtx, input.id);
        }),
      delete: os.admin.reviews.delete
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteAdminReview(context.rt, context.tenantCtx, input.id);
        }),
      reply: os.admin.reviews.reply
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return replyAdminReview(context.rt, context.tenantCtx, input);
        }),
      bulkPublish: os.admin.reviews.bulkPublish
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return bulkPublishAdminReviews(context.rt, context.tenantCtx, input.ids);
        }),
      bulkHold: os.admin.reviews.bulkHold
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return bulkHoldAdminReviews(context.rt, context.tenantCtx, input.ids);
        }),
      setStatus: os.admin.reviews.setStatus
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setAdminReviewStatus(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.reviews.create
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createAdminReview(context.rt, context.tenantCtx, input);
        }),
      import: os.admin.reviews.import
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return importAdminReviews(context.rt, context.tenantCtx, input);
        }),
      bulkDelete: os.admin.reviews.bulkDelete
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return bulkDeleteAdminReviews(context.rt, context.tenantCtx, input.ids);
        }),
    },

    // Inventory
    inventory: {
      list: os.admin.inventory.list
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listInventoryLevels(context.rt, context.tenantCtx, input);
        }),
      adjust: os.admin.inventory.adjust
        .use(requireAdmin)
        .use(requirePermission("inventory.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return adjustInventory(context.rt, context.tenantCtx, input);
        }),
      clearReserved: os.admin.inventory.clearReserved
        .use(requireAdmin)
        .use(requirePermission("inventory.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return clearUnlinkedReserved(context.rt, context.tenantCtx, input);
        }),
      reservations: os.admin.inventory.reservations
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listReservedStock(context.rt, context.tenantCtx, input);
        }),
    },

    // Media (MEDIA-LIBRARY-PLAN §7)
    media: {
      list: os.admin.media.list
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listMedia(context.rt, context.tenantCtx, input);
        }),
      get: os.admin.media.get
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getMedia(context.rt, context.tenantCtx, input);
        }),
      usage: os.admin.media.usage
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getMediaUsage(context.rt, context.tenantCtx);
        }),
      requestUpload: os.admin.media.requestUpload
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return Promise.resolve(requestMediaUpload(context.rt, context.tenantCtx, input)).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      create: os.admin.media.create
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return Promise.resolve(createMediaRecord(context.rt, context.tenantCtx, input)).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      findDuplicates: os.admin.media.findDuplicates
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return Promise.resolve(findDuplicates(context.rt, context.tenantCtx, input)).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      upload: os.admin.media.upload
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const fileBytes = Buffer.from(input.data, "base64");
          return Promise.resolve(
            uploadMediaDirect(context.rt, context.tenantCtx, {
              fileBytes,
              filename: input.filename,
              mime: input.mime,
              folder: input.folder,
              alt: input.alt,
              title: input.title,
              caption: input.caption,
              durationMs: input.durationMs,
            }),
          ).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      update: os.admin.media.update
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return Promise.resolve(updateMedia(context.rt, context.tenantCtx, input)).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      replace: os.admin.media.replace
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return replaceMedia(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      trash: os.admin.media.trash
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return trashMedia(context.rt, context.tenantCtx, input);
        }),
      restore: os.admin.media.restore
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return restoreMedia(context.rt, context.tenantCtx, input);
        }),
      deletePermanent: os.admin.media.deletePermanent
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteMediaPermanent(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.media.delete
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .use(mediaErrorGuard)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteMediaRecord(context.rt, context.tenantCtx, input);
        }),
    },

    // Branding
    branding: {
      get: os.admin.branding.get
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getBrandSettings(context.rt, context.tenantCtx);
        }),
      update: os.admin.branding.update
        .use(requireAdmin)
        .use(requirePermission("branding.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateBrandSettings(context.rt, context.tenantCtx, input);
        }),
      publish: os.admin.branding.publish
        .use(requireAdmin)
        .use(requirePermission("branding.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return publishBrandSettings(context.rt, context.tenantCtx);
        }),
    },

    // Themes
    themes: {
      get: os.admin.themes.get
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getTheme(context.rt, context.tenantCtx);
        }),
      update: os.admin.themes.update
        .use(requireAdmin)
        .use(requirePermission("theme.publish"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateTheme(context.rt, context.tenantCtx, input);
        }),
      library: os.admin.themes.library
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listThemeLibrary(context.rt, context.tenantCtx);
        }),
      preview: os.admin.themes.preview
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return previewThemeTemplate(context.rt, context.tenantCtx, input);
        }),
      copies: os.admin.themes.copies
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listThemeCopies(context.rt, context.tenantCtx);
        }),
      install: os.admin.themes.install
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return installTheme(context.rt, context.tenantCtx, input);
        }),
      live: os.admin.themes.live
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getLiveTheme(context.rt, context.tenantCtx);
        }),
      upgrade: os.admin.themes.upgrade
        .use(requireAdmin)
        .use(requirePermission("theme.publish"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateLiveTheme(context.rt, context.tenantCtx);
        }),
      duplicate: os.admin.themes.duplicate
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return duplicateTheme(context.rt, context.tenantCtx, input);
        }),
      rename: os.admin.themes.rename
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return renameTheme(context.rt, context.tenantCtx, input);
        }),
      getCopy: os.admin.themes.getCopy
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getThemeCopy(context.rt, context.tenantCtx, input);
        }),
      saveCopy: os.admin.themes.saveCopy
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return saveThemeCopyDesign(context.rt, context.tenantCtx, input);
        }),
      publishCopy: os.admin.themes.publishCopy
        .use(requireAdmin)
        .use(requirePermission("theme.publish"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return publishThemeCopy(context.rt, context.tenantCtx, input);
        }),
      deleteCopy: os.admin.themes.deleteCopy
        .use(requireAdmin)
        .use(requirePermission("theme.publish"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteThemeCopy(context.rt, context.tenantCtx, input);
        }),
      previewLink: os.admin.themes.previewLink
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const secret = process.env.BETTER_AUTH_SECRET?.trim();
          if (!secret) throw new ORPCError("SERVICE_UNAVAILABLE", { message: "Theme previews are not configured on this server" });
          // The preview's Install and Publish buttons link back to the admin that asked, so only a listed admin is accepted.
          const origin = context.headers?.get("origin") ?? "";
          const allowed = (process.env.ADMIN_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);
          const adminOrigin = allowed.includes(origin) ? origin : (allowed[0] ?? "");
          const token = createThemePreviewToken(context.tenantCtx, { ...input, adminOrigin }, secret);
          const marketing = process.env.PREVIEW_BASE_URL || `https://${process.env.MARKETING_HOST || process.env.PLATFORM_DOMAIN || "bcom.si"}`;
          return { url: `${marketing.replace(/\/+$/, "")}/preview/${token}` };
        }),
      activate: os.admin.themes.activate
        .use(requireAdmin)
        .use(requirePermission("theme.publish"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return activateTheme(context.rt, context.tenantCtx, input);
        }),
    },

    // B2B ordering (ADR-062)
    b2b: {
      settings: {
        get: os.admin.b2b.settings.get
          .use(requireAdmin)
          .use(requirePermission("orders.read"))
          .handler(({ context }) => getB2bSettings(context.rt, context.tenantCtx)),
        save: os.admin.b2b.settings.save
          .use(requireAdmin)
          .use(requirePermission("checkout.manage"))
          .handler(({ context, input }) => saveB2bSettings(context.rt, context.tenantCtx, input)),
      },
      priceLists: {
        list: os.admin.b2b.priceLists.list
          .use(requireAdmin)
          .use(requirePermission("products.read"))
          .handler(({ context }) => listPriceLists(context.rt, context.tenantCtx)),
        save: os.admin.b2b.priceLists.save
          .use(requireAdmin)
          .use(requirePermission("products.write"))
          .handler(({ context, input }) => savePriceList(context.rt, context.tenantCtx, input)),
        delete: os.admin.b2b.priceLists.delete
          .use(requireAdmin)
          .use(requirePermission("products.write"))
          .handler(({ context, input }) => deletePriceList(context.rt, context.tenantCtx, input)),
        items: os.admin.b2b.priceLists.items
          .use(requireAdmin)
          .use(requirePermission("products.read"))
          .handler(({ context, input }) => listPriceListItems(context.rt, context.tenantCtx, input)),
        saveItems: os.admin.b2b.priceLists.saveItems
          .use(requireAdmin)
          .use(requirePermission("products.write"))
          .handler(({ context, input }) => savePriceListItems(context.rt, context.tenantCtx, input)),
        import: os.admin.b2b.priceLists.import
          .use(requireAdmin)
          .use(requirePermission("products.write"))
          .handler(({ context, input }) => importPriceList(context.rt, context.tenantCtx, input)),
      },
      companies: {
        list: os.admin.b2b.companies.list
          .use(requireAdmin)
          .use(requirePermission("customers.read"))
          .handler(({ context, input }) => listCompanies(context.rt, context.tenantCtx, input)),
        get: os.admin.b2b.companies.get
          .use(requireAdmin)
          .use(requirePermission("customers.read"))
          .handler(({ context, input }) => getCompany(context.rt, context.tenantCtx, input)),
        tally: os.admin.b2b.companies.tally
          .use(requireAdmin)
          .use(requirePermission("finance.read"))
          .handler(({ context, input }) => exportTallyVouchers(context.rt, context.tenantCtx, input)),
        catalog: os.admin.b2b.companies.catalog
          .use(requireAdmin)
          .use(requirePermission("orders.write"))
          .handler(({ context, input }) => getCompanyOrderCatalog(context.rt, context.tenantCtx, input)),
        createOrder: os.admin.b2b.companies.createOrder
          .use(requireAdmin)
          .use(requirePermission("orders.write"))
          .handler(({ context, input }) => createOrderForCompany(context.rt, context.tenantCtx, input)),
        prices: os.admin.b2b.companies.prices
          .use(requireAdmin)
          .use(requirePermission("customers.read"))
          .handler(({ context, input }) => previewCompanyPrices(context.rt, context.tenantCtx, input)),
        statement: os.admin.b2b.companies.statement
          .use(requireAdmin)
          .use(requirePermission("customers.read"))
          .handler(({ context, input }) => getCompanyStatement(context.rt, context.tenantCtx, input)),
        save: os.admin.b2b.companies.save
          .use(requireAdmin)
          .use(requirePermission("customers.write"))
          .handler(({ context, input }) => saveCompany(context.rt, context.tenantCtx, input)),
        delete: os.admin.b2b.companies.delete
          .use(requireAdmin)
          .use(requirePermission("customers.write"))
          .handler(({ context, input }) => deleteCompany(context.rt, context.tenantCtx, input)),
        addContact: os.admin.b2b.companies.addContact
          .use(requireAdmin)
          .use(requirePermission("customers.write"))
          .handler(({ context, input }) => addContact(context.rt, context.tenantCtx, input)),
        removeContact: os.admin.b2b.companies.removeContact
          .use(requireAdmin)
          .use(requirePermission("customers.write"))
          .handler(({ context, input }) => removeContact(context.rt, context.tenantCtx, input)),
      },
      orders: {
        list: os.admin.b2b.orders.list
          .use(requireAdmin)
          .use(requirePermission("orders.read"))
          .handler(({ context, input }) => listB2bOrders(context.rt, context.tenantCtx, input)),
        get: os.admin.b2b.orders.get
          .use(requireAdmin)
          .use(requirePermission("orders.read"))
          .handler(({ context, input }) => getB2bOrder(context.rt, context.tenantCtx, input)),
        cancel: os.admin.b2b.orders.cancel
          .use(requireAdmin)
          .use(requirePermission("orders.cancel"))
          .handler(({ context, input }) => cancelB2bOrders(context.rt, context.tenantCtx, input)),
        archive: os.admin.b2b.orders.archive
          .use(requireAdmin)
          .use(requirePermission("orders.write"))
          .handler(({ context, input }) => archiveB2bOrders(context.rt, context.tenantCtx, input)),
        delete: os.admin.b2b.orders.delete
          .use(requireAdmin)
          .use(requirePermission("orders.delete"))
          .handler(({ context, input }) => deleteB2bOrders(context.rt, context.tenantCtx, input)),
        message: os.admin.b2b.orders.message
          .use(requireAdmin)
          .use(requirePermission("orders.write"))
          .handler(({ context, input }) => postB2bMessage(context.rt, context.tenantCtx, input)),
        preview: os.admin.b2b.orders.preview
          .use(requireAdmin)
          .use(requirePermission("orders.write"))
          .handler(({ context, input }) => previewSalesOrder(context.rt, context.tenantCtx, input)),
        send: os.admin.b2b.orders.send
          .use(requireAdmin)
          .use(requirePermission("orders.write"))
          .handler(({ context, input }) => sendSalesOrder(context.rt, context.tenantCtx, input)),
        decline: os.admin.b2b.orders.decline
          .use(requireAdmin)
          .use(requirePermission("orders.write"))
          .handler(({ context, input }) => declineB2bOrder(context.rt, context.tenantCtx, input)),
        place: os.admin.b2b.orders.place
          .use(requireAdmin)
          .use(requirePermission("orders.write"))
          .handler(({ context, input }) => retryPlaceB2bOrder(context.rt, context.tenantCtx, input)),
        verifyPayment: os.admin.b2b.orders.verifyPayment
          .use(requireAdmin)
          .use(requirePermission("orders.write"))
          .handler(async ({ context, input }) => {
            await verifyB2bPayment(context.rt, context.tenantCtx, input);
            return { ok: true };
          }),
        recordPayment: os.admin.b2b.orders.recordPayment
          .use(requireAdmin)
          .use(requirePermission("orders.write"))
          .handler(async ({ context, input }) => {
            await recordB2bPayment(context.rt, context.tenantCtx, input);
            return { ok: true };
          }),
        decideClaim: os.admin.b2b.orders.decideClaim
          .use(requireAdmin)
          .use(requirePermission("orders.write"))
          .handler(async ({ context, input }) => {
            await decideB2bClaim(context.rt, context.tenantCtx, input);
            return { ok: true };
          }),
      },
    },

    // Blog (ADR-033)
    blog: {
      categories: {
        list: os.admin.blog.categories.list
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return listBlogCategories(context.rt, context.tenantCtx);
          }),
        create: os.admin.blog.categories.create
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return createBlogCategory(context.rt, context.tenantCtx, input);
          }),
        update: os.admin.blog.categories.update
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return (({ id, ...rest }) => updateBlogCategory(context.rt, context.tenantCtx, id, rest).then(() => ({ ok: true as const })))(input);
          }),
        reorder: os.admin.blog.categories.reorder
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return reorderBlogCategories(context.rt, context.tenantCtx, input.orderedIds).then(() => ({ ok: true as const }));
          }),
        delete: os.admin.blog.categories.delete
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return deleteBlogCategory(context.rt, context.tenantCtx, input.id, input.moveTo ?? null).then(() => ({ ok: true as const }));
          }),
      },
      posts: {
        list: os.admin.blog.posts.list
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return listBlogPosts(context.rt, context.tenantCtx, input ?? {});
          }),
        get: os.admin.blog.posts.get
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return getBlogPost(context.rt, context.tenantCtx, input.id).then((p) => { if (!p) throw new ORPCError("NOT_FOUND", { message: "Post not found" }); return p; });
          }),
        create: os.admin.blog.posts.create
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return createBlogPost(context.rt, context.tenantCtx, input as Parameters<typeof createBlogPost>[2]);
          }),
        update: os.admin.blog.posts.update
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return (({ id, ...rest }) => updateBlogPost(context.rt, context.tenantCtx, id, rest as Parameters<typeof updateBlogPost>[3]))(input);
          }),
        publish: os.admin.blog.posts.publish
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return publishBlogPost(context.rt, context.tenantCtx, input.id);
          }),
        schedule: os.admin.blog.posts.schedule
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return scheduleBlogPost(context.rt, context.tenantCtx, input.id, input.publishedAt);
          }),
        unpublish: os.admin.blog.posts.unpublish
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return unpublishBlogPost(context.rt, context.tenantCtx, input.id);
          }),
        duplicate: os.admin.blog.posts.duplicate
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return duplicateBlogPost(context.rt, context.tenantCtx, input.id);
          }),
        delete: os.admin.blog.posts.delete
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return deleteBlogPost(context.rt, context.tenantCtx, input.id).then(() => ({ ok: true as const }));
          }),
        previewLink: os.admin.blog.posts.previewLink
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return createBlogPreviewLink(context.rt, context.tenantCtx, input.id);
          }),
        previewHtml: os.admin.blog.posts.previewHtml
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return previewBlogHtml(context.rt, context.tenantCtx, input.contentHtml);
          }),
      },
      settings: {
        get: os.admin.blog.settings.get
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return getBlogSettings(context.rt, context.tenantCtx);
          }),
        update: os.admin.blog.settings.update
          .use(requireAdmin)
          .use(requirePermission("content.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return updateBlogSettings(context.rt, context.tenantCtx, input);
          }),
      },
    },

    // Pages
    pages: {
      list: os.admin.pages.list
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listPages(context.rt, context.tenantCtx);
        }),
      get: os.admin.pages.get
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getPage(context.rt, context.tenantCtx, input);
        }),
      versions: os.admin.pages.versions
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listPageVersions(context.rt, context.tenantCtx, input);
        }),
      version: os.admin.pages.version
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getPageVersion(context.rt, context.tenantCtx, input);
        }),
      blockData: os.admin.pages.blockData
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return previewPageRenderData(context.rt, context.tenantCtx, input);
        }),
      ensureTemplate: os.admin.pages.ensureTemplate
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return ensureThemeTemplatePage(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.pages.create
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createPage(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.pages.update
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updatePage(context.rt, context.tenantCtx, input);
        }),
      saveDraft: os.admin.pages.saveDraft
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return savePageDraft(context.rt, context.tenantCtx, input);
        }),
      publish: os.admin.pages.publish
        .use(requireAdmin)
        .use(requirePermission("theme.publish"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return publishPage(context.rt, context.tenantCtx, input);
        }),
      rollback: os.admin.pages.rollback
        .use(requireAdmin)
        .use(requirePermission("theme.publish"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return rollbackPage(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.pages.delete
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deletePage(context.rt, context.tenantCtx, input);
        }),
      unpublish: os.admin.pages.unpublish
        .use(requireAdmin)
        .use(requirePermission("theme.publish"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return unpublishPage(context.rt, context.tenantCtx, input);
        }),
      duplicate: os.admin.pages.duplicate
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return duplicatePage(context.rt, context.tenantCtx, input);
        }),
      activateHome: os.admin.pages.activateHome
        .use(requireAdmin)
        .use(requirePermission("theme.publish"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return activateHomePage(context.rt, context.tenantCtx, input);
        }),
    },

    // Menus
    menus: {
      list: os.admin.menus.list
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listMenus(context.rt, context.tenantCtx);
        }),
      get: os.admin.menus.get
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getMenu(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.menus.create
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createMenu(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.menus.update
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateMenu(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.menus.delete
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteMenu(context.rt, context.tenantCtx, input);
        }),
    },

    // --- M5 Orders Admin ---
    orders: {
      list: os.admin.orders.list
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAdminOrders(context.rt, context.tenantCtx, input);
        }),
      stats: os.admin.orders.stats
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminOrderStats(context.rt, context.tenantCtx);
        }),
      profit: os.admin.orders.profit
        .use(requireAdmin)
        .use(requirePermission("finance.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminOrderProfit(context.rt, context.tenantCtx, input);
        }),
      addAdjustment: os.admin.orders.addAdjustment
        .use(requireAdmin)
        .use(requirePermission("finance.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return addOrderAdjustment(context.rt, context.tenantCtx, input);
        }),
      removeAdjustment: os.admin.orders.removeAdjustment
        .use(requireAdmin)
        .use(requirePermission("finance.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return removeOrderAdjustment(context.rt, context.tenantCtx, input);
        }),
      get: os.admin.orders.get
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminOrderDetail(context.rt, context.tenantCtx, input);
        }),
      estimateDraft: os.admin.orders.estimateDraft
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return estimateAdminDraftOrder(context.rt, context.tenantCtx, input);
        }),
      createDraft: os.admin.orders.createDraft
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createAdminDraftOrder(context.rt, context.tenantCtx, input);
        }),
      addNote: os.admin.orders.addNote
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return addAdminOrderNote(context.rt, context.tenantCtx, input);
        }),
      cancel: os.admin.orders.cancel
        .use(requireAdmin)
        .use(requirePermission("orders.cancel"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return cancelAdminOrder(context.rt, context.tenantCtx, input);
        }),
      refund: os.admin.orders.refund
        .use(requireAdmin)
        .use(requirePermission("orders.refund"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return refundAdminOrder(context.rt, context.tenantCtx, input);
        }),
      createFulfillment: os.admin.orders.createFulfillment
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await createAdminFulfillment(context.rt, context.tenantCtx, input);
          } catch (err: unknown) {
            if (
              err instanceof FeatureDisabledError ||
              (typeof err === "object" && err !== null && (err as { statusCode?: number }).statusCode === 503) ||
              (err instanceof Error && /disabled/i.test(err.message))
            ) {
              throw new ORPCError("SERVICE_UNAVAILABLE", {
                message: err instanceof Error ? err.message : "Fulfillment is currently disabled for this store",
              });
            }
            throw err;
          }
        }),
      createInvoice: os.admin.orders.createInvoice
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createAdminOrderInvoice(context.rt, context.tenantCtx, input);
        }),
      confirm: os.admin.orders.confirm
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await confirmAdminOrder(context.rt, context.tenantCtx, input);
          } catch (err) {
            throw mapAuthError(err);
          }
        }),
      setChannel: os.admin.orders.setChannel
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await setAdminOrderChannel(context.rt, context.tenantCtx, input);
          } catch (err) {
            throw mapAuthError(err);
          }
        }),
      markPaid: os.admin.orders.markPaid
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await markAdminOrderPaid(context.rt, context.tenantCtx, input);
          } catch (err) {
            throw mapAuthError(err);
          }
        }),
      revertStatus: os.admin.orders.revertStatus
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await revertAdminOrderStatus(context.rt, context.tenantCtx, input);
          } catch (err) {
            throw mapAuthError(err);
          }
        }),
      advance: os.admin.orders.advance
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await advanceAdminOrder(context.rt, context.tenantCtx, input);
          } catch (err) {
            throw mapAuthError(err);
          }
        }),
      ship: os.admin.orders.ship
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await shipAdminOrderItems(context.rt, context.tenantCtx, input);
          } catch (err) {
            throw mapAuthError(err);
          }
        }),
      archive: os.admin.orders.archive
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return archiveOrders(context.rt, context.tenantCtx, input);
        }),
      unarchive: os.admin.orders.unarchive
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return unarchiveOrders(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.orders.delete
        .use(requireAdmin)
        .use(requirePermission("orders.delete"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteOrders(context.rt, context.tenantCtx, input);
        }),
    },

    preorders: {
      list: os.admin.preorders.list
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listPreorders(context.rt, context.tenantCtx, input);
        }),
      stats: os.admin.preorders.stats
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getPreorderStats(context.rt, context.tenantCtx);
        }),
      changeShipDate: os.admin.preorders.changeShipDate
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await changePreorderShipDate(context.rt, context.tenantCtx, input);
          } catch (err) {
            throw mapAuthError(err);
          }
        }),
      releaseNow: os.admin.preorders.releaseNow
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await releasePreorderNow(context.rt, context.tenantCtx, input);
          } catch (err) {
            throw mapAuthError(err);
          }
        }),
    },

    refunds: {
      approve: os.admin.refunds.approve
        .use(requireAdmin)
        .use(requirePermission("orders.refund"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await approveRefund(context.rt, context.tenantCtx, input);
        }),
      send: os.admin.refunds.send
        .use(requireAdmin)
        .use(requirePermission("orders.refund"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await sendPendingRefund(context.rt, context.tenantCtx, input);
        }),
      check: os.admin.refunds.check
        .use(requireAdmin)
        .use(requirePermission("orders.refund"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await checkRefundStatus(context.rt, context.tenantCtx, input);
        }),
      setReference: os.admin.refunds.setReference
        .use(requireAdmin)
        .use(requirePermission("orders.refund"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await updateRefundReference(context.rt, context.tenantCtx, input);
        }),
      addNote: os.admin.refunds.addNote
        .use(requireAdmin)
        .use(requirePermission("orders.refund"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await addRefundNote(context.rt, context.tenantCtx, input);
        }),
      resendEmail: os.admin.refunds.resendEmail
        .use(requireAdmin)
        .use(requirePermission("orders.refund"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await resendRefundEmail(context.rt, context.tenantCtx, input);
        }),
      summary: os.admin.refunds.summary
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(async ({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await getAdminRefundSummary(context.rt, context.tenantCtx);
        }),
      get: os.admin.refunds.get
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await getAdminRefund(context.rt, context.tenantCtx, input);
        }),
      markPaid: os.admin.refunds.markPaid
        .use(requireAdmin)
        .use(requirePermission("orders.refund"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await markRefundPaid(context.rt, context.tenantCtx, input);
        }),
      resolve: os.admin.refunds.resolve
        .use(requireAdmin)
        .use(requirePermission("orders.refund"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await resolveProcessingRefund(context.rt, context.tenantCtx, input);
        }),
      cancel: os.admin.refunds.cancel
        .use(requireAdmin)
        .use(requirePermission("orders.refund"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await cancelPendingRefund(context.rt, context.tenantCtx, input);
        }),
      list: os.admin.refunds.list
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await listAdminRefunds(context.rt, context.tenantCtx, input ?? {});
        }),
    },
    returns: {
      stats: os.admin.returns.stats
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminReturnStats(context.rt, context.tenantCtx);
        }),
      list: os.admin.returns.list
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await listAdminReturns(context.rt, context.tenantCtx, input ?? {});
        }),
      get: os.admin.returns.get
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return await getAdminReturnDetail(context.rt, context.tenantCtx, input);
        }),
      act: os.admin.returns.act
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await actOnReturn(context.rt, context.tenantCtx, input);
          } catch (err) {
            throw mapAuthError(err);
          }
        }),
      archive: os.admin.returns.archive
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await archiveAdminReturn(context.rt, context.tenantCtx, input);
          } catch (err) {
            throw mapAuthError(err);
          }
        }),
      restore: os.admin.returns.restore
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await restoreAdminReturn(context.rt, context.tenantCtx, input);
          } catch (err) {
            throw mapAuthError(err);
          }
        }),
      delete: os.admin.returns.delete
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          try {
            return await deleteAdminReturn(context.rt, context.tenantCtx, input);
          } catch (err) {
            throw mapAuthError(err);
          }
        }),
    },

    returnSettings: {
      get: os.admin.returnSettings.get
        .use(requireAdmin)
        .use(requirePermission("returns.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getReturnSettings(context.rt, context.tenantCtx);
        }),
      update: os.admin.returnSettings.update
        .use(requireAdmin)
        .use(requirePermission("returns.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateReturnSettings(context.rt, context.tenantCtx, input);
        }),
    },

    // --- M5 Customers Admin ---
    search: {
      // No permission middleware: the service runs only the types this member may read, and refuses when there are none.
      global: os.admin.search.global.use(requireAdmin).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        try {
          return await searchAdminRecords(context.rt, context.tenantCtx, input);
        } catch (err) {
          if (err instanceof RateLimitExceededError) throw new ORPCError("TOO_MANY_REQUESTS", { message: err.message, data: { retryAfter: err.retryAfter } });
          throw err;
        }
      }),
    },
    bookings: {
      classes: os.admin.bookings.classes
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listBookingClasses(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      saveClass: os.admin.bookings.saveClass
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return saveBookingClass(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      archiveClass: os.admin.bookings.archiveClass
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return archiveBookingClass(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      addSession: os.admin.bookings.addSession
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return addClassSession(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      sessions: os.admin.bookings.sessions
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listClassSessions(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      cancelSession: os.admin.bookings.cancelSession
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return cancelClassSession(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      list: os.admin.bookings.list
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listClassBookings(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      decideRefund: os.admin.bookings.decideRefund
        .use(requireAdmin)
        .use(requirePermission("orders.refund"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return decideBookingRefund(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    digital: {
      getSettings: os.admin.digital.getSettings
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getDigitalSettings(context.rt, context.tenantCtx);
        }),
      updateSettings: os.admin.digital.updateSettings
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateDigitalSettings(context.rt, context.tenantCtx, input);
        }),
      usage: os.admin.digital.usage
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getDigitalUsage(context.rt, context.tenantCtx);
        }),
      listAssets: os.admin.digital.listAssets
        .use(requireAdmin)
        .use(requirePermission("products.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listDigitalAssets(context.rt, context.tenantCtx, input.productId);
        }),
      setProductTerms: os.admin.digital.setProductTerms
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setProductDigitalTerms(context.rt, context.tenantCtx, input);
        }),
      requestUpload: os.admin.digital.requestUpload
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return requestDigitalUpload(context.rt, context.tenantCtx, input);
        }),
      finalizeUpload: os.admin.digital.finalizeUpload
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return finalizeDigitalUpload(context.rt, context.tenantCtx, input.assetId);
        }),
      createAsset: os.admin.digital.createAsset
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createDigitalAsset(context.rt, context.tenantCtx, input);
        }),
      updateAsset: os.admin.digital.updateAsset
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateDigitalAsset(context.rt, context.tenantCtx, input);
        }),
      deleteAsset: os.admin.digital.deleteAsset
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteDigitalAsset(context.rt, context.tenantCtx, input.id);
        }),
      addLicenseKeys: os.admin.digital.addLicenseKeys
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return addLicenseKeys(context.rt, context.tenantCtx, input);
        }),
      orderEntitlements: os.admin.digital.orderEntitlements
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listOrderEntitlements(context.rt, context.tenantCtx, input.orderId);
        }),
      downloadLog: os.admin.digital.downloadLog
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listDownloadLog(context.rt, context.tenantCtx, input.id);
        }),
      resend: os.admin.digital.resend
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return resendDigitalEmail(context.rt, context.tenantCtx, input.id);
        }),
      resetDownloads: os.admin.digital.resetDownloads
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return resetDownloads(context.rt, context.tenantCtx, input.id);
        }),
      extend: os.admin.digital.extend
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return extendAccess(context.rt, context.tenantCtx, input);
        }),
      revoke: os.admin.digital.revoke
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return revokeAccess(context.rt, context.tenantCtx, input);
        }),
      restore: os.admin.digital.restore
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return restoreAccess(context.rt, context.tenantCtx, input.id);
        }),
      notifyBuyers: os.admin.digital.notifyBuyers
        .use(requireAdmin)
        .use(requirePermission("products.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return notifyProductBuyers(context.rt, context.tenantCtx, input.productId);
        }),
    },
    wishlist: {
      getSettings: os.admin.wishlist.getSettings
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminWishlistSettings(context.rt, context.tenantCtx);
        }),
      updateSettings: os.admin.wishlist.updateSettings
        .use(requireAdmin)
        .use(requirePermission("settings.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateWishlistSettings(context.rt, context.tenantCtx, input);
        }),
      popular: os.admin.wishlist.popular
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getPopularWishlistProducts(context.rt, context.tenantCtx, input);
        }),
      customer: os.admin.wishlist.customer
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getCustomerWishlistView(context.rt, context.tenantCtx, input);
        }),
      customerCounts: os.admin.wishlist.customerCounts
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getCustomerWishlistCounts(context.rt, context.tenantCtx, input.ids);
        }),
    },
    customers: {
      list: os.admin.customers.list
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAdminCustomers(context.rt, context.tenantCtx, input);
        }),
      stats: os.admin.customers.stats
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminCustomerStats(context.rt, context.tenantCtx);
        }),
      tags: os.admin.customers.tags
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAdminCustomerTags(context.rt, context.tenantCtx);
        }),
      get: os.admin.customers.get
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminCustomerDetail(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.customers.create
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createAdminCustomer(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.customers.update
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateAdminCustomer(context.rt, context.tenantCtx, input);
        }),
      orders: os.admin.customers.orders
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAdminCustomerOrders(context.rt, context.tenantCtx, {
            customerId: input.id,
            status: input.status,
            limit: input.limit,
            offset: input.offset,
          });
        }),
      activity: os.admin.customers.activity
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminCustomerActivity(context.rt, context.tenantCtx, { customerId: input.id, limit: input.limit });
        }),
      consentSet: os.admin.customers.consentSet
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setAdminCustomerConsent(context.rt, context.tenantCtx, input);
        }),
      addresses: {
        add: os.admin.customers.addresses.add
          .use(requireAdmin)
          .use(requirePermission("customers.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return addAdminCustomerAddress(context.rt, context.tenantCtx, { customerId: input.id, address: input.address });
          }),
        update: os.admin.customers.addresses.update
          .use(requireAdmin)
          .use(requirePermission("customers.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return updateAdminCustomerAddress(context.rt, context.tenantCtx, { customerId: input.id, addressId: input.addressId, address: input.address });
          }),
        delete: os.admin.customers.addresses.delete
          .use(requireAdmin)
          .use(requirePermission("customers.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return deleteAdminCustomerAddress(context.rt, context.tenantCtx, { customerId: input.id, addressId: input.addressId });
          }),
      },
      notes: {
        list: os.admin.customers.notes.list
          .use(requireAdmin)
          .use(requirePermission("customers.read"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return listCustomerNotes(context.rt, context.tenantCtx, { customerId: input.id });
          }),
        add: os.admin.customers.notes.add
          .use(requireAdmin)
          .use(requirePermission("customers.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return addCustomerNote(context.rt, context.tenantCtx, { customerId: input.id, body: input.body });
          }),
        delete: os.admin.customers.notes.delete
          .use(requireAdmin)
          .use(requirePermission("customers.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return deleteCustomerNote(context.rt, context.tenantCtx, { id: input.noteId });
          }),
      },
      importPreview: os.admin.customers.importPreview
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return previewCustomerImport(context.rt, context.tenantCtx, input);
        }),
      importCommit: os.admin.customers.importCommit
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return commitCustomerImport(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.customers.delete
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteAdminCustomer(context.rt, context.tenantCtx, input);
        }),
      setStatus: os.admin.customers.setStatus
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setAdminCustomerStatus(context.rt, context.tenantCtx, input);
        }),
      setTags: os.admin.customers.setTags
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setAdminCustomerTags(context.rt, context.tenantCtx, input);
        }),
    },

    // --- Customers Segments (Phase 2) ---
    segments: {
      list: os.admin.segments.list
        .use(requireAdmin)
        .use(requirePermission("leads.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listSegments(context.rt, context.tenantCtx, input);
        }),
      get: os.admin.segments.get
        .use(requireAdmin)
        .use(requirePermission("leads.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getSegment(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.segments.create
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createSegment(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.segments.update
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateSegment(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.segments.delete
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteSegment(context.rt, context.tenantCtx, input);
        }),
      preview: os.admin.segments.preview
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return previewSegmentRules(context.rt, context.tenantCtx, input);
        }),
      members: {
        list: os.admin.segments.members.list
          .use(requireAdmin)
          .use(requirePermission("customers.read"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return listSegmentMembers(context.rt, context.tenantCtx, {
              segmentId: input.id,
              search: input.search,
              sort: input.sort,
              limit: input.limit,
              offset: input.offset,
            });
          }),
        add: os.admin.segments.members.add
          .use(requireAdmin)
          .use(requirePermission("customers.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return addCustomersToSegment(context.rt, context.tenantCtx, { segmentId: input.id, customerIds: input.customerIds, emails: input.emails });
          }),
        remove: os.admin.segments.members.remove
          .use(requireAdmin)
          .use(requirePermission("customers.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return removeCustomersFromSegment(context.rt, context.tenantCtx, { segmentId: input.id, customerIds: input.customerIds });
          }),
      },
      refreshCount: os.admin.segments.refreshCount
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return refreshSegmentCount(context.rt, context.tenantCtx, input);
        }),
      forCustomer: os.admin.segments.forCustomer
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getCustomerSegments(context.rt, context.tenantCtx, input);
        }),
      activity: os.admin.segments.activity
        .use(requireAdmin)
        .use(requirePermission("customers.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getSegmentActivity(context.rt, context.tenantCtx, { segmentId: input.id, limit: input.limit });
        }),
      presets: {
        create: os.admin.segments.presets.create
          .use(requireAdmin)
          .use(requirePermission("customers.write"))
          .handler(({ context }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return createPresetSegments(context.rt, context.tenantCtx);
          }),
      },
    },

    forms: {
      list: os.admin.forms.list
        .use(requireAdmin)
        .use(requirePermission("leads.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAdminFormSubmissions(context.rt, context.tenantCtx, input);
        }),
      setStatus: os.admin.forms.setStatus
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setAdminFormSubmissionStatus(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.forms.delete
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteAdminFormSubmissions(context.rt, context.tenantCtx, input);
        }),
    },
    savedForms: {
      list: os.admin.savedForms.list
        .use(requireAdmin)
        .use(requirePermission("leads.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listSavedForms(context.rt, context.tenantCtx);
        }),
      get: os.admin.savedForms.get
        .use(requireAdmin)
        .use(requirePermission("leads.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getSavedForm(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.savedForms.create
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createSavedForm(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.savedForms.update
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateSavedForm(context.rt, context.tenantCtx, input);
        }),
      duplicate: os.admin.savedForms.duplicate
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return duplicateSavedForm(context.rt, context.tenantCtx, input);
        }),
      setArchived: os.admin.savedForms.setArchived
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setSavedFormsArchived(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.savedForms.delete
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteSavedForms(context.rt, context.tenantCtx, input);
        }),
    },
    leads: {
      list: os.admin.leads.list
        .use(requireAdmin)
        .use(requirePermission("leads.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAdminLeads(context.rt, context.tenantCtx, input);
        }),
      unsubscribe: os.admin.leads.unsubscribe
        .use(requireAdmin)
        .use(requirePermission("customers.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return unsubscribeAdminLead(context.rt, context.tenantCtx, input);
        }),
    },

    // --- M5 Discounts Admin ---
    discounts: {
      list: os.admin.discounts.list
        .use(requireAdmin)
        .use(requirePermission("discounts.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAdminDiscounts(context.rt, context.tenantCtx, input);
        }),
      create: os.admin.discounts.create
        .use(requireAdmin)
        .use(requirePermission("discounts.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createAdminDiscount(context.rt, context.tenantCtx, input);
        }),
      get: os.admin.discounts.get
        .use(requireAdmin)
        .use(requirePermission("discounts.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminDiscount(context.rt, context.tenantCtx, input);
        }),
      update: os.admin.discounts.update
        .use(requireAdmin)
        .use(requirePermission("discounts.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateAdminDiscount(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.discounts.delete
        .use(requireAdmin)
        .use(requirePermission("discounts.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteAdminDiscount(context.rt, context.tenantCtx, input);
        }),
      stats: os.admin.discounts.stats
        .use(requireAdmin)
        .use(requirePermission("discounts.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminDiscountStats(context.rt, context.tenantCtx, input);
        }),
      codes: {
        generate: os.admin.discounts.codes.generate
          .use(requireAdmin)
          .use(requirePermission("discounts.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return generateDiscountCodes(context.rt, context.tenantCtx, input);
          }),
        list: os.admin.discounts.codes.list
          .use(requireAdmin)
          .use(requirePermission("discounts.read"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return listDiscountCodes(context.rt, context.tenantCtx, input);
          }),
      },
    },
    shipping: {
      get: os.admin.shipping.get
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminShippingSettings(context.rt, context.tenantCtx);
        }),
      update: os.admin.shipping.update
        .use(requireAdmin)
        .use(requirePermission("shipping.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateAdminShippingSettings(context.rt, context.tenantCtx, input);
        }),
      saveZones: os.admin.shipping.saveZones
        .use(requireAdmin)
        .use(requirePermission("shipping.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return saveAdminShippingZones(context.rt, context.tenantCtx, input);
        }),
      preview: os.admin.shipping.preview
        .use(requireAdmin)
        .use(requirePermission("shipping.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return previewShippingRate(context.rt, context.tenantCtx, input);
        }),
    },
    storefront: {
      getStatus: os.admin.storefront.getStatus
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getStoreStatus(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      updateStatus: os.admin.storefront.updateStatus
        .use(requireAdmin)
        .use(requirePermission("storefront.manage"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const { launchAt, ...rest } = input;
          try {
            await updateStoreStatus(context.rt, context.tenantCtx, {
              ...rest,
              ...(launchAt !== undefined ? { launchAt: launchAt ? new Date(launchAt) : null } : {}),
            });
          } catch (e) {
            throw mapAuthError(e);
          }
          return getStoreStatusInternal(context.rt, context.tenantCtx.tenantId);
        }),
      scheduleMaintenance: os.admin.storefront.scheduleMaintenance
        .use(requireAdmin)
        .use(requirePermission("storefront.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          if (!context.tenantCtx.roles.includes("store_owner")) {
            throw new ORPCError("FORBIDDEN", { message: "Only store owners can schedule maintenance" });
          }
          return scheduleMaintenance(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      cancelScheduledMaintenance: os.admin.storefront.cancelScheduledMaintenance
        .use(requireAdmin)
        .use(requirePermission("storefront.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          if (!context.tenantCtx.roles.includes("store_owner")) {
            throw new ORPCError("FORBIDDEN", { message: "Only store owners can manage maintenance mode" });
          }
          return cancelScheduledMaintenance(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      endMaintenance: os.admin.storefront.endMaintenance
        .use(requireAdmin)
        .use(requirePermission("storefront.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          if (!context.tenantCtx.roles.includes("store_owner")) {
            throw new ORPCError("FORBIDDEN", { message: "Only store owners can manage maintenance mode" });
          }
          return endMaintenance(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      listTransitions: os.admin.storefront.listTransitions
        .use(requireAdmin)
        .use(requirePermission("storefront.manage"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listStoreStatusTransitions(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    settingsUpdate: {
      get: os.admin.settingsUpdate.get
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getSettingsUpdate(context.rt, context.tenantCtx);
        }),
      apply: os.admin.settingsUpdate.apply
        .use(requireAdmin)
        .use(requirePermission("settings.manage"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return applySettingsUpdate(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    seo: {
      health: os.admin.seo.health
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getSeoHealth(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      links: os.admin.seo.links
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getLinkHealth(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    redirects: {
      list: os.admin.redirects.list
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listRedirects(context.rt, context.tenantCtx, input ?? {}).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      create: os.admin.redirects.create
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return createRedirect(context.rt, context.tenantCtx, input).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      update: os.admin.redirects.update
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const { id, ...rest } = input;
          return updateRedirect(context.rt, context.tenantCtx, id, rest).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      delete: os.admin.redirects.delete
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteRedirect(context.rt, context.tenantCtx, input.id).catch((e) => {
            throw mapAuthError(e);
          });
        }),
      import: os.admin.redirects.import
        .use(requireAdmin)
        .use(requirePermission("content.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return importRedirects(context.rt, context.tenantCtx, input.rows).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    storageUsage: {
      get: os.admin.storageUsage.get
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getStorageUsage(context.rt, context.tenantCtx).catch((e) => {
            throw mapAuthError(e);
          });
        }),
    },
    onboarding: {
      get: os.admin.onboarding.get
        .use(requireAdmin)
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getOnboardingProgress(context.rt, context.tenantCtx);
        }),
      dismiss: os.admin.onboarding.dismiss
        .use(requireAdmin)
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return dismissOnboardingProgress(context.rt, context.tenantCtx);
        }),
    },
    billing: {
      getSubscription: os.admin.billing.getSubscription
        .use(requireAdmin)
        .use(requirePermission("billing.read"))
        .handler(async ({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const data = await getTenantSubscription(context.rt, context.tenantCtx.tenantId);
          return {
            subscription: data.subscription
              ? {
                  id: data.subscription.id,
                  status: data.subscription.status,
                  interval: data.subscription.interval,
                  currentPeriodStart: data.subscription.currentPeriodStart?.toISOString() ?? null,
                  currentPeriodEnd: data.subscription.currentPeriodEnd?.toISOString() ?? null,
                }
              : null,
            plan: data.plan
              ? {
                  id: data.plan.id,
                  code: data.plan.code,
                  name: data.plan.name,
                  priceMonthlyPaise: data.plan.priceMonthlyPaise,
                  priceYearlyPaise: data.plan.priceYearlyPaise,
                  currency: data.plan.currency,
                }
              : null,
            invoices: data.invoices.map((inv) => ({
              id: inv.id,
              number: inv.number,
              amountPaise: inv.amountPaise,
              taxPaise: inv.taxPaise,
              status: inv.status,
              issuedAt: inv.issuedAt.toISOString(),
              paidAt: inv.paidAt?.toISOString() ?? null,
            })),
            isTrial: data.isTrial,
            daysLeftInTrial: data.daysLeftInTrial,
          };
        }),
    },
    storeClosure: {
      // Any member of the store may see that it is closed; the service shows owed amounts to the owner only.
      get: os.admin.storeClosure.get.use(requireAdmin).handler(async ({ context }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return getStoreClosure(context.rt, context.tenantCtx).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      close: os.admin.storeClosure.close.use(requireAdmin).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return closeStore(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      reactivate: os.admin.storeClosure.reactivate.use(requireAdmin).handler(async ({ context }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return reactivateStore(context.rt, context.tenantCtx).catch((e) => {
          throw mapAuthError(e);
        });
      }),
    },
    marketplace: {
      selling: os.admin.marketplace.selling.use(requireAdmin).use(requirePermission("products.read")).handler(async ({ context }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return getSelling(context.rt, context.tenantCtx).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      saveProfile: os.admin.marketplace.saveProfile.use(requireAdmin).use(requirePermission("settings.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return saveSellerProfile(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      publish: os.admin.marketplace.publish.use(requireAdmin).use(requirePermission("products.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return publishListing(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      unpublish: os.admin.marketplace.unpublish.use(requireAdmin).use(requirePermission("products.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return unpublishListing(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      sync: os.admin.marketplace.sync.use(requireAdmin).use(requirePermission("products.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return syncListing(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      decide: os.admin.marketplace.decide.use(requireAdmin).use(requirePermission("customers.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return decideRequest(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      search: os.admin.marketplace.search.use(requireAdmin).use(requirePermission("products.read")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return searchMarketplace(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      seller: os.admin.marketplace.seller.use(requireAdmin).use(requirePermission("products.read")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return getSellerProfile(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      join: os.admin.marketplace.join.use(requireAdmin).use(requirePermission("products.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        // The buyer account in the seller's store is for the person signed in, never an address the browser sends.
        const user = context.session?.user;
        if (!user?.email) throw mapAuthError(new Error("Precondition: Sign in as a store user to join a seller"));
        return joinSeller(context.rt, context.tenantCtx, { ...input, contact: { email: user.email, name: "" } }).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      addToStore: os.admin.marketplace.addToStore.use(requireAdmin).use(requirePermission("products.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return addToStore(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      purchases: os.admin.marketplace.purchases.use(requireAdmin).use(requirePermission("products.read")).handler(async ({ context }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return listPurchases(context.rt, context.tenantCtx).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      receive: os.admin.marketplace.receive.use(requireAdmin).use(requirePermission("inventory.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return receiveStock(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      review: os.admin.marketplace.review.use(requireAdmin).use(requirePermission("products.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return createReview(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      reply: os.admin.marketplace.reply.use(requireAdmin).use(requirePermission("customers.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return replyToReview(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      label: os.admin.marketplace.label.use(requireAdmin).use(requirePermission("products.read")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return getLabelJob(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      labelUpload: os.admin.marketplace.labelUpload.use(requireAdmin).use(requirePermission("products.read")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return requestLabelUpload(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      labelSubmit: os.admin.marketplace.labelSubmit.use(requireAdmin).use(requirePermission("products.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return submitLabel(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      labelProof: os.admin.marketplace.labelProof.use(requireAdmin).use(requirePermission("orders.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return sendProof(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      labelDecide: os.admin.marketplace.labelDecide.use(requireAdmin).use(requirePermission("products.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return decideProof(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      labelProduction: os.admin.marketplace.labelProduction.use(requireAdmin).use(requirePermission("orders.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return setProduction(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      labelFile: os.admin.marketplace.labelFile.use(requireAdmin).use(requirePermission("products.read")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return getLabelFileUrl(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      dropship: os.admin.marketplace.dropship.use(requireAdmin).use(requirePermission("products.read")).handler(async ({ context }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return getDropshipOverview(context.rt, context.tenantCtx).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      holdStock: os.admin.marketplace.holdStock.use(requireAdmin).use(requirePermission("orders.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return holdStock(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      setStorage: os.admin.marketplace.setStorage.use(requireAdmin).use(requirePermission("products.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return setStorage(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      deposit: os.admin.marketplace.deposit.use(requireAdmin).use(requirePermission("products.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return addDeposit(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      decideDeposit: os.admin.marketplace.decideDeposit.use(requireAdmin).use(requirePermission("orders.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return decideDeposit(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      refundDeposit: os.admin.marketplace.refundDeposit.use(requireAdmin).use(requirePermission("orders.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return refundBalance(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      releaseStock: os.admin.marketplace.releaseStock.use(requireAdmin).use(requirePermission("inventory.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return releaseStock(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      restockReturn: os.admin.marketplace.restockReturn.use(requireAdmin).use(requirePermission("inventory.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return restockReturn(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      orderSplit: os.admin.marketplace.orderSplit.use(requireAdmin).use(requirePermission("orders.read")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return getOrderSplit(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      sendRefunded: os.admin.marketplace.sendRefunded.use(requireAdmin).use(requirePermission("orders.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return sendRefundedOrder(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      sendNow: os.admin.marketplace.sendNow.use(requireAdmin).use(requirePermission("orders.write")).handler(async ({ context }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return sendNow(context.rt, context.tenantCtx).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      shipParcel: os.admin.marketplace.shipParcel.use(requireAdmin).use(requirePermission("orders.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return shipDispatch(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      finishParcel: os.admin.marketplace.finishParcel.use(requireAdmin).use(requirePermission("orders.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return finishDispatch(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      leave: os.admin.marketplace.leave.use(requireAdmin).use(requirePermission("products.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return leaveSeller(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      mySellers: os.admin.marketplace.mySellers.use(requireAdmin).use(requirePermission("products.read")).handler(async ({ context }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return listMySellers(context.rt, context.tenantCtx).catch((e) => {
          throw mapAuthError(e);
        });
      }),
    },
    compliance: {
      get: os.admin.compliance.get.use(requireAdmin).use(requirePermission("settings.read")).handler(async ({ context }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return getCompliance(context.rt, context.tenantCtx).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      setSellsFood: os.admin.compliance.setSellsFood.use(requireAdmin).use(requirePermission("settings.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return setSellsFood(context.rt, context.tenantCtx, input.sellsFood).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      requestUpload: os.admin.compliance.requestUpload.use(requireAdmin).use(requirePermission("settings.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return requestCertificateUpload(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      submit: os.admin.compliance.submit.use(requireAdmin).use(requirePermission("settings.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return submitCompliance(context.rt, context.tenantCtx, input).catch((e) => {
          throw mapAuthError(e);
        });
      }),
      certificateUrl: os.admin.compliance.certificateUrl.use(requireAdmin).use(requirePermission("settings.write")).handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        return getOwnCertificateUrl(context.rt, context.tenantCtx, input.kind).catch((e) => {
          throw mapAuthError(e);
        });
      }),
    },
    planAndBilling: {
      get: os.admin.planAndBilling.get
        .use(requireAdmin)
        .use(requirePermission("billing.read"))
        .handler(async ({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getPlanAndBilling(context.rt, context.tenantCtx).catch((e) => {
            // Shown to the store owner on their own billing page: a short reason instead of a generic failure.
            console.error("[billing] could not load plan and billing", e);
            throw billingError(e);
          });
        }),
      availablePlans: os.admin.planAndBilling.availablePlans
        .use(requireAdmin)
        .use(requirePermission("billing.read"))
        .handler(async ({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAvailablePlans(context.rt, context.tenantCtx);
        }),
      compare: os.admin.planAndBilling.compare
        .use(requireAdmin)
        .use(requirePermission("billing.read"))
        .handler(async ({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getPlanCompare(context.rt, context.tenantCtx);
        }),
      subscribe: os.admin.planAndBilling.subscribe
        .use(requireAdmin)
        .use(requirePermission("billing.read"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return subscribeToPlan(context.rt, context.tenantCtx, input).catch((e) => {
            throw billingError(e);
          });
        }),
      redeemPromo: os.admin.planAndBilling.redeemPromo
        .use(requireAdmin)
        .use(requirePermission("billing.read"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return redeemPlanPromo(context.rt, context.tenantCtx, input).catch((e) => {
            throw billingError(e);
          });
        }),
      cancelSubscription: os.admin.planAndBilling.cancelSubscription
        .use(requireAdmin)
        .use(requirePermission("billing.read"))
        .handler(async ({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return cancelPlanSubscription(context.rt, context.tenantCtx).catch((e) => {
            throw billingError(e);
          });
        }),
      requestChange: os.admin.planAndBilling.requestChange
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return requestPlanChange(context.rt, context.tenantCtx, input);
        }),
      cancelRequest: os.admin.planAndBilling.cancelRequest
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return cancelPlanChangeRequest(context.rt, context.tenantCtx, input);
        }),
    },
    domains: {
      list: os.admin.domains.list
        .use(requireAdmin)
        .use(requirePermission("settings.read"))
        .handler(async ({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const rows = await listTenantDomains(context.rt, context.tenantCtx);
          const targets = await getRoutingTargets();
          return rows.map((r) => ({
            id: r.id,
            hostname: r.hostname,
            type: r.type,
            isPrimary: r.isPrimary,
            status: r.status,
            sslStatus: r.sslStatus,
            prevalidateTxt: r.prevalidateTxt,
            verification: r.verification ?? null,
            routing: toRoutingView(r, targets),
            createdAt: r.createdAt.toISOString(),
          }));
        }),
      add: os.admin.domains.add
        .use(requireAdmin)
        .use(requirePermission("domains.manage"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const created = await addCustomDomain(context.rt, context.tenantCtx, {
            hostname: input.hostname,
            ...(input.prevalidateTxt !== undefined ? { prevalidateTxt: input.prevalidateTxt } : {}),
          });
          const targets = await getRoutingTargets();
          return {
            id: created.id,
            hostname: created.hostname,
            type: created.type,
            isPrimary: created.isPrimary,
            status: created.status,
            sslStatus: created.sslStatus,
            prevalidateTxt: created.prevalidateTxt,
            verification: created.verification ?? null,
            routing: toRoutingView(created, targets),
            createdAt: created.createdAt.toISOString(),
          };
        }),
      verify: os.admin.domains.verify
        .use(requireAdmin)
        .use(requirePermission("domains.manage"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const updated = await verifyCustomDomain(context.rt, context.tenantCtx, input.id);
          return {
            id: updated.id,
            hostname: updated.hostname,
            status: updated.status,
            sslStatus: updated.sslStatus,
            routing: toRoutingView(updated, await getRoutingTargets()),
          };
        }),
      setPrimary: os.admin.domains.setPrimary
        .use(requireAdmin)
        .use(requirePermission("domains.manage"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return setPrimaryDomain(context.rt, context.tenantCtx, input.id);
        }),
      remove: os.admin.domains.remove
        .use(requireAdmin)
        .use(requirePermission("domains.manage"))
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return removeCustomDomain(context.rt, context.tenantCtx, input.id);
        }),
    },
    quotes: {
      stats: os.admin.quotes.stats
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminQuoteStats(context.rt, context.tenantCtx);
        }),
      list: os.admin.quotes.list
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAdminQuotes(context.rt, context.tenantCtx, input);
        }),
      get: os.admin.quotes.get
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminQuoteDetail(context.rt, context.tenantCtx, input);
        }),
      updateNote: os.admin.quotes.updateNote
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateAdminQuoteNote(context.rt, context.tenantCtx, input);
        }),
      markLost: os.admin.quotes.markLost
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return markAdminQuoteLost(context.rt, context.tenantCtx, input);
        }),
      reopen: os.admin.quotes.reopen
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return reopenAdminQuote(context.rt, context.tenantCtx, input);
        }),
      delete: os.admin.quotes.delete
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return deleteAdminQuote(context.rt, context.tenantCtx, input);
        }),
      linkOrder: os.admin.quotes.linkOrder
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return linkOrderToQuote(context.rt, context.tenantCtx, input);
        }),
    },
    abandonedCheckouts: {
      stats: os.admin.abandonedCheckouts.stats
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAdminAbandonedCheckoutStats(context.rt, context.tenantCtx, input);
        }),
      list: os.admin.abandonedCheckouts.list
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAdminAbandonedCheckouts(context.rt, context.tenantCtx, input);
        }),
      recoveryLink: os.admin.abandonedCheckouts.recoveryLink
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAbandonedRecoveryLink(context.rt, context.tenantCtx, input);
        }),
      messages: os.admin.abandonedCheckouts.messages
        .use(requireAdmin)
        .use(requirePermission("orders.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return listAbandonedRecoveryMessages(context.rt, context.tenantCtx, input);
        }),
      sendMessage: os.admin.abandonedCheckouts.sendMessage
        .use(requireAdmin)
        .use(requirePermission("orders.write"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return sendAbandonedRecoveryMessage(context.rt, context.tenantCtx, input);
        }),
    },
    analytics: {
      overview: os.admin.analytics.overview
        .use(requireAdmin)
        .use(requirePermission("analytics.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAnalyticsOverview(context.rt, context.tenantCtx, input);
        }),
      report: os.admin.analytics.report
        .use(requireAdmin)
        .use(requirePermission("analytics.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getAnalyticsReport(context.rt, context.tenantCtx, input);
        }),
    },
    finance: {
      overview: os.admin.finance.overview
        .use(requireAdmin)
        .use(requirePermission("finance.read"))
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getFinanceOverview(context.rt._db, context.tenantCtx, input);
        }),
      currencies: os.admin.finance.currencies
        .use(requireAdmin)
        .use(requirePermission("finance.read"))
        .handler(async ({ context }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const currs = await getDistinctCurrencies(context.rt._db, context.tenantCtx);
          return { currencies: currs };
        }),
      ledger: {
        list: os.admin.finance.ledger.list
          .use(requireAdmin)
          .use(requirePermission("finance.read"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return listLedgerEntriesForAdmin(context.rt._db, context.tenantCtx, {
              ...input,
              from: input?.from ? new Date(input.from) : undefined,
              to: input?.to ? new Date(input.to) : undefined,
            });
          }),
        trialBalance: os.admin.finance.ledger.trialBalance
          .use(requireAdmin)
          .use(requirePermission("finance.read"))
          .handler(async ({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            const res = await getTrialBalanceForAdmin(context.rt._db, context.tenantCtx, {
              from: input?.from ? new Date(input.from) : undefined,
              to: input?.to ? new Date(input.to) : undefined,
            });
            return {
              balanced: res.balanced,
              totalDebitPaise: res.accounts.reduce((sum, a) => sum + a.debitSum, 0),
              totalCreditPaise: res.accounts.reduce((sum, a) => sum + a.creditSum, 0),
              rows: res.accounts.map((a) => ({
                account: a.account,
                label: a.account.replace(/_/g, " "),
                accountType: "asset",
                totalDebitPaise: a.debitSum,
                totalCreditPaise: a.creditSum,
                balancePaise: a.balance,
              })),
            };
          }),
      },
      adjustments: {
        list: os.admin.finance.adjustments.list
          .use(requireAdmin)
          .use(requirePermission("finance.read"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return listAdjustments(context.rt._db, context.tenantCtx, input);
          }),
        create: os.admin.finance.adjustments.create
          .use(requireAdmin)
          .use(requirePermission("finance.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return createAdjustment(context.rt._db, context.tenantCtx, input);
          }),
      },
      expenses: {
        list: os.admin.finance.expenses.list
          .use(requireAdmin)
          .use(requirePermission("finance.read"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return listExpenses(context.rt._db, context.tenantCtx, input);
          }),
        create: os.admin.finance.expenses.create
          .use(requireAdmin)
          .use(requirePermission("finance.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return createExpense(context.rt._db, context.tenantCtx, input);
          }),
        update: os.admin.finance.expenses.update
          .use(requireAdmin)
          .use(requirePermission("finance.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return updateExpense(context.rt._db, context.tenantCtx, input);
          }),
        delete: os.admin.finance.expenses.delete
          .use(requireAdmin)
          .use(requirePermission("finance.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return deleteExpense(context.rt._db, context.tenantCtx, input.id);
          }),
        settle: os.admin.finance.expenses.settle
          .use(requireAdmin)
          .use(requirePermission("finance.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return settleExpense(context.rt._db, context.tenantCtx, input);
          }),
        unsettle: os.admin.finance.expenses.unsettle
          .use(requireAdmin)
          .use(requirePermission("finance.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return unsettleExpense(context.rt._db, context.tenantCtx, input.id);
          }),
        receiptPresign: os.admin.finance.expenses.receiptPresign
          .use(requireAdmin)
          .use(requirePermission("finance.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return createPresignedExpenseReceiptUpload(context.tenantCtx, input);
          }),
        receiptUrl: os.admin.finance.expenses.receiptUrl
          .use(requireAdmin)
          .use(requirePermission("finance.read"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return getExpenseReceiptUrl(context.rt._db, context.tenantCtx, { expenseId: input.id });
          }),
        receiptFinalize: os.admin.finance.expenses.receiptFinalize
          .use(requireAdmin)
          .use(requirePermission("finance.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return finalizeExpenseReceipt(context.rt._db, context.tenantCtx, input);
          }),
      },
      periods: {
        list: os.admin.finance.periods.list
          .use(requireAdmin)
          .use(requirePermission("finance.read"))
          .handler(({ context }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return listFiscalPeriods(context.rt._db, context.tenantCtx);
          }),
        close: os.admin.finance.periods.close
          .use(requireAdmin)
          .use(requirePermission("finance.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return closeFiscalPeriod(context.rt._db, context.tenantCtx, input);
          }),
        reopen: os.admin.finance.periods.reopen
          .use(requireAdmin)
          .use(requirePermission("finance.write"))
          .handler(({ context, input }) => {
            if (!context.tenantCtx) throw new Error("Missing tenant context");
            return reopenFiscalPeriod(context.rt._db, context.tenantCtx, input);
          }),
      },
    },
  },
  storefront: {
    search: os.storefront.search
      .use(requireStorefront)
      .handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        const res = await searchStorefrontProducts(context.rt, context.tenantCtx, input.query, {
          page: input.page,
          limit: input.limit,
        });
        return {
          total: res.total,
          items: res.items.map((item) => ({
            id: item.id,
            title: item.title,
            slug: item.slug,
            priceMin: item.priceMin,
            priceMax: item.priceMax,
            compareAtPriceMin: item.compareAtPriceMin ?? null,
            compareAtPriceMax: item.compareAtPriceMax ?? null,
            hasVariants: item.priceMin !== item.priceMax,
            primaryMedia: item.primaryImage
              ? {
                  id: item.primaryImage.mediaId,
                  storageKey: item.primaryImage.mediaId,
                  cfImageId: null,
                  alt: item.primaryImage.alt ?? null,
                  width: null,
                  height: null,
                }
              : null,
          })),
        };
      }),
    searchSuggestions: os.storefront.searchSuggestions
      .use(requireStorefront)
      .handler(async ({ context, input }) => {
        if (!context.tenantCtx) throw new Error("Missing tenant context");
        const items = await getSearchSuggestions(context.rt, context.tenantCtx, input.query, input.limit);
        return {
          suggestions: items.map((s) => ({
            id: s.slug,
            title: s.title,
            slug: s.slug,
          })),
        };
      }),
    cart: {
      get: os.storefront.cart.get
        .use(requireStorefront)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getOrCreateCart(context.rt, context.tenantCtx, input.token);
        }),
      addItem: os.storefront.cart.addItem
        .use(requireStorefront)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return addToCart(context.rt, context.tenantCtx, {
            token: input.token ?? "",
            variantId: input.variantId,
            quantity: input.quantity,
            properties: input.properties,
          });
        }),
      updateItem: os.storefront.cart.updateItem
        .use(requireStorefront)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return updateCartItemQuantity(context.rt, context.tenantCtx, input);
        }),
      removeItem: os.storefront.cart.removeItem
        .use(requireStorefront)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return removeCartItem(context.rt, context.tenantCtx, input);
        }),
      clear: os.storefront.cart.clear
        .use(requireStorefront)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return clearCart(context.rt, context.tenantCtx, input.token);
        }),
      estimateShipping: os.storefront.cart.estimateShipping
        .use(requireStorefront)
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const estimate = await estimateCartShipping(context.rt, context.tenantCtx, input);
          return {
            serviceable: estimate.serviceable,
            pincode: estimate.pincode,
            rates: estimate.rates.map((r) => ({
              id: r.id,
              name: r.title,
              amountPaise: r.amount,
              estimatedDays: r.estimatedDays,
            })),
          };
        }),
    },
    newsletter: {
      subscribe: os.storefront.newsletter.subscribe
        .use(requireStorefront)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return subscribeNewsletter(context.rt, context.tenantCtx, input);
        }),
    },
    status: {
      verifyPassword: os.storefront.status.verifyPassword
        .use(requireStorefront)
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return verifyStorefrontPassword(context.rt, context.tenantCtx, input.password);
        }),
    },
    quotes: {
      submit: os.storefront.quotes.submit
        .use(requireStorefront)
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const ip = clientIp(context.headers ?? new Headers());
          return submitQuoteRequest(context.rt, context.tenantCtx, {
            ...input,
            ip,
          });
        }),
    },

    reviews: {
      list: os.storefront.reviews.list
        .use(requireStorefront)
        .handler(({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          return getStorefrontReviews(context.rt, context.tenantCtx.tenantId, input);
        }),
      submit: os.storefront.reviews.submit
        .use(requireStorefront)
        .handler(async ({ context, input }) => {
          if (!context.tenantCtx) throw new Error("Missing tenant context");
          const customerId = context.session?.type === "customer" ? context.session.user.id : undefined;
          const ip = clientIp(context.headers ?? new Headers());
          return submitProductReview(context.rt, context.tenantCtx.tenantId, { ...input, ip }, customerId);
        }),
    },
  },
});

const logError = (error: unknown) => server().log.error({ err: error }, "store api error");
const rpc = new RPCHandler(storeRouter, { interceptors: [onError(logError)] });
const openapi = new OpenAPIHandler(storeRouter, { interceptors: [onError(logError)] });

type Env = { Variables: { requestId: string; log: Logger } };

export const api = new Hono<Env>().basePath("/api");

api.use("*", async (c, next) => {
  const requestId = resolveRequestId(c.req.header("x-request-id"));
  c.set("requestId", requestId);
  c.set("log", requestLogger(server().log, requestId));
  await next();
  c.header("x-request-id", requestId);
});

/**
 * Credentialed cross-origin access for the admin SPA only. The allowed origins come from config
 * (BETTER_AUTH_URL / ADMIN_ORIGINS); anything else gets no CORS headers, so browsers block it.
 */
api.use(
  "*",
  cors({
    origin: (origin) => (allowedApiOrigins().includes(origin) ? origin : null),
    credentials: true,
    allowHeaders: ["content-type", "x-store-id", "x-request-id", "x-support-token"],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    exposeHeaders: ["x-request-id", "retry-after", "content-disposition"],
    maxAge: 600,
  }),
);

/** CSRF defence in depth: a state-changing request that carries a staff cookie must come from an allowed origin. */
api.use("*", async (c, next) => {
  if (
    isForbiddenStaffOrigin({
      method: c.req.method,
      path: c.req.path,
      cookie: c.req.header("cookie"),
      origin: c.req.header("origin"),
      allowedOrigins: allowedApiOrigins(),
    })
  ) {
    return c.json({ error: "Origin not allowed" }, 403);
  }
  await next();
});

/** Staff authentication (Better Auth): sign-in, sign-out, get-session. Public sign-up is disabled. */
/** Public, secret-free Google sign-in config for the admin login and signup pages. */
api.get("/public/google-signin", async (c) => {
  const cfg = await getPublicGoogleSignin(server().rt._db.db);
  return c.json(cfg, 200, { "cache-control": "no-store" });
});

/** The same config under /saas so the signup page (marketing host only) never goes through the storefront host check. */
api.get("/saas/google-signin", async (c) => {
  const cfg = await getPublicGoogleSignin(server().rt._db.db);
  return c.json(cfg, 200, { "cache-control": "no-store" });
});

/** Whether the admin sign-in page should offer the e-mailed code. */
api.get("/public/email-code", async (c) => c.json({ enabled: await isPlatformEmailReady(server().rt._db.db) }, 200, { "cache-control": "no-store" }));

/** Public content for the panel beside the admin sign-in form (text, colours, picture). */
api.get("/public/login-panel", async (c) => {
  const panel = await getPublicLoginPanel(server().rt._db.db);
  return c.json(panel, 200, { "cache-control": "public, max-age=60" });
});

/** AI access (ADR-050): OAuth endpoints and the MCP endpoint. Bearer tokens only; never reads cookies. */
api.get("/oauth/authorize", (c) => handleAuthorize(c.req.raw));
api.post("/oauth/register", (c) => handleRegister(c.req.raw));
api.post("/oauth/token", (c) => handleToken(c.req.raw));
api.post("/oauth/revoke", (c) => handleRevoke(c.req.raw));
api.all("/mcp", (c) => handleMcp(c.req.raw));

api.all("/auth/*", async (c) => {
  await ensureStaffAuthFresh();
  const cfg = getStaffAuth();
  if (!cfg) {
    return c.json({ error: "Admin sign-in is not configured on this server (BETTER_AUTH_URL / BETTER_AUTH_SECRET)." }, 503);
  }
  const req = await withClientIp(c.req.raw, clientIp(c.req.raw.headers));
  const path = new URL(req.url).pathname;

  if (req.method === "POST" && path.endsWith("/request-password-reset")) {
    const db = server().rt._db.db;
    const ip = clientIp(req.headers);
    try {
      await checkPasswordResetRateLimit(db, { ip });
    } catch (err) {
      if (err instanceof RateLimitExceededError) {
        return c.json({ error: err.message }, 429, { "retry-after": String(err.retryAfter) });
      }
      throw err;
    }
  }

  if (req.method === "POST" && path.endsWith("/reset-password")) {
    const db = server().rt._db.db;
    const ip = clientIp(req.headers);
    try {
      await checkResetPasswordConfirmRateLimit(db, { ip });
    } catch (err) {
      if (err instanceof RateLimitExceededError) {
        return c.json({ error: err.message }, 429, { "retry-after": String(err.retryAfter) });
      }
      throw err;
    }
  }

  if (req.method === "POST" && path.endsWith("/change-password")) {
    // Intercept change-password to send notification if successful
    const res = await cfg.auth.handler(req);
    if (res.status === 200) {
      const session = await resolveStaffSession(c.req.raw.headers);
      if (session?.user?.id) {
        await recordSecurityEvent(server().rt._db.db, { userId: session.user.id, type: "password_changed", ip: clientIp(req.headers), userAgent: req.headers.get("user-agent") });
      }
      if (session?.user?.email) {
        const email = session.user.email;
        const rt = server().rt;
        queueMicrotask(async () => {
          try {
            const brand = await platformEmailBrand(rt._db.db, cfg.settings.adminOrigins[0] ?? cfg.settings.baseURL, "Brand Sewa Admin");
            const { html, text } = renderEmail("password_changed", brand, {}, "Your password was changed");
            await sendPlatformEmail(rt._db.db, {
              to: email,
              subject: "Your password was changed",
              html,
              text,
              fromName: "Brand Sewa Admin",
              template: "password_changed",
            });
          } catch (err) {
            server().log.error({ err, email }, "Failed to send staff password changed email");
          }
        });
      }
    }
    return res;
  }

  if (req.method === "POST" && path.endsWith("/sign-in/email")) {
    let email = "";
    try {
      const body = (await req.clone().json()) as { email?: unknown };
      email = typeof body.email === "string" ? body.email : "";
    } catch {
      /* malformed body: let Better Auth reject it */
    }
    const db = server().rt._db.db;
    const ip = clientIp(req.headers);
    const who = email || "unknown";
    const wait = await loginRetryAfter(db, ip, who);
    if (wait !== null) {
      return c.json({ error: `Too many failed sign-in attempts. Try again in ${Math.ceil(wait / 60)} minutes.` }, 429, {
        "retry-after": String(wait),
      });
    }
    const res = await cfg.auth.handler(req);
    if (res.status >= 400) await recordLoginFailure(db, ip, who);
    else {
      await clearLoginFailures(db, who);
      // A password that needs a second step is only a sign-in once the code is accepted (recorded above).
      const body = (await res.clone().json().catch(() => ({}))) as { user?: { id?: string }; twoFactorRedirect?: boolean };
      if (body.user?.id && !body.twoFactorRedirect) await recordSecurityEvent(db, { userId: body.user.id, type: "sign_in", ip, userAgent: req.headers.get("user-agent") });
    }
    return res;
  }

  // Sign-in with an e-mailed code: asking for one and using one are limited separately.
  const codeStep = path.endsWith("/email-otp/send-verification-otp") ? "send" : path.endsWith("/sign-in/email-otp") ? "use" : null;
  if (req.method === "POST" && codeStep) {
    const db = server().rt._db.db;
    const ip = clientIp(req.headers);
    const email = String(((await req.clone().json().catch(() => ({}))) as { email?: unknown }).email ?? "");
    try {
      await checkStaffEmailCodeRateLimit(db, { ip, email, step: codeStep });
    } catch (err) {
      if (err instanceof RateLimitExceededError) return c.json({ error: err.message }, 429, { "retry-after": String(err.retryAfter) });
      throw err;
    }
    const res = await cfg.auth.handler(req);
    if (codeStep === "use" && res.ok) {
      const body = (await res.clone().json().catch(() => ({}))) as { user?: { id?: string } };
      if (body.user?.id) await recordSecurityEvent(db, { userId: body.user.id, type: "sign_in", ip, userAgent: req.headers.get("user-agent") });
    }
    return res;
  }

  // Security trail for the account page (never changes the response; a failed write is swallowed in recordSecurityEvent).
  if (req.method === "POST" && /\/two-factor\//.test(path)) {
    try {
      await checkStaffTwoFactorRateLimit(server().rt._db.db, { ip: clientIp(req.headers) ?? "unknown" });
    } catch (err) {
      if (err instanceof RateLimitExceededError) return c.json({ error: err.message }, 429, { "retry-after": String(err.retryAfter) });
      throw err;
    }
  }
  const trailed = req.method === "POST" && /\/two-factor\/(verify-totp|verify-backup-code|disable|generate-backup-codes)$/.test(path);
  if (trailed) {
    const before = await resolveStaffSession(req.headers);
    const res = await cfg.auth.handler(req);
    if (res.ok) {
      const info = { ip: clientIp(req.headers), userAgent: req.headers.get("user-agent") };
      const db = server().rt._db.db;
      if (path.endsWith("/disable") && before) await recordSecurityEvent(db, { userId: before.user.id, type: "mfa_disabled", ...info });
      else if (path.endsWith("/generate-backup-codes") && before) await recordSecurityEvent(db, { userId: before.user.id, type: "backup_codes_regenerated", ...info });
      else if (path.endsWith("/verify-totp") || path.endsWith("/verify-backup-code")) {
        // With a session this is enrolling the authenticator; without one it is the second step of a sign-in.
        const body = (await res.clone().json().catch(() => ({}))) as { user?: { id?: string } };
        const userId = before?.user.id ?? body.user?.id;
        if (userId) {
          await recordSecurityEvent(db, { userId, type: before ? "mfa_enabled" : "sign_in", ...info });
          // Turning the authenticator on ends every other session, so anyone holding a password-only session is signed out.
          if (before) await revokeOtherSessions(server().rt, userId, before.session?.id, info);
        }
      }
    }
    return res;
  }
  return cfg.auth.handler(req);
});

/** SaaS Self-service Endpoints (PLAN §5.1, §7) */
// Any self-service route reached without DATABASE_URL_SAAS answers a clean 503 instead of a raw 500.
api.onError((err, c) => {
  if (err instanceof SaasNotConfiguredError) return c.json({ error: err.message }, 503);
  server().log.error({ err }, "api error");
  return c.text("Internal Server Error", 500);
});

api.get("/saas/subdomain/check", async (c) => {
  const slug = c.req.query("slug");
  if (!slug) return c.json({ available: false, reason: "Slug parameter is required" }, 400);
  const db = saasDb(server().rt);
  const result = await checkSubdomainAvailability(db, slug);
  return c.json(result);
});

api.post("/saas/subdomain/reserve", async (c) => {
  const ip = clientIp(c.req.raw.headers);
  const db = saasDb(server().rt);

  const rateCheck = await checkReserveSubdomainRateLimit(db, ip);
  if (!rateCheck.allowed) {
    return c.json(
      { success: false, reason: "Too many subdomain reservation requests. Please try again later." },
      429,
    );
  }

  const body = (await c.req.json().catch(() => ({}))) as { slug?: unknown; leadId?: unknown };
  const slug = typeof body.slug === "string" ? body.slug : "";
  const leadId = typeof body.leadId === "string" ? body.leadId : undefined;
  if (!slug) return c.json({ success: false, reason: "Slug is required" }, 400);
  const result = await reserveSubdomain(db, slug, leadId);
  return c.json(result, result.success ? 200 : 409);
});

api.post("/saas/lead", async (c) => {
  const ip = clientIp(c.req.raw.headers);
  const db = saasDb(server().rt);

  const rateCheck = await checkLeadCaptureRateLimit(db, ip);
  if (!rateCheck.allowed) {
    return c.json(
      { error: "Too many requests. Please try again later." },
      429,
    );
  }

  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await saveSignupLead(db, {
    ...body,
    ipHash: hashIpWithSalt(ip),
  });
  return c.json(result);
});

api.get("/saas/config", (c) => {
  // Public, non-secret runtime config for the signup page.
  return c.json({ turnstileSiteKey: process.env.TURNSTILE_SITE_KEY?.trim() || null });
});

api.post("/saas/promo/check", async (c) => {
  const db = saasDb(server().rt);
  const rateCheck = await checkLeadCaptureRateLimit(db, clientIp(c.req.raw.headers));
  if (!rateCheck.allowed) return c.json({ valid: false, message: "Too many checks. Please try again later." }, 429);
  const body = (await c.req.json().catch(() => ({}))) as { code?: unknown; planCode?: unknown };
  const code = typeof body.code === "string" ? body.code.slice(0, 40) : "";
  const planCode = typeof body.planCode === "string" ? body.planCode.slice(0, 40) : null;
  return c.json(await previewPromoCode(db, { code, planCode }));
});

api.get("/saas/plans", async (c) => {
  const db = saasDb(server().rt);
  const plans = await listPublicPlans(db);
  return c.json(plans);
});

api.get("/saas/plan-compare", async (c) => {
  return c.json(await listPublicPlanCompare(saasDb(server().rt)));
});

api.get("/saas/countries", async (c) => {
  const db = saasDb(server().rt);
  const countries = await listPlatformCountries(db);
  return c.json(countries);
});

/** The free trial a new store gets (Super Admin, Platform billing): the signup page shows it instead of a fixed number. */
api.get("/saas/trial", async (c) => {
  const policy = await loadTrialPolicy(saasDb(server().rt));
  return c.json({ enabled: policy.enabled, days: policy.effectiveDays });
});

api.get("/saas/templates", async (c) => {
  const db = saasDb(server().rt);
  const templates = await listPublicThemeTemplates(db);
  return c.json(templates);
});

/** Signup with Google (Tier A): a nonce to bind the ID token, then verification that returns a signup ticket. */
api.get("/saas/google/nonce", (c) => {
  const secret = readAuthSettings()?.secret;
  if (!secret) return c.json({ error: "Sign-up with Google is not configured." }, 503);
  return c.json({ nonce: issueGoogleSignupNonce(secret) }, 200, { "cache-control": "no-store" });
});

api.post("/saas/google/verify", async (c) => {
  const secret = readAuthSettings()?.secret;
  if (!secret) return c.json({ error: "Sign-up with Google is not configured." }, 503);
  const body = (await c.req.json().catch(() => ({}))) as { idToken?: unknown; nonce?: unknown };
  if (typeof body.idToken !== "string" || typeof body.nonce !== "string") return c.json({ error: "Invalid request" }, 400);
  try {
    return c.json(await verifyGoogleForSignup(server().rt._db.db, secret, { idToken: body.idToken, nonce: body.nonce }));
  } catch (err: unknown) {
    return c.json({ error: err instanceof Error ? err.message : "Google could not be verified." }, 400);
  }
});

/**
 * Account-first signup (docs/SIGNUP-FLOW-PLAN.md). Step 1: does this email already have an account? The page then shows
 * sign-in or create-account. Rate limited like lead capture; the answer is the same shape Shopify and others give.
 */
api.post("/saas/account/check", async (c) => {
  const db = saasDb(server().rt);
  const limit = await checkLeadCaptureRateLimit(db, clientIp(c.req.raw.headers));
  if (!limit.allowed) return c.json({ error: "Too many attempts. Please try again later." }, 429);
  const body = (await c.req.json().catch(() => ({}))) as { email?: unknown };
  const email = typeof body.email === "string" ? body.email.slice(0, 200) : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return c.json({ error: "Enter a valid email address." }, 400);
  return c.json({ exists: await ownerEmailExists(server().rt, email) });
});

/** Creates the owner account only (no store). A known email gets 409 `account_exists` so the page can say "sign in". */
api.post("/saas/account/create", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { email?: string; name?: string; password?: string; googleTicket?: string; turnstileToken?: string };
  try {
    const res = await createOwnerAccount(server().rt, {
      email: typeof body.email === "string" ? body.email : "",
      ...(typeof body.name === "string" ? { name: body.name.slice(0, 120) } : {}),
      ...(typeof body.password === "string" ? { password: body.password } : {}),
      ...(typeof body.googleTicket === "string" ? { googleTicket: body.googleTicket } : {}),
      ...(typeof body.turnstileToken === "string" ? { turnstileToken: body.turnstileToken } : {}),
      clientIp: clientIp(c.req.raw.headers),
    });
    return c.json({ ok: true, email: res.email }, 201);
  } catch (err: unknown) {
    if (err instanceof AccountExistsError) return c.json({ error: err.message, code: err.code }, 409);
    if (err instanceof SaasNotConfiguredError) return c.json({ error: err.message }, 503);
    return c.json({ error: err instanceof Error ? err.message : "Could not create the account." }, 400);
  }
});

/** The signed-in owner's stores, for the "Welcome back" screen. */
api.get("/saas/account/stores", async (c) => {
  const session = await resolveStaffSession(c.req.raw.headers);
  if (!session) return c.json({ error: "Not signed in" }, 401);
  return c.json(await listOwnerStores(server().rt, session.user.id), 200, { "cache-control": "no-store" });
});

/** Creates a store for the signed-in owner with a placeholder name and address; the dashboard checklist finishes the setup. */
api.post("/saas/store/create", async (c) => {
  const session = await resolveStaffSession(c.req.raw.headers);
  if (!session) return c.json({ error: "Not signed in" }, 401);
  const body = (await c.req.json().catch(() => ({}))) as { country?: string; sellsPhysical?: unknown; sellsDigital?: unknown; planCode?: unknown; promoCode?: unknown; slug?: unknown; storeName?: unknown; leadId?: unknown };
  try {
    const result = await createStoreForOwner(server().rt, {
      userId: session.user.id,
      ...(typeof body.country === "string" ? { country: body.country.slice(0, 2) } : {}),
      ...(typeof body.planCode === "string" ? { planCode: body.planCode.slice(0, 40) } : {}),
      ...(typeof body.promoCode === "string" ? { promoCode: body.promoCode.slice(0, 40) } : {}),
      ...(typeof body.slug === "string" ? { desiredSlug: body.slug.slice(0, 40) } : {}),
      ...(typeof body.leadId === "string" && /^[0-9a-f-]{36}$/i.test(body.leadId) ? { leadId: body.leadId } : {}),
      ...(typeof body.storeName === "string" && body.storeName.trim() ? { storeName: body.storeName.trim().slice(0, 80) } : {}),
      ...(typeof body.sellsPhysical === "boolean" && typeof body.sellsDigital === "boolean" ? { sells: { physical: body.sellsPhysical, digital: body.sellsDigital } } : {}),
      clientIp: clientIp(c.req.raw.headers),
    });
    return c.json({ tenantId: result.tenantId, slug: result.slug, storeUrl: result.storeUrl, adminUrl: result.adminUrl }, 201);
  } catch (err: unknown) {
    if (err instanceof SaasNotConfiguredError) return c.json({ error: err.message }, 503);
    return c.json({ error: err instanceof Error ? err.message : "Could not create the store." }, 400);
  }
});

api.post("/saas/signup", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Parameters<typeof completeSignup>[1];
  const rt = server().rt;
  const ip = clientIp(c.req.raw.headers);
  try {
    const result = await completeSignup(rt, {
      ...body,
      clientIp: ip,
    });
    return c.json(result, 201);
  } catch (err: unknown) {
    if (err instanceof SaasNotConfiguredError) return c.json({ error: err.message }, 503);
    const message = err instanceof Error ? err.message : "Failed to provision store";
    return c.json({ error: message }, 400);
  }
});

api.post("/saas/invite/accept", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { token?: string; password?: string; name?: string };
  if (!body.token || !body.password) {
    return c.json({ error: "Token and password are required" }, 400);
  }
  const rt = server().rt;
  try {
    const limit = await checkInviteAcceptRateLimit(saasDb(rt), clientIp(c.req.raw.headers), body.token);
    if (!limit.allowed) return c.json({ error: "Too many attempts. Please try again later." }, 429);
    const res = await acceptTenantOwnerInvite(rt, {
      token: body.token,
      password: body.password,
      name: body.name,
    });
    return c.json(res);
  } catch (err: unknown) {
    if (err instanceof SaasNotConfiguredError) return c.json({ error: err.message }, 503);
    const message = err instanceof Error ? err.message : "Failed to accept store invitation";
    return c.json({ error: message }, 400);
  }
});

/** Liveness + DB readiness, used by Docker/Coolify health checks. */
api.get("/health", async (c) => {
  const h = await checkHealth(server().rt);
  return c.json(h, h.db.ok ? 200 : 503);
});

/**
 * CSV export route for Finance (docs/FINANCE-PLAN.md §3.10).
 * Downloads ledger entries or expenses with BOM + RFC 4180 quoting and 20,000-row ceiling.
 */
/**
 * GST tax invoice PDF for one of the store's own platform plan payments (billing B6). Rendered on demand; the invoice must
 * belong to the signed-in store, so another store's id answers 404.
 */
/** A credit note for one of the signed-in store's own refunds; another store's id answers 404. */
api.get("/admin/billing/credit-notes/:id/pdf", async (c) => {
  const session = await resolveStaffSession(c.req.raw.headers);
  if (!session) return c.json({ error: "Unauthorized" }, 401);
  const tenantCtx = await buildTenantContext(server().rt._db.db, { entryPath: "admin", headers: c.req.raw.headers, session, request: { method: c.req.method, path: c.req.path } });
  if (!tenantCtx) return c.json({ error: "Store context required" }, 400);
  try {
    assertPermission(tenantCtx, "settings.read");
  } catch {
    return c.json({ error: "Forbidden" }, 403);
  }
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "Not found" }, 404);
  const data = await loadCreditNoteData(server().rt, id, tenantCtx.tenantId);
  if (!data) return c.json({ error: "Not found" }, 404);
  const pdf = await renderCreditNotePdf(data);
  return c.body(new Uint8Array(pdf), 200, { "content-type": "application/pdf", "content-disposition": `attachment; filename="${data.number.replaceAll("/", "-")}.pdf"` });
});

api.get("/admin/billing/invoices/:id/pdf", async (c) => {
  const session = await resolveStaffSession(c.req.raw.headers);
  if (!session) return c.json({ error: "Unauthorized" }, 401);
  const tenantCtx = await buildTenantContext(server().rt._db.db, {
    entryPath: "admin",
    headers: c.req.raw.headers,
    session,
    request: { method: c.req.method, path: c.req.path },
  });
  if (!tenantCtx) return c.json({ error: "Store context required" }, 400);
  try {
    assertPermission(tenantCtx, "settings.read");
  } catch {
    return c.json({ error: "Forbidden" }, 403);
  }
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "Not found" }, 404);
  const data = await loadInvoicePdfData(server().rt, tenantCtx.tenantId, id);
  if (!data) return c.json({ error: "Not found" }, 404);
  const pdf = await renderPlatformInvoicePdf(data);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="invoice-${data.number.replace(/[^A-Za-z0-9-]/g, "-")}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
});

/** The store's own GST invoice or credit note for an order, rendered on demand. Another store's id answers 404. */
api.get("/admin/orders/invoices/:id/pdf", async (c) => {
  const session = await resolveStaffSession(c.req.raw.headers);
  if (!session) return c.json({ error: "Unauthorized" }, 401);
  const tenantCtx = await buildTenantContext(server().rt._db.db, {
    entryPath: "admin",
    headers: c.req.raw.headers,
    session,
    request: { method: c.req.method, path: c.req.path },
  });
  if (!tenantCtx) return c.json({ error: "Store context required" }, 400);
  try {
    assertPermission(tenantCtx, "orders.read");
  } catch {
    return c.json({ error: "Forbidden" }, 403);
  }
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "Not found" }, 404);
  const data = await loadOrderInvoicePdfData(server().rt, tenantCtx, id);
  if (!data) return c.json({ error: "Not found" }, 404);
  const pdf = await renderOrderInvoicePdf(data);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="invoice-${data.number.replace(/[^A-Za-z0-9-]/g, "-")}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
});

/** A receipt or refund voucher of a trade order (ADR-062). */
api.get("/admin/b2b/vouchers/:id/pdf", async (c) => {
  const session = await resolveStaffSession(c.req.raw.headers);
  if (!session) return c.json({ error: "Unauthorized" }, 401);
  const tenantCtx = await buildTenantContext(server().rt._db.db, {
    entryPath: "admin",
    headers: c.req.raw.headers,
    session,
    request: { method: c.req.method, path: c.req.path },
  });
  if (!tenantCtx) return c.json({ error: "Store context required" }, 400);
  try {
    assertPermission(tenantCtx, "orders.read");
  } catch {
    return c.json({ error: "Forbidden" }, 403);
  }
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "Not found" }, 404);
  try {
    const { pdf, number } = await b2bVoucherPdf(server().rt, tenantCtx, id);
    return new Response(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${number.replace(/[^A-Za-z0-9-]/g, "-")}.pdf"`, "Cache-Control": "private, no-store" },
    });
  } catch {
    return c.json({ error: "Not found" }, 404);
  }
});

/** A trade order's purchase order (?type=po) or sales order (ADR-062). */
api.get("/admin/b2b/orders/:id/pdf", async (c) => {
  const session = await resolveStaffSession(c.req.raw.headers);
  if (!session) return c.json({ error: "Unauthorized" }, 401);
  const tenantCtx = await buildTenantContext(server().rt._db.db, {
    entryPath: "admin",
    headers: c.req.raw.headers,
    session,
    request: { method: c.req.method, path: c.req.path },
  });
  if (!tenantCtx) return c.json({ error: "Store context required" }, 400);
  try {
    assertPermission(tenantCtx, "orders.read");
  } catch {
    return c.json({ error: "Forbidden" }, 403);
  }
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "Not found" }, 404);
  try {
    const { pdf, number } = await tradeOrderPdf(server().rt, tenantCtx, id, c.req.query("type") === "po" ? "purchase_order" : "sales_order");
    return new Response(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${number.replace(/[^A-Za-z0-9-]/g, "-")}.pdf"`, "Cache-Control": "private, no-store" },
    });
  } catch {
    return c.json({ error: "Not found" }, 404);
  }
});

api.get("/admin/finance/export", async (c) => {
  const session = await resolveStaffSession(c.req.raw.headers);
  if (!session) return c.json({ error: "Unauthorized" }, 401);

  const tenantCtx = await buildTenantContext(server().rt._db.db, {
    entryPath: "admin",
    headers: c.req.raw.headers,
    session,
    request: { method: c.req.method, path: c.req.path },
  });
  if (!tenantCtx) return c.json({ error: "Store context required" }, 400);

  // D10: owner and admin roles only, with exports.run and finance.read (checked in the domain).
  try {
    assertCanExportFinance(tenantCtx);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Forbidden" }, 403);
  }

  const exportType = c.req.query("type") ?? "ledger";
  const periodNamed = c.req.query("period") as "7d" | "30d" | "90d" | "ytd" | "all" | undefined;
  const fromParam = c.req.query("from");
  const toParam = c.req.query("to");

  const resolution = resolvePeriod({
    named: periodNamed,
    from: fromParam,
    to: toParam,
  });

  const MAX_EXPORT_ROWS = 20_000;
  const BOM = "\uFEFF";

  if (exportType === "expenses") {
    const res = await listExpenses(server().rt._db, tenantCtx, {
      from: resolution.from.toISOString().slice(0, 10),
      to: resolution.to.toISOString().slice(0, 10),
      limit: MAX_EXPORT_ROWS + 1,
      offset: 0,
    });

    const isTruncated = res.items.length > MAX_EXPORT_ROWS;
    const slice = res.items.slice(0, MAX_EXPORT_ROWS);

    const headers = ["Number", "Date", "Category", "Paid From", "Payee", "Amount (INR)", "Currency", "Settled", "Note", "Order ID"];
    const rows = [headers.join(",")];

    for (const exp of slice) {
      rows.push(
        [
          escapeCsv(exp.number),
          escapeCsv(exp.date),
          escapeCsv(exp.category),
          escapeCsv(exp.paidFrom),
          escapeCsv(exp.payee),
          quoteCsv((exp.amount / 100).toFixed(2)),
          escapeCsv(exp.currency),
          escapeCsv(exp.settlement ? `Yes (${exp.settlement.settledAt})` : "No"),
          escapeCsv(exp.note),
          escapeCsv(exp.orderNumber),
        ].join(","),
      );
    }

    if (isTruncated) {
      rows.push(`"TRUNCATED: export capped at ${MAX_EXPORT_ROWS} rows. Use a narrower date range."`);
    }

    const csvContent = BOM + rows.join("\r\n");
    const filename = `expenses-${resolution.from.toISOString().slice(0, 10)}-to-${resolution.to.toISOString().slice(0, 10)}${isTruncated ? `-partial-${slice.length}-of-${res.total}` : ""}.csv`;

    return new Response(csvContent, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  }

  // Ledger export (default)
  const res = await listLedgerEntriesForAdmin(server().rt._db, tenantCtx, {
    from: resolution.from,
    to: resolution.to,
    limit: MAX_EXPORT_ROWS + 1,
    offset: 0,
  });

  const isTruncated = res.items.length > MAX_EXPORT_ROWS;
  const slice = res.items.slice(0, MAX_EXPORT_ROWS);

  const headers = ["Date", "Debit Account", "Credit Account", "Amount (INR)", "Currency", "Source Kind", "Source ID", "Reference", "Note"];
  const rows = [headers.join(",")];

  for (const entry of slice) {
    rows.push(
      [
        escapeCsv(entry.date),
        escapeCsv(entry.accountDebit),
        escapeCsv(entry.accountCredit),
        quoteCsv((entry.amount / 100).toFixed(2)),
        escapeCsv(entry.currency),
        escapeCsv(entry.sourceKind),
        escapeCsv(entry.sourceId),
        escapeCsv(entry.reason),
        escapeCsv(entry.note),
      ].join(","),
    );
  }

  if (isTruncated) {
    rows.push(`"TRUNCATED: export capped at ${MAX_EXPORT_ROWS} rows. Use a narrower date range."`);
  }

  const csvContent = BOM + rows.join("\r\n");
  const filename = `ledger-${resolution.from.toISOString().slice(0, 10)}-to-${resolution.to.toISOString().slice(0, 10)}${isTruncated ? `-partial-${slice.length}-of-${res.total}` : ""}.csv`;

  return new Response(csvContent, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
});

/**
 * Server-proxied media upload endpoint (supports multipart/form-data and application/json).
 * Used when direct browser-to-bucket upload is disabled or when bucket CORS fails.
 */
api.post("/admin/media/upload", async (c) => {
  const session = await resolveStaffSession(c.req.raw.headers);
  if (!session) return c.json({ error: "Unauthorized" }, 401);

  const tenantCtx = await buildTenantContext(server().rt._db.db, {
    entryPath: "admin",
    headers: c.req.raw.headers,
    session,
    request: { method: c.req.method, path: c.req.path },
  });
  if (!tenantCtx) return c.json({ error: "Store context required" }, 400);

  try {
    assertPermission(tenantCtx, "content.write");
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Forbidden" }, 403);
  }

  const contentType = c.req.header("content-type") || "";
  const contentLengthHeader = c.req.header("content-length");
  if (contentLengthHeader) {
    const contentLength = Number.parseInt(contentLengthHeader, 10);
    // Allow up to 512KB overhead for multipart form boundaries and headers
    const maxMultipartLength = MAX_MEDIA_BYTES + 512 * 1024;
    // Base64 adds ~33% overhead plus JSON framing
    const maxJsonLength = Math.ceil((MAX_MEDIA_BYTES * 4) / 3) + 64 * 1024;
    const isJson = contentType.includes("application/json");
    const limit = isJson ? maxJsonLength : maxMultipartLength;
    if (!Number.isNaN(contentLength) && contentLength > limit) {
      return c.json(
        { error: "File too large: request size exceeds maximum allowed upload size (10 MB)." },
        413,
      );
    }
  }

  let fileBytes: Buffer | Uint8Array;
  let filename: string;
  let mime: string;
  let folder: string;
  let alt: string | undefined;
  let replaceId: string | undefined;

  if (contentType.includes("multipart/form-data")) {
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!file || typeof file === "string") {
      return c.json({ error: "No file uploaded (field 'file' required)" }, 400);
    }
    const arrayBuffer = await (file as Blob).arrayBuffer();
    fileBytes = Buffer.from(arrayBuffer);
    filename = (file as File).name || "upload.jpg";
    mime = (file as File).type || "application/octet-stream";
    folder = typeof body["folder"] === "string" ? body["folder"] : "products";
    alt = typeof body["alt"] === "string" ? body["alt"] : undefined;
    replaceId = typeof body["replaceId"] === "string" && body["replaceId"] ? body["replaceId"] : undefined;
  } else if (contentType.includes("application/json")) {
    const json = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    if (!json.data || !json.filename || !json.mime) {
      return c.json({ error: "Missing required fields: filename, mime, data" }, 400);
    }
    if (typeof json.data === "string") {
      const maxBase64Chars = Math.ceil((MAX_MEDIA_BYTES * 4) / 3);
      if (json.data.length > maxBase64Chars) {
        return c.json(
          { error: "File too large: base64 payload exceeds 10 MB limit." },
          413,
        );
      }
    }
    fileBytes = Buffer.from(String(json.data), "base64");
    filename = String(json.filename);
    mime = String(json.mime);
    folder = typeof json.folder === "string" ? json.folder : "products";
    alt = typeof json.alt === "string" ? json.alt : undefined;
  } else {
    return c.json(
      { error: "Unsupported Content-Type. Expected multipart/form-data or application/json" },
      400,
    );
  }

  try {
    // `replaceId` swaps the bytes of an existing library file (same id, same references) instead of adding a new one
    const result = replaceId
      ? await replaceMediaDirect(server().rt, tenantCtx, { id: replaceId, fileBytes, filename, mime })
      : await uploadMediaDirect(server().rt, tenantCtx, {
          fileBytes,
          filename,
          mime,
          folder,
          alt,
        });
    return c.json(result);
  } catch (err) {
    if (err instanceof QuotaExceededError) {
      return c.json(
        {
          error: err.message,
          code: "QUOTA_EXCEEDED",
          quotaKey: err.quotaKey,
          limit: err.limit,
          current: err.current,
        },
        403,
      );
    }
    // Never send server internals to the browser: expected validation messages are shown, everything else is logged
    const safe = merchantMediaError(err);
    if (!safe.expose) {
      c.get("log")?.error({ err }, "media upload failed");
      return c.json({ error: MEDIA_GENERIC_ERROR }, 500);
    }
    const original = err instanceof Error ? err.message : "";
    const status = /^Not Found/.test(original) ? 404 : /quota/i.test(original) ? 403 : 400;
    return c.json({ error: safe.message }, status);
  }
});

api.all("/rpc/*", async (c, next) => {
  const session = await resolveStaffSession(c.req.raw.headers);
  const { matched, response } = await rpc.handle(c.req.raw, {
    prefix: "/api/rpc",
    context: { rt: server().rt, log: c.get("log"), headers: c.req.raw.headers, requestInfo: { method: c.req.method, path: c.req.path }, session },
  });
  if (matched) return c.newResponse(response.body, response);
  await next();
});

api.all("/*", async (c, next) => {
  const session = await resolveStaffSession(c.req.raw.headers);
  const { matched, response } = await openapi.handle(c.req.raw, {
    prefix: "/api",
    context: { rt: server().rt, log: c.get("log"), headers: c.req.raw.headers, requestInfo: { method: c.req.method, path: c.req.path }, session },
  });
  if (matched) return c.newResponse(response.body, response);
  await next();
});
