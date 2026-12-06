import { sql } from "drizzle-orm";
import { withTenant, type Db } from "@bs/db";

export class QuotaExceededError extends Error {
  readonly status = 403;
  readonly quotaKey: string;
  readonly current: number;
  readonly limit: number;

  constructor(message: string, quotaKey: string, current: number, limit: number) {
    super(message);
    this.name = "QuotaExceededError";
    this.quotaKey = quotaKey;
    this.current = current;
    this.limit = limit;
  }
}

/** Bytes of digital product files a store holds in the private bucket (ADR-060). */
export async function getTenantDigitalBytes(db: Db, tenantId: string): Promise<number> {
  const res = await withTenant(db, tenantId, (tx) =>
    tx.execute<{ total: string }>(sql`SELECT COALESCE(SUM(bytes), 0)::text AS total FROM digital_assets WHERE tenant_id = ${tenantId} AND kind = 'file' AND status = 'active';`),
  );
  return parseInt(res.rows[0]?.total ?? "0", 10);
}

export type PlanQuotaKey =
  | "products"
  | "variants"
  | "staff_seats"
  | "storage_mb"
  | "media_file_mb"
  | "media_image_mb"
  | "media_video_mb"
  | "media_document_mb"
  | "digital_storage_mb"
  | "digital_file_mb"
  | "orders_month"
  | "emails_month"
  | "uncached_storefront_rpm"
  | "admin_api_rpm"
  | "custom_domains"
  | "installed_apps"
  | "exports_day"
  | "job_concurrency";

export interface QuotaResolution {
  limit: number;
  unit: string;
  enforcement: "hard" | "soft" | "notify";
  source: "override" | "tier" | "plan" | "default";
  tier: string;
}

export interface QuotaUsageItem {
  quotaKey: PlanQuotaKey;
  description: string;
  current: number;
  limit: number;
  unit: string;
  enforcement: "hard" | "soft" | "notify";
  percentUsed: number;
  source: "override" | "tier" | "plan" | "default";
  tier: string;
}

export interface TenantUsageReport {
  tenantId: string;
  tier: string;
  planCode: string | null;
  items: QuotaUsageItem[];
  warnings: string[];
}

export const DEFAULT_TIER_TABLE: Record<
  PlanQuotaKey,
  { unit: string; enforcement: "hard" | "soft" | "notify"; XS: number; S: number; M: number; L: number; desc: string }
> = {
  products: { unit: "count", enforcement: "hard", XS: 50, S: 500, M: 5000, L: 25000, desc: "Catalog products" },
  variants: { unit: "count", enforcement: "hard", XS: 200, S: 2000, M: 20000, L: 100000, desc: "Product variants" },
  staff_seats: { unit: "count", enforcement: "hard", XS: 2, S: 5, M: 15, L: 50, desc: "Staff seats" },
  storage_mb: { unit: "MB", enforcement: "hard", XS: 1024, S: 5120, M: 25600, L: 102400, desc: "Media storage" },
  media_file_mb: { unit: "MB", enforcement: "hard", XS: 5, S: 10, M: 20, L: 50, desc: "Max upload file size" },
  media_image_mb: { unit: "MB", enforcement: "hard", XS: 5, S: 5, M: 5, L: 5, desc: "Max image size" },
  media_video_mb: { unit: "MB", enforcement: "hard", XS: 10, S: 10, M: 10, L: 10, desc: "Max video size" },
  media_document_mb: { unit: "MB", enforcement: "hard", XS: 5, S: 5, M: 5, L: 5, desc: "Max document size" },
  digital_storage_mb: { unit: "MB", enforcement: "hard", XS: 1024, S: 10240, M: 51200, L: 51200, desc: "Digital product storage" },
  digital_file_mb: { unit: "MB", enforcement: "hard", XS: 100, S: 500, M: 2048, L: 2048, desc: "Max digital file size" },
  orders_month: { unit: "orders", enforcement: "soft", XS: 300, S: 3000, M: 20000, L: 1000000, desc: "Monthly orders" },
  emails_month: { unit: "emails", enforcement: "soft", XS: 2000, S: 15000, M: 80000, L: 300000, desc: "Monthly emails" },
  uncached_storefront_rpm: { unit: "rpm", enforcement: "hard", XS: 3000, S: 4500, M: 9000, L: 18000, desc: "Storefront RPM" },
  admin_api_rpm: { unit: "rpm", enforcement: "hard", XS: 600, S: 1200, M: 2400, L: 4800, desc: "Admin API RPM" },
  custom_domains: { unit: "domains", enforcement: "hard", XS: 0, S: 1, M: 3, L: 10, desc: "Custom domains" },
  installed_apps: { unit: "apps", enforcement: "hard", XS: 3, S: 10, M: 25, L: 100, desc: "Installed apps" },
  exports_day: { unit: "exports", enforcement: "hard", XS: 2, S: 5, M: 10, L: 20, desc: "Daily exports" },
  job_concurrency: { unit: "jobs", enforcement: "hard", XS: 4, S: 6, M: 8, L: 16, desc: "Job concurrency" },
};

