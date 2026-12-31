/**
 * Private label (ADR-080, plan section 6). The reseller sends the label, the seller sends a proof, the reseller approves
 * it, then production. The database lets each side write only its own part (migration 0180), and a private label order
 * cannot be dispatched without an approved proof.
 */
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { schema } from "@bs/db";
import type { MarketplaceTerms } from "@bs/contracts";
import { assertPermission, type TenantContext } from "../context.ts";
import type { Runtime } from "../runtime.ts";
import { CERTIFICATE_MAX_BYTES, certificateExt, certificateLooksRight, r2CertificateStorage, type CertificateExt, type CertificateStorage } from "../compliance/storage.ts";
import { assertMarketplaceActive, bad, inStore, notFound, precondition, writeAudit, type Tx } from "./common.ts";
import { publishPurchases } from "./purchases.ts";

const jobs = schema.marketplaceLabelJobs;
const members = schema.marketplaceMemberships;
const purchases = schema.marketplacePurchases;
const APPROVED = ["approved", "in_production", "ready"];
const MAX_FILES = 6;

export type LabelStatus = "label_sent" | "proof_sent" | "changes_asked" | "approved" | "in_production" | "ready";
export interface LabelFileInput {
  key: string;
  name: string;
}

/**
 * Run in the seller's store before a parcel leaves (fulfillment state machine): a private label order needs an approved
 * proof. Orders from other buyers, including the seller's own B2B companies, are not touched.
 */
export async function assertLabelApproved(tx: Tx, tenantId: string, orderId: string): Promise<void> {
  const o = schema.b2bOrders;
  const [order] = await tx.select({ id: o.id, companyId: o.companyId, number: o.number, createdAt: o.createdAt }).from(o).where(and(eq(o.tenantId, tenantId), eq(o.orderId, orderId))).limit(1);
  if (!order) return;
  const [job] = await tx.select({ status: jobs.status, reseller: jobs.resellerTenantId }).from(jobs).where(and(eq(jobs.tenantId, tenantId), eq(jobs.b2bOrderId, order.id))).limit(1);
  if (!job) {
    const [member] = await tx.select({ since: members.termsAcceptedAt })// Only while they are joined: once blocked or gone nobody can approve, and the seller sends or cancels.
    .from(members).where(and(eq(members.tenantId, tenantId), eq(members.companyId, order.companyId), eq(members.mode, "private_label"), eq(members.status, "active"))).limit(1);
    if (!member || (member.since && order.createdAt < member.since)) return;
  } else {
    if (APPROVED.includes(job.status)) return;
    const [gone] = await tx.select({ id: members.id }).from(members).where(and(eq(members.tenantId, tenantId), eq(members.resellerTenantId, job.reseller), inArray(members.status, ["left", "blocked"]))).limit(1);
    if (gone) return;
  }
  throw bad(`This private label order cannot be dispatched until the reseller approves a label proof. See Marketplace > Selling, order ${order.number}.`);
}

const roleOf = (ctx: TenantContext, sellerId: string) => (ctx.tenantId === sellerId ? ("seller" as const) : ("reseller" as const));
const keyPrefix = (sellerId: string, b2bOrderId: string) => `marketplace-labels/${sellerId}/${b2bOrderId}/`;

