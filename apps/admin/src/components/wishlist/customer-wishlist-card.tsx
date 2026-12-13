import { useQuery } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@bs/ui";
import { money } from "../order-parts.tsx";
import { errorMessage } from "../../lib/errors.ts";
import { orpc } from "../../lib/orpc.ts";

const day = (v: string) => new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const ACTION = { saved: "Saved", removed: "Removed", moved_to_cart: "Moved to cart" } as const;

/** What this customer saved, what they did with it and what that says about their taste (ADR-059). */
export function CustomerWishlistCard({ customerId }: { customerId: string }) {
  const view = useQuery(orpc.admin.wishlist.customer.queryOptions({ input: { id: customerId } }));
  const data = view.data;
  const interests = data
    ? ([
        ["Categories", data.interests.categories],
        ["Brands", data.interests.brands],
        ["Collections", data.interests.collections],
      ] as const).filter(([, list]) => list.length > 0)
    : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          <Heart className="size-4 text-muted-foreground" aria-hidden /> Saved products{data ? ` (${data.count})` : ""}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {view.isLoading ? (
          <p className="text-muted-foreground">Loading saved products…</p>
        ) : view.isError ? (
          <p className="text-destructive">{errorMessage(view.error)}</p>
        ) : !data || (data.items.length === 0 && data.history.length === 0) ? (
          <p className="text-muted-foreground">Nothing saved yet.</p>
        ) : (
          <div className="grid gap-4">
            {data.items.length > 0 ? (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {data.items.map((i) => (
                  <li key={i.productId} className="flex items-center gap-3 p-3">
                    {i.imageUrl ? <img src={i.imageUrl} alt="" className="size-10 rounded-md object-cover" loading="lazy" /> : <span className="size-10 rounded-md bg-muted" />}
                    <div className="min-w-0 flex-1">
                      <Link to="/products/$id" params={{ id: i.productId }} className="block truncate font-medium text-foreground hover:underline">
                        {i.title}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {i.variantTitle ? `${i.variantTitle} · ` : ""}Saved {day(i.savedAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {i.bought ? <Badge variant="secondary">Bought</Badge> : null}
                      {i.stock !== null && i.stock <= 0 ? <Badge variant="outline">Out of stock</Badge> : null}
                      <span className="text-right">
                        <span className="block font-medium text-foreground">{i.priceNow === null ? "—" : money(i.priceNow, i.currency)}</span>
                        {i.priceAtSave !== null && i.priceNow !== null && i.priceAtSave !== i.priceNow ? (
                          <span className="block text-xs text-muted-foreground">was {money(i.priceAtSave, i.currency)}</span>
                        ) : null}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
            {interests.length > 0 ? (
              <div className="grid gap-2">
                <h3 className="text-sm font-medium text-foreground">Interests</h3>
                {interests.map(([label, list]) => (
                  <div key={label} className="flex flex-wrap items-center gap-1.5">
                    <span className="w-24 text-xs text-muted-foreground">{label}</span>
                    {list.map((x) => (
                      <Badge key={x.name} variant="outline">
                        {x.name} · {x.count}
                      </Badge>
                    ))}
                  </div>
                ))}
              </div>
            ) : null}
            {data.history.length > 0 ? (
              <details>
                <summary className="cursor-pointer text-sm font-medium text-foreground">History</summary>
                <ul className="mt-2 grid gap-1">
                  {data.history.map((h, n) => (
                    <li key={n} className="flex justify-between gap-3 text-sm">
                      <span className="truncate text-foreground">
                        {ACTION[h.action]}: {h.title}
                      </span>
                      <span className="shrink-0 text-muted-foreground">{day(h.at)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
