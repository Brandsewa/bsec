import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNotNull, lt, sql } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import type { ComplianceKind, ComplianceReviewItem, ComplianceView } from "@bs/contracts";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff, assertRoleAtLeast, writePlatformAudit, type AuditMeta, type PlatformRole } from "../platform-services.ts";
import { dispatchNotification } from "../notifications/dispatcher.ts";
import { invalidateCache } from "../cache-invalidation.ts";
import { isFssaiExpired, validateFssai } from "@bs/contracts";
import { ensureStoreSettings } from "../admin/store-config.ts";
import { validateGstin } from "../orders/gst-validation.ts";
import { CERTIFICATE_MAX_BYTES, certificateExt, certificateKey, certificateLooksRight, isOwnCertificateKey, r2CertificateStorage, type CertificateExt, type CertificateStorage } from "./storage.ts";

/**
 * GSTIN and FSSAI for stores in India (ADR-077, on top of ADR-057). A store submits a number with its certificate, staff
 * verify or reject it. Nothing here ever stops a sale: it asks, reminds and shows.
 */

const t = schema.complianceDocuments;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Stores have this long from the feature's release (or their own creation, if later) to submit. Informational only. */
export const COMPLIANCE_RELEASE_DATE = new Date("2027-01-01T00:00:00+05:30");
export const COMPLIANCE_GRACE_DAYS = 90;
export const FSSAI_REMINDER_DAYS = [60, 30, 7] as const;

type Row = typeof t.$inferSelect;

const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** A licence is good through the whole of its last day, India time. */
export const isLicenceExpired = isFssaiExpired;

export const isIndian = (country: string | null | undefined) => !country || country.trim().toUpperCase() === "IN";

async function tenantInfo(db: Db, tenantId: string) {
  const [row] = await db.select({ country: schema.tenants.country, createdAt: schema.tenants.createdAt }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1);
  if (!row) throw new Error("Not Found: store");
  return row;
}

function view(row: Row | undefined, now: Date) {
  return row ? documentView(row, now) : null;
}

function documentView(row: Row, now: Date) {
  return {
    number: row.number,
    legalName: row.legalName,
    state: row.state,
    fssaiType: (row.fssaiType as "registration" | "licence" | null) ?? null,
    expiresOn: row.expiresOn,
    expired: isLicenceExpired(row.expiresOn, now),
    status: row.status as "pending" | "verified" | "rejected",
    rejectionReason: row.rejectionReason,
    submittedAt: row.submittedAt.toISOString(),
  };
}

export async function getCompliance(rt: Runtime, ctx: TenantContext, now = new Date()): Promise<ComplianceView> {
  assertPermission(ctx, "settings.read");
  const tenant = await tenantInfo(rt._db.db, ctx.tenantId);
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const rows = await tx.select().from(t).where(eq(t.tenantId, ctx.tenantId));
    const [settings] = await tx.select({ sellsFood: schema.storeSettings.sellsFood, checkout: schema.storeSettings.checkout, legalName: schema.storeSettings.legalName }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, ctx.tenantId)).limit(1);
    const tax = ((settings?.checkout as { tax?: { gstStatus?: string; gstin?: string } } | null)?.tax) ?? {};
    const sellsFood = settings?.sellsFood ?? null;
    const applies = isIndian(tenant.country);
    const gst = rows.find((r) => r.kind === "gst");
    const fssai = rows.find((r) => r.kind === "fssai");
    // ADR-057: unregistered stores sell only within their state, so their GSTIN is optional.
    const gstRequired = applies && (tax.gstStatus === "registered" || tax.gstStatus === "composition");
    const fssaiRequired = applies && sellsFood === true;
    const ok = (r: Row | undefined) => Boolean(r && r.status !== "rejected" && !isLicenceExpired(r.expiresOn, now));
    const start = Math.max(COMPLIANCE_RELEASE_DATE.getTime(), tenant.createdAt.getTime());
    return {
      applies,
      sellsFood,
      gstRequired,
      fssaiRequired,
      actionNeeded: applies && (sellsFood === null || (gstRequired && !ok(gst)) || (fssaiRequired && !ok(fssai))),
      submitBy: new Date(start + COMPLIANCE_GRACE_DAYS * DAY_MS).toISOString(),
      suggested: { gstin: tax.gstin ?? null, legalName: settings?.legalName ?? null },
      gst: view(gst, now),
      fssai: view(fssai, now),
    };
  });
}