/**
 * Resolves effective quota for a tenant following PLAN §6.1 / ADR-015 / ADR-025:
 * Hierarchy:
 * 1. Tenant Quota Override (if active and not expired)
 * 2. Tenant Size Tier (from normalised quota_tier_limits table, fallback to XS)
 * 3. Plan Limits (from active subscription/plan)
 * 4. Default Fallback (XS tier threshold from fallback table)
 */
export async function resolveEffectiveQuota(
  db: Db,
  tenantId: string,
  quotaKey: PlanQuotaKey,
): Promise<QuotaResolution> {
  const fallback = DEFAULT_TIER_TABLE[quotaKey];

  // 1. Check active override
  const overrideRes = await db.execute<{ value: number }>(sql`
    SELECT value FROM tenant_quota_overrides
    WHERE tenant_id = ${tenantId}
      AND quota_key = ${quotaKey}
      AND (expires_at IS NULL OR expires_at > now())
    LIMIT 1;
  `);

  // Fetch tenant tier (un-tiered stores default to generous L for backward compatibility; unknown assigned tiers fallback to XS)
  const tierRes = await db.execute<{ tier: string }>(sql`
    SELECT tier FROM tenant_size_tiers
    WHERE tenant_id = ${tenantId}
    LIMIT 1;
  `);
  const rawTier = tierRes.rows[0]?.tier?.trim() || "L";
  const tier = rawTier.toUpperCase();

  // Fetch quota definition metadata
  const defRes = await db.execute<{
    unit: string;
    enforcement: "hard" | "soft" | "notify";
    tier_xs: number;
    tier_s: number;
    tier_m: number;
    tier_l: number;
  }>(sql`
    SELECT unit, enforcement, tier_xs, tier_s, tier_m, tier_l
    FROM quota_definitions
    WHERE key = ${quotaKey}
    LIMIT 1;
  `);

  const unit = defRes.rows[0]?.unit ?? fallback.unit;
  const enforcement = defRes.rows[0]?.enforcement ?? fallback.enforcement;

  if (overrideRes.rows[0]?.value !== undefined) {
    return {
      limit: Number(overrideRes.rows[0].value),
      unit,
      enforcement,
      source: "override",
      tier,
    };
  }

  // 2. Check tenant size tier from normalised quota_tier_limits table
  try {
    const tierLimitRes = await db.execute<{ value: number }>(sql`
      SELECT value FROM quota_tier_limits
      WHERE UPPER(tier_code) = ${tier} AND quota_key = ${quotaKey}
      LIMIT 1;
    `);

    if (tierLimitRes.rows[0]?.value !== undefined) {
      const val = Number(tierLimitRes.rows[0].value);
      if (!isNaN(val) && val >= 0) {
        return {
          limit: val,
          unit,
          enforcement,
          source: "tier",
          tier,
        };
      }
    }

    // If tier not found or limit missing for this tier, fall back safely to XS tier
    const xsLimitRes = await db.execute<{ value: number }>(sql`
      SELECT value FROM quota_tier_limits
      WHERE UPPER(tier_code) = 'XS' AND quota_key = ${quotaKey}
      LIMIT 1;
    `);
    if (xsLimitRes.rows[0]?.value !== undefined) {
      const val = Number(xsLimitRes.rows[0].value);
      if (!isNaN(val) && val >= 0) {
        return {
          limit: val,
          unit,
          enforcement,
          source: "tier",
          tier: "XS",
        };
      }
    }
  } catch {
    // If quota_tier_limits table query fails, proceed to fallback
  }

  // Legacy fallback: check quota_definitions tier_xs/s/m/l
  if (defRes.rows[0]) {
    const colName = `tier_${tier.toLowerCase()}` as "tier_xs" | "tier_s" | "tier_m" | "tier_l";
    const tierLimit = Number(defRes.rows[0][colName] ?? defRes.rows[0].tier_xs);
    if (!isNaN(tierLimit) && tierLimit >= 0) {
      return {
        limit: tierLimit,
        unit,
        enforcement,
        source: "tier",
        tier,
      };
    }
  }

  // 3. Check Plan limits
  try {
    const planRes = await db.execute<{ limits: Record<string, number> | string }>(sql`
      SELECT p.limits
      FROM subscriptions s
      JOIN plans p ON p.id = s.plan_id
      WHERE s.tenant_id = ${tenantId}
        AND s.status IN ('active', 'trialing')
      ORDER BY s.created_at DESC
      LIMIT 1;
    `);
    if (planRes.rows[0]) {
      const rawLimits = planRes.rows[0].limits;
      const limits = typeof rawLimits === "string" ? JSON.parse(rawLimits) : rawLimits;
      if (limits && typeof limits[quotaKey] === "number") {
        return {
          limit: limits[quotaKey],
          unit,
          enforcement,
          source: "plan",
          tier,
        };
      }
    }
  } catch {
    // If plans/subscriptions tables not yet queryable, proceed to default
  }

  // 4. Default fallback: XS tier default threshold from fallback table
  const defaultLimit = fallback[tier as "XS" | "S" | "M" | "L"] ?? fallback.XS ?? fallback.L;
  return {
    limit: defaultLimit,
    unit,
    enforcement,
    source: "default",
    tier,
  };
}

