import { useState, type FormEvent, type ReactNode } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Alert, Badge, Button, Checkbox, ConfirmDialog, EmptyState, Field, Input, PageContainer, PageHeader, PageSkeleton, SimpleSelect, toast } from "@bs/ui";
import type { DelhiveryOverview } from "@bs/contracts";
import { client, orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";

export const Route = createFileRoute("/_store/apps/delhivery")({
  pendingComponent: () => <PageSkeleton />,
  component: DelhiveryPage,
});

function DelhiveryPage() {
  const apps = useQuery(orpc.admin.apps.list.queryOptions());
  const app = apps.data?.find((a) => a.key === "delhivery");
  const on = !!app && app.installed && app.status === "installed" && !app.suspended;
  const overview = useQuery({ ...orpc.admin.delhivery.overview.queryOptions(), enabled: on });

  if (apps.isLoading || (on && overview.isLoading)) return <PageSkeleton />;
  return (
    <PageContainer>
      <PageHeader title="Delhivery" description="Book parcels with your own Delhivery account. Tracking updates by itself." />
      {!on ? (
        <Alert role="alert">
          Delhivery is not switched on for this store. <Link to="/apps" className="font-medium underline">Open the Apps page</Link>.
        </Alert>
      ) : !overview.data ? (
        <EmptyState title="Could not load Delhivery" description={errorMessage(overview.error)} action={<Button onClick={() => void overview.refetch()}>Try again</Button>} />
      ) : (
        <div className="grid max-w-2xl gap-5">
          <Mode data={overview.data} reload={() => void overview.refetch()} />
          {/* keyed so typed values never carry over from one account to the other */}
          <Connection key={`c-${overview.data.settings.environment}`} data={overview.data} reload={() => void overview.refetch()} />
          <PickupPoints key={`p-${overview.data.settings.environment}`} data={overview.data} reload={() => void overview.refetch()} />
          <Defaults data={overview.data} reload={() => void overview.refetch()} />
        </div>
      )}
    </PageContainer>
  );
}

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-background p-5">
      <h2 className="mb-3 text-sm font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

/** Runs one action with a busy flag and the server's message on failure. */
function useAction(reload: () => void) {
  const [busy, setBusy] = useState(false);
  return {
    busy,
    async run(work: () => Promise<unknown>, done?: string) {
      setBusy(true);
      try {
        await work();
        if (done) toast.success(done);
        reload();
        return true;
      } catch (err) {
        toast.error(errorMessage(err));
        return false;
      } finally {
        setBusy(false);
      }
    },
  };
}

function Mode({ data, reload }: { data: DelhiveryOverview; reload: () => void }) {
  const { busy, run } = useAction(reload);
  const [confirming, setConfirming] = useState(false);
  const live = data.settings.environment === "live";
  const set = (environment: "test" | "live") => run(() => client.admin.apps.updateSettings({ key: "delhivery", settings: { ...data.settings, environment } }), environment === "live" ? "Live mode is on" : "Test mode is on");

  return (
    <Box title="Mode">
      <Alert role={live ? "alert" : undefined} className={live ? "border-destructive/50 text-destructive" : undefined}>
        {live
          ? "Live: bookings create real parcels, Delhivery can charge your account and a courier can be sent to you."
          : "Test: parcels go to Delhivery's test system only. Nothing is collected and nothing is charged."}
      </Alert>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="mt-3"
        disabled={busy}
        onClick={() => (live ? void set("test") : setConfirming(true))}
      >
        {live ? "Switch to test" : "Switch to live"}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Switch Delhivery to live?"
        description="From now on, booking a parcel creates a real shipment that can cost real money, and cash on delivery is really collected. The live account needs its own token, client name and pickup address."
        confirmLabel="Switch to live"
        destructive
        pending={busy}
        onConfirm={() => void set("live").then(() => setConfirming(false))}
      />
    </Box>
  );
}

function Connection({ data, reload }: { data: DelhiveryOverview; reload: () => void }) {
  const { busy, run } = useAction(reload);
  const [token, setToken] = useState("");
  const environment = data.settings.environment;
  const live = environment === "live";
  const tokenSet = live ? data.liveTokenSet : data.tokenSet;
  const [clientName, setClientName] = useState(live ? data.settings.liveClientName : data.settings.clientName);
  const [removing, setRemoving] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      if (token.trim()) await client.admin.delhivery.saveToken({ token: token.trim(), environment });
      await client.admin.apps.updateSettings({ key: "delhivery", settings: { ...data.settings, [live ? "liveClientName" : "clientName"]: clientName.trim() } });
      setToken("");
    }, "Saved");
  }

  async function test() {
    await run(async () => {
      const res = await client.admin.delhivery.testConnection();
      if (res.ok) toast.success(res.message);
      else toast.info(res.message);
    });
  }

  return (
    <Box title="Account">
      <form onSubmit={(e) => void save(e)} className="grid gap-3">
        <Field id="dlv-token" label={live ? "Live API token" : "Test API token"} hint={tokenSet ? "A token is saved. Type a new one only to replace it." : "Delhivery gives you this. It is stored encrypted and never shown again."}>
          <Input id="dlv-token" type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} required={!tokenSet} minLength={8} />
        </Field>
        <Field id="dlv-client" label="Registered client name" hint="Exactly as Delhivery has it, including capitals.">
          <Input id="dlv-client" autoComplete="off" spellCheck={false} value={clientName} onChange={(e) => setClientName(e.target.value)} maxLength={100} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={busy}>Save</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy || !tokenSet} onClick={() => void test()}>Test connection</Button>
          {tokenSet ? (
            <>
              <Badge variant="outline">Token saved</Badge>
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setRemoving(true)}>Remove token</Button>
            </>
          ) : null}
        </div>
      </form>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Remove the Delhivery token?"
        description="You will not be able to book parcels, and tracking of parcels already booked stops until a token is saved again."
        confirmLabel="Remove token"
        destructive
        pending={busy}
        onConfirm={() => void run(() => client.admin.delhivery.clearToken({ environment }), "Token removed").then(() => setRemoving(false))}
      />
    </Box>
  );
}