export async function setSellsFood(rt: Runtime, ctx: TenantContext, sellsFood: boolean): Promise<{ ok: true }> {
  assertPermission(ctx, "settings.write");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const settings = await ensureStoreSettings(tx, ctx.tenantId);
    const [row] = await tx.update(schema.storeSettings).set({ sellsFood, updatedAt: new Date() }).where(eq(schema.storeSettings.id, settings.id)).returning({ id: schema.storeSettings.id });
    if (!row) throw new Error("The answer could not be saved");
    await audit(tx, ctx, "compliance.sells_food", row.id, { sellsFood });
  });
  await invalidateCache(rt, ctx, { type: "store_or_seo_updated" });
  return { ok: true };
}

async function audit(tx: Db, ctx: TenantContext, action: string, targetId: string, diff: Record<string, unknown>) {
  await tx.insert(schema.auditLogs).values({
    tenantId: ctx.tenantId,
    actorType: "staff",
    actorId: "userId" in ctx.actor ? ctx.actor.userId : null,
    action,
    targetType: "compliance",
    targetId,
    diff,
  });
}

async function assertIndianStore(rt: Runtime, tenantId: string) {
  if (!isIndian((await tenantInfo(rt._db.db, tenantId)).country)) throw new Error("Bad Request: this applies only to stores in India");
}

export async function requestCertificateUpload(rt: Runtime, ctx: TenantContext, input: { kind: ComplianceKind; mime: string; bytes: number }, storage: CertificateStorage = r2CertificateStorage()) {
  assertPermission(ctx, "settings.write");
  await assertIndianStore(rt, ctx.tenantId);
  if (input.bytes <= 0 || input.bytes > CERTIFICATE_MAX_BYTES) throw new Error("Bad Request: the file must be 5 MB or smaller");
  const ext = certificateExt(input.mime);
  const key = certificateKey(ctx.tenantId, input.kind, randomUUID(), ext);
  return { key, ...(await storage.presignUpload(key, input.mime, input.bytes)) };
}

export interface SubmitComplianceInput {
  kind: ComplianceKind;
  number: string;
  certificateKey: string;
  legalName?: string | undefined;
  state?: string | undefined;
  fssaiType?: "registration" | "licence" | undefined;
  expiresOn?: string | undefined;
}

export async function submitCompliance(rt: Runtime, ctx: TenantContext, input: SubmitComplianceInput, storage: CertificateStorage = r2CertificateStorage(), now = new Date()): Promise<{ ok: true }> {
  assertPermission(ctx, "settings.write");
  await assertIndianStore(rt, ctx.tenantId);
  const number = input.number.replace(/\s+/g, "").toUpperCase();
  let values: Pick<Row, "number" | "legalName" | "state" | "fssaiType" | "expiresOn">;
  if (input.kind === "gst") {
    const legalName = input.legalName?.trim();
    const state = input.state?.trim();
    if (!legalName || !state) throw new Error("Bad Request: enter the legal name and state as on the certificate");
    const check = validateGstin(number, state);
    if (!check.valid) throw new Error(`Bad Request: ${check.error}`);
    values = { number, legalName, state, fssaiType: null, expiresOn: null };
  } else {
    const fssai = validateFssai(number, input.fssaiType, input.expiresOn, now);
    if (!fssai.valid || !input.fssaiType || !input.expiresOn) throw new Error(`Bad Request: ${fssai.valid ? "enter the licence type and expiry date" : fssai.error}`);
    values = { number, legalName: null, state: null, fssaiType: input.fssaiType, expiresOn: input.expiresOn };
  }
  if (!isOwnCertificateKey(input.certificateKey, ctx.tenantId, input.kind)) throw new Error("Bad Request: upload the certificate again");
  const found = await storage.inspect(input.certificateKey);
  const ext = input.certificateKey.split(".").pop() as CertificateExt;
  if (found.bytes <= 0 || found.bytes > CERTIFICATE_MAX_BYTES || !certificateLooksRight(ext, found.head)) {
    await storage.remove(input.certificateKey).catch(() => undefined);
    throw new Error("Bad Request: that file is not a PDF, JPG or PNG of at most 5 MB");
  }

  const replaced = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [old] = await tx.select({ key: t.certificateKey }).from(t).where(and(eq(t.tenantId, ctx.tenantId), eq(t.kind, input.kind))).for("update").limit(1);
    const next = { ...values, certificateKey: input.certificateKey, status: "pending", rejectionReason: null, submittedAt: now, reviewedAt: null, reviewedBy: null, reminderDays: null, updatedAt: now };
    const [row] = await tx
      .insert(t)
      .values({ tenantId: ctx.tenantId, kind: input.kind, ...next })
      .onConflictDoUpdate({ target: [t.tenantId, t.kind], set: next })
      .returning({ id: t.id });
    if (!row) throw new Error("The details could not be saved");
    // The number is public information (it is printed on invoices); the file key is not logged.
    await audit(tx, ctx, `compliance.${input.kind}_submitted`, row.id, { number });
    return old?.key && old.key !== input.certificateKey ? old.key : null;
  });
  if (replaced) await storage.remove(replaced).catch(() => undefined);
  await invalidateCache(rt, ctx, { type: "store_or_seo_updated" });
  return { ok: true };
}

