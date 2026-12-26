import { bookingsSettingsSchema, BOOKINGS_APP, type BookingsSettings } from "../apps/registry.ts";
import { readActiveApp } from "../apps/service.ts";
import type { Tx } from "./places.ts";

export async function readBookings(tx: Tx, tenantId: string): Promise<{ active: boolean; settings: BookingsSettings }> {
  const app = await readActiveApp(tx as never, tenantId, BOOKINGS_APP);
  const parsed = bookingsSettingsSchema.safeParse(app.settings);
  return { active: app.active, settings: parsed.success ? parsed.data : bookingsSettingsSchema.parse({}) };
}
