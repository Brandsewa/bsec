import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  FieldLabel,
  Input,
  PageContainer,
  PageHeader,
  PageSkeleton,
  SimpleSelect,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@bs/ui";
import type { BookingClass, ClassBooking, ClassSession } from "@bs/contracts";
import { formatMoney } from "@bs/contracts/money";
import { client, orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";

export const Route = createFileRoute("/_store/apps/bookings")({
  pendingComponent: () => <PageSkeleton />,
  component: BookingsPage,
});

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromIso = (v: string) => (v ? new Date(`${v}T00:00:00`) : undefined);
/** Merchant times are always the store's time zone. */
const when = (iso: string, timeZone: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) =>
  new Intl.DateTimeFormat(undefined, { timeZone, ...opts }).format(new Date(iso));

function useRefresh() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: orpc.admin.bookings.key() });
}

/** Runs one change and says how it went. */
function useAction() {
  const refresh = useRefresh();
  return async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      toast.success(done);
      refresh();
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    }
  };
}

function BookingsPage() {
  const apps = useQuery(orpc.admin.apps.list.queryOptions());
  const app = apps.data?.find((a) => a.key === "bookings");
  const on = Boolean(app?.installed && app.status === "installed" && !app.suspended);
  const classes = useQuery({ ...orpc.admin.bookings.classes.queryOptions(), enabled: on });

  if (apps.isLoading || (on && classes.isLoading)) return <PageSkeleton />;
  if (!on) {
    return (
      <PageContainer>
        <PageHeader title="Bookings" description="Sell online classes with limited places." />
        <Alert role="alert">
          Bookings is not switched on for this store. <Link to="/apps" className="font-medium underline">Open the Apps page</Link> to switch it on.
        </Alert>
      </PageContainer>
    );
  }
  if (classes.isError || !classes.data) return <PageContainer><Alert variant="destructive">{errorMessage(classes.error)}</Alert></PageContainer>;
  const { timezone } = classes.data;

  return (
    <PageContainer size="full">
      <PageHeader title="Bookings" description={`Online classes, their dates and who is coming. Times are in your store's time zone (${timezone}).`} />
      <Tabs defaultValue="calendar">
        <TabsList>
          <TabsTrigger value="calendar">Calendar</TabsTrigger>
          <TabsTrigger value="classes">Classes</TabsTrigger>
          <TabsTrigger value="bookings">Bookings</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>
        <TabsContent value="calendar" className="mt-4">
          <Calendar timezone={timezone} />
        </TabsContent>
        <TabsContent value="classes" className="mt-4">
          <Classes classes={classes.data.classes} timezone={timezone} />
        </TabsContent>
        <TabsContent value="bookings" className="mt-4">
          <BookingList timezone={timezone} />
        </TabsContent>
        <TabsContent value="settings" className="mt-4">
          <Settings settings={(app?.settings ?? {}) as { cancelLimitHours?: number; reminderHours?: number }} />
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}

/** Two weeks of dates at a time, grouped by day. */
function Calendar({ timezone }: { timezone: string }) {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<ClassSession | null>(null);
  const [start] = useState(() => new Date(new Date().setHours(0, 0, 0, 0)));
  const from = new Date(start.getTime() + offset * 14 * 86_400_000);
  const to = new Date(from.getTime() + 14 * 86_400_000);
  const query = useQuery(orpc.admin.bookings.sessions.queryOptions({ input: { from: from.toISOString(), to: to.toISOString() } }));
  const days = new Map<string, ClassSession[]>();
  for (const s of query.data?.sessions ?? []) {
    const day = when(s.startsAt, timezone, { weekday: "long", day: "numeric", month: "long" });
    days.set(day, [...(days.get(day) ?? []), s]);
  }
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => setOffset((o) => o - 1)}>Previous</Button>
        <Button variant="outline" size="sm" onClick={() => setOffset(0)}>Today</Button>
        <Button variant="outline" size="sm" onClick={() => setOffset((o) => o + 1)}>Next</Button>
        <p className="text-sm text-muted-foreground" aria-live="polite">{`${when(from.toISOString(), timezone, { day: "numeric", month: "short" })} to ${when(new Date(to.getTime() - 1).toISOString(), timezone, { day: "numeric", month: "short" })}`}</p>
      </div>
      {query.isError ? <Alert variant="destructive">{errorMessage(query.error)}</Alert> : null}
      {days.size === 0 && !query.isLoading ? <EmptyState title="No classes in these two weeks" description="Add a class, or move to another fortnight." /> : null}
      {[...days].map(([day, sessions]) => (
        <section key={day}>
          <h2 className="mb-1.5 text-sm font-semibold text-foreground">{day}</h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {sessions.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => setOpen(s)} className="flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 text-left text-sm hover:bg-muted">
                  <span>
                    <span className="block font-medium text-foreground">{when(s.startsAt, timezone, { hour: "2-digit", minute: "2-digit" })} · {s.productTitle}</span>
                    <span className="text-muted-foreground">{s.durationMinutes} min</span>
                  </span>
                  {s.status === "cancelled" ? <Badge variant="destructive">Cancelled</Badge> : <Badge variant={s.taken >= s.capacity ? "default" : "outline"}>{s.taken} / {s.capacity}</Badge>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {open ? <SessionDialog session={open} timezone={timezone} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function SessionDialog({ session, timezone, onClose }: { session: ClassSession; timezone: string; onClose: () => void }) {
  const act = useAction();
  const [confirm, setConfirm] = useState(false);
  const attendees = useQuery(orpc.admin.bookings.list.queryOptions({ input: { sessionId: session.id } }));
  const rows = (attendees.data?.bookings ?? []).filter((b) => b.status !== "cancelled");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{session.productTitle}</DialogTitle>
          <DialogDescription>{when(session.startsAt, timezone)} · {session.taken} of {session.capacity} places taken</DialogDescription>
        </DialogHeader>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{attendees.isLoading ? "Loading attendees..." : "Nobody has booked yet."}</p>
        ) : (
          <ul className="grid gap-2 text-sm">
            {rows.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3">
                <span>
                  <span className="block font-medium">{b.customerName || b.customerEmail}</span>
                  <span className="text-muted-foreground">{b.customerEmail}</span>
                </span>
                <span className="text-right text-muted-foreground">
                  {b.places} {b.places === 1 ? "place" : "places"}
                  {b.status === "held" ? " · awaiting payment" : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          {session.status === "scheduled" && new Date(session.startsAt) > new Date() ? (
            <Button variant="outline" onClick={() => setConfirm(true)}>Cancel this class</Button>
          ) : null}
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
        <ConfirmDialog
          open={confirm}
          onOpenChange={setConfirm}
          title="Cancel this class?"
          description="Everyone booked is emailed. Paid places wait for you to approve their refunds."
          confirmLabel="Cancel class"
          destructive
          onConfirm={() => void act(() => client.admin.bookings.cancelSession({ id: session.id }), "Class cancelled").then((ok) => ok && onClose())}
        />
      </DialogContent>
    </Dialog>
  );
}

function Classes({ classes, timezone }: { classes: BookingClass[]; timezone: string }) {
  const act = useAction();
  const [editing, setEditing] = useState<BookingClass | "new" | null>(null);
  const [adding, setAdding] = useState<BookingClass | null>(null);
  const [archiving, setArchiving] = useState<BookingClass | null>(null);
  return (
    <div className="grid gap-3">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setEditing("new")}>Add class</Button>
      </div>
      {classes.length === 0 ? (
        <EmptyState title="No classes yet" description="Create a product for the class with its price, then add the class here." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Class</TableHead>
                <TableHead>When</TableHead>
                <TableHead>Places</TableHead>
                <TableHead>Status</TableHead>
                <TableHead><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {classes.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.productTitle}</TableCell>
                  <TableCell>{c.weekly ? `${c.weekly.weekdays.map((d) => DAYS[d - 1]).join(", ")} at ${c.weekly.time}` : "One-off dates"} · {c.durationMinutes} min</TableCell>
                  <TableCell>{c.capacity}</TableCell>
                  <TableCell>{c.status === "active" ? <Badge variant="secondary">On sale</Badge> : <Badge variant="outline">Archived</Badge>}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setAdding(c)} disabled={c.status !== "active"}>Add date</Button>
                      <Button variant="ghost" size="sm" onClick={() => setEditing(c)}>Edit</Button>
                      <Button variant="ghost" size="sm" onClick={() => setArchiving(c)} disabled={c.status !== "active"}>Archive</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {editing ? <ClassDialog existing={editing === "new" ? null : editing} timezone={timezone} onClose={() => setEditing(null)} /> : null}
      {adding ? <SessionForm cls={adding} onClose={() => setAdding(null)} /> : null}
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title="Stop selling this class?"
        description="Dates already booked still run."
        confirmLabel="Archive"
        onConfirm={() => {
          if (archiving) void act(() => client.admin.bookings.archiveClass({ id: archiving.id }), "Class archived").then(() => setArchiving(null));
        }}
      />
    </div>
  );
}

function SessionForm({ cls, onClose }: { cls: BookingClass; onClose: () => void }) {
  const act = useAction();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("18:00");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Add a date</DialogTitle>
          <DialogDescription>{cls.productTitle}, in {cls.timezone}.</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="session-date">Date</FieldLabel>
          <DatePicker id="session-date" value={fromIso(date)} min={new Date()} onChange={(d) => setDate(d ? isoDate(d) : "")} />
        </Field>
        <Field>
          <FieldLabel htmlFor="session-time">Start time</FieldLabel>
          <Input id="session-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!date || !time} onClick={() => void act(() => client.admin.bookings.addSession({ classId: cls.id, date, time }), "Date added").then((ok) => ok && onClose())}>Add date</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function todayInZone(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function ClassDialog({ existing, timezone, onClose }: { existing: BookingClass | null; timezone: string; onClose: () => void }) {
  const refresh = useRefresh();
  const products = useQuery(orpc.admin.products.list.queryOptions({ input: { limit: 100 } }));
  const [productId, setProductId] = useState(existing?.productId ?? "");
  const detail = useQuery({ ...orpc.admin.products.get.queryOptions({ input: { id: productId } }), enabled: Boolean(productId) });
  const [joinUrl, setJoinUrl] = useState(existing?.joinUrl ?? "");
  const [duration, setDuration] = useState(String(existing?.durationMinutes ?? 60));
  const [capacity, setCapacity] = useState(String(existing?.capacity ?? 10));
  const [repeats, setRepeats] = useState(existing ? Boolean(existing.weekly) : true);
  const [weekdays, setWeekdays] = useState<number[]>(existing?.weekly?.weekdays ?? [1]);
  const [time, setTime] = useState(existing?.weekly?.time ?? "18:00");
  const [startsOn, setStartsOn] = useState(existing?.weekly?.startsOn ?? todayInZone(timezone));
  const [endsOn, setEndsOn] = useState(existing?.weekly?.endsOn ?? "");
  const [passVariantId, setPass] = useState(existing?.passVariantId ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation(
    orpc.admin.bookings.saveClass.mutationOptions({
      onSuccess: (saved) => {
        toast.success(saved.restored ? "Class restored" : "Class saved");
        refresh();
        onClose();
      },
    }),
  );
  const variants = detail.data?.variants ?? [];
  const productOptions = (products.data?.items ?? []).map((p) => ({ value: p.id, label: p.title }));

  function validateAndSave() {
    const next: Record<string, string> = {};
    if (!productId) next.product = "Choose a product.";
    const trimmedUrl = joinUrl.trim();
    if (!trimmedUrl) next.url = "Enter a joining link starting with https://.";
    else if (!trimmedUrl.startsWith("https://")) next.url = "The joining link must start with https://.";
    else {
      try {
        new URL(trimmedUrl);
      } catch {
        next.url = "Enter a valid web address starting with https://.";
      }
    }
    const durNum = Number(duration);
    if (!Number.isInteger(durNum) || durNum < 5 || durNum > 1440) next.length = "Enter a length between 5 and 1440 minutes.";
    const capNum = Number(capacity);
    if (!Number.isInteger(capNum) || capNum < 1) next.places = "Enter at least 1 place.";
    if (repeats) {
      if (weekdays.length === 0) next.weekdays = "Choose at least one weekday.";
      if (!time) next.time = "Choose a start time.";
      if (!startsOn) next.from = "Choose a first date.";
      else if (startsOn !== existing?.weekly?.startsOn && startsOn < todayInZone(timezone)) {
        next.from = "The first date cannot be in the past.";
      }
      if (endsOn && startsOn && endsOn < startsOn) next.to = "The last date is before the first.";
    }
    setErrors(next);
    const firstKey = Object.keys(next)[0];
    if (firstKey) {
      const targetId = firstKey === "weekdays" ? "class-weekdays" : `class-${firstKey}`;
      document.getElementById(targetId)?.focus();
      return;
    }
    save.mutate({
      ...(existing ? { id: existing.id } : {}),
      productId,
      joinUrl: trimmedUrl,
      durationMinutes: durNum,
      capacity: capNum,
      passVariantId: repeats && passVariantId ? passVariantId : null,
      weekly: repeats ? { time, weekdays, startsOn, endsOn: endsOn || null } : null,
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit class" : "Add class"}</DialogTitle>
          <DialogDescription>The product gives the price and the page shoppers book from.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {save.isError ? <Alert variant="destructive">{errorMessage(save.error)}</Alert> : null}
          <Field>
            <FieldLabel htmlFor="class-product">Product</FieldLabel>
            <SimpleSelect id="class-product" value={productId} onChange={(v) => { setProductId(v); setPass(""); setErrors((e) => ({ ...e, product: "" })); }} options={existing ? [{ value: existing.productId, label: existing.productTitle }] : productOptions} placeholder="Choose a product" disabled={Boolean(existing)} />
            {errors.product ? <p role="alert" className="text-xs text-destructive">{errors.product}</p> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor="class-url">Joining link (Zoom or any other)</FieldLabel>
            <Input id="class-url" type="url" inputMode="url" placeholder="https://" value={joinUrl} aria-invalid={Boolean(errors.url) || undefined} onChange={(e) => { setJoinUrl(e.target.value); setErrors((err) => ({ ...err, url: "" })); }} />
            {errors.url ? <p role="alert" className="text-xs text-destructive">{errors.url}</p> : <p className="text-xs text-muted-foreground">Sent only to people who booked.</p>}
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="class-length">Length (minutes)</FieldLabel>
              <Input id="class-length" type="number" min={5} max={1440} value={duration} aria-invalid={Boolean(errors.length) || undefined} onChange={(e) => { setDuration(e.target.value); setErrors((err) => ({ ...err, length: "" })); }} />
              {errors.length ? <p role="alert" className="text-xs text-destructive">{errors.length}</p> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="class-places">Places per date</FieldLabel>
              <Input id="class-places" type="number" min={1} value={capacity} aria-invalid={Boolean(errors.places) || undefined} onChange={(e) => { setCapacity(e.target.value); setErrors((err) => ({ ...err, places: "" })); }} />
              {errors.places ? <p role="alert" className="text-xs text-destructive">{errors.places}</p> : null}
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={repeats} onCheckedChange={(v) => setRepeats(v === true)} />
            Repeats every week
          </label>
          {repeats ? (
            <>
              <fieldset id="class-weekdays" tabIndex={-1} className="flex flex-wrap gap-3 text-sm">
                <legend className="mb-1 font-medium">On</legend>
                {DAYS.map((d, i) => (
                  <label key={d} className="flex items-center gap-1.5">
                    <Checkbox checked={weekdays.includes(i + 1)} onCheckedChange={(v) => { setWeekdays((w) => (v === true ? [...w, i + 1] : w.filter((x) => x !== i + 1))); setErrors((err) => ({ ...err, weekdays: "" })); }} />
                    {d}
                  </label>
                ))}
                {errors.weekdays ? <p role="alert" className="w-full text-xs text-destructive">{errors.weekdays}</p> : null}
              </fieldset>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="class-time">Start time</FieldLabel>
                  <Input id="class-time" type="time" value={time} aria-invalid={Boolean(errors.time) || undefined} onChange={(e) => { setTime(e.target.value); setErrors((err) => ({ ...err, time: "" })); }} />
                  {errors.time ? <p role="alert" className="text-xs text-destructive">{errors.time}</p> : null}
                </Field>
                <Field>
                  <FieldLabel htmlFor="class-from">First date</FieldLabel>
                  <DatePicker id="class-from" value={fromIso(startsOn)} onChange={(d) => { setStartsOn(d ? isoDate(d) : ""); setErrors((err) => ({ ...err, from: "" })); }} />
                  {errors.from ? <p role="alert" className="text-xs text-destructive">{errors.from}</p> : null}
                </Field>
                <Field>
                  <FieldLabel htmlFor="class-to">Last date (optional)</FieldLabel>
                  <DatePicker id="class-to" value={fromIso(endsOn)} onChange={(d) => { setEndsOn(d ? isoDate(d) : ""); setErrors((err) => ({ ...err, to: "" })); }} placeholder="No end" />
                  {errors.to ? <p role="alert" className="text-xs text-destructive">{errors.to}</p> : null}
                </Field>
              </div>
              {variants.length > 1 ? (
                <Field>
                  <FieldLabel htmlFor="class-pass">Monthly pass</FieldLabel>
                  <SimpleSelect id="class-pass" value={passVariantId || "none"} onChange={(v) => setPass(v === "none" ? "" : v)} options={[{ value: "none", label: "No monthly pass" }, ...variants.map((v) => ({ value: v.id, label: v.title }))]} />
                  <p className="text-xs text-muted-foreground">The chosen variant books every class for one month, paid up front. It does not renew by itself.</p>
                </Field>
              ) : (
                <p className="text-xs text-muted-foreground">To sell a monthly pass, give the product a second variant with the pass price.</p>
              )}
            </>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.isPending} onClick={validateAndSave}>
            {save.isPending ? "Saving..." : "Save class"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BookingList({ timezone }: { timezone: string }) {
  const act = useAction();
  const [refunds, setRefunds] = useState(false);
  const query = useQuery(orpc.admin.bookings.list.queryOptions({ input: refunds ? { refunds: true } : {} }));
  const [deciding, setDeciding] = useState<{ row: ClassBooking; approve: boolean } | null>(null);
  const rows = query.data?.bookings ?? [];
  return (
    <div className="grid gap-3">
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={refunds} onCheckedChange={(v) => setRefunds(v === true)} />
        Only refunds waiting for me
      </label>
      {query.isError ? <Alert variant="destructive">{errorMessage(query.error)}</Alert> : null}
      {rows.length === 0 && !query.isLoading ? (
        <EmptyState title={refunds ? "No refunds are waiting" : "No bookings yet"} description="Bookings appear here as customers pay." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead>Class</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Order</TableHead>
                <TableHead>Status</TableHead>
                <TableHead><span className="sr-only">Refund</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((b) => (
                <TableRow key={b.id}>
                  <TableCell>{b.customerName || b.customerEmail}</TableCell>
                  <TableCell>{b.productTitle}{b.pass ? " · pass" : ""}{b.places > 1 ? ` · ${b.places} places` : ""}</TableCell>
                  <TableCell>{when(b.startsAt, timezone)}</TableCell>
                  <TableCell>
                    <Link to="/orders/$orderId" params={{ orderId: b.orderId }} className="underline">{b.orderNumber}</Link>
                  </TableCell>
                  <TableCell>
                    <Badge variant={b.status === "confirmed" ? "secondary" : b.status === "held" ? "outline" : "destructive"}>{b.status === "held" ? "Awaiting payment" : b.status === "confirmed" ? "Confirmed" : "Cancelled"}</Badge>
                    {b.refundStatus !== "none" ? <span className="ml-2 text-xs text-muted-foreground">Refund {b.refundStatus}</span> : null}
                  </TableCell>
                  <TableCell>
                    {b.refundStatus === "requested" ? (
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="outline" onClick={() => setDeciding({ row: b, approve: true })}>Refund {formatMoney(b.amount, b.currency)}</Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeciding({ row: b, approve: false })}>Decline</Button>
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <ConfirmDialog
        open={deciding !== null}
        onOpenChange={(o) => !o && setDeciding(null)}
        title={deciding?.approve ? "Approve this refund?" : "Decline this refund?"}
        description={deciding ? (deciding.approve ? `${formatMoney(deciding.row.amount, deciding.row.currency)} is refunded on order ${deciding.row.orderNumber}.` : "The booking stays cancelled and nothing is paid back.") : ""}
        confirmLabel={deciding?.approve ? "Approve refund" : "Decline"}
        onConfirm={() => {
          if (deciding) void act(() => client.admin.bookings.decideRefund({ id: deciding.row.id, approve: deciding.approve }), deciding.approve ? "Refund approved" : "Refund declined").then(() => setDeciding(null));
        }}
      />
    </div>
  );
}

function Settings({ settings }: { settings: { cancelLimitHours?: number; reminderHours?: number } }) {
  const qc = useQueryClient();
  const [cancel, setCancel] = useState(String(settings.cancelLimitHours ?? 24));
  const [reminder, setReminder] = useState(String(settings.reminderHours ?? 24));
  const save = async () => {
    try {
      await client.admin.apps.updateSettings({ key: "bookings", settings: { cancelLimitHours: Number(cancel), reminderHours: Number(reminder) } });
      toast.success("Settings saved");
      void qc.invalidateQueries({ queryKey: orpc.admin.apps.key() });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <div className="grid max-w-md gap-3">
      <Field>
        <FieldLabel htmlFor="cancel-limit">Customers can cancel or move a booking until (hours before)</FieldLabel>
        <Input id="cancel-limit" type="number" min={0} max={720} value={cancel} onChange={(e) => setCancel(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="reminder-hours">Send the reminder (hours before)</FieldLabel>
        <Input id="reminder-hours" type="number" min={1} max={168} value={reminder} onChange={(e) => setReminder(e.target.value)} />
      </Field>
      <div>
        <Button size="sm" onClick={() => void save()}>Save changes</Button>
      </div>
    </div>
  );
}
