import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from "@bs/ui";
import { money } from "./order-parts.tsx";
import { errorMessage } from "../lib/errors.ts";
import { orpc } from "../lib/orpc.ts";

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-foreground tabular-nums">{value}</span>
    </div>
  );
}

/** Read-only: costs are added from the Summary card. */
export function OrderProfitCard({ orderId }: { orderId: string }) {
  const profit = useQuery(orpc.admin.orders.profit.queryOptions({ input: { id: orderId } }));
  const data = profit.data;
  const typeNames: Record<string, string> = { damage_claims: "Damage and claims", other: "Other" };
  // Shipping adjustments sit in the shipping line above; everything else, and the older recorded costs, is listed here.
  const others = data
    ? [
        ...data.adjustments.filter((a) => a.type !== "shipping").map((a) => ({ key: a.id, label: typeNames[a.type] ?? a.type, remarks: a.remarks, amount: a.amount })),
        ...data.costs.map((c) => ({ key: c.id, label: c.label || c.category.replace(/_/g, " "), remarks: "", amount: c.amount })),
      ]
    : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Expected profit</CardTitle>
        {data && data.estimatedCostItems > 0 ? <p className="text-xs text-muted-foreground">Uses today&apos;s cost price for {data.estimatedCostItems} item{data.estimatedCostItems === 1 ? "" : "s"}.</p> : null}
      </CardHeader>
      <CardContent className="grid gap-3">
        {profit.isLoading ? <Skeleton className="h-32 w-full" /> : null}
        {profit.isError ? <p className="text-muted-foreground">{errorMessage(profit.error)}</p> : null}
        {data ? (
          <>
            {data.missingCostItems > 0 ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {data.missingCostItems} item{data.missingCostItems === 1 ? " has" : "s have"} no cost price, so profit looks higher than it is. Add “Cost per item” on the{" "}
                <Link to="/products" className="underline underline-offset-2">product</Link>.
              </p>
            ) : null}
            <div className="grid gap-1.5 border-t border-border pt-3">
              <Line label="Revenue (incl. tax)" value={money(data.revenue, data.currency)} />
              {/* Owner decisions 2026-12-14 and 2026-12-16: cost prices are tax-inclusive, and so is revenue, until tax is split out. */}
              <Line label="Product cost (incl. tax)" value={`−${money(data.productCost, data.currency)}`} />
              <Line label="Shipping cost" value={`−${money(data.shippingCost, data.currency)}`} />
              {data.shippingAdjustment !== 0 ? (
                <p className="-mt-1 text-xs text-muted-foreground">
                  {money(data.shippingCharged, data.currency)} charged to the customer {data.shippingAdjustment > 0 ? "+" : "−"} {money(Math.abs(data.shippingAdjustment), data.currency)} {data.shippingAdjustment > 0 ? "extra shipping cost" : "back from the courier"}
                </p>
              ) : null}
              {others.length > 0 ? (
                <>
                  <div className="mt-1 text-muted-foreground">Adjustments</div>
                  {others.map((l) => (
                    <div key={l.key} className="flex items-start justify-between gap-4 pl-3">
                      <span className="min-w-0">
                        <span className="block text-foreground">{l.label}</span>
                        {l.remarks ? <span className="block break-words text-xs text-muted-foreground">{l.remarks}</span> : null}
                      </span>
                      {/* Positive amounts are costs (money out), negative are claims or refunds (money in). */}
                      <span className="shrink-0 text-foreground tabular-nums">{l.amount > 0 ? "−" : "+"}{money(Math.abs(l.amount), data.currency)}</span>
                    </div>
                  ))}
                </>
              ) : null}
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-border pt-3">
              <span className="text-muted-foreground">{data.marginPercent === null ? "No revenue on this order" : `${data.marginPercent}% margin`}</span>
              <span className={`text-xl font-semibold tabular-nums ${data.profit < 0 ? "text-destructive" : "text-foreground"}`}>{money(data.profit, data.currency)}</span>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
