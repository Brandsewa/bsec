import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle } from "lucide-react";
import { Button, Progress, Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@bs/ui";
import { client, orpc } from "../../lib/orpc.ts";

interface Step {
  id: string;
  title: string;
  description: string;
  href?: string;
  action?: string;
}

/** The setup checklist, in the order a new store works through it. `id` matches the server's step keys. */
const STEPS: readonly Step[] = [
  { id: "store_created", title: "Store created", description: "Your store foundation, theme, and catalog structure are ready." },
  { id: "store_named", title: "Name your store", description: "Replace the placeholder name so customers see your brand.", href: "/settings/store-details", action: "Store details" },
  { id: "business_details", title: "Add your business details", description: "Your address and GST state go on invoices and set your tax.", href: "/settings/store-details", action: "Add details" },
  { id: "product_added", title: "Add your first product", description: "List products with pricing, photos, and inventory tracking.", href: "/products/new", action: "Add product" },
  { id: "payment_configured", title: "Configure payments", description: "Enable Cash on Delivery (COD) or connect Razorpay payment gateway.", href: "/settings/payments", action: "Payment settings" },
  { id: "plan_active", title: "Choose your plan", description: "Keep your store running after the free trial. Cancel anytime.", href: "/choose-plan", action: "Choose plan" },
  { id: "domain_connected", title: "Connect a custom domain", description: "Brand your store with your custom domain or bcom.si subdomain.", href: "/settings/branding", action: "Domain settings" },
  { id: "first_order_received", title: "Receive your first order", description: "Share your storefront with customers and process your first checkout.", href: "/orders", action: "View orders" },
];

const MFA_KEY = "bs-mfa-nudge";

const readDismissedMfa = (): boolean => {
  try {
    return localStorage.getItem(MFA_KEY) === "1";
  } catch {
    return false;
  }
};

/** How far the setup checklist is, as a small ring. The numbers beside it say the same in words. */
function ProgressRing({ done, total }: { done: number; total: number }) {
  const share = total > 0 ? Math.min(done / total, 1) * 100 : 0;
  return (
    <svg viewBox="0 0 20 20" className="size-3.5! -rotate-90" aria-hidden>
      <circle cx="10" cy="10" r="8" fill="none" strokeWidth="3" className="stroke-border" />
      <circle cx="10" cy="10" r="8" fill="none" strokeWidth="3" strokeLinecap="round" pathLength="100" strokeDasharray={`${share} 100`} className="stroke-brand" />
    </svg>
  );
}

/**
 * The top-bar "To do" button and its drawer: things the store still has to do (go live, two-step verification,
 * the setup checklist). It shows nothing when there is nothing left.
 */
export function PendingItems() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [showDismissed, setShowDismissed] = useState(false);
  const [mfaDismissed, setMfaDismissed] = useState(readDismissedMfa);

  const onboarding = useQuery(orpc.admin.onboarding.get.queryOptions({}));
  // Only owners and admins can read the storefront mode; for everyone else the query fails quietly.
  const storefront = useQuery({ ...orpc.admin.storefront.getStatus.queryOptions(), retry: false });
  const account = useQuery({ queryKey: ["admin", "account"], queryFn: () => client.admin.account.get(), retry: false });
  const dismiss = useMutation(
    orpc.admin.onboarding.dismiss.mutationOptions({
      onSuccess: () => {
        setShowDismissed(false);
        return queryClient.invalidateQueries({ queryKey: orpc.admin.onboarding.get.key() });
      },
    }),
  );

  // India: GSTIN and FSSAI still to be given (ADR-077). A reminder only; nothing is blocked.
  const compliance = useQuery({ ...orpc.admin.compliance.get.queryOptions(), retry: false });
  const needsCompliance = Boolean(compliance.data?.actionNeeded);
  const done = onboarding.data?.steps ?? {};
  const remaining = onboarding.data ? STEPS.filter((s) => !done[s.id]).length : 0;
  const dismissed = Boolean(onboarding.data?.dismissed);
  const notLive = storefront.data && storefront.data.mode !== "live" ? storefront.data.mode : null;
  const needsMfa = Boolean(account.data && !account.data.twoFactorEnabled && !mfaDismissed);
  const count = (dismissed ? 0 : remaining) + (notLive ? 1 : 0) + (needsMfa ? 1 : 0) + (needsCompliance ? 1 : 0);

  if (count === 0 && remaining === 0) return null;

  const close = () => setOpen(false);
  // The ring follows the setup checklist; reminders alone (dismissed or finished checklist) show as a plain count.
  const finished = onboarding.data?.completedCount ?? 0;
  const total = onboarding.data?.totalCount ?? 0;
  const checklist = !dismissed && remaining > 0;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button size="sm" variant="outline" className="h-7 gap-1.5 px-2.5 text-xs max-md:hidden" data-testid="pending-items" />}>
        <ProgressRing done={finished} total={total} />
        To do
        {checklist ? (
          <span className="tabular-nums text-muted-foreground">
            {finished} of {total}
          </span>
        ) : count > 0 ? (
          <span className="tabular-nums text-muted-foreground">{count}</span>
        ) : null}
      </SheetTrigger>
      <SheetContent side="right" className="gap-5 overflow-y-auto p-5 sm:p-8">
        <div className="grid gap-1">
          <SheetTitle className="text-base font-semibold">To do</SheetTitle>
          <SheetDescription className="text-[13px]">What is left to do before and after you start selling.</SheetDescription>
        </div>

        {notLive ? (
          <div className="grid gap-2 rounded-(--radius-card) bg-warning-soft p-4" data-testid="storefront-not-live">
            <p className="text-sm font-medium text-foreground">Your store is not live yet</p>
            <p className="text-[13px] text-muted-foreground">
              {notLive === "coming_soon" && "Visitors see the coming-soon page."}
              {notLive === "maintenance" && "Visitors see the maintenance page."}
              {notLive === "password" && "Only people with the store password can see it."} Take it live when your products and payments are ready.
            </p>
            <Button size="sm" className="justify-self-start" nativeButton={false} render={<Link to="/settings/storefront" onClick={close} />}>
              Go live
            </Button>
          </div>
        ) : null}

        {needsCompliance ? (
          <div className="grid gap-2 rounded-(--radius-card) bg-muted p-4" data-testid="compliance-nudge">
            <p className="text-sm font-medium text-foreground">Add your GSTIN and FSSAI details</p>
            <p className="text-[13px] text-muted-foreground">Stores in India are asked for these. Your store keeps selling as usual.</p>
            <Button size="sm" className="justify-self-start" nativeButton={false} render={<Link to="/settings/business-details" onClick={close} />}>
              Add details
            </Button>
          </div>
        ) : null}

        {needsMfa ? (
          <div className="grid gap-2 rounded-(--radius-card) bg-muted p-4" data-testid="mfa-nudge">
            <p className="text-sm font-medium text-foreground">Protect your account with two-step verification</p>
            <p className="text-[13px] text-muted-foreground">Add an authenticator app so a stolen password is not enough to get into your store. It takes a minute.</p>
            <div className="flex gap-2">
              <Button size="sm" nativeButton={false} render={<Link to="/account" search={{ tab: "security" }} onClick={close} />}>
                Set it up
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  try {
                    localStorage.setItem(MFA_KEY, "1");
                  } catch {
                    /* private mode: hide for this visit only */
                  }
                  setMfaDismissed(true);
                }}
              >
                Not now
              </Button>
            </div>
          </div>
        ) : null}

        {onboarding.data && remaining > 0 ? (
          dismissed && !showDismissed ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-[13px] text-muted-foreground">
                Setup checklist dismissed ({onboarding.data.completedCount}/{onboarding.data.totalCount} done)
              </p>
              <Button size="sm" variant="outline" onClick={() => setShowDismissed(true)}>
                Show checklist
              </Button>
            </div>
          ) : (
            <section className="grid gap-3" aria-label="Setup checklist">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">
                  Setup checklist · {onboarding.data.completedCount} of {onboarding.data.totalCount}
                </h3>
                {dismissed ? null : (
                  <Button size="sm" variant="ghost" loading={dismiss.isPending} onClick={() => dismiss.mutate({})}>
                    Dismiss
                  </Button>
                )}
              </div>
              <Progress value={Math.round((onboarding.data.completedCount / onboarding.data.totalCount) * 100)} aria-label="Setup progress" />
              <ul className="divide-y divide-border-soft">
                {STEPS.map((step) => (
                  <li key={step.id} className="flex items-start gap-3 py-3">
                    {done[step.id] ? <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-success" aria-label="Done" /> : <Circle className="mt-0.5 size-4.5 shrink-0 text-muted-foreground" aria-label="To do" />}
                    <div className="grid min-w-0 flex-1 gap-1">
                      <p className={done[step.id] ? "text-[13px] font-medium text-muted-foreground line-through" : "text-[13px] font-medium text-foreground"}>{step.title}</p>
                      <p className="text-xs text-muted-foreground">{step.description}</p>
                    </div>
                    {!done[step.id] && step.href ? (
                      <Button size="sm" variant="outline" nativeButton={false} render={<Link to={step.href} onClick={close} />}>
                        {step.action}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          )
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
