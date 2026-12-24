import { Suspense, lazy } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { InfoTip, MetricCard, PageContainer, PageHeader, Skeleton } from "@bs/ui";
import { AttentionList } from "../../components/attention.tsx";
import { PageState } from "../../components/page-state.tsx";
import { Panel } from "../../components/parts.tsx";
import { client } from "../../lib/orpc.ts";
import { count, fmtDate, fmtMonth, money } from "../../lib/format.ts";

const RevenueChart = lazy(() => import("../../components/insight-charts.tsx").then((m) => ({ default: m.RevenueChart })));
const CollectedChart = lazy(() => import("../../components/insight-charts.tsx").then((m) => ({ default: m.CollectedChart })));

const both = (inr: number, usd: number) => (usd > 0 ? `${money(inr, "INR")} + ${money(usd, "USD")}` : money(inr, "INR"));

/** Billing at a glance: what comes in, who pays, and what needs a person. */
export function BillingSummary() {
  const query = useQuery({ queryKey: ["platform", "insights"], queryFn: () => client.overview.insights() });
  return (
    <PageState query={query} what="the billing summary">
      {({ billing: b, attention, revenueByDay, collectedByMonth }) => (
        <PageContainer size="full">
          <PageHeader title="Billing summary" description="What stores pay the platform, and what needs a person." />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard label="Monthly income (MRR)" value={both(b.mrrPaise, b.mrrUsdCents)} description="Paying stores, yearly plans counted as one twelfth" />
            <MetricCard label="Collected this month" value={both(b.collectedThisMonthPaise, b.collectedThisMonthUsdCents)} description="Paid invoices, before refunds" />
            <MetricCard label="Paying stores" value={count(b.paid)} description={`${count(b.stoppedPaying)} paid before and do not now`} />
            <MetricCard label="On trial" value={count(b.trial)} description={`${count(b.trialsEnding7d)} end within 7 days`} />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel title="Needs attention">
              <AttentionList items={attention} only={["plan_requests", "past_due", "trials_ending", "waiting_payment", "refunds"]} />
            </Panel>
            <Panel title="Stores by billing state">
              <ul className="divide-y divide-border-soft text-sm">
                {(
                  [
                    ["Paid", b.paid, "paid"],
                    ["Trial", b.trial, "trial"],
                    ["Past due", b.pastDue, "past_due"],
                    ["Free for life", b.free, "free"],
                  ] as const
                ).map(([label, n, tab]) => (
                  <li key={tab} className="flex items-center justify-between py-2 first:pt-0 last:pb-0">
                    <Link to={"/billing/subscriptions" as never} search={{ tab } as never} className="inline-flex min-h-6 items-center text-foreground hover:underline">
                      {label}
                    </Link>
                    <span className="font-medium tabular-nums">{count(n)}</span>
                  </li>
                ))}
                {b.test > 0 ? (
                  <li className="flex items-center justify-between py-2 text-muted-foreground last:pb-0">
                    <span>On a payment test plan, not counted as income</span>
                    <span className="tabular-nums">{count(b.test)}</span>
                  </li>
                ) : null}
              </ul>
            </Panel>
            <Panel title="Collected by month">
              {collectedByMonth.some((r) => r.currency === "INR") ? (
                <Suspense fallback={<Skeleton className="h-56 w-full" />}>
                  <CollectedChart rows={collectedByMonth} currency="INR" />
                </Suspense>
              ) : (
                <p className="text-sm text-muted-foreground">No payments yet.</p>
              )}
              {collectedByMonth.some((r) => r.currency === "USD") ? <p className="mt-2 text-sm text-muted-foreground">In dollars: {collectedByMonth.filter((r) => r.currency === "USD").map((r) => `${fmtMonth(r.month)} ${money(r.amount, "USD")}`).join(", ")}</p> : null}
            </Panel>
            <Panel
              title={
                <>
                  Monthly income over time <InfoTip>Stored once a day. Days before this was added cannot be shown.</InfoTip>
                </>
              }
            >
              {revenueByDay.length > 1 ? (
                <Suspense fallback={<Skeleton className="h-56 w-full" />}>
                  <RevenueChart rows={revenueByDay} />
                </Suspense>
              ) : (
                <p className="text-sm text-muted-foreground">{revenueByDay[0] ? `Recording started on ${fmtDate(revenueByDay[0].day)}. ` : ""}The chart appears after two days of figures.</p>
              )}
            </Panel>
          </div>
        </PageContainer>
      )}
    </PageState>
  );
}
