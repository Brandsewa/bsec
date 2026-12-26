/** Lookbook app, admin side (ADR-079). Every change writes an audit row and refreshes the pages that show a lookbook. */
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { LookbookLook, LookbookRailItem, type LookbookDetail, type LookbookKind, type LookbookSummary } from "@bs/contracts";
import { schema, withTenant, type Db } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { invalidateCache } from "../cache-invalidation.ts";
import { readActiveApp } from "../apps/service.ts";
import { LOOKBOOK_APP } from "../apps/registry.ts";
import { syncMediaUsages } from "../media-services.ts";
import { LISTED_PRODUCT_STATUSES } from "../storefront/product-status.ts";
import { resolveMedia } from "../themes/block-data.ts";

const t = schema.lookbooks;
const own = (ctx: TenantContext, id: string) => and(eq(t.tenantId, ctx.tenantId), eq(t.id, id));
type Row = typeof t.$inferSelect;

/** Stored items are read through the schema, so an old or damaged row never reaches the screen half-shaped. */
export const readLooks = (items: unknown) => (Array.isArray(items) ? items.flatMap((i) => LookbookLook.safeParse(i).data ?? []) : []);
export const readRail = (items: unknown) => (Array.isArray(items) ? items.flatMap((i) => LookbookRailItem.safeParse(i).data ?? []) : []);

async function requireApp(tx: Db, tenantId: string) {
  if (!(await readActiveApp(tx, tenantId, LOOKBOOK_APP)).active) throw new Error("Precondition: The Lookbook app is not switched on for this store");
}

async function audit(tx: Db, ctx: TenantContext, action: string, id: string, diff: Record<string, unknown>) {
  await tx.insert(schema.auditLogs).values({
    tenantId: ctx.tenantId,
    actorType: ctx.actor.type,
    actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
    action,
    targetType: "lookbook",
    targetId: id,
    diff,
  });
}

async function detail(tx: Db, ctx: TenantContext, row: Row): Promise<LookbookDetail> {
  const kind = row.kind as LookbookKind;
  const looks = kind === "looks" ? readLooks(row.items) : [];
  const rail = kind === "rail" ? readRail(row.items) : [];
  const productIds = [...new Set([...looks.flatMap((l) => l.products.map((p) => p.productId)), ...rail.map((r) => r.productId)])];
  const mediaIds = [...new Set([...looks.map((l) => l.imageMediaId), ...rail.flatMap((r) => [r.frontMediaId, r.sideMediaId, r.backMediaId])])].filter((v): v is string => !!v);
  const products = productIds.length
    ? await tx
        .select({ id: schema.products.id, title: schema.products.title, status: schema.products.status })
        .from(schema.products)
        .where(and(eq(schema.products.tenantId, ctx.tenantId), inArray(schema.products.id, productIds), isNull(schema.products.deletedAt)))
    : [];
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    kind,
    looks,
    rail,
    products: products.map((p) => ({ id: p.id, title: p.title, listed: (LISTED_PRODUCT_STATUSES as readonly string[]).includes(p.status) })),
    media: (await resolveMedia(tx, mediaIds)).media,
  };
}

/** Also tells the theme editor whether to offer the two blocks. */
export async function listLookbooks(rt: Runtime, ctx: TenantContext): Promise<{ active: boolean; lookbooks: LookbookSummary[] }> {
  assertPermission(ctx, "content.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const active = (await readActiveApp(tx, ctx.tenantId, LOOKBOOK_APP)).active;
    if (!active) return { active, lookbooks: [] };
    const rows = await tx.select().from(t).where(eq(t.tenantId, ctx.tenantId)).orderBy(asc(t.name));
    return {
      active,
      lookbooks: rows.map((r) => ({
        id: r.id,
        name: r.name,
        handle: r.handle,
        kind: r.kind as LookbookKind,
        itemCount: Array.isArray(r.items) ? r.items.length : 0,
        updatedAt: r.updatedAt.toISOString(),
      })),
    };
  });
}

