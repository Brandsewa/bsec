import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { createAdminCustomer, createRuntime, normaliseStorePhones, provisionTenant, type Runtime, type TenantContext } from "../src/index.ts";
import { STORE_PERMISSIONS } from "@bs/auth";

let env: TestDb;
let rtPlatform: Runtime;
let rtWeb: Runtime;
let ctxA: TenantContext;
let ctxB: TenantContext;

async function store(slug: string): Promise<TenantContext> {
  const t = await provisionTenant(rtPlatform, { storeName: slug, slug, owner: { email: `owner@${slug}.test`, name: "Owner" }, planCode: "starter", source: "platform_admin" });
  return { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: slug };
}

/** Old rows as they were saved before numbers carried a country code. */
async function legacyCustomer(ctx: TenantContext, email: string, phone: string): Promise<string> {
  return withTenant(rtWeb._db.db, ctx.tenantId, async (tx) => {
    const [row] = await tx.insert(schema.customers).values({ tenantId: ctx.tenantId, email, name: email, phone }).returning({ id: schema.customers.id });
    return row!.id;
  });
}

const phonesOf = (ctx: TenantContext) =>
  withTenant(rtWeb._db.db, ctx.tenantId, async (tx) =>
    Object.fromEntries((await tx.select({ email: schema.customers.email, phone: schema.customers.phone }).from(schema.customers).where(eq(schema.customers.tenantId, ctx.tenantId))).map((r) => [r.email, r.phone])),
  );

beforeAll(async () => {
  // Its own database: the stores have fixed names and the run is repeatable on a shared server.
  env = await startTestDb({ ownDatabase: true });
  rtPlatform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rtWeb = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  ctxA = await store("phones-a");
  ctxB = await store("phones-b");
  await legacyCustomer(ctxA, "clear@x.test", "9876543210");
  await legacyCustomer(ctxA, "unclear@x.test", "12345");
  await legacyCustomer(ctxA, "done@x.test", "+14155552671");
  // Two legacy spellings of one number: ambiguous, so both stay.
  await legacyCustomer(ctxA, "twice1@x.test", "9123456780");
  await legacyCustomer(ctxA, "twice2@x.test", "919123456780");
  await legacyCustomer(ctxB, "other-store@x.test", "9876543210");
}, 180_000);

afterAll(async () => {
  await rtPlatform?._db.close();
  await rtWeb?._db.close();
  await env?.stop();
});

describe("adding the country code to old phone numbers (ADR-072)", () => {
  it("a dry run counts and writes nothing", async () => {
    const res = await normaliseStorePhones(rtWeb._db.db, { tenantSlug: "phones-a" });
    expect(res.customers).toEqual({ changed: 1, left: 1, conflicts: 2 });
    expect(res.applied).toBe(false);
    expect((await phonesOf(ctxA))["clear@x.test"]).toBe("9876543210");
  });

  it("changes only clear numbers, only in that store, and a second run changes nothing", async () => {
    const first = await normaliseStorePhones(rtWeb._db.db, { tenantSlug: "phones-a", apply: true });
    expect(first.customers).toEqual({ changed: 1, left: 1, conflicts: 2 });
    const after = await phonesOf(ctxA);
    expect(after["clear@x.test"]).toBe("+919876543210");
    expect(after["unclear@x.test"]).toBe("12345");
    expect(after["done@x.test"]).toBe("+14155552671");
    expect([after["twice1@x.test"], after["twice2@x.test"]]).toEqual(["9123456780", "919123456780"]);
    expect((await phonesOf(ctxB))["other-store@x.test"]).toBe("9876543210");

    const again = await normaliseStorePhones(rtWeb._db.db, { tenantSlug: "phones-a", apply: true });
    expect(again.customers.changed).toBe(0);
    const audits = await withTenant(rtWeb._db.db, ctxA.tenantId, (tx) =>
      tx.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.tenantId, ctxA.tenantId), eq(schema.auditLogs.action, "phones.country_code_added"))),
    );
    expect(audits).toHaveLength(1);
  });

  it("still sees an old and a new spelling as the same customer", async () => {
    // store B's number has no country code; adding it again with one is refused as a duplicate
    await expect(createAdminCustomer(rtWeb, ctxB, { name: "Dup", email: "dup@x.test", phone: "+919876543210" })).rejects.toThrow(/Another customer already has this/);
    await expect(createAdminCustomer(rtWeb, ctxA, { name: "Dup", email: "dup@x.test", phone: "9876543210" })).rejects.toThrow(/Another customer already has this/);
  });
});
