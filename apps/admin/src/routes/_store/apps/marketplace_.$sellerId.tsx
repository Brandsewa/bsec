import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, ConfirmDialog, PageContainer, PageHeader, PageSkeleton, SectionCard, toast } from "@bs/ui";
import { client, orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { useAccess } from "../../../lib/use-can.ts";
import { MEMBERSHIP_LABEL, MODE_LABEL, rupees, sellerCode } from "../../../components/marketplace/labels.ts";

export const Route = createFileRoute("/_store/apps/marketplace_/$sellerId")({
  pendingComponent: () => <PageSkeleton />,
  component: SellerPage,
});

function SellerPage() {
  const { sellerId } = Route.useParams();
  const { can } = useAccess();
  const queryClient = useQueryClient();
  const query = useQuery(orpc.admin.marketplace.seller.queryOptions({ input: { id: sellerId } }));
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});
  const [leaving, setLeaving] = useState(false);
  const refresh = (message: string) => {
    toast.success(message);
    void queryClient.invalidateQueries({ queryKey: orpc.admin.marketplace.key() });
  };
  const join = useMutation({
    mutationFn: (listingId: string) => client.admin.marketplace.join({ sellerId, listingId, acceptTerms: true }),
    onSuccess: (r) => refresh(r.status === "active" ? "Joined. Check your email to set a password on the seller's store." : "Request sent to the seller"),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const leave = useMutation({
    mutationFn: () => client.admin.marketplace.leave({ sellerId }),
    onSuccess: () => {
      setLeaving(false);
      refresh("You left this seller");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const add = useMutation({
    mutationFn: async (ids: string[]) => {
      let added = 0;
      for (let i = 0; i < ids.length; i += 25) added += (await client.admin.marketplace.addToStore({ sellerId, listingProductIds: ids.slice(i, i + 25) })).added;
      return added;
    },
    onSuccess: (n) => refresh(n === 0 ? "Already in your store" : `${n} added to your products as drafts`),
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (query.isPending) return <PageSkeleton />;
  if (query.isError) {
    return (
      <PageContainer size="full">
        <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>
        <Link to="/apps/marketplace" className="text-sm underline">Back to Marketplace</Link>
      </PageContainer>
    );
  }
  const s = query.data;
  const current = s.membership && (s.membership.status === "active" || s.membership.status === "requested") ? s.membership : null;

  return (
    <PageContainer size="full">
      <PageHeader
        title={s.displayName}
        description={`${sellerCode(s.storeNumber)} · ${s.city}, ${s.state} · on the marketplace since ${new Date(s.memberSince).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}`}
        aside={current && can("products.write") ? <Button size="sm" variant="outline" onClick={() => setLeaving(true)}>{current.status === "active" ? "Leave seller" : "Withdraw request"}</Button> : undefined}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        <SectionCard title="About">
          <p className="whitespace-pre-line text-sm text-foreground">{s.about || "No description yet."}</p>
          {s.average !== null ? <p className="mt-2 text-sm text-foreground">Rated {s.average} out of 5 by {s.reviews.length} {s.reviews.length === 1 ? "order" : "orders"}</p> : null}
          <p className="mt-2 text-sm text-muted-foreground">GST verified{s.fssaiNumber ? ` · FSSAI ${s.fssaiNumber}` : ""}</p>
          {current ? (
            <p className="mt-2 text-sm font-medium" role="status">
              {MEMBERSHIP_LABEL[current.status]} · {MODE_LABEL[current.mode]}
              {s.storeUrl ? <> · <a href={s.storeUrl} target="_blank" rel="noopener noreferrer" className="underline">Order on the seller's store</a></> : null}
            </p>
          ) : null}
        </SectionCard>
        {s.listings.map((l) => (
          <SectionCard key={l.id} title={MODE_LABEL[l.mode]}>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <Term name="Days to dispatch" value={l.terms.dispatchDays !== undefined ? String(l.terms.dispatchDays) : ""} />
              <Term name="Minimum order value" value={l.minOrderValue ? rupees(l.minOrderValue) : "None"} />
              <Term name="Returns, refunds and replacement" value={l.terms.returns} />
              <Term name="Cancellation" value={l.terms.cancellation} />
              <Term name="Payment" value="Full advance, paid to the seller. No cash on delivery." />
              {l.mode === "private_label" ? (
                <>
                  <Term name="Label setup fee" value={l.terms.setupFee ? rupees(l.terms.setupFee) : "None"} />
                  <Term name="Days to produce" value={l.terms.productionDays !== undefined ? String(l.terms.productionDays) : ""} />
                  <Term name="Label sizes and requirements" value={l.terms.notes} />
                </>
              ) : null}
              {l.mode === "dropship" && l.terms.courier ? (
                <>
                  <Term name="Courier, same state" value={`${rupees(l.terms.courier.sameState.base)} up to 500 g, then ${rupees(l.terms.courier.sameState.perExtra)} per extra 500 g`} />
                  <Term name="Courier, other states" value={`${rupees(l.terms.courier.otherState.base)} up to 500 g, then ${rupees(l.terms.courier.otherState.perExtra)} per extra 500 g`} />
                  <Term name="Courier balance to keep" value={l.terms.minCourierDeposit ? rupees(l.terms.minCourierDeposit) : "None"} />
                  <Term name="Courier charges can change" value="Each parcel is charged at the seller's rates on the day it is sent. A returned parcel is charged twice." />
                </>
              ) : null}
            </dl>
            <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(100%,10rem),1fr))] gap-3">
              {l.products.map((p) => (
                <li key={p.id} className="text-sm">
                  {p.imageUrl ? <img src={p.imageUrl} alt="" loading="lazy" className="mb-1 aspect-square w-full rounded-md object-cover" /> : <div className="mb-1 aspect-square w-full rounded-md bg-muted" />}
                  <span className="line-clamp-2 font-medium">{p.title}</span>
                  <span className="block tabular-nums">{p.fromPrice === null ? "Price after approval" : `${rupees(p.fromPrice)}${p.minQty && p.minQty > 1 ? ` · min ${p.minQty}` : ""}`}</span>
                  {l.mode === "dropship" ? <span className="block text-muted-foreground">{p.storageDays ? `Held for ${p.storageDays} days` : "No storage limit stated"}</span> : null}
                  {p.inStock ? null : <span className="text-warning">Out of stock</span>}
                  {current?.status === "active" && current.listingId === l.id && can("products.write") ? (
                    <button type="button" className="mt-1 text-sm underline disabled:opacity-50" disabled={add.isPending} onClick={() => add.mutate([p.id])} aria-label={`Add ${p.title} to my store`}>Add to my store</button>
                  ) : null}
                </li>
              ))}
            </ul>
            {current?.status === "active" && current.listingId === l.id && can("products.write") && l.products.length > 1 ? (
              <Button className="mt-4" size="sm" variant="outline" disabled={add.isPending} onClick={() => add.mutate(l.products.map((p) => p.id))}>Add all {l.products.length} to my store</Button>
            ) : null}
            {!current && s.membership?.status !== "blocked" && can("products.write") ? (
              <form
                className="mt-4 flex flex-wrap items-center gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  join.mutate(l.id);
                }}
              >
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" required className="size-4 accent-brand" checked={accepted[l.id] ?? false} onChange={(e) => setAccepted({ ...accepted, [l.id]: e.target.checked })} />
                  I accept these terms
                </label>
                <Button type="submit" size="sm" variant="outline" disabled={join.isPending}>{l.joinPolicy === "open" ? `Join for ${MODE_LABEL[l.mode].toLowerCase()}` : "Ask to join"}</Button>
              </form>
            ) : null}
          </SectionCard>
        ))}
        {s.reviews.length > 0 ? (
          <SectionCard title="Reviews">
            <ul className="grid gap-3 text-sm">
              {s.reviews.map((r) => (
                <li key={r.id}>
                  <span className="font-medium">{r.rating} out of 5</span> · {r.resellerName}
                  {r.body ? <p className="whitespace-pre-line text-foreground">{r.body}</p> : null}
                  {r.reply ? <p className="mt-1 rounded-md bg-muted p-2 whitespace-pre-line">Seller: {r.reply}</p> : null}
                </li>
              ))}
            </ul>
          </SectionCard>
        ) : null}
        {s.listings.length === 0 ? <p className="text-sm text-muted-foreground">This seller has nothing published right now.</p> : null}
      </div>
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title="Leave this seller?"
        description="You lose their trade prices. Orders already placed are not affected."
        confirmLabel="Leave"
        destructive
        pending={leave.isPending}
        onConfirm={() => leave.mutate()}
      />
    </PageContainer>
  );
}

function Term({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="whitespace-pre-line text-foreground">{value || "Not stated"}</dd>
    </div>
  );
}
