import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import {
  CheckCircle2,
  Circle,
  ArrowRight,
  Sparkles,
  Package,
  CreditCard,
  Globe,
  ShoppingBag,
  Store,
  Briefcase,
  Rocket,
  X,
} from "lucide-react";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  MetricCardSkeleton,
  PageContainer,
  PageHeader,
  PageSection,
  PageSkeleton,
} from "@bs/ui";
import { Alert } from "@bs/ui";
import { Badge } from "@bs/ui";
import { Button } from "@bs/ui";
import { Card } from "@bs/ui";
import { Progress } from "@bs/ui";
import { Skeleton } from "@bs/ui";
import { formatMoney } from "@bs/contracts/money";
import { client, orpc } from "../../lib/orpc.ts";

const LANDING_ROUTES = { orders: "/orders", products: "/products", analytics: "/analytics" } as const;
const LANDED_KEY = "bs-admin-landed";

export const Route = createFileRoute("/_store/")({
  // "Open the admin on" (Account, My profile): applied once per browser tab, so the Home link still goes Home afterwards.
  beforeLoad: async ({ context }) => {
    try {
      if (sessionStorage.getItem(LANDED_KEY)) return;
      sessionStorage.setItem(LANDED_KEY, "1");
    } catch {
      return;
    }
    const profile = await context.queryClient.fetchQuery({ queryKey: ["admin", "account"], queryFn: () => client.admin.account.get(), staleTime: 60_000 }).catch(() => null);
    const to = profile?.defaultLanding ? LANDING_ROUTES[profile.defaultLanding as keyof typeof LANDING_ROUTES] : undefined;
    if (to) throw redirect({ to });
  },
  pendingComponent: () => (
    <PageSkeleton>
      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCardSkeleton />
        <MetricCardSkeleton />
        <MetricCardSkeleton />
      </div>
    </PageSkeleton>
  ),
  component: HomePage,
});

interface ChecklistStep {
  id: string;
  title: string;
  description: string;
  icon: typeof Store;
  completed: boolean;
  href?: string;
  actionText?: string;
}

