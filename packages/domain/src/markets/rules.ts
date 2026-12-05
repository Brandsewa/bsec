/**
 * Pure market rules (ADR-040): price derivation, tax arithmetic, country-to-market lookup, market readiness.
 * No database here, so storefront, cart, checkout and the admin preview all use the same functions and cannot disagree.
 */
import { minorUnitExponent } from "@bs/contracts/money";

export const ROUNDING_MODES = ["none", "nearest_whole", "charm_99", "charm_95"] as const;
export type RoundingMode = (typeof ROUNDING_MODES)[number];

export interface DeriveInput {
  baseMinor: number;
  baseCurrency: string;
  targetCurrency: string;
  /** Base currency -> market currency, merchant-entered (decision 3). */
  fxRate: number;
  adjustBps: number;
  rounding: RoundingMode;
}

export function roundHalfUp(x: number): number {
  return Math.round(x + Number.EPSILON * Math.abs(x));
}

/** Round an amount in major units to minor units under a market's rounding rule. */
export function roundToMinor(major: number, currency: string, mode: RoundingMode): number {
  if (!(major > 0)) return 0;
  const exp = minorUnitExponent(currency);
  const f = 10 ** exp;
  switch (mode) {
    case "nearest_whole":
      return Math.max(1, Math.round(major)) * f;
    case "charm_99":
    case "charm_95": {
      if (exp === 0) return Math.max(1, Math.round(major));
      const cents = Math.round(f * (mode === "charm_99" ? 0.99 : 0.95));
      return Math.floor(major) * f + cents;
    }
    default:
      return roundHalfUp(major * f);
  }
}

/** The one price formula: base price x rate x (1 + adjustment), then the market's rounding rule. */
export function derivePrice(i: DeriveInput): number {
  if (i.baseMinor <= 0) return 0;
  const baseMajor = i.baseMinor / 10 ** minorUnitExponent(i.baseCurrency);
  const major = baseMajor * i.fxRate * (1 + i.adjustBps / 10_000);
  return roundToMinor(major, i.targetCurrency, i.rounding);
}

export interface TaxRuleRow {
  country: string;
  region: string; // '*' = whole country
  taxName: string;
  rateBps: number;
  /** Only for products of this tax class; null or absent = every product, and shipping (ADR-056). */
  taxClassId?: string | null | undefined;
  /** On a region row: 'add' stacks on the country-wide rows (default), 'replace' stands instead of them. */
  mode?: "add" | "replace" | undefined;
}

export interface TaxLine {
  name: string;
  rateBps: number;
  amount: number;
}

export type TaxRegime = "market" | "gst" | "none";

/**
 * Which tax a new order is charged (ADR-040): the market's own rows when it collects them, otherwise GST for an Indian
 * merchant's base market, otherwise none. Checkout, admin orders and the cart preview all ask here.
 */
export function taxRegime(m: { taxCollect: boolean; isBase: boolean; merchantCountry: string; gstStatus?: string | null | undefined }): TaxRegime {
  // An Indian seller who is not registered, or is under the composition scheme, charges no tax anywhere (ADR-057).
  if (m.merchantCountry.toUpperCase() === "IN" && (m.gstStatus === "unregistered" || m.gstStatus === "composition")) return "none";
  if (m.taxCollect) return "market";
  return m.isBase && m.merchantCountry.toUpperCase() === "IN" ? "gst" : "none";
}

export interface TaxInput {
  /** Taxable goods per line, after discounts, in minor units. */
  lineAmounts: readonly number[];
  shippingAmount: number;
  taxShippingToo: boolean;
  /** true when listed prices already include tax (the tax is carved out, the total does not change). */
  pricesIncludeTax: boolean;
  country: string;
  region: string | null | undefined;
  rules: readonly TaxRuleRow[];
  /** The tax class of each entry of lineAmounts; omitted when no rule is class specific. */
  lineClassIds?: ReadonlyArray<string | null> | undefined;
}

export interface TaxResult {
  lines: TaxLine[];
  /** Tax added on top of the goods and shipping (0 when prices include tax). */
  addedTotal: number;
  /** Total tax contained in the order, whether added or already inside the prices. */
  containedTotal: number;
  /** The same tax split by where it came from, for the order snapshot (one entry per lineAmounts entry). */
  lineTaxes: TaxLine[][];
  shippingTaxes: TaxLine[];
}

/**
 * The rows that tax one thing sent to one place. At each level (country-wide, region) rows naming the product's class
 * beat rows for every class. A region row marked 'replace' stands instead of the country-wide ones.
 */
