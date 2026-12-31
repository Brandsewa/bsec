import * as Sentry from "@sentry/node";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { implement, onError, ORPCError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { platformContract } from "@bs/contracts";
import { createPlatformAuth, googleConfigFingerprint, PLATFORM_COOKIE_PREFIX, withClientIp, type GoogleAuthConfig, type PlatformAuth } from "@bs/auth";
import {
  acceptPlatformStaffInvitation,
  listPlatformDomains,
  listPlatformCountries,
  listStores,
  listDomains,
  listSubscriptions,
  listInvoices,
  listBillingWebhooks,
  listSignups,
  listSupportSessionsPage,
  listAudit,
  auditFilterOptions,
  getPlatformInsights,
  checkStoreAddress,
  getStoreControls,
  setStoreLimit,
  setStoreFeature,
  recheckStoreDomain,
  setStorePrimaryDomain,
  updateStoreNote,
  bulkExtendPlatformTenantTrials,
  listPlatformFeatureFlags,
  listPlatformInvoices,
  listPlatformPlans,
  getPlanEditor,
  listPlatformStoreTransactions,
  updatePlan,
  savePlanCompareRows,
  listPlatformQuotaDefinitions,
  listPlatformSignups,
  recordExportDownload,
  requestCustomDomainForClient,
  updatePlatformFeatureFlag,
  retirePlatformFeatureFlag,
  listPromotions,
  listChangelogForStaff,
  createChangelogEntry,
  updateChangelogEntry,
  publishChangelogEntry,
  unpublishChangelogEntry,
  deleteChangelogEntry,
  listMarketplaceReviews,
  setMarketplaceReviewHidden,
  listMarketplaceSellers,
  reviewMarketplaceSeller,
  listComplianceForReview,
  getCertificateForReview,
  reviewCompliance,
  listPlatformApps,
  updatePlatformApp,
  getPincodeDirectoryStatus,
  importPincodesFromJson,
  setTenantAppSuspended,
  createPromotion,
  updatePromotion,
  setPromotionArchived,
  listPromotionStores,
  getTenantSubscriptionState,
  cancelStoreSubscription,
  deletePromotion,
  listTenantPromotions,
  grantPromotion,
  cancelTenantPromotion,
  quotePromotionTerm,
  restorePlatformFeatureFlag,
  assertPlatformStaff,
  assertRoleAtLeast,
  getPlatformAccount,
  updatePlatformAccount,
  listSessions,
  revokePlatformSession,
  revokeOtherPlatformSessions,
  listSecurityEvents,
  listMyPlatformActivity,
  recordPlatformAccountChange,
  recordSecurityEvent,
  checkHealth,
  checkInviteAcceptRateLimit,
  completePlatformMfaEnrollment,
  getPlatformLoginStatus,
  readExportArchive,
  type PlatformRole,
  type PlatformStaffIdentity,
  getPlatformTenant,
  getPlatformTenantDetail,
  listPlatformTenants,
  platformCreateTenantForClient,
  resendTenantOwnerInvite,
  getPlatformOverviewMetrics,
  suspendPlatformTenant,
  restorePlatformTenant,
  restoreDeletedTenant,
  previewPlatformReset,
  previewBillingReset,
  listRefundableInvoices,
  listRefunds,
  createRefund,
  checkRefund,
  getBillingTest,
  saveBillingTestPlan,
  setLiveTestLock,
  loadCreditNoteData,
  renderCreditNotePdf,
  runBillingReset,
  resetPlatformData,
  archivePlatformTenant,
  changePlatformTenantPlan,
  extendPlatformTenantTrial,
  activatePlatformTenantStore,
  transferPlatformTenantOwnership,
  addPlatformTenantNote,
  bulkSuspendPlatformTenants,
  bulkChangePlatformTenantTier,
  listPlatformStaffMembers,
  invitePlatformStaffMember,
  updatePlatformStaffRole,
  deactivatePlatformStaffMember,
  reactivatePlatformStaffMember,
  listPlatformAuditLogs,
  archivePlatformAuditLogs,
  unarchivePlatformAuditLogs,
  exportPlatformAuditLogsCsv,
  scheduleTenantDeletion,
  cancelTenantDeletion,
  approveTenantPurge,
  startSupportSession,
  extendSupportSession,
  confirmSupportSessionWriteAccess,
  endSupportSession,
  listPlatformSupportSessions,
  searchPlatformRecords,
  RateLimitExceededError,
  runStoreExport,
  createBlogCategory,
  createBlogPost,
  createBlogPreviewLink,
  createMediaRecord,
  createMenu,
  deleteBlogCategory,
  deleteBlogPost,
  deleteMediaPermanent,
  deleteMediaRecord,
  deleteMenu,
  duplicateBlogPost,
  enablePlatformSite,
  findDuplicates,
  getBlogPost,
  getBlogSettings,
  getMedia,
  getMediaUsage,
  getMenu,
  getPlatformSiteId,
  listBlogCategories,
  listBlogPosts,
  listMedia,
  listMenus,
  listPages,
  cancelScheduledMaintenance,
  ensureSiteStatusLive,
  ensureThemeTemplatePage,
  ensurePlatformSiteChrome,
  previewPlatformSiteRenderData,
  endMaintenance,
  executePrivacyErasure,
  executePrivacyExport,
  executePrivacyWithdrawConsent,
  getCookieInventory,
  getPrivacySettings,
  getStoreStatus,
  getStoreStatusInternal,
  listPrivacyRequests,
  listStoreStatusTransitions,
  scheduleMaintenance,
  updatePrivacyRequestStatus,
  updatePrivacySettings,
  saveConversionCredentials,
  clearConversionCredentials,
  updateStoreStatus,
  createPlatformSitePage,
  deletePage,
  duplicatePage,
  getPage,
  listPageVersions,
  getPageVersion,
  publishPage,
  rollbackPage,
  savePlatformSiteDraft,
  unpublishPage,
  updatePage,
  MAX_MEDIA_BYTES,
  platformSiteContext,
  previewBlogHtml,
  publishBlogPost,
  reorderBlogCategories,
  replaceMedia,
  replaceMediaDirect,
  requestMediaUpload,
  restoreMedia,
  scheduleBlogPost,
  trashMedia,
  unpublishBlogPost,
  updateBlogCategory,
  updateBlogPost,
  updateBlogSettings,
  updateMedia,
  updateMenu,
  uploadMediaDirect,
  writePlatformAudit,
  verifyExportSignature,
  getPlatformSystemData,
  getBackupOverview,
  updateBackupSettings,
  recordRestoreDrill,
  updatePlatformSettings,
  getLoginPanelForStaff,
  updateLoginPanel,
  retryFailedJob,
  retryFailedWebhook,
  listThemeTemplates,
  getThemeTemplate,
  createThemeTemplate,
  saveThemeTemplateDraft,
  importThemePackage,
  publishThemeTemplate,
  updateThemeTemplateMeta,
  deleteThemeTemplate,
  createThemePreview,
  getPlatformEmailSettings,
  getNotificationMatrix,
  updateNotificationRule,
  getPlatformEmailBranding,
  updatePlatformEmailBranding,
  previewPlatformBranding,
  listPlatformInbox,
  markPlatformInbox,
  getPlatformBillingSettings,
  listBillingPlans,
  syncBillingPlans,
  updatePlatformBillingSettings,
  testPlatformBillingConnection,
  getPlatformSettings,
  getPlatformBrand,
  listMobileApps,
  saveMobileApp,
  updatePlatformBrand,
  listPlatformBrandVersions,
  restorePlatformBrand,
  updatePlatformEmailSettings,
  sendPlatformTestEmail,
  listRecentEmailDeliveries,
  sendPlatformEmail,
  platformEmailBrand,
  renderEmail,
  listPlatformPlanChangeRequests,
  decidePlatformPlanChangeRequest,
  listPlatformStorageConnections,
  getPlatformStorageConnection,
  createPlatformStorageConnection,
  updatePlatformStorageConnection,
  activatePlatformStorageConnection,
  testPlatformStorageConnection,
  deletePlatformStorageConnection,
  getPlatformStorageStats,
  getPlatformIntegrationsOverview,
  listPlatformPaymentProviders,
  getPlatformAuthOverview,
  getPublicGoogleSignin,
  loadPlatformGoogleRuntimeConfig,
  updatePlatformGoogleSettings,
  setPlatformGoogleClient,
  testPlatformGoogleClient,
  updatePlatformPaymentProvider,
  getPlatformChannelStats,
  getPlatformChannelTransactions,
  listPlatformChannelProviders,
  createPlatformChannelProvider,
  updatePlatformChannelProvider,
  deletePlatformChannelProvider,
  setDefaultPlatformChannelProvider,
  testPlatformChannelProvider,
  getPlatformQuotaMatrix,
  createPlatformQuotaTier,
  updatePlatformQuotaTier,
  deactivatePlatformQuotaTier,
  deletePlatformQuotaTier,
  loadPlatformInvoicePdfData,
  renderPlatformInvoicePdf,
  updatePlatformQuotaLimits,
  updatePlatformQuotaDefinition,
  createLogger,
  requestLogger,
  resolveRequestId,
  getClientIp,
  getAccessOverview,
  getAccessPerson,
  listAccessAgents,
  listAccessEvents,
  listAccessPeople,
  resetPersonAuthenticator,
  restorePerson,
  revokeAgentConnection,
  signOutPerson,
  suspendPerson,
  type Logger,
  type Runtime,
} from "@bs/domain";

export interface PlatformContext {
  rt: Runtime;
  /** `app_rw` runtime, used only by Marketing so RLS applies to content services (ADR-042). Unset: Marketing is closed. */
  contentRt?: Runtime | undefined;
  log: Logger;
  session?: {
    user: { id: string; email?: string };
    type?: string;
    /** When the Better Auth session was created. Must be after MFA enrolment completed. */
    createdAt?: Date;
    /** The Better Auth session id, so the account page can mark "this device" and never sign it out. */
    sessionId?: string | undefined;
  } | null | undefined;
  /** Set by requirePlatformStaff once the session, MFA and active-staff checks passed. */
  staff?: PlatformStaffIdentity;
  meta?: {
    ip?: string | undefined;
    userAgent?: string | undefined;
    requestId?: string | undefined;
  } | undefined;
}

/** Origins allowed to call the platform API with credentials. Exact matches only (tenants own *.bcom.si subdomains). */
export function platformAllowedOrigins(): string[] {
  const configured = (process.env.SUPERADMIN_ORIGINS ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  if (configured.length > 0) return configured;
  return ["https://superadmin.bcom.si", ...(process.env.NODE_ENV !== "production" ? ["http://localhost:5174", "http://localhost:5173"] : [])];
}

const platformAuthLogger = createLogger("platform-auth");
let _platformAuth: PlatformAuth | undefined;
let _platformGoogle: { at: number; cfg: GoogleAuthConfig | null } | undefined;
let _platformGoogleFp = "off";

/**
 * Better Auth reads the Google client when its context is built, so the instance is rebuilt whenever the platform
 * Google settings change. The settings are re-read at most every 15 seconds.
 */
async function ensurePlatformAuthFresh(rt: Runtime): Promise<void> {
  const now = Date.now();
  if (!_platformGoogle || now - _platformGoogle.at > 15_000) {
    try {
      const runtime = await loadPlatformGoogleRuntimeConfig(rt._db.db);
      _platformGoogle = { at: now, cfg: runtime ? { clientId: runtime.clientId, clientSecret: runtime.clientSecret } : null };
    } catch {
      _platformGoogle = { at: now, cfg: _platformGoogle?.cfg ?? null };
    }
  }
  const fp = googleConfigFingerprint(_platformGoogle.cfg);
  if (_platformAuth && fp !== _platformGoogleFp) _platformAuth = undefined;
}

export function getPlatformAuth(rt: Runtime): PlatformAuth {
  if (!_platformAuth) {
    const googleCfg = _platformGoogle?.cfg ?? null;
    _platformGoogleFp = googleConfigFingerprint(googleCfg);
    const superadminUrl = platformAllowedOrigins()[0] ?? "https://superadmin.bcom.si";
    _platformAuth = createPlatformAuth(rt._db.db, {
      loadGoogle: async () => googleCfg,
      baseURL: process.env.PLATFORM_AUTH_URL ?? process.env.BETTER_AUTH_URL,
      secret: process.env.BETTER_AUTH_SECRET,
      superadminUrl,
      trustedOrigins: platformAllowedOrigins(),
      // Host-only cookie by default. Never inherit the store COOKIE_DOMAIN: a platform cookie must not be shared with
      // tenant subdomains.
      cookieDomain: process.env.PLATFORM_COOKIE_DOMAIN,
      onSendResetPassword: async ({ user, url }) => {
        queueMicrotask(async () => {
          try {
            const brand = await platformEmailBrand(rt._db.db, superadminUrl, "Brand Sewa Platform");
            const { html, text } = renderEmail("password_reset", brand, { resetUrl: url }, "Reset your password");
            await sendPlatformEmail(rt._db.db, {
              to: user.email,
              subject: "Reset your password",
              html,
              text,
              fromName: "Brand Sewa Platform",
              template: "password_reset",
            });
          } catch (err) {
            platformAuthLogger.error({ err, email: user.email }, "Failed to send platform password reset email");
          }
        });
      },
      onPasswordReset: async ({ user }) => {
        queueMicrotask(async () => {
          try {
            const brand = await platformEmailBrand(rt._db.db, superadminUrl, "Brand Sewa Platform");
            const { html, text } = renderEmail("password_changed", brand, {}, "Your password was changed");
            await sendPlatformEmail(rt._db.db, {
              to: user.email,
              subject: "Your password was changed",
              html,
              text,
              fromName: "Brand Sewa Platform",
              template: "password_changed",
            });
          } catch (err) {
            platformAuthLogger.error({ err, email: user.email }, "Failed to send platform password changed email");
          }
        });
      },
    });
  }
  return _platformAuth;
}

/** Domain code signals problems with "Unauthorized:/Forbidden:/Bad Request:/Not Found:/Conflict:" prefixes. */
export function mapPlatformError(err: unknown): unknown {
  if (err instanceof Error && !(err instanceof ORPCError)) {
    const m = err.message;
    if (m.startsWith("Unauthorized")) return new ORPCError("UNAUTHORIZED", { message: m.replace(/^Unauthorized:\s*/, "") });
    if (m.startsWith("Forbidden")) return new ORPCError("FORBIDDEN", { message: m.replace(/^Forbidden:\s*/, "") });
    if (m.startsWith("Bad Request")) return new ORPCError("BAD_REQUEST", { message: m.replace(/^Bad Request:\s*/, "") });
    if (m.startsWith("Not Found")) return new ORPCError("NOT_FOUND", { message: m.replace(/^Not Found:\s*/, "") });
    if (m.startsWith("Conflict")) return new ORPCError("CONFLICT", { message: m.replace(/^Conflict:\s*/, "") });
    if (m.startsWith("Incorrect password")) return new ORPCError("FORBIDDEN", { message: m });
  }
  return err;
}

const os = implement(platformContract).$context<PlatformContext>();

/** The authenticated staff member's id. Only called after requireStaff() has run, which sets it. */
function actor(context: PlatformContext): string {
  if (!context.staff) throw new ORPCError("UNAUTHORIZED", { message: "Platform access requires authenticated staff credentials" });
  return context.staff.userId;
}

/**
 * Every platform procedure (except health) goes through this: a real session, an active platform_staff row,
 * completed and verified MFA, a session created after MFA enrolment (i.e. it went through password AND TOTP), and a
 * platform role of at least `min` (owner > admin > support).
 */
export const requireStaff = (min: PlatformRole = "platform_support") =>
  os.middleware(async ({ context, next }) => {
    try {
      if (!context.session || context.session.type === "customer") {
        throw new Error("Unauthorized: platform access requires authenticated staff credentials");
      }
      const staff = await assertPlatformStaff(context.rt, context.session.user.id, { createdAt: context.session.createdAt });
      assertRoleAtLeast(staff.role, min, "this action");
      return await next({ context: { ...context, staff } });
    } catch (err) {
      throw mapPlatformError(err);
    }
  });

export const requirePlatformStaff = requireStaff();

/**
 * Marketing: admins only, tenant id fixed here on the server, services run on the `app_rw` runtime so RLS applies (ADR-042).
 * `.use(siteRead)` for reads, `.use(siteWrite)` for changes. The services write `audit_logs` in their own transaction on
 * `app_rw`, so the staff trail in `platform_audit_logs` is written right after commit.
 */
const siteRead = requireStaff("platform_admin").concat(async ({ context, next }) => {
  if (!context.contentRt) throw new ORPCError("SERVICE_UNAVAILABLE", { message: "Marketing needs DATABASE_URL_RW on the Platform service" });
  const siteId = await getPlatformSiteId(context.rt._db.db);
  if (!siteId) throw new ORPCError("PRECONDITION_FAILED", { message: "Set up website content first" });
  try {
    return await next({ context: { content: { rt: context.contentRt, siteId, ctx: platformSiteContext(siteId, actor(context), context.meta?.requestId) } } });
  } catch (err) {
    throw mapPlatformError(err);
  }
});

const siteWrite = siteRead.concat(async ({ context, next, path }) => {
  const result = await next();
  const action = `marketing.${path.slice(1).join(".")}`;
  await writePlatformAudit(context.rt._db.db, actor(context), action, "platform_site", context.content.siteId, context.content.siteId, {}, context.meta).catch((err: unknown) => {
    context.log.error({ err, action }, "marketing audit row failed");
  });
  return result;
});

export const platformRouter = os.router({
  marketing: {
    blog: {
      categories: {
        list: os.marketing.blog.categories.list.use(siteRead).handler(({ context }) => listBlogCategories(context.content.rt, context.content.ctx)),
        create: os.marketing.blog.categories.create.use(siteWrite).handler(({ context, input }) => createBlogCategory(context.content.rt, context.content.ctx, input)),
        update: os.marketing.blog.categories.update.use(siteWrite).handler(({ context, input: { id, ...rest } }) => updateBlogCategory(context.content.rt, context.content.ctx, id, rest).then(() => ({ ok: true as const }))),
        reorder: os.marketing.blog.categories.reorder.use(siteWrite).handler(({ context, input }) => reorderBlogCategories(context.content.rt, context.content.ctx, input.orderedIds).then(() => ({ ok: true as const }))),
        delete: os.marketing.blog.categories.delete.use(siteWrite).handler(({ context, input }) => deleteBlogCategory(context.content.rt, context.content.ctx, input.id, input.moveTo ?? null).then(() => ({ ok: true as const }))),
      },
      posts: {
        list: os.marketing.blog.posts.list.use(siteRead).handler(({ context, input }) => listBlogPosts(context.content.rt, context.content.ctx, input ?? {})),
        get: os.marketing.blog.posts.get.use(siteRead).handler(async ({ context, input }) => {
          const post = await getBlogPost(context.content.rt, context.content.ctx, input.id);
          if (!post) throw new ORPCError("NOT_FOUND", { message: "Post not found" });
          return post;
        }),
        create: os.marketing.blog.posts.create.use(siteWrite).handler(({ context, input }) => createBlogPost(context.content.rt, context.content.ctx, input as Parameters<typeof createBlogPost>[2])),
        update: os.marketing.blog.posts.update.use(siteWrite).handler(({ context, input: { id, ...rest } }) => updateBlogPost(context.content.rt, context.content.ctx, id, rest as Parameters<typeof updateBlogPost>[3])),
        publish: os.marketing.blog.posts.publish.use(siteWrite).handler(({ context, input }) => publishBlogPost(context.content.rt, context.content.ctx, input.id)),
        schedule: os.marketing.blog.posts.schedule.use(siteWrite).handler(({ context, input }) => scheduleBlogPost(context.content.rt, context.content.ctx, input.id, input.publishedAt)),
        unpublish: os.marketing.blog.posts.unpublish.use(siteWrite).handler(({ context, input }) => unpublishBlogPost(context.content.rt, context.content.ctx, input.id)),
        duplicate: os.marketing.blog.posts.duplicate.use(siteWrite).handler(({ context, input }) => duplicateBlogPost(context.content.rt, context.content.ctx, input.id)),
        delete: os.marketing.blog.posts.delete.use(siteWrite).handler(({ context, input }) => deleteBlogPost(context.content.rt, context.content.ctx, input.id).then(() => ({ ok: true as const }))),
        previewLink: os.marketing.blog.posts.previewLink.use(siteRead).handler(({ context, input }) => createBlogPreviewLink(context.content.rt, context.content.ctx, input.id)),
        previewHtml: os.marketing.blog.posts.previewHtml.use(siteRead).handler(({ context, input }) => previewBlogHtml(context.content.rt, context.content.ctx, input.contentHtml)),
      },
      settings: {
        get: os.marketing.blog.settings.get.use(siteRead).handler(({ context }) => getBlogSettings(context.content.rt, context.content.ctx)),
        update: os.marketing.blog.settings.update.use(siteWrite).handler(({ context, input }) => updateBlogSettings(context.content.rt, context.content.ctx, input)),
      },
    },
    menus: {
      list: os.marketing.menus.list.use(siteRead).handler(({ context }) => listMenus(context.content.rt, context.content.ctx)),
      get: os.marketing.menus.get.use(siteRead).handler(({ context, input }) => getMenu(context.content.rt, context.content.ctx, input)),
      create: os.marketing.menus.create.use(siteWrite).handler(({ context, input }) => createMenu(context.content.rt, context.content.ctx, input)),
      update: os.marketing.menus.update.use(siteWrite).handler(({ context, input }) => updateMenu(context.content.rt, context.content.ctx, input)),
      delete: os.marketing.menus.delete.use(siteWrite).handler(({ context, input }) => deleteMenu(context.content.rt, context.content.ctx, input)),
    },
    media: {
      list: os.marketing.media.list.use(siteRead).handler(({ context, input }) => listMedia(context.content.rt, context.content.ctx, input)),
      get: os.marketing.media.get.use(siteRead).handler(({ context, input }) => getMedia(context.content.rt, context.content.ctx, input)),
      usage: os.marketing.media.usage.use(siteRead).handler(({ context }) => getMediaUsage(context.content.rt, context.content.ctx)),
      requestUpload: os.marketing.media.requestUpload.use(siteRead).handler(({ context, input }) => requestMediaUpload(context.content.rt, context.content.ctx, input)),
      create: os.marketing.media.create.use(siteWrite).handler(({ context, input }) => createMediaRecord(context.content.rt, context.content.ctx, input)),
      findDuplicates: os.marketing.media.findDuplicates.use(siteRead).handler(({ context, input }) => findDuplicates(context.content.rt, context.content.ctx, input)),
      upload: os.marketing.media.upload.use(siteWrite).handler(({ context, input }) =>
        uploadMediaDirect(context.content.rt, context.content.ctx, {
          fileBytes: Buffer.from(input.data, "base64"),
          filename: input.filename,
          mime: input.mime,
          folder: input.folder,
          alt: input.alt,
          title: input.title,
          caption: input.caption,
          durationMs: input.durationMs,
        }),
      ),
      update: os.marketing.media.update.use(siteWrite).handler(({ context, input }) => updateMedia(context.content.rt, context.content.ctx, input)),
      replace: os.marketing.media.replace.use(siteWrite).handler(({ context, input }) => replaceMedia(context.content.rt, context.content.ctx, input)),
      trash: os.marketing.media.trash.use(siteWrite).handler(({ context, input }) => trashMedia(context.content.rt, context.content.ctx, input)),
      restore: os.marketing.media.restore.use(siteWrite).handler(({ context, input }) => restoreMedia(context.content.rt, context.content.ctx, input)),
      deletePermanent: os.marketing.media.deletePermanent.use(siteWrite).handler(({ context, input }) => deleteMediaPermanent(context.content.rt, context.content.ctx, input)),
      delete: os.marketing.media.delete.use(siteWrite).handler(({ context, input }) => deleteMediaRecord(context.content.rt, context.content.ctx, input)),
    },
    // Visibility and privacy reuse the store services on the website record (ADR-042).
    storefront: {
      getStatus: os.marketing.storefront.getStatus.use(siteRead).handler(async ({ context }) => {
        await ensureSiteStatusLive(context.content.rt, context.content.ctx);
        return getStoreStatus(context.content.rt, context.content.ctx);
      }),
      updateStatus: os.marketing.storefront.updateStatus.use(siteWrite).handler(async ({ context, input }) => {
        const { launchAt, ...rest } = input;
        await updateStoreStatus(context.content.rt, context.content.ctx, { ...rest, ...(launchAt !== undefined ? { launchAt: launchAt ? new Date(launchAt) : null } : {}) });
        return getStoreStatusInternal(context.content.rt, context.content.ctx.tenantId);
      }),
      scheduleMaintenance: os.marketing.storefront.scheduleMaintenance.use(siteWrite).handler(({ context, input }) => scheduleMaintenance(context.content.rt, context.content.ctx, input)),
      cancelScheduledMaintenance: os.marketing.storefront.cancelScheduledMaintenance.use(siteWrite).handler(({ context }) => cancelScheduledMaintenance(context.content.rt, context.content.ctx)),
      endMaintenance: os.marketing.storefront.endMaintenance.use(siteWrite).handler(({ context }) => endMaintenance(context.content.rt, context.content.ctx)),
      listTransitions: os.marketing.storefront.listTransitions.use(siteRead).handler(({ context, input }) => listStoreStatusTransitions(context.content.rt, context.content.ctx, input)),
    },
    customerPrivacy: {
      getSettings: os.marketing.customerPrivacy.getSettings.use(siteRead).handler(({ context }) => getPrivacySettings(context.content.rt, context.content.ctx)),
      updateSettings: os.marketing.customerPrivacy.updateSettings.use(siteWrite).handler(({ context, input }) => updatePrivacySettings(context.content.rt, context.content.ctx, input)),
      saveConversionCredentials: os.marketing.customerPrivacy.saveConversionCredentials.use(siteWrite).handler(({ context, input }) => saveConversionCredentials(context.content.rt, context.content.ctx, input)),
      clearConversionCredentials: os.marketing.customerPrivacy.clearConversionCredentials.use(siteWrite).handler(({ context, input }) => clearConversionCredentials(context.content.rt, context.content.ctx, input.provider)),
      listRequests: os.marketing.customerPrivacy.listRequests.use(siteRead).handler(({ context, input }) => listPrivacyRequests(context.content.rt, context.content.ctx, input)),
      updateRequestStatus: os.marketing.customerPrivacy.updateRequestStatus.use(siteWrite).handler(({ context, input }) => updatePrivacyRequestStatus(context.content.rt, context.content.ctx, input)),
      exportCustomerData: os.marketing.customerPrivacy.exportCustomerData.use(siteWrite).handler(({ context, input }) => executePrivacyExport(context.content.rt, context.content.ctx, input.id)),
      eraseCustomerData: os.marketing.customerPrivacy.eraseCustomerData.use(siteWrite).handler(({ context, input }) => executePrivacyErasure(context.content.rt, context.content.ctx, input.id)),
      withdrawConsent: os.marketing.customerPrivacy.withdrawConsent.use(siteWrite).handler(({ context, input }) => executePrivacyWithdrawConsent(context.content.rt, context.content.ctx, input.id)),
      cookieInventory: os.marketing.customerPrivacy.cookieInventory.use(siteRead).handler(({ context }) => getCookieInventory(context.content.ctx)),
    },
    pages: {
      list: os.marketing.pages.list.use(siteRead).handler(({ context }) => listPages(context.content.rt, context.content.ctx)),
      get: os.marketing.pages.get.use(siteRead).handler(({ context, input }) => getPage(context.content.rt, context.content.ctx, input)),
      versions: os.marketing.pages.versions.use(siteRead).handler(({ context, input }) => listPageVersions(context.content.rt, context.content.ctx, input)),
      version: os.marketing.pages.version.use(siteRead).handler(({ context, input }) => getPageVersion(context.content.rt, context.content.ctx, input)),
      blockData: os.marketing.pages.blockData.use(siteRead).handler(({ context, input }) => previewPlatformSiteRenderData(context.content.rt, context.content.ctx, input)),
      ensureTemplate: os.marketing.pages.ensureTemplate.use(siteWrite).handler(({ context, input }) => ensureThemeTemplatePage(context.content.rt, context.content.ctx, input)),
      ensureChrome: os.marketing.pages.ensureChrome.use(siteWrite).handler(({ context, input }) => ensurePlatformSiteChrome(context.content.rt, context.content.ctx, input)),
      create: os.marketing.pages.create.use(siteWrite).handler(({ context, input }) => createPlatformSitePage(context.content.rt, context.content.ctx, input)),
      update: os.marketing.pages.update.use(siteWrite).handler(({ context, input }) => updatePage(context.content.rt, context.content.ctx, input)),
      saveDraft: os.marketing.pages.saveDraft.use(siteWrite).handler(({ context, input }) => savePlatformSiteDraft(context.content.rt, context.content.ctx, input)),
      publish: os.marketing.pages.publish.use(siteWrite).handler(({ context, input }) => publishPage(context.content.rt, context.content.ctx, input)),
      rollback: os.marketing.pages.rollback.use(siteWrite).handler(({ context, input }) => rollbackPage(context.content.rt, context.content.ctx, input)),
      unpublish: os.marketing.pages.unpublish.use(siteWrite).handler(({ context, input }) => unpublishPage(context.content.rt, context.content.ctx, input)),
      duplicate: os.marketing.pages.duplicate.use(siteWrite).handler(({ context, input }) => duplicatePage(context.content.rt, context.content.ctx, input)),
      delete: os.marketing.pages.delete.use(siteWrite).handler(({ context, input }) => deletePage(context.content.rt, context.content.ctx, input)),
    },
    status: os.marketing.status.use(requireStaff("platform_admin")).handler(async ({ context }) => ({
      contentConnected: Boolean(context.contentRt),
      siteId: await getPlatformSiteId(context.rt._db.db),
    })),
    enable: os.marketing.enable.use(requireStaff("platform_admin")).handler(async ({ context }) => {
      if (!context.contentRt) throw new ORPCError("SERVICE_UNAVAILABLE", { message: "Marketing needs DATABASE_URL_RW on the Platform service" });
      const created = await enablePlatformSite(context.rt, actor(context), context.meta);
      await ensureSiteStatusLive(context.contentRt, platformSiteContext(created.siteId, actor(context), context.meta?.requestId));
      return created;
    }),
  },
  system: {
    health: os.system.health.handler(({ context }) => checkHealth(context.rt)),
    data: os.system.data.use(requirePlatformStaff).handler(async ({ context }) => {
      const staffUserId = actor(context);
      return getPlatformSystemData(context.rt, staffUserId);
    }),
    retryJob: os.system.retryJob.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return retryFailedJob(context.rt, staffUserId, input.jobId, context.meta);
    }),
    retryWebhook: os.system.retryWebhook.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return retryFailedWebhook(context.rt, staffUserId, input.webhookId, context.meta);
    }),
  },
  backups: {
    overview: os.backups.overview.use(requirePlatformStaff).handler(({ context }) => getBackupOverview(context.rt, actor(context))),
    updateSettings: os.backups.updateSettings.use(requireStaff("platform_admin")).handler(({ context, input }) => updateBackupSettings(context.rt, actor(context), input, context.meta)),
    recordDrill: os.backups.recordDrill.use(requireStaff("platform_admin")).handler(({ context, input }) => recordRestoreDrill(context.rt, actor(context), { ...input, drilledAt: new Date(input.drilledAt) }, context.meta)),
  },
  overview: {
    get: os.overview.get.use(requirePlatformStaff).handler(async ({ context }) => {
      const staffUserId = actor(context);
      return getPlatformOverviewMetrics(context.rt, staffUserId);
    }),
    insights: os.overview.insights.use(requirePlatformStaff).handler(({ context }) => getPlatformInsights(context.rt, actor(context))),
  },
  lists: {
    stores: os.lists.stores.use(requirePlatformStaff).handler(({ context, input }) => listStores(context.rt, actor(context), input)),
    domains: os.lists.domains.use(requirePlatformStaff).handler(({ context, input }) => listDomains(context.rt, actor(context), input)),
    subscriptions: os.lists.subscriptions.use(requirePlatformStaff).handler(({ context, input }) => listSubscriptions(context.rt, actor(context), input)),
    invoices: os.lists.invoices.use(requirePlatformStaff).handler(({ context, input }) => listInvoices(context.rt, actor(context), input)),
    billingWebhooks: os.lists.billingWebhooks.use(requirePlatformStaff).handler(({ context, input }) => listBillingWebhooks(context.rt, actor(context), input)),
    signups: os.lists.signups.use(requirePlatformStaff).handler(({ context, input }) => listSignups(context.rt, actor(context), input)),
    support: os.lists.support.use(requirePlatformStaff).handler(({ context, input }) => listSupportSessionsPage(context.rt, actor(context), input)),
    audit: os.lists.audit.use(requirePlatformStaff).handler(({ context, input }) => listAudit(context.rt, actor(context), input)),
    auditFilters: os.lists.auditFilters.use(requirePlatformStaff).handler(({ context }) => auditFilterOptions(context.rt, actor(context))),
  },
  tenants: {
    list: os.tenants.list.use(requirePlatformStaff).handler(({ context, input }) => {
      return listPlatformTenants(context.rt, input);
    }),
    get: os.tenants.get.use(requirePlatformStaff).handler(({ context, input }) => {
      return getPlatformTenant(context.rt, input.id);
    }),
    getDetail: os.tenants.getDetail.use(requirePlatformStaff).handler(({ context, input }) => {
      const staffUserId = actor(context);
      return getPlatformTenantDetail(context.rt, staffUserId, input.id);
    }),
    create: os.tenants.create.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = context.session?.user?.id;
      const res = await platformCreateTenantForClient(context.rt, input, staffUserId);

      // An optional custom domain is requested right after the store exists (it talks to Cloudflare, so it is not part of the
      // database transaction). The store is complete either way and the outcome is reported honestly.
      const customDomain = input.customDomain?.trim()
        ? await requestCustomDomainForClient(context.rt, staffUserId, res.tenantId, input.customDomain)
        : undefined;

      return {
        tenantId: res.tenantId,
        slug: res.slug,
        hostname: res.hostname,
        storeUrl: res.storeUrl,
        adminUrl: res.adminUrl,
        inviteToken: res.inviteToken,
        inviteUrl: res.inviteUrl,
        ...(customDomain ? { customDomain } : {}),
      };
    }),
    resendOwnerInvite: os.tenants.resendOwnerInvite.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = context.session?.user?.id;
      const res = await resendTenantOwnerInvite(context.rt, {
        tenantId: input.id,
        email: input.email,
        staffUserId,
      });
      return {
        inviteId: res.inviteId,
        tenantId: res.tenantId,
        email: res.email,
        inviteToken: res.inviteToken,
        inviteUrl: res.inviteUrl,
      };
    }),
    suspend: os.tenants.suspend.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return suspendPlatformTenant(context.rt, staffUserId, input.id, input.reason, context.meta);
    }),
    restore: os.tenants.restore.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return restorePlatformTenant(context.rt, staffUserId, input.id, context.meta);
    }),
    archive: os.tenants.archive.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return archivePlatformTenant(context.rt, staffUserId, input.id, context.meta);
    }),
    changePlan: os.tenants.changePlan.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return changePlatformTenantPlan(context.rt, staffUserId, input.id, input.planCode, context.meta);
    }),
    extendTrial: os.tenants.extendTrial.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return extendPlatformTenantTrial(context.rt, staffUserId, input.id, input.additionalDays, context.meta);
    }),
    activate: os.tenants.activate.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return activatePlatformTenantStore(context.rt, staffUserId, input.id, { days: input.days, reason: input.reason }, context.meta);
    }),
    transferOwnership: os.tenants.transferOwnership.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return transferPlatformTenantOwnership(context.rt, staffUserId, input.id, input.newOwnerEmail, context.meta);
    }),
    addNote: os.tenants.addNote.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return addPlatformTenantNote(context.rt, staffUserId, input.id, input.body, context.meta);
    }),
    updateNote: os.tenants.updateNote.use(requirePlatformStaff).handler(({ context, input: { id, ...rest } }) => updateStoreNote(context.rt, actor(context), { tenantId: id, ...rest }, context.meta)),
    checkAddress: os.tenants.checkAddress.use(requirePlatformStaff).handler(({ context, input }) => checkStoreAddress(context.rt, actor(context), input.slug)),
    countries: os.tenants.countries.use(requirePlatformStaff).handler(({ context }) => listPlatformCountries(context.rt._db.db)),
    controls: os.tenants.controls.use(requirePlatformStaff).handler(({ context, input }) => getStoreControls(context.rt, actor(context), input.id)),
    setLimit: os.tenants.setLimit.use(requireStaff("platform_admin")).handler(({ context, input: { id, ...rest } }) => setStoreLimit(context.rt, actor(context), { tenantId: id, ...rest }, context.meta)),
    setFeature: os.tenants.setFeature.use(requireStaff("platform_admin")).handler(({ context, input: { id, ...rest } }) => setStoreFeature(context.rt, actor(context), { tenantId: id, ...rest }, context.meta)),
    bulkExtendTrial: os.tenants.bulkExtendTrial.use(requireStaff("platform_admin")).handler(({ context, input }) => bulkExtendPlatformTenantTrials(context.rt, actor(context), input.tenantIds, input.additionalDays, context.meta)),
    bulkSuspend: os.tenants.bulkSuspend.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return bulkSuspendPlatformTenants(context.rt, staffUserId, input.tenantIds, input.reason, input.confirmation, context.meta);
    }),
    bulkChangeTier: os.tenants.bulkChangeTier.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return bulkChangePlatformTenantTier(context.rt, staffUserId, input.tenantIds, input.tier, input.confirmation, context.meta);
    }),
    requestDeletion: os.tenants.requestDeletion.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      const res = await scheduleTenantDeletion(
        context.rt,
        staffUserId,
        {
          tenantId: input.id,
          confirmSlug: input.confirmSlug,
          ...(input.reason !== undefined ? { reason: input.reason } : {}),
          ...(input.graceDays !== undefined ? { graceDays: input.graceDays } : {}),
        },
        context.meta,
      );
      return {
        ok: true,
        deletionId: res.id,
        scheduledFor: res.scheduledFor,
      };
    }),
    cancelDeletion: os.tenants.cancelDeletion.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      await cancelTenantDeletion(context.rt, staffUserId, input.id, context.meta);
      return { ok: true };
    }),
    restoreDeleted: os.tenants.restoreDeleted.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return restoreDeletedTenant(
        context.rt,
        staffUserId,
        { tenantId: input.id, confirmSlug: input.confirmSlug, ...(input.reason !== undefined ? { reason: input.reason } : {}) },
        context.meta,
      );
    }),
    resetPreview: os.tenants.resetPreview.use(requireStaff("platform_owner")).handler(({ context }) =>
      previewPlatformReset(context.rt, actor(context)),
    ),
    resetAll: os.tenants.resetAll.use(requireStaff("platform_owner")).handler(({ context, input }) =>
      resetPlatformData(context.rt, actor(context), input, context.meta),
    ),
    purge: os.tenants.purge.use(requireStaff("platform_owner")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      const res = await approveTenantPurge(context.rt, staffUserId, { tenantId: input.id, confirmSlug: input.confirmSlug }, context.meta);
      return { ok: true, alreadyApproved: res.alreadyApproved };
    }),
    export: os.tenants.export.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return runStoreExport(context.rt, input.id, staffUserId, { meta: context.meta });
    }),
  },
  domains: {
    list: os.domains.list.use(requirePlatformStaff).handler(({ context, input }) => listPlatformDomains(context.rt, input)),
    recheck: os.domains.recheck.use(requireStaff("platform_admin")).handler(({ context, input }) => recheckStoreDomain(context.rt, actor(context), input, context.meta)),
    setPrimary: os.domains.setPrimary.use(requireStaff("platform_admin")).handler(({ context, input }) => setStorePrimaryDomain(context.rt, actor(context), input, context.meta)),
  },
  ledger: {
    storeTransactions: os.ledger.storeTransactions.use(requirePlatformStaff).handler(({ context, input }) => listPlatformStoreTransactions(context.rt, input)),
  },
  plans: {
    list: os.plans.list.use(requirePlatformStaff).handler(({ context }) => listPlatformPlans(context.rt)),
    editor: os.plans.editor.use(requirePlatformStaff).handler(({ context }) => getPlanEditor(context.rt)),
    updatePlan: os.plans.updatePlan.use(requireStaff("platform_admin")).handler(({ context, input }) => updatePlan(context.rt, actor(context), input, context.meta)),
    saveCompare: os.plans.saveCompare.use(requireStaff("platform_admin")).handler(({ context, input }) => savePlanCompareRows(context.rt, actor(context), input.rows, context.meta)),
    invoices: os.plans.invoices.use(requirePlatformStaff).handler(({ context, input }) => listPlatformInvoices(context.rt, input)),
    listRequests: os.plans.listRequests.use(requirePlatformStaff).handler(({ context, input }) => {
      const staffUserId = actor(context);
      return listPlatformPlanChangeRequests(context.rt, staffUserId, input?.status);
    }),
    decideRequest: os.plans.decideRequest.use(requireStaff("platform_admin")).handler(({ context, input }) => {
      const staffUserId = actor(context);
      return decidePlatformPlanChangeRequest(context.rt, staffUserId, input, context.meta);
    }),
  },
  signups: {
    list: os.signups.list.use(requirePlatformStaff).handler(({ context, input }) => listPlatformSignups(context.rt, input)),
  },
  templates: {
    list: os.templates.list.use(requirePlatformStaff).handler(({ context }) => {
      return listThemeTemplates(context.rt, actor(context));
    }),
    get: os.templates.get.use(requirePlatformStaff).handler(({ context, input }) => {
      return getThemeTemplate(context.rt, actor(context), input.code);
    }),
    create: os.templates.create.use(requireStaff("platform_admin")).handler(({ context, input }) => {
      return createThemeTemplate(context.rt, actor(context), input, context.meta);
    }),
    importPackage: os.templates.importPackage.use(requireStaff("platform_admin")).handler(({ context, input }) => {
      return importThemePackage(context.rt, actor(context), input.theme, context.meta);
    }),
    saveDraft: os.templates.saveDraft.use(requireStaff("platform_admin")).handler(({ context, input }) => {
      return saveThemeTemplateDraft(
        context.rt,
        actor(context),
        { code: input.code, pages: input.pages as never, tokens: input.tokens },
        context.meta,
      );
    }),
    publish: os.templates.publish.use(requireStaff("platform_admin")).handler(({ context, input }) => {
      return publishThemeTemplate(context.rt, actor(context), input.code, context.meta);
    }),
    createPreview: os.templates.createPreview.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const p = await createThemePreview(context.rt, actor(context), input, context.meta);
      // Previews are served by the storefront app on the platform's marketing host.
      const base = (process.env.PREVIEW_BASE_URL || `https://${process.env.MARKETING_HOST || process.env.PLATFORM_DOMAIN || "bcom.si"}`).replace(/\/+$/, "");
      return { code: p.code, url: `${base}/preview/${p.code}`, expiresAt: p.expiresAt, pages: p.pages };
    }),
    delete: os.templates.delete.use(requireStaff("platform_admin")).handler(({ context, input }) => {
      return deleteThemeTemplate(context.rt, actor(context), input.code, context.meta);
    }),
    updateMeta: os.templates.updateMeta.use(requireStaff("platform_admin")).handler(({ context, input }) => {
      return updateThemeTemplateMeta(context.rt, actor(context), input, context.meta);
    }),
  },
  search: {
    // Any staff role; the service drops the types the role may not read.
    global: os.search.global.use(requirePlatformStaff).handler(async ({ context, input }) => {
      try {
        return await searchPlatformRecords(context.rt, actor(context), input);
      } catch (err) {
        if (err instanceof RateLimitExceededError) throw new ORPCError("TOO_MANY_REQUESTS", { message: err.message, data: { retryAfter: err.retryAfter } });
        throw err;
      }
    }),
  },
  support: {
    list: os.support.list.use(requirePlatformStaff).handler(async ({ context, input }) => {
      return listPlatformSupportSessions(context.rt, input?.tenantId, input?.search);
    }),
    start: os.support.start.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return startSupportSession(context.rt, staffUserId, input, context.meta);
    }),
    extend: os.support.extend.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return extendSupportSession(context.rt, staffUserId, input.id, context.meta);
    }),
    elevateWrite: os.support.elevateWrite.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return confirmSupportSessionWriteAccess(context.rt, staffUserId, input.id, context.meta);
    }),
    end: os.support.end.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return endSupportSession(context.rt, staffUserId, input.id, context.meta);
    }),
  },
  quotas: {
    list: os.quotas.list.use(requirePlatformStaff).handler(({ context }) => listPlatformQuotaDefinitions(context.rt)),
    matrix: os.quotas.matrix.use(requirePlatformStaff).handler(({ context }) => getPlatformQuotaMatrix(context.rt)),
    createTier: os.quotas.createTier.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return createPlatformQuotaTier(context.rt, staffUserId, input, context.meta);
    }),
    updateTier: os.quotas.updateTier.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return updatePlatformQuotaTier(context.rt, staffUserId, input, context.meta);
    }),
    deactivateTier: os.quotas.deactivateTier.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return deactivatePlatformQuotaTier(context.rt, staffUserId, input.code, context.meta);
    }),
    deleteTier: os.quotas.deleteTier.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return deletePlatformQuotaTier(context.rt, staffUserId, input.code, context.meta);
    }),
    updateLimits: os.quotas.updateLimits.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return updatePlatformQuotaLimits(context.rt, staffUserId, input, context.meta);
    }),
    updateDefinition: os.quotas.updateDefinition.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return updatePlatformQuotaDefinition(context.rt, staffUserId, input, context.meta);
    }),
  },
  features: {
    list: os.features.list.use(requirePlatformStaff).handler(({ context }) => listPlatformFeatureFlags(context.rt)),
    update: os.features.update.use(requireStaff("platform_admin")).handler(({ context, input }) =>
      updatePlatformFeatureFlag(context.rt, actor(context), input, context.meta),
    ),
    retire: os.features.retire.use(requireStaff("platform_admin")).handler(({ context, input }) =>
      retirePlatformFeatureFlag(context.rt, actor(context), input, context.meta),
    ),
    restore: os.features.restore.use(requireStaff("platform_owner")).handler(({ context, input }) =>
      restorePlatformFeatureFlag(context.rt, actor(context), input, context.meta),
    ),
  },
  marketplace: {
    list: os.marketplace.list.use(requirePlatformStaff).handler(({ context }) => listPlatformApps(context.rt, actor(context))),
    update: os.marketplace.update.use(requireStaff("platform_admin")).handler(({ context, input }) => updatePlatformApp(context.rt, actor(context), input.key, input, context.meta)),
    pincodeStatus: os.marketplace.pincodeStatus.use(requirePlatformStaff).handler(({ context }) => getPincodeDirectoryStatus(context.rt, actor(context))),
    importPincodes: os.marketplace.importPincodes.use(requireStaff("platform_admin")).handler(({ context, input }) => importPincodesFromJson(context.rt, actor(context), input.data, context.meta)),
    setSuspended: os.marketplace.setSuspended
      .use(requireStaff("platform_admin"))
      .handler(({ context, input }) => setTenantAppSuspended(context.rt, actor(context), input.tenantId, input.key, input.suspended, context.meta)),
  },
  refunds: {
    invoices: os.refunds.invoices.use(requirePlatformStaff).handler(({ context }) => listRefundableInvoices(context.rt, actor(context))),
    list: os.refunds.list.use(requirePlatformStaff).handler(({ context }) => listRefunds(context.rt, actor(context))),
    create: os.refunds.create.use(requireStaff("platform_owner")).handler(({ context, input }) => createRefund(context.rt, actor(context), input, context.meta)),
    check: os.refunds.check.use(requireStaff("platform_owner")).handler(({ context, input }) => checkRefund(context.rt, actor(context), input.id, context.meta)),
  },
  billingTest: {
    get: os.billingTest.get.use(requireStaff("platform_owner")).handler(({ context }) => getBillingTest(context.rt, actor(context))),
    save: os.billingTest.save.use(requireStaff("platform_owner")).handler(({ context, input }) => saveBillingTestPlan(context.rt, actor(context), input, context.meta)),
    setLock: os.billingTest.setLock.use(requireStaff("platform_owner")).handler(({ context, input }) => setLiveTestLock(context.rt, actor(context), input.locked, context.meta)),
  },
  billingReset: {
    preview: os.billingReset.preview.use(requireStaff("platform_owner")).handler(({ context }) => previewBillingReset(context.rt, actor(context))),
    run: os.billingReset.run.use(requireStaff("platform_owner")).handler(({ context, input }) => runBillingReset(context.rt, actor(context), input, context.meta)),
  },
  changelog: {
    list: os.changelog.list.use(requireStaff("platform_admin")).handler(({ context }) => listChangelogForStaff(context.rt, actor(context))),
    create: os.changelog.create.use(requireStaff("platform_admin")).handler(({ context, input }) => createChangelogEntry(context.rt, actor(context), input, context.meta)),
    update: os.changelog.update.use(requireStaff("platform_admin")).handler(({ context, input }) => updateChangelogEntry(context.rt, actor(context), input, context.meta)),
    publish: os.changelog.publish.use(requireStaff("platform_admin")).handler(({ context, input }) => publishChangelogEntry(context.rt, actor(context), input, context.meta)),
    unpublish: os.changelog.unpublish.use(requireStaff("platform_admin")).handler(({ context, input }) => unpublishChangelogEntry(context.rt, actor(context), input.id, context.meta)),
    delete: os.changelog.delete.use(requireStaff("platform_admin")).handler(({ context, input }) => deleteChangelogEntry(context.rt, actor(context), input.id, context.meta)),
  },
  marketplaceSellers: {
    listReviews: os.marketplaceSellers.listReviews.use(requirePlatformStaff).handler(({ context }) => listMarketplaceReviews(context.rt, actor(context))),
    setReviewHidden: os.marketplaceSellers.setReviewHidden.use(requireStaff("platform_admin")).handler(({ context, input }) => setMarketplaceReviewHidden(context.rt, actor(context), input, context.meta).catch((e) => {
      throw mapPlatformError(e);
    })),
    listSellers: os.marketplaceSellers.listSellers.use(requirePlatformStaff).handler(({ context, input }) => listMarketplaceSellers(context.rt, actor(context), input?.status)),
    review: os.marketplaceSellers.review.use(requireStaff("platform_admin")).handler(({ context, input }) => reviewMarketplaceSeller(context.rt, actor(context), input, context.meta).catch((e) => {
      throw mapPlatformError(e);
    })),
  },
  compliance: {
    list: os.compliance.list.use(requirePlatformStaff).handler(({ context, input }) => listComplianceForReview(context.rt, actor(context), input?.status)),
    certificate: os.compliance.certificate.use(requireStaff("platform_admin")).handler(({ context, input }) => getCertificateForReview(context.rt, actor(context), input.id, undefined, context.meta).catch((e) => {
      throw mapPlatformError(e);
    })),
    review: os.compliance.review.use(requireStaff("platform_admin")).handler(({ context, input }) => reviewCompliance(context.rt, actor(context), input, context.meta).catch((e) => {
      throw mapPlatformError(e);
    })),
  },
  promotions: {
    list: os.promotions.list.use(requirePlatformStaff).handler(({ context }) => listPromotions(context.rt, actor(context))),
    create: os.promotions.create.use(requireStaff("platform_owner")).handler(({ context, input }) => createPromotion(context.rt, actor(context), input, context.meta)),
    update: os.promotions.update.use(requireStaff("platform_owner")).handler(({ context, input }) => updatePromotion(context.rt, actor(context), input, context.meta)),
    setArchived: os.promotions.setArchived.use(requireStaff("platform_owner")).handler(({ context, input }) => setPromotionArchived(context.rt, actor(context), input, context.meta)),
    delete: os.promotions.delete.use(requireStaff("platform_owner")).handler(({ context, input }) => deletePromotion(context.rt, actor(context), input, context.meta)),
    listStores: os.promotions.listStores.use(requirePlatformStaff).handler(({ context, input }) => listPromotionStores(context.rt, actor(context), input.id)),
    listForTenant: os.promotions.listForTenant.use(requirePlatformStaff).handler(({ context, input }) => listTenantPromotions(context.rt, actor(context), input.tenantId)),
    grant: os.promotions.grant.use(requireStaff("platform_owner")).handler(({ context, input }) => grantPromotion(context.rt, actor(context), input, context.meta)),
    subscription: os.promotions.subscription.use(requirePlatformStaff).handler(({ context, input }) => getTenantSubscriptionState(context.rt, actor(context), input.tenantId)),
    cancelSubscription: os.promotions.cancelSubscription.use(requireStaff("platform_owner")).handler(({ context, input }) => cancelStoreSubscription(context.rt, actor(context), input.tenantId, context.meta)),
    cancelGrant: os.promotions.cancelGrant.use(requireStaff("platform_owner")).handler(({ context, input }) => cancelTenantPromotion(context.rt, actor(context), input, context.meta)),
    quote: os.promotions.quote.use(requirePlatformStaff).handler(({ context, input }) => quotePromotionTerm(context.rt, actor(context), input)),
  },
  staff: {
    list: os.staff.list.use(requireStaff("platform_admin")).handler(async ({ context }) => {
      const staffUserId = actor(context);
      return listPlatformStaffMembers(context.rt, staffUserId);
    }),
    invite: os.staff.invite.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return invitePlatformStaffMember(context.rt, staffUserId, input, context.meta);
    }),
    updateRole: os.staff.updateRole.use(requireStaff("platform_owner")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return updatePlatformStaffRole(context.rt, staffUserId, input.userId, input.role, context.meta);
    }),
    deactivate: os.staff.deactivate.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return deactivatePlatformStaffMember(context.rt, staffUserId, input.userId, context.meta);
    }),
    reactivate: os.staff.reactivate.use(requireStaff("platform_owner")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return reactivatePlatformStaffMember(context.rt, staffUserId, input.userId, context.meta);
    }),
  },
  access: {
    overview: os.access.overview.use(requireStaff("platform_admin")).handler(({ context }) => getAccessOverview(context.rt, actor(context))),
    people: os.access.people.use(requireStaff("platform_admin")).handler(({ context, input }) => listAccessPeople(context.rt, actor(context), input)),
    person: os.access.person.use(requireStaff("platform_admin")).handler(({ context, input }) => getAccessPerson(context.rt, actor(context), input.userId)),
    agents: os.access.agents.use(requireStaff("platform_admin")).handler(({ context, input }) => listAccessAgents(context.rt, actor(context), input)),
    events: os.access.events.use(requireStaff("platform_admin")).handler(({ context, input }) => listAccessEvents(context.rt, actor(context), input)),
    signOut: os.access.signOut.use(requireStaff("platform_admin")).handler(({ context, input }) => signOutPerson(context.rt, actor(context), input.userId, context.meta)),
    suspend: os.access.suspend.use(requireStaff("platform_admin")).handler(({ context, input }) => suspendPerson(context.rt, actor(context), input, context.meta)),
    restore: os.access.restore.use(requireStaff("platform_admin")).handler(({ context, input }) => restorePerson(context.rt, actor(context), input.userId, context.meta)),
    resetAuthenticator: os.access.resetAuthenticator.use(requireStaff("platform_admin")).handler(({ context, input }) => resetPersonAuthenticator(context.rt, actor(context), input, context.meta)),
    revokeAgent: os.access.revokeAgent.use(requireStaff("platform_admin")).handler(({ context, input }) => revokeAgentConnection(context.rt, actor(context), input.connectionId, context.meta)),
  },
  account: {
    get: os.account.get.use(requirePlatformStaff).handler(({ context }) => getPlatformAccount(context.rt, actor(context))),
    update: os.account.update.use(requirePlatformStaff).handler(({ context, input }) => updatePlatformAccount(context.rt, actor(context), input, context.meta)),
    sessions: os.account.sessions.use(requirePlatformStaff).handler(({ context }) => listSessions(context.rt, actor(context), context.session?.sessionId)),
    revokeSession: os.account.revokeSession.use(requirePlatformStaff).handler(({ context, input }) => revokePlatformSession(context.rt, actor(context), input.id, context.session?.sessionId, context.meta)),
    revokeOtherSessions: os.account.revokeOtherSessions.use(requirePlatformStaff).handler(({ context }) => revokeOtherPlatformSessions(context.rt, actor(context), context.session?.sessionId, context.meta)),
    securityEvents: os.account.securityEvents.use(requirePlatformStaff).handler(({ context }) => listSecurityEvents(context.rt, actor(context))),
    activity: os.account.activity.use(requirePlatformStaff).handler(({ context }) => listMyPlatformActivity(context.rt, actor(context))),
  },
  audit: {
    list: os.audit.list.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return listPlatformAuditLogs(context.rt, staffUserId, input);
    }),
    archive: os.audit.archive.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return archivePlatformAuditLogs(context.rt, staffUserId, input.ids, context.meta);
    }),
    unarchive: os.audit.unarchive.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return unarchivePlatformAuditLogs(context.rt, staffUserId, input.ids, context.meta);
    }),
    exportCsv: os.audit.exportCsv.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      const csv = await exportPlatformAuditLogsCsv(context.rt, staffUserId, input);
      return { csv };
    }),
  },
  email: {
    get: os.email.get.use(requirePlatformStaff).handler(async ({ context }) => {
      const staffUserId = actor(context);
      return getPlatformEmailSettings(context.rt, staffUserId);
    }),
    update: os.email.update.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return updatePlatformEmailSettings(context.rt, staffUserId, input, context.meta);
    }),
    sendTest: os.email.sendTest.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return sendPlatformTestEmail(context.rt, staffUserId, input.toEmail, context.meta);
    }),
    recentDeliveries: os.email.recentDeliveries.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return listRecentEmailDeliveries(context.rt, staffUserId, input);
    }),
  },
  notifications: {
    matrix: os.notifications.matrix.use(requirePlatformStaff).handler(({ context }) => getNotificationMatrix(context.rt, actor(context))),
    updateRule: os.notifications.updateRule.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      await updateNotificationRule(context.rt, actor(context), input, context.meta);
      return { ok: true as const };
    }),
    branding: os.notifications.branding.use(requirePlatformStaff).handler(({ context }) => getPlatformEmailBranding(context.rt, actor(context))),
    updateBranding: os.notifications.updateBranding.use(requireStaff("platform_admin")).handler(({ context, input }) => updatePlatformEmailBranding(context.rt, actor(context), input, context.meta)),
    previewBranding: os.notifications.previewBranding.use(requirePlatformStaff).handler(({ context, input }) => previewPlatformBranding(context.rt, actor(context), input)),
    inbox: os.notifications.inbox.use(requirePlatformStaff).handler(({ context }) => listPlatformInbox(context.rt, actor(context))),
    markInbox: os.notifications.markInbox.use(requirePlatformStaff).handler(async ({ context, input }) => {
      await markPlatformInbox(context.rt, actor(context), input);
      return { ok: true as const };
    }),
  },
  storage: {
    list: os.storage.list.use(requirePlatformStaff).handler(async ({ context }) => {
      const staffUserId = actor(context);
      return listPlatformStorageConnections(context.rt, staffUserId);
    }),
    get: os.storage.get.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return getPlatformStorageConnection(context.rt, staffUserId, input.id);
    }),
    create: os.storage.create.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return createPlatformStorageConnection(context.rt, staffUserId, input, context.meta);
    }),
    update: os.storage.update.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return updatePlatformStorageConnection(context.rt, staffUserId, input, context.meta);
    }),
    activate: os.storage.activate.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return activatePlatformStorageConnection(context.rt, staffUserId, input.id, context.meta);
    }),
    test: os.storage.test.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return testPlatformStorageConnection(context.rt, staffUserId, input.id, context.meta);
    }),
    stats: os.storage.stats.use(requirePlatformStaff).handler(async ({ context }) => {
      const staffUserId = actor(context);
      return getPlatformStorageStats(context.rt, staffUserId);
    }),
    delete: os.storage.delete.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return deletePlatformStorageConnection(context.rt, staffUserId, input.id, context.meta);
    }),
  },
  integrations: {
    billingSettings: os.integrations.billingSettings.use(requirePlatformStaff).handler(async ({ context }) => {
      const staffUserId = actor(context);
      return getPlatformBillingSettings(context.rt, staffUserId);
    }),
    billingPlans: os.integrations.billingPlans.use(requirePlatformStaff).handler(async ({ context }) => {
      const staffUserId = actor(context);
      return listBillingPlans(context.rt, staffUserId);
    }),
    syncBillingPlans: os.integrations.syncBillingPlans.use(requireStaff("platform_owner")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return syncBillingPlans(context.rt, staffUserId, context.meta, undefined, input?.currency ? { currency: input.currency } : {});
    }),
    updateBillingSettings: os.integrations.updateBillingSettings.use(requireStaff("platform_owner")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return updatePlatformBillingSettings(context.rt, staffUserId, input, context.meta);
    }),
    testBillingConnection: os.integrations.testBillingConnection.use(requireStaff("platform_owner")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return testPlatformBillingConnection(context.rt, staffUserId, input, context.meta);
    }),
    paymentProviders: os.integrations.paymentProviders.use(requirePlatformStaff).handler(async ({ context }) => {
      const staffUserId = actor(context);
      return listPlatformPaymentProviders(context.rt, staffUserId);
    }),
    updatePaymentProvider: os.integrations.updatePaymentProvider.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return updatePlatformPaymentProvider(context.rt, staffUserId, input, context.meta);
    }),
    authOverview: os.integrations.authOverview.use(requirePlatformStaff).handler(async ({ context }) => {
      return getPlatformAuthOverview(context.rt, actor(context));
    }),
    updateGoogleAuth: os.integrations.updateGoogleAuth.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      return updatePlatformGoogleSettings(context.rt, actor(context), input, context.meta);
    }),
    setGoogleClient: os.integrations.setGoogleClient.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      return setPlatformGoogleClient(context.rt, actor(context), input, context.meta);
    }),
    testGoogleClient: os.integrations.testGoogleClient.use(requireStaff("platform_admin")).handler(async ({ context }) => {
      return testPlatformGoogleClient(context.rt, actor(context), context.meta);
    }),
    overview: os.integrations.overview.use(requirePlatformStaff).handler(async ({ context }) => {
      const staffUserId = actor(context);
      return getPlatformIntegrationsOverview(context.rt, staffUserId);
    }),
    channelStats: os.integrations.channelStats.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return getPlatformChannelStats(context.rt, staffUserId, input);
    }),
    channelTransactions: os.integrations.channelTransactions.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return getPlatformChannelTransactions(context.rt, staffUserId, input);
    }),
    listProviders: os.integrations.listProviders.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return listPlatformChannelProviders(context.rt, staffUserId, input.channel);
    }),
    createProvider: os.integrations.createProvider.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return createPlatformChannelProvider(context.rt, staffUserId, input, context.meta);
    }),
    updateProvider: os.integrations.updateProvider.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return updatePlatformChannelProvider(context.rt, staffUserId, input, context.meta);
    }),
    deleteProvider: os.integrations.deleteProvider.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return deletePlatformChannelProvider(context.rt, staffUserId, input.id, context.meta);
    }),
    setDefaultProvider: os.integrations.setDefaultProvider.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return setDefaultPlatformChannelProvider(context.rt, staffUserId, input.id, context.meta);
    }),
    testProvider: os.integrations.testProvider.use(requirePlatformStaff).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return testPlatformChannelProvider(context.rt, staffUserId, input, context.meta);
    }),
  },
  settings: {
    get: os.settings.get.use(requirePlatformStaff).handler(async ({ context }) => {
      const staffUserId = actor(context);
      return getPlatformSettings(context.rt, staffUserId);
    }),
    update: os.settings.update.use(requireStaff("platform_owner")).handler(async ({ context, input }) => {
      const staffUserId = actor(context);
      return updatePlatformSettings(context.rt, staffUserId, input, context.meta);
    }),
    getLoginPanel: os.settings.getLoginPanel.use(requirePlatformStaff).handler(async ({ context }) => {
      return getLoginPanelForStaff(context.rt, actor(context));
    }),
    updateLoginPanel: os.settings.updateLoginPanel.use(requireStaff("platform_admin")).handler(async ({ context, input }) => {
      return updateLoginPanel(context.rt, actor(context), input, context.meta);
    }),
  },
  mobileApps: {
    list: os.mobileApps.list.use(requirePlatformStaff).handler(async ({ context }) => listMobileApps(context.rt, actor(context))),
    save: os.mobileApps.save.use(requireStaff("platform_admin")).handler(async ({ context, input }) => saveMobileApp(context.rt, actor(context), input, context.meta)),
  },
  branding: {
    get: os.branding.get.use(requirePlatformStaff).handler(async ({ context }) => getPlatformBrand(context.rt, actor(context))),
    update: os.branding.update.use(requireStaff("platform_admin")).handler(async ({ context, input }) =>
      updatePlatformBrand(context.rt, actor(context), input, context.meta),
    ),
    history: os.branding.history.use(requirePlatformStaff).handler(async ({ context }) => listPlatformBrandVersions(context.rt, actor(context))),
    restore: os.branding.restore.use(requireStaff("platform_admin")).handler(async ({ context, input }) =>
      restorePlatformBrand(context.rt, actor(context), input.version, context.meta),
    ),
  },
});

