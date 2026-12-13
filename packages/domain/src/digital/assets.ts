import { createHash, randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { encryptSecret, isEncryptionKeyConfigured } from "@bs/payments";
import {
  parseDigitalSettings,
  DigitalProductOverrides,
  type DigitalAsset,
  type DigitalAssetCreate,
  type DigitalAssetUpdate,
  type DigitalSettings,
  type DigitalUploadRequest,
  type DigitalUploadTicket,
} from "@bs/contracts/digital";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { assertDigitalUploadQuota, getTenantDigitalBytes, resolveEffectiveQuota } from "../system/quotas.ts";
import { cleanDigitalRich, digitalRichToPlain, readDigitalRich } from "./rich.ts";
import {
  checkDigitalFileType,
  deleteDigitalObject,
  digitalStorageKey,
  inspectDigitalObject,
  isDigitalStorageConfigured,
  isOwnDigitalKey,
  presignDigitalUpload,
  verifyDigitalMagic,
  type DigitalStorageOptions,
} from "./storage.ts";

const bad = (m: string) => new Error(`Bad Request: ${m}`);
const notFound = (m: string) => new Error(`Not Found: ${m}`);

/** The block validator throws plain errors; surface them as a Bad Request with the same text. */
function asBadRequest<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    const m = e instanceof Error ? e.message : "Invalid text";
    throw m.startsWith("Bad Request") ? e : bad(m);
  }
}

type Tx = Parameters<Parameters<typeof withTenant>[2]>[0];

async function audit(tx: Tx, ctx: TenantContext, action: string, targetType: string, targetId: string, diff: Record<string, unknown> = {}) {
  await tx.insert(schema.auditLogs).values({
    tenantId: ctx.tenantId,
    actorType: ctx.actor.type,
    actorId: ctx.actor.type === "staff" || ctx.actor.type === "agent" ? ctx.actor.userId : null,
    action,
    targetType,
    targetId,
    diff,
  });
}

// --- Settings ---------------------------------------------------------------------------------------------------

export async function loadDigitalSettings(db: Db, tenantId: string): Promise<DigitalSettings> {
  return withTenant(db, tenantId, async (tx) => {
    const [row] = await tx.select({ s: schema.storeSettings.digitalSettings }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1);
    return parseDigitalSettings(row?.s);
  });
}

export async function getDigitalSettings(rt: Runtime, ctx: TenantContext): Promise<DigitalSettings> {
  assertPermission(ctx, "products.read");
  return loadDigitalSettings(rt._db.db, ctx.tenantId);
}

export async function updateDigitalSettings(rt: Runtime, ctx: TenantContext, input: DigitalSettings): Promise<DigitalSettings> {
  assertPermission(ctx, "settings.write");
  const parsed = parseDigitalSettings(input);
  // The email wording is merchant text: every block and link is validated, never stored as sent (ADR-010).
  const body = asBadRequest(() => cleanDigitalRich(parsed.deliveryEmail.body));
  const next: DigitalSettings = { ...parsed, deliveryEmail: { subject: parsed.deliveryEmail.subject, body } };
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [row] = await tx.select({ id: schema.storeSettings.id, s: schema.storeSettings.digitalSettings }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, ctx.tenantId)).limit(1);
    if (row) await tx.update(schema.storeSettings).set({ digitalSettings: next, updatedAt: new Date() }).where(eq(schema.storeSettings.id, row.id));
    else await tx.insert(schema.storeSettings).values({ tenantId: ctx.tenantId, storeName: "Store", digitalSettings: next });
    await audit(tx, ctx, "digital_settings.update", "digital_settings", ctx.tenantId, { before: parseDigitalSettings(row?.s), after: next });
  });
  return next;
}

export async function getDigitalUsage(rt: Runtime, ctx: TenantContext) {
  assertPermission(ctx, "products.read");
  const [used, storage, file] = await Promise.all([
    getTenantDigitalBytes(rt._db.db, ctx.tenantId),
    resolveEffectiveQuota(rt._db.db, ctx.tenantId, "digital_storage_mb"),
    resolveEffectiveQuota(rt._db.db, ctx.tenantId, "digital_file_mb"),
  ]);
  return { usedBytes: used, limitMb: storage.limit, maxFileMb: file.limit, uploadsAvailable: isDigitalStorageConfigured() };
}

// --- Product overrides ------------------------------------------------------------------------------------------

