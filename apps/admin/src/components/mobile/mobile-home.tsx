import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, format, parse } from "date-fns";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Card, CardContent, DateRangePicker, MetricCard, MetricCardSkeleton, Skeleton } from "@bs/ui";
import { change, rangeInput, resolveRange } from "../../lib/analytics-range.ts";
import { orpc } from "../../lib/orpc.ts";
import { useAccess } from "../../lib/use-can.ts";
import { useStoreCurrency } from "../../lib/use-store-currency.ts";
import { dayAfterIso, dayStartIso } from "../data-table/use-table-state.ts";
import { PHONE_TAG, StatusBadge, money } from "../order-parts.tsx";
import { PhoneAlertsCard } from "./phone-alerts-card.tsx";

const ISO = "yyyy-MM-dd";

/** Kept while the app is open, so going into an order and back does not reset the chosen dates. */
let chosen: { from: string; to: string } | null = null;

/** The phone's Home (ADR-063): alerts, the chosen dates' orders and revenue, and the newest orders. */
export function MobileHome() {
  const today = format(new Date(), ISO);
  const [picked, setPicked] = useState(chosen);
  const { from, to } = picked ?? { from: today, to: today };
  const choose = (f: string | undefined, t: string | undefined) => {
    chosen = f ? { from: f, to: t ?? f } : null;
    setPicked(chosen);
  };

  const currency = useStoreCurrency();
  const canSeeRevenue = useAccess().can("analytics.read");
  const range = { placedFrom: dayStartIso(from), placedTo: dayAfterIso(to), limit: 1, offset: 0 };
  const placed = useQuery({ ...orpc.admin.orders.list.queryOptions({ input: range }), placeholderData: keepPreviousData });
  const open = useQuery({ ...orpc.admin.orders.list.queryOptions({ input: { view: "open", limit: 1, offset: 0 } }), placeholderData: keepPreviousData });
  const recent = useQuery({ ...orpc.admin.orders.list.queryOptions({ input: { view: "all", sort: "placed_desc", limit: 5, offset: 0 } }), refetchOnWindowFocus: true });

  return (
    <div className="flex flex-col gap-4">
      <PhoneAlertsCard hideWhenOn settingsLink />
      <DateRangePicker className="min-h-11 w-full justify-start text-[10px]" emptyLabel="Today" from={from} to={to} onChange={choose} />
      {canSeeRevenue ? <RevenueCard from={from} to={to} /> : null}
      <div className="grid grid-cols-2 gap-3">
        {placed.isLoading ? <MetricCardSkeleton /> : <MetricCard label={from === today && to === today ? "Orders today" : "Orders"} value={String(placed.data?.total ?? 0)} />}
        {open.isLoading ? <MetricCardSkeleton /> : <MetricCard label="Open orders" value={String(open.data?.total ?? 0)} />}
      </div>
      <AbandonedCard from={from} to={to} />
      <Card>
        <CardContent className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Latest orders</h2>
            <Link to="/orders" className="inline-flex min-h-8 items-center rounded-full border border-border-soft bg-card px-3 text-xs font-medium text-foreground hover:bg-muted">
              View all
            </Link>
          </div>
          {recent.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : !recent.data?.items.length ? (
            <p className="py-3 text-sm text-muted-foreground">No orders yet.</p>
          ) : (
            <ul className="divide-y divide-border-soft">
              {recent.data.items.map((o) => (
                <li key={o.id}>
                  <Link to="/orders/$orderId" params={{ orderId: o.id }} className="flex min-h-14 flex-col justify-center gap-1 py-2">
                    <span className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate text-[12px] font-medium">{o.number}</span>
                      <StatusBadge status={o.fulfillmentStatus} className={PHONE_TAG} />
                    </span>
                    <span className="flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate text-[12px] text-muted-foreground">{o.customerName || o.customerEmail || o.customerPhone}</span>
                      <span className="shrink-0 text-[12px] font-medium tabular-nums">{money(o.grandTotal, o.currency ?? currency)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Carts that reached checkout and were left, for the chosen dates. Opens the full list. */
function AbandonedCard({ from, to }: { from: string; to: string }) {
  const currency = useStoreCurrency();
  const stats = useQuery({
    ...orpc.admin.abandonedCheckouts.stats.queryOptions({ input: { dateFrom: dayStartIso(from), dateTo: dayAfterIso(to) } }),
    placeholderData: keepPreviousData,
  });
  if (stats.isLoading) return <MetricCardSkeleton />;
  if (!stats.data) return null;
  const { abandoned, recovered, potentialRevenue } = stats.data;

  return (
    <Link to="/abandoned-checkouts" className="block">
      <Card>
        <CardContent className="flex flex-col gap-1">
          <h2 className="text-xs font-medium text-muted-foreground">Abandoned checkouts</h2>
          <p className="text-2xl font-semibold tabular-nums">{abandoned}</p>
          <p className="text-[12px] text-muted-foreground">
            {money(potentialRevenue, currency)} still to recover · {recovered} recovered
          </p>
        </CardContent>
      </Card>
    </Link>
  );
}

/** Total sales for the chosen dates, as on the Analytics page, against the same number of days just before. */
function RevenueCard({ from, to }: { from: string; to: string }) {
  const range = resolveRange({ from, to, compare: "previous-period" });
  const overview = useQuery({ ...orpc.admin.analytics.overview.queryOptions({ input: rangeInput(range) }), placeholderData: keepPreviousData });
  if (overview.isLoading) return <MetricCardSkeleton />;
  if (!overview.data) return null;

  const { value, previous } = overview.data.kpis.totalSales;
  const delta = change(value, previous);
  const Icon = delta?.trend === "up" ? ArrowUpRight : delta?.trend === "down" ? ArrowDownRight : Minus;
  const days = differenceInCalendarDays(parse(to, ISO, new Date()), parse(from, ISO, new Date())) + 1;
  const tone = delta?.trend === "up" ? "text-success" : delta?.trend === "down" ? "text-destructive" : "text-muted-foreground";

  return (
    <Card>
      <CardContent className="flex flex-col gap-1">
        <h2 className="text-xs font-medium text-muted-foreground">Total revenue</h2>
        <p className="text-2xl font-semibold tabular-nums">{money(value, overview.data.currency)}</p>
        {delta ? (
          <p className={`flex items-center gap-1 text-sm ${tone}`}>
            <Icon aria-hidden className="size-4 shrink-0" />
            <span>
              {delta.trend === "up" ? "Up " : delta.trend === "down" ? "Down " : "No change "}
              {delta.text === "New" || delta.trend === "neutral" ? "" : delta.text}
              <span className="text-muted-foreground"> vs {days === 1 ? "the day before" : `the ${days} days before`}</span>
            </span>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
