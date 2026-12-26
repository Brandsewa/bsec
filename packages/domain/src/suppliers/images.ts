/** Copies a supplier's product images into the store's media library (worker job, after import). */
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { attachProductMedia, uploadMediaDirect } from "../media-services.ts";
import { fetchImageSafely, type FetchedImage } from "../catalog/bulk-io/image-fetch.ts";
import { systemContext, workerRuntime } from "./common.ts";
import type { ImportSupplierImagesJob } from "./catalog.ts";

/** One bad image is skipped: the draft is still usable and the merchant can add their own. */
export async function importSupplierImages(
  db: Db,
  job: ImportSupplierImagesJob,
  deps: { fetch?: (url: string) => Promise<FetchedImage>; log?: { warn(obj: object, msg: string): void } } = {},
): Promise<{ ok: number; failed: number }> {
  const rt = workerRuntime(db);
  const ctx = { ...systemContext(job.tenantId), actor: job.actorId ? ({ type: "staff", userId: job.actorId } as const) : ({ type: "system" } as const) };
  const fetchImage = deps.fetch ?? ((u: string) => fetchImageSafely(u));
  let ok = 0;
  let failed = 0;
  for (const [index, url] of job.urls.entries()) {
    try {
      const img = await fetchImage(url);
      const sha = crypto.createHash("sha256").update(img.bytes).digest("hex");
      const [existing] = await withTenant(db, job.tenantId, (tx) =>
        tx
          .select({ id: schema.media.id })
          .from(schema.media)
          .where(and(eq(schema.media.tenantId, job.tenantId), eq(schema.media.sha256, sha), eq(schema.media.status, "ready"), eq(schema.media.kind, "image")))
          .limit(1),
      );
      const alt = index === 0 ? { alt: job.alt } : {};
      const mediaId = existing?.id ?? (await uploadMediaDirect(rt, ctx, { fileBytes: img.bytes, filename: img.filename, mime: img.mime, folder: "products", ...alt })).id;
      await attachProductMedia(rt, ctx, { productId: job.productId, mediaId, ...alt });
      ok += 1;
    } catch (err) {
      failed += 1;
      deps.log?.warn({ err, tenant_id: job.tenantId, product_id: job.productId }, "supplier image could not be imported");
    }
  }
  return { ok, failed };
}
