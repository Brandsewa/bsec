import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Skeleton } from "@bs/ui";
import { errorMessage } from "../../lib/errors.ts";
import { orpc } from "../../lib/orpc.ts";

const PAGE = 25;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const moment = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/** Side panel listing what holds the reserved stock of one variant at one location. */
export function ReservedSheet({ variantId, locationId, itemName, onClose }: { variantId: string; locationId: string; itemName: string; onClose: () => void }) {
  const [offset, setOffset] = useState(0);
  const query = useQuery({
    ...orpc.admin.inventory.reservations.queryOptions({ input: { variantId, locationId, limit: PAGE, offset } }),
    placeholderData: keepPreviousData,
  });
  const data = query.data;

  return (
    <Sheet open onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent side="right" className="w-full max-w-full gap-4 overflow-y-auto p-5 sm:w-[40vw] sm:min-w-[380px] sm:max-w-[40vw]">
        <SheetHeader className="p-0">
          <SheetTitle>Reserved stock</SheetTitle>
          <SheetDescription>
            {itemName}. Units held for orders that are not paid or confirmed yet. Refunds, returns and carts do not reserve stock.
          </SheetDescription>
        </SheetHeader>

        {query.isError ? (
          <div role="alert" className="grid justify-items-start gap-2 text-sm">
            <p className="text-destructive">{errorMessage(query.error)}</p>
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
              Try again
            </Button>
          </div>
        ) : !data ? (
          <div className="grid gap-2" aria-busy="true">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <>
            <p className="text-sm">
              <span className="font-semibold tabular-nums">{data.reserved}</span> reserved
              {data.unlinked !== 0 ? `, of which ${data.held} are linked to holds below` : ""}
            </p>

            {data.unlinked !== 0 ? (
              <div className="rounded-lg bg-warning-soft p-3 text-xs text-warning">
                {data.unlinked > 0
                  ? `${data.unlinked} ${data.unlinked === 1 ? "unit is" : "units are"} not linked to an order. This points to a stock counting fault: tell support.`
                  : `The holds below add up to ${-data.unlinked} more than the reserved figure. Tell support.`}
              </div>
            ) : null}

            {data.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">No order is holding stock here.</p>
            ) : (
              <ul className="divide-y divide-border-soft">
                {data.items.map((hold) => (
                  <li key={hold.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0">
                      {hold.order && !hold.order.paymentPending ? (
                        <Link to="/orders/$orderId" params={{ orderId: hold.order.id }} className="font-medium text-foreground underline underline-offset-2">
                          Order {hold.order.number}
                        </Link>
                      ) : (
                        <span className="font-medium text-foreground">{hold.order ? "Online payment in progress" : "Not linked to an order"}</span>
                      )}
                      <p className="truncate text-xs text-muted-foreground">{hold.order?.customerName ?? "No customer name"}</p>
                      <p className="text-xs text-muted-foreground">
                        {day(hold.createdAt)} ·{" "}
                        {hold.order && !hold.order.paymentPending ? "held until the order is confirmed or cancelled" : new Date(hold.expiresAt).getTime() > query.dataUpdatedAt ? `held until ${moment(hold.expiresAt)}` : "hold has ended, releasing shortly"}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono tabular-nums">{hold.quantity}</span>
                  </li>
                ))}
              </ul>
            )}

            {data.total > PAGE ? (
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <Button variant="outline" size="sm" disabled={offset === 0 || query.isFetching} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
                  Previous
                </Button>
                <span>
                  {offset + 1} to {Math.min(offset + PAGE, data.total)} of {data.total}
                </span>
                <Button variant="outline" size="sm" disabled={offset + PAGE >= data.total || query.isFetching} onClick={() => setOffset(offset + PAGE)}>
                  Next
                </Button>
              </div>
            ) : null}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
