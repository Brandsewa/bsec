import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, ConfirmDialog, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Field, FieldLabel, RadioGroup, RadioGroupItem, SimpleSelect, toast } from "@bs/ui";
import { formatMoney } from "@bs/contracts/money";
import type { DelhiveryBooking, DelhiveryOrderPanel } from "@bs/contracts";
import { client, orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";
import { pickupChoices, PICKUP_SLOTS } from "../../lib/pickup-slots.ts";
import { ParcelBoxFields, parcelInput, sizeStrings, type ParcelSize } from "./parcel-size-fields.tsx";

const BOOKING_TEXT: Record<DelhiveryBooking["status"], string> = {
  booking: "Booking…",
  unknown: "Not confirmed",
  booked: "Booked",
  failed: "Not booked",
  cancelled: "Cancelled",
};

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function LivePill({ environment }: { environment: "test" | "live" }) {
  return environment === "live" ? (
    <span className="inline-flex items-center gap-1 rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">
      <span className="size-1.5 rounded-full bg-destructive" aria-hidden /> Live
    </span>
  ) : (
    <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">Test</span>
  );
}

/** Delhivery on one order: book, label, pickup, cancel and tracking. Shown only when the app is on or has history. */
export function DelhiveryCard({ orderId, canWrite, onChanged }: { orderId: string; canWrite: boolean; onChanged: () => void }) {
  const panel = useQuery(orpc.admin.delhivery.orderPanel.queryOptions({ input: { orderId } }));
  const [busy, setBusy] = useState(false);
  const [booking, setBooking] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [releaseId, setReleaseId] = useState<string | null>(null);
  const [pickupId, setPickupId] = useState<string | null>(null);
  const data = panel.data;
  if (!data || (!data.active && data.bookings.length === 0)) return null;

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
      await panel.refetch();
      onChanged();
    }
  }

  const canBook = data.active && canWrite && data.items.length > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          Delhivery
          <LivePill environment={data.environment} />
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {data.bookings.map((b) => {
          const beforePickup = b.status === "booked" && b.parcelStatus === "label_created";
          const pickup = canWrite && beforePickup && !b.pickupId;
          const cancel = canWrite && beforePickup;
          const status = b.courierStatus ?? b.parcelStatus?.replace(/_/g, " ");
          return (
            <div key={b.id} className="grid gap-2 rounded-md border border-border p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <p className="font-semibold text-foreground">
                  {BOOKING_TEXT[b.status]}
                  {b.waybill && b.status !== "failed" ? <span className="font-mono"> · {b.waybill}</span> : null}
                </p>
                <time dateTime={b.createdAt} className="text-xs text-muted-foreground">{when(b.createdAt)}</time>
              </div>
              {b.status === "booked" && status ? (
                <p className="rounded-md bg-primary/10 px-2.5 py-1.5 text-sm font-semibold capitalize text-foreground">{status}</p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                {b.paymentMode === "COD" ? `Cash on delivery ${formatMoney(b.codAmount, "INR")}` : "Prepaid"}
                {b.pickupId ? ` · Pickup ${b.pickupId}` : ""}
                {b.boxCount > 1 ? ` · ${b.boxCount} boxes` : ""}
                {b.environment === "test" ? " · Test parcel" : ""}
              </p>
              {b.lastError ? <p className="text-destructive">{b.lastError}</p> : null}
              {b.status === "booked" ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button size="sm" variant="outline" className="col-span-2" nativeButton={false} render={<Link to="/apps/delhivery/label/$bookingId" params={{ bookingId: b.id }} target="_blank" />}>
                    Label
                  </Button>
                  {pickup ? <Button size="sm" variant="outline" className={cancel ? undefined : "col-span-2"} disabled={busy} onClick={() => setPickupId(b.id)}>Request pickup</Button> : null}
                  {cancel ? <Button size="sm" variant="outline" className={pickup ? undefined : "col-span-2"} disabled={busy} onClick={() => setCancelId(b.id)}>Cancel parcel</Button> : null}
                </div>
              ) : null}
              {b.status === "unknown" && canWrite ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const res = await client.admin.delhivery.checkBooking({ bookingId: b.id });
                        if (res.found) toast.success("Delhivery has this parcel. It is now on the order.");
                        else toast.info("Delhivery does not show this parcel yet.");
                      })
                    }
                  >
                    Check with Delhivery
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => setReleaseId(b.id)}>Release</Button>
                </div>
              ) : null}
              {b.scans.length > 0 ? (
                <details>
                  <summary className="cursor-pointer text-xs font-semibold text-foreground">Tracking history ({b.scans.length})</summary>
                  <ol className="mt-2 ml-1.5 grid gap-2 border-l-2 border-border pl-3 text-xs">
                    {b.scans.map((s, i) => (
                      <li key={i}>
                        <p className="text-foreground">{s.message}</p>
                        <p className="text-muted-foreground">{s.location ? `${s.location} · ` : ""}{when(s.at)}</p>
                      </li>
                    ))}
                  </ol>
                </details>
              ) : null}
            </div>
          );
        })}

        {canBook && !data.connected ? (
          <p className="text-muted-foreground">
            <Link to="/apps/delhivery" className="underline">Finish connecting Delhivery</Link> to book this order.
          </p>
        ) : null}
        {canBook && data.connected && data.problem ? <p className="text-muted-foreground">{data.problem}.</p> : null}
        {canBook && data.connected && !data.problem ? (
          <Button size="sm" className="w-full" disabled={busy} onClick={() => setBooking(true)}>Create shipment</Button>
        ) : null}
        {canWrite && data.bookings.some((b) => b.status === "booked") ? (
          <Button size="sm" variant="outline" className="w-full" disabled={busy} onClick={() => void run(() => client.admin.delhivery.refresh({ orderId }))}>Refresh tracking</Button>
        ) : null}

        {booking ? <BookDialog orderId={orderId} data={data} onClose={() => setBooking(false)} run={run} busy={busy} /> : null}
        {pickupId ? <PickupDialog bookingId={pickupId} onClose={() => setPickupId(null)} run={run} busy={busy} /> : null}
        <ConfirmDialog
          open={cancelId !== null}
          onOpenChange={(o) => !o && setCancelId(null)}
          title="Cancel this parcel?"
          description="Delhivery is told not to collect it. The items can then be shipped again."
          confirmLabel="Cancel parcel"
          destructive
          pending={busy}
          onConfirm={() => {
            if (cancelId) void run(() => client.admin.delhivery.cancel({ bookingId: cancelId })).then(() => setCancelId(null));
          }}
        />
        <ConfirmDialog
          open={releaseId !== null}
          onOpenChange={(o) => !o && setReleaseId(null)}
          title="Release this booking?"
          description="Do this only after checking in your Delhivery account that no parcel was created. Booking again otherwise makes a second parcel."
          confirmLabel="Release"
          destructive
          pending={busy}
          onConfirm={() => {
            if (releaseId) void run(() => client.admin.delhivery.releaseBooking({ bookingId: releaseId })).then(() => setReleaseId(null));
          }}
        />
      </CardContent>
    </Card>
  );
}

