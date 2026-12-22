import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, ConfirmDialog, DatePicker, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, SimpleSelect, toast } from "@bs/ui";
import { formatMoney } from "@bs/contracts/money";
import type { DelhiveryBooking, DelhiveryOrderPanel } from "@bs/contracts";
import { client, orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";

const BOOKING_TEXT: Record<DelhiveryBooking["status"], string> = {
  booking: "Booking…",
  unknown: "Not confirmed",
  booked: "Booked",
  failed: "Not booked",
  cancelled: "Cancelled",
};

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
        <CardTitle>Delhivery ({data.environment === "live" ? "live" : "test mode"})</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {data.bookings.map((b) => (
          <div key={b.id} className="grid gap-1.5 rounded-md border border-border p-3">
            <p className="font-medium text-foreground">
              {b.environment === "test" ? "Test · " : ""}
              {BOOKING_TEXT[b.status]}
              {b.waybill && b.status !== "failed" ? ` · ${b.waybill}` : ""}
            </p>
            <p className="text-muted-foreground">
              {b.paymentMode === "COD" ? `Cash on delivery ${formatMoney(b.codAmount, "INR")}` : "Prepaid"}
              {b.courierStatus ? ` · ${b.courierStatus}` : ""}
              {b.pickupId ? ` · Pickup ${b.pickupId}` : ""}
            </p>
            {b.lastError ? <p className="text-destructive">{b.lastError}</p> : null}
            <div className="flex flex-wrap gap-2">
              {b.status === "booked" ? (
                <>
                  <Button size="sm" variant="outline" nativeButton={false} render={<Link to="/apps/delhivery/label/$bookingId" params={{ bookingId: b.id }} />}>Label</Button>
                  {canWrite && b.parcelStatus === "label_created" && !b.pickupId ? <Button size="sm" variant="outline" disabled={busy} onClick={() => setPickupId(b.id)}>Request pickup</Button> : null}
                  {canWrite && b.parcelStatus === "label_created" ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => setCancelId(b.id)}>Cancel parcel</Button> : null}
                </>
              ) : null}
              {b.status === "unknown" && canWrite ? (
                <>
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
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setReleaseId(b.id)}>Release</Button>
                </>
              ) : null}
            </div>
          </div>
        ))}

        {canBook && !data.connected ? (
          <p className="text-muted-foreground">
            <Link to="/apps/delhivery" className="underline">Finish connecting Delhivery</Link> to book this order.
          </p>
        ) : null}
        {canBook && data.connected && data.problem ? <p className="text-muted-foreground">{data.problem}.</p> : null}
        <div className="flex flex-wrap gap-2">
          {canBook && data.connected && !data.problem ? (
            <Button size="sm" disabled={busy} onClick={() => setBooking(true)}>Book with Delhivery</Button>
          ) : null}
          {canWrite && data.bookings.some((b) => b.status === "booked") ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => client.admin.delhivery.refresh({ orderId }))}>Refresh tracking</Button>
          ) : null}
        </div>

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
  const [pickupPointId, setPickupPointId] = useState(data.pickupPoints[0]?.id ?? "");
  const [mode, setMode] = useState(data.defaults.shippingMode);
  const [qty, setQty] = useState<Record<string, number>>(Object.fromEntries(data.items.map((i) => [i.orderItemId, i.quantity])));
  const [size, setSize] = useState({
    weightGrams: String(data.defaults.weightGrams),
    lengthCm: String(data.defaults.lengthCm),
    breadthCm: String(data.defaults.breadthCm),
    heightCm: String(data.defaults.heightCm),
  });
  const [notify, setNotify] = useState(true);
  const [quote, setQuote] = useState<string | null>(null);
  const chosen = data.items.filter((i) => (qty[i.orderItemId] ?? 0) > 0);

  async function estimate() {
    try {
      const pin = await client.admin.delhivery.checkPincode({ pincode: data.destinationPincode });
      if (!pin.serviceable) return setQuote(`Delhivery does not deliver to ${data.destinationPincode}.`);
      if (cod && !pin.cod) return setQuote(`Delhivery does not collect cash at ${data.destinationPincode}.`);
      const res = await client.admin.delhivery.estimate({ pickupPointId, destinationPincode: data.destinationPincode, weightGrams: Number(size.weightGrams), mode });
      setQuote(`Estimated Delhivery charge: ${formatMoney(res.amountPaise, "INR")}. The final charge can differ.`);
    } catch (err) {
      setQuote(errorMessage(err));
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
        weightGrams: Number(size.weightGrams),
        lengthCm: Number(size.lengthCm),
        breadthCm: Number(size.breadthCm),
        heightCm: Number(size.heightCm),
        shippingMode: mode,
        notify,
      });
      if (res.status === "booked") toast.success(`Booked. Tracking number ${res.waybill}`);
      else toast.warning("Delhivery did not confirm. Use “Check with Delhivery” before trying again.");
    });
    if (ok) onClose();
  }

  const sizes = [
    ["weightGrams", "Weight (g)", 50_000],
    ["lengthCm", "Length (cm)", 200],
    ["breadthCm", "Width (cm)", 200],
    ["heightCm", "Height (cm)", 200],
  ] as const;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Book with Delhivery</DialogTitle>
          <DialogDescription>
            {cod ? `Delhivery collects ${formatMoney(data.codAmount, "INR")} at the door. All items go in one parcel.` : "Prepaid: nothing is collected at the door."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="grid gap-3">
          {data.environment === "live" ? (
            <Alert role="alert" className="border-destructive/50 text-destructive">
              Live: this creates a real parcel and can cost real money.
            </Alert>
          ) : null}
          {data.pickupPoints.length === 0 ? (
            <Alert role="alert">
              <Link to="/apps/delhivery" className="underline">Add a pickup address</Link> first.
            </Alert>
          ) : (
            <Field id="book-pickup" label="Collect from">
              <SimpleSelect id="book-pickup" value={pickupPointId} onChange={setPickupPointId} options={data.pickupPoints.map((p) => ({ value: p.id, label: p.name }))} />
            </Field>
          )}
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Items</legend>
            {data.items.map((i) => (
              <label key={i.orderItemId} className="flex items-center justify-between gap-3">
                <span>{i.title}{i.variant && i.variant !== "Default" ? ` (${i.variant})` : ""}</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  className="w-20"
                  min={0}
                  max={i.quantity}
                  disabled={cod}
                  value={String(qty[i.orderItemId] ?? 0)}
                  onChange={(e) => setQty({ ...qty, [i.orderItemId]: Number(e.target.value) })}
                />
              </label>
            ))}
          </fieldset>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {sizes.map(([key, label, max]) => (
              <Field key={key} id={`book-${key}`} label={label}>
                <Input id={`book-${key}`} type="number" inputMode="numeric" min={1} max={max} step={1} required value={size[key]} onChange={(e) => { setSize({ ...size, [key]: e.target.value }); setQuote(null); }} />
              </Field>
            ))}
          </div>
          <Field id="book-mode" label="Delivery speed">
            <SimpleSelect id="book-mode" value={mode} onChange={(v) => { setMode(v === "Express" ? "Express" : "Surface"); setQuote(null); }} options={[{ value: "Surface", label: "Surface" }, { value: "Express", label: "Express (by air)" }]} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={notify} onCheckedChange={(v) => setNotify(v === true)} />
            Email the customer when Delhivery picks it up
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" disabled={busy || !pickupPointId} onClick={() => void estimate()}>Check charge</Button>
            <p role="status" className="text-sm text-muted-foreground">{quote}</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Not now</Button>
            <Button type="submit" disabled={busy || data.pickupPoints.length === 0}>{busy ? "Booking…" : data.environment === "live" ? "Book real parcel" : "Book parcel"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PickupDialog({ bookingId, onClose, run, busy }: { bookingId: string; onClose: () => void; run: Run; busy: boolean }) {
  // tomorrow, worked out once when the dialog opens
  const [date, setDate] = useState<Date | undefined>(() => new Date(Date.now() + 86_400_000));
  const [time, setTime] = useState("14:00");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!date) return void toast.error("Pick a date");
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    if (await run(() => client.admin.delhivery.requestPickup({ bookingId, date: day, time }))) {
      toast.success("Pickup requested");
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request a pickup</DialogTitle>
          <DialogDescription>Delhivery allows one open request per pickup address. It covers every parcel waiting there.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="grid gap-3">
          <Field id="pickup-date" label="Date">
            <DatePicker id="pickup-date" value={date} onChange={setDate} min={new Date()} />
          </Field>
          <Field id="pickup-time" label="Time">
            <Input id="pickup-time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Not now</Button>
            <Button type="submit" disabled={busy}>Request pickup</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