type Env = { Variables: { log: Logger } };

/** Better Auth session for the platform cookie, or null. The cookie prefix keeps store cookies out of this path. */
async function readPlatformSession(rt: Runtime, headers: Headers): Promise<{ user: { id: string; email: string; name: string | null }; createdAt: Date; sessionId: string } | null> {
  const cookieHeader = headers.get("cookie") ?? "";
  if (!cookieHeader.includes(PLATFORM_COOKIE_PREFIX)) return null;
  try {
    const result = await getPlatformAuth(rt).api.getSession({ headers });
    if (!result) return null;
    return {
      user: { id: result.user.id, email: result.user.email, name: result.user.name ?? null },
      createdAt: new Date(result.session.createdAt),
      sessionId: result.session.id,
    };
  } catch {
    return null;
  }
}

export function createApp(rt: Runtime, rootLog: Logger, contentRt?: Runtime) {
  const logError = (error: unknown) => rootLog.error({ err: error }, "platform api error");
  const rpc = new RPCHandler(platformRouter, { interceptors: [onError(logError)] });
  const openapi = new OpenAPIHandler(platformRouter, { interceptors: [onError(logError)] });

  const app = new Hono<Env>();
  // Plain routes (PDFs, downloads, uploads) have no oRPC error handler: without this a failure answered 500 and nobody heard of it.
  app.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    Sentry.captureException(err);
    (c.get("log") ?? rootLog).error({ err, path: c.req.path }, "platform route failed");
    return c.text("Internal Server Error", 500);
  });
  const allowedOrigins = platformAllowedOrigins();

  // CORS: exact Super Admin origins only. Tenant stores live on other *.bcom.si subdomains and must never be
  // able to make credentialed calls here.
  // JSON API only: nosniff, no framing, no referrer, HSTS (audit A7-01). Cross-origin resource policy is left off: the Super Admin
  // SPA reads these responses cross-origin through CORS, which the exact-origin list below already controls.
  app.use("*", secureHeaders({ crossOriginResourcePolicy: false, strictTransportSecurity: "max-age=31536000", referrerPolicy: "no-referrer" }));

  app.use(
    "*",
    cors({
      origin: (origin) => (origin && allowedOrigins.includes(origin) ? origin : null),
      credentials: true,
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "X-Request-Id"],
      exposeHeaders: ["X-Request-Id"],
    }),
  );

  // A request body is capped while it streams, not only by its Content-Length header (a chunked body has none), so one request
  // cannot make the process buffer without limit (audit A5-01). The media upload route gets room for the file plus form overhead.
  const tooLarge = (c: Context) => c.json({ error: "Request too large" }, 413);
  const jsonLimit = bodyLimit({ maxSize: 6 * 1024 * 1024, onError: tooLarge });
  const uploadLimit = bodyLimit({ maxSize: MAX_MEDIA_BYTES + 1024 * 1024, onError: tooLarge });
  app.use("*", (c, next) => (c.req.path === "/api/marketing/media/upload" ? uploadLimit(c, next) : jsonLimit(c, next)));

  app.use("*", async (c, next) => {
    const requestId = resolveRequestId(c.req.header("x-request-id"));
    c.set("log", requestLogger(rootLog, requestId));
    await next();
    c.header("x-request-id", requestId);
  });

  // CSRF: every state-changing request must carry an allowed Origin (browsers always send one on cross-origin and
  // same-site POSTs). A request from a tenant storefront page or from no origin at all is refused.
  app.use("*", async (c, next) => {
    const m = c.req.method;
    if (m !== "GET" && m !== "HEAD" && m !== "OPTIONS") {
      const origin = c.req.header("origin");
      if (!origin || !allowedOrigins.includes(origin)) {
        return c.json({ error: "Forbidden: request origin not allowed" }, 403);
      }
    }
    await next();
  });

  // Better Auth endpoints for platform_staff (sign-in, two-factor enrolment and verification, sign-out)
  /** Public, secret-free Google sign-in config for the Super Admin login page. */
  app.get("/api/platform/google-signin", async (c) => {
    return c.json(await getPublicGoogleSignin(rt._db.db), 200, { "cache-control": "no-store" });
  });

  app.all("/api/auth/*", async (c) => {
    await ensurePlatformAuthFresh(rt);
    const req = await withClientIp(c.req.raw, getClientIp(c.req.raw.headers));
    const path = new URL(req.url).pathname;
    if (req.method === "POST" && path.endsWith("/change-password")) {
      const res = await getPlatformAuth(rt).handler(req);
      if (res.status === 200) {
        const session = await readPlatformSession(rt, c.req.raw.headers);
        if (session?.user?.id) {
          await recordPlatformAccountChange(rt, session.user.id, "password_changed", { ip: getClientIp(req.headers), userAgent: req.headers.get("user-agent") ?? undefined });
        }
        if (session?.user?.email) {
          const email = session.user.email;
          const superadminUrl = platformAllowedOrigins()[0] ?? "https://superadmin.bcom.si";
          queueMicrotask(async () => {
            try {
              const brand = await platformEmailBrand(rt._db.db, superadminUrl, "Brand Sewa Platform");
              const { html, text } = renderEmail("password_changed", brand, {}, "Your password was changed");
              await sendPlatformEmail(rt._db.db, {
                to: email,
                subject: "Your password was changed",
                html,
                text,
                fromName: "Brand Sewa Platform",
                template: "password_changed",
              });
            } catch (err) {
              platformAuthLogger.error({ err, email }, "Failed to send platform password changed email");
            }
          });
        }
      }
      return res;
    }
    // Backup codes made through Better Auth: leave an audit row and a security event (same as the staff admin).
    if (req.method === "POST" && path.endsWith("/two-factor/generate-backup-codes")) {
      const before = await readPlatformSession(rt, req.headers);
      const res = await getPlatformAuth(rt).handler(req);
      if (res.ok && before) {
        await recordPlatformAccountChange(rt, before.user.id, "backup_codes_regenerated", { ip: getClientIp(req.headers), userAgent: req.headers.get("user-agent") ?? undefined });
      }
      return res;
    }
    // The second step of a sign-in (a session that already exists means the authenticator is being enrolled, not signing in).
    if (req.method === "POST" && /\/two-factor\/(verify-totp|verify-backup-code)$/.test(path)) {
      const before = await readPlatformSession(rt, req.headers);
      const res = await getPlatformAuth(rt).handler(req);
      if (res.ok && !before) {
        const body = (await res.clone().json().catch(() => ({}))) as { user?: { id?: string } };
        if (body.user?.id) await recordSecurityEvent(rt._db.db, { userId: body.user.id, type: "sign_in", ip: getClientIp(req.headers), userAgent: req.headers.get("user-agent") });
      }
      return res;
    }
    return getPlatformAuth(rt).handler(req);
  });

  /** Where this login stands: signed in? platform staff? MFA enrolled/complete? Usable before MFA is complete. */
  app.get("/api/platform/me", async (c) => {
    const session = await readPlatformSession(rt, c.req.raw.headers);
    if (!session) return c.json({ authenticated: false });
    const status = await getPlatformLoginStatus(rt, session.user.id, session.createdAt);
    return c.json({ authenticated: true, userId: session.user.id, email: session.user.email, name: session.user.name, ...status });
  });

  /**
   * Called after the first TOTP code was verified. Stamps enrolment as complete and ends every session of the user, so
   * the next sign-in is password + authenticator code.
   */
  app.post("/api/platform/mfa/complete", async (c) => {
    const session = await readPlatformSession(rt, c.req.raw.headers);
    if (!session) return c.json({ error: "Unauthorized: sign in first" }, 401);
    try {
      await completePlatformMfaEnrollment(rt, session.user.id, {
        ip: getClientIp(c.req.raw.headers),
        userAgent: c.req.header("user-agent"),
        requestId: resolveRequestId(c.req.header("x-request-id")),
      });
      return c.json({ ok: true, signInAgain: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed";
      return c.json({ error: message.replace(/^[A-Za-z ]+:\s*/, "") }, message.startsWith("Forbidden") ? 403 : 409);
    }
  });

  /** Public: accept a platform staff invitation (rate limited per IP and per token). */
  app.post("/api/platform/staff/accept-invitation", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { token?: string; password?: string; name?: string };
    if (!body.token || !body.password) return c.json({ error: "Token and password are required" }, 400);
    const ip = getClientIp(c.req.raw.headers);
    const limit = await checkInviteAcceptRateLimit(rt._db.db, ip, body.token);
    if (!limit.allowed) return c.json({ error: "Too many attempts. Please try again later." }, 429);
    try {
      const res = await acceptPlatformStaffInvitation(
        rt,
        { token: body.token, password: body.password, name: body.name },
        { ip, userAgent: c.req.header("user-agent"), requestId: resolveRequestId(c.req.header("x-request-id")) },
      );
      return c.json(res);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : "Failed to accept invitation" }, 400);
    }
  });

  /**
   * Export download. Needs BOTH a signed, expiring link (handed only to an authenticated admin) AND a current platform
   * session with MFA and the admin role; the download is audited.
   */
  app.get("/api/platform/exports/:exportId/download", async (c) => {
    const exportId = c.req.param("exportId");
    const expires = Number(c.req.query("expires") ?? 0);
    const signature = c.req.query("signature") ?? "";

    let signatureOk: boolean;
    try {
      signatureOk = verifyExportSignature(exportId, expires, signature);
    } catch {
      return c.text("Export downloads are not configured", 503);
    }
    if (!signatureOk) return c.text("Unauthorized or expired export download link", 401);

    const session = await readPlatformSession(rt, c.req.raw.headers);
    if (!session) return c.text("Unauthorized: sign in to download", 401);
    let staff: PlatformStaffIdentity;
    try {
      staff = await assertPlatformStaff(rt, session.user.id, { createdAt: session.createdAt });
      assertRoleAtLeast(staff.role, "platform_admin", "downloading an export");
    } catch {
      return c.text("Forbidden", 403);
    }

    const file = await readExportArchive(rt, exportId);
    if (!file) return c.text("Export not found or expired", 404);

    await recordExportDownload(rt, staff.userId, { exportId, tenantId: file.tenantId, sha256: file.sha256 }, { ip: getClientIp(c.req.raw.headers), userAgent: c.req.header("user-agent") });

    return c.body(new Uint8Array(file.data), 200, {
      "Content-Type": file.contentType,
      "Content-Disposition": `attachment; filename="store-export-${file.tenantId}-${exportId}.json.gz"`,
      "X-Content-SHA256": file.sha256,
      "Cache-Control": "no-store",
    });
  });

  /**
   * A merchant's platform invoice as a PDF for Super Admin: shown in the browser by default, `?download=1` saves it. Same
   * session and MFA rules as the invoice list (any platform staff role may read it).
   */
  app.get("/api/platform/refunds/:id/credit-note", async (c) => {
    const session = await readPlatformSession(rt, c.req.raw.headers);
    if (!session) return c.text("Unauthorized: sign in first", 401);
    try {
      await assertPlatformStaff(rt, session.user.id, { createdAt: session.createdAt });
    } catch {
      return c.text("Forbidden", 403);
    }
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return c.text("Not found", 404);
    const data = await loadCreditNoteData(rt, id);
    if (!data) return c.text("Not found", 404);
    const pdf = await renderCreditNotePdf(data);
    return c.body(new Uint8Array(pdf), 200, { "content-type": "application/pdf", "content-disposition": `attachment; filename="${data.number.replaceAll("/", "-")}.pdf"` });
  });

  app.get("/api/platform/invoices/:id/pdf", async (c) => {
    const session = await readPlatformSession(rt, c.req.raw.headers);
    if (!session) return c.text("Unauthorized: sign in first", 401);
    try {
      await assertPlatformStaff(rt, session.user.id, { createdAt: session.createdAt });
    } catch {
      return c.text("Forbidden", 403);
    }
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return c.text("Not found", 404);
    const data = await loadPlatformInvoicePdfData(rt, id);
    if (!data) return c.text("Not found", 404);
    const pdf = await renderPlatformInvoicePdf(data);
    const name = `invoice-${data.number.replace(/[^A-Za-z0-9-]/g, "-")}.pdf`;
    return c.body(new Uint8Array(pdf), 200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${c.req.query("download") === "1" ? "attachment" : "inline"}; filename="${name}"`,
      "Cache-Control": "private, no-store",
    });
  });

  app.get("/health", async (c) => {
    const h = await checkHealth(rt);
    return c.json(h, h.db.ok ? 200 : 503);
  });

  const buildContext = async (c: { req: { raw: Request; header: (n: string) => string | undefined }; get: (k: "log") => Logger }): Promise<PlatformContext> => {
    const meta = {
      ip: getClientIp(c.req.raw.headers as Headers),
      userAgent: c.req.header("user-agent"),
      requestId: resolveRequestId(c.req.header("x-request-id")),
    };

    let session: PlatformContext["session"] = null;
    const testStaffId = c.req.header("x-test-staff-id");
    // Test-only bypass: needs an explicit flag AND a non-production environment. Off everywhere by default.
    if (testStaffId && process.env.ALLOW_TEST_AUTH === "1" && process.env.NODE_ENV !== "production") {
      session = { user: { id: testStaffId }, type: "platform_staff", createdAt: new Date() };
    } else {
      const s = await readPlatformSession(rt, c.req.raw.headers);
      if (s) session = { user: { id: s.user.id, email: s.user.email }, type: "platform_staff", createdAt: s.createdAt, sessionId: s.sessionId };
    }

    return { rt, contentRt, log: c.get("log"), session, meta };
  };

  // Fallback when the browser cannot PUT straight to storage: same rules as the Marketing procedures.
  app.post("/api/marketing/media/upload", async (c) => {
    const context = await buildContext(c);
    if (!context.session || !context.contentRt) return c.json({ error: "Unauthorized" }, 401);
    try {
      const staff = await assertPlatformStaff(rt, context.session.user.id, { createdAt: context.session.createdAt });
      assertRoleAtLeast(staff.role, "platform_admin", "this action");
      const siteId = await getPlatformSiteId(rt._db.db);
      if (!siteId) return c.json({ error: "Set up website content first" }, 412);
      const contentLength = Number.parseInt(c.req.header("content-length") ?? "", 10);
      if (!Number.isNaN(contentLength) && contentLength > MAX_MEDIA_BYTES + 512 * 1024) return c.json({ error: "File too large." }, 413);
      const body = await c.req.parseBody();
      const file = body["file"];
      if (!(file instanceof File)) return c.json({ error: "No file uploaded (field 'file' required)" }, 400);
      const fileBytes = Buffer.from(await file.arrayBuffer());
      const ctx = platformSiteContext(siteId, context.session.user.id, context.meta?.requestId);
      const replaceId = typeof body["replaceId"] === "string" ? body["replaceId"] : "";
      const result = replaceId
        ? await replaceMediaDirect(context.contentRt, ctx, { id: replaceId, fileBytes, filename: file.name, mime: file.type })
        : await uploadMediaDirect(context.contentRt, ctx, {
            fileBytes,
            filename: file.name || "upload.jpg",
            mime: file.type || "application/octet-stream",
            folder: typeof body["folder"] === "string" ? body["folder"] : "marketing",
            alt: typeof body["alt"] === "string" ? body["alt"] : undefined,
          });
      await writePlatformAudit(rt._db.db, context.session.user.id, "marketing.media.upload", "platform_site", siteId, siteId, {}, context.meta);
      return c.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload failed";
      return c.json({ error: message.replace(/^(Forbidden|Bad Request|Unauthorized):\s*/, "") }, message.startsWith("Forbidden") ? 403 : 400);
    }
  });

  app.all("/api/rpc/*", async (c, next) => {
    const context = await buildContext(c);
    const { matched, response } = await rpc.handle(c.req.raw, { prefix: "/api/rpc", context });
    if (matched) return c.newResponse(response.body, response);
    await next();
  });

  app.all("/rpc/*", async (c, next) => {
    const context = await buildContext(c);
    const { matched, response } = await rpc.handle(c.req.raw, { prefix: "/rpc", context });
    if (matched) return c.newResponse(response.body, response);
    await next();
  });

  app.all("/*", async (c, next) => {
    const context = await buildContext(c);
    const { matched, response } = await openapi.handle(c.req.raw, { context });
    if (matched) return c.newResponse(response.body, response);
    await next();
  });

  return app;
}
