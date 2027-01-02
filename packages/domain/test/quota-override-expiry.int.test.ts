/**
 * A per-store limit with an end date must stop applying after it (docs/ISSUE-LOG.md F64): the rate limiter and the
 * AI limits used to read the override without looking at `expires_at`, so a temporary throttle stayed for good.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { createRuntime, provisionTenant, type Runtime } from "../src/index.ts";
import { resolveAiQuota } from "../src/ai/limits.ts";
import { resolveTenantQuota } from "../src/system/rate-limit.ts";

let env: TestDb;
let rt: Runtime;
let rtPlatform: Runtime;
let tenantId: string;

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  rtPlatform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  ({ tenantId } = await provisionTenant(rtPlatform, {
    storeName: "Expiry Test Store",
    slug: "expiry-test-store",
    owner: { email: "owner@expiry.test", name: "Owner" },
    planCode: "starter",
    source: "platform_admin",
  }));
});

afterAll(async () => {
  await env?.stop();
});

async function override(key: string, value: number, ends: "past" | "future" | "never") {
  const expiresAt = ends === "never" ? sql`NULL` : ends === "past" ? sql`now() - interval '1 minute'` : sql`now() + interval '1 hour'`;
  await rtPlatform._db.db.execute(sql`
    INSERT INTO tenant_quota_overrides (tenant_id, quota_key, value, expires_at) VALUES (${tenantId}, ${key}, ${value}, ${expiresAt})
    ON CONFLICT (tenant_id, quota_key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at`);
}

describe.each([
  ["rate limit", "uncached_storefront_rpm" as const, resolveTenantQuota],
  ["AI limit", "ai_calls_min_store" as const, resolveAiQuota],
])("%s override end date", (_name, key, resolve) => {
  it("applies until the end date and not after it", async () => {
    const usual = await resolve(rt._db.db, tenantId, key);
    const throttle = usual + 7;

    await override(key, throttle, "never");
    expect(await resolve(rt._db.db, tenantId, key)).toBe(throttle);
    await override(key, throttle, "future");
    expect(await resolve(rt._db.db, tenantId, key)).toBe(throttle);
    await override(key, throttle, "past");
    expect(await resolve(rt._db.db, tenantId, key)).toBe(usual);
  });
});
