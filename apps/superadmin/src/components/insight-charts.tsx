/** The overview and billing charts. Loaded on demand, because the chart library is large. */
import type { ReactNode } from "react";
import { BarsChart, LinesChart } from "@bs/ui/charts";
import type { PlatformInsights } from "@bs/contracts";
import { count, fmtDay, fmtMonth, money } from "../lib/format.ts";

const short = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });

/** The drawing for the eye, and the same figures as a table for a screen reader. */
function Readable({ name, head, rows, children }: { name: string; head: string; rows: [when: string, value: string][]; children: ReactNode }) {
  return (
    <div className="relative">
      <div aria-hidden="true">{children}</div>
      <div className="sr-only">
        <table>
          <caption>{name}</caption>
          <thead>
            <tr>
              <th scope="col">{head}</th>
              <th scope="col">{name}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([when, value]) => (
              <tr key={when}>
                <th scope="row">{when}</th>
                <td>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ActivityChart({ days }: { days: PlatformInsights["days"] }) {
  return (
    <Readable name="Orders" head="Day" rows={days.map((d) => [fmtDay(d.day), count(d.orders)])}>
      <LinesChart className="h-56 w-full" wholeNumbers data={days} x="day" xFormat={(d) => fmtDay(d)} format={count} series={[{ key: "orders", label: "Orders" }]} />
    </Readable>
  );
}
export function NewStoresChart({ days }: { days: PlatformInsights["days"] }) {
  return (
    <Readable name="New stores" head="Day" rows={days.map((d) => [fmtDay(d.day), count(d.newStores)])}>
      <LinesChart className="h-56 w-full" wholeNumbers data={days} x="day" xFormat={(d) => fmtDay(d)} format={count} series={[{ key: "newStores", label: "New stores" }]} />
    </Readable>
  );
}
export function RevenueChart({ rows }: { rows: PlatformInsights["revenueByDay"] }) {
  return (
    <Readable name="Monthly income" head="Day" rows={rows.map((r) => [fmtDay(r.day), money(r.mrrPaise, "INR")])}>
      <LinesChart className="h-56 w-full" data={rows} x="day" xFormat={(d) => fmtDay(d)} format={(v) => money(v, "INR")} axisFormat={(v) => `₹${short.format(v / 100)}`} series={[{ key: "mrrPaise", label: "Monthly income" }]} />
    </Readable>
  );
}
export function CollectedChart({ rows, currency }: { rows: PlatformInsights["collectedByMonth"]; currency: string }) {
  const mine = rows.filter((r) => r.currency === currency);
  return (
    <Readable name="Collected" head="Month" rows={mine.map((r) => [fmtMonth(r.month), money(r.amount, currency)])}>
      <BarsChart
        className="h-56 w-full"
        seriesLabel="Collected"
        data={mine.map((r) => ({ label: fmtMonth(r.month), value: r.amount }))}
        format={(v) => money(v, currency)}
        axisFormat={(v) => `${currency === "INR" ? "₹" : "$"}${short.format(v / 100)}`}
      />
    </Readable>
  );
}
