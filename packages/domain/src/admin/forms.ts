import { and, eq, inArray, sql } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import {
  SavedFormConfigSchema,
  defaultSavedFormConfig,
  normalizeSavedFormConfig,
  type SavedFormConfig,
  type SavedFormKind,
} from "@bs/contracts";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { invalidateCache } from "../cache-invalidation.ts";

type Tx = Parameters<Parameters<typeof withTenant>[2]>[0];

/** Audit row for a form change (AGENTS.md rule 6). */
async function audit(tx: Tx, ctx: TenantContext, action: string, id: string, diff: Record<string, unknown>) {
  await tx.insert(schema.auditLogs).values({
    tenantId: ctx.tenantId,
    actorType: ctx.actor.type,
    actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
    action,
    targetType: "form",
    targetId: id,
    diff,
  });
}

/** The short ID shown in lists. */
export const formReference = (id: string) => `FRM-${id.slice(-6).toUpperCase()}`;

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50) || "form";

async function uniqueHandle(tx: Tx, tenantId: string, wanted: string): Promise<string> {
  const taken = new Set(
    (await tx.select({ handle: schema.savedForms.handle }).from(schema.savedForms).where(eq(schema.savedForms.tenantId, tenantId))).map((r) => r.handle),
  );
  if (!taken.has(wanted)) return wanted;
  for (let i = 2; i < 500; i++) {
    const candidate = `${wanted.slice(0, 55)}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error("Bad Request: Could not find a free handle for this form.");
}

/** A stored config that cannot be read falls back to the kind's defaults instead of breaking the screen or the page. */
export function parseSavedFormConfig(raw: unknown, kind: SavedFormKind): SavedFormConfig {
  return normalizeSavedFormConfig(raw) ?? defaultSavedFormConfig(kind);
}

export async function listSavedForms(rt: Runtime, ctx: TenantContext) {
  assertPermission(ctx, "leads.read");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const rows = await tx.select().from(schema.savedForms).where(eq(schema.savedForms.tenantId, ctx.tenantId)).orderBy(schema.savedForms.name);
    const counts = await tx
      .select({ formId: schema.formSubmissions.formId, n: sql<number>`count(*)::int` })
      .from(schema.formSubmissions)
      .where(and(eq(schema.formSubmissions.tenantId, ctx.tenantId), sql`${schema.formSubmissions.formId} is not null`))
      .groupBy(schema.formSubmissions.formId);
    const byForm = new Map(counts.map((c) => [c.formId, c.n]));
    return rows.map((r) => ({
      id: r.id,
      handle: r.handle,
      name: r.name,
      kind: r.kind as SavedFormKind,
      status: r.status as "active" | "off" | "archived",
      reference: formReference(r.id),
      submissions: byForm.get(r.id) ?? 0,
      updatedAt: r.updatedAt.toISOString(),
    }));
  });
}

export async function getSavedForm(rt: Runtime, ctx: TenantContext, input: { id: string }) {
  assertPermission(ctx, "leads.read");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [r] = await tx.select().from(schema.savedForms).where(and(eq(schema.savedForms.tenantId, ctx.tenantId), eq(schema.savedForms.id, input.id))).limit(1);
    if (!r) throw new Error("Not Found: Form not found.");
    const kind = r.kind as SavedFormKind;
    return { id: r.id, handle: r.handle, name: r.name, kind, status: r.status as "active" | "off" | "archived", reference: formReference(r.id), updatedAt: r.updatedAt.toISOString(), config: parseSavedFormConfig(r.config, kind) };
  });
}

export async function createSavedForm(rt: Runtime, ctx: TenantContext, input: { name: string; kind: SavedFormKind; handle?: string | undefined }) {
  assertPermission(ctx, "content.write");
  const out = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const handle = await uniqueHandle(tx, ctx.tenantId, input.handle ?? slugify(input.name));
    const [row] = await tx
      .insert(schema.savedForms)
      .values({ tenantId: ctx.tenantId, handle, name: input.name, kind: input.kind, config: defaultSavedFormConfig(input.kind) })
      .returning({ id: schema.savedForms.id, handle: schema.savedForms.handle });
    if (!row) throw new Error("Could not create the form.");
    await audit(tx, ctx, "form.created", row.id, { name: input.name, kind: input.kind });
    return row;
  });
  return out;
}

export async function updateSavedForm(
  rt: Runtime,
  ctx: TenantContext,
  input: { id: string; name?: string | undefined; handle?: string | undefined; status?: "active" | "off" | undefined; config?: SavedFormConfig | undefined },
) {
  assertPermission(ctx, "content.write");
  // The service checks the whole config itself (one email field, safe redirect and download links), not only the API layer.
  if (input.config) {
    const checked = SavedFormConfigSchema.safeParse(input.config);
    if (!checked.success) throw new Error(`Bad Request: ${checked.error.issues[0]?.message ?? "The form settings are not valid."}`);
  }
  await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [existing] = await tx.select().from(schema.savedForms).where(and(eq(schema.savedForms.tenantId, ctx.tenantId), eq(schema.savedForms.id, input.id))).limit(1);
    if (!existing) throw new Error("Not Found: Form not found.");
    if (input.handle && input.handle !== existing.handle) {
      const [dupe] = await tx.select({ id: schema.savedForms.id }).from(schema.savedForms).where(and(eq(schema.savedForms.tenantId, ctx.tenantId), eq(schema.savedForms.handle, input.handle))).limit(1);
      if (dupe) throw new Error("Bad Request: Another form already uses this handle.");
    }
    const mediaId = input.config?.response.download.mediaId;
    if (mediaId) {
      // The download must be a file of this store (RLS already scopes the read; a foreign id simply finds nothing).
      const [m] = await tx.select({ id: schema.media.id }).from(schema.media).where(and(eq(schema.media.tenantId, ctx.tenantId), eq(schema.media.id, mediaId))).limit(1);
      if (!m) throw new Error("Bad Request: The download file was not found in your media library.");
    }
    await tx
      .update(schema.savedForms)
      .set({
        ...(input.name !== undefined ? { name: input.name } : null),
        ...(input.handle !== undefined ? { handle: input.handle } : null),
        ...(input.status !== undefined ? { status: input.status } : null),
        ...(input.config !== undefined ? { config: input.config } : null),
        updatedAt: new Date(),
      })
      .where(and(eq(schema.savedForms.tenantId, ctx.tenantId), eq(schema.savedForms.id, input.id)));
    await audit(tx, ctx, "form.updated", input.id, { changed: Object.keys(input).filter((k) => k !== "id") });
  });
  await invalidateCache(rt, ctx, { type: "forms_changed" });
  return { success: true };
}

export async function duplicateSavedForm(rt: Runtime, ctx: TenantContext, input: { id: string }) {
  assertPermission(ctx, "content.write");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [src] = await tx.select().from(schema.savedForms).where(and(eq(schema.savedForms.tenantId, ctx.tenantId), eq(schema.savedForms.id, input.id))).limit(1);
    if (!src) throw new Error("Not Found: Form not found.");
    const handle = await uniqueHandle(tx, ctx.tenantId, `${src.handle.slice(0, 50)}-copy`);
    const [row] = await tx
      .insert(schema.savedForms)
      .values({ tenantId: ctx.tenantId, handle, name: `${src.name} (copy)`.slice(0, 80), kind: src.kind, status: "off", config: src.config })
      .returning({ id: schema.savedForms.id, handle: schema.savedForms.handle });
    if (!row) throw new Error("Could not copy the form.");
    await audit(tx, ctx, "form.duplicated", row.id, { from: input.id });
    return row;
  });
}

export async function setSavedFormsArchived(rt: Runtime, ctx: TenantContext, input: { ids: string[]; archived: boolean }) {
  assertPermission(ctx, "content.write");
  const count = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    // A form coming back from the archive stays switched off until the merchant turns it on.
    const done = await tx
      .update(schema.savedForms)
      .set({ status: input.archived ? "archived" : "off", updatedAt: new Date() })
      .where(and(eq(schema.savedForms.tenantId, ctx.tenantId), inArray(schema.savedForms.id, input.ids), input.archived ? sql`${schema.savedForms.status} <> 'archived'` : eq(schema.savedForms.status, "archived")))
      .returning({ id: schema.savedForms.id });
    for (const r of done) await audit(tx, ctx, input.archived ? "form.archived" : "form.restored", r.id, {});
    return done.length;
  });
  if (count > 0) await invalidateCache(rt, ctx, { type: "forms_changed" });
  return { count };
}

/** Only archived forms can be deleted; their submissions stay (`form_id` is cleared, `form_name` remains). */
export async function deleteSavedForms(rt: Runtime, ctx: TenantContext, input: { ids: string[] }) {
  assertPermission(ctx, "content.write");
  const count = await withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const gone = await tx
      .delete(schema.savedForms)
      .where(and(eq(schema.savedForms.tenantId, ctx.tenantId), inArray(schema.savedForms.id, input.ids), eq(schema.savedForms.status, "archived")))
      .returning({ id: schema.savedForms.id, name: schema.savedForms.name });
    for (const r of gone) await audit(tx, ctx, "form.deleted", r.id, { name: r.name });
    return gone.length;
  });
  if (count === 0) throw new Error("Bad Request: Archive a form before deleting it.");
  await invalidateCache(rt, ctx, { type: "forms_changed" });
  return { count };
}