export async function getOwnCertificateUrl(rt: Runtime, ctx: TenantContext, kind: ComplianceKind, storage: CertificateStorage = r2CertificateStorage()): Promise<{ url: string }> {
  assertPermission(ctx, "settings.write");
  const [row] = await withTenant(rt._db.db, ctx.tenantId, (tx) => tx.select({ key: t.certificateKey }).from(t).where(and(eq(t.tenantId, ctx.tenantId), eq(t.kind, kind))).limit(1));
  if (!row) throw new Error("Not Found: no certificate");
  return { url: await storage.presignView(row.key) };
}

/** The FSSAI number to print on invoices and in the footer: verified by staff and not expired, for an Indian store. */
export async function getPublicFssaiNumber(tx: Db, tenantId: string, now = new Date()): Promise<string | null> {
  // A store that says it does not sell food shows no food licence, though the verified one stays on file.
  const [settings] = await tx.select({ sellsFood: schema.storeSettings.sellsFood }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
  if (settings?.sellsFood === false) return null;
  const [row] = await tx.select({ number: t.number, expiresOn: t.expiresOn }).from(t).where(and(eq(t.tenantId, tenantId), eq(t.kind, "fssai"), eq(t.status, "verified"))).limit(1);
  return row && !isLicenceExpired(row.expiresOn, now) ? row.number : null;
}

export const getStorefrontFssaiNumber = (rt: Runtime, tenantId: string) => withTenant(rt._db.db, tenantId, (tx) => getPublicFssaiNumber(tx, tenantId));

// ---- Super Admin (app_platform bypasses RLS: every query names the store) -------------------------------------------------

export async function listComplianceForReview(rt: Runtime, userId: string, status: "pending" | "verified" | "rejected" = "pending"): Promise<ComplianceReviewItem[]> {
  await assertPlatformStaff(rt, userId);
  const rows = await rt._db.db
    .select({ doc: t, storeName: schema.tenants.name })
    .from(t)
    .innerJoin(schema.tenants, eq(schema.tenants.id, t.tenantId))
    .where(eq(t.status, status))
    .orderBy(status === "pending" ? asc(t.submittedAt) : desc(t.reviewedAt))
    .limit(200);
  const now = new Date();
  // tenant_id is NOT NULL in the table; the helper's column type does not say so.
  return rows.map(({ doc, storeName }) => ({ id: doc.id, tenantId: doc.tenantId as string, storeName, kind: doc.kind as ComplianceKind, ...documentView(doc, now) }));
}

export async function getCertificateForReview(rt: Runtime, userId: string, id: string, storage: CertificateStorage = r2CertificateStorage(), meta?: AuditMeta): Promise<{ url: string }> {
  const staff = await assertPlatformStaff(rt, userId);
  assertRoleAtLeast(staff.role as PlatformRole, "platform_admin", "opening a certificate");
  const [row] = await rt._db.db.select({ key: t.certificateKey, tenantId: t.tenantId, kind: t.kind }).from(t).where(eq(t.id, id)).limit(1);
  if (!row) throw new Error("Not Found: certificate");
  // Looking at a merchant's document is itself recorded.
  await writePlatformAudit(rt._db.db, userId, "compliance.certificate_viewed", "compliance", id, row.tenantId, { kind: row.kind }, meta);
  return { url: await storage.presignView(row.key) };
}

export async function reviewCompliance(rt: Runtime, userId: string, input: { id: string; decision: "verified" | "rejected"; reason?: string | undefined }, meta?: AuditMeta): Promise<{ ok: true }> {
  const staff = await assertPlatformStaff(rt, userId);
  assertRoleAtLeast(staff.role as PlatformRole, "platform_admin", "reviewing business documents");
  const reason = input.reason?.trim() || null;
  if (input.decision === "rejected" && !reason) throw new Error("Bad Request: say why it is rejected");
  const row = await rt._db.db.transaction(async (tx) => {
    const [doc] = await tx.select().from(t).where(eq(t.id, input.id)).for("update").limit(1);
    if (!doc) throw new Error("Not Found: document");
    if (doc.status !== "pending") throw new Error("Conflict: this was already reviewed");
    await tx.update(t).set({ status: input.decision, rejectionReason: input.decision === "rejected" ? reason : null, reviewedAt: new Date(), reviewedBy: userId, updatedAt: new Date() }).where(eq(t.id, doc.id));
    await writePlatformAudit(tx, userId, `compliance.${input.decision}`, "compliance", doc.id, doc.tenantId, { kind: doc.kind, reason }, meta);
    await tx.insert(schema.auditLogs).values({ tenantId: doc.tenantId, actorType: "platform_staff", actorId: userId, action: `compliance.${doc.kind}_${input.decision}`, targetType: "compliance", targetId: doc.id, diff: { reason } });
    return doc;
  });
  const what = row.kind === "gst" ? "GSTIN" : "FSSAI number";
  const tenantId = row.tenantId as string;
  await dispatchNotification(rt._db.db, {
    eventKey: "compliance_reviewed",
    tenantId,
    eventRef: `compliance_reviewed_${row.id}_${row.submittedAt.getTime()}`,
    title: input.decision === "verified" ? `Your ${what} is verified` : `Your ${what} was not accepted`,
    body: input.decision === "verified" ? `We have checked your ${what}.` : `Reason: ${reason}. Please correct it and submit again.`,
    link: "/settings/business-details",
    ctaLabel: "Open business details",
  }).catch(() => undefined);
  return { ok: true };
}

/** E-mails at 60, 30 and 7 days before an FSSAI registration or licence expires. Hourly, platform service. */
export async function runFssaiExpirySweep(rt: Runtime, now = new Date(), limit = 500): Promise<{ sent: number }> {
  const horizon = istDay(new Date(now.getTime() + (FSSAI_REMINDER_DAYS[0] + 1) * DAY_MS));
  const rows = await rt._db.db
    .select()
    .from(t)
    .where(and(eq(t.kind, "fssai"), isNotNull(t.expiresOn), lt(t.expiresOn, horizon), sql`${t.expiresOn} >= ${istDay(now)}`, sql`${t.status} <> 'rejected'`, sql`(${t.reminderDays} IS NULL OR ${t.reminderDays} > ${FSSAI_REMINDER_DAYS[2]})`))
    .orderBy(asc(t.expiresOn))
    .limit(limit);
  let sent = 0;
  for (const row of rows) {
    const { tenantId, expiresOn } = row;
    if (!tenantId || !expiresOn) continue;
    const left = Math.round((Date.parse(expiresOn) - Date.parse(istDay(now))) / DAY_MS);
    // The nearest reminder that is due; missed earlier ones are not sent in a burst.
    const due = [...FSSAI_REMINDER_DAYS].reverse().find((d) => left <= d);
    if (!due || (row.reminderDays !== null && row.reminderDays <= due)) continue;
    try {
      await dispatchNotification(rt._db.db, {
        eventKey: "compliance_expiry",
        tenantId,
        eventRef: `fssai_expiry_${row.id}_${row.expiresOn}_${due}`,
        title: `Your FSSAI ${row.fssaiType ?? "licence"} expires in ${left} days`,
        body: `It expires on ${row.expiresOn}. Renew it and upload the new certificate.`,
        link: "/settings/business-details",
        ctaLabel: "Update FSSAI details",
      });
    } catch {
      continue;
    }
    await rt._db.db.update(t).set({ reminderDays: due }).where(and(eq(t.id, row.id), eq(t.tenantId, tenantId)));
    sent += 1;
  }
  return { sent };
}
