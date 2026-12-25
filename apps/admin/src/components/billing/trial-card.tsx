import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button } from "@bs/ui";
import { formatMoney } from "@bs/contracts/money";
import { orpc } from "../../lib/orpc.ts";
import { freePromotion, promotionName } from "./promotion-text.ts";

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/**
 * A small card above the account block in the sidebar, shown for as long as the store is on its free trial so the owner always knows
 * where they stand: how many days are left, and whether automatic payment is set up. Hidden on the collapsed rail and once the store is
 * on a paid plan (the Plan and billing page takes over from there).
 */
export function TrialCard() {
  const billing = useQuery({ ...orpc.admin.planAndBilling.get.queryOptions(), staleTime: 30_000, retry: false });
  const data = billing.data;
  if (!data?.plan || data.plan.status !== "trialing") return null;

  const days = data.plan.daysLeftInTrial ?? 0;
  const promo = freePromotion(data.billing.promotion);
  const left = `${days} ${days === 1 ? "day" : "days"} left`;
  const title = promo
    ? days > 0
      ? `${promotionName(promo)}: ${left}`
      : "Your free period ends today"
    : days > 0
      ? `${left} in your free trial`
      : "Your free trial ends today";
  const setUp = data.billing.authorized;
  const intro = data.billing.intro;
  const trialEnd = data.billing.firstChargeAt;

  let text: string;
  let action: { label: string; to: "/choose-plan" | "/settings/plan-and-billing" };
  if (setUp) {
    text = intro
      ? `Payment is set up. ${formatMoney(intro.pricePaise, "INR")}/month from ${trialEnd ? shortDate(trialEnd) : "the end of the trial"}, then ${intro.nextPlanName} from ${shortDate(intro.endsAt)}.`
      : `Payment is set up. Your plan starts${trialEnd ? ` on ${shortDate(trialEnd)}` : promo ? " when the free period ends" : " when the trial ends"}.`;
    action = { label: "View billing", to: "/settings/plan-and-billing" };
  } else {
    text = promo?.endsAt ? `Promotion active: free until ${shortDate(promo.endsAt)}. Choose a plan before then so your store keeps running.` : "Choose a plan before it ends so your store keeps running.";
    action = { label: "Choose a plan", to: "/choose-plan" };
  }

  return (
    <div className="mb-2 space-y-2 rounded-(--radius-card) border border-border-soft bg-popover p-3 group-data-[collapsible=icon]:hidden" role="status" data-testid="trial-card">
      <p className="text-xs font-semibold text-foreground">{title}</p>
      <p className="text-[11px] leading-snug text-muted-foreground">{text}</p>
      <Button size="sm" variant={setUp ? "outline" : "default"} className="w-full" nativeButton={false} render={<Link to={action.to} />}>
        {action.label}
      </Button>
    </div>
  );
}
