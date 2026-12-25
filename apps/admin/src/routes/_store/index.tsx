import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, MetricCardSkeleton, PageContainer, PageHeader, PageSkeleton } from "@bs/ui";
import { client, orpc } from "../../lib/orpc.ts";
import { HomeDashboard } from "../../components/home/dashboard.tsx";
import { MobileHome } from "../../components/mobile/mobile-home.tsx";
import { useIsMobile } from "../../hooks/use-mobile.ts";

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
    <PageSkeleton size="full">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCardSkeleton />
        <MetricCardSkeleton />
        <MetricCardSkeleton />
        <MetricCardSkeleton />
      </div>
    </PageSkeleton>
  ),
  component: HomePage,
});

/** Setup steps and reminders live behind the top bar's "pending items" button (components/home/pending-items.tsx). */
function HomePage() {
  const isMobile = useIsMobile();
  const { store } = Route.useRouteContext();
  const account = useQuery({ queryKey: ["admin", "account"], queryFn: () => client.admin.account.get(), retry: false });

  return (
    <PageContainer size="full">
      {isMobile ? <PhoneHome canReadOrders={Boolean(store?.permissions.includes("orders.read"))} /> : <HomeDashboard name={account.data?.name} />}
    </PageContainer>
  );
}

/** Phones keep the Home of ADR-063, with the "not live" notice (the top-bar button is desktop and tablet only). */
function PhoneHome({ canReadOrders }: { canReadOrders: boolean }) {
  // Only owners and admins can read the storefront mode; for everyone else the query fails quietly.
  const storefront = useQuery({ ...orpc.admin.storefront.getStatus.queryOptions(), retry: false });
  return (
    <>
      <div className="sr-only">
        <PageHeader title="Home" />
      </div>
      {canReadOrders ? <MobileHome /> : null}
      {storefront.data && storefront.data.mode !== "live" ? (
        <Alert className="flex flex-col gap-3 p-4" role="status">
          <p className="font-semibold text-foreground">Your store is not live yet</p>
          <Button size="sm" nativeButton={false} render={<Link to="/settings/storefront" />}>
            Go live
          </Button>
        </Alert>
      ) : null}
    </>
  );
}
