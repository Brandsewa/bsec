import { and, eq } from "drizzle-orm";
import { schema, withTenant, type Db } from "@bs/db";
import type { Runtime } from "../runtime.ts";
import { assertAnyPermission, assertPermission, type TenantContext } from "../context.ts";
import { regionsFor } from "../markets/addresses.ts";
import { loadCheckoutMarket } from "../markets/lookup.ts";
import { computeTax, taxRegime } from "../markets/rules.ts";
import { resolveTaxClass } from "./tax-settings.ts";

/** Countries with a fixed list of states or provinces for rate rows and registrations. */
const WITH_REGIONS = ["US", "CA"];

export async function getTaxPlaces(rt: Runtime, ctx: TenantContext) {
  assertAnyPermission(ctx, ["taxes.read", "settings.read"]);
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const [tenant] = await tx.select({ country: schema.tenants.country }).from(schema.tenants).where(eq(schema.tenants.id, ctx.tenantId)).limit(1);
    const rows = await tx.select().from(schema.taxRegistrations).where(eq(schema.taxRegistrations.tenantId, ctx.tenantId));
    return {
      merchantCountry: (tenant?.country ?? "IN").toUpperCase(),
      regions: Object.fromEntries(WITH_REGIONS.map((c) => [c, [...regionsFor(c)].map((r) => ({ code: r.code, name: r.name }))])),
      registrations: rows.map((r) => ({ country: r.country, region: r.region, number: r.number })).sort((a, b) => `${a.country}${a.region}`.localeCompare(`${b.country}${b.region}`)),
    };
  });
}

/** Replaces one country's registration numbers. They are printed on invoices for orders delivered there. */
export async function setTaxRegistrations(rt: Runtime, ctx: TenantContext, input: { country: string; rows: Array<{ region: string; number: string }> }): Promise<{ ok: true }> {
  assertPermission(ctx, "taxes.manage");
  const country = input.country.toUpperCase();
  const known = regionsFor(country);
  const rows = input.rows.map((r) => ({ region: r.region.trim().toUpperCase() || "*", number: r.number.trim() }));
  for (const r of rows) {
    if (!r.number) throw new Error("Bad Request: Every registration needs a number");
    if (r.region !== "*" && known.length > 0 && !known.some((k) => k.code === r.region)) throw new Error(`Bad Request: ${r.region} is not a state or province of ${country}`);
  }
  if (new Set(rows.map((r) => r.region)).size !== rows.length) throw new Error("Bad Request: Enter one registration per state or province");
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const here = and(eq(schema.taxRegistrations.tenantId, ctx.tenantId), eq(schema.taxRegistrations.country, country));
    const before = await tx.select().from(schema.taxRegistrations).where(here);
    await tx.delete(schema.taxRegistrations).where(here);
    if (rows.length > 0) await tx.insert(schema.taxRegistrations).values(rows.map((r) => ({ tenantId: ctx.tenantId, country, ...r })));
    await tx.insert(schema.auditLogs).values({
      tenantId: ctx.tenantId,
      actorType: ctx.actor.type === "staff" ? "staff" : "system",
      actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
      action: "taxes.registrations_update",
      targetType: "tax_registration",
      targetId: country,
      diff: { before: before.map((r) => ({ region: r.region, number: r.number })), after: rows },
    });
    return { ok: true as const };
  });
}

/** What a product of this class, delivered to this place, would be taxed. Reads the same settings as checkout. */
export async function testTaxPlace(rt: Runtime, ctx: TenantContext, input: { country: string; region: string; taxClassId: string; amount: number }) {
  assertAnyPermission(ctx, ["taxes.read", "settings.read"]);
  const country = input.country.toUpperCase();
  return withTenant(rt._db.db, ctx.tenantId, async (tx) => {
    const markets = await tx.select().from(schema.markets).where(eq(schema.markets.tenantId, ctx.tenantId));
    const countries = await tx.select().from(schema.marketCountries).where(eq(schema.marketCountries.tenantId, ctx.tenantId));
    // The market that holds the country, even before it is live, so rates can be checked while setting them up.
    const market = markets.find((m) => countries.some((c) => c.marketId === m.id && c.country === country));
    if (!market) return { source: "none" as const, marketName: "", live: false, currency: "USD", included: false, lines: [], tax: 0 };
    const mkt = await loadCheckoutMarket(tx as unknown as Db, ctx.tenantId, market.id, { allowNotLive: true });
    const regime = taxRegime(mkt);
    const head = { source: regime, marketName: mkt.name, live: market.isBase || market.status === "active", currency: mkt.currency };
    const cls = await resolveTaxClass(tx, ctx.tenantId, input.taxClassId);
    if (regime === "market") {
      const result = computeTax({ lineAmounts: [input.amount], lineClassIds: [cls.id], shippingAmount: 0, taxShippingToo: false, pricesIncludeTax: mkt.pricesIncludeTax, country, region: input.region, rules: mkt.taxRules });
      return { ...head, included: mkt.pricesIncludeTax, lines: result.lines, tax: result.containedTotal };
    }
    if (regime === "gst") {
      const [settings] = await tx.select({ checkout: schema.storeSettings.checkout }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, ctx.tenantId)).limit(1);
      const config = ((settings?.checkout ?? {}) as { tax?: { taxCollection?: unknown; pricesIncludeTax?: unknown } }).tax;
      const included = config?.pricesIncludeTax !== false;
      const rateBps = config?.taxCollection === false ? 0 : cls.rateBps;
      const tax = included ? input.amount - Math.round((input.amount * 10_000) / (10_000 + rateBps)) : Math.round((input.amount * rateBps) / 10_000);
      return { ...head, included, lines: rateBps > 0 ? [{ name: "GST", rateBps, amount: tax }] : [], tax };
    }
    return { ...head, included: true, lines: [], tax: 0 };
  });
}
