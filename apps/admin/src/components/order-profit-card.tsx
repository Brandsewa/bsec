import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from "@bs/ui";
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

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          Profit
          {data?.projected ? <Badge variant="secondary">Expected</Badge> : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {profit.isLoading ? <Skeleton className="h-32 w-full" /> : null}
        {profit.isError ? <p className="text-muted-foreground">{errorMessage(profit.error)}</p> : null}
        {data ? (
          <>
            <div>
              <p className={`text-xl font-semibold tabular-nums ${data.profit < 0 ? "text-destructive" : "text-foreground"}`}>{money(data.profit, data.currency)}</p>
              <p className="text-muted-foreground">{data.marginPercent === null ? "No revenue on this order" : `${data.marginPercent}% margin`}</p>
            </div>
            <div className="grid gap-1.5">
              <Line label="Revenue (excl. tax)" value={money(data.revenue, data.currency)} />
              <Line label="Product cost" value={`−${money(data.productCost, data.currency)}`} />
              <Line label="Shipping cost" value={`−${money(data.shippingCost, data.currency)}`} />
              <Line label="Additional costs" value={`−${money(data.extraCosts, data.currency)}`} />
            </div>
            {data.missingCostItems > 0 ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {data.missingCostItems} item{data.missingCostItems === 1 ? " has" : "s have"} no cost price, so profit looks higher than it is. Add “Cost per item” on the{" "}
                <Link to="/products" className="underline underline-offset-2">product</Link>.
              </p>
            ) : null}
            {data.estimatedCostItems > 0 ? <p className="text-xs text-muted-foreground">Uses today&apos;s cost price for {data.estimatedCostItems} item{data.estimatedCostItems === 1 ? "" : "s"}.</p> : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
