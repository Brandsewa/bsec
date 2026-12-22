import type { PlanAndBillingView } from "@bs/contracts";

export type ActivePromotion = NonNullable<PlanAndBillingView["billing"]["promotion"]>;

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const months = (n: number) => `${n} month${n === 1 ? "" : "s"}`;

/** A promotion that means nothing is charged for a while (or ever), as opposed to a discount on the first payment. */
export const isFreePromotion = (p: ActivePromotion): boolean => p.kind !== "percent_off" || p.percentOff === 100;
/** The promotion if it is a free one, else null. */
export const freePromotion = (p: ActivePromotion | null): ActivePromotion | null => (p && isFreePromotion(p) ? p : null);

/** "3 months free", "Free for life", "20% off". */
export function promotionName(p: ActivePromotion): string {
  if (p.kind === "lifetime_free") return "Free for life";
  if (p.kind === "free_months") return `${months(p.durationMonths)} free`;
  return `${p.percentOff}% off`;
}

/** One sentence for the billing page. A discount is charged on the first payment only, so that is what it says. */
export function promotionLine(p: ActivePromotion): string {
  const code = p.code ? `Code ${p.code}: ` : "";
  if (p.kind === "lifetime_free") return `${code}your store is free for life, on any plan. Nothing is ever charged.`;
  if (isFreePromotion(p)) return `${code}${promotionName(p)}${p.endsAt ? `, until ${day(p.endsAt)}` : ""}.`;
  return `${code}${p.percentOff}% off your first payment${p.endsAt ? ` (available until ${day(p.endsAt)})` : ""}.`;
}
