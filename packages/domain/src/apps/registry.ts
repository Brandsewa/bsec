import { z } from "zod";

/**
 * First-party app manifests (ADR-043). Apps are our own code, never merchant code (rule 8): this registry decides which
 * settings an app accepts, and the catalog row in `platform_apps` decides who can see it.
 */
export const STATE_PRICING_APP = "state-pricing";

/** "auto": the detected state sets the price. "manual": a pincode popup asks the shopper at first load (owner decision 2026-11-03). */
export const statePricingSettingsSchema = z.object({
  mode: z.enum(["auto", "manual"]).default("auto"),
});
export type StatePricingSettings = z.infer<typeof statePricingSettingsSchema>;

export const DELHIVERY_APP = "delhivery";

/** The API token is not here: it is encrypted in tenant_secrets (ADR-067). */
export const delhiverySettingsSchema = z.object({
  /** Which Delhivery account new actions use. Live creates real parcels and charges. */
  environment: z.enum(["test", "live"]).default("test"),
  /** The test account's registered client name. */
  clientName: z.string().trim().max(100).default(""),
  liveClientName: z.string().trim().max(100).default(""),
  shippingMode: z.enum(["Surface", "Express"]).default("Surface"),
  weightGrams: z.number().int().min(1).max(50_000).default(500),
  lengthCm: z.number().int().min(1).max(200).default(20),
  breadthCm: z.number().int().min(1).max(200).default(15),
  heightCm: z.number().int().min(1).max(200).default(5),
});
export type DelhiverySettings = z.infer<typeof delhiverySettingsSchema>;

export const BOOKINGS_APP = "bookings";

/** How late a shopper may cancel or move a class, and when the reminder goes out (ADR-073). */
export const bookingsSettingsSchema = z.object({
  cancelLimitHours: z.number().int().min(0).max(720).default(24),
  reminderHours: z.number().int().min(1).max(168).default(24),
});
export type BookingsSettings = z.infer<typeof bookingsSettingsSchema>;

export const SUPLIFUL_APP = "supliful";
export const ROASTIFY_APP = "roastify";

/** Supplier apps (ADR-078). The API key is not here: it is encrypted in tenant_secrets. */
export const supplierSettingsSchema = z.object({
  /** "manual": a paid order also waits for a person before it is sent. */
  approval: z.enum(["auto", "manual"]).default("auto"),
  /** Test orders are never charged or shipped. */
  mode: z.enum(["test", "live"]).default("test"),
});

/** Lookbook app (ADR-079): no settings; its content is in the `lookbooks` table. */
export const LOOKBOOK_APP = "lookbook";

export const MARKETPLACE_APP = "marketplace";

/**
 * Apps a store gets only by being named in Super Admin (owner, 2026-12-31): they cannot be opened to every store, and
 * removing a store from the list switches the app off for it.
 */
export const GRANT_ONLY_APPS: ReadonlySet<string> = new Set([MARKETPLACE_APP]);

export interface AppManifest {
  key: string;
  settingsSchema: z.ZodType<Record<string, unknown>>;
  defaultSettings: Record<string, unknown>;
}

export const APP_MANIFESTS: Readonly<Record<string, AppManifest>> = {
  [MARKETPLACE_APP]: {
    key: MARKETPLACE_APP,
    settingsSchema: z.object({}) as unknown as z.ZodType<Record<string, unknown>>,
    defaultSettings: {},
  },
  [LOOKBOOK_APP]: {
    key: LOOKBOOK_APP,
    settingsSchema: z.object({}) as unknown as z.ZodType<Record<string, unknown>>,
    defaultSettings: {},
  },
  [STATE_PRICING_APP]: {
    key: STATE_PRICING_APP,
    settingsSchema: statePricingSettingsSchema as unknown as z.ZodType<Record<string, unknown>>,
    defaultSettings: { mode: "auto" },
  },
  [DELHIVERY_APP]: {
    key: DELHIVERY_APP,
    settingsSchema: delhiverySettingsSchema as unknown as z.ZodType<Record<string, unknown>>,
    defaultSettings: delhiverySettingsSchema.parse({}),
  },
  [BOOKINGS_APP]: {
    key: BOOKINGS_APP,
    settingsSchema: bookingsSettingsSchema as unknown as z.ZodType<Record<string, unknown>>,
    defaultSettings: bookingsSettingsSchema.parse({}),
  },
  [SUPLIFUL_APP]: {
    key: SUPLIFUL_APP,
    settingsSchema: supplierSettingsSchema as unknown as z.ZodType<Record<string, unknown>>,
    defaultSettings: { approval: "auto", mode: "test" },
  },
  [ROASTIFY_APP]: {
    key: ROASTIFY_APP,
    settingsSchema: supplierSettingsSchema as unknown as z.ZodType<Record<string, unknown>>,
    defaultSettings: { approval: "auto", mode: "test" },
  },
};

export function manifestFor(key: string): AppManifest | undefined {
  return APP_MANIFESTS[key];
}
