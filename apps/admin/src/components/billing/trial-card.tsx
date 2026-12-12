import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button } from "@bs/ui";
import { formatMoney } from "@bs/contracts/money";
import { orpc } from "../../lib/orpc.ts";

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/**
 * A small card above the account block in the sidebar, shown for as long as the store is on its free trial so the owner always knows
 * where they stand: how many days are left, and whether automatic payment is set up. Hidden on the collapsed rail and once the store is
 * on a paid plan (the Plan and billing page takes over from there).
 */
export function TrialCard() {
  const billing = useQuery({ ...orpc.admin.planAndBilling.get.queryOptions(), staleTime: 30_000, retry: false });
  const offer = useQuery({ ...orpc.admin.planAndBilling.introOffer.queryOptions(), staleTime: 60_000, retry: false });
  const data = billing.data;
  if (!data?.plan || data.plan.status !== "trialing") return null;

  const days = data.plan.daysLeftInTrial ?? 0;
  const title = days > 0 ? `${days} ${days === 1 ? "day" : "days"} left in your free trial` : "Your free trial ends today";
  const setUp = data.billing.authorized;
  const intro = data.billing.intro;
  const trialEnd = data.billing.firstChargeAt;

  let text: string;
  let action: { label: string; to: "/start" | "/settings/plan-and-billing" };
  if (setUp) {
    text = intro
      ? `Payment is set up. ${formatMoney(intro.pricePaise, "INR")}/month from ${trialEnd ? shortDate(trialEnd) : "the end of the trial"}, then ${intro.nextPlanName} from ${shortDate(intro.endsAt)}.`
      : `Payment is set up. Your plan starts${trialEnd ? ` on ${shortDate(trialEnd)}` : " when the trial ends"}.`;
    action = { label: "View billing", to: "/settings/plan-and-billing" };
  } else if (offer.data?.available) {
    text = `Pay ${formatMoney(offer.data.pricePaise, "INR")}/month for ${offer.data.months} months on any plan.`;
    action = { label: "See the offer", to: "/start" };
  } else {
    text = "Choose a plan before it ends so your store keeps running.";
    action = { label: "Choose a plan", to: "/settings/plan-and-billing" };
  }

  return (
    <div className="mb-2 space-y-2 rounded-md border border-border-soft bg-muted/40 p-3 group-data-[collapsible=icon]:hidden" role="status" data-testid="trial-card">
      <p className="text-xs font-semibold text-foreground">{title}</p>
      <p className="text-[11px] leading-snug text-muted-foreground">{text}</p>
      <Button size="sm" variant={setUp ? "outline" : "default"} className="w-full" nativeButton={false} render={<Link to={action.to} />}>
        {action.label}
      </Button>
    </div>
  );
}
