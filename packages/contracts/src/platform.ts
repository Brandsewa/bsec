import { oc } from "@orpc/contract";
import { z } from "zod";
import { StoreBillingState } from "./platform-lists.ts";
import { PlanCompareRowInput, PlanEditorView, PlanUpdateInput } from "./plan-content.ts";

export const PlatformTenant = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  status: z.string(),
  planId: z.string().nullable().optional(),
  ownerEmail: z.string().nullable().optional(),
  trialEndsAt: z.string().nullable().optional(),
  suspendedReason: z.string().nullable().optional(),
  archivedAt: z.string().nullable().optional(),
  createdAt: z.string().optional(),
});
export type PlatformTenant = z.infer<typeof PlatformTenant>;

export const PlatformTenantDetail = z.object({
  overview: z.object({
    id: z.string(),
    /** Platform-wide running number; shown as BCSID-<nnnn>. */
    storeNumber: z.number().int().nullable().optional(),
    name: z.string(),
    slug: z.string(),
    status: z.string(),
    planId: z.string().nullable().optional(),
    planCode: z.string().nullable(),
    planName: z.string().nullable(),
    billing: StoreBillingState,
    tier: z.string(),
    country: z.string().nullable().optional(),
    currency: z.string().nullable().optional(),
    trialEndsAt: z.string().nullable().optional(),
    suspendedReason: z.string().nullable().optional(),
    archivedAt: z.string().nullable().optional(),
    createdAt: z.string(),
    owner: z.object({
      id: z.string(),
      email: z.string(),
      name: z.string().nullable().optional(),
    }).nullable().optional(),
  }),
  domains: z.array(z.object({
    id: z.string(),
    hostname: z.string(),
    type: z.string(),
    isPrimary: z.boolean(),
    status: z.string(),
    sslStatus: z.string().nullable().optional(),
  })),
  members: z.array(z.object({
    id: z.string(),
    userId: z.string(),
    name: z.string().nullable().optional(),
    email: z.string(),
    role: z.string(),
    status: z.string(),
    createdAt: z.string().optional(),
  })),
  billing: z.object({
    subscription: z.object({
      id: z.string(),
      status: z.string(),
      interval: z.string(),
      currentPeriodStart: z.string().optional(),
      currentPeriodEnd: z.string().optional(),
      paymentRequired: z.boolean().optional(),
      /** Set only when automatic payment exists at a gateway. */
      gateway: z.string().nullable(),
      paymentApproved: z.boolean(),
      cancelAt: z.string().nullable(),
      pastDueSince: z.string().nullable(),
      /** Per billing period after a running discount, in minor units of `currency`. */
      amount: z.number(),
      currency: z.enum(["INR", "USD"]),
    }).nullable(),
    invoices: z.array(z.object({
      id: z.string(),
      number: z.string(),
      amountPaise: z.number(),
      taxPaise: z.number(),
      currency: z.string(),
      status: z.string(),
      issuedAt: z.string(),
    })),
  }),
  usage: z.object({
    productsCount: z.number(),
    ordersCount: z.number(),
    gmvPaise: z.number(),
    ordersLast30: z.number(),
    lastOrderAt: z.string().nullable(),
    salesByCurrency: z.array(z.object({ currency: z.string(), total: z.number() })),
  }),
  health: z.object({
    failedWebhooksCount: z.number(),
    recentErrors: z.array(z.object({
      id: z.string(),
      provider: z.string(),
      eventId: z.string(),
      error: z.string().nullable().optional(),
      receivedAt: z.string(),
    })),
  }),
  auditTotal: z.number(),
  audit: z.array(z.object({
    id: z.string(),
    action: z.string(),
    actorType: z.string(),
    actorEmail: z.string().nullable(),
    diff: z.any().nullable().optional(),
    createdAt: z.string(),
  })),
  notes: z.array(z.object({
    id: z.string(),
    body: z.string(),
    pinned: z.boolean(),
    edited: z.boolean(),
    authorEmail: z.string().nullable().optional(),
    authorName: z.string().nullable().optional(),
    createdAt: z.string(),
  })),
  /** The open (not cancelled, not finished) deletion of this store, if any. */
  /** Set while the store is closed by its owner (ADR-075). */
  closure: z
    .object({
      closedAt: z.string(),
      retainUntil: z.string(),
      reasonCode: z.string(),
      reason: z.string().nullable(),
      /** The retention period is over: the platform owner may delete the data. Nothing deletes it by itself. */
      readyForDeletion: z.boolean(),
    })
    .nullable(),
  deletion: z
    .object({
      id: z.string(),
      step: z.string(),
      scheduledFor: z.string(),
      reason: z.string(),
      error: z.string().nullable(),
      canCancel: z.boolean(),
      /** True when the data is kept until the platform owner approves the purge after the retention period. */
      manualPurge: z.boolean(),
      purgeApprovedAt: z.string().nullable(),
      /** First moment the platform owner can approve the permanent purge. */
      purgeAvailableFrom: z.string(),
      /** True once that moment has passed (computed on the server). */
      purgeAvailable: z.boolean(),
    })
    .nullable(),
});
export type PlatformTenantDetail = z.infer<typeof PlatformTenantDetail>;

export const PlatformOverviewMetrics = z.object({
  activeStores: z.number(),
  totalStores: z.number(),
  newSignups7d: z.number(),
  newSignups30d: z.number(),
  conversionRatePct: z.number(),
  /** Rupees only. */
  platformGmvPaise: z.number(),
  gmvByCurrency: z.array(z.object({ currency: z.string(), total: z.number() })),
  paidStores: z.number(),
  trialStores: z.number(),
  ordersToday: z.number(),
  mrrPaise: z.number(),
  /** Monthly recurring revenue from stores billed in USD (outside India), in cents. */
  mrrUsdCents: z.number().optional(),
  failedJobsCount: z.number(),
  webhookErrorsCount: z.number(),
  dbSizeBytes: z.number(),
});
export type PlatformOverviewMetrics = z.infer<typeof PlatformOverviewMetrics>;

export const SupportSessionRecordSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  platformUserId: z.string(),
  impersonatedUserId: z.string().nullable().optional(),
  reason: z.string(),
  ticketRef: z.string(),
  scope: z.enum(["read_only", "write"]),
  consent: z.enum(["owner_approved", "standing_consent", "emergency"]),
  status: z.enum(["pending_owner_approval", "active", "denied", "ended", "expired"]),
  approvedByUserId: z.string().nullable().optional(),
  approvedAt: z.string().nullable().optional(),
  startedAt: z.string(),
  expiresAt: z.string(),
  endedAt: z.string().nullable().optional(),
  endedBy: z.string().nullable().optional(),
  actionsCount: z.number(),
  token: z.string().nullable().optional(),
  isExtended: z.boolean(),
  writeConfirmedAt: z.string().nullable().optional(),
});
export type SupportSessionRecordSchema = z.infer<typeof SupportSessionRecordSchema>;

export const PlatformStaffMember = z.object({
  userId: z.string(),
  email: z.string(),
  name: z.string().nullable().optional(),
  role: z.string(),
  isActive: z.boolean(),
  mfaRequired: z.boolean(),
  twoFactorEnabled: z.boolean(),
  /** Newest session that still exists; null when the person has none. */
  lastSignInAt: z.string().nullable(),
  createdAt: z.string(),
});
export type PlatformStaffMember = z.infer<typeof PlatformStaffMember>;

export const PlatformAuditLog = z.object({
  id: z.string(),
  actorUserId: z.string().nullable().optional(),
  actorEmail: z.string().nullable().optional(),
  actorType: z.string(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  tenantId: z.string().nullable().optional(),
  ip: z.string().nullable().optional(),
  userAgent: z.string().nullable().optional(),
  requestId: z.string().nullable().optional(),
  archived: z.boolean().optional(),
  diff: z.any().nullable().optional(),
  createdAt: z.string(),
});
export type PlatformAuditLog = z.infer<typeof PlatformAuditLog>;

export const PlatformSystemDataSchema = z.object({
  queues: z.array(z.object({
    queue: z.string(),
    depth: z.number(),
    active: z.number(),
    completed: z.number(),
    failed: z.number(),
  })),
  failedJobs: z.array(z.object({
    id: z.string(),
    name: z.string(),
    data: z.any(),
    output: z.any().optional(),
    retryCount: z.number(),
    createdOn: z.string(),
  })),
  webhookSummary: z.object({
    received: z.number(),
    processing: z.number(),
    processed: z.number(),
    failed: z.number(),
  }),
  failedWebhooks: z.array(z.object({
    id: z.string(),
    provider: z.string(),
    eventId: z.string(),
    tenantId: z.string().nullable().optional(),
    error: z.string().nullable().optional(),
    attempts: z.number(),
    receivedAt: z.string(),
  })),
  backups: z.object({
    lastBackupAt: z.string().nullable(),
    lastRestoreTestAt: z.string().nullable(),
    rpoTargetMinutes: z.number(),
    rtoTargetHours: z.number(),
    status: z.enum(["healthy", "warning"]),
  }),
  featureFlags: z.array(z.object({
    key: z.string(),
    defaultOn: z.boolean(),
    killSwitch: z.boolean(),
  })),
});
export type PlatformSystemDataSchema = z.infer<typeof PlatformSystemDataSchema>;

export const PlatformAttentionItem = z.object({
  kind: z.enum(["plan_requests", "past_due", "trials_ending", "waiting_payment", "domains", "refunds", "webhooks", "jobs"]),
  count: z.number().int(),
  /** The first few stores; `detail` is a date, hostname, plan or status, depending on the kind. */
  stores: z.array(z.object({ tenantId: z.string(), name: z.string(), detail: z.string().nullable() })),
});
export type PlatformAttentionItem = z.infer<typeof PlatformAttentionItem>;

export const PlatformInsights = z.object({
  attention: z.array(PlatformAttentionItem),
  billing: z.object({
    mrrPaise: z.number(),
    mrrUsdCents: z.number(),
    paid: z.number(),
    trial: z.number(),
    pastDue: z.number(),
    free: z.number(),
    test: z.number(),
    trialsEnding7d: z.number(),
    openRequests: z.number(),
    /** Stores that paid at least once and do not pay now. */
    stoppedPaying: z.number(),
    collectedThisMonthPaise: z.number(),
    collectedThisMonthUsdCents: z.number(),
  }),
  days: z.array(z.object({ day: z.string(), orders: z.number(), newStores: z.number() })),
  collectedByMonth: z.array(z.object({ month: z.string(), currency: z.string(), amount: z.number() })),
  /** One row per day since the figures started being stored (migration 0167). */
  revenueByDay: z.array(z.object({ day: z.string(), mrrPaise: z.number(), mrrUsdCents: z.number(), paidStores: z.number(), trialStores: z.number() })),
});
export type PlatformInsights = z.infer<typeof PlatformInsights>;

export const platformOverviewContract = {
  get: oc
    .route({ method: "GET", path: "/platform/overview" })
    .output(PlatformOverviewMetrics),
  insights: oc.route({ method: "GET", path: "/platform/overview/insights" }).output(PlatformInsights),
};

export const StoreControls = z.object({
  tier: z.string(),
  limits: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      unit: z.string(),
      used: z.number(),
      limit: z.number(),
      counted: z.boolean(),
      override: z.object({ value: z.number(), reason: z.string().nullable(), expiresAt: z.string().nullable(), expired: z.boolean() }).nullable(),
      editable: z.boolean(),
    }),
  ),
  features: z.array(
    z.object({
      key: z.string(),
      description: z.string().nullable(),
      platformOn: z.boolean(),
      /** The platform-wide emergency stop is on: no store setting can turn the feature on. */
      stopped: z.boolean(),
      override: z.object({ enabled: z.boolean(), reason: z.string().nullable() }).nullable(),
      on: z.boolean(),
    }),
  ),
  apps: z.array(z.object({ key: z.string(), name: z.string(), category: z.string(), status: z.string(), suspended: z.boolean() })),
});
export type StoreControls = z.infer<typeof StoreControls>;