/**
 * Hard enforcement check for catalog products creation (PLAN §6.1).
 * Blocks admin-side creation if limit is reached.
 */
export async function assertProductQuota(db: Db, tenantId: string): Promise<void> {
  const { limit } = await resolveEffectiveQuota(db, tenantId, "products");
  const countRes = await withTenant(db, tenantId, async (tx) => {
    return tx.execute<{ count: string }>(sql`
      SELECT COUNT(*)::text as count FROM products WHERE tenant_id = ${tenantId};
    `);
  });
  const current = parseInt(countRes.rows[0]?.count ?? "0", 10);
  if (current >= limit) {
    throw new QuotaExceededError(
      `Product creation quota exceeded: your current plan/tier limit is ${limit} products (currently ${current}). Please upgrade your tier or plan.`,
      "products",
      current,
      limit,
    );
  }
}

/**
 * Hard enforcement check for staff seat invitations (PLAN §6.1).
 */
export async function assertStaffQuota(db: Db, tenantId: string, opts: { includePendingExcept?: string } = {}): Promise<void> {
  const { limit } = await resolveEffectiveQuota(db, tenantId, "staff_seats");
  const countRes = await withTenant(db, tenantId, async (tx) => {
    return tx.execute<{ count: string }>(sql`
      SELECT (
        (SELECT COUNT(*) FROM memberships WHERE tenant_id = ${tenantId} AND status = 'active')
        + (SELECT COUNT(*) FROM staff_invitations
           WHERE tenant_id = ${tenantId} AND accepted_at IS NULL AND expires_at > now()
             AND ${opts.includePendingExcept ?? null}::text IS NOT NULL AND lower(email::text) <> ${opts.includePendingExcept ?? null}::text)
      )::text as count;
    `);
  });
  const current = parseInt(countRes.rows[0]?.count ?? "0", 10);
  if (current >= limit) {
    throw new QuotaExceededError(
      `Staff seat quota exceeded: your current plan/tier limit is ${limit} active seats (currently ${current}).`,
      "staff_seats",
      current,
      limit,
    );
  }
}