/** What this store may know about one order's label, or "Not Found" when it is not part of it. */
async function loadOrder(tx: Tx, ctx: TenantContext, sellerId: string, b2bOrderId: string) {
  await assertMarketplaceActive(tx, ctx.tenantId);
  const [job] = await tx.select().from(jobs).where(and(eq(jobs.tenantId, sellerId), eq(jobs.b2bOrderId, b2bOrderId))).limit(1);
  if (roleOf(ctx, sellerId) === "seller") {
    const o = schema.b2bOrders;
    const [order] = await tx.select({ number: o.number, companyId: o.companyId }).from(o).where(and(eq(o.tenantId, sellerId), eq(o.id, b2bOrderId))).limit(1);
    const [member] = order ? await tx.select().from(members).where(and(eq(members.tenantId, sellerId), eq(members.companyId, order.companyId))).limit(1) : [];
    if (!order || !member || (member.mode !== "private_label" && !job)) throw notFound("Order");
    return { job: job ?? null, number: order.number, other: member.resellerName, listingId: member.listingId };
  }
  const [purchase] = await tx.select().from(purchases).where(and(eq(purchases.resellerTenantId, ctx.tenantId), eq(purchases.tenantId, sellerId), eq(purchases.b2bOrderId, b2bOrderId))).limit(1);
  const [member] = await tx.select().from(members).where(and(eq(members.resellerTenantId, ctx.tenantId), eq(members.tenantId, sellerId))).limit(1);
  if (!purchase || !member || (member.mode !== "private_label" && !job)) throw notFound("Order");
  const [seller] = await tx.select({ name: schema.marketplaceSellers.displayName }).from(schema.marketplaceSellers).where(eq(schema.marketplaceSellers.tenantId, sellerId)).limit(1);
  return { job: job ?? null, number: purchase.number, other: seller?.name ?? "Seller", listingId: member.listingId };
}

export async function getLabelJob(rt: Runtime, ctx: TenantContext, input: { sellerId: string; b2bOrderId: string }) {
  assertPermission(ctx, "products.read");
  if (roleOf(ctx, input.sellerId) === "reseller") await publishPurchases(rt, input.sellerId, ctx.tenantId);
  return inStore(rt, ctx.tenantId, async (tx) => {
    const { job, number, other, listingId } = await loadOrder(tx, ctx, input.sellerId, input.b2bOrderId);
    const l = schema.marketplaceListings;
    const [listing] = await tx.select({ terms: l.terms }).from(l).where(and(eq(l.tenantId, input.sellerId), eq(l.id, listingId))).limit(1);
    const terms = (listing?.terms ?? {}) as Partial<MarketplaceTerms>;
    return {
      role: roleOf(ctx, input.sellerId),
      number,
      otherName: other,
      setupFee: terms.setupFee ?? null,
      productionDays: terms.productionDays ?? null,
      requirements: terms.notes ?? "",
      job: job
        ? {
            status: job.status as LabelStatus,
            brandName: job.brandName,
            contactLine: job.contactLine,
            notes: job.notes,
            artwork: job.artwork,
            proof: job.proof,
            proofNote: job.proofNote,
            proofVersion: job.proofVersion,
            changeNote: job.changeNote,
            approvedAt: job.approvedAt?.toISOString() ?? null,
          }
        : null,
    };
  });
}

export async function requestLabelUpload(rt: Runtime, ctx: TenantContext, input: { sellerId: string; b2bOrderId: string; mime: string; bytes: number }, storage: CertificateStorage = r2CertificateStorage()) {
  assertPermission(ctx, roleOf(ctx, input.sellerId) === "seller" ? "orders.write" : "products.write");
  if (input.bytes <= 0 || input.bytes > CERTIFICATE_MAX_BYTES) throw bad("The file must be 5 MB or smaller");
  if (roleOf(ctx, input.sellerId) === "reseller") await publishPurchases(rt, input.sellerId, ctx.tenantId);
  await inStore(rt, ctx.tenantId, (tx) => loadOrder(tx, ctx, input.sellerId, input.b2bOrderId));
  const key = `${keyPrefix(input.sellerId, input.b2bOrderId)}${roleOf(ctx, input.sellerId)}-${randomUUID()}.${certificateExt(input.mime)}`;
  return { key, ...(await storage.presignUpload(key, input.mime, input.bytes)) };
}

