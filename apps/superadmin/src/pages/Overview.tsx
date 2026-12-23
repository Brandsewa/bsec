import { Suspense, lazy } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { MetricCard, PageContainer, PageHeader, Skeleton, buttonVariants } from "@bs/ui";
import type { PlatformInsights } from "@bs/contracts";
import { AttentionList } from "../components/attention.tsx";
import { LoadError, PageState } from "../components/page-state.tsx";
import { Panel } from "../components/parts.tsx";
import { client } from "../lib/orpc.ts";
import { count, fmtBytes, money } from "../lib/format.ts";
import { useHasRole } from "../lib/user-context.tsx";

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

export function Overview() {
  const isAdmin = useHasRole("platform_admin");
  const metrics = useQuery({ queryKey: ["platform", "overview"], queryFn: () => client.overview.get() });
  const insights = useQuery({ queryKey: ["platform", "insights"], queryFn: () => client.overview.insights() });

  return (
    <PageState query={metrics} what="the overview">
      {(m) => {
        const i = insights.data;
        const orders = i ? weekChange(i.days, "orders") : null;
        return (
          <PageContainer size="full">
            <PageHeader
              title="Overview"
              description="What needs you today, and how the platform is doing."
              aside={
                isAdmin ? (
                  <Link to={"/stores/new" as never} className={buttonVariants({ size: "sm" })}>
                    <Plus aria-hidden /> Create store
                  </Link>
                ) : null
              }
            />
            <Panel title="Needs attention">
              {i ? <AttentionList items={i.attention} /> : insights.error ? <LoadError error={insights.error} what="this list" onRetry={() => void insights.refetch()} /> : <Skeleton className="h-16 w-full" />}
            </Panel>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard label="Active stores" value={count(m.activeStores)} description={`${count(m.totalStores)} stores in all`} />
              <MetricCard label="Monthly income (MRR)" value={money(m.mrrPaise, "INR")} description={m.mrrUsdCents ? `Plus ${money(m.mrrUsdCents, "USD")} from stores outside India` : "What paying stores bring in a month"} />
              <MetricCard label="Orders today" value={count(m.ordersToday)} {...(orders ? { change: orders } : {})} description={orders ? "Change: last 7 days against the 7 before" : "In every store"} />
              <MetricCard label="New stores, 30 days" value={count(m.newSignups30d)} description={`${count(m.newSignups7d)} in the last 7 days`} />
              <MetricCard label="Sales in stores, all time" value={money(m.platformGmvPaise, "INR")} description="What shoppers bought" />
              <MetricCard label="Trial to paid" value={`${m.conversionRatePct.toFixed(1)}%`} description="Of the stores that started a trial" />
              <MetricCard label="Failed background jobs" value={count(m.failedJobsCount)} description={m.failedJobsCount === 0 ? "All jobs run" : "See Health & queues"} />
              <MetricCard label="Database size" value={fmtBytes(m.dbSizeBytes)} description="All stores together" />
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Panel title="Orders a day, last 30 days">{i ? <Suspense fallback={<Skeleton className="h-56 w-full" />}><ActivityChart days={i.days} /></Suspense> : <Skeleton className="h-56 w-full" />}</Panel>
              <Panel title="New stores a day, last 30 days">{i ? <Suspense fallback={<Skeleton className="h-56 w-full" />}><NewStoresChart days={i.days} /></Suspense> : <Skeleton className="h-56 w-full" />}</Panel>
            </div>
          </PageContainer>
        );
      }}
    </PageState>
  );
}