/**
 * Hard enforcement check for custom domains addition (PLAN §6.1).
 */
export async function assertCustomDomainQuota(db: Db, tenantId: string): Promise<void> {
  const { limit } = await resolveEffectiveQuota(db, tenantId, "custom_domains");
  const countRes = await withTenant(db, tenantId, async (tx) => {
    return tx.execute<{ count: string }>(sql`
      SELECT COUNT(*)::text as count
      FROM domains
      WHERE tenant_id = ${tenantId}
        AND type = 'custom'
        AND status != 'removed';
    `);
  });
  const current = parseInt(countRes.rows[0]?.count ?? "0", 10);
  if (current >= limit) {
    throw new QuotaExceededError(
      `Custom domain quota exceeded: your current plan/tier limit allows ${limit} custom domains (currently ${current}).`,
      "custom_domains",
      current,
      limit,
    );
  }
}

/**
 * Generic hard enforcement quota assertion.
 */
export async function assertQuota(
  db: Db,
  tenantId: string,
  quotaKey: PlanQuotaKey,
  current: number,
): Promise<void> {
  const { limit, enforcement } = await resolveEffectiveQuota(db, tenantId, quotaKey);
  if (enforcement === "hard" && current >= limit) {
    throw new QuotaExceededError(
      `Quota exceeded for '${quotaKey}': limit is ${limit} (current: ${current})`,
      quotaKey,
      current,
      limit,
    );
  }
}


import { PRIVATE_MEDIA_FOLDERS } from "../media/types.ts";

/**
 * Hard enforcement check for media file upload quotas (MEDIA-LIBRARY-PLAN §6.2).
 * Enforces per-kind file size limit (media_image_mb / media_video_mb / media_document_mb)
 * and total store storage limit (storage_mb, counting all library files including Trash, excluding private folders).
 */
export async function assertMediaUploadQuota(
  db: Db,
  tenantId: string,
  params: { kind: "image" | "video" | "document"; bytes: number },
): Promise<void> {
  // 1. Individual per-kind file size check
  const quotaKey = `media_${params.kind}_mb` as PlanQuotaKey;
  const kindLimit = await resolveEffectiveQuota(db, tenantId, quotaKey);
  const maxBytes = kindLimit.limit * 1024 * 1024;
  if (params.bytes > maxBytes) {
    const fileMb = (params.bytes / (1024 * 1024)).toFixed(1);
    const kindLabel =
      params.kind === "image" ? "Images" : params.kind === "video" ? "Videos" : "Documents";
    throw new QuotaExceededError(
      `${kindLabel} can be up to ${kindLimit.limit} MB on your plan. This file is ${fileMb} MB.`,
      quotaKey,
      Math.round(params.bytes / (1024 * 1024)),
      kindLimit.limit,
    );
  }

  // 2. Total storage check (including Trash bytes, excluding private folders)
  const totalLimit = await resolveEffectiveQuota(db, tenantId, "storage_mb");
  const maxStorageBytes = totalLimit.limit * 1024 * 1024;
  const stats = await getTenantMediaUsageStats(db, tenantId);
  const usedBytes = stats.usedBytes;
  if (usedBytes + params.bytes > maxStorageBytes) {
    const usedGb = (usedBytes / (1024 * 1024 * 1024)).toFixed(1);
    const limitGb = (maxStorageBytes / (1024 * 1024 * 1024)).toFixed(1);
    throw new QuotaExceededError(
      `Your store has used ${usedGb} GB of ${limitGb} GB. Delete unused files or empty the Trash.`,
      "storage_mb",
      Math.round(usedBytes / (1024 * 1024)),
      totalLimit.limit,
    );
  }
}