export const platformTenantsContract = {
  list: oc
    .route({ method: "GET", path: "/platform/tenants" })
    .input(
      z.object({
        search: z.string().optional(),
        status: z.string().optional(),
        planId: z.string().optional(),
        limit: z.number().int().optional(),
        offset: z.number().int().optional(),
      }).optional(),
    )
    .output(z.array(PlatformTenant)),
  get: oc
    .route({ method: "GET", path: "/platform/tenants/{id}" })
    .input(z.object({ id: z.string().uuid() }))
    .output(PlatformTenant),
  getDetail: oc
    .route({ method: "GET", path: "/platform/tenants/{id}/detail" })
    .input(z.object({ id: z.string().uuid() }))
    .output(PlatformTenantDetail),
  create: oc
    .route({ method: "POST", path: "/platform/tenants" })
    .input(
      z.object({
        storeName: z.string().min(1),
        slug: z.string().min(3).max(63),
        clientEmail: z.string().email(),
        clientName: z.string().optional(),
        clientPhone: z.string().optional(),
        country: z.string().length(2).optional(),
        planCode: z.enum(["starter", "growth", "pro"]).default("growth"),
        themeTemplate: z.string().default("starter-minimal"),
        state: z.enum(["trial", "comped", "active"]).default("trial"),
        customDomain: z.string().optional(),
      }),
    )
    .output(
      z.object({
        tenantId: z.string(),
        slug: z.string(),
        hostname: z.string(),
        storeUrl: z.string(),
        adminUrl: z.string(),
        inviteToken: z.string(),
        inviteUrl: z.string(),
        /** Present when a custom domain was requested with the store. */
        customDomain: z
          .object({
            hostname: z.string(),
            status: z.string(),
            /** Why it could not be added (the store itself was created regardless). */
            error: z.string().nullable(),
          })
          .optional(),
      }),
    ),
  /** Whether a store address (the part before the platform domain) is free. */
  checkAddress: oc
    .route({ method: "GET", path: "/platform/store-address" })
    .input(z.object({ slug: z.string().min(1).max(63) }))
    .output(z.object({ available: z.boolean(), reason: z.string().nullable() })),
  /** Enabled countries available when creating a store in Super Admin. */
  countries: oc
    .route({ method: "GET", path: "/platform/countries" })
    .output(
      z.array(
        z.object({
          iso2: z.string(),
          name: z.string(),
          defaultCurrency: z.string(),
          defaultTimezone: z.string(),
        }),
      ),
    ),
  resendOwnerInvite: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/resend-invite" })
    .input(z.object({ id: z.string().uuid(), email: z.string().email().optional() }))
    .output(
      z.object({
        inviteId: z.string(),
        tenantId: z.string(),
        email: z.string(),
        inviteToken: z.string(),
        inviteUrl: z.string(),
      }),
    ),
  suspend: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/suspend" })
    .input(z.object({ id: z.string().uuid(), reason: z.string().min(1) }))
    .output(z.object({ ok: z.boolean(), status: z.string() })),
  restore: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/restore" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ ok: z.boolean(), status: z.string() })),
  archive: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/archive" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ ok: z.boolean(), status: z.string() })),
  changePlan: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/change-plan" })
    .input(z.object({ id: z.string().uuid(), planCode: z.string() }))
    .output(z.object({ ok: z.boolean(), planCode: z.string() })),
  extendTrial: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/extend-trial" })
    .input(z.object({ id: z.string().uuid(), additionalDays: z.number().int().min(1) }))
    .output(z.object({ ok: z.boolean(), trialEndsAt: z.string() })),
  activate: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/activate" })
    .input(z.object({ id: z.string().uuid(), days: z.number().int().min(1).max(365), reason: z.string().trim().min(3).max(500) }))
    .output(z.object({ ok: z.boolean(), activeUntil: z.string() })),
  transferOwnership: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/transfer-ownership" })
    .input(z.object({ id: z.string().uuid(), newOwnerEmail: z.string().email() }))
    .output(z.object({ ok: z.boolean(), newOwnerUserId: z.string(), newOwnerEmail: z.string() })),
  addNote: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/notes" })
    .input(z.object({ id: z.string().uuid(), body: z.string().min(1) }))
    .output(z.object({ ok: z.boolean(), id: z.string(), createdAt: z.string() })),
  updateNote: oc
    .route({ method: "PATCH", path: "/platform/tenants/{id}/notes/{noteId}" })
    .input(z.object({ id: z.string().uuid(), noteId: z.string().uuid(), body: z.string().min(1).max(5000).optional(), pinned: z.boolean().optional() }))
    .output(z.object({ ok: z.literal(true) })),
  /** Limits, feature switches and installed apps of one store. */
  controls: oc.route({ method: "GET", path: "/platform/tenants/{id}/controls" }).input(z.object({ id: z.string().uuid() })).output(StoreControls),
  /** `value: null` puts the store back on its tier's limit. */
  setLimit: oc
    .route({ method: "PUT", path: "/platform/tenants/{id}/limits/{key}" })
    .input(z.object({ id: z.string().uuid(), key: z.string().max(60), value: z.number().int().min(0).max(2_000_000_000).nullable(), reason: z.string().max(300).optional(), expiresAt: z.string().nullable().optional() }))
    .output(z.object({ ok: z.literal(true) })),
  /** `enabled: null` makes the store follow the platform setting again. */
  setFeature: oc
    .route({ method: "PUT", path: "/platform/tenants/{id}/features/{key}" })
    .input(z.object({ id: z.string().uuid(), key: z.string().max(100), enabled: z.boolean().nullable(), reason: z.string().max(300).optional() }))
    .output(z.object({ ok: z.literal(true) })),
  bulkExtendTrial: oc
    .route({ method: "POST", path: "/platform/tenants/bulk-extend-trial" })
    .input(z.object({ tenantIds: z.array(z.string().uuid()).min(1).max(100), additionalDays: z.number().int().min(1).max(365) }))
    .output(z.object({ extended: z.number().int(), failed: z.array(z.object({ tenantId: z.string(), error: z.string() })) })),
  bulkSuspend: oc
    .route({ method: "POST", path: "/platform/tenants/bulk-suspend" })
    .input(z.object({ tenantIds: z.array(z.string().uuid()).min(1), reason: z.string().min(1), confirmation: z.string() }))
    .output(z.object({ ok: z.boolean(), suspendedCount: z.number() })),
  bulkChangeTier: oc
    .route({ method: "POST", path: "/platform/tenants/bulk-tier" })
    .input(z.object({
      tenantIds: z.array(z.string().uuid()).min(1),
      tier: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9_-]+$/, "Tier code must be alphanumeric").transform((v) => v.toUpperCase()),
      confirmation: z.string(),
    }))
    .output(z.object({ ok: z.boolean(), updatedCount: z.number(), tier: z.string() })),
  requestDeletion: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/request-deletion" })
    .input(z.object({ id: z.string().uuid(), reason: z.string().optional(), graceDays: z.number().int().min(0).max(90).optional(), confirmSlug: z.string().min(1) }))
    .output(z.object({ ok: z.boolean(), deletionId: z.string(), scheduledFor: z.string() })),
  cancelDeletion: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/cancel-deletion" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ ok: z.boolean() })),
  /** Brings a deleted store back as an empty, suspended shell (its data was purged); the pre-deletion export is kept. */
  restoreDeleted: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/restore-deleted" })
    .input(z.object({ id: z.string().uuid(), confirmSlug: z.string().min(1), reason: z.string().optional() }))
    .output(z.object({ ok: z.boolean(), status: z.string(), exportId: z.string().nullable() })),
  /** Platform owner only, and only after the 30-day retention: releases the deletion to the background purge. */
  purge: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/purge" })
    .input(z.object({ id: z.string().uuid(), confirmSlug: z.string().min(1) }))
    .output(z.object({ ok: z.boolean(), alreadyApproved: z.boolean() })),
  /** Platform owner only: what a full platform reset would delete, and whether it is switched on. */
  resetPreview: oc
    .route({ method: "GET", path: "/platform/reset-preview" })
    .output(z.object({
      enabled: z.boolean(),
      phrase: z.string(),
      stores: z.array(z.object({ id: z.string(), name: z.string(), slug: z.string(), status: z.string() })),
      usersToDelete: z.number(),
      staffKept: z.number(),
      signupLeads: z.number(),
    })),
  /** Platform owner only, behind PLATFORM_RESET_ENABLED: deletes every store and non-staff account. */
  resetAll: oc
    .route({ method: "POST", path: "/platform/reset" })
    .input(z.object({ confirmation: z.string().min(1), expectedStores: z.number().int().min(0) }))
    .output(z.object({ ok: z.boolean(), storesDeleted: z.number(), usersDeleted: z.number() })),
  export: oc
    .route({ method: "POST", path: "/platform/tenants/{id}/export" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({
      id: z.string(),
      tenantId: z.string(),
      type: z.string(),
      status: z.string(),
      downloadUrl: z.string().nullable().optional(),
      expiresAt: z.string(),
    })),
};

export const platformDomainsContract = {
  list: oc
    .route({ method: "GET", path: "/platform/domains" })
    .input(z.object({ search: z.string().optional(), limit: z.number().int().optional(), offset: z.number().int().optional() }).optional())
    .output(z.array(z.object({
      id: z.string(),
      tenantId: z.string(),
      tenantName: z.string().optional(),
      tenantSlug: z.string().optional(),
      hostname: z.string(),
      type: z.string(),
      isPrimary: z.boolean(),
      status: z.string(),
      sslStatus: z.string().nullable().optional(),
      failureReason: z.string().nullable().optional(),
      createdAt: z.string(),
    }))),
};

export const platformDomainActionsContract = {
  recheck: oc
    .route({ method: "POST", path: "/platform/domains/{domainId}/recheck" })
    .input(z.object({ tenantId: z.string().uuid(), domainId: z.string().uuid() }))
    .output(z.object({ status: z.string(), sslStatus: z.string().nullable(), routingStatus: z.string().nullable(), changed: z.boolean() })),
  setPrimary: oc
    .route({ method: "POST", path: "/platform/domains/{domainId}/primary" })
    .input(z.object({ tenantId: z.string().uuid(), domainId: z.string().uuid() }))
    .output(z.object({ ok: z.literal(true), hostname: z.string() })),
};

export const platformLedgerContract = {
  storeTransactions: oc
    .route({ method: "GET", path: "/platform/ledger/store-transactions" })
    .input(
      z
        .object({
          search: z.string().max(80).optional(),
          status: z.string().max(40).optional(),
          provider: z.string().max(40).optional(),
          limit: z.number().int().min(1).max(200).optional(),
          offset: z.number().int().min(0).optional(),
        })
        .optional(),
    )
    .output(
      z.array(
        z.object({
          id: z.string(),
          tenantId: z.string(),
          tenantName: z.string(),
          orderNumber: z.string().nullable(),
          provider: z.string(),
          amount: z.number(),
          currency: z.string(),
          status: z.string(),
          createdAt: z.string(),
        }),
      ),
    ),
};

