import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, ConfirmDialog, Field, Input, SectionCard, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableSection, TableSkeleton, toast } from "@bs/ui";
import { client, orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { useAccess } from "../../lib/use-can.ts";
import { rupees } from "./labels.ts";

type Data = Awaited<ReturnType<typeof client.admin.marketplace.dropship>>;
type Side = Pick<Data["buying"][number], "balance" | "pending" | "reserved" | "held" | "dispatches" | "entries">;
type Dispatch = Side["dispatches"][number];

const PARCEL: Record<Dispatch["status"], string> = { requested: "To send", shipped: "On the way", delivered: "Delivered", returned: "Returned", cancelled: "Cancelled" };
const ENTRY: Record<string, string> = { deposit: "Payment in", charge: "Courier charge", refund: "Paid back" };
const toPaise = (rupeeText: string) => Math.round(Number(rupeeText) * 100);

/** Runs one action, says so and reloads the figures. */
function useAct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: () => {
      toast.success("Saved");
      void queryClient.invalidateQueries({ queryKey: orpc.admin.marketplace.key() });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function DropshipTab() {
  const query = useQuery(orpc.admin.marketplace.dropship.queryOptions());
  const { can } = useAccess();
  const act = useAct();
  if (query.isPending) return <TableSkeleton rows={4} columns={4} />;
  if (query.isError) return <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>;
  const data = query.data;
  if (data.buying.length === 0 && data.selling.length === 0 && data.storage.length === 0) {
    return <p className="rounded-(--radius-card) border border-border-soft bg-card p-6 text-sm text-muted-foreground">Nothing yet. Join a seller for dropship, or publish a price list as dropship under Selling.</p>;
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {data.buying.length > 0 && can("orders.write") ? (
        <div>
          <Button size="sm" disabled={act.isPending} onClick={() => act.mutate(() => client.admin.marketplace.sendNow())}>Send paid orders now</Button>
          <p className="mt-1 text-sm text-muted-foreground">Paid orders are also sent to the seller by themselves within a minute or so.</p>
        </div>
      ) : null}
      {data.buying.map((s) => <Buying key={s.sellerId} seller={s} />)}
      {data.selling.map((r) => <Selling key={r.resellerId} reseller={r} />)}
      {data.storage.length > 0 ? <Storage rows={data.storage} /> : null}
    </div>
  );
}

function Balance({ side }: { side: Side }) {
  return (
    <p className="text-sm">
      Courier balance <span className="font-semibold tabular-nums">{rupees(side.balance)}</span>
      {side.pending ? <span className="text-muted-foreground"> · {rupees(side.pending)} waiting for confirmation</span> : null}
    </p>
  );
}

function Held({ side }: { side: Side }) {
  if (side.held.length === 0) return <p className="text-sm text-muted-foreground">No stock held.</p>;
  return (
    <TableSection title="Held stock">
      {side.reserved > 0 ? <p className="px-4 pt-3 text-sm text-muted-foreground">{side.reserved} of those left {side.reserved === 1 ? "is" : "are"} set aside for parcels waiting to be sent.</p> : null}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Product</TableHead>
            <TableHead className="text-right">Left</TableHead>
            <TableHead className="text-right">Bought</TableHead>
            <TableHead>Held until</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {side.held.map((h, i) => (
            <TableRow key={i}>
              <TableCell>{h.title}</TableCell>
              <TableCell className="text-right tabular-nums">{h.remaining}</TableCell>
              <TableCell className="text-right tabular-nums">{h.quantity}</TableCell>
              <TableCell>
                {h.heldUntil ? new Date(h.heldUntil).toLocaleDateString("en-IN") : "No limit"}
                {h.warning ? <span className="ml-2 text-warning">Ending soon</span> : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableSection>
  );
}

function Parcels({ side, actions }: { side: Side; actions?: (d: Dispatch) => React.ReactNode }) {
  if (side.dispatches.length === 0) return null;
  return (
    <TableSection title="Parcels">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Order</TableHead>
            <TableHead>Items</TableHead>
            <TableHead>Send to</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Courier</TableHead>
            {actions ? <TableHead className="text-right">Actions</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {side.dispatches.map((d) => (
            <TableRow key={d.id}>
              <TableCell className="font-medium">{d.orderNumber}</TableCell>
              <TableCell className="min-w-40 whitespace-normal">{d.items}</TableCell>
              <TableCell className="min-w-56 whitespace-normal">{[d.shipTo.name, d.shipTo.address, d.shipTo.city, d.shipTo.state, d.shipTo.pincode, d.shipTo.phone].filter(Boolean).join(", ")}</TableCell>
              <TableCell>
                {PARCEL[d.status]}
                {d.trackingNumber ? <span className="block text-muted-foreground">{d.carrier} {d.trackingNumber}</span> : null}
              </TableCell>
              <TableCell className="text-right tabular-nums">{d.charge === null ? "" : rupees(d.charge)}</TableCell>
              {actions ? <TableCell className="text-right">{actions(d)}</TableCell> : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableSection>
  );
}

function Entries({ side, actions }: { side: Side; actions?: (e: Side["entries"][number]) => React.ReactNode }) {
  if (side.entries.length === 0) return null;
  return (
    <TableSection title="Courier money">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Date</TableHead>
            <TableHead>What</TableHead>
            <TableHead>Reference</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead>State</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {side.entries.map((e) => (
            <TableRow key={e.id}>
              <TableCell>{new Date(e.createdAt).toLocaleDateString("en-IN")}</TableCell>
              <TableCell>{ENTRY[e.kind] ?? e.kind}</TableCell>
              <TableCell>{e.reference}</TableCell>
              <TableCell className="text-right tabular-nums">{e.kind === "deposit" ? "+" : "−"}{rupees(e.amount)}</TableCell>
              <TableCell>{e.status === "pending" ? (actions ? actions(e) : "Waiting for the seller") : e.status === "rejected" ? "Not received" : "Confirmed"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableSection>
  );
}

/** An amount in rupees with a payment reference. */
function MoneyForm({ id, label, button, onSend, pending }: { id: string; label: string; button: string; pending: boolean; onSend: (paise: number, reference: string, done: () => void) => void }) {
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      aria-label={label}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSend(toPaise(amount), reference, () => {
          setAmount("");
          setReference("");
        });
      }}
    >
      <div className="w-40">
        <Field id={`${id}-amount`} label="Amount (₹)">
          <Input id={`${id}-amount`} name="amount" type="number" inputMode="decimal" min={1} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
      </div>
      <div className="min-w-48">
        <Field id={`${id}-ref`} label="Payment reference (UTR)">
          <Input id={`${id}-ref`} name="reference" required maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>{button}</Button>
    </form>
  );
}

function Buying({ seller }: { seller: Data["buying"][number] }) {
  const act = useAct();
  const { can } = useAccess();
  const [releasing, setReleasing] = useState(false);
  const heldUnits = seller.held.reduce((n, h) => n + h.remaining, 0);
  const open = seller.dispatches.filter((d) => d.status === "returned" && !d.restocked);
  return (
    <section aria-labelledby={`ds-${seller.sellerId}`}>
      <h2 id={`ds-${seller.sellerId}`} className="mb-2 text-base font-semibold">You dropship from {seller.name}</h2>
      <div className="grid gap-3">
        <Balance side={seller} />
        {seller.balance < 0 ? <Alert role="status">You owe the seller {rupees(-seller.balance)} for courier.</Alert> : null}
        {seller.minDeposit && seller.balance >= 0 && seller.balance < seller.minDeposit ? (
          <Alert role="status">The seller asks for a courier balance of at least {rupees(seller.minDeposit)}. Parcels wait when the balance is too low.</Alert>
        ) : null}
        {can("products.write") ? (
          <MoneyForm id={`dep-${seller.sellerId}`} label="Report a courier payment" button="I have paid this" pending={act.isPending} onSend={(amount, reference, done) => act.mutate(() => client.admin.marketplace.deposit({ sellerId: seller.sellerId, amount, reference }), { onSuccess: done })} />
        ) : null}
        <p className="text-sm text-muted-foreground">
          To stock up, order on the <Link to="/apps/marketplace/$sellerId" params={{ sellerId: seller.sellerId }} className="underline">seller's store</Link>.
        </p>
        <Held side={seller} />
        {seller.yours.some((y) => !y.waiting && !y.review) ? (
          <Alert role="status">
            <p className="font-medium">For you to send: the seller is not sending these.</p>
            <ul className="list-disc pl-5">
              {seller.yours.filter((y) => !y.waiting && !y.review).map((y) => (
                <li key={y.orderId}>
                  Order <Link to="/orders/$orderId" params={{ orderId: y.orderId }} className="underline">{y.number}</Link>: {y.items}
                </li>
              ))}
            </ul>
          </Alert>
        ) : null}
        {seller.yours.some((y) => y.review) ? (
          <Alert role="status">
            <p className="font-medium">Partial refund: open the order and choose what the seller sends.</p>
            <ul className="list-disc pl-5">
              {seller.yours.filter((y) => y.review).map((y) => (
                <li key={y.orderId}>
                  Order <Link to="/orders/$orderId" params={{ orderId: y.orderId }} className="underline">{y.number}</Link>: {y.items}
                </li>
              ))}
            </ul>
          </Alert>
        ) : null}
        {seller.yours.some((y) => y.waiting) ? (
          <Alert role="status">
            <p className="font-medium">Waiting: the seller holds these but cannot be asked to send them right now.</p>
            <ul className="list-disc pl-5">
              {seller.yours.filter((y) => y.waiting).map((y) => (
                <li key={y.orderId}>
                  Order <Link to="/orders/$orderId" params={{ orderId: y.orderId }} className="underline">{y.number}</Link>: {y.items}
                </li>
              ))}
            </ul>
          </Alert>
        ) : null}
        {can("inventory.write") && heldUnits > 0 ? (
          <div>
            <Button size="sm" variant="outline" onClick={() => setReleasing(true)}>I have my unsold stock back</Button>
          </div>
        ) : null}
        <ConfirmDialog
          open={releasing}
          onOpenChange={setReleasing}
          title={`Has ${seller.name} returned your stock?`}
          description={`${heldUnits} ${heldUnits === 1 ? "unit stops" : "units stop"} being held for you and ${heldUnits === 1 ? "is" : "are"} yours to send. Confirm only once the goods are with you. This cannot be undone.`}
          confirmLabel="I have them"
          destructive
          pending={act.isPending}
          onConfirm={() => act.mutate(() => client.admin.marketplace.releaseStock({ sellerId: seller.sellerId }), { onSuccess: () => setReleasing(false) })}
        />
        {open.length > 0 ? (
          <Alert role="status">A parcel came back and the seller holds those units again. Add them back to your shop's stock below, or say they are already there.</Alert>
        ) : null}
        <Parcels
          side={seller}
          {...(can("inventory.write") && open.length > 0
            ? {
                actions: (d: Dispatch) =>
                  d.status === "returned" && !d.restocked ? (
                    <span className="inline-flex gap-2">
                      <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate(() => client.admin.marketplace.restockReturn({ id: d.id, add: true }))}>Add back to stock</Button>
                      <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate(() => client.admin.marketplace.restockReturn({ id: d.id, add: false }))}>Already there</Button>
                    </span>
                  ) : null,
              }
            : {})}
        />
        <Entries side={seller} />
      </div>
    </section>
  );
}

function Selling({ reseller }: { reseller: Data["selling"][number] }) {
  const act = useAct();
  const { can } = useAccess();
  const [shipping, setShipping] = useState<Dispatch | null>(null);
  const [finishing, setFinishing] = useState<{ d: Dispatch; outcome: "delivered" | "returned" } | null>(null);
  const write = can("orders.write");
  return (
    <section aria-labelledby={`ds-${reseller.resellerId}`}>
      <h2 id={`ds-${reseller.resellerId}`} className="mb-2 text-base font-semibold">{reseller.name} dropships from you</h2>
      <div className="grid gap-3">
        <Balance side={reseller} />
        {reseller.toHold.length > 0 ? (
          <ul className="grid gap-2 text-sm" aria-label="Paid orders to hold">
            {reseller.toHold.map((o) => (
              <li key={o.b2bOrderId} className="flex flex-wrap items-center gap-3">
                <span>Order <Link to="/b2b/orders/$id" params={{ id: o.b2bOrderId }} className="underline">{o.number}</Link>: prepare the goods, then hold them.</span>
                {write ? <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate(() => client.admin.marketplace.holdStock({ b2bOrderId: o.b2bOrderId }))}>Hold stock</Button> : null}
              </li>
            ))}
          </ul>
        ) : null}
        <Held side={reseller} />
        <Parcels
          side={reseller}
          {...(write
            ? {
                actions: (d: Dispatch) =>
                  d.status === "requested" ? (
                    <Button size="sm" variant="outline" onClick={() => setShipping(d)}>Enter tracking</Button>
                  ) : d.status === "shipped" ? (
                    <span className="inline-flex gap-2">
                      <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => setFinishing({ d, outcome: "delivered" })}>Delivered</Button>
                      <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => setFinishing({ d, outcome: "returned" })}>Came back</Button>
                    </span>
                  ) : null,
              }
            : {})}
        />
        {shipping ? <ShipForm dispatch={shipping} onDone={() => setShipping(null)} /> : null}
        <ConfirmDialog
          open={finishing !== null}
          onOpenChange={(open) => (open ? undefined : setFinishing(null))}
          title={finishing?.outcome === "returned" ? `Did parcel ${finishing.d.orderNumber} come back?` : `Was parcel ${finishing?.d.orderNumber ?? ""} delivered?`}
          description={
            finishing?.outcome === "returned"
              ? `The goods go back into held stock and courier is charged again (${rupees(finishing.d.charge ?? 0)}). This cannot be undone.`
              : "The reseller's order is marked delivered. This cannot be undone."
          }
          confirmLabel={finishing?.outcome === "returned" ? "It came back" : "Delivered"}
          pending={act.isPending}
          onConfirm={() => {
            if (finishing) act.mutate(() => client.admin.marketplace.finishParcel({ id: finishing.d.id, outcome: finishing.outcome }), { onSuccess: () => setFinishing(null) });
          }}
        />
        <Entries
          side={reseller}
          {...(write
            ? {
                actions: (e) => (
                  <span className="inline-flex gap-2">
                    <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate(() => client.admin.marketplace.decideDeposit({ id: e.id, decision: "confirm" }))}>Money received</Button>
                    <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate(() => client.admin.marketplace.decideDeposit({ id: e.id, decision: "reject" }))}>Not received</Button>
                  </span>
                ),
              }
            : {})}
        />
        {write && reseller.balance > 0 ? (
          <details>
            <summary className="cursor-pointer text-sm underline">Record money you paid back</summary>
            <div className="mt-2">
              <MoneyForm id={`ref-${reseller.resellerId}`} label="Record a refund of courier balance" button="Record refund" pending={act.isPending} onSend={(amount, reference, done) => act.mutate(() => client.admin.marketplace.refundDeposit({ resellerId: reseller.resellerId, amount, reference }), { onSuccess: done })} />
            </div>
          </details>
        ) : null}
      </div>
    </section>
  );
}

function ShipForm({ dispatch, onDone }: { dispatch: Dispatch; onDone: () => void }) {
  const act = useAct();
  const [carrier, setCarrier] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");
  return (
    <form
      className="grid gap-3 rounded-md bg-muted p-3 sm:grid-cols-3"
      aria-label={`Tracking for ${dispatch.orderNumber}`}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        act.mutate(() => client.admin.marketplace.shipParcel({ id: dispatch.id, carrier, trackingNumber, ...(trackingUrl ? { trackingUrl } : {}) }), { onSuccess: onDone });
      }}
    >
      <Field id="dp-carrier" label="Courier">
        <Input id="dp-carrier" name="carrier" required maxLength={80} value={carrier} onChange={(e) => setCarrier(e.target.value)} autoFocus />
      </Field>
      <Field id="dp-number" label="Tracking number">
        <Input id="dp-number" name="trackingNumber" required maxLength={100} value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} />
      </Field>
      <Field id="dp-url" label="Tracking link (optional)">
        <Input id="dp-url" name="trackingUrl" type="url" maxLength={500} value={trackingUrl} onChange={(e) => setTrackingUrl(e.target.value)} />
      </Field>
      <div className="flex gap-2 sm:col-span-3">
        <Button type="submit" size="sm" disabled={act.isPending}>Mark {dispatch.orderNumber} shipped</Button>
        <Button type="button" size="sm" variant="outline" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

function Storage({ rows }: { rows: Data["storage"] }) {
  const act = useAct();
  const { can } = useAccess();
  const [draft, setDraft] = useState<Record<string, { days: string; warn: string }>>({});
  const value = (r: Data["storage"][number]) => draft[r.id] ?? { days: r.storageDays?.toString() ?? "", warn: r.warnDays?.toString() ?? "" };
  return (
    <SectionCard title="Storage period per product">
      <p className="mb-3 text-sm text-muted-foreground">How long you keep stock a reseller has bought, and how early to warn them. Stock already held keeps the period it was bought with.</p>
      <ul className="grid gap-3">
        {rows.map((r) => (
          <li key={r.id}>
            <form
              className="flex flex-wrap items-end gap-3 text-sm"
              aria-label={`Storage for ${r.title}`}
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                const v = value(r);
                act.mutate(() => client.admin.marketplace.setStorage({ listingProductId: r.id, storageDays: v.days ? Number(v.days) : null, warnDays: v.warn ? Number(v.warn) : null }));
              }}
            >
              <span className="min-w-48 flex-1 self-center font-medium">{r.title}</span>
              <div className="w-32">
                <Field id={`st-${r.id}`} label="Keep (days)">
                  <Input id={`st-${r.id}`} name="storageDays" type="number" inputMode="numeric" min={1} max={730} value={value(r).days} onChange={(e) => setDraft({ ...draft, [r.id]: { ...value(r), days: e.target.value } })} />
                </Field>
              </div>
              <div className="w-32">
                <Field id={`wn-${r.id}`} label="Warn (days before)">
                  <Input id={`wn-${r.id}`} name="warnDays" type="number" inputMode="numeric" min={1} max={365} value={value(r).warn} onChange={(e) => setDraft({ ...draft, [r.id]: { ...value(r), warn: e.target.value } })} />
                </Field>
              </div>
              {can("products.write") ? <Button type="submit" size="sm" variant="outline" disabled={act.isPending}>Save</Button> : null}
            </form>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