export function matchTaxRules(rules: readonly TaxRuleRow[], country: string, region: string | null | undefined, taxClassId?: string | null): TaxRuleRow[] {
  const c = country.toUpperCase();
  const r = (region ?? "").trim().toUpperCase();
  const here = rules.filter((rule) => rule.country.toUpperCase() === c && (rule.region === "*" || rule.region.toUpperCase() === r));
  const pick = (level: TaxRuleRow[]) => {
    const own = taxClassId ? level.filter((rule) => rule.taxClassId === taxClassId) : [];
    return own.length > 0 ? own : level.filter((rule) => !rule.taxClassId);
  };
  const wide = pick(here.filter((rule) => rule.region === "*"));
  const local = pick(here.filter((rule) => rule.region !== "*"));
  return local.some((rule) => rule.mode === "replace") ? local : [...wide, ...local];
}

/**
 * Generic merchant-entered tax: every matching row is applied, per line in minor units, half-up, then summed.
 * Exclusive: tax = amount x rate. Inclusive: tax = amount - amount / (1 + rate), so the total is unchanged.
 */
export function computeTax(input: TaxInput): TaxResult {
  const taxOn = (base: number, rateBps: number) =>
    base <= 0 ? 0 : input.pricesIncludeTax ? roundHalfUp(base - base / (1 + rateBps / 10_000)) : roundHalfUp((base * rateBps) / 10_000);
  const totals = new Map<string, TaxLine>();
  const apply = (base: number, taxClassId: string | null): TaxLine[] =>
    matchTaxRules(input.rules, input.country, input.region, taxClassId).map((rule) => {
      const amount = taxOn(base, rule.rateBps);
      const key = `${rule.taxName}|${rule.rateBps}`;
      const total = totals.get(key) ?? { name: rule.taxName, rateBps: rule.rateBps, amount: 0 };
      total.amount += amount;
      totals.set(key, total);
      return { name: rule.taxName, rateBps: rule.rateBps, amount };
    });
  const lineTaxes = input.lineAmounts.map((base, i) => apply(base, input.lineClassIds?.[i] ?? null));
  const shippingTaxes = input.taxShippingToo ? apply(input.shippingAmount, null) : [];
  const lines = [...totals.values()];
  const containedTotal = lines.reduce((s, l) => s + l.amount, 0);
  return { lines, addedTotal: input.pricesIncludeTax ? 0 : containedTotal, containedTotal, lineTaxes, shippingTaxes };
}

export interface MarketCountryRow {
  marketId: string;
  country: string;
}

/** Which market covers a country. Unknown country (or none) -> the base market. */
export function marketIdForCountry(rows: readonly MarketCountryRow[], country: string | null | undefined, baseMarketId: string): string {
  if (!country) return baseMarketId;
  const c = country.toUpperCase();
  return rows.find((r) => r.country === c)?.marketId ?? baseMarketId;
}

export interface ReadinessInput {
  isBase: boolean;
  currency: string;
  baseCurrency: string;
  fxRate: number | null;
  countryCount: number;
  paymentMethodCount: number;
  shippingRateCount: number;
  policyFilled: boolean;
  taxChoiceAcknowledged: boolean;
}

export interface ReadinessItem {
  key: "currency_rate" | "countries" | "gateway" | "shipping" | "policy" | "tax_acknowledgement";
  ok: boolean;
  message: string;
}

/** What a non-base market needs before it can go active (plan section 6.1 / 7). The base market is always ready. */
export function marketReadiness(i: ReadinessInput): { ready: boolean; items: ReadinessItem[] } {
  const items: ReadinessItem[] = [
    {
      key: "currency_rate",
      ok: i.isBase || i.currency === i.baseCurrency || (i.fxRate !== null && i.fxRate > 0),
      message: "Set the exchange rate from your store currency",
    },
    { key: "countries", ok: i.countryCount > 0, message: "Add at least one country" },
    { key: "gateway", ok: i.isBase || i.paymentMethodCount > 0, message: "Offer at least one payment method" },
    { key: "shipping", ok: i.isBase || i.shippingRateCount > 0, message: "Add a shipping rate for this market" },
    { key: "policy", ok: i.isBase || i.policyFilled, message: "Write your returns and cancellation policy" },
    {
      key: "tax_acknowledgement",
      ok: i.isBase || i.taxChoiceAcknowledged,
      message: "Confirm you are responsible for tax rates and policies",
    },
  ];
  return { ready: items.every((x) => x.ok), items };
}

/** Plan limit for extra markets (decision 12): the base market does not count. */
export function canAddMarket(extraMarketCount: number, maxExtraMarkets: number): boolean {
  return extraMarketCount < maxExtraMarkets;
}

/** Handle for a market URL prefix and name: "United States" -> "united-states". */
export function slugifyHandle(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "market"
  );
}

/** Reserved first path segments a market prefix may never take (storefront routes). */
export const RESERVED_PREFIXES = new Set([
  "api", "admin", "account", "cart", "checkout", "products", "collections", "categories", "search", "blog", "orders", "o",
  "pages", "policies", "about", "contact", "address", "cod", "media", "preview", "signup", "pricing", "privacy", "_next",
]);

export function isValidPathPrefix(prefix: string): boolean {
  const m = /^\/([a-z0-9-]{1,40})$/.exec(prefix);
  return !!m && !RESERVED_PREFIXES.has(m[1] ?? "");
}
