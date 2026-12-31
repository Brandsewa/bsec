import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableSection, TableSkeleton, Textarea, toast } from "@bs/ui";
import { client, orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { useAccess } from "../../lib/use-can.ts";
import { LABEL_STAGE, rupees } from "./labels.ts";

type Purchase = Awaited<ReturnType<typeof client.admin.marketplace.purchases>>[number];

const STAGE: Record<string, string> = {
  po_submitted: "Sent to the seller",
  so_sent: "Sales order to pay",
  change_requested: "Change asked",
  confirmed: "Confirmed",
  dispatched: "On the way",
  delivered: "Delivered",
  closed: "Delivered",
  declined: "Declined",
  cancelled: "Cancelled",
  expired: "Expired",
};

export function PurchasesTab() {
  const { can } = useAccess();
  const queryClient = useQueryClient();
  const query = useQuery(orpc.admin.marketplace.purchases.queryOptions());
  const [reviewing, setReviewing] = useState<Purchase | null>(null);
  const receive = useMutation({
    mutationFn: (p: Purchase) => client.admin.marketplace.receive({ sellerId: p.sellerId, b2bOrderId: p.b2bOrderId }),
    onSuccess: (r) => {
      toast.success(`${r.units} ${r.units === 1 ? "unit" : "units"} added to stock`);
      void queryClient.invalidateQueries({ queryKey: orpc.admin.marketplace.key() });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (query.isPending) return <TableSkeleton rows={3} columns={5} />;
  if (query.isError) return <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>;
  return (
    <>
      <TableSection title="Your purchases">
        {query.data.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">No orders yet. Join a seller and order on their store.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Seller</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Units</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.map((p) => (
                <TableRow key={`${p.sellerId}:${p.b2bOrderId}`}>
                  <TableCell>
                    <span className="font-medium">{p.number}</span>
                    <span className="block text-muted-foreground">{new Date(p.orderedAt).toLocaleDateString("en-IN")}</span>
                  </TableCell>
                  <TableCell>
                    <Link to="/apps/marketplace/$sellerId" params={{ sellerId: p.sellerId }} className="underline">{p.sellerName}</Link>
                  </TableCell>
                  <TableCell>
                    {STAGE[p.stage] ?? p.stage}
                    {p.received ? <span className="block text-muted-foreground">In stock</span> : null}
                    {p.privateLabel ? <span className="block text-muted-foreground">{LABEL_STAGE[p.labelStatus ?? ""] ?? "Label not sent"}</span> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{p.units}</TableCell>
                  <TableCell className="text-right tabular-nums">{rupees(p.grandTotal)}</TableCell>
                  <TableCell className="text-right">
                    <span className="inline-flex flex-wrap justify-end gap-2">
                      {p.canReceive && p.missing.length === 0 && can("inventory.write") ? (
                        <Button size="sm" variant="outline" disabled={receive.isPending} onClick={() => receive.mutate(p)}>Receive stock</Button>
                      ) : null}
                      {p.canReceive && p.missing.length > 0 ? (
                        <Link to="/apps/marketplace/$sellerId" params={{ sellerId: p.sellerId }} className="text-sm underline" title={p.missing.join(", ")}>Add {p.missing.length} to your store first</Link>
                      ) : null}
                      {p.privateLabel && !["cancelled", "declined", "expired"].includes(p.stage) ? (
                        <Link to="/apps/marketplace/label/$sellerId/$orderId" params={{ sellerId: p.sellerId, orderId: p.b2bOrderId }} className="text-sm underline">Label</Link>
                      ) : null}
                      {p.canReview && can("products.write") ? <Button size="sm" variant="ghost" onClick={() => setReviewing(p)}>Review</Button> : null}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </TableSection>
      {reviewing ? <ReviewDialog purchase={reviewing} onClose={() => setReviewing(null)} /> : null}
    </>
  );
}

function ReviewDialog({ purchase, onClose }: { purchase: Purchase; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const send = useMutation({
    mutationFn: () => client.admin.marketplace.review({ sellerId: purchase.sellerId, b2bOrderId: purchase.b2bOrderId, rating, body }),
    onSuccess: () => {
      toast.success("Review posted");
      void queryClient.invalidateQueries({ queryKey: orpc.admin.marketplace.key() });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Review {purchase.sellerName}</DialogTitle>
          <DialogDescription>Other stores see your business name, the stars and your words. It cannot be edited later.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            send.mutate();
          }}
        >
          <fieldset className="flex flex-wrap gap-3 text-sm">
            <legend className="mb-1 font-medium">Rating</legend>
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className="flex items-center gap-1.5">
                <input type="radio" name="rating" value={n} required className="size-4 accent-brand" checked={rating === n} onChange={() => setRating(n)} />
                {n} {n === 1 ? "star" : "stars"}
              </label>
            ))}
          </fieldset>
          <Field id="mk-review" label="Your review (optional)">
            <Textarea id="mk-review" name="body" rows={3} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="submit" size="sm" disabled={send.isPending}>Post review</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