export const platformPlansContract = {
  editor: oc.route({ method: "GET", path: "/platform/plans/editor" }).output(PlanEditorView),
  updatePlan: oc
    .route({ method: "POST", path: "/platform/plans/update" })
    .input(PlanUpdateInput)
    .output(z.object({ ok: z.literal(true), priceChanged: z.boolean() })),
  saveCompare: oc
    .route({ method: "PUT", path: "/platform/plans/compare" })
    .input(z.object({ rows: z.array(PlanCompareRowInput).max(120) }))
    .output(z.object({ ok: z.literal(true), count: z.number() })),
  list: oc
    .route({ method: "GET", path: "/platform/plans" })
    .output(z.array(z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      priceMonthlyPaise: z.number(),
      priceYearlyPaise: z.number(),
      priceMonthlyUsdCents: z.number().nullable().optional(),
      priceYearlyUsdCents: z.number().nullable().optional(),
      /** Paying stores. */
      activeSubscribersCount: z.number(),
      trialStoresCount: z.number(),
      freeStoresCount: z.number(),
      pastDueStoresCount: z.number(),
      isTest: z.boolean(),
      isPublic: z.boolean(),
      features: z.any(),
    }))),
  invoices: oc
    .route({ method: "GET", path: "/platform/plans/invoices" })
    .input(z.object({ search: z.string().max(100).optional(), limit: z.number().int().optional(), offset: z.number().int().optional() }).optional())
    .output(z.array(z.object({
      id: z.string(),
      tenantId: z.string(),
      tenantName: z.string().optional(),
      number: z.string(),
      amountPaise: z.number(),
      taxPaise: z.number(),
      currency: z.string().optional(),
      status: z.string(),
      issuedAt: z.string(),
    }))),
  listRequests: oc
    .route({ method: "GET", path: "/platform/plans/requests" })
    .input(z.object({ status: z.enum(["open", "approved", "declined", "cancelled"]).optional() }).optional())
    .output(
      z.array(
        z.object({
          id: z.string().uuid(),
          tenantId: z.string().uuid(),
          tenantSlug: z.string(),
          tenantName: z.string(),
          requestedBy: z.string().uuid(),
          requestedByEmail: z.string(),
          fromPlanId: z.string().uuid().nullable().optional(),
          fromPlanCode: z.string().nullable().optional(),
          toPlanId: z.string().uuid(),
          toPlanCode: z.string(),
          toPlanName: z.string(),
          interval: z.enum(["monthly", "yearly"]),
          note: z.string().nullable().optional(),
          status: z.enum(["open", "approved", "declined", "cancelled"]),
          decidedBy: z.string().uuid().nullable().optional(),
          decidedAt: z.string().nullable().optional(),
          decisionNote: z.string().nullable().optional(),
          createdAt: z.string(),
        }),
      ),
    ),
  decideRequest: oc
    .route({ method: "POST", path: "/platform/plans/requests/{id}/decide" })
    .input(
      z.object({
        id: z.string().uuid(),
        decision: z.enum(["approved", "declined"]),
        note: z.string().max(500).optional(),
        /** With an approval: also move the store to the requested plan. */
        applyPlan: z.boolean().optional(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        status: z.enum(["approved", "declined"]),
        message: z.string(),
      }),
    ),
};

export const platformSignupsContract = {
  list: oc
    .route({ method: "GET", path: "/platform/signups" })
    .input(z.object({ search: z.string().max(100).optional(), limit: z.number().int().optional(), offset: z.number().int().optional() }).optional())
    .output(z.array(z.object({
      id: z.string(),
      email: z.string().nullable().optional(),
      phone: z.string().nullable().optional(),
      name: z.string().nullable().optional(),
      businessName: z.string().nullable().optional(),
      desiredSlug: z.string().nullable().optional(),
      industry: z.string().nullable().optional(),
      source: z.string().nullable().optional(),
      step: z.string(),
      createdAt: z.string(),
    }))),
};

