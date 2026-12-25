import { lazy, Suspense, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Button, Card, CardContent, CardHeader, CardTitle, MetricCardSkeleton, PageHeader, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableSection } from "@bs/ui";
import { rangeInput, resolveRange } from "../../lib/analytics-range.ts";
import { orpc } from "../../lib/orpc.ts";
import { useStorefrontUrl } from "../../lib/storefront-url.ts";
import { useAccess } from "../../lib/use-can.ts";
import { useStoreCurrency } from "../../lib/use-store-currency.ts";
import { Kpi } from "../analytics/kpi.tsx";
import { StatusBadge, money } from "../order-parts.tsx";

const SalesOverTimeChart = lazy(() => import("../analytics/overview-charts.tsx").then((m) => ({ default: m.SalesOverTimeChart })));

const greeting = (hour: number): string => (hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening");

/** The desktop Home: today's figures, the last 30 days of sales, work waiting and the newest orders. Phones keep MobileHome. */
export function HomeDashboard({ name }: { name: string | undefined }) {
  const access = useAccess();
  const storefrontUrl = useStorefrontUrl();
  const now = new Date();
  const first = name?.trim().split(/\s+/)[0];
  const orders = access.can("orders.read") ? (
    <div className="grid gap-4 xl:grid-cols-3">
      <LatestOrders />
      <NeedsAttention />
    </div>
  ) : null;

  return (
    <>
      <PageHeader
        title={first ? `${greeting(now.getHours())}, ${first}` : greeting(now.getHours())}
        description={`${format(now, "EEEE, d MMMM")} · here is how the store is doing today.`}
        aside={
          <>
            {storefrontUrl ? (
              <Button size="sm" variant="outline" nativeButton={false} render={<a href={storefrontUrl} target="_blank" rel="noopener noreferrer" />}>
                View store
              </Button>
            ) : null}
            {access.can("orders.write") ? (
              <Button size="sm" nativeButton={false} render={<Link to="/orders/new" />}>
                Create order
              </Button>
            ) : null}
          </>
        }
      />
      {access.can("analytics.read") ? <Figures>{orders}</Figures> : orders}
    </>
  );
}

/** The KPI row and the 30-day chart, with `children` (the orders row) between them. */
function Figures({ children }: { children: ReactNode }) {
  const today = format(new Date(), "yyyy-MM-dd");
  const day = useQuery(orpc.admin.analytics.overview.queryOptions({ input: rangeInput(resolveRange({ from: today, to: today })) }));
  const month = useQuery(orpc.admin.analytics.overview.queryOptions({ input: rangeInput(resolveRange({})) }));

  if (day.isError || month.isError)
    return (
      <>
        <p className="text-sm text-muted-foreground">Sales figures could not be loaded. Refresh to try again.</p>
        {children}
      </>
    );
  if (!day.data || !month.data)
    return (
      <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <MetricCardSkeleton key={i} />
          ))}
        </div>
        {children}
      </>
    );

  const k = day.data.kpis;
  // The trend lines show the last 30 days, day by day.
  const series = month.data.series;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Total sales today" value={money(k.totalSales.value, day.data.currency)} metric={k.totalSales} series={series.map((p) => p.total)} />
        <Kpi label="Orders today" value={k.orders.value.toLocaleString()} metric={k.orders} series={series.map((p) => p.orders)} />
        <Kpi label="Sessions today" value={k.sessions.value.toLocaleString()} metric={k.sessions} series={series.map((p) => p.sessions)} />
        <Kpi
          label="Conversion rate today"
          value={`${k.conversionRate.value.toLocaleString(undefined, { maximumFractionDigits: 1 })}%`}
          metric={k.conversionRate}
          series={series.map((p) => (p.sessions > 0 ? p.orders / p.sessions : 0))}
        />
      </div>
      {children}
      <Card>
        <CardHeader>
          <CardTitle>Sales over the last 30 days</CardTitle>
          <p className="text-xl font-semibold tabular-nums">{money(month.data.kpis.totalSales.value, month.data.currency)}</p>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<Skeleton className="h-64 w-full" />}>
            <SalesOverTimeChart data={month.data} />
          </Suspense>
        </CardContent>
      </Card>
    </>
  );
}

