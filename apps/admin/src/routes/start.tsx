import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { Button, PageSkeleton, cn, toast } from "@bs/ui";
import { formatMoney } from "@bs/contracts/money";
import { orpc } from "../lib/orpc.ts";
import { errorMessage } from "../lib/errors.ts";
import { fetchMe } from "../lib/auth.ts";
import { setActiveStoreId } from "../lib/session.ts";
import { openRazorpaySubscriptionCheckout } from "../lib/razorpay-subscription-checkout.ts";

/**
 * The step after a new store is created (docs/SIGNUP-FLOW-PLAN.md): the introductory offer, then the dashboard. Paying is optional:
 * "Skip for now" keeps the free trial, and the dashboard nudges later. The offer is two Razorpay subscriptions, both authorised
 * here one after the other: the flat intro price for the first months, then the chosen plan (which starts by itself).
 * Nothing Razorpay's window reports is trusted: the store changes only when its signed webhook arrives.
 */
export const Route = createFileRoute("/start")({
  validateSearch: (s: Record<string, unknown>): { store?: string } => ({ ...(typeof s.store === "string" ? { store: s.store } : {}) }),
  pendingComponent: () => <PageSkeleton />,
  beforeLoad: async ({ context, search }) => {
    const me = await context.queryClient.fetchQuery({ queryKey: ["me"], queryFn: fetchMe, staleTime: 0 });
    if (!me) throw redirect({ to: "/login" });
    const store = me.stores.find((s) => s.slug === search.store || s.tenantId === search.store) ?? me.stores[0] ?? null;
    if (store && !me.support) setActiveStoreId(store.tenantId);
    return { me, store };
  },
  component: StartPage,
});

type Phase = "choose" | "first" | "second" | "done";
type Checkout = { keyId: string; subscriptionId: string };

/** Razorpay charges this small amount to verify a card or UPI mandate when a subscription is approved, and refunds it. */
const CHECK_CHARGE = "₹5";