/**
 * Asserts upload quota for replacing a media file, calculating net storage difference (MEDIA-LIBRARY-PLAN §6.2 / S6).
 */
export async function assertMediaReplaceQuota(
  db: Db,
  tenantId: string,
  params: { kind: "image" | "video" | "document"; bytes: number; oldBytes: number },
): Promise<void> {
  // 1. Individual per-kind file size check on the replacement file
  const quotaKey = `media_${params.kind}_mb` as PlanQuotaKey;
  const kindLimit = await resolveEffectiveQuota(db, tenantId, quotaKey);
  const maxBytes = kindLimit.limit * 1024 * 1024;
  if (params.bytes > maxBytes) {
    const fileMb = (params.bytes / (1024 * 1024)).toFixed(1);
    const kindLabel =
      params.kind === "image" ? "Images" : params.kind === "video" ? "Videos" : "Documents";
    throw new QuotaExceededError(
      `${kindLabel} can be up to ${kindLimit.limit} MB on your plan. This file is ${fileMb} MB.`,
      quotaKey,
      Math.round(params.bytes / (1024 * 1024)),
      kindLimit.limit,
    );
  }

  // 2. Net change in total storage
  const netBytes = params.bytes - params.oldBytes;
  if (netBytes > 0) {
    const totalLimit = await resolveEffectiveQuota(db, tenantId, "storage_mb");
    const maxStorageBytes = totalLimit.limit * 1024 * 1024;
    const stats = await getTenantMediaUsageStats(db, tenantId);
    const usedBytes = stats.usedBytes;
    if (usedBytes + netBytes > maxStorageBytes) {
      const usedGb = (usedBytes / (1024 * 1024 * 1024)).toFixed(1);
      const limitGb = (maxStorageBytes / (1024 * 1024 * 1024)).toFixed(1);
      throw new QuotaExceededError(
        `Your store has used ${usedGb} GB of ${limitGb} GB. Delete unused files or empty the Trash.`,
        "storage_mb",
        Math.round((usedBytes + netBytes) / (1024 * 1024)),
        totalLimit.limit,
      );
    }
  }
}

/**
 * Retrieves aggregate storage and quota stats for Online Store > Media and Settings > Storage
 * (MEDIA-LIBRARY-PLAN §6.3). Counts library files only (private folders 'returns', 'expense-receipts' excluded).
 */
export async function getTenantMediaUsageStats(db: Db, tenantId: string) {
  const privateFoldersSql = sql.join(
    PRIVATE_MEDIA_FOLDERS.map((f) => sql`${f}`),
    sql`, `,
  );

  const [usageRes, storageQuota, imageQuota, videoQuota, docQuota] = await Promise.all([
    withTenant(db, tenantId, async (tx) => {
      return tx.execute<{
        total_bytes: string;
        trashed_bytes: string;
        file_count: string;
      }>(sql`
        SELECT
          COALESCE(SUM(bytes), 0)::text as total_bytes,
          COALESCE(SUM(bytes) FILTER (WHERE status = 'trashed'), 0)::text as trashed_bytes,
          COUNT(*)::text as file_count
        FROM media
        WHERE tenant_id = ${tenantId}
          AND (folder IS NULL OR folder NOT IN (${privateFoldersSql}));
      `);
    }),
    resolveEffectiveQuota(db, tenantId, "storage_mb"),
    resolveEffectiveQuota(db, tenantId, "media_image_mb"),
    resolveEffectiveQuota(db, tenantId, "media_video_mb"),
    resolveEffectiveQuota(db, tenantId, "media_document_mb"),
  ]);

  const row = usageRes.rows[0];
  const usedBytes = parseInt(row?.total_bytes ?? "0", 10);
  const trashedBytes = parseInt(row?.trashed_bytes ?? "0", 10);
  const fileCount = parseInt(row?.file_count ?? "0", 10);
  const limitBytes = storageQuota.limit * 1024 * 1024;

  return {
    usedBytes,
    limitBytes,
    trashedBytes,
    fileCount,
    limits: {
      image: imageQuota.limit * 1024 * 1024,
      video: videoQuota.limit * 1024 * 1024,
      document: docQuota.limit * 1024 * 1024,
    },
  };
}