type Run = (work: () => Promise<unknown>) => Promise<boolean>;

function BookDialog({ orderId, data, onClose, run, busy }: { orderId: string; data: DelhiveryOrderPanel; onClose: () => void; run: Run; busy: boolean }) {
  const cod = data.paymentMode === "COD";
  const [pickupPointId, setPickupPointId] = useState(data.pickupPoints.find((p) => p.id === data.quote?.pickupPointId)?.id ?? data.pickupPoints[0]?.id ?? "");
  const [mode, setMode] = useState(data.defaults.shippingMode);
  const [qty, setQty] = useState<Record<string, number>>(Object.fromEntries(data.items.map((i) => [i.orderItemId, i.quantity])));
  const [size, setSize] = useState<ParcelSize>(() => sizeStrings(data.defaults));
  const [extra, setExtra] = useState<ParcelSize[]>(() => data.defaults.extraBoxes.map(sizeStrings));
  const [notify, setNotify] = useState(true);
  const [charge, setCharge] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const chosen = data.items.filter((i) => (qty[i.orderItemId] ?? 0) > 0);
  const stale = () => {
    setCharge(null);
    setProblem("");
  };

  async function estimate() {
    stale();
    if ([size, ...extra].some((box) => Object.values(box).some((v) => !(Number(v) >= 1)))) return setProblem("Enter the weight and size of every box.");
    try {
      const pin = await client.admin.delhivery.checkPincode({ pincode: data.destinationPincode });
      if (!pin.serviceable || (cod ? !pin.cod : !pin.prepaid)) return setProblem(`Delhivery does not serve ${data.destinationPincode} for ${cod ? "cash on delivery" : "prepaid"} parcels.`);
      const res = await client.admin.delhivery.estimate({ pickupPointId, destinationPincode: data.destinationPincode, mode, ...parcelInput(size, extra) });
      setCharge(formatMoney(res.amountPaise, "INR"));
    } catch (err) {
      setProblem(errorMessage(err));
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pickupPointId) return void toast.error("Add a pickup address first");
    if (chosen.length === 0) return void toast.error("Choose at least one item");
    const ok = await run(async () => {
      const res = await client.admin.delhivery.book({
        orderId,
        pickupPointId,
        items: chosen.map((i) => ({ orderItemId: i.orderItemId, quantity: qty[i.orderItemId] ?? 0 })),
        ...parcelInput(size, extra),
        shippingMode: mode,
        notify,
      });
      if (res.status === "booked") toast.success(`Booked. Tracking number ${res.waybill}`);
      else toast.warning("Delhivery did not confirm. Use “Check with Delhivery” before trying again.");
    });
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Book with Delhivery <LivePill environment={data.environment} />
          </DialogTitle>
          <DialogDescription>
            {cod ? `Delhivery collects ${formatMoney(data.codAmount, "INR")} at the door. All items go in one shipment.` : "Prepaid: nothing is collected at the door."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="grid gap-3">
          {data.pickupPoints.length === 0 ? (
            <Alert role="alert">
              <Link to="/apps/delhivery" className="underline">Add a pickup address</Link> first.
            </Alert>
          ) : (
            <Field>
              <FieldLabel htmlFor="book-pickup">Collect from</FieldLabel>
              <SimpleSelect id="book-pickup" value={pickupPointId} onChange={(v) => { setPickupPointId(v); stale(); }} options={data.pickupPoints.map((p) => ({ value: p.id, label: p.name }))} />
            </Field>
          )}
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Items</legend>
            {data.items.map((i) => (
              <label key={i.orderItemId} className="flex items-center justify-between gap-3">
                <span>{i.title}{i.variant && i.variant !== "Default" ? ` (${i.variant})` : ""}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  className="h-9 w-20 rounded-md border border-border bg-background px-2 disabled:opacity-60"
                  min={0}
                  max={i.quantity}
                  disabled={cod}
                  value={String(qty[i.orderItemId] ?? 0)}
                  onChange={(e) => setQty({ ...qty, [i.orderItemId]: Number(e.target.value) })}
                />
              </label>
            ))}
          </fieldset>
          <ParcelBoxFields idPrefix="book" first={size} extra={extra} onChange={(first, rest) => { setSize(first); setExtra(rest); stale(); }} />
          <Field>
            <FieldLabel htmlFor="book-mode">Delivery speed</FieldLabel>
            <SimpleSelect id="book-mode" value={mode} onChange={(v) => { setMode(v === "Express" ? "Express" : "Surface"); stale(); }} options={[{ value: "Surface", label: "Surface" }, { value: "Express", label: "Express (by air)" }]} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={notify} onCheckedChange={(v) => setNotify(v === true)} />
            Email the customer when Delhivery picks it up
          </label>
          <div className="grid gap-1.5">
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" disabled={busy || !pickupPointId} onClick={() => void estimate()}>Check charge</Button>
              <output className={`flex h-9 items-center justify-center rounded-md border text-base font-semibold ${charge ? "border-primary bg-primary/10 text-foreground" : "border-dashed border-border text-muted-foreground"}`}>
                {charge ?? "Not checked"}
              </output>
            </div>
            {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
            <p className="text-xs text-muted-foreground">Delhivery&apos;s estimate, GST included. The final charge can differ.</p>
          </div>
          <div className="grid gap-2">
            <Button type="submit" className="w-full" disabled={busy || data.pickupPoints.length === 0}>{busy ? "Booking…" : "Book shipment"}</Button>
            <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={onClose}>Not now</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PickupDialog({ bookingId, onClose, run, busy }: { bookingId: string; onClose: () => void; run: Run; busy: boolean }) {
  // worked out once when the dialog opens
  const [days] = useState(() => pickupChoices(new Date()));
  const [date, setDate] = useState(days[0]?.date ?? "");
  const [slot, setSlot] = useState(days[0]?.slots[0] ?? PICKUP_SLOTS[0].time);
  const slots = days.find((d) => d.date === date)?.slots ?? [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (await run(() => client.admin.delhivery.requestPickup({ bookingId, date, time: slot }))) {
      toast.success("Pickup requested");
      onClose();
    }
  }

  const tile = "flex cursor-pointer items-center gap-2 rounded-md border border-border p-2.5 has-[[data-checked]]:border-primary has-[[data-checked]]:bg-primary/10";

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request a pickup</DialogTitle>
          <DialogDescription>One request covers every parcel waiting at this pickup address. Keep the label pasted on the parcel.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="grid gap-3">
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Pickup date</legend>
            <RadioGroup
              value={date}
              onValueChange={(v) => {
                const next = days.find((d) => d.date === v);
                setDate(String(v));
                if (next && !next.slots.includes(slot)) setSlot(next.slots[0] ?? slot);
              }}
              className="grid grid-cols-3 gap-2"
            >
              {days.map((d) => (
                <label key={d.date} className={tile}>
                  <RadioGroupItem value={d.date} />
                  {d.label}
                </label>
              ))}
            </RadioGroup>
          </fieldset>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Pickup slot</legend>
            <RadioGroup value={slot} onValueChange={(v) => setSlot(String(v))} className="grid grid-cols-2 gap-2">
              {PICKUP_SLOTS.filter((s) => slots.includes(s.time)).map((s) => (
                <label key={s.time} className={tile}>
                  <RadioGroupItem value={s.time} />
                  {s.label}
                </label>
              ))}
            </RadioGroup>
          </fieldset>
          <div className="grid gap-2">
            <Button type="submit" className="w-full" disabled={busy || !date}>Request pickup</Button>
            <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={onClose}>Not now</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