/** A key from a browser counts only if it is this side's own upload for this order and really is that kind of file. */
async function checkFiles(files: LabelFileInput[], sellerId: string, b2bOrderId: string, side: "seller" | "reseller", storage: CertificateStorage) {
  if (files.length > MAX_FILES) throw bad(`Add at most ${MAX_FILES} files`);
  const shape = new RegExp(`^${keyPrefix(sellerId, b2bOrderId)}${side}-[0-9a-f-]{36}\\.(pdf|jpg|png)$`);
  const out: LabelFileInput[] = [];
  for (const file of files) {
    const ext = shape.exec(file.key)?.[1] as CertificateExt | undefined;
    if (!ext) throw bad("That file does not belong to this order");
    const found = await storage.inspect(file.key);
    if (found.bytes > CERTIFICATE_MAX_BYTES || !certificateLooksRight(ext, found.head)) throw bad("That file is not a PDF, JPG or PNG of 5 MB or less");
    out.push({ key: file.key, name: file.name.slice(0, 120) });
  }
  return out;
}

export async function submitLabel(
  rt: Runtime,
  ctx: TenantContext,
  input: { sellerId: string; b2bOrderId: string; brandName: string; contactLine: string; notes: string; artwork: LabelFileInput[] },
  storage: CertificateStorage = r2CertificateStorage(),
): Promise<{ ok: true }> {
  assertPermission(ctx, "products.write");
  if (roleOf(ctx, input.sellerId) !== "reseller") throw bad("The reseller sends the label");
  const brandName = input.brandName.trim();
  if (!brandName) throw bad("Enter your brand name");
  const artwork = input.artwork.length ? await checkFiles(input.artwork, input.sellerId, input.b2bOrderId, "reseller", storage) : [];
  await publishPurchases(rt, input.sellerId, ctx.tenantId);
  await inStore(rt, ctx.tenantId, async (tx) => {
    const { job } = await loadOrder(tx, ctx, input.sellerId, input.b2bOrderId);
    if (job && APPROVED.includes(job.status)) throw precondition("This label is already approved");
    const values = { status: "label_sent", brandName, contactLine: input.contactLine.trim(), notes: input.notes.trim(), artwork, updatedAt: new Date() };
    if (job) await tx.update(jobs).set(values).where(and(eq(jobs.tenantId, input.sellerId), eq(jobs.id, job.id)));
    else await tx.insert(jobs).values({ tenantId: input.sellerId, resellerTenantId: ctx.tenantId, b2bOrderId: input.b2bOrderId, ...values });
    await writeAudit(tx, ctx, "marketplace.label_sent", input.b2bOrderId, { sellerId: input.sellerId });
  });
  return { ok: true };
}

export async function sendProof(rt: Runtime, ctx: TenantContext, input: { b2bOrderId: string; files: LabelFileInput[]; note: string }, storage: CertificateStorage = r2CertificateStorage()): Promise<{ ok: true }> {
  assertPermission(ctx, "orders.write");
  if (input.files.length === 0) throw bad("Attach the proof");
  const files = await checkFiles(input.files, ctx.tenantId, input.b2bOrderId, "seller", storage);
  await inStore(rt, ctx.tenantId, async (tx) => {
    const { job } = await loadOrder(tx, ctx, ctx.tenantId, input.b2bOrderId);
    if (!job) throw precondition("The reseller has not sent the label yet");
    if (APPROVED.includes(job.status)) throw precondition("This label is already approved");
    await tx.update(jobs).set({ status: "proof_sent", proof: files, proofNote: input.note.trim(), proofVersion: job.proofVersion + 1, updatedAt: new Date() }).where(and(eq(jobs.tenantId, ctx.tenantId), eq(jobs.id, job.id)));
    await writeAudit(tx, ctx, "marketplace.proof_sent", input.b2bOrderId, { version: job.proofVersion + 1 });
  });
  return { ok: true };
}