export async function getLookbook(rt: Runtime, ctx: TenantContext, id: string): Promise<LookbookDetail> {
  assertPermission(ctx, "content.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await requireApp(tx, ctx.tenantId);
    const [row] = await tx.select().from(t).where(own(ctx, id));
    if (!row) throw new Error("Not Found: Lookbook not found");
    return detail(tx, ctx, row);
  });
}

export async function createLookbook(rt: Runtime, ctx: TenantContext, input: { name: string; kind: LookbookKind }): Promise<LookbookDetail> {
  assertPermission(ctx, "content.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await requireApp(tx, ctx.tenantId);
    const base = input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 50) || input.kind;
    const taken = new Set((await tx.select({ handle: t.handle }).from(t).where(eq(t.tenantId, ctx.tenantId))).map((r) => r.handle));
    if (taken.size >= 50) throw new Error("Precondition: A store can have 50 lookbooks");
    let handle = base;
    for (let i = 2; taken.has(handle); i += 1) handle = `${base}-${i}`;
    const [row] = await tx.insert(t).values({ tenantId: ctx.tenantId, name: input.name.trim(), handle, kind: input.kind }).returning();
    if (!row) throw new Error("Conflict: The lookbook could not be created");
    await audit(tx, ctx, "lookbook.created", row.id, { name: row.name, kind: row.kind });
    return detail(tx, ctx, row);
  });
}

export async function updateLookbook(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; name: string; looks?: LookbookLook[] | undefined; rail?: LookbookRailItem[] | undefined },
): Promise<LookbookDetail> {
  assertPermission(ctx, "content.write");
  const result = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await requireApp(tx, ctx.tenantId);
    const [row] = await tx.select().from(t).where(own(ctx, input.id)).for("update");
    if (!row) throw new Error("Not Found: Lookbook not found");
    const items = row.kind === "looks" ? (input.looks ?? []) : (input.rail ?? []);
    const looks = row.kind === "looks" ? readLooks(items) : [];
    const rail = row.kind === "rail" ? readRail(items) : [];
    if (looks.length + rail.length !== items.length) throw new Error("Bad Request: Some items are not complete");

    // Only this store's own products (RLS would hide another's, so a foreign id is simply not found).
    const productIds = [...new Set([...looks.flatMap((l) => l.products.map((p) => p.productId)), ...rail.map((r) => r.productId)])];
    if (productIds.length) {
      const found = await tx
        .select({ id: schema.products.id })
        .from(schema.products)
        .where(and(eq(schema.products.tenantId, ctx.tenantId), inArray(schema.products.id, productIds), isNull(schema.products.deletedAt)));
      if (found.length !== productIds.length) throw new Error("Bad Request: One of the products no longer exists");
    }
    // Checks the pictures are this store's and records them as used, so the media library warns before deleting one.
    await syncMediaUsages(tx, ctx, {
      ownerType: "lookbook",
      ownerId: row.id,
      field: "items",
      mediaIds: [...looks.map((l) => l.imageMediaId), ...rail.flatMap((r) => [r.frontMediaId, r.sideMediaId, r.backMediaId])],
    });
    const [saved] = await tx
      .update(t)
      .set({ name: input.name.trim(), items: row.kind === "looks" ? looks : rail, updatedAt: new Date() })
      .where(own(ctx, row.id))
      .returning();
    await audit(tx, ctx, "lookbook.updated", row.id, { name: input.name.trim(), items: items.length });
    if (!saved) throw new Error("Conflict: The lookbook could not be saved");
    return detail(tx, ctx, saved);
  });
  await invalidateCache(rt, ctx, { type: "lookbooks_changed" });
  return result;
}

export async function removeLookbook(rt: Runtime, ctx: TenantContext, id: string) {
  assertPermission(ctx, "content.write");
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await requireApp(tx, ctx.tenantId);
    const [row] = await tx.delete(t).where(own(ctx, id)).returning({ name: t.name });
    if (!row) throw new Error("Not Found: Lookbook not found");
    await syncMediaUsages(tx, ctx, { ownerType: "lookbook", ownerId: id, field: "items", mediaIds: [] });
    await audit(tx, ctx, "lookbook.removed", id, { name: row.name });
  });
  await invalidateCache(rt, ctx, { type: "lookbooks_changed" });
  return { success: true as const };
}