function HomePage() {
  const queryClient = useQueryClient();
  const [showDismissed, setShowDismissed] = useState(false);

  const { data: onboarding, isLoading } = useQuery(
    orpc.admin.onboarding.get.queryOptions({}),
  );

  const dismissMutation = useMutation(
    orpc.admin.onboarding.dismiss.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: orpc.admin.onboarding.get.key(),
        });
      },
    }),
  );

  // Only owners/admins can read the storefront mode; for everyone else the query fails quietly and no banner shows.
  const storefront = useQuery({ ...orpc.admin.storefront.getStatus.queryOptions(), retry: false });

  // The free trial runs out unless automatic payment is set up: remind the owner (after "Skip for now" on the offer screen too).
  const billing = useQuery({ ...orpc.admin.planAndBilling.get.queryOptions(), retry: false });
  const introOffer = useQuery({ ...orpc.admin.planAndBilling.introOffer.queryOptions(), retry: false });
  const trialNudge = billing.data?.plan?.status === "trialing" && !billing.data.billing.authorized ? billing.data.plan : null;

  // Gentle nudge to turn on two-step verification (optional). Hidden once on, or once dismissed on this device.
  const account = useQuery({ queryKey: ["admin", "account"], queryFn: () => client.admin.account.get(), retry: false });
  const [mfaDismissed, setMfaDismissed] = useState(() => {
    try {
      return localStorage.getItem("bs-mfa-nudge") === "1";
    } catch {
      return false;
    }
  });

  const steps = onboarding?.steps ?? {
    store_created: true,
    store_named: false,
    business_details: false,
    plan_active: false,
    product_added: false,
    payment_configured: false,
    domain_connected: false,
    first_order_received: false,
  };

  const checklistItems: ChecklistStep[] = [
    {
      id: "store_created",
      title: "Store created",
      description: "Your store foundation, theme, and catalog structure are ready.",
      icon: Store,
      completed: Boolean(steps.store_created),
    },
    {
      id: "store_named",
      title: "Name your store",
      description: "Replace the placeholder name so customers see your brand.",
      icon: Store,
      completed: Boolean(steps.store_named),
      href: "/settings/store-details",
      actionText: "Store details",
    },
    {
      id: "business_details",
      title: "Add your business details",
      description: "Your address and GST state go on invoices and set your tax.",
      icon: Briefcase,
      completed: Boolean(steps.business_details),
      href: "/settings/store-details",
      actionText: "Add details",
    },
    {
      id: "product_added",
      title: "Add your first product",
      description: "List products with pricing, photos, and inventory tracking.",
      icon: Package,
      completed: Boolean(steps.product_added),
      href: "/products/new",
      actionText: "Add product",
    },
    {
      id: "payment_configured",
      title: "Configure payments",
      description: "Enable Cash on Delivery (COD) or connect Razorpay payment gateway.",
      icon: CreditCard,
      completed: Boolean(steps.payment_configured),
      href: "/settings/payments",
      actionText: "Payment settings",
    },
    {
      id: "plan_active",
      title: "Choose your plan",
      description: "Keep your store running after the free trial. Cancel anytime.",
      icon: Rocket,
      completed: Boolean(steps.plan_active),
      href: "/settings/plan-and-billing",
      actionText: "Choose plan",
    },
    {
      id: "domain_connected",
      title: "Connect a custom domain",
      description: "Brand your store with your custom domain or bcom.si subdomain.",
      icon: Globe,
      completed: Boolean(steps.domain_connected),
      href: "/settings/branding",
      actionText: "Domain settings",
    },
    {
      id: "first_order_received",
      title: "Receive your first order",
      description: "Share your storefront with customers and process your first checkout.",
      icon: ShoppingBag,
      completed: Boolean(steps.first_order_received),
      href: "/orders",
      actionText: "View orders",
    },
  ];

  const completedCount = onboarding?.completedCount ?? (steps.store_created ? 1 : 0);
  const totalCount = onboarding?.totalCount ?? 8;
  const progressPercent = Math.round((completedCount / totalCount) * 100);
  const isDismissed = onboarding?.dismissed && !showDismissed;

  return (
    <PageContainer>
      <PageHeader
        title="Home"
        description="Welcome to your store control center. Manage products, orders, and storefront setup."
      />

      {trialNudge && (
        <Alert className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between" role="status" data-testid="trial-nudge">
          <div>
            <p className="font-semibold text-foreground">
              {typeof trialNudge.daysLeftInTrial === "number" ? `${trialNudge.daysLeftInTrial} ${trialNudge.daysLeftInTrial === 1 ? "day" : "days"} left in your free trial` : "Your free trial is running"}
            </p>
            <p className="text-sm text-muted-foreground">
              {introOffer.data?.available
                ? `Set up automatic payment now and pay only ${formatMoney(introOffer.data.pricePaise, "INR")} a month for ${introOffer.data.months} months, on any plan. The first real charge is when the trial ends.`
                : "Choose a plan before it ends so your store keeps running."}
            </p>
          </div>
          <Button size="sm" nativeButton={false} render={introOffer.data?.available ? <Link to="/start" /> : <Link to="/settings/plan-and-billing" />}>
            {introOffer.data?.available ? "See the offer" : "Choose a plan"}
          </Button>
        </Alert>
      )}

      {account.data && !account.data.twoFactorEnabled && !mfaDismissed && (
        <Alert className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between" role="status" data-testid="mfa-nudge">
          <div>
            <p className="font-semibold text-foreground">Protect your account with two-step verification</p>
            <p className="text-sm text-muted-foreground">Add an authenticator app so a stolen password is not enough to get into your store. It takes a minute.</p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" nativeButton={false} render={<Link to="/account" search={{ tab: "security" }} />}>
              Set it up
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                try {
                  localStorage.setItem("bs-mfa-nudge", "1");
                } catch {
                  /* private mode: hide for this visit only */
                }
                setMfaDismissed(true);
              }}
            >
              Not now
            </Button>
          </div>
        </Alert>
      )}

      {storefront.data && storefront.data.mode !== "live" && (
        <Alert
          className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
          role="status"
          data-testid="storefront-not-live"
        >
          <div>
            <p className="font-semibold text-foreground">Your store is not live yet</p>
            <p className="text-sm text-muted-foreground">
              {storefront.data.mode === "coming_soon" && "Visitors see the coming-soon page."}
              {storefront.data.mode === "maintenance" && "Visitors see the maintenance page."}
              {storefront.data.mode === "password" && "Only people with the store password can see it."}{" "}
              Take it live when your products and payments are ready.
            </p>
          </div>
          <Button size="sm" nativeButton={false} render={<Link to="/settings/storefront" />}>
            Go live
          </Button>
        </Alert>
      )}

      {/* Setup Checklist Section */}
      <PageSection
        title="Setup checklist"
        description={
          !isDismissed
            ? `Complete ${totalCount} essential steps to start selling online.`
            : undefined
        }
      >
        {isLoading ? (
          <Card className="space-y-4 p-6">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-3 w-full" />
            <div className="space-y-3 pt-2">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          </Card>
        ) : isDismissed ? (
          <div className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/30 p-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                Setup checklist dismissed ({completedCount}/{totalCount} steps completed)
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowDismissed(true)}
            >
              Show checklist
            </Button>
          </div>
        ) : (
          <Card className="p-6 shadow-sm">
            {/* Header with Progress Bar */}
            <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-foreground">
                    Get ready to launch
                  </h3>
                  <Badge variant="secondary">
                    {completedCount} of {totalCount} completed
                  </Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  Follow these steps to set up your online store for customer orders.
                </p>
              </div>

              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-muted-foreground hover:text-foreground self-start sm:self-auto"
                onClick={() => dismissMutation.mutate({})}
                disabled={dismissMutation.isPending}
              >
                <X className="mr-1.5 h-3.5 w-3.5" />
                Dismiss
              </Button>
            </div>

            {/* Progress track */}
            <div className="mb-6">
              <Progress value={progressPercent} aria-label="Setup progress" />
            </div>

            {/* Steps list */}
            <div className="divide-y divide-border-soft rounded-lg border border-border-soft bg-card shadow-xs">
              {checklistItems.map((step) => (
                <div
                    key={step.id}
                    className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between transition-colors ${
                      step.completed ? "bg-muted/20" : "hover:bg-muted/10"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5">
                        {step.completed ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-500" />
                        ) : (
                          <Circle className="h-5 w-5 text-muted-foreground/60" />
                        )}
                      </div>
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <p
                            className={`text-sm font-medium ${
                              step.completed
                                ? "text-foreground line-through opacity-75"
                                : "text-foreground"
                            }`}
                          >
                            {step.title}
                          </p>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {step.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end sm:shrink-0">
                      {step.completed ? (
                        <span className="text-xs font-medium text-emerald-600 dark:text-emerald-500">
                          Done
                        </span>
                      ) : step.href ? (
                        <Button size="lg" nativeButton={false} render={<Link to={step.href} />}>
                          {step.actionText ?? "Start"}
                          <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
            </div>

            {onboarding?.allCompleted && (
              <div className="mt-6 flex items-center gap-3 rounded-lg border border-emerald-500/20 bg-emerald-50/50 p-4 dark:bg-emerald-950/20">
                <Sparkles className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <p className="text-sm font-medium text-emerald-900 dark:text-emerald-300">
                  Congratulations! All onboarding checklist steps are complete.
                </p>
              </div>
            )}
          </Card>
        )}
      </PageSection>
    </PageContainer>
  );
}
