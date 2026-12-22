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

export interface AppManifest {
  key: string;
  settingsSchema: z.ZodType<Record<string, unknown>>;
  defaultSettings: Record<string, unknown>;
}

export const APP_MANIFESTS: Readonly<Record<string, AppManifest>> = {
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
};

export function manifestFor(key: string): AppManifest | undefined {
  return APP_MANIFESTS[key];
}
