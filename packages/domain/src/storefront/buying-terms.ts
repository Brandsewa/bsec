/**
 * How to buy from a store, in plain sentences for `/llms.txt`: payment, delivery and returns, from the store's own settings
 * (the same ones checkout and the product page's structured data use). Nothing is said about what is not configured.
 */
import { eq } from "drizzle-orm";
import { schema, withTenant } from "@bs/db";
import { formatMoney } from "@bs/contracts/money";
import type { Runtime } from "../runtime.ts";
import { getStorefrontPaymentOptions } from "../admin/payments-settings.ts";
import { getStorefrontReturnPolicy, getStorefrontShippingRules, type StorefrontReturnPolicy, type StorefrontShippingRate, type StorefrontShippingRules } from "./seo-offers.ts";

export interface BuyingTermsInput {
  currency: string;
  payment?: { cod: boolean; codFeePaise: number; online: boolean } | undefined;
  shipping?: StorefrontShippingRules | undefined;
  returns?: StorefrontReturnPolicy | undefined;
}

/** One rate as a sentence, following the rules checkout applies (orders/shipping-rates.ts). */
function rateLine(rate: StorefrontShippingRate, currency: string): string {
  const money = (minor: number) => formatMoney(minor, currency);
  const free = rate.thresholdPaise != null ? `free on orders of ${money(rate.thresholdPaise)} or more` : null;
  const onlyWhenFree = rate.rateType === "free_above_threshold" && rate.pricePaise === 0 && free;
  const price = onlyWhenFree ? free : rate.pricePaise === 0 ? "free" : [money(rate.pricePaise), free].filter(Boolean).join(", ");
  const range = (min: number | null, max: number | null, show: (n: number) => string) =>
    min != null && max != null ? `from ${show(min)} to ${show(max)}` : min != null ? `from ${show(min)}` : max != null ? `up to ${show(max)}` : null;
  const orders = range(rate.minSubtotalPaise, rate.maxSubtotalPaise, money);
  const weight = range(rate.minWeightGrams, rate.maxWeightGrams, (g) => `${g} g`);
  const days = rate.minDays && rate.maxDays ? `, ${rate.minDays} to ${rate.maxDays} business days` : "";
  return `Delivery (${rate.name}): ${price}${orders ? `, for orders ${orders}` : ""}${weight ? `, for parcels ${weight}` : ""}${days}`;
}

export function buildBuyingTerms(input: BuyingTermsInput): string[] {
  const lines: string[] = [];
  const pay = input.payment;
  if (pay) {
    const ways = [
      pay.online ? "online payment" : null,
      pay.cod ? `cash on delivery${pay.codFeePaise > 0 ? ` (fee ${formatMoney(pay.codFeePaise, input.currency)})` : ""}` : null,
    ].filter(Boolean);
    if (ways.length > 0) lines.push(`Payment options: ${ways.join(" and ")}`);
  }
  if (input.shipping && input.shipping.countries.length > 0 && input.shipping.rates.length > 0) {
    lines.push(`Delivers to: ${input.shipping.countries.join(", ")}`);
    for (const rate of input.shipping.rates.slice(0, 8)) lines.push(rateLine(rate, input.currency));
  }
  if (input.returns) {
    lines.push(input.returns.acceptReturns ? `Returns: accepted within ${input.returns.returnWindowDays} days` : "Returns: not accepted");
  }
  return lines;
}

export async function getStorefrontBuyingTerms(rt: Runtime, tenantId: string): Promise<string[]> {
  const [store] = await withTenant(rt._db.db, tenantId, (tx) => tx.select({ currency: schema.storeSettings.currency }).from(schema.storeSettings).where(eq(schema.storeSettings.tenantId, tenantId)).limit(1));
  const [payment, shipping, returns] = await Promise.all([
    getStorefrontPaymentOptions(rt, tenantId)
      .then((p) => ({ cod: p.cod.enabled, codFeePaise: p.cod.feePaise, online: p.online.available }))
      .catch(() => undefined),
    getStorefrontShippingRules(rt, tenantId).catch(() => undefined),
    getStorefrontReturnPolicy(rt, tenantId).catch(() => undefined),
  ]);
  return buildBuyingTerms({ currency: store?.currency ?? "INR", payment, shipping, returns });
}
