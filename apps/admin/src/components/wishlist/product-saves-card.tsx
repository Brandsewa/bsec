import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@bs/ui";
import { orpc } from "../../lib/orpc.ts";

/** How many shoppers saved this product (ADR-059). Hidden when there is nothing to show or no access. */
export function ProductSavesCard({ productId }: { productId: string }) {
  const q = useQuery({ ...orpc.admin.wishlist.popular.queryOptions({ input: { page: 1, limit: 1, productId } }), retry: false });
  const row = q.data?.items[0];
  if (!row) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Saved by shoppers</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-foreground">
          <span className="font-semibold tabular-nums">{row.savedNow}</span> saved now · {row.savedLast30Days} saves in 30 days
        </p>
        <p className="text-sm text-muted-foreground">
          {row.buyers} of {row.savers} who saved it later bought it.
        </p>
      </CardContent>
    </Card>
  );
}
