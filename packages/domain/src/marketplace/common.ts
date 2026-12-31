import { eq } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { isFssaiExpired } from "@bs/contracts";
import type { Runtime } from "../runtime.ts";
import type { TenantContext } from "../context.ts";
import { readActiveApp } from "../apps/service.ts";
import { MARKETPLACE_APP } from "../apps/registry.ts";
import { b2bPlanIncluded } from "../b2b/entitlement.ts";
import { readB2bSettings } from "../b2b/settings.ts";
import { readStoreConfig } from "../admin/store-config.ts";
import { resolveTenantPrimaryUrl } from "./urls.ts";

export { resolveTenantPrimaryUrl };
export type Tx = Db;

export const bad = (m: string) => new Error(`Bad Request: ${m}`);
export const notFound = (what: string) => new Error(`Not Found: ${what} not found`);
export const precondition = (m: string) => new Error(`Precondition: ${m}`);
export const dbOf = (rt: Runtime): Db => rt._db.db;

export async function assertMarketplaceActive(tx: Tx, tenantId: string) {
  if (!(await readActiveApp(tx, tenantId, MARKETPLACE_APP)).active) throw precondition("Install the Marketplace app first");
}

export async function writeAudit(tx: Tx, ctx: TenantContext, action: string, targetId: string, diff: Record<string, unknown>) {
  const actorId = ctx.actor.type === "staff" || ctx.actor.type === "agent" ? ctx.actor.userId : null;
  await tx.insert(schema.auditLogs).values({ tenantId: ctx.tenantId, actorType: ctx.actor.type, actorId, action, targetType: "marketplace", targetId, diff });
}

export interface StoreFacts {
  name: string;
  country: string;
  storeNumber: number;
  gstin: string | null;
  gstState: string;
  legalName: string | null;
  sellsFood: boolean | null;
  fssaiNumber: string | null;
  fssaiOk: boolean;
}

/** What the marketplace needs to know about a store, from its own records (ADR-077 documents). */
export async function readStoreFacts(tx: Tx, tenantId: string, now = new Date()): Promise<StoreFacts> {
  const [tenant] = await tx.select({ name: schema.tenants.name, country: schema.tenants.country, storeNumber: schema.tenants.storeNumber }).from(schema.tenants).where(eq(schema.tenants.id, tenantId)).limit(1);
  if (!tenant) throw notFound("Store");
  const [settings] = await tx.select({ sellsFood: schema.storeSettings.sellsFood, legalName: schema.storeSettings.legalName, address: schema.storeSettings.address }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
  const docs = await tx.select().from(schema.complianceDocuments).where(eq(schema.complianceDocuments.tenantId, tenantId));
  const gst = docs.find((d) => d.kind === "gst" && d.status === "verified");
  const fssai = docs.find((d) => d.kind === "fssai" && d.status === "verified" && !isFssaiExpired(d.expiresOn, now));
  const tax = (await readStoreConfig(tx)).tax;
  return {
    name: tenant.name,
    country: (tenant.country ?? "IN").toUpperCase(),
    storeNumber: tenant.storeNumber,
    gstin: gst?.number ?? null,
    gstState: gst?.state ?? tax.sellerState ?? (settings?.address as { state?: string } | null)?.state ?? "",
    legalName: gst?.legalName ?? settings?.legalName ?? null,
    sellsFood: settings?.sellsFood ?? null,
    fssaiNumber: fssai?.number ?? null,
    fssaiOk: Boolean(fssai),
  };
}

/** The payment term a marketplace joiner starts on: all money before dispatch, so no stranger gets credit. */
export async function fullAdvanceTermId(tx: Tx, tenantId: string): Promise<string | null> {
  const settings = await readB2bSettings(tx, tenantId);
  return settings.paymentTerms.find((t) => t.advancePercent === 100 && t.balanceDue === "before_dispatch")?.id ?? null;
}

/** Everything a store still has to do before its listings may be shown. Empty means ready. */
export async function sellerMissing(tx: Tx, tenantId: string): Promise<string[]> {
  const missing: string[] = [];
  const facts = await readStoreFacts(tx, tenantId);
  if (!(await readActiveApp(tx, tenantId, MARKETPLACE_APP)).active) missing.push("Install the Marketplace app");
  if (facts.country !== "IN") missing.push("The marketplace is for stores in India for now");
  if (!(await b2bPlanIncluded(tx, tenantId))) missing.push("A plan that includes B2B (Growth or above)");
  if (!(await readB2bSettings(tx, tenantId)).enabled) missing.push("Switch on trade orders in Settings > B2B");
  if (!facts.gstin) missing.push("A verified GSTIN in Settings > Business details");
  if (facts.sellsFood === null) missing.push("Answer whether you sell food in Settings > Business details");
  else if (facts.sellsFood && !facts.fssaiOk) missing.push("A verified, unexpired FSSAI number in Settings > Business details");
  if (!(await fullAdvanceTermId(tx, tenantId))) missing.push("A B2B payment term with 100% advance before dispatch");
  return missing;
}

export async function categories(tx: Tx) {
  return tx.select({ code: schema.marketplaceCategories.code, name: schema.marketplaceCategories.name }).from(schema.marketplaceCategories).orderBy(schema.marketplaceCategories.sort);
}

export const inStore = <T>(rt: Runtime, tenantId: string, fn: (tx: Tx) => Promise<T>) => withTenant(dbOf(rt), tenantId, fn);
