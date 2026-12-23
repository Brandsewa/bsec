/** The overview and billing charts. Loaded on demand, because the chart library is large. */
import { BarsChart, LinesChart } from "@bs/ui/charts";
import type { PlatformInsights } from "@bs/contracts";
import { count, fmtDay, money } from "../lib/format.ts";

const short = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });

export function ActivityChart({ days }: { days: PlatformInsights["days"] }) {
  return <LinesChart className="h-56 w-full" data={days} x="day" xFormat={(d) => fmtDay(d)} format={count} series={[{ key: "orders", label: "Orders" }]} />;
}
export function NewStoresChart({ days }: { days: PlatformInsights["days"] }) {
  return <LinesChart className="h-56 w-full" data={days} x="day" xFormat={(d) => fmtDay(d)} format={count} series={[{ key: "newStores", label: "New stores" }]} />;
}
export function RevenueChart({ rows }: { rows: PlatformInsights["revenueByDay"] }) {
  return <LinesChart className="h-56 w-full" data={rows} x="day" xFormat={(d) => fmtDay(d)} format={(v) => money(v, "INR")} axisFormat={(v) => `₹${short.format(v / 100)}`} series={[{ key: "mrrPaise", label: "Monthly income" }]} />;
}
export function CollectedChart({ rows, currency }: { rows: PlatformInsights["collectedByMonth"]; currency: string }) {
  return (
    <BarsChart
      className="h-56 w-full"
      seriesLabel="Collected"
      data={rows.filter((r) => r.currency === currency).map((r) => ({ label: monthName(r.month), value: r.amount }))}
      format={(v) => money(v, currency)}
      axisFormat={(v) => `${currency === "INR" ? "₹" : "$"}${short.format(v / 100)}`}
    />
  );
}
/** "2026-12" or a date in that month, to "Dec 2026". */
function monthName(m: string): string {
  const d = new Date(m.length === 7 ? `${m}-15` : m);
  return Number.isNaN(d.getTime()) ? m : new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(d);
}