const day = (iso: string | Date) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function StartPage() {
  const navigate = useNavigate();
  const { me, store } = Route.useRouteContext();
  const offerQuery = useQuery(orpc.admin.planAndBilling.introOffer.queryOptions());
  const plansQuery = useQuery(orpc.admin.planAndBilling.availablePlans.queryOptions());
  const queryClient = useQueryClient();
  const subscribe = useMutation(orpc.admin.planAndBilling.subscribe.mutationOptions());
  const [planCode, setPlanCode] = useState("");
  const [phase, setPhase] = useState<Phase>("choose");
  const [second, setSecond] = useState<Checkout | null>(null);
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());

  const offer = offerQuery.data;
  const plans = plansQuery.data ?? [];
  const chosen = plans.find((p) => p.code === planCode) ?? plans.find((p) => p.isCurrent) ?? plans[0];

  // No offer for this store (off, not India, or it already paid): straight to the dashboard.
  useEffect(() => {
    if (offer && !offer.available) void navigate({ to: "/", replace: true });
  }, [offer, navigate]);

  // Paid or skipped: the dashboard. After a payment the webhook confirms it a few seconds later.
  useEffect(() => {
    if (phase !== "done") return;
    void queryClient.invalidateQueries({ queryKey: orpc.admin.planAndBilling.get.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.admin.planAndBilling.introOffer.key() });
    const t = window.setTimeout(() => void navigate({ to: "/", replace: true }), 2500);
    return () => window.clearTimeout(t);
  }, [phase, navigate, queryClient]);

  if (offerQuery.isLoading || plansQuery.isLoading || !offer || !chosen) return <PageSkeleton />;

  const firstCharge = offer.firstChargeAt ? new Date(offer.firstChargeAt) : new Date(now);
  const planStarts = new Date(firstCharge);
  planStarts.setMonth(planStarts.getMonth() + offer.months);
  const trialDays = offer.firstChargeAt ? Math.max(1, Math.ceil((firstCharge.getTime() - now) / 86_400_000)) : 0;
  const intro = formatMoney(offer.pricePaise, "INR");
  const planPrice = (paise: number) => `${formatMoney(paise, "INR")}/month`;

  async function authorise(which: 1 | 2, co: Checkout): Promise<boolean> {
    setPhase(which === 1 ? "first" : "second");
    try {
      const outcome = await openRazorpaySubscriptionCheckout({ ...co, email: me.user.email, name: me.user.name });
      if (outcome.status === "authorized") return true;
      if (outcome.status === "failed") toast.error(outcome.message);
      return false;
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : errorMessage(e));
      return false;
    }
  }

  async function subscribeNow() {
    if (!chosen) return;
    setBusy(true);
    try {
      const res = await subscribe.mutateAsync({ planCode: chosen.code, interval: "monthly", intro: true });
      if (!res.razorpayCheckout || !res.followUpCheckout) {
        toast.error("The payment window could not be prepared. Try again, or skip for now.");
        return;
      }
      setSecond(res.followUpCheckout);
      if (!(await authorise(1, res.razorpayCheckout))) {
        setPhase("choose");
        return;
      }
      if (await authorise(2, res.followUpCheckout)) setPhase("done");
    } catch (e) {
      toast.error(errorMessage(e));
      setPhase("choose");
    } finally {
      setBusy(false);
    }
  }

  async function finishSecond() {
    if (!second) return;
    setBusy(true);
    if (await authorise(2, second)) setPhase("done");
    setBusy(false);
  }

  const secondPending = phase === "second" && !busy;

  return (
    <div className="grid min-h-svh grid-cols-1 bg-background lg:grid-cols-[2fr_3fr]">
      <aside className="flex flex-col justify-between gap-10 bg-foreground p-8 text-background lg:p-12" aria-label="What happens next">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.14em] opacity-60">{store?.name ?? "Your store"}</p>
          <h1 className="mt-3 text-3xl font-semibold leading-tight lg:text-4xl">
            {trialDays > 0 ? `${trialDays} days free,` : "Start free,"} then {intro} a month.
          </h1>
        </div>
        <ol className="space-y-5 text-sm">
          <li className="flex gap-4"><span className="w-20 shrink-0 opacity-60">Today</span><span>{trialDays > 0 ? `${trialDays} days free. Only a refundable ${CHECK_CHARGE} check per approval.` : "Your store is ready."}</span></li>
          <li className="flex gap-4"><span className="w-20 shrink-0 opacity-60">{day(firstCharge)}</span><span><strong>{intro}/month</strong> for {offer.months} months, on any plan</span></li>
          <li className="flex gap-4"><span className="w-20 shrink-0 opacity-60">{day(planStarts)}</span><span>{chosen.name} plan at {planPrice(chosen.priceMonthlyPaise)}</span></li>
          <li className="flex gap-4"><span className="w-20 shrink-0 opacity-60">Always</span><span>Cancel anytime from Settings</span></li>
        </ol>
      </aside>

      <main className="relative flex items-center justify-center p-6 lg:p-12">
        <Button variant="outline" size="lg" className="absolute right-4 top-4" disabled={busy} onClick={() => void navigate({ to: "/", replace: true })}>
          Skip for now
        </Button>

        <div className="w-full max-w-md space-y-6">
          {phase === "done" ? (
            <div role="status" className="space-y-2">
              <p className="flex items-center gap-2 text-lg font-semibold text-foreground"><CheckCircle2 className="h-6 w-6 text-emerald-500" /> You are all set</p>
              <p className="text-sm text-muted-foreground">Both payment steps are done. Opening your dashboard…</p>
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <h2 className="text-2xl font-semibold text-foreground">Start for free, stay for {intro}</h2>
                <p className="text-sm text-muted-foreground">
                  Pick the plan you will move to after {offer.months} months. The {intro} price is the same for every plan.
                </p>
              </div>

              <fieldset className="space-y-2" disabled={busy || phase !== "choose"}>
                <legend className="sr-only">Plan after the intro months</legend>
                {plans.map((p) => (
                  <label
                    key={p.code}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors",
                      chosen.code === p.code ? "border-foreground bg-muted/40" : "border-border hover:bg-muted/20",
                    )}
                  >
                    <input type="radio" name="plan" className="h-4 w-4 accent-foreground" checked={chosen.code === p.code} onChange={() => setPlanCode(p.code)} />
                    <span className="flex-1">
                      <span className="block text-sm font-medium text-foreground">{p.name}</span>
                      {p.tagline ? <span className="block text-xs text-muted-foreground">{p.tagline}</span> : null}
                    </span>
                    <span className="text-right text-xs text-muted-foreground">then<br /><span className="text-sm font-medium text-foreground">{planPrice(p.priceMonthlyPaise)}</span></span>
                  </label>
                ))}
              </fieldset>

              {secondPending ? (
                <div role="status" className="space-y-3 rounded-xl border border-border bg-muted/30 p-4 text-sm">
                  <p className="font-medium text-foreground">Step 1 of 2 is done. One more approval to go.</p>
                  <p className="text-muted-foreground">This second approval lets your {chosen.name} plan start by itself after the {offer.months} intro months, so you do not have to come back.</p>
                  <Button size="lg" className="w-full" onClick={() => void finishSecond()}>Finish step 2 of 2</Button>
                </div>
              ) : (
                <Button size="lg" className="w-full" disabled={busy} onClick={() => void subscribeNow()}>
                  {busy ? (phase === "second" ? "Step 2 of 2…" : "Opening payment…") : `Subscribe for ${intro}`}
                </Button>
              )}

              <p className="text-xs leading-relaxed text-muted-foreground">
                You approve two automatic payments with Razorpay (card or UPI): step 1 for the {offer.months} intro months at {intro}/month, step 2 for the {chosen.name} plan from {day(planStarts)} at {planPrice(chosen.priceMonthlyPaise)} + tax. Each approval takes a {CHECK_CHARGE} check charge to verify your payment method, refunded by Razorpay. The first real charge is on {day(firstCharge)}. Cancel before then to avoid it. All prices are in INR.
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
