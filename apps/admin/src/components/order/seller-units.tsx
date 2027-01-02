import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, toast } from "@bs/ui";
import { client, orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";

export type SellerSplit = Array<{ orderItemId: string; units: number; waiting: number; review: number; refunded: number }>;

const box = "rounded-lg bg-muted p-4 text-sm text-foreground";
const unitWord = (n: number) => (n === 1 ? "unit" : "units");

/** What a marketplace seller has of this order (ADR-080), and the choice on a partly refunded one. */
export function SellerUnits({ orderId, split, items, canSend }: {
  orderId: string;
  split: SellerSplit;
  items: Array<{ id: string; productTitle: string; variantTitle?: string | null | undefined }>;
  canSend: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState<Record<string, number>>({});
  const sending = split.reduce((n, l) => n + l.units, 0);
  const waiting = split.reduce((n, l) => n + l.waiting, 0);
  const review = split.filter((l) => l.review > 0);
  const reviewUnits = review.reduce((n, l) => n + l.review, 0);
  const refunded = split.reduce((n, l) => n + l.refunded, 0);
  const chosen = review.map((l) => ({ orderItemId: l.orderItemId, units: qty[l.orderItemId] ?? l.review }));
  const send = useMutation({
    mutationFn: () => client.admin.marketplace.sendRefunded({ orderId, lines: chosen }),
    onSuccess: (r) => {
      toast.success(r.units === 0 ? "Left out. Your seller will not send these units." : `Your seller was asked to send ${r.units} ${unitWord(r.units)}.`);
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: orpc.admin.marketplace.key() });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <>
      {sending > 0 ? (
        <p role="status" className={box}>
          A marketplace seller is sending {sending} of the units on this order. Ship only the rest: marking theirs as shipped or delivered withdraws the request to them.
        </p>
      ) : null}
      {waiting > 0 ? (
        <p role="status" className={box}>
          A marketplace seller holds {waiting} {unitWord(waiting)} of this order but cannot be asked to send {waiting === 1 ? "it" : "them"} right now. Do not ship {waiting === 1 ? "it" : "them"} yourself unless you have {waiting === 1 ? "it" : "them"} in your own stock.
        </p>
      ) : null}
      {reviewUnits > 0 ? (
        <div role="status" className={`${box} flex flex-wrap items-center justify-between gap-3`}>
          <p>This order has a partial refund, so your seller has not been asked to send the {reviewUnits} {unitWord(reviewUnits)} it holds. Check what still has to go.</p>
          {canSend ? <Button size="sm" onClick={() => { setQty({}); setOpen(true); }}>Choose what to send</Button> : null}
        </div>
      ) : null}
      {refunded > 0 ? (
        <p role="status" className={box}>
          {refunded} {unitWord(refunded)} of this order {refunded === 1 ? "was" : "were"} left out as refunded, so your seller is not sending {refunded === 1 ? "it" : "them"}.
        </p>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Ask your seller to send</DialogTitle>
            <DialogDescription>Lower a quantity for anything you refunded. You can ask only once for this order.</DialogDescription>
          </DialogHeader>
          <form className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
            {review.map((l) => {
              const item = items.find((i) => i.id === l.orderItemId);
              const variant = item?.variantTitle === "Default Title" ? null : item?.variantTitle;
              const title = [item?.productTitle ?? "Item", variant].filter(Boolean).join(" · ");
              return (
                <label key={l.orderItemId} className="flex min-w-0 items-center gap-3 rounded-md bg-muted px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 break-words font-medium text-foreground">{title}</span>
                  <Input
                    aria-label={`Units of ${title} to send`}
                    className="h-8 w-16 shrink-0 text-center"
                    inputMode="numeric"
                    // Selected, so typing replaces the number instead of adding a digit to it.
                    onFocus={(e) => e.currentTarget.select()}
                    value={String(qty[l.orderItemId] ?? l.review)}
                    onChange={(e) => setQty((q) => ({ ...q, [l.orderItemId]: Math.min(l.review, Math.max(0, Math.floor(Number(e.target.value.replace(/\D/g, "")) || 0))) }))}
                  />
                  <span className="shrink-0 text-muted-foreground">of {l.review}</span>
                </label>
              );
            })}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={send.isPending}>{chosen.every((l) => l.units === 0) ? "Send none of these" : "Ask the seller"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
