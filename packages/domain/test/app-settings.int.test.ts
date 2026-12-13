import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { seedPlatformStaff } from "@bs/db/test-fixtures";
import { createDb, type DbHandle } from "@bs/db";
import { DEFAULT_APP_SETTINGS, createRuntime, getPublicAndroidAppConfig, listMobileApps, saveMobileApp, type Runtime } from "../src/index.ts";

/** Mobile app settings against a real database (ADR-064): who may change them and what the build can read. */

let env: TestDb;
let rt: Runtime;
let webRt: Runtime;
let rw: DbHandle;
let admin: string;
let support: string;

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  webRt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 2 });
  rw = createDb(env.as("app_rw"), { max: 2 });
  admin = (await seedPlatformStaff(rt._db.db, { email: "apps-admin@platform.test", role: "platform_admin" })).userId;
  support = (await seedPlatformStaff(rt._db.db, { email: "apps-support@platform.test", role: "platform_support" })).userId;
  await rt._db.db.execute(sql`DELETE FROM platform_app_settings`);
}, 180_000);

afterAll(async () => {
  await rw?.close?.();
  await webRt?.close();
  await rt?.close();
  await env?.stop();
});

const changed = { ...DEFAULT_APP_SETTINGS, appName: "Bcom Merchant", versionName: "1.1.0", iconUrl: "https://media.example.com/icon.png", releases: [{ version: "1.1.0", date: "2026-12-13", status: "testing" as const, notes: "New icon" }] };

describe("mobile app settings", () => {
  it("serves the built-in defaults to the build until something is saved", async () => {
    expect(await getPublicAndroidAppConfig(webRt)).toMatchObject({ appName: "Store Admin", iconUrl: null });
    expect((await listMobileApps(rt, support)).map((a) => [a.key, a.version])).toEqual([["merchant-android", 0], ["merchant-ios", 0]]);
  });

  it("saves, bumps the version, audits, and gives the build no release notes", async () => {
    expect(await saveMobileApp(rt, admin, { key: "merchant-android", settings: changed })).toEqual({ ok: true, version: 1 });
    expect(await saveMobileApp(rt, admin, { key: "merchant-android", settings: changed })).toEqual({ ok: true, version: 2 });
    const config = await getPublicAndroidAppConfig(webRt);
    expect(config).toMatchObject({ appName: "Bcom Merchant", versionName: "1.1.0", iconUrl: "https://media.example.com/icon.png" });
    expect(config).not.toHaveProperty("releases");
    const audit = await rt._db.db.execute(sql`SELECT count(*)::int AS n FROM platform_audit_logs WHERE action = 'platform_app_settings.update'`);
    expect(Number((audit.rows[0] as { n: number }).n)).toBeGreaterThanOrEqual(2);
  });

  it("refuses support staff, unsafe icon addresses and names too long for a launcher", async () => {
    await expect(saveMobileApp(rt, support, { key: "merchant-android", settings: changed })).rejects.toThrow();
    for (const bad of [{ iconUrl: "http://example.com/i.png" }, { iconUrl: "javascript:alert(1)" }, { appName: "x".repeat(31) }, { versionName: "one" }, { iconBackground: "green" }]) {
      await expect(saveMobileApp(rt, admin, { key: "merchant-android", settings: { ...changed, ...bad } }), JSON.stringify(bad)).rejects.toThrow(/Bad Request/);
    }
  });

  it("cannot be written by the web role", async () => {
    await expect(rw.db.execute(sql`UPDATE platform_app_settings SET version = 99`)).rejects.toThrow();
  });
});
