import { Suspense, lazy, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MetricCard, PageContainer, PageHeader, Skeleton } from "@bs/ui";
import type { PlatformInsights } from "@bs/contracts";
import { AttentionList } from "../components/attention.tsx";
import { LoadError, PageState } from "../components/page-state.tsx";
import { OverviewSkeleton } from "../components/overview-skeleton.tsx";
import { Panel } from "../components/parts.tsx";
import { client } from "../lib/orpc.ts";
import { count, fmtBytes, money } from "../lib/format.ts";
import { useStaff } from "../lib/user-context.tsx";

const ActivityChart = lazy(() => import("../components/insight-charts.tsx").then((m) => ({ default: m.ActivityChart })));
const NewStoresChart = lazy(() => import("../components/insight-charts.tsx").then((m) => ({ default: m.NewStoresChart })));

/** The last 7 full days against the 7 before, as a change; null when there is nothing to compare with. */
function weekChange(days: PlatformInsights["days"], key: "orders" | "newStores"): { value: string; trend: "up" | "down" | "neutral" } | null {
  const sum = (from: number, to: number) => days.slice(from, to).reduce((n, d) => n + d[key], 0);
  const now = sum(-8, -1);
  const before = sum(-15, -8);
  if (days.length < 15 || before === 0) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return { value: `${pct > 0 ? "+" : ""}${pct}%`, trend: pct > 0 ? "up" : pct < 0 ? "down" : "neutral" };
}

/** "Good morning" by the clock of the person looking. */
function greeting(hour: number): string {
  return hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

export function Overview() {
  const me = useStaff();
  const [hour] = useState(() => new Date().getHours());
  const metrics = useQuery({ queryKey: ["platform", "overview"], queryFn: () => client.overview.get() });
  const insights = useQuery({ queryKey: ["platform", "insights"], queryFn: () => client.overview.insights() });
  const firstName = me.name?.trim().split(/\s+/)[0];

  return (
    <PageState query={metrics} what="the overview" skeleton={<OverviewSkeleton />}>
      {(m) => {
        const i = insights.data;
        const orders = i ? weekChange(i.days, "orders") : null;
        return (
          <PageContainer size="full">
            <PageHeader title={`${greeting(hour)}${firstName ? `, ${firstName}` : ""}`} description="Here is how the platform is doing today." />
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]">
              <div className="grid grid-cols-1 gap-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <MetricCard label="Active stores" value={count(m.activeStores)} description={`${count(m.totalStores)} stores in all`} />
                  <MetricCard label="Monthly income" value={money(m.mrrPaise, "INR")} description={m.mrrUsdCents ? `Plus ${money(m.mrrUsdCents, "USD")} from outside India` : "From paying stores"} />
                  <MetricCard label="Orders today" value={count(m.ordersToday)} description={i ? `${count(i.days.slice(-8, -1).reduce((n, d) => n + d.orders, 0))} in the last 7 days${orders ? ` (${orders.value})` : ""}` : "In every store"} />
                  <MetricCard label="New stores" value={count(m.newSignups30d)} description={`In 30 days, ${count(m.newSignups7d)} in the last 7`} />
                  <MetricCard label="Sales in stores" value={money(m.platformGmvPaise, "INR")} description="All time, what shoppers bought" />
                  <MetricCard label="Trial to paid" value={`${m.conversionRatePct.toFixed(1)}%`} description="Of the stores that tried it" />
                  <MetricCard label="Failed jobs" value={count(m.failedJobsCount)} description={m.failedJobsCount === 0 ? "All background work runs" : "See Health & queues"} />
                  <MetricCard label="Database size" value={fmtBytes(m.dbSizeBytes)} description="All stores together" />
                </div>
                <Panel title="Orders a day, last 30 days">{i ? <Suspense fallback={<Skeleton className="h-56 w-full" />}><ActivityChart days={i.days} /></Suspense> : <Skeleton className="h-56 w-full" />}</Panel>
                <Panel title="New stores a day, last 30 days">{i ? <Suspense fallback={<Skeleton className="h-56 w-full" />}><NewStoresChart days={i.days} /></Suspense> : <Skeleton className="h-56 w-full" />}</Panel>
              </div>
              <Panel title="Needs attention">
                {i ? <AttentionList items={i.attention} /> : insights.error ? <LoadError error={insights.error} what="this list" onRetry={() => void insights.refetch()} /> : <Skeleton className="h-40 w-full" />}
              </Panel>
            </div>
          </PageContainer>
        );
      }}
    </PageState>
  );
}