/**
 * Legacy storage quota check, retained for compatibility as a wrapper over assertMediaUploadQuota.
 */
export async function assertStorageQuota(
  db: Db,
  tenantId: string,
  uploadSizeMb: number,
): Promise<void> {
  await assertMediaUploadQuota(db, tenantId, {
    kind: "image",
    bytes: Math.round(uploadSizeMb * 1024 * 1024),
  });
}

/**
 * Hard enforcement check for exports per day (PLAN §6.1).
 */
export async function assertExportQuota(db: Db, tenantId: string): Promise<void> {
  const { limit } = await resolveEffectiveQuota(db, tenantId, "exports_day");
  // Check rate limit key for exports today
  const key = `quota:exports:tenant:${tenantId}:${new Date().toISOString().slice(0, 10)}`;
  const countRes = await db.execute<{ count: string }>(sql`
    SELECT count FROM rate_limit_counters WHERE key = ${key} LIMIT 1;
  `);
  const current = countRes.rows[0] ? Number(countRes.rows[0].count) : 0;
  if (current >= limit) {
    throw new QuotaExceededError(
      `Daily export quota exceeded: limit is ${limit} exports per day (used ${current}).`,
      "exports_day",
      current,
      limit,
    );
  }
}

/**
 * Records soft quota event and emits warning notification (PLAN §6.1).
 * HARD INVARIANT: This function NEVER blocks checkout or order processing!
 */
export async function trackSoftQuotaUsage(
  db: Db,
  params: {
    tenantId: string;
    quotaKey: "orders_month" | "emails_month";
    current: number;
  },
): Promise<{ level: "pct_80" | "pct_100" | "ok"; notified: boolean }> {
  const { tenantId, quotaKey, current } = params;
  const { limit } = await resolveEffectiveQuota(db, tenantId, quotaKey);

  const pct = Math.round((current / limit) * 100);
  let targetLevel: "pct_80" | "pct_100" | null = null;
  if (pct >= 100) {
    targetLevel = "pct_100";
  } else if (pct >= 80) {
    targetLevel = "pct_80";
  }

  if (!targetLevel) {
    return { level: "ok", notified: false };
  }

  // Deduplicate event within the current calendar month
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const existing = await db.execute<{ id: string }>(sql`
    SELECT id FROM quota_events
    WHERE tenant_id = ${tenantId}
      AND quota_key = ${quotaKey}
      AND level = ${targetLevel}
      AND created_at >= ${monthStart.toISOString()}
    LIMIT 1;
  `);

  if (!existing.rows[0]) {
    try {
      await db.execute(sql`
        INSERT INTO quota_events (id, tenant_id, quota_key, level, value, limit_value, notified_at, created_at)
        VALUES (
          uuidv7(),
          ${tenantId},
          ${quotaKey},
          ${targetLevel},
          ${current},
          ${limit},
          now(),
          now()
        );
      `);
      return { level: targetLevel, notified: true };
    } catch {
      // Invariant: soft quota event recording failure must NEVER break callers (checkout, etc.)
      return { level: targetLevel, notified: false };
    }
  }

  return { level: targetLevel, notified: false };
}

