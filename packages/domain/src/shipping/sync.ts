/**
 * Pulls tracking from Delhivery (ADR-067). Polling keeps running for parcels already booked even if the app is later
 * switched off, so nothing is left half way.
 */
import { and, asc, eq, inArray, lte } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import { DELHIVERY_TRACK_BATCH, DelhiveryClient, mapDelhiveryStatus, type DelhiveryFetch, type DelhiveryTracking } from "@bs/shipping";
import type { Runtime } from "../runtime.ts";
import { assertPermission, type TenantContext } from "../context.ts";
import { PROVIDER, courierCall, readToken } from "./common.ts";
import { applyCourierProgress } from "./progress.ts";
import { completeBooking } from "./bookings.ts";

const HOUR = 3_600_000;
const GIVE_UP_MS = 45 * 24 * HOUR;
const FINAL = ["delivered", "rto_delivered", "cancelled"];

export interface SyncDeps {
  fetchFn?: DelhiveryFetch | undefined;
  jobs?: { send(queue: string, data: object): Promise<unknown> } | undefined;
}

/** How long until the next look, by where the parcel is. */
function nextPoll(status: string, createdAt: Date, now: Date): Date | null {
  if (FINAL.includes(status) || now.getTime() - createdAt.getTime() > GIVE_UP_MS) return null;
  const wait = status === "out_for_delivery" ? HOUR / 2 : status === "label_created" ? HOUR : status === "rto" ? 6 * HOUR : 3 * HOUR;
  return new Date(now.getTime() + wait);
}

const systemContext = (tenantId: string): TenantContext => ({
  tenantId,
  storeStatus: "live",
  actor: { type: "system" },
  roles: [],
  permissions: [],
  requestId: "courier_sync",
});

/** One store's due parcels. `orderId` limits it to one order and ignores the schedule (the "Refresh" button). */
export async function syncDelhiveryTracking(
  db: Db,
  tenantId: string,
  deps: SyncDeps = {},
  only?: { orderId: string },
): Promise<{ checked: number; updated: number }> {
  const now = new Date();
  const b = schema.courierBookings;
  const work = await withTenant(db, tenantId, async (tx) => {
    const rows = await tx
      .select()
      .from(b)
      .where(
        and(
          eq(b.tenantId, tenantId),
          eq(b.provider, PROVIDER),
          inArray(b.status, ["booked", "unknown"]),
          only ? eq(b.orderId, only.orderId) : lte(b.nextPollAt, now),
        ),
      )
      .orderBy(asc(b.nextPollAt))
      .limit(DELHIVERY_TRACK_BATCH * 5);
    const tokens = rows.length
      ? { test: await readToken(tx, tenantId, "test"), live: await readToken(tx, tenantId, "live") }
      : { test: null, live: null };
    return { rows: rows.flatMap((r) => (r.waybill ? [{ ...r, waybill: r.waybill }] : [])), tokens };
  });
  if (work.rows.length === 0) return { checked: 0, updated: 0 };

  const rt = { service: "worker", _db: { db, close: async () => {} }, _jobs: deps.jobs, close: async () => {} } as unknown as Runtime;
  const ctx = systemContext(tenantId);
  let updated = 0;
  let checked = 0;
  // Each parcel is asked about where it was booked, with that account's token.
  const batches = (["test", "live"] as const).flatMap((environment) => {
    const token = work.tokens[environment];
    const rows = work.rows.filter((r) => r.environment === environment);
    if (!token) return [];
    const client = new DelhiveryClient(token, environment, deps.fetchFn);
    return Array.from({ length: Math.ceil(rows.length / DELHIVERY_TRACK_BATCH) }, (_, i) => ({
      client,
      batch: rows.slice(i * DELHIVERY_TRACK_BATCH, (i + 1) * DELHIVERY_TRACK_BATCH),
    }));
  });
  for (const { client, batch } of batches) {
    checked += batch.length;
    const results = new Map((await client.track(batch.map((r) => r.waybill))).map((t) => [t.waybill, t]));
    for (const row of batch) {
      const found = results.get(row.waybill);
      if (found && row.status === "unknown") await completeBooking(rt, ctx, row.id, { waybill: row.waybill, sortCode: null });
      if (!found && row.status === "unknown") {
        await withTenant(db, tenantId, (tx) => tx.update(b).set({ nextPollAt: new Date(now.getTime() + HOUR) }).where(and(eq(b.tenantId, tenantId), eq(b.id, row.id))));
      }
      if (await applyTracking(rt, ctx, row.id, found, now)) updated += 1;
    }
  }
  return { checked, updated };
}