function PickupPoints({ data, reload }: { data: DelhiveryOverview; reload: () => void }) {
  const { busy, run } = useAction(reload);
  const free = data.locations.filter((l) => !data.pickupPoints.some((p) => p.locationId === l.id));
  const [locationId, setLocationId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [existing, setExisting] = useState(false);
  const chosen = free.find((l) => l.id === locationId);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!chosen) return void toast.error("Choose a location");
    const ok = await run(
      () =>
        existing
          ? client.admin.delhivery.linkPickupPoint({ locationId, name: name.trim() })
          : client.admin.delhivery.addPickupPoint({ locationId, name: name.trim(), phone, email, registeredName: (data.settings.environment === "live" ? data.settings.liveClientName : data.settings.clientName) || name.trim() }),
      "Pickup address added",
    );
    if (ok) {
      setLocationId("");
      setName("");
    }
  }

  return (
    <Box title="Pickup addresses">
      {data.pickupPoints.length === 0 ? <p className="text-sm text-muted-foreground">None yet. Add one before booking a parcel.</p> : null}
      <ul className="grid gap-2">
        {data.pickupPoints.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
            <span>
              <span className="font-medium text-foreground">{p.name}</span>{" "}
              <span className="text-muted-foreground">{data.locations.find((l) => l.id === p.locationId)?.name}</span>
            </span>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => client.admin.delhivery.removePickupPoint({ id: p.id }), "Removed")}>Remove</Button>
          </li>
        ))}
      </ul>
      {free.length > 0 ? (
        <form onSubmit={(e) => void add(e)} className="mt-4 grid gap-3">
          <Field id="dlv-location" label="Store location" hint={chosen ? [chosen.address, chosen.city, chosen.state, chosen.pincode].filter(Boolean).join(", ") || "This location has no address yet." : undefined}>
            <SimpleSelect id="dlv-location" value={locationId} onChange={setLocationId} options={free.map((l) => ({ value: l.id, label: l.name }))} />
          </Field>
          <Field id="dlv-name" label="Name at Delhivery" hint="Used to identify this address. Capitals matter.">
            <Input id="dlv-name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={existing} onCheckedChange={(v) => setExisting(v === true)} />
            This name is already registered in my Delhivery account
          </label>
          {!existing ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="dlv-phone" label="Contact phone">
                <Input id="dlv-phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required />
              </Field>
              <Field id="dlv-email" label="Contact email">
                <Input id="dlv-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </Field>
            </div>
          ) : null}
          <Button type="submit" size="sm" className="justify-self-start" disabled={busy}>Add pickup address</Button>
        </form>
      ) : null}
      <p className="mt-3 text-xs text-muted-foreground">
        Addresses come from <Link to="/locations" className="underline">Locations</Link>.
      </p>
    </Box>
  );
}

function Defaults({ data, reload }: { data: DelhiveryOverview; reload: () => void }) {
  const { busy, run } = useAction(reload);
  const s = data.settings;
  const [mode, setMode] = useState(s.shippingMode);
  const [size, setSize] = useState({ weightGrams: String(s.weightGrams), lengthCm: String(s.lengthCm), breadthCm: String(s.breadthCm), heightCm: String(s.heightCm) });
  const fields = [
    ["weightGrams", "Weight (grams)", 50_000],
    ["lengthCm", "Length (cm)", 200],
    ["breadthCm", "Width (cm)", 200],
    ["heightCm", "Height (cm)", 200],
  ] as const;

  async function save(e: FormEvent) {
    e.preventDefault();
    await run(
      () =>
        client.admin.apps.updateSettings({
          key: "delhivery",
          settings: {
            ...s,
            shippingMode: mode,
            weightGrams: Number(size.weightGrams),
            lengthCm: Number(size.lengthCm),
            breadthCm: Number(size.breadthCm),
            heightCm: Number(size.heightCm),
          },
        }),
      "Saved",
    );
  }

  return (
    <Box title="Usual parcel">
      <form onSubmit={(e) => void save(e)} className="grid gap-3">
        <Field id="dlv-mode" label="Delivery speed">
          <SimpleSelect id="dlv-mode" value={mode} onChange={(v) => setMode(v === "Express" ? "Express" : "Surface")} options={[{ value: "Surface", label: "Surface" }, { value: "Express", label: "Express (by air)" }]} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-4">
          {fields.map(([key, label, max]) => (
            <Field key={key} id={`dlv-${key}`} label={label}>
              <Input id={`dlv-${key}`} type="number" inputMode="numeric" min={1} max={max} step={1} required value={size[key]} onChange={(e) => setSize({ ...size, [key]: e.target.value })} />
            </Field>
          ))}
        </div>
        <Button type="submit" size="sm" className="justify-self-start" disabled={busy}>Save</Button>
      </form>
    </Box>
  );
}