/**
 * Computes merchant-facing usage report for Settings > Plan and billing (PLAN §6.1).
 */
export async function getTenantUsageReport(db: Db, tenantId: string): Promise<TenantUsageReport> {
  const tierRes = await db.execute<{ tier: string }>(sql`
    SELECT tier FROM tenant_size_tiers WHERE tenant_id = ${tenantId} LIMIT 1;
  `);
  const tier = tierRes.rows[0]?.tier?.trim() || "XS";

  // Fetch plan
  const planRes = await db.execute<{ code: string }>(sql`
    SELECT p.code
    FROM subscriptions s
    JOIN plans p ON p.id = s.plan_id
    WHERE s.tenant_id = ${tenantId} AND s.status IN ('active', 'trialing')
    LIMIT 1;
  `);
  const planCode = planRes.rows[0]?.code ?? null;

  // Real database counts
  const [[prodRes, varRes, staffRes, domRes, orderRes], mediaStats] = await Promise.all([
    withTenant(db, tenantId, async (tx) => {
      return Promise.all([
        tx.execute<{ count: string }>(sql`SELECT COUNT(*)::text as count FROM products WHERE tenant_id = ${tenantId};`),
        tx.execute<{ count: string }>(sql`SELECT COUNT(*)::text as count FROM variants WHERE tenant_id = ${tenantId};`),
        tx.execute<{ count: string }>(sql`SELECT COUNT(*)::text as count FROM memberships WHERE tenant_id = ${tenantId} AND status = 'active';`),
        tx.execute<{ count: string }>(sql`SELECT COUNT(*)::text as count FROM domains WHERE tenant_id = ${tenantId} AND type = 'custom' AND status != 'removed';`),
        tx.execute<{ count: string }>(sql`SELECT COUNT(*)::text as count FROM orders WHERE tenant_id = ${tenantId} AND created_at >= date_trunc('month', now());`),
      ]);
    }),
    getTenantMediaUsageStats(db, tenantId),
  ]);
  const digitalBytes = await getTenantDigitalBytes(db, tenantId);

  const counts: Partial<Record<PlanQuotaKey, number>> = {
    products: parseInt(prodRes.rows[0]?.count ?? "0", 10),
    variants: parseInt(varRes.rows[0]?.count ?? "0", 10),
    staff_seats: parseInt(staffRes.rows[0]?.count ?? "0", 10),
    custom_domains: parseInt(domRes.rows[0]?.count ?? "0", 10),
    orders_month: parseInt(orderRes.rows[0]?.count ?? "0", 10),
    storage_mb: Math.round(mediaStats.usedBytes / (1024 * 1024)),
    media_file_mb: 0,
    media_image_mb: 0,
    media_video_mb: 0,
    media_document_mb: 0,
    digital_storage_mb: Math.round(digitalBytes / (1024 * 1024)),
    digital_file_mb: 0,
    emails_month: 0,
    uncached_storefront_rpm: 0,
    admin_api_rpm: 0,
    installed_apps: 0,
    exports_day: 0,
    job_concurrency: 0,
  };

  const keys: PlanQuotaKey[] = [
    "products",
    "variants",
    "staff_seats",
    "storage_mb",
    "media_image_mb",
    "media_video_mb",
    "media_document_mb",
    "digital_storage_mb",
    "orders_month",
    "emails_month",
    "custom_domains",
  ];

  const items: QuotaUsageItem[] = [];
  const warnings: string[] = [];

  for (const key of keys) {
    const res = await resolveEffectiveQuota(db, tenantId, key);
    const current = counts[key] ?? 0;
    const percentUsed = Math.round((current / res.limit) * 100);
    const item: QuotaUsageItem = {
      quotaKey: key,
      description: DEFAULT_TIER_TABLE[key]?.desc ?? key,
      current,
      limit: res.limit,
      unit: res.unit,
      enforcement: res.enforcement,
      percentUsed,
      source: res.source,
      tier: res.tier,
    };
    items.push(item);

    if (percentUsed >= 80) {
      warnings.push(`You have reached ${percentUsed}% of your ${item.description} limit (${current}/${res.limit} ${res.unit}).`);
    }
  }

  return {
    tenantId,
    tier,
    planCode,
    items,
    warnings,
  };
}