export async function decideProof(rt: Runtime, ctx: TenantContext, input: { sellerId: string; b2bOrderId: string; version: number; decision: "approve" | "changes"; note: string }): Promise<{ ok: true }> {
  assertPermission(ctx, "products.write");
  if (input.decision === "changes" && !input.note.trim()) throw bad("Say what to change");
  await inStore(rt, ctx.tenantId, async (tx) => {
    const { job } = await loadOrder(tx, ctx, input.sellerId, input.b2bOrderId);
    if (roleOf(ctx, input.sellerId) !== "reseller") throw bad("The reseller approves the proof");
    if (!job || job.status !== "proof_sent") throw precondition("There is no proof waiting for you");
    // The version the reseller looked at: a newer proof must be seen before it can be approved.
    if (job.proofVersion !== input.version) throw new Error("Conflict: the seller sent a newer proof. Check it first");
    const approved = input.decision === "approve";
    await tx
      .update(jobs)
      .set({ status: approved ? "approved" : "changes_asked", changeNote: approved ? "" : input.note.trim(), approvedAt: approved ? new Date() : null, updatedAt: new Date() })
      .where(and(eq(jobs.tenantId, input.sellerId), eq(jobs.id, job.id), eq(jobs.proofVersion, input.version)));
    await writeAudit(tx, ctx, approved ? "marketplace.proof_approved" : "marketplace.proof_changes", input.b2bOrderId, { sellerId: input.sellerId, version: input.version });
  });
  return { ok: true };
}

export async function setProduction(rt: Runtime, ctx: TenantContext, input: { b2bOrderId: string; stage: "in_production" | "ready" }): Promise<{ ok: true }> {
  assertPermission(ctx, "orders.write");
  await inStore(rt, ctx.tenantId, async (tx) => {
    const { job } = await loadOrder(tx, ctx, ctx.tenantId, input.b2bOrderId);
    const from = input.stage === "in_production" ? "approved" : "in_production";
    if (!job || job.status !== from) throw precondition(input.stage === "in_production" ? "The reseller has not approved the proof" : "Start production first");
    await tx.update(jobs).set({ status: input.stage, updatedAt: new Date() }).where(and(eq(jobs.tenantId, ctx.tenantId), eq(jobs.id, job.id)));
    await writeAudit(tx, ctx, `marketplace.${input.stage}`, input.b2bOrderId, {});
  });
  return { ok: true };
}

/** A one-minute link to a file of this order, for either of its two stores. */
export async function getLabelFileUrl(rt: Runtime, ctx: TenantContext, input: { sellerId: string; b2bOrderId: string; key: string }, storage: CertificateStorage = r2CertificateStorage()) {
  assertPermission(ctx, "products.read");
  const { job } = await inStore(rt, ctx.tenantId, (tx) => loadOrder(tx, ctx, input.sellerId, input.b2bOrderId));
  if (!job || ![...job.artwork, ...job.proof].some((f) => f.key === input.key)) throw notFound("File");
  return { url: await storage.presignView(input.key) };
}

/** The seller's private label orders and where each label stands. */
export async function sellerLabelOrders(tx: Tx, sellerId: string) {
  const rows = await tx.select({ companyId: members.companyId, name: members.resellerName }).from(members).where(and(eq(members.tenantId, sellerId), eq(members.mode, "private_label")));
  const companies = rows.map((r) => r.companyId).filter((c): c is string => c !== null);
  if (companies.length === 0) return [];
  const o = schema.b2bOrders;
  const orders = await tx
    .select({ id: o.id, number: o.number, companyId: o.companyId })
    .from(o)
    .where(and(eq(o.tenantId, sellerId), inArray(o.companyId, companies), notInArray(o.status, ["draft", "declined", "cancelled", "expired"])))
    .orderBy(desc(o.createdAt))
    .limit(100);
  const found = orders.length ? await tx.select({ orderId: jobs.b2bOrderId, status: jobs.status }).from(jobs).where(and(eq(jobs.tenantId, sellerId), inArray(jobs.b2bOrderId, orders.map((x) => x.id)))) : [];
  return orders.map((x) => ({
    b2bOrderId: x.id,
    number: x.number,
    resellerName: rows.find((r) => r.companyId === x.companyId)?.name ?? "Reseller",
    status: (found.find((j) => j.orderId === x.id)?.status ?? null) as LabelStatus | null,
  }));
}
