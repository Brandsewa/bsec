import { eq, sql } from "drizzle-orm";
import { schema } from "@bs/db";
import { APP_KEYS, AppSettings, type AppKey, type PublicAppConfig } from "@bs/contracts";
import type { Runtime } from "../runtime.ts";
import { assertPlatformStaff, assertRoleAtLeast, writePlatformAudit, type AuditMeta } from "../platform-services.ts";

/**
 * The platform's own mobile apps (ADR-064). These settings are read by the app BUILD, not by installed apps: a changed name
 * or icon reaches a phone only when a new build is installed.
 */

const APPS: Record<AppKey, { platform: "android" | "ios"; packageName: string }> = {
  "merchant-android": { platform: "android", packageName: "si.bcom.admin" },
  "merchant-ios": { platform: "ios", packageName: "si.bcom.admin" },
};

/** What a build gets before anything is saved. Matches the files committed under apps/mobile. */
export const DEFAULT_APP_SETTINGS: AppSettings = {
  appName: "Store Admin",
  versionName: "1.0.0",
  iconUrl: null,
  iconStyle: "logo",
  iconBackground: "#12734a",
  splashBackground: "#12734a",
  releases: [],
};

function read(value: unknown): AppSettings {
  const parsed = AppSettings.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_APP_SETTINGS;
}

export async function listMobileApps(rt: Runtime, platformStaffUserId: string) {
  await assertPlatformStaff(rt, platformStaffUserId);
  const rows = await rt._db.db
    .select({
      id: schema.platformAppSettings.id,
      settings: schema.platformAppSettings.settings,
      version: schema.platformAppSettings.version,
      updatedAt: schema.platformAppSettings.updatedAt,
      updatedByEmail: schema.users.email,
    })
    .from(schema.platformAppSettings)
    .leftJoin(schema.users, eq(schema.users.id, schema.platformAppSettings.updatedBy));
  return APP_KEYS.map((key) => {
    const row = rows.find((r) => r.id === key);
    return {
      key,
      ...APPS[key],
      settings: row ? read(row.settings) : DEFAULT_APP_SETTINGS,
      version: row?.version ?? 0,
      updatedAt: row?.updatedAt.toISOString() ?? null,
      updatedByEmail: row?.updatedByEmail ?? null,
    };
  });
}

/** platform_admin and above, audited. Invalid input is refused whole. */
export async function saveMobileApp(rt: Runtime, platformStaffUserId: string, input: { key: AppKey; settings: unknown }, meta?: AuditMeta): Promise<{ ok: true; version: number }> {
  const staff = await assertPlatformStaff(rt, platformStaffUserId);
  assertRoleAtLeast(staff.role, "platform_admin", "change app settings");
  if (!APPS[input.key]) throw new Error("Bad Request: unknown app");
  const parsed = AppSettings.safeParse(input.settings);
  if (!parsed.success) throw new Error(`Bad Request: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  const settings = parsed.data;

  return await rt._db.db.transaction(async (tx) => {
    const t = schema.platformAppSettings;
    const [saved] = await tx
      .insert(t)
      .values({ id: input.key, settings, version: 1, updatedBy: platformStaffUserId })
      .onConflictDoUpdate({ target: t.id, set: { settings, version: sql`${t.version} + 1`, updatedBy: platformStaffUserId, updatedAt: sql`now()` } })
      .returning({ version: t.version });
    const version = saved?.version ?? 1;
    await writePlatformAudit(tx, platformStaffUserId, "platform_app_settings.update", "platform_app_settings", input.key, null, { version, appName: settings.appName, versionName: settings.versionName }, meta);
    return { ok: true as const, version };
  });
}

/** Unauthenticated read for the Android build. Only what goes into the app itself: no release notes, no staff data. */
export async function getPublicAndroidAppConfig(rt: Runtime): Promise<PublicAppConfig> {
  const t = schema.platformAppSettings;
  const [row] = await rt._db.db.select({ settings: t.settings }).from(t).where(eq(t.id, "merchant-android")).limit(1);
  const s = row ? read(row.settings) : DEFAULT_APP_SETTINGS;
  return { appName: s.appName, versionName: s.versionName, iconUrl: s.iconUrl, iconStyle: s.iconStyle, iconBackground: s.iconBackground, splashBackground: s.splashBackground };
}
