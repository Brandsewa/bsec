import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { Badge, Button, PageContainer, PageSkeleton, cn, toast, PhoneInput } from "@bs/ui";
import { formatMoney } from "@bs/contracts/money";
import { orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { fetchMe } from "../../lib/auth.ts";
import { openCashfreeCheckout } from "../../lib/cashfree-checkout.ts";
import { openRazorpaySubscriptionCheckout } from "../../lib/razorpay-subscription-checkout.ts";

/**
 * The "choose a plan" page: three plans side by side with their details and a full comparison. Two uses:
 *  - "blocked" (default): shown instead of the dashboard when the store needs a plan (its free trial ended, or it was created with
 *    the trial off). The store opens as soon as the payment is confirmed (the gateway's signed webhook, never this page).
 *  - "trial": opened by the owner during the free trial to set up payment early; the first charge waits for the trial to end.
 */
export function ActivateStore({ storeName, onSignOut, mode = "blocked", onBack }: { storeName: string; onSignOut?: () => void; mode?: "blocked" | "trial"; onBack?: () => void }) {
  const inTrial = mode === "trial";
  const [attempted, setAttempted] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  // The page watches the payment: the gateway confirms it by webhook, a few seconds after the payer comes back.
  const billingQuery = useQuery({ ...orpc.admin.planAndBilling.get.queryOptions(), refetchInterval: 4000 });
  const plansQuery = useQuery(orpc.admin.planAndBilling.availablePlans.queryOptions());
  const subscribe = useMutation(orpc.admin.planAndBilling.subscribe.mutationOptions());
  const [planCode, setPlanCode] = useState("");
  const [billed, setBilled] = useState<"monthly" | "yearly">("monthly");
  const [phone, setPhone] = useState("");
  // PayPal sends the payer back with ?token=<order>; PayerID is present only when they approved (it is absent when they cancelled).
  const [paypalReturn] = useState<"approved" | "cancelled" | null>(() => {
    const q = new URLSearchParams(window.location.search);
    if (!q.get("token")) return null;
    return q.get("PayerID") ? "approved" : "cancelled";
  });
  const [retrying, setRetrying] = useState(false);
  const compareQuery = useQuery({ ...orpc.admin.planAndBilling.compare.queryOptions(), enabled: compareOpen });
  useEffect(() => {
    if (!paypalReturn) return;
    window.history.replaceState(null, "", window.location.pathname);
    if (paypalReturn === "cancelled") toast.info("Payment cancelled. Nothing was charged.");
  }, [paypalReturn]);

  // The store opens by itself once the payment is confirmed: watch for it.
  const meQuery = useQuery({ queryKey: ["me", "activation"], queryFn: fetchMe, refetchInterval: 4000 });
  const stillRequired = meQuery.data?.stores.some((s) => s.paymentRequired) ?? true;
  // Once the payment is confirmed, say so for a moment before opening the store.
  const opening = inTrial ? attempted && Boolean(billingQuery.data?.billing.authorized) : Boolean(meQuery.data) && !stillRequired;
  useEffect(() => {
    if (!opening) return;
    const t = window.setTimeout(() => window.location.assign("/"), 2500);
    return () => window.clearTimeout(t);
  }, [opening]);

  const plans = plansQuery.data ?? [];
  const billing = billingQuery.data?.billing;
  const currentCode = billingQuery.data?.plan?.code ?? "";
  // The plan chosen at signup is highlighted until the owner pays for another.
  const chosenPlan = planCode || (plans.find((p) => p.code === currentCode)?.code ?? plans[0]?.code ?? "");

  if (billingQuery.isLoading || plansQuery.isLoading) return <PageSkeleton />;

  const isCashfree = billing?.provider === "cashfree";
  // A store outside India is billed in USD through PayPal (the server decides; this page only follows it).
  const isPayPal = billing?.provider === "paypal";
  const currency = billing?.currency ?? "INR";
  // Stores outside India are billed in USD, by PayPal or by Razorpay (cards): the price follows the currency, not the gateway.
  const isUsd = currency === "USD";
  const providerName = isPayPal ? "PayPal" : isCashfree ? "Cashfree" : "Razorpay";
  const payMethod = isPayPal ? "PayPal" : isCashfree ? "UPI AutoPay or card" : isUsd ? "card" : "card or UPI";
  const needsPhone = isCashfree && !billing?.phoneOnFile;
  // The payment failed when PayPal declined it after the payer came back: the subscription turns past due.
  const failed = paypalReturn === "approved" && !retrying && billingQuery.data?.plan?.status === "past_due";
  const alreadySetUp = inTrial && Boolean(billing?.authorized) && !attempted;
  const confirming = !failed && !opening && (inTrial ? attempted : Boolean(billing?.authorized) || (paypalReturn === "approved" && !retrying));
  const lapse = billing?.lapse ?? null;
  const pauseDate = lapse ? new Date(lapse.pauseAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : null;
  const trialEnds = inTrial && billing?.firstChargeAt ? new Date(billing.firstChargeAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : null;
  const freeEnds = billing?.freePeriodEndsAt ? new Date(billing.freePeriodEndsAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : null;
  const coupon = billing?.firstPaymentCoupon;
  // Same fallback as the server (changeTenantPlan): a plan with no USD price is charged at its rupee price / 80.
  const price = (p: (typeof plans)[number]) => {
    if (!isUsd) return billed === "yearly" ? p.priceYearlyPaise : p.priceMonthlyPaise;
    return billed === "yearly" ? (p.priceYearlyUsdCents ?? Math.round(p.priceYearlyPaise / 80)) : (p.priceMonthlyUsdCents ?? Math.round(p.priceMonthlyPaise / 80));
  };
  const money = (minor: number) => formatMoney(minor, currency);
  const perUnit = billed === "yearly" ? "year" : "month";
  // What the yearly price saves against twelve months, taken from the first plan that has both prices.
  const yearlySavePercent = (() => {
    const p = plans.find((x) => x.priceMonthlyPaise > 0 && x.priceYearlyPaise > 0);
    if (!p) return 0;
    const save = Math.round((1 - p.priceYearlyPaise / (p.priceMonthlyPaise * 12)) * 100);
    return save > 0 ? save : 0;
  })();
  const phoneMissing = needsPhone && phone.replace(/\D/g, "").length < 10;
  const buttonLabel = inTrial ? "Choose this plan" : freeEnds && !isPayPal ? "Verify payment method and open my store" : "Pay and open my store";

  const pay = (code: string) => {
    setPlanCode(code);
    setRetrying(true);
    subscribe.mutate(
      {
        planCode: code,
        interval: billed,
        ...(needsPhone ? { phone: phone.trim() } : {}),
        ...(isCashfree || isPayPal ? { returnUrl: `${window.location.origin}/` } : {}),
      },
      {
        onSuccess: (res) => {
          if (res.razorpayCheckout) {
            // Razorpay's window opens on this page. Nothing it reports is trusted: the store opens when the webhook arrives.
            void openRazorpaySubscriptionCheckout(res.razorpayCheckout)
              .then((outcome) => {
                if (outcome.status === "authorized") {
                  setAttempted(true);
                  toast.success(inTrial ? "Payment method approved. Confirming it now…" : "Payment received. Confirming it now…");
                  void billingQuery.refetch();
                } else if (outcome.status === "failed") toast.error(outcome.message);
              })
              .catch((e: unknown) => {
                console.error("Razorpay checkout failed", e);
                if (res.checkoutUrl) window.location.assign(res.checkoutUrl);
                else toast.error(e instanceof Error && e.message ? e.message : errorMessage(e));
              });
          } else if (res.checkoutSession) {
            void openCashfreeCheckout(res.checkoutSession).catch((e: unknown) => {
              console.error("Cashfree checkout failed", e);
              toast.error(e instanceof Error && e.message ? e.message : errorMessage(e));
            });
          } else if (res.checkoutUrl) window.location.assign(res.checkoutUrl);
          else toast.error("The payment page did not open. Try again.");
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    );
  };

  return (
    <PageContainer>
      <div className="mx-auto max-w-5xl space-y-6 py-10">
        <div className="space-y-1">
          {onBack ? (
            <Button variant="outline" size="sm" className="mb-2" onClick={onBack}>
              Back to dashboard
            </Button>
          ) : null}
          <h1 className="text-2xl font-semibold text-foreground">
            {inTrial ? "Choose your plan" : lapse?.paused ? `${storeName} is paused` : lapse ? "Your free trial has ended" : `Activate ${storeName}`}
          </h1>
          <p className="text-sm text-muted-foreground">
            {inTrial
              ? trialEnds
                ? `You are on your free trial. Pick a plan now and nothing is charged until ${trialEnds}.`
                : "Pick a plan now. Your first charge happens when your free period ends."
              : lapse?.paused
                ? "Your storefront is paused because no plan was chosen. Choose a plan and it opens again. Your data is safe."
                : lapse
                  ? `Choose a plan to keep your store active. Your storefront stays online until ${pauseDate}.`
                  : "Your account is ready. Choose your plan and pay to open your store."}
          </p>
        </div>

        {alreadySetUp ? (
          <div role="status" className="max-w-lg space-y-2 rounded-lg border border-border bg-card p-5 text-sm">
            <p className="font-medium text-foreground">Automatic payment is already set up.</p>
            <p className="text-muted-foreground">Your plan starts when the free trial ends. You can change or stop it in Settings, Plan and billing.</p>
          </div>
        ) : opening ? (
          <div role="status" className="max-w-lg space-y-2 rounded-lg border border-border bg-card p-5 text-sm">
            <p className="flex items-center gap-2 font-medium text-foreground">
              <CheckCircle2 className="h-5 w-5 text-success" /> Payment successful
            </p>
            <p className="text-muted-foreground">{inTrial ? "Thank you. Your plan starts when the free trial ends. Opening your dashboard…" : "Thank you. Opening your store now…"}</p>
          </div>
        ) : failed ? (
          <div role="alert" className="max-w-lg space-y-3 rounded-lg border border-border bg-card p-5 text-sm">
            <p className="font-medium text-foreground">Your payment did not go through.</p>
            <p className="text-muted-foreground">PayPal declined it, so nothing was charged. Try again, or use another PayPal account or card.</p>
            <Button size="sm" onClick={() => setRetrying(true)}>
              Choose a plan again
            </Button>
          </div>
        ) : confirming ? (
          <div role="status" className="max-w-lg space-y-2 rounded-lg border border-border bg-card p-5 text-sm">
            <p className="font-medium text-foreground">Confirming your payment…</p>
            <p className="text-muted-foreground">
              This page opens your store automatically as soon as the payment is confirmed. It usually takes under a minute. If it takes more than a few minutes, contact support.
            </p>
          </div>
        ) : !billing?.available ? (
          <div role="alert" className="max-w-lg space-y-2 rounded-lg border border-border bg-card p-5 text-sm">
            <p className="font-medium text-foreground">Online payment is not available right now.</p>
            <p className="text-muted-foreground">Contact support and we will activate your store.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {billing.testMode ? (
              <p className="rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                Payments are in test mode: use {providerName} {isPayPal ? "sandbox" : "test"} payment details. No real money moves.
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-3">
              <div role="tablist" aria-label="Billing period" className="inline-flex rounded-lg border border-border bg-muted/40 p-1">
                {(["monthly", "yearly"] as const).map((b) => (
                  <button
                    key={b}
                    type="button"
                    role="tab"
                    aria-selected={billed === b}
                    onClick={() => setBilled(b)}
                    className={cn(
                      "rounded-md px-4 py-1.5 text-sm font-medium transition-colors",
                      billed === b ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {b === "monthly" ? "Monthly" : "Yearly"}
                  </button>
                ))}
              </div>
              {yearlySavePercent > 0 ? <Badge variant="secondary">Save {yearlySavePercent}% yearly</Badge> : null}
              <Button variant="link" size="sm" className="ml-auto" aria-expanded={compareOpen} onClick={() => setCompareOpen((v) => !v)}>
                {compareOpen ? "Hide comparison" : "Compare all features"}
              </Button>
            </div>

            {needsPhone ? (
              <div className="max-w-xs space-y-1.5">
                <label htmlFor="mandate-phone" id="mandate-phone-label" className="text-xs font-medium text-muted-foreground">Mobile number for the payment mandate</label>
                <PhoneInput id="mandate-phone" value={phone} onChange={setPhone} defaultCountry="IN" aria-describedby="mandate-phone-label" />
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {plans.map((p) => {
                const selected = p.code === chosenPlan;
                const list = price(p);
                // A percent-off coupon discounts the first payment only; PayPal charges the list price.
                const off = !isUsd && !freeEnds && coupon && (!coupon.planCode || coupon.planCode === p.code) ? Math.round((list * (100 - coupon.percentOff)) / 100) : 0;
                const busy = subscribe.isPending && selected;
                return (
                  <div key={p.code} className={cn("flex flex-col rounded-xl border bg-card p-5", selected ? "border-foreground ring-1 ring-foreground" : "border-border")}>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-semibold text-foreground">{p.name}</h2>
                      {p.badge ? <Badge>{p.badge}</Badge> : p.code === currentCode ? <Badge variant="secondary">Your pick</Badge> : null}
                    </div>
                    {p.tagline ? <p className="mt-1 text-xs text-muted-foreground">{p.tagline}</p> : null}
                    <p className="mt-4 text-3xl font-semibold text-foreground">
                      {list > 0 ? money(off || list) : "Free"}
                      {list > 0 ? <span className="text-sm font-normal text-muted-foreground"> / {perUnit}</span> : null}
                    </p>
                    <p className="min-h-4 text-xs text-muted-foreground">{off ? `then ${money(list)} / ${perUnit}. ${coupon?.percentOff}% off your first payment.` : ""}</p>
                    <ul className="mt-4 flex-1 space-y-2 text-sm text-muted-foreground">
                      {(p.bullets ?? []).map((line) => (
                        <li key={line} className="flex items-start gap-2">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                    <Button className="mt-5 w-full" variant={selected ? "default" : "outline"} disabled={subscribe.isPending || phoneMissing} onClick={() => pay(p.code)}>
                      {busy ? "Opening payment page..." : buttonLabel}
                    </Button>
                  </div>
                );
              })}
            </div>

            {compareOpen ? <PlanCompareTable view={compareQuery.data} failed={compareQuery.isError} /> : null}

            {inTrial ? (
              <p className="text-xs text-muted-foreground">
                You approve automatic payment through {payMethod}; a small refundable amount may be taken to verify it. {trialEnds ? `Your first charge is on ${trialEnds}.` : ""} You can stop it any time before then.
              </p>
            ) : freeEnds && !isPayPal ? (
              <p className="rounded-md border border-border bg-muted/40 p-3 text-xs text-foreground">
                To open your store we set up automatic payment through {payMethod}; about {isUsd ? "a small amount" : money(100)} is taken to verify it and is refunded. Your coupon covers the time until {freeEnds}, so nothing else is charged now. After that you are charged the plan price every {perUnit} automatically, and you can stop it any time before then.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {isPayPal
                  ? `You pay for the first ${perUnit} now through PayPal.`
                  : `You pay the first ${perUnit} now through ${payMethod}; after that it renews automatically and you can stop it any time.`}
              </p>
            )}
          </div>
        )}

        {onSignOut ? (
          <button type="button" onClick={onSignOut} className="text-xs text-muted-foreground underline underline-offset-2">
            Sign out
          </button>
        ) : null}
      </div>
    </PageContainer>
  );
}

type CompareView = { plans: Array<{ code: string; name: string }>; groups: Array<{ groupName: string; rows: Array<{ label: string; tooltip: string | null; cells: Record<string, { k: "tick" | "none" | "text" | "soon"; t?: string | undefined }> }> }> };

function cellText(c: { k: "tick" | "none" | "text" | "soon"; t?: string | undefined } | undefined): string {
  if (!c || c.k === "none") return "–";
  if (c.k === "tick") return "✓";
  if (c.k === "soon") return "Soon";
  return c.t ?? "";
}

/** Every feature, plan by plan (the same comparison Super Admin edits for the pricing page). */
function PlanCompareTable({ view, failed }: { view: CompareView | undefined; failed: boolean }) {
  if (failed) return <p className="text-xs text-muted-foreground">The comparison could not be loaded.</p>;
  if (!view) return <p className="text-xs text-muted-foreground">Loading comparison…</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="px-4 py-2 font-medium text-muted-foreground">Feature</th>
            {view.plans.map((p) => (
              <th scope="col" key={p.code} className="px-4 py-2 font-semibold text-foreground">{p.name}</th>
            ))}
          </tr>
        </thead>
        {view.groups.map((g) => (
          <tbody key={g.groupName}>
            <tr>
              <th scope="colgroup" colSpan={view.plans.length + 1} className="bg-muted/40 px-4 py-1.5 text-xs font-semibold text-foreground">{g.groupName}</th>
            </tr>
            {g.rows.map((r) => (
              <tr key={r.label} className="border-b border-border-soft last:border-0">
                <th scope="row" className="px-4 py-2 text-left font-normal text-muted-foreground" title={r.tooltip ?? undefined}>{r.label}</th>
                {view.plans.map((p) => (
                  <td key={p.code} className="px-4 py-2 text-foreground">{cellText(r.cells[p.code])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