async function applyTracking(rt: Runtime, ctx: TenantContext, bookingId: string, found: DelhiveryTracking | undefined, now: Date): Promise<boolean> {
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const b = schema.courierBookings;
    const where = and(eq(b.tenantId, ctx.tenantId), eq(b.id, bookingId));
    const [row] = await tx.select().from(b).where(where).for("update");
    if (!row || row.status !== "booked" || !row.fulfillmentId) return false;
    let changed = false;
    if (found) {
      for (const scan of found.scans) {
        const added = await tx
          .insert(schema.trackingEvents)
          .values({
            tenantId: ctx.tenantId,
            fulfillmentId: row.fulfillmentId,
            status: mapDelhiveryStatus(scan.statusType, scan.status) ?? scan.status.toLowerCase().replace(/\s+/g, "_"),
            location: scan.location,
            message: scan.instructions ?? scan.status,
            occurredAt: scan.at,
            raw: { provider: PROVIDER, type: scan.statusType, status: scan.status },
            externalKey: `${scan.statusType}|${scan.status}|${scan.at.toISOString()}`,
          })
          .onConflictDoNothing()
          .returning({ id: schema.trackingEvents.id });
        if (added.length) changed = true;
      }
      const target = mapDelhiveryStatus(found.statusType, found.status);
      if (target) {
        const txRt = { ...rt, _db: { db: tx } } as unknown as Runtime;
        await applyCourierProgress(txRt, ctx, tx, {
          orderId: row.orderId,
          fulfillmentId: row.fulfillmentId,
          target,
          notify: row.notify,
          hasScans: found.scans.length > 0,
        });
      }
    }
    const [f] = await tx
      .select({ status: schema.fulfillments.status })
      .from(schema.fulfillments)
      .where(and(eq(schema.fulfillments.tenantId, ctx.tenantId), eq(schema.fulfillments.id, row.fulfillmentId)));
    const status = f?.status ?? "cancelled";
    await tx
      .update(b)
      .set({
        status: status === "cancelled" ? "cancelled" : "booked",
        courierStatus: found?.status ?? row.courierStatus,
        courierStatusType: found?.statusType ?? row.courierStatusType,
        lastSyncedAt: now,
        nextPollAt: nextPoll(status, row.createdAt, now),
        updatedAt: now,
      })
      .where(where);
    return changed;
  });
}

/** The "Refresh tracking" button on an order. */
export async function refreshDelhiveryTracking(rt: Runtime, ctx: TenantContext, orderId: string, deps: SyncDeps = {}) {
  assertPermission(ctx, "orders.write");
  const jobsOf = rt._jobs;
  const jobs = deps.jobs ?? (jobsOf ? { send: (q: string, d: object) => jobsOf.send(q as never, d as never) } : undefined);
  return courierCall(() => syncDelhiveryTracking(rt._db.db, ctx.tenantId, { ...deps, jobs }, { orderId }));
}

/** The worker's sweep. One store's bad token must not stop the others. */
export async function sweepCourierTracking(
  db: Db,
  log: { warn(obj: object, msg: string): void },
  deps: SyncDeps = {},
  tenantId?: string,
): Promise<number> {
  const tenants = tenantId ? [{ id: tenantId }] : await db.select({ id: schema.tenants.id }).from(schema.tenants);
  let updated = 0;
  for (const t of tenants) {
    try {
      updated += (await syncDelhiveryTracking(db, t.id, deps)).updated;
    } catch (err) {
      log.warn({ err, tenant_id: t.id }, "courier tracking sync failed for a store");
    }
  }
  return updated;
}