/**
 * Nightly job evaluating tenants near limits (PLAN §6.1).
 * Recommends tier upgrade for stores > 80% usage for 30 days (recording only, no auto change).
 */
export async function runNightlyQuotaRecommendationsJob(db: Db): Promise<{
  inspectedTenants: number;
  recommendations: Array<{ tenantId: string; recommendedTier: string; reason: string }>;
}> {
  const tenantsRes = await db.execute<{ id: string; slug: string }>(sql`
    SELECT id, slug FROM tenants WHERE status IN ('active', 'trial');
  `);

  const recommendations: Array<{ tenantId: string; recommendedTier: string; reason: string }> = [];

  for (const row of tenantsRes.rows) {
    const report = await getTenantUsageReport(db, row.id);
    const overThreshold = report.items.filter((i) => i.percentUsed >= 80);
    if (overThreshold.length > 0) {
      const nextTierMap: Record<string, string> = { XS: "S", S: "M", M: "L", L: "Custom/Dedicated" };
      const nextTier = nextTierMap[report.tier] ?? "Dedicated";
      const reasons = overThreshold.map((o) => `${o.description}: ${o.current}/${o.limit} (${o.percentUsed}%)`).join(", ");

      const primaryViolation = overThreshold[0];
      if (primaryViolation) {
        // Record recommendation to platform audit log or quota event
        await db.execute(sql`
          INSERT INTO quota_events (id, tenant_id, quota_key, level, value, limit_value, notified_at, created_at)
          VALUES (
            uuidv7(),
            ${row.id},
            ${primaryViolation.quotaKey},
            'pct_80',
            ${primaryViolation.current},
            ${primaryViolation.limit},
            now(),
            now()
          );
        `);
      }

      recommendations.push({
        tenantId: row.id,
        recommendedTier: nextTier,
        reason: reasons,
      });
    }
  }

  return {
    inspectedTenants: tenantsRes.rows.length,
    recommendations,
  };
}


/**
 * Digital product files (ADR-060): one file may not exceed `digital_file_mb` and the store's private files together may
 * not exceed `digital_storage_mb`. Both are plan quotas that Super Admin can change per tier or per store.
 */
export async function assertDigitalUploadQuota(db: Db, tenantId: string, bytes: number, replacingBytes = 0): Promise<void> {
  const fileLimit = await resolveEffectiveQuota(db, tenantId, "digital_file_mb");
  if (bytes > fileLimit.limit * 1024 * 1024) {
    throw new QuotaExceededError(
      `A digital file can be up to ${fileLimit.limit} MB on your plan. This file is ${(bytes / (1024 * 1024)).toFixed(1)} MB.`,
      "digital_file_mb",
      Math.round(bytes / (1024 * 1024)),
      fileLimit.limit,
    );
  }
  const totalLimit = await resolveEffectiveQuota(db, tenantId, "digital_storage_mb");
  const used = await getTenantDigitalBytes(db, tenantId);
  if (used - replacingBytes + bytes > totalLimit.limit * 1024 * 1024) {
    throw new QuotaExceededError(
      `Your store has used ${(used / (1024 * 1024 * 1024)).toFixed(1)} GB of ${(totalLimit.limit / 1024).toFixed(1)} GB for digital files. Delete unused files first.`,
      "digital_storage_mb",
      Math.round(used / (1024 * 1024)),
      totalLimit.limit,
    );
  }
}