function LatestOrders() {
  const currency = useStoreCurrency();
  const recent = useQuery(orpc.admin.orders.list.queryOptions({ input: { view: "all", sort: "placed_desc", limit: 5, offset: 0 } }));
  return (
    <TableSection
      className="xl:col-span-2"
      title="Latest orders"
      action={
        <Button size="sm" variant="outline" nativeButton={false} render={<Link to="/orders" />}>
          View all
        </Button>
      }
    >
      {recent.isLoading ? (
        <Skeleton className="h-56 w-full" />
      ) : !recent.data?.items.length ? (
        <p className="p-6 text-center text-sm text-muted-foreground">{recent.isError ? "Orders could not be loaded." : "No orders yet."}</p>
      ) : (
        <Table aria-label="Latest orders">
          <TableHeader>
            <TableRow>
              <TableHead>Order</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Payment</TableHead>
              <TableHead>Fulfillment</TableHead>
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {recent.data.items.map((o) => (
              <TableRow key={o.id}>
                <TableCell className="px-3 py-3 font-medium">
                  <Link to="/orders/$orderId" params={{ orderId: o.id }} className="underline-offset-4 hover:underline">
                    {o.number}
                  </Link>
                </TableCell>
                <TableCell className="px-3">{o.customerName || o.customerEmail || o.customerPhone}</TableCell>
                <TableCell className="px-3">
                  <StatusBadge status={o.paymentStatus} />
                </TableCell>
                <TableCell className="px-3">
                  <StatusBadge status={o.fulfillmentStatus} />
                </TableCell>
                <TableCell className="px-3 text-right tabular-nums">{money(o.grandTotal, o.currency ?? currency)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </TableSection>
  );
}

/** Counts of work waiting, each linking to the list that holds it. A count that could not be read shows a dash. */
function NeedsAttention() {
  const count = (view: "cod_to_confirm" | "unfulfilled" | "unpaid") => orpc.admin.orders.list.queryOptions({ input: { view, limit: 1, offset: 0 } });
  const cod = useQuery(count("cod_to_confirm"));
  const unfulfilled = useQuery(count("unfulfilled"));
  const unpaid = useQuery(count("unpaid"));
  const carts = useQuery(orpc.admin.abandonedCheckouts.stats.queryOptions({ input: {} }));
  const returns = useQuery(orpc.admin.returns.stats.queryOptions());

  const rows = [
    { label: "COD orders to confirm", value: cod.data?.total, to: "/orders", search: { view: "cod_to_confirm" } },
    { label: "Orders to fulfill", value: unfulfilled.data?.total, to: "/orders", search: { view: "unfulfilled" } },
    { label: "Unpaid orders", value: unpaid.data?.total, to: "/orders", search: { view: "unpaid" } },
    { label: "Abandoned checkouts", value: carts.data?.abandoned, to: "/abandoned-checkouts", search: {} },
    { label: "Returns to review", value: returns.data?.needsReview, to: "/returns", search: {} },
  ] as const;

  return (
    <TableSection title="Needs attention">
      <ul className="divide-y divide-border-soft">
        {rows.map((r) => (
          <li key={r.label}>
            <Link to={r.to} search={r.search} className="flex min-h-12 items-center justify-between gap-3 px-4 text-[13px] hover:bg-muted">
              <span>{r.label}</span>
              <span className="min-w-7 rounded-full bg-muted px-2 py-0.5 text-center text-xs font-medium tabular-nums">{r.value ?? "—"}</span>
            </Link>
          </li>
        ))}
      </ul>
    </TableSection>
  );
}