export async function setProductDigitalTerms(rt: Runtime, ctx: TenantContext, input: { productId: string; overrides: DigitalProductOverrides }): Promise<DigitalProductOverrides> {
  assertPermission(ctx, "products.write");
  const overrides = DigitalProductOverrides.parse(input.overrides);
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [p] = await tx.select({ id: schema.products.id, d: schema.products.digitalSettings }).from(schema.products).where(and(eq(schema.products.tenantId, ctx.tenantId), eq(schema.products.id, input.productId))).limit(1);
    if (!p) throw notFound("Product not found");
    await tx.update(schema.products).set({ digitalSettings: overrides, updatedAt: new Date() }).where(and(eq(schema.products.tenantId, ctx.tenantId), eq(schema.products.id, input.productId)));
    await audit(tx, ctx, "product.digital_terms", "product", input.productId, { before: p.d, after: overrides });
  });
  return overrides;
}

// --- Deliverables -----------------------------------------------------------------------------------------------

type AssetRow = typeof schema.digitalAssets.$inferSelect;

function toAsset(r: AssetRow, keys?: { available: number; total: number }): DigitalAsset {
  return {
    id: r.id,
    productId: r.productId,
    variantId: r.variantId,
    kind: r.kind as DigitalAsset["kind"],
    name: r.name,
    position: r.position,
    filename: r.filename,
    mime: r.mime,
    bytes: r.bytes,
    url: r.url,
    body: r.body,
    bodyRich: readDigitalRich(r.bodyRich),
    linkMode: r.linkMode === "redirect" ? "redirect" : "show",
    version: r.version,
    status: r.status as "active" | "archived",
    keysAvailable: keys ? keys.available : null,
    keysTotal: keys ? keys.total : null,
    updatedAt: r.updatedAt.toISOString(),
  };
}

async function loadProduct(tx: Tx, tenantId: string, productId: string) {
  const [p] = await tx.select({ id: schema.products.id, kind: schema.products.kind, overrides: schema.products.digitalSettings }).from(schema.products).where(and(eq(schema.products.tenantId, tenantId), eq(schema.products.id, productId))).limit(1);
  if (!p) throw notFound("Product not found");
  return p;
}

async function assertVariantOfProduct(tx: Tx, tenantId: string, productId: string, variantId: string | null | undefined) {
  if (!variantId) return;
  const [v] = await tx.select({ id: schema.variants.id }).from(schema.variants).where(and(eq(schema.variants.tenantId, tenantId), eq(schema.variants.id, variantId), eq(schema.variants.productId, productId))).limit(1);
  if (!v) throw bad("That variant does not belong to this product.");
}

export async function listDigitalAssets(rt: Runtime, ctx: TenantContext, productId: string) {
  assertPermission(ctx, "products.read");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const p = await loadProduct(tx, ctx.tenantId, productId);
    // Pending uploads (not confirmed yet) are archived with no size and are not shown.
    const rows = await tx
      .select()
      .from(schema.digitalAssets)
      .where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.productId, productId), eq(schema.digitalAssets.status, "active")))
      .orderBy(asc(schema.digitalAssets.position), asc(schema.digitalAssets.createdAt));
    const licenseIds = rows.filter((r) => r.kind === "license").map((r) => r.id);
    const counts = new Map<string, { available: number; total: number }>();
    if (licenseIds.length > 0) {
      const res = await tx.execute<{ asset_id: string; available: number; total: number }>(sql`
        SELECT asset_id, count(*) FILTER (WHERE status = 'available')::int AS available, count(*)::int AS total
        FROM digital_license_keys WHERE tenant_id = ${ctx.tenantId} AND asset_id IN (${sql.join(licenseIds.map((id) => sql`${id}::uuid`), sql`, `)}) GROUP BY asset_id`);
      for (const r of res.rows) counts.set(r.asset_id, { available: r.available, total: r.total });
    }
    const parsed = DigitalProductOverrides.safeParse(p.overrides ?? {});
    return {
      items: rows.map((r) => toAsset(r, r.kind === "license" ? (counts.get(r.id) ?? { available: 0, total: 0 }) : undefined)),
      overrides: parsed.success ? parsed.data : {},
    };
  });
}