export const ThemeTemplateSummary = z.object({
  code: z.string(),
  /** Shown as BCTID-<nnnn>. */
  themeNumber: z.number().int(),
  name: z.string(),
  industry: z.string(),
  description: z.string().nullable(),
  features: z.array(z.string()),
  version: z.number(),
  isActive: z.boolean(),
  status: z.enum(["draft", "published", "archived"]),
  hasUnpublishedChanges: z.boolean(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type ThemeTemplateSummary = z.infer<typeof ThemeTemplateSummary>;

export const ThemeTemplateDetail = ThemeTemplateSummary.extend({
  // One block list per page key ("home", plus any landing pages the theme ships).
  draftPages: z.record(z.string(), z.array(z.unknown())),
  draftTokens: z.record(z.string(), z.unknown()),
});
export type ThemeTemplateDetail = z.infer<typeof ThemeTemplateDetail>;

export const platformTemplatesContract = {
  list: oc
    .route({ method: "GET", path: "/platform/templates" })
    .output(z.array(ThemeTemplateSummary)),
  get: oc
    .route({ method: "GET", path: "/platform/templates/{code}" })
    .input(z.object({ code: z.string() }))
    .output(ThemeTemplateDetail),
  create: oc
    .route({ method: "POST", path: "/platform/templates" })
    .input(
      z.object({
        name: z.string().min(1).max(120),
        industry: z.string().max(60).optional(),
        description: z.string().max(500).optional(),
        cloneFromCode: z.string().optional(),
      }),
    )
    .output(ThemeTemplateDetail),
  /** A theme file built locally (themes/*.json), imported as a draft. */
  importPackage: oc
    .route({ method: "POST", path: "/platform/templates/import" })
    .input(z.object({ theme: z.record(z.string(), z.unknown()) }))
    .output(ThemeTemplateDetail),
  saveDraft: oc
    .route({ method: "POST", path: "/platform/templates/{code}/draft" })
    .input(
      z.object({
        code: z.string(),
        pages: z.record(z.string(), z.array(z.unknown())),
        tokens: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .output(z.object({ ok: z.literal(true) })),
  publish: oc
    .route({ method: "POST", path: "/platform/templates/{code}/publish" })
    .input(z.object({ code: z.string() }))
    .output(z.object({ version: z.number() })),
  createPreview: oc
    .route({ method: "POST", path: "/platform/templates/{code}/preview" })
    .input(z.object({ code: z.string(), ttlHours: z.number().int().min(1).max(168).optional() }))
    .output(z.object({ code: z.string(), url: z.string(), expiresAt: z.string(), pages: z.array(z.string()) })),
  delete: oc
    .route({ method: "DELETE", path: "/platform/templates/{code}" })
    .input(z.object({ code: z.string() }))
    .output(z.object({ ok: z.literal(true) })),
  updateMeta: oc
    .route({ method: "PATCH", path: "/platform/templates/{code}" })
    .input(
      z.object({
        code: z.string(),
        name: z.string().min(1).max(120).optional(),
        description: z.string().max(500).nullable().optional(),
        industry: z.string().max(60).optional(),
        features: z.array(z.string().max(80)).max(10).optional(),
        isActive: z.boolean().optional(),
        archived: z.boolean().optional(),
      }),
    )
    .output(ThemeTemplateSummary),
};

export const platformMarketingContract = {
  status: oc
    .route({ method: "GET", path: "/platform/marketing/status" })
    .output(z.object({
      /** False until the Platform service has DATABASE_URL_RW; Marketing then stays closed (ADR-042). */
      contentConnected: z.boolean(),
      siteId: z.string().nullable(),
    })),
  enable: oc
    .route({ method: "POST", path: "/platform/marketing/enable" })
    .output(z.object({ siteId: z.string() })),
};

export const platformSupportContract = {
  list: oc
    .route({ method: "GET", path: "/platform/support/sessions" })
    .input(z.object({ search: z.string().max(100).optional(), tenantId: z.string().optional() }).optional())
    .output(z.array(SupportSessionRecordSchema)),
  start: oc
    .route({ method: "POST", path: "/platform/support/sessions" })
    .input(
      z.object({
        tenantId: z.string().uuid(),
        reason: z.string().min(3),
        ticketRef: z.string().min(1),
        scope: z.enum(["read_only", "write"]).default("read_only"),
        consent: z.enum(["owner_approved", "standing_consent", "emergency"]),
        impersonatedUserId: z.string().uuid().optional(),
      }),
    )
    .output(SupportSessionRecordSchema),
  extend: oc
    .route({ method: "POST", path: "/platform/support/sessions/{id}/extend" })
    .input(z.object({ id: z.string().uuid() }))
    .output(SupportSessionRecordSchema),
  elevateWrite: oc
    .route({ method: "POST", path: "/platform/support/sessions/{id}/elevate-write" })
    .input(z.object({ id: z.string().uuid() }))
    .output(SupportSessionRecordSchema),
  end: oc
    .route({ method: "POST", path: "/platform/support/sessions/{id}/end" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ ok: z.boolean() })),
};

export const platformSystemContract = {
  data: oc
    .route({ method: "GET", path: "/platform/system/data" })
    .output(PlatformSystemDataSchema),
  retryJob: oc
    .route({ method: "POST", path: "/platform/system/jobs/{jobId}/retry" })
    .input(z.object({ jobId: z.string() }))
    .output(z.object({ ok: z.boolean() })),
  retryWebhook: oc
    .route({ method: "POST", path: "/platform/system/webhooks/{webhookId}/retry" })
    .input(z.object({ webhookId: z.string().uuid() }))
    .output(z.object({ ok: z.boolean() })),
};

export const QuotaTierView = z.object({
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  sort: z.number(),
  isActive: z.boolean(),
  priceMonthlyPaise: z.number(),
  priceYearlyPaise: z.number(),
  currency: z.string(),
  isPublic: z.boolean(),
  storeCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type QuotaTierView = z.infer<typeof QuotaTierView>;

export const QuotaDefinitionView = z.object({
  key: z.string(),
  description: z.string().nullable(),
  unit: z.string(),
  enforcement: z.enum(["hard", "soft", "notify"]),
  tierXs: z.number(),
  tierS: z.number(),
  tierM: z.number(),
  tierL: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type QuotaDefinitionView = z.infer<typeof QuotaDefinitionView>;

export const QuotaTierLimitView = z.object({
  tierCode: z.string(),
  quotaKey: z.string(),
  value: z.number(),
});
export type QuotaTierLimitView = z.infer<typeof QuotaTierLimitView>;

export const QuotaMatrixView = z.object({
  tiers: z.array(QuotaTierView),
  definitions: z.array(QuotaDefinitionView),
  limits: z.array(QuotaTierLimitView),
});
export type QuotaMatrixView = z.infer<typeof QuotaMatrixView>;

export const CreateQuotaTierInput = z.object({
  code: z
    .string()
    .min(1)
    .max(50)
    .regex(/^[A-Za-z0-9_-]+$/, "Code must contain only letters, numbers, hyphens and underscores"),
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  sort: z.number().int().optional(),
  priceMonthlyPaise: z.number().int().nonnegative().optional(),
  priceYearlyPaise: z.number().int().nonnegative().optional(),
  currency: z.string().default("INR").optional(),
  isPublic: z.boolean().optional(),
});
export type CreateQuotaTierInput = z.infer<typeof CreateQuotaTierInput>;

export const UpdateQuotaTierInput = z.object({
  code: z.string(),
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).nullable().optional(),
  sort: z.number().int().optional(),
  isActive: z.boolean().optional(),
  priceMonthlyPaise: z.number().int().nonnegative().optional(),
  priceYearlyPaise: z.number().int().nonnegative().optional(),
  currency: z.string().optional(),
  isPublic: z.boolean().optional(),
});
export type UpdateQuotaTierInput = z.infer<typeof UpdateQuotaTierInput>;

export const UpdateQuotaLimitsInput = z.object({
  updates: z
    .array(
      z.object({
        tierCode: z.string(),
        quotaKey: z.string(),
        value: z.number().int().nonnegative(),
      }),
    )
    .min(1)
    .max(1000),
});
export type UpdateQuotaLimitsInput = z.infer<typeof UpdateQuotaLimitsInput>;

export const UpdateQuotaDefinitionInput = z.object({
  key: z.string(),
  description: z.string().max(500).nullable().optional(),
  unit: z.string().min(1).max(50).optional(),
  enforcement: z.enum(["hard", "soft", "notify"]).optional(),
});
export type UpdateQuotaDefinitionInput = z.infer<typeof UpdateQuotaDefinitionInput>;

export const platformQuotasContract = {
  list: oc
    .route({ method: "GET", path: "/platform/quotas" })
    .output(
      z.array(
        z.object({
          key: z.string(),
          description: z.string().nullable().optional(),
          unit: z.string(),
          enforcement: z.string(),
          tierXs: z.number(),
          tierS: z.number(),
          tierM: z.number(),
          tierL: z.number(),
        }),
      ),
    ),
  matrix: oc
    .route({ method: "GET", path: "/platform/quotas/matrix" })
    .output(QuotaMatrixView),
  createTier: oc
    .route({ method: "POST", path: "/platform/quotas/tiers" })
    .input(CreateQuotaTierInput)
    .output(z.object({ ok: z.boolean(), code: z.string() })),
  updateTier: oc
    .route({ method: "PATCH", path: "/platform/quotas/tiers/{code}" })
    .input(UpdateQuotaTierInput)
    .output(z.object({ ok: z.boolean() })),
  deactivateTier: oc
    .route({ method: "POST", path: "/platform/quotas/tiers/{code}/deactivate" })
    .input(z.object({ code: z.string() }))
    .output(z.object({ ok: z.boolean() })),
  deleteTier: oc
    .route({ method: "DELETE", path: "/platform/quotas/tiers/{code}" })
    .input(z.object({ code: z.string() }))
    .output(z.object({ ok: z.boolean() })),
  updateLimits: oc
    .route({ method: "POST", path: "/platform/quotas/limits/batch" })
    .input(UpdateQuotaLimitsInput)
    .output(z.object({ ok: z.boolean(), updatedCount: z.number() })),
  updateDefinition: oc
    .route({ method: "PATCH", path: "/platform/quotas/definitions/{key}" })
    .input(UpdateQuotaDefinitionInput)
    .output(z.object({ ok: z.boolean() })),
};

export const PlatformFeatureFlag = z.object({
  key: z.string(),
  defaultOn: z.boolean(),
  killSwitch: z.boolean(),
  kind: z.enum(["release", "kill_switch"]),
  description: z.string().nullable(),
  retiredAt: z.string().nullable(),
});
export type PlatformFeatureFlag = z.infer<typeof PlatformFeatureFlag>;

export const platformFeaturesContract = {
  list: oc
    .route({ method: "GET", path: "/platform/features" })
    .output(z.array(PlatformFeatureFlag)),
  update: oc
    .route({ method: "POST", path: "/platform/features/{featureKey}" })
    .input(z.object({ featureKey: z.string(), defaultOn: z.boolean(), killSwitch: z.boolean().optional() }))
    .output(z.object({ ok: z.boolean() })),
  /** Makes a release flag permanent: always on, toggles gone, hidden from the main list. Kill switches are refused. */
  retire: oc
    .route({ method: "POST", path: "/platform/features/{featureKey}/retire" })
    .input(z.object({ featureKey: z.string() }))
    .output(z.object({ ok: z.boolean() })),
  /** Brings a retired flag back as a normal release flag (platform owner only). */
  restore: oc
    .route({ method: "POST", path: "/platform/features/{featureKey}/restore" })
    .input(z.object({ featureKey: z.string() }))
    .output(z.object({ ok: z.boolean() })),
};

// --- Promotions and free periods (ADR-035) ---
/** `lifetime_free`: the store never pays, on any plan, until staff end the grant. */
export const PromotionKind = z.enum(["percent_off", "free_months", "lifetime_free"]);

export const PromotionView = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  kind: PromotionKind,
  percentOff: z.number().int().nullable(),
  durationMonths: z.number().int(),
  appliesToPlanCodes: z.array(z.string()),
  maxRedemptions: z.number().int().nullable(),
  redeemedCount: z.number().int(),
  validFrom: z.string().nullable(),
  validUntil: z.string().nullable(),
  isActive: z.boolean(),
  razorpayOfferIdTest: z.string().nullable(),
  razorpayOfferIdLive: z.string().nullable(),
  archivedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type PromotionView = z.infer<typeof PromotionView>;

export const PromotionStoreView = z.object({
  grantId: z.string().uuid(),
  tenantId: z.string().uuid(),
  storeName: z.string(),
  slug: z.string(),
  planCode: z.string().nullable(),
  source: z.enum(["code", "staff"]),
  status: z.enum(["active", "ended", "cancelled"]),
  startsAt: z.string(),
  endsAt: z.string().nullable(),
});
export type PromotionStoreView = z.infer<typeof PromotionStoreView>;

export const TenantPromotionView = z.object({
  id: z.string().uuid(),
  promotionId: z.string().uuid().nullable(),
  promotionCode: z.string().nullable(),
  kind: PromotionKind,
  percentOff: z.number().int().nullable(),
  durationMonths: z.number().int(),
  planCode: z.string().nullable(),
  termMonths: z.number().int(),
  source: z.enum(["code", "staff"]),
  note: z.string().nullable(),
  status: z.enum(["active", "ended", "cancelled"]),
  startsAt: z.string(),
  endsAt: z.string(),
});
export type TenantPromotionView = z.infer<typeof TenantPromotionView>;

const PromotionTermsInput = z.object({
  kind: PromotionKind,
  percentOff: z.number().int().min(1).max(100).nullable().optional(),
  durationMonths: z.number().int().min(1).max(12),
});

export const TermQuoteView = z.object({
  planName: z.string(),
  monthlyPricePaise: z.number().int(),
  termMonths: z.number().int(),
  listTotalPaise: z.number().int(),
  discountPaise: z.number().int(),
  totalPaise: z.number().int(),
  taxPaise: z.number().int(),
  lines: z.array(z.object({ fromMonth: z.number().int(), toMonth: z.number().int(), months: z.number().int(), monthlyPaise: z.number().int(), label: z.string() })),
});
export type TermQuoteView = z.infer<typeof TermQuoteView>;

export const BillingResetStoreView = z.object({
  tenantId: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  storeStatus: z.string(),
  planCode: z.string().nullable(),
  subscriptionStatus: z.string().nullable(),
  periodEnd: z.string().nullable(),
  payment: z.enum(["approved", "unapproved"]).nullable(),
  promotion: z.string().nullable(),
  lifetimeFree: z.boolean(),
});
export type BillingResetStoreView = z.infer<typeof BillingResetStoreView>;

/** Platform owner only: put chosen stores back to a fresh trial (payments cancelled, promotions ended). */
export const platformBillingResetContract = {
  preview: oc.route({ method: "GET", path: "/platform/billing-reset" }).output(z.object({ phrase: z.string(), stores: z.array(BillingResetStoreView) })),
  run: oc
    .route({ method: "POST", path: "/platform/billing-reset" })
    .input(z.object({ tenantIds: z.array(z.string().uuid()).min(1).max(500), days: z.number().int().min(1).max(365), phrase: z.string().max(40), includeLifetime: z.boolean().optional() }))
    .output(z.object({ reset: z.number().int(), failed: z.array(z.object({ tenantId: z.string().uuid(), name: z.string(), error: z.string() })) })),
};

export const RefundReason = z.enum(["duplicate_payment", "accidental_charge", "plan_change", "service_issue", "test_payment", "goodwill", "other"]);
export type RefundReason = z.infer<typeof RefundReason>;

export const RefundView = z.object({
  id: z.string().uuid(),
  invoiceId: z.string().uuid(),
  invoiceNumber: z.string(),
  tenantId: z.string().uuid(),
  storeName: z.string(),
  amountPaise: z.number().int(),
  currency: z.string(),
  reason: RefundReason,
  note: z.string().nullable(),
  method: z.enum(["gateway", "manual"]),
  reference: z.string().nullable(),
  status: z.enum(["pending", "processed", "failed"]),
  failureReason: z.string().nullable(),
  creditNoteNumber: z.string().nullable(),
  createdAt: z.string(),
  processedAt: z.string().nullable(),
});
export type RefundView = z.infer<typeof RefundView>;

export const RefundableInvoice = z.object({
  invoiceId: z.string().uuid(),
  number: z.string(),
  tenantId: z.string().uuid(),
  storeName: z.string(),
  issuedAt: z.string(),
  amountPaise: z.number().int(),
  currency: z.string(),
  refundedPaise: z.number().int(),
  gateway: z.enum(["razorpay", "cashfree", "paypal"]).nullable(),
});
export type RefundableInvoice = z.infer<typeof RefundableInvoice>;

export const platformRefundsContract = {
  invoices: oc.route({ method: "GET", path: "/platform/refunds/invoices" }).output(z.array(RefundableInvoice)),
  list: oc.route({ method: "GET", path: "/platform/refunds" }).output(z.array(RefundView)),
  /** Platform owner only. Whole or part of a paid platform invoice. */
  create: oc
    .route({ method: "POST", path: "/platform/refunds" })
    .input(
      z.object({
        invoiceId: z.string().uuid(),
        amountPaise: z.number().int().min(100),
        reason: RefundReason,
        note: z.string().max(500).optional(),
        method: z.enum(["gateway", "manual"]),
        reference: z.string().max(120).optional(),
        cancelSubscription: z.boolean().optional(),
      }),
    )
    .output(RefundView.extend({ subscriptionError: z.string().nullable() })),
  check: oc.route({ method: "POST", path: "/platform/refunds/{id}/check" }).input(z.object({ id: z.string().uuid() })).output(RefundView),
};

const TestGateway = z.enum(["razorpay", "cashfree"]);
export const BillingTestView = z.object({
  liveTestLock: z.boolean(),
  mode: z.enum(["test", "live"]),
  plans: z.array(z.object({ gateway: TestGateway, code: z.string(), name: z.string(), pricePaise: z.number().int(), priceUsdCents: z.number().int().nullable(), cycleDays: z.number().int(), tenantIds: z.array(z.string().uuid()) })),
  stores: z.array(z.object({ tenantId: z.string().uuid(), name: z.string(), slug: z.string() })),
});
export type BillingTestView = z.infer<typeof BillingTestView>;

/** Platform owner only: the hidden live-billing test plans and the lock that limits live payments to their stores. */
export const platformBillingTestContract = {
  get: oc.route({ method: "GET", path: "/platform/billing-test" }).output(BillingTestView),
  save: oc
    .route({ method: "POST", path: "/platform/billing-test" })
    .input(z.object({ gateway: TestGateway, pricePaise: z.number().int(), priceUsdCents: z.number().int().min(50).nullable().optional(), cycleDays: z.number().int(), tenantIds: z.array(z.string().uuid()).max(20) }))
    .output(BillingTestView),
  setLock: oc.route({ method: "POST", path: "/platform/billing-test/lock" }).input(z.object({ locked: z.boolean() })).output(BillingTestView),
};

export const platformPromotionsContract = {
  list: oc.route({ method: "GET", path: "/platform/promotions" }).output(z.array(PromotionView)),
  /** Platform owner only. A promotion lasts 1 to 12 months. */
  create: oc
    .route({ method: "POST", path: "/platform/promotions" })
    .input(
      z.object({
        code: z.string().min(3).max(32),
        name: z.string().min(1).max(80),
        description: z.string().max(300).nullable().optional(),
        kind: PromotionKind,
        percentOff: z.number().int().min(1).max(100).nullable().optional(),
        durationMonths: z.number().int().min(1).max(12),
        appliesToPlanCodes: z.array(z.string().max(30)).max(10).optional(),
        maxRedemptions: z.number().int().min(1).nullable().optional(),
        validFrom: z.string().nullable().optional(),
        validUntil: z.string().nullable().optional(),
        razorpayOfferIdTest: z.string().max(40).nullable().optional(),
        razorpayOfferIdLive: z.string().max(40).nullable().optional(),
      }),
    )
    .output(PromotionView),
  /** Platform owner only. Terms (code, kind, percent, length, and the rest) change only while no store has used the promotion; once used, only `isActive` may change. */
  update: oc
    .route({ method: "PATCH", path: "/platform/promotions/{id}" })
    .input(
      z.object({
        id: z.string().uuid(),
        code: z.string().min(3).max(32).optional(),
        kind: PromotionKind.optional(),
        percentOff: z.number().int().min(1).max(100).nullable().optional(),
        durationMonths: z.number().int().min(1).max(12).optional(),
        name: z.string().min(1).max(80).optional(),
        description: z.string().max(300).nullable().optional(),
        appliesToPlanCodes: z.array(z.string().max(30)).max(10).optional(),
        maxRedemptions: z.number().int().min(1).nullable().optional(),
        validFrom: z.string().nullable().optional(),
        validUntil: z.string().nullable().optional(),
        isActive: z.boolean().optional(),
        razorpayOfferIdTest: z.string().max(40).nullable().optional(),
        razorpayOfferIdLive: z.string().max(40).nullable().optional(),
      }),
    )
    .output(PromotionView),
  /** Platform owner only: moves a promotion to the Archive tab (switched off) or restores it. */
  setArchived: oc
    .route({ method: "POST", path: "/platform/promotions/{id}/archive" })
    .input(z.object({ id: z.string().uuid(), archived: z.boolean() }))
    .output(PromotionView),
  /** Platform owner only: deletes an archived promotion; refused while a store is still on it. */
  delete: oc
    .route({ method: "DELETE", path: "/platform/promotions/{id}" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ ok: z.boolean() })),
  /** The stores that received a promotion (active first), for the "In use" tab. */
  listStores: oc
    .route({ method: "GET", path: "/platform/promotions/{id}/stores" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.array(PromotionStoreView)),
  listForTenant: oc
    .route({ method: "GET", path: "/platform/tenants/{tenantId}/promotions" })
    .input(z.object({ tenantId: z.string().uuid() }))
    .output(z.array(TenantPromotionView)),
  /** Platform owner only: give a store a promotion or custom terms (for example a free year). */
  grant: oc
    .route({ method: "POST", path: "/platform/tenants/{tenantId}/promotions" })
    .input(
      z.object({
        tenantId: z.string().uuid(),
        promotionId: z.string().uuid().optional(),
        custom: PromotionTermsInput.optional(),
        termMonths: z.union([z.literal(6), z.literal(12), z.literal(36)]),
        note: z.string().max(300).optional(),
        /** For free terms on a store with automatic payment set up: cancel that subscription first. */
        cancelSubscription: z.boolean().optional(),
      }),
    )
    .output(TenantPromotionView),
  /** A store's payment subscription as Super Admin shows it (no gateway ids). */
  subscription: oc
    .route({ method: "GET", path: "/platform/tenants/{tenantId}/subscription" })
    .input(z.object({ tenantId: z.string().uuid() }))
    .output(z.object({ status: z.string().nullable(), gateway: z.string().nullable(), hasSubscription: z.boolean(), approved: z.boolean(), cancelAt: z.string().nullable() })),
  /** Platform owner only: stops a store's automatic payment (at the end of the paid period if it is already charging). */
  cancelSubscription: oc
    .route({ method: "POST", path: "/platform/tenants/{tenantId}/subscription/cancel" })
    .input(z.object({ tenantId: z.string().uuid() }))
    .output(z.object({ cancelAt: z.string().nullable() })),
  cancelGrant: oc
    .route({ method: "POST", path: "/platform/promotions/grants/{id}/cancel" })
    .input(z.object({ id: z.string().uuid(), reason: z.string().max(300).optional() }))
    .output(z.object({ ok: z.boolean() })),
  /** A read-only preview, so it is a GET (nothing is written). */
  quote: oc
    .route({ method: "GET", path: "/platform/promotions/quote" })
    .input(
      z.object({
        planCode: z.string().min(1).max(30),
        termMonths: z.union([z.literal(6), z.literal(12), z.literal(36)]),
        promotionId: z.string().uuid().optional(),
        custom: PromotionTermsInput.optional(),
      }),
    )
    .output(TermQuoteView),
};

export const platformStaffContract = {
  list: oc
    .route({ method: "GET", path: "/platform/staff" })
    .output(z.array(PlatformStaffMember)),
  invite: oc
    .route({ method: "POST", path: "/platform/staff/invitations" })
    .input(
      z.object({
        email: z.string().email(),
        role: z.enum(["platform_owner", "platform_admin", "platform_support"]),
      }),
    )
    .output(
      z.object({
        id: z.string(),
        email: z.string(),
        role: z.string(),
        /** Shown once to the inviter: only its hash is stored. */
        token: z.string(),
        inviteUrl: z.string(),
        expiresAt: z.string(),
      }),
    ),
  updateRole: oc
    .route({ method: "POST", path: "/platform/staff/{userId}/role" })
    .input(
      z.object({
        userId: z.string().uuid(),
        role: z.enum(["platform_owner", "platform_admin", "platform_support"]),
      }),
    )
    .output(z.object({ ok: z.boolean(), targetUserId: z.string(), newRole: z.string() })),
  deactivate: oc
    .route({ method: "POST", path: "/platform/staff/{userId}/deactivate" })
    .input(z.object({ userId: z.string().uuid() }))
    .output(z.object({ ok: z.boolean(), targetUserId: z.string(), isActive: z.boolean() })),
  reactivate: oc
    .route({ method: "POST", path: "/platform/staff/{userId}/reactivate" })
    .input(z.object({ userId: z.string().uuid() }))
    .output(z.object({ ok: z.boolean(), targetUserId: z.string(), isActive: z.boolean() })),
};

export const platformAuditContract = {
  list: oc
    .route({ method: "GET", path: "/platform/audit" })
    .input(
      z.object({
        tenantId: z.string().optional(),
        actorUserId: z.string().optional(),
        action: z.string().optional(),
        /** Case-insensitive "contains" match on the action name (for the search box). */
        actionContains: z.string().max(100).optional(),
        /** ISO timestamps, inclusive start and exclusive end. */
        from: z.string().optional(),
        to: z.string().optional(),
        /** "hide" (default) leaves archived rows out, "only" shows just them, "all" shows everything. */
        archived: z.enum(["hide", "only", "all"]).optional(),
        limit: z.number().int().optional(),
        offset: z.number().int().optional(),
      }).optional(),
    )
    .output(z.array(PlatformAuditLog)),
  /** Hides rows from the default view. Rows are never deleted or edited. */
  archive: oc
    .route({ method: "POST", path: "/platform/audit/archive" })
    .input(z.object({ ids: z.array(z.string().uuid()).min(1).max(200) }))
    .output(z.object({ archived: z.number() })),
  unarchive: oc
    .route({ method: "POST", path: "/platform/audit/unarchive" })
    .input(z.object({ ids: z.array(z.string().uuid()).min(1).max(200) }))
    .output(z.object({ unarchived: z.number() })),
  exportCsv: oc
    .route({ method: "GET", path: "/platform/audit/export" })
    .input(
      z.object({
        tenantId: z.string().optional(),
        action: z.string().optional(),
      }).optional(),
    )
    .output(z.object({ csv: z.string() })),
};

export const PlatformEmailSettingsView = z.object({
  provider: z.string(),
  host: z.string(),
  port: z.number(),
  secureMode: z.enum(["starttls", "ssl"]),
  username: z.string(),
  passwordConfigured: z.boolean(),
  passwordLastFour: z.string().nullable().optional(),
  fromEmail: z.string(),
  fromName: z.string(),
  replyTo: z.string().nullable().optional(),
  enabled: z.boolean(),
  lastTestAt: z.string().nullable().optional(),
  lastTestStatus: z.string().nullable().optional(),
  lastTestError: z.string().nullable().optional(),
  updatedAt: z.string().optional(),
});
export type PlatformEmailSettingsView = z.infer<typeof PlatformEmailSettingsView>;

export const PlatformEmailLogEntry = z.object({
  id: z.string(),
  tenantId: z.string().nullable().optional(),
  toEmail: z.string(),
  template: z.string(),
  status: z.string(),
  providerMessageId: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type PlatformEmailLogEntry = z.infer<typeof PlatformEmailLogEntry>;

export const platformEmailContract = {
  get: oc
    .route({ method: "GET", path: "/platform/email/settings" })
    .output(PlatformEmailSettingsView),
  update: oc
    .route({ method: "POST", path: "/platform/email/settings" })
    .input(
      z.object({
        provider: z.string().default("zoho_zeptomail"),
        host: z.string(),
        port: z.number().int(),
        secureMode: z.enum(["starttls", "ssl"]),
        username: z.string(),
        password: z.string().optional(), // write-only, optional on update if already saved
        fromEmail: z.string().email(),
        fromName: z.string(),
        replyTo: z.string().email().nullable().optional().or(z.literal("")),
        enabled: z.boolean(),
      }),
    )
    .output(z.object({ ok: z.boolean() })),
  sendTest: oc
    .route({ method: "POST", path: "/platform/email/test" })
    .input(
      z.object({
        toEmail: z.string().email(),
      }),
    )
    .output(
      z.object({
        ok: z.boolean(),
        status: z.string(),
        error: z.string().optional(),
        messageId: z.string().optional(),
      }),
    ),
  recentDeliveries: oc
    .route({ method: "GET", path: "/platform/email/deliveries" })
    .input(
      z.object({
        failedOnly: z.boolean().optional(),
        limit: z.number().int().optional(),
      }).optional(),
    )
    .output(z.array(PlatformEmailLogEntry)),
};

export const PlatformStorageConnectionView = z.object({
  id: z.string().uuid(),
  name: z.string(),
  driver: z.enum(["local", "r2", "s3"]),
  purpose: z.enum(["public_media", "private_files"]),
  isActive: z.boolean(),
  status: z.enum(["untested", "ok", "failed"]),
  lastTestAt: z.string().nullable().optional(),
  lastTestError: z.string().nullable().optional(),
  endpoint: z.string().nullable().optional(),
  region: z.string().nullable().optional(),
  bucket: z.string().nullable().optional(),
  publicBaseUrl: z.string().nullable().optional(),
  forcePathStyle: z.boolean().optional(),
  localDir: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
  directBrowserUpload: z.boolean().optional(),
  hasAccessKey: z.boolean(),
  accessKeyIdLast4: z.string().nullable().optional(),
  hasSecretAccessKey: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PlatformStorageConnectionView = z.infer<typeof PlatformStorageConnectionView>;

export const CreatePlatformStorageConnectionInput = z.object({
  name: z.string().min(1).max(100),
  driver: z.enum(["local", "r2", "s3"]),
  purpose: z.enum(["public_media", "private_files"]),
  endpoint: z.string().optional(),
  region: z.string().optional(),
  bucket: z.string().optional(),
  publicBaseUrl: z.string().optional(),
  forcePathStyle: z.boolean().optional(),
  localDir: z.string().optional(),
  accountId: z.string().optional(),
  directBrowserUpload: z.boolean().optional(),
  accessKeyId: z.string().optional(),
  secretAccessKey: z.string().optional(),
});
export type CreatePlatformStorageConnectionInput = z.infer<typeof CreatePlatformStorageConnectionInput>;

export const UpdatePlatformStorageConnectionInput = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(100).optional(),
  driver: z.enum(["local", "r2", "s3"]).optional(),
  purpose: z.enum(["public_media", "private_files"]).optional(),
  endpoint: z.string().nullable().optional(),
  region: z.string().nullable().optional(),
  bucket: z.string().nullable().optional(),
  publicBaseUrl: z.string().nullable().optional(),
  forcePathStyle: z.boolean().optional(),
  localDir: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
  directBrowserUpload: z.boolean().optional(),
  accessKeyId: z.string().optional(),
  secretAccessKey: z.string().optional(),
});
export type UpdatePlatformStorageConnectionInput = z.infer<typeof UpdatePlatformStorageConnectionInput>;

export const PlatformStorageStatsView = z.object({
  totalBytes: z.number(),
  totalFiles: z.number(),
  byConnection: z.array(
    z.object({
      connectionId: z.string().nullable(),
      connectionName: z.string().nullable(),
      bytes: z.number(),
      files: z.number(),
    }),
  ),
  topTenants: z.array(
    z.object({
      tenantId: z.string().nullable(),
      tenantName: z.string(),
      bytes: z.number(),
      files: z.number(),
    }),
  ),
});
export type PlatformStorageStatsView = z.infer<typeof PlatformStorageStatsView>;

export const platformStorageContract = {
  list: oc
    .route({ method: "GET", path: "/platform/storage/connections" })
    .output(z.array(PlatformStorageConnectionView)),
  stats: oc
    .route({ method: "GET", path: "/platform/storage/stats" })
    .output(PlatformStorageStatsView),
  get: oc
    .route({ method: "GET", path: "/platform/storage/connections/{id}" })
    .input(z.object({ id: z.string().uuid() }))
    .output(PlatformStorageConnectionView),
  create: oc
    .route({ method: "POST", path: "/platform/storage/connections" })
    .input(CreatePlatformStorageConnectionInput)
    .output(z.object({ id: z.string().uuid(), ok: z.boolean() })),
  update: oc
    .route({ method: "PATCH", path: "/platform/storage/connections/{id}" })
    .input(UpdatePlatformStorageConnectionInput)
    .output(z.object({ ok: z.boolean() })),
  activate: oc
    .route({ method: "POST", path: "/platform/storage/connections/{id}/activate" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ ok: z.boolean() })),
  test: oc
    .route({ method: "POST", path: "/platform/storage/connections/{id}/test" })
    .input(z.object({ id: z.string().uuid() }))
    .output(
      z.object({
        ok: z.boolean(),
        status: z.string(),
        error: z.string().optional(),
        corsOk: z.boolean().optional(),
        corsDetails: z.string().optional(),
      }),
    ),
  delete: oc
    .route({ method: "DELETE", path: "/platform/storage/connections/{id}" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ ok: z.boolean() })),
};

export const PlatformIntegrationsOverview = z.object({
  channels: z.object({
    email: z.object({
      status: z.enum(["active", "not_configured", "failing"]),
      sent7d: z.number(),
      failed7d: z.number(),
      provider: z.string().nullable(),
    }),
    sms: z.object({
      status: z.enum(["active", "not_configured", "not_enrolled", "failing"]),
      sent7d: z.number(),
      failed7d: z.number(),
      provider: z.string().nullable(),
    }),
    whatsapp: z.object({
      status: z.enum(["active", "not_configured", "not_enrolled", "failing"]),
      sent7d: z.number(),
      failed7d: z.number(),
      provider: z.string().nullable(),
    }),
  }),
  storage: z.object({
    activeConnections: z.number(),
    totalBytes: z.number(),
    totalFiles: z.number(),
  }),
  payments: z.object({
    enabledProviders: z.array(z.string()),
    providers: z.array(z.object({ provider: z.string(), name: z.string(), enabled: z.boolean(), liveAllowed: z.boolean(), connectedStores: z.number(), activeStores: z.number() })),
    totalConnectedStores: z.number(),
  }),
});
export type PlatformIntegrationsOverview = z.infer<typeof PlatformIntegrationsOverview>;

export const ChannelStatsView = z.object({
  channel: z.enum(["email", "sms", "whatsapp"]),
  range: z.enum(["24h", "7d", "30d"]),
  sent: z.number(),
  failed: z.number(),
  skipped: z.number(),
  total: z.number(),
  successRate: z.number(),
  daily: z.array(
    z.object({
      date: z.string(),
      sent: z.number(),
      failed: z.number(),
      skipped: z.number(),
    }),
  ),
});
export type ChannelStatsView = z.infer<typeof ChannelStatsView>;

export const ChannelTransactionEntry = z.object({
  id: z.string(),
  channel: z.enum(["email", "sms", "whatsapp"]),
  createdAt: z.string(),
  recipient: z.string(),
  template: z.string(),
  tenantId: z.string().nullable().optional(),
  tenantName: z.string().nullable().optional(),
  status: z.enum(["sent", "failed", "skipped"]),
  provider: z.string().nullable().optional(),
  providerMessageId: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
});
export type ChannelTransactionEntry = z.infer<typeof ChannelTransactionEntry>;

export const ChannelTransactionsView = z.object({
  items: z.array(ChannelTransactionEntry),
  total: z.number(),
});
export type ChannelTransactionsView = z.infer<typeof ChannelTransactionsView>;

export const PlatformChannelProviderView = z.object({
  id: z.string(),
  channel: z.enum(["sms", "whatsapp"]),
  provider: z.string(),
  displayName: z.string(),
  config: z.record(z.string(), z.unknown()),
  hasSecret: z.boolean(),
  enabled: z.boolean(),
  isDefault: z.boolean(),
  lastTestAt: z.string().nullable().optional(),
  lastTestStatus: z.string().nullable().optional(),
  lastTestError: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PlatformChannelProviderView = z.infer<typeof PlatformChannelProviderView>;

export const CreatePlatformChannelProviderInput = z.object({
  channel: z.enum(["sms", "whatsapp"]),
  provider: z.literal("zoho_cpaas"),
  displayName: z.string().min(1).max(100),
  config: z.record(z.string(), z.unknown()).default({}),
  secret: z.string().optional(),
  enabled: z.boolean().default(false),
  isDefault: z.boolean().default(false),
});
export type CreatePlatformChannelProviderInput = z.infer<typeof CreatePlatformChannelProviderInput>;

export const UpdatePlatformChannelProviderInput = z.object({
  id: z.string().uuid(),
  displayName: z.string().min(1).max(100).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  secret: z.string().optional(),
  enabled: z.boolean().optional(),
  isDefault: z.boolean().optional(),
});
export type UpdatePlatformChannelProviderInput = z.infer<typeof UpdatePlatformChannelProviderInput>;

export const PlatformPaymentProviderView = z.object({
  provider: z.enum(["razorpay", "stripe", "cashfree", "paypal"]),
  displayName: z.string(),
  enabled: z.boolean(),
  liveModeAllowed: z.boolean(),
  connectedStores: z.number(),
  activeStores: z.number(),
  updatedAt: z.string(),
});
export type PlatformPaymentProviderView = z.infer<typeof PlatformPaymentProviderView>;

export const PlatformGoogleView = z.object({
  enabled: z.boolean(),
  staffSignupAllowed: z.boolean(),
  customerSigninAllowed: z.boolean(),
  oneTapAllowed: z.boolean(),
  clientId: z.string().nullable(),
  secretConfigured: z.boolean(),
  lastTestAt: z.string().nullable(),
  lastTestStatus: z.enum(["success", "failed"]).nullable(),
  lastTestError: z.string().nullable(),
  linkedUsers: z.number(),
  customerStoresConnected: z.number(),
  updatedAt: z.string().nullable(),
});
export type PlatformGoogleView = z.infer<typeof PlatformGoogleView>;

export const PlatformAuthOverview = z.object({
  email: z.object({ totalStores: z.number(), storesDisabled: z.number(), mailerConfigured: z.boolean() }),
  phone: z.object({ totalStores: z.number(), storesDisabled: z.number() }),
  google: PlatformGoogleView,
});
export type PlatformAuthOverview = z.infer<typeof PlatformAuthOverview>;

const BillingKeySetView = z.object({
  keyId: z.string().nullable(),
  secretConfigured: z.boolean(),
  secretLastFour: z.string().nullable(),
  webhookSecretConfigured: z.boolean(),
});

const InvoiceProfile = z.object({
  legalName: z.string().nullable(),
  address: z.string().nullable(),
  state: z.string().nullable(),
  gstin: z.string().nullable(),
  sac: z.string().nullable(),
  gstRateBps: z.number().int(),
});

export const PlatformBillingSettingsView = z.object({
  invoice: InvoiceProfile,
  /** The national (INR) gateway. PayPal is the international gateway and is switched on by `paypalEnabled`. */
  provider: z.enum(["razorpay", "cashfree"]),
  paypalEnabled: z.boolean(),
  /** The international (USD) primary gateway; the other of PayPal and Razorpay is its backup while `internationalBackupEnabled`. */
  internationalProvider: z.enum(["paypal", "razorpay"]),
  /** India: when the national primary cannot take a payment, the other national gateway is tried. */
  nationalBackupEnabled: z.boolean(),
  internationalBackupEnabled: z.boolean(),
  mode: z.enum(["test", "live"]),
  enabled: z.boolean(),
  graceDays: z.number().int(),
  test: BillingKeySetView,
  live: BillingKeySetView,
  cashfree: z.object({ test: BillingKeySetView, live: BillingKeySetView }),
  paypal: z.object({ test: BillingKeySetView, live: BillingKeySetView }),
  trial: z.object({ enabled: z.boolean(), days: z.number().int() }),
  webhookUrl: z.string(),
  cashfreeWebhookUrl: z.string(),
  paypalWebhookUrl: z.string(),
  usingEnvFallback: z.boolean(),
  lastTestAt: z.string().nullable(),
  lastTestStatus: z.enum(["success", "failed"]).nullable(),
  lastTestError: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type PlatformBillingSettingsView = z.infer<typeof PlatformBillingSettingsView>;

const CashfreeKeysInput = z.object({
  clientId: z.string().max(80).optional(),
  clientSecret: z.string().max(200).optional(), // write-only
});

const PayPalKeysInput = z.object({
  clientId: z.string().max(120).optional(),
  clientSecret: z.string().max(200).optional(), // write-only
  webhookId: z.string().max(80).optional(),
});

const BillingKeysInput = z.object({
  keyId: z.string().max(80).optional(),
  keySecret: z.string().max(200).optional(), // write-only
  webhookSecret: z.string().max(200).optional(), // write-only
});

const BillingPlanIntervalView = z.object({ pricePaise: z.number(), razorpayPlanId: z.string().nullable(), inSync: z.boolean() });
export const BillingPlansView = z.object({
  mode: z.enum(["test", "live"]),
  canSync: z.boolean(),
  plans: z.array(
    z.object({
      planId: z.string(),
      code: z.string(),
      name: z.string(),
      monthly: BillingPlanIntervalView,
      yearly: BillingPlanIntervalView,
      /** USD plans (`pricePaise` holds cents), used when Razorpay bills stores outside India. */
      monthlyUsd: BillingPlanIntervalView,
      yearlyUsd: BillingPlanIntervalView,
    }),
  ),
});
export type BillingPlansView = z.infer<typeof BillingPlansView>;

export const platformIntegrationsContract = {
  billingPlans: oc
    .route({ method: "GET", path: "/platform/integrations/billing/plans" })
    .output(BillingPlansView),
  syncBillingPlans: oc
    .route({ method: "POST", path: "/platform/integrations/billing/plans/sync" })
    .input(z.object({ currency: z.enum(["INR", "USD"]).optional() }).optional())
    .output(
      z.object({
        mode: z.enum(["test", "live"]),
        created: z.number(),
        unchanged: z.number(),
        failed: z.array(z.object({ plan: z.string(), interval: z.enum(["monthly", "yearly"]), error: z.string() })),
      }),
    ),
  billingSettings: oc
    .route({ method: "GET", path: "/platform/integrations/billing/settings" })
    .output(PlatformBillingSettingsView),
  updateBillingSettings: oc
    .route({ method: "PATCH", path: "/platform/integrations/billing/settings" })
    .input(
      z.object({
        provider: z.enum(["razorpay", "cashfree"]).optional(),
        paypalEnabled: z.boolean().optional(),
        internationalProvider: z.enum(["paypal", "razorpay"]).optional(),
        nationalBackupEnabled: z.boolean().optional(),
        internationalBackupEnabled: z.boolean().optional(),
        trial: z.object({ enabled: z.boolean().optional(), days: z.number().int().min(1).max(90).optional() }).optional(),
        cashfree: z.object({ test: CashfreeKeysInput.optional(), live: CashfreeKeysInput.optional() }).optional(),
        paypal: z.object({ test: PayPalKeysInput.optional(), live: PayPalKeysInput.optional() }).optional(),
        mode: z.enum(["test", "live"]).optional(),
        enabled: z.boolean().optional(),
        graceDays: z.number().int().min(0).max(30).optional(),
        invoice: z
          .object({
            legalName: z.string().max(200).optional(),
            address: z.string().max(500).optional(),
            state: z.string().max(80).optional(),
            gstin: z.string().max(20).optional(),
            sac: z.string().max(12).optional(),
            gstRateBps: z.number().int().min(0).max(2800).optional(),
          })
          .optional(),
        test: BillingKeysInput.optional(),
        live: BillingKeysInput.optional(),
      }),
    )
    .output(z.object({ ok: z.literal(true) })),
  testBillingConnection: oc
    .route({ method: "POST", path: "/platform/integrations/billing/test" })
    .input(z.object({ mode: z.enum(["test", "live"]).optional(), provider: z.enum(["razorpay", "cashfree", "paypal"]).optional() }))
    .output(z.object({ ok: z.boolean(), mode: z.enum(["test", "live"]), provider: z.enum(["razorpay", "cashfree", "paypal"]), error: z.string().optional() })),
  paymentProviders: oc
    .route({ method: "GET", path: "/platform/integrations/payments/providers" })
    .output(z.array(PlatformPaymentProviderView)),
  updatePaymentProvider: oc
    .route({ method: "PATCH", path: "/platform/integrations/payments/providers/{provider}" })
    .input(
      z.object({
        provider: z.enum(["razorpay", "stripe", "cashfree", "paypal"]),
        enabled: z.boolean().optional(),
        liveModeAllowed: z.boolean().optional(),
      }),
    )
    .output(z.object({ ok: z.literal(true) })),
  authOverview: oc
    .route({ method: "GET", path: "/platform/integrations/auth" })
    .output(PlatformAuthOverview),
  updateGoogleAuth: oc
    .route({ method: "PATCH", path: "/platform/integrations/auth/google" })
    .input(
      z.object({
        enabled: z.boolean().optional(),
        staffSignupAllowed: z.boolean().optional(),
        customerSigninAllowed: z.boolean().optional(),
        oneTapAllowed: z.boolean().optional(),
      }),
    )
    .output(z.object({ ok: z.literal(true) })),
  setGoogleClient: oc
    .route({ method: "PUT", path: "/platform/integrations/auth/google/client" })
    .input(z.object({ clientId: z.string().min(10).max(200), clientSecret: z.string().max(500).optional() }))
    .output(z.object({ ok: z.literal(true) })),
  testGoogleClient: oc
    .route({ method: "POST", path: "/platform/integrations/auth/google/test" })
    .output(z.object({ ok: z.boolean(), error: z.string().optional() })),
  overview: oc
    .route({ method: "GET", path: "/platform/integrations/overview" })
    .output(PlatformIntegrationsOverview),
  channelStats: oc
    .route({ method: "GET", path: "/platform/integrations/channels/{channel}/stats" })
    .input(
      z.object({
        channel: z.enum(["email", "sms", "whatsapp"]),
        range: z.enum(["24h", "7d", "30d"]).default("7d"),
      }),
    )
    .output(ChannelStatsView),
  channelTransactions: oc
    .route({ method: "GET", path: "/platform/integrations/channels/{channel}/transactions" })
    .input(
      z.object({
        channel: z.enum(["email", "sms", "whatsapp"]),
        status: z.enum(["sent", "failed", "skipped"]).optional(),
        template: z.string().optional(),
        tenantId: z.string().uuid().optional(),
        failedOnly: z.boolean().optional(),
        search: z.string().optional(),
        limit: z.number().int().min(1).max(100).default(50).optional(),
        offset: z.number().int().min(0).default(0).optional(),
      }),
    )
    .output(ChannelTransactionsView),
  listProviders: oc
    .route({ method: "GET", path: "/platform/integrations/channels/{channel}/providers" })
    .input(z.object({ channel: z.enum(["sms", "whatsapp"]) }))
    .output(z.array(PlatformChannelProviderView)),
  createProvider: oc
    .route({ method: "POST", path: "/platform/integrations/channels/providers" })
    .input(CreatePlatformChannelProviderInput)
    .output(PlatformChannelProviderView),
  updateProvider: oc
    .route({ method: "PATCH", path: "/platform/integrations/channels/providers/{id}" })
    .input(UpdatePlatformChannelProviderInput)
    .output(PlatformChannelProviderView),
  deleteProvider: oc
    .route({ method: "DELETE", path: "/platform/integrations/channels/providers/{id}" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ success: z.boolean(), id: z.string() })),
  setDefaultProvider: oc
    .route({ method: "POST", path: "/platform/integrations/channels/providers/{id}/default" })
    .input(z.object({ id: z.string().uuid() }))
    .output(z.object({ success: z.boolean() })),
  testProvider: oc
    .route({ method: "POST", path: "/platform/integrations/channels/providers/{id}/test" })
    .input(
      z.object({
        id: z.string().uuid(),
        to: z.string().min(5).max(20),
      }),
    )
    .output(
      z.object({
        ok: z.boolean(),
        error: z.string().nullable().optional(),
        providerMessageId: z.string().nullable().optional(),
      }),
    ),
};

const loginPanelSchema = z.object({
  heading: z.string(),
  body: z.string(),
  textColor: z.string(),
  backgroundFrom: z.string(),
  backgroundTo: z.string(),
  imageUrl: z.string().nullable(),
  verticalAlign: z.enum(["top", "middle", "bottom"]).default("middle"),
});

/** Platform-wide operational settings (Super Admin toggle). Security posture: owner-only updates. */
export const platformSettingsContract = {
  get: oc
    .route({ method: "GET", path: "/platform/settings" })
    .output(
      z.object({
        requireStaffMfa: z.boolean(),
        /** True when the toggle row exists; false means the value is the environment default. */
        explicit: z.boolean(),
        updatedAt: z.string().nullable(),
        updatedByEmail: z.string().nullable(),
      }),
    ),
  update: oc
    .route({ method: "POST", path: "/platform/settings" })
    .input(
      z.object({
        requireStaffMfa: z.boolean(),
      }),
    )
    .output(z.object({ ok: z.boolean(), requireStaffMfa: z.boolean() })),
  /** The panel beside the admin sign-in form. Admins and owners edit it; the page reads it through a public endpoint. */
  getLoginPanel: oc.route({ method: "GET", path: "/platform/settings/login-panel" }).output(loginPanelSchema.extend({ explicit: z.boolean() })),
  updateLoginPanel: oc.route({ method: "POST", path: "/platform/settings/login-panel" }).input(loginPanelSchema).output(loginPanelSchema),
};

const BrandAssetSchema = z.object({
  url: z.string(),
  width: z.number().nullable().optional(),
  height: z.number().nullable().optional(),
  alt: z.string().optional(),
});
const BrandLogoSetSchema = z.object({ full: BrandAssetSchema.nullable(), icon: BrandAssetSchema.nullable() });
const BrandButtonSchema = z.object({ background: z.string(), text: z.string() });
/** Platform brand tokens ("dark" and "light" name the surface the asset sits on). Validated server-side by parseBrandTokens. */
export const PlatformBrandTokensSchema = z.object({
  logo: z.object({ dark: BrandLogoSetSchema, light: BrandLogoSetSchema }),
  favicon: BrandAssetSchema.nullable(),
  color: z.object({ primary: z.string(), secondary: z.string() }),
  button: z.object({ dark: BrandButtonSchema, light: BrandButtonSchema }),
  identity: z.object({ name: z.string(), tagline: z.string() }),
  font: z.enum(["system", "rounded", "serif", "mono"]),
  logoSize: z.object({ width: z.number().nullable(), height: z.number().nullable() }),
});

/** Platform branding (Super Admin). Read: any staff. Update: platform_admin and above. */
export const platformBrandingContract = {
  get: oc.route({ method: "GET", path: "/platform/branding" }).output(
    z.object({
      tokens: PlatformBrandTokensSchema,
      /** Built-in brand used before anything is saved ("Reset to defaults"). */
      defaults: PlatformBrandTokensSchema,
      css: z.string(),
      version: z.number(),
      explicit: z.boolean(),
      updatedAt: z.string().nullable(),
      updatedByEmail: z.string().nullable(),
    }),
  ),
  update: oc
    .route({ method: "POST", path: "/platform/branding" })
    .input(PlatformBrandTokensSchema)
    .output(z.object({ ok: z.boolean(), version: z.number() })),
  history: oc.route({ method: "GET", path: "/platform/branding/history" }).output(
    z.array(
      z.object({
        version: z.number(),
        action: z.string(),
        createdAt: z.string(),
        updatedByEmail: z.string().nullable(),
        tokens: PlatformBrandTokensSchema,
      }),
    ),
  ),
  restore: oc
    .route({ method: "POST", path: "/platform/branding/restore" })
    .input(z.object({ version: z.number().int().positive() }))
    .output(z.object({ ok: z.boolean(), version: z.number() })),
};

// ---- The platform's own mobile apps (ADR-064): read by the app build, edited in Super Admin ----
export const APP_KEYS = ["merchant-android", "merchant-ios"] as const;
export type AppKey = (typeof APP_KEYS)[number];
const Colour = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour such as #12734a");
const AppVersion = z.string().regex(/^\d{1,3}\.\d{1,3}(\.\d{1,4})?$/, "Use a version such as 1.2.0");
/** https only, so the build never fetches from an internal address by plain HTTP; localhost for development. */
const IconUrl = z.string().max(1000).regex(/^(https:\/\/|http:\/\/localhost[:/])\S+$/, "The icon needs an https address");
export const AppRelease = z.object({
  version: AppVersion,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["testing", "released"]),
  notes: z.string().max(500),
});
export const AppSettings = z.object({
  /** Shown under the icon; launchers cut long names. */
  appName: z.string().trim().min(1, "Give the app a name").max(30, "Keep the name to 30 characters"),
  versionName: AppVersion,
  iconUrl: IconUrl.nullable(),
  /** "logo": a transparent logo placed on the background colour. "full": square artwork that fills the icon. */
  iconStyle: z.enum(["logo", "full"]),
  iconBackground: Colour,
  splashBackground: Colour,
  releases: z.array(AppRelease).max(50),
});
export type AppSettings = z.infer<typeof AppSettings>;
export type AppRelease = z.infer<typeof AppRelease>;
export type PublicAppConfig = Pick<AppSettings, "appName" | "versionName" | "iconUrl" | "iconStyle" | "iconBackground" | "splashBackground">;

export const platformMobileAppsContract = {
  list: oc.route({ method: "GET", path: "/platform/mobile-apps" }).output(
    z.array(
      z.object({
        key: z.enum(APP_KEYS),
        platform: z.enum(["android", "ios"]),
        packageName: z.string(),
        settings: AppSettings,
        version: z.number(),
        updatedAt: z.string().nullable(),
        updatedByEmail: z.string().nullable(),
      }),
    ),
  ),
  save: oc
    .route({ method: "POST", path: "/platform/mobile-apps" })
    .input(z.object({ key: z.enum(APP_KEYS), settings: AppSettings }))
    .output(z.object({ ok: z.literal(true), version: z.number() })),
};

// ---- Account and Profile for platform staff (docs/ACCOUNTS-PROFILE-PLAN.md phase 3) ----
export const PlatformAccount = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  jobTitle: z.string().nullable(),
  role: z.enum(["platform_owner", "platform_admin", "platform_support"]),
  roleLabel: z.string(),
  can: z.array(z.string()),
  cannot: z.array(z.string()),
  mfa: z.object({ enabled: z.boolean(), required: z.boolean(), enrolledAt: z.string().nullable() }),
  createdAt: z.string(),
  supportSessions: z.array(z.object({ id: z.string(), storeName: z.string(), scope: z.string(), consent: z.string(), expiresAt: z.string() })),
});
export type PlatformAccount = z.infer<typeof PlatformAccount>;

export const platformAccountContract = {
  get: oc.route({ method: "GET", path: "/platform/account" }).output(PlatformAccount),
  update: oc
    .route({ method: "PUT", path: "/platform/account" })
    .input(z.object({ name: z.string().min(1).max(120).optional(), phone: z.string().max(20).nullable().optional(), jobTitle: z.string().max(80).nullable().optional() }))
    .output(PlatformAccount),
  sessions: oc.route({ method: "GET", path: "/platform/account/sessions" }).output(
    z.array(z.object({ id: z.string(), device: z.string(), ip: z.string().nullable(), signedInAt: z.string(), lastActiveAt: z.string(), current: z.boolean() })),
  ),
  revokeSession: oc
    .route({ method: "POST", path: "/platform/account/sessions/revoke" })
    .input(z.object({ id: z.string().min(1) }))
    .output(z.object({ revoked: z.boolean() })),
  revokeOtherSessions: oc.route({ method: "POST", path: "/platform/account/sessions/revoke-others" }).output(z.object({ count: z.number() })),
  securityEvents: oc.route({ method: "GET", path: "/platform/account/security-events" }).output(
    z.array(z.object({ id: z.string(), type: z.string(), ip: z.string().nullable(), device: z.string(), at: z.string() })),
  ),
  activity: oc.route({ method: "GET", path: "/platform/account/activity" }).output(
    z.array(z.object({ id: z.string(), action: z.string(), targetType: z.string(), targetId: z.string(), tenantId: z.string().nullable(), at: z.string() })),
  ),
};

// ---------------------------------------------------------------------------------------------------------------------
// Backups (docs/BACKUP-DR-PLAN.md G10). Status, alert policy and the restore drill log. It never changes how backups run.
// ---------------------------------------------------------------------------------------------------------------------

export const BackupSettingsSchema = z.object({
  dumpMaxAgeHours: z.number().int(),
  walMaxLagMinutes: z.number().int(),
  drillEveryDays: z.number().int(),
  walArchivingExpected: z.boolean(),
  alertEmails: z.array(z.string()),
  updatedAt: z.string(),
});

export const BackupOverviewSchema = z.object({
  settings: BackupSettingsSchema,
  latest: z.array(z.object({ kind: z.enum(["dump", "wal", "drill"]), ok: z.boolean(), detail: z.record(z.string(), z.unknown()), checkedAt: z.string() })),
  history: z.array(z.object({ kind: z.enum(["dump", "wal", "drill"]), ok: z.boolean(), checkedAt: z.string() })),
  drills: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(["dump", "pitr", "tenant", "rebuild"]),
      result: z.enum(["pass", "fail"]),
      drilledAt: z.string(),
      rtoSeconds: z.number().nullable(),
      rpoSeconds: z.number().nullable(),
      notes: z.string().nullable(),
    }),
  ),
  config: z.array(z.object({ key: z.string(), label: z.string(), current: z.string(), recommended: z.string(), status: z.enum(["ok", "warn", "todo"]), note: z.string() })),
  monitoring: z.enum(["running", "never_ran"]),
});

// ---- Auth management (ADR-069): people, sessions, AI agents and the security trail ----
const AccessPage = z.coerce.number().int().min(0).max(10_000).optional();
const AccessPageSize = z.coerce.number().int().min(1).max(100).optional();
const AccessAgentSchema = z.object({
  id: z.string(),
  storeId: z.string(),
  storeName: z.string(),
  userId: z.string(),
  userEmail: z.string(),
  app: z.string(),
  protocol: z.string(),
  status: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  calls24h: z.number(),
  refused24h: z.number(),
});
const AccessEventSchema = z.object({ id: z.string(), userId: z.string(), email: z.string(), type: z.string(), ip: z.string().nullable(), device: z.string(), at: z.string() });
const AccessUserId = z.object({ userId: z.string().uuid() });

export const platformAccessContract = {
  overview: oc
    .route({ method: "GET", path: "/platform/access/overview" })
    .output(z.object({ people: z.number(), suspended: z.number(), liveSessions: z.number(), activeAgents: z.number(), lockedOut: z.number() })),
  people: oc
    .route({ method: "GET", path: "/platform/access/people" })
    .input(z.object({ query: z.string().max(200).optional(), filter: z.enum(["all", "platform", "store", "suspended"]).optional(), page: AccessPage, pageSize: AccessPageSize }))
    .output(
      z.object({
        total: z.number(),
        rows: z.array(
          z.object({
            id: z.string(),
            email: z.string(),
            name: z.string(),
            platformRole: z.string().nullable(),
            stores: z.number(),
            authenticator: z.boolean(),
            liveSessions: z.number(),
            lastLoginAt: z.string().nullable(),
            suspended: z.boolean(),
          }),
        ),
      }),
    ),
  person: oc
    .route({ method: "GET", path: "/platform/access/person" })
    .input(AccessUserId)
    .output(
      z.object({
        id: z.string(),
        email: z.string(),
        name: z.string(),
        platformRole: z.string().nullable(),
        createdAt: z.string(),
        suspendedAt: z.string().nullable(),
        suspendedReason: z.string().nullable(),
        storeAuthenticator: z.boolean(),
        platformAuthenticator: z.boolean(),
        stores: z.array(z.object({ id: z.string(), name: z.string(), role: z.string(), status: z.string() })),
        sessions: z.array(z.object({ id: z.string(), device: z.string(), ip: z.string().nullable(), signedInAt: z.string(), lastActiveAt: z.string() })),
        agents: z.array(AccessAgentSchema),
        events: z.array(AccessEventSchema),
      }),
    ),
  agents: oc
    .route({ method: "GET", path: "/platform/access/agents" })
    .input(z.object({ page: AccessPage, pageSize: AccessPageSize }))
    .output(z.object({ total: z.number(), rows: z.array(AccessAgentSchema) })),
  events: oc
    .route({ method: "GET", path: "/platform/access/events" })
    .input(z.object({ type: z.string().max(60).optional(), query: z.string().max(200).optional(), page: AccessPage, pageSize: AccessPageSize }))
    .output(z.object({ total: z.number(), rows: z.array(AccessEventSchema) })),
  signOut: oc.route({ method: "POST", path: "/platform/access/sign-out" }).input(AccessUserId).output(z.object({ sessions: z.number() })),
  suspend: oc
    .route({ method: "POST", path: "/platform/access/suspend" })
    .input(z.object({ userId: z.string().uuid(), reason: z.string().trim().min(3, "Say why").max(300) }))
    .output(z.object({ sessions: z.number(), agents: z.number() })),
  restore: oc.route({ method: "POST", path: "/platform/access/restore" }).input(AccessUserId).output(z.object({ restored: z.boolean() })),
  resetAuthenticator: oc
    .route({ method: "POST", path: "/platform/access/reset-authenticator" })
    .input(z.object({ userId: z.string().uuid(), kind: z.enum(["store", "platform"]) }))
    .output(z.object({ reset: z.boolean() })),
  revokeAgent: oc
    .route({ method: "POST", path: "/platform/access/revoke-agent" })
    .input(z.object({ connectionId: z.string().uuid() }))
    .output(z.object({ revoked: z.boolean() })),
};

export const platformBackupsContract = {
  overview: oc.route({ method: "GET", path: "/platform/backups" }).output(BackupOverviewSchema),
  updateSettings: oc
    .route({ method: "PUT", path: "/platform/backups/settings" })
    .input(
      z.object({
        dumpMaxAgeHours: z.number().int().min(1).max(168).optional(),
        walMaxLagMinutes: z.number().int().min(1).max(1440).optional(),
        drillEveryDays: z.number().int().min(7).max(120).optional(),
        walArchivingExpected: z.boolean().optional(),
        alertEmails: z.array(z.string().max(254)).max(5).optional(),
      }),
    )
    .output(BackupSettingsSchema),
  recordDrill: oc
    .route({ method: "POST", path: "/platform/backups/drills" })
    .input(
      z.object({
        kind: z.enum(["dump", "pitr", "tenant", "rebuild"]),
        result: z.enum(["pass", "fail"]),
        drilledAt: z.string().datetime(),
        rtoSeconds: z.number().int().min(0).max(2_592_000).optional(),
        rpoSeconds: z.number().int().min(0).max(2_592_000).optional(),
        notes: z.string().max(2000).optional(),
      }),
    )
    .output(z.object({ id: z.string() })),
};