export async function createDigitalAsset(rt: Runtime, ctx: TenantContext, input: DigitalAssetCreate): Promise<DigitalAsset> {
  assertPermission(ctx, "products.write");
  if (input.kind === "link" && !input.url) throw bad("Enter the link buyers should receive.");
  const rich = input.kind === "message" && input.bodyRich ? asBadRequest(() => cleanDigitalRich(input.bodyRich)) : null;
  if (input.kind === "message" && !rich && !input.body?.trim()) throw bad("Write the message buyers should see.");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await loadProduct(tx, ctx.tenantId, input.productId);
    await assertVariantOfProduct(tx, ctx.tenantId, input.productId, input.variantId);
    const [pos] = await tx.select({ n: sql<number>`coalesce(max(${schema.digitalAssets.position}), -1) + 1` }).from(schema.digitalAssets).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.productId, input.productId)));
    const [row] = await tx
      .insert(schema.digitalAssets)
      .values({
        tenantId: ctx.tenantId,
        productId: input.productId,
        variantId: input.variantId,
        kind: input.kind,
        name: input.name,
        position: Number(pos?.n ?? 0),
        url: input.kind === "link" ? (input.url ?? null) : null,
        body: input.kind === "message" ? (rich ? digitalRichToPlain(rich.blocks) : (input.body ?? null)) : null,
        bodyRich: input.kind === "message" && rich ? (rich as unknown as Record<string, unknown>) : null,
        linkMode: input.kind === "link" && input.linkMode === "redirect" ? "redirect" : "show",
      })
      .returning();
    if (!row) throw new Error("Could not save the deliverable");
    await audit(tx, ctx, "digital_asset.create", "digital_asset", row.id, { kind: input.kind, productId: input.productId });
    return toAsset(row, input.kind === "license" ? { available: 0, total: 0 } : undefined);
  });
}

export async function updateDigitalAsset(rt: Runtime, ctx: TenantContext, input: DigitalAssetUpdate): Promise<DigitalAsset> {
  assertPermission(ctx, "products.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [cur] = await tx.select().from(schema.digitalAssets).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, input.id))).limit(1);
    if (!cur || cur.status !== "active") throw notFound("Deliverable not found");
    if (input.variantId !== undefined) await assertVariantOfProduct(tx, ctx.tenantId, cur.productId, input.variantId);
    const set: Partial<typeof schema.digitalAssets.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.variantId !== undefined) set.variantId = input.variantId;
    if (input.position !== undefined) set.position = input.position;
    if (input.url !== undefined) {
      if (cur.kind !== "link") throw bad("Only a link has an address.");
      set.url = input.url;
    }
    if (input.bodyRich !== undefined) {
      if (cur.kind !== "message") throw bad("Only a message has text.");
      const rich = asBadRequest(() => cleanDigitalRich(input.bodyRich));
      if (!rich) throw bad("The message cannot be empty.");
      set.bodyRich = rich as unknown as Record<string, unknown>;
      set.body = digitalRichToPlain(rich.blocks);
    } else if (input.body !== undefined) {
      if (cur.kind !== "message") throw bad("Only a message has text.");
      if (!input.body.trim()) throw bad("The message cannot be empty.");
      set.body = input.body;
      set.bodyRich = null;
    }
    if (input.linkMode !== undefined) {
      if (cur.kind !== "link") throw bad("Only a link has a behaviour.");
      set.linkMode = input.linkMode;
    }
    const [row] = await tx.update(schema.digitalAssets).set(set).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, input.id))).returning();
    if (!row) throw notFound("Deliverable not found");
    await audit(tx, ctx, "digital_asset.update", "digital_asset", row.id, { fields: Object.keys(set).filter((k) => k !== "updatedAt") });
    return toAsset(row);
  });
}

export async function deleteDigitalAsset(rt: Runtime, ctx: TenantContext, id: string, opts?: DigitalStorageOptions): Promise<{ ok: true }> {
  assertPermission(ctx, "products.write");
  const key = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [cur] = await tx.select().from(schema.digitalAssets).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, id))).limit(1);
    if (!cur) throw notFound("Deliverable not found");
    // Deleting a deliverable also takes it away from buyers who already own it; their library simply no longer lists it.
    await tx.delete(schema.digitalAssets).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, id)));
    await audit(tx, ctx, "digital_asset.delete", "digital_asset", id, { kind: cur.kind, productId: cur.productId, name: cur.name });
    return cur.storageKey;
  });
  if (key && isOwnDigitalKey(key, ctx.tenantId)) await deleteDigitalObject(key, opts).catch(() => undefined);
  return { ok: true };
}

// --- File upload (two steps, like return photos) -----------------------------------------------------------------

export async function requestDigitalUpload(rt: Runtime, ctx: TenantContext, input: DigitalUploadRequest, opts?: DigitalStorageOptions): Promise<DigitalUploadTicket> {
  assertPermission(ctx, "products.write");
  if (!isDigitalStorageConfigured() && !opts?.r2Config?.bucketName) throw bad("File uploads are not available for this store yet.");
  const { ext, mime } = checkDigitalFileType(input.filename, input.mime);

  const replacing = input.replaceAssetId
    ? await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
        const [r] = await tx.select().from(schema.digitalAssets).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, input.replaceAssetId as string), eq(schema.digitalAssets.productId, input.productId))).limit(1);
        if (!r || r.kind !== "file" || r.status !== "active") throw notFound("The file to replace was not found");
        return r;
      })
    : null;

  await assertDigitalUploadQuota(rt._db.db, ctx.tenantId, input.bytes, replacing?.bytes ?? 0);

  const assetId = randomUUID();
  const storageKey = digitalStorageKey(ctx.tenantId, input.productId, assetId, ext);
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    await loadProduct(tx, ctx.tenantId, input.productId);
    await assertVariantOfProduct(tx, ctx.tenantId, input.productId, replacing ? replacing.variantId : input.variantId);
    const [pos] = await tx.select({ n: sql<number>`coalesce(max(${schema.digitalAssets.position}), -1) + 1` }).from(schema.digitalAssets).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.productId, input.productId)));
    // Waits, hidden, until finalize confirms the bytes are really in storage.
    await tx.insert(schema.digitalAssets).values({
      id: assetId,
      tenantId: ctx.tenantId,
      productId: input.productId,
      variantId: replacing ? replacing.variantId : input.variantId,
      kind: "file",
      name: input.name ?? replacing?.name ?? input.filename.replace(/\.[^.]+$/, "").slice(0, 120),
      position: replacing ? replacing.position : Number(pos?.n ?? 0),
      storageKey,
      filename: input.filename.slice(0, 200),
      mime,
      bytes: 0,
      version: replacing ? replacing.version + 1 : 1,
      replacesAssetId: replacing?.id ?? null,
      status: "archived",
    });
  });
  const signed = await presignDigitalUpload({ storageKey, mime, bytes: input.bytes }, opts);
  return { assetId, storageKey, uploadUrl: signed.uploadUrl, headers: signed.headers, expiresInSeconds: signed.expiresInSeconds };
}

export async function finalizeDigitalUpload(rt: Runtime, ctx: TenantContext, assetId: string, opts?: DigitalStorageOptions): Promise<DigitalAsset> {
  assertPermission(ctx, "products.write");
  const pending = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [r] = await tx.select().from(schema.digitalAssets).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, assetId))).limit(1);
    if (!r || r.kind !== "file" || !r.storageKey) throw notFound("Upload not found");
    return r;
  });
  if (pending.status === "active") return toAsset(pending);
  if (!isOwnDigitalKey(pending.storageKey as string, ctx.tenantId, pending.productId)) throw bad("The file location is not valid.");

  const ext = (pending.storageKey as string).split(".").pop() ?? "";
  const { bytes, head } = await inspectDigitalObject(pending.storageKey as string, opts);
  const cleanup = () => deleteDigitalObject(pending.storageKey as string, opts).catch(() => undefined);
  if (bytes <= 0) {
    await cleanup();
    throw bad("The uploaded file is empty.");
  }
  if (!verifyDigitalMagic(ext, head)) {
    await cleanup();
    await withTenant(rt._db.db, ctx.tenantId, (tx) => tx.delete(schema.digitalAssets).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, assetId))));
    throw bad(`This does not look like a real .${ext} file. Check the file and upload it again.`);
  }
  try {
    // The check at request time used the declared size; the real size decides. A replacement frees the old file's bytes.
    const [old] = pending.replacesAssetId
      ? await withTenant(rt._db.db, ctx.tenantId, (tx) => tx.select({ bytes: schema.digitalAssets.bytes }).from(schema.digitalAssets).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, pending.replacesAssetId as string))).limit(1))
      : [];
    await assertDigitalUploadQuota(rt._db.db, ctx.tenantId, bytes, old?.bytes ?? 0);
  } catch (err) {
    await cleanup();
    await withTenant(rt._db.db, ctx.tenantId, (tx) => tx.delete(schema.digitalAssets).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, assetId))));
    throw err;
  }

  let oldKey: string | null = null;
  const row = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    if (pending.replacesAssetId) {
      const [old] = await tx.select().from(schema.digitalAssets).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, pending.replacesAssetId))).limit(1);
      if (old) {
        oldKey = old.storageKey;
        // The old version stays as a history row with no file; buyers now get the new one.
        await tx.update(schema.digitalAssets).set({ status: "archived", storageKey: null, bytes: 0, updatedAt: new Date() }).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, old.id)));
      }
    }
    const [r] = await tx.update(schema.digitalAssets).set({ bytes, status: "active", replacesAssetId: null, updatedAt: new Date() }).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, assetId))).returning();
    if (!r) throw notFound("Upload not found");
    await audit(tx, ctx, pending.replacesAssetId ? "digital_asset.replace" : "digital_asset.upload", "digital_asset", assetId, { productId: r.productId, filename: r.filename, bytes, version: r.version });
    return r;
  });
  if (oldKey && isOwnDigitalKey(oldKey, ctx.tenantId)) await deleteDigitalObject(oldKey, opts).catch(() => undefined);
  return toAsset(row);
}

/** Removes uploads that were requested but never confirmed (older than a day) and their stored bytes. Run by the sweep. */
export async function sweepAbandonedDigitalUploads(db: Db, tenantId: string, opts?: DigitalStorageOptions): Promise<number> {
  const rows = await withTenant(db, tenantId, (tx) =>
    tx.execute<{ id: string; storage_key: string | null }>(sql`
      DELETE FROM digital_assets
      WHERE tenant_id = ${tenantId} AND kind = 'file' AND status = 'archived' AND storage_key IS NOT NULL AND bytes = 0
        AND created_at < now() - interval '1 day'
      RETURNING id, storage_key`),
  );
  for (const r of rows.rows) {
    if (r.storage_key && isOwnDigitalKey(r.storage_key, tenantId)) await deleteDigitalObject(r.storage_key, opts).catch(() => undefined);
  }
  return rows.rows.length;
}

// --- Licence keys -----------------------------------------------------------------------------------------------

export async function addLicenseKeys(rt: Runtime, ctx: TenantContext, input: { assetId: string; keys: string[] }) {
  assertPermission(ctx, "products.write");
  if (!isEncryptionKeyConfigured()) throw bad("Licence keys cannot be stored until the platform encryption key is configured.");
  const given = input.keys.map((k) => k.trim()).filter(Boolean);
  const cleaned = [...new Set(given)];
  if (cleaned.length === 0) throw bad("Add at least one key.");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [a] = await tx.select().from(schema.digitalAssets).where(and(eq(schema.digitalAssets.tenantId, ctx.tenantId), eq(schema.digitalAssets.id, input.assetId))).limit(1);
    if (!a || a.kind !== "license" || a.status !== "active") throw notFound("Licence deliverable not found");
    const values = cleaned.map((k) => {
      const enc = encryptSecret(k);
      return {
        tenantId: ctx.tenantId,
        assetId: input.assetId,
        keyCiphertext: `${enc.iv}:${enc.ciphertext}`,
        keyHash: createHash("sha256").update(k).digest("hex"),
        keyHint: k.length <= 8 ? `${k.slice(0, 2)}…` : `${k.slice(0, 3)}…${k.slice(-3)}`,
      };
    });
    const inserted = await tx.insert(schema.digitalLicenseKeys).values(values).onConflictDoNothing().returning({ id: schema.digitalLicenseKeys.id });
    const [c] = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.digitalLicenseKeys).where(and(eq(schema.digitalLicenseKeys.tenantId, ctx.tenantId), eq(schema.digitalLicenseKeys.assetId, input.assetId), eq(schema.digitalLicenseKeys.status, "available")));
    await audit(tx, ctx, "digital_keys.add", "digital_asset", input.assetId, { added: inserted.length, duplicates: given.length - inserted.length });
    return { added: inserted.length, duplicates: given.length - inserted.length, available: Number(c?.n ?? 0) };
  });
}

/** Products that still have a licence pool running low, used by the low-stock notice. */
export async function licensePoolsLow(db: Db, tenantId: string, threshold = 5): Promise<Array<{ productId: string; name: string; available: number }>> {
  const res = await withTenant(db, tenantId, (tx) =>
    tx.execute<{ product_id: string; name: string; available: number }>(sql`
      SELECT a.product_id, a.name, count(k.id) FILTER (WHERE k.status = 'available')::int AS available
      FROM digital_assets a LEFT JOIN digital_license_keys k ON k.tenant_id = a.tenant_id AND k.asset_id = a.id
      WHERE a.tenant_id = ${tenantId} AND a.kind = 'license' AND a.status = 'active'
      GROUP BY a.product_id, a.name HAVING count(k.id) FILTER (WHERE k.status = 'available') < ${threshold}`),
  );
  return res.rows.map((r) => ({ productId: r.product_id, name: r.name, available: r.available }));
}
