/** The page of a supplier app (Supliful, Roastify; ADR-078): connection, products, orders sent and problems. */
import { useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  PageContainer,
  PageHeader,
  PageSkeleton,
  SectionCard,
  SimpleSelect,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSection,
  TableSkeleton,
  toast,
} from "@bs/ui";
import type { SupplierCatalogItem, SupplierOrderRecord, SupplierOverview, SupplierProvider } from "@bs/contracts";
import { formatMoney, toMinorUnits } from "@bs/contracts/money";
import { client, orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";

const COPY: Record<SupplierProvider, { name: string; keyHint: string; designs: string }> = {
  supliful: {
    name: "Supliful",
    keyHint: "In Supliful, open your store list and create an API connection. Publish the products you want to that connection.",
    designs: "Products you published to this connection in Supliful.",
  },
  roastify: {
    name: "Roastify",
    keyHint: "In Roastify, open Connections > Developers. Start with a test key (rty_test_); a live key (rty_live_) places real orders.",
    designs: "Products you designed in your Roastify account.",
  },
};

const STATUS: Record<SupplierOrderRecord["status"], { label: string; variant: "outline" | "secondary" | "destructive" | "default" }> = {
  pending_approval: { label: "Waiting for approval", variant: "secondary" },
  queued: { label: "Queued", variant: "outline" },
  sending: { label: "Sending", variant: "outline" },
  sent: { label: "Sent", variant: "default" },
  completed: { label: "Shipped", variant: "default" },
  failed: { label: "Failed", variant: "destructive" },
  cancelled: { label: "Cancelled", variant: "outline" },
};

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
        return true;
      } catch (err) {
        toast.error(errorMessage(err));
        return false;
      } finally {
        setBusy(false);
        reload();
      }
    },
  };
}

export function SupplierAppPage({ provider }: { provider: SupplierProvider }) {
  const name = COPY[provider].name;
  const apps = useQuery(orpc.admin.apps.list.queryOptions());
  const app = apps.data?.find((a) => a.key === provider);
  const on = !!app && app.installed && app.status === "installed" && !app.suspended;
  const overview = useQuery({ ...orpc.admin.suppliers.overview.queryOptions({ input: { provider } }), enabled: on });

  if (apps.isLoading || (on && overview.isLoading)) return <PageSkeleton />;
  const data = overview.data;
  const reload = () => void overview.refetch();
  return (
    <PageContainer size="full">
      <PageHeader
        title={name}
        description={provider === "roastify" ? `Sell ${name} products. Paid orders are sent to ${name}, which roasts and ships them.` : `Sell ${name} products. Paid orders are sent to ${name}, which packs and ships them.`}
        aside={data?.keySet ? <Badge variant={data.testMode ? "secondary" : "default"}>{data.testMode ? "Test mode" : "Live"}</Badge> : undefined}
      />
      {!on ? (
        <Alert role="alert">
          {name} is not switched on for this store. <Link to="/apps" className="font-medium underline">Open the Apps page</Link>.
        </Alert>
      ) : !data ? (
        <EmptyState title={`Could not load ${name}`} description={errorMessage(overview.error)} action={<Button onClick={reload}>Try again</Button>} />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
          {/* The one column may be narrower than a table, which then scrolls inside its own box on a phone. */}
          {data.keySet && data.testMode ? <Alert>{`Test mode: orders go to ${name}'s test system. Nothing is charged or shipped, and no shipment is added to your order.`}</Alert> : null}
          <Connection provider={provider} data={data} reload={reload} />
          {data.keySet ? (
            <>
              <Orders provider={provider} />
              <Products provider={provider} data={data} reload={reload} />
            </>
          ) : null}
        </div>
      )}
    </PageContainer>
  );
}

function Connection({ provider, data, reload }: { provider: SupplierProvider; data: SupplierOverview; reload: () => void }) {
  const { name, keyHint } = COPY[provider];
  const { busy, run } = useAction(reload);
  const [key, setKey] = useState("");
  const [confirm, setConfirm] = useState<"remove" | "live" | "liveKey" | null>(null);
  const settings = (patch: Partial<SupplierOverview["settings"]>) => client.admin.apps.updateSettings({ key: provider, settings: { ...data.settings, ...patch } });
  const saveKey = () =>
    run(async () => {
      await client.admin.suppliers.saveKey({ provider, key: key.trim() });
      setKey("");
    }, "Key saved").then(() => setConfirm(null));

  function submit(e: FormEvent) {
    e.preventDefault();
    if (provider === "roastify" && key.trim().startsWith("rty_live_")) setConfirm("liveKey");
    else void saveKey();
  }

  return (
    <SectionCard title="Connection">
      <form onSubmit={submit} className="grid max-w-xl gap-3" aria-label={`${name} connection`}>
        <Field id={`${provider}-key`} label="API key" hint={data.keySet ? "A key is saved. Type a new one only to replace it." : `${keyHint} It is stored encrypted and never shown again.`}>
          <Input id={`${provider}-key`} name="apiKey" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} required minLength={8} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" variant={data.keySet ? "outline" : "default"} disabled={busy}>Save key</Button>
          {data.keySet ? (
            <>
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => toast.success((await client.admin.suppliers.testConnection({ provider })).message))}>
                Test connection
              </Button>
              <Badge variant="outline">Key saved</Badge>
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setConfirm("remove")}>Remove key</Button>
            </>
          ) : null}
        </div>
      </form>
      <div className="mt-4 grid max-w-xl gap-3">
        <Field id={`${provider}-approval`} label="Sending orders" hint="Cash on delivery and unpaid orders always wait for your approval.">
          <SimpleSelect
            id={`${provider}-approval`}
            value={data.settings.approval}
            disabled={busy}
            onChange={(v) => void run(() => settings({ approval: v as "auto" | "manual" }), "Saved")}
            options={[
              { value: "auto", label: "Send paid orders automatically" },
              { value: "manual", label: "I approve every order first" },
            ]}
          />
        </Field>
        {provider === "supliful" ? (
          <div>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => (data.settings.mode === "live" ? void run(() => settings({ mode: "test" }), "Test mode is on") : setConfirm("live"))}>
              {data.settings.mode === "live" ? "Switch to test orders" : "Switch to live orders"}
            </Button>
          </div>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirm === "live" || confirm === "liveKey"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Use ${name} for real orders?`}
        description={`From now on, orders are made and shipped by ${name} and you are charged by ${name} for each one.`}
        confirmLabel={confirm === "liveKey" ? "Save live key" : "Switch to live"}
        destructive
        pending={busy}
        onConfirm={() => void (confirm === "liveKey" ? saveKey() : run(() => settings({ mode: "live" }), "Live orders are on").then(() => setConfirm(null)))}
      />
      <ConfirmDialog
        open={confirm === "remove"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`Remove the ${name} key?`}
        description="Orders stop being sent and tracking stops until a key is saved again."
        confirmLabel="Remove key"
        destructive
        pending={busy}
        onConfirm={() => void run(() => client.admin.suppliers.clearKey({ provider }), "Key removed").then(() => setConfirm(null))}
      />
    </SectionCard>
  );
}

function Orders({ provider }: { provider: SupplierProvider }) {
  const [view, setView] = useState<"all" | "problems" | "waiting">("all");
  const orders = useQuery({ ...orpc.admin.suppliers.orders.queryOptions({ input: { provider, view } }), refetchInterval: 30_000 });
  const { busy, run } = useAction(() => void orders.refetch());
  const [stopping, setStopping] = useState<SupplierOrderRecord | null>(null);
  const rows = orders.data ?? [];
  return (
    <TableSection
      title="Orders"
      action={
        <SimpleSelect
          ariaLabel="Show orders"
          className="w-52"
          value={view}
          onChange={(v) => setView(v as typeof view)}
          options={[
            { value: "all", label: "All orders" },
            { value: "waiting", label: "Waiting for approval" },
            { value: "problems", label: "Problems" },
          ]}
        />
      }
    >
      {orders.isLoading ? (
        <TableSkeleton />
      ) : orders.isError ? (
        <EmptyState title="Could not load orders" description={errorMessage(orders.error)} action={<Button onClick={() => void orders.refetch()}>Try again</Button>} />
      ) : rows.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">{view === "all" ? "No supplier orders yet. Paid orders with imported products appear here." : "Nothing here."}</p>
      ) : (
        <>
          <div className="divide-y divide-border md:hidden" aria-label="Supplier orders">
            {rows.map((o) => (
              <div key={o.id} className="space-y-2 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link to="/orders/$orderId" params={{ orderId: o.orderId }} className="font-medium underline">{o.orderNumber}</Link>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={STATUS[o.status].variant}>{STATUS[o.status].label}</Badge>
                    {o.test ? <Badge variant="outline">Test</Badge> : null}
                  </span>
                </div>
                <p className="text-muted-foreground">{o.items.map((i) => `${i.quantity} × ${i.title}`).join(", ")}</p>
                {o.problem ? <p className="text-xs text-muted-foreground">{o.problem}</p> : null}
                {o.tracking.length > 0 ? (
                  <div className="text-xs">
                    {o.tracking.map((t, i) =>
                      t.url ? (
                        <a key={i} href={t.url} target="_blank" rel="noreferrer" className="block underline">{t.number ?? "Track"}</a>
                      ) : (
                        <span key={i} className="block">{t.number}</span>
                      ),
                    )}
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-1.5">
                  {o.status === "pending_approval" ? (
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run(() => client.admin.suppliers.approveOrder({ provider, id: o.id }), "Order queued")}>Approve</Button>
                  ) : null}
                  {o.status === "failed" || (o.status === "cancelled" && !o.externalOrderId) ? (
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run(() => client.admin.suppliers.retryOrder({ provider, id: o.id }), "Order queued")}>Retry</Button>
                  ) : null}
                  {["pending_approval", "queued", "sent", "failed"].includes(o.status) ? (
                    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setStopping(o)}>Cancel</Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
          <div className="hidden overflow-x-auto md:block" tabIndex={0} role="region" aria-label="Supplier orders">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Tracking</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((o) => (
                <TableRow key={o.id}>
                  <TableCell>
                    <Link to="/orders/$orderId" params={{ orderId: o.orderId }} className="font-medium underline">{o.orderNumber}</Link>
                  </TableCell>
                  <TableCell>{o.items.map((i) => `${i.quantity} × ${i.title}`).join(", ")}</TableCell>
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={STATUS[o.status].variant}>{STATUS[o.status].label}</Badge>
                      {o.test ? <Badge variant="outline">Test</Badge> : null}
                    </span>
                    {o.problem ? <span className="mt-1 block max-w-md whitespace-normal text-xs text-muted-foreground">{o.problem}</span> : null}
                  </TableCell>
                  <TableCell>
                    {o.tracking.map((t, i) =>
                      t.url ? (
                        <a key={i} href={t.url} target="_blank" rel="noreferrer" className="block underline">{t.number ?? "Track"}</a>
                      ) : (
                        <span key={i} className="block">{t.number}</span>
                      ),
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <span className="inline-flex gap-1.5">
                      {o.status === "pending_approval" ? (
                        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run(() => client.admin.suppliers.approveOrder({ provider, id: o.id }), "Order queued")}>Approve</Button>
                      ) : null}
                      {o.status === "failed" || (o.status === "cancelled" && !o.externalOrderId) ? (
                        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run(() => client.admin.suppliers.retryOrder({ provider, id: o.id }), "Order queued")}>Retry</Button>
                      ) : null}
                      {["pending_approval", "queued", "sent", "failed"].includes(o.status) ? (
                        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setStopping(o)}>Cancel</Button>
                      ) : null}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
        </>
      )}
      <ConfirmDialog
        open={!!stopping}
        onOpenChange={(open) => !open && setStopping(null)}
        title={`Cancel the supplier order for ${stopping?.orderNumber ?? ""}?`}
        description={stopping?.status === "sent" ? "We ask the supplier to cancel. It may refuse if production has started. Your store order stays as it is." : "It will not be sent. Your store order stays as it is."}
        confirmLabel="Cancel supplier order"
        destructive
        pending={busy}
        onConfirm={() => {
          if (stopping) void run(() => client.admin.suppliers.cancelOrder({ provider, id: stopping.id }), "Cancelled").then(() => setStopping(null));
        }}
      />
    </TableSection>
  );
}

const PRICE = /^\d+(\.\d{1,2})?$/;

function Products({ provider, data, reload }: { provider: SupplierProvider; data: SupplierOverview; reload: () => void }) {
  const list = useInfiniteQuery({
    queryKey: ["supplier-catalog", provider],
    queryFn: ({ pageParam }) => client.admin.suppliers.catalog({ provider, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // The supplier limits how often we may ask.
    staleTime: 60_000,
    retry: false,
  });
  const { busy, run } = useAction(() => {
    reload();
    void list.refetch();
  });
  /** Chosen products and the price typed for each. */
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const products = list.data?.pages.flatMap((p) => p.products) ?? [];
  const ids = Object.keys(chosen);

  function toggle(id: string, on: boolean) {
    setChosen((c) => {
      if (on) return { ...c, [id]: c[id] ?? "" };
      return Object.fromEntries(Object.entries(c).filter(([key]) => key !== id));
    });
  }

  function importChosen(e: FormEvent) {
    e.preventDefault();
    const items = Object.entries(chosen).map(([id, text]) => ({ id, price: PRICE.test(text.trim()) ? toMinorUnits(Number(text), data.currency) : 0 }));
    if (items.some((i) => i.price <= 0)) return void toast.error("Give every chosen product a price above zero");
    void run(async () => {
      const { results } = await client.admin.suppliers.importProducts({ provider, items });
      const done = results.filter((r) => !r.error).length;
      if (done) toast.success(`${done} draft ${done === 1 ? "product" : "products"} created. Images arrive in a minute.`);
      for (const r of results.filter((x) => x.error)) toast.error(`${products.find((p) => p.id === r.id)?.name ?? "Product"}: ${r.error}`);
      setChosen({});
    });
  }

  const cost = (p: SupplierCatalogItem) => {
    const known = p.variants.filter((v) => v.costMinor !== null && v.costCurrency);
    if (!known.length) return "Not given";
    const min = Math.min(...known.map((v) => v.costMinor ?? 0));
    return `from ${formatMoney(min, known[0]?.costCurrency ?? "USD")}`;
  };

  return (
    <form onSubmit={importChosen} aria-label="Import products" className="min-w-0">
      <TableSection
        title="Products"
        note={data.linkedVariants ? `${data.linkedVariants} linked${data.soldOutVariants ? `, ${data.soldOutVariants} sold out` : ""}` : undefined}
        action={
          <span className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" variant="outline" disabled={busy || !data.linkedVariants} onClick={() => void run(() => client.admin.suppliers.sync({ provider }), "Synced")}>Sync now</Button>
            <Button type="submit" size="sm" disabled={busy || ids.length === 0 || ids.length > 25}>
              {busy ? "Working..." : ids.length ? `Import ${ids.length}` : "Import"}
            </Button>
          </span>
        }
      >
        {list.isLoading ? (
          <TableSkeleton />
        ) : list.isError ? (
          <EmptyState title="Could not load the products" description={errorMessage(list.error)} action={<Button type="button" onClick={() => void list.refetch()}>Try again</Button>} />
        ) : products.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">No products yet. {COPY[provider].designs}</p>
        ) : (
          <>
            <div className="divide-y divide-border md:hidden" aria-label="Supplier products">
              {products.map((p) => (
                <div key={p.id} className="space-y-2.5 p-3 text-sm">
                  <div className="flex items-start gap-2.5">
                    {p.productId ? (
                      <span className="mt-0.5 size-4 shrink-0" />
                    ) : (
                      <Checkbox aria-label={`Choose ${p.name}`} checked={p.id in chosen} onCheckedChange={(v) => toggle(p.id, v === true)} />
                    )}
                    {p.image ? <img src={p.image} alt="" width={40} height={40} loading="lazy" className="size-10 shrink-0 rounded-md border border-border-soft object-cover" /> : <span className="size-10 shrink-0 rounded-md bg-muted" />}
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground">{p.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {cost(p)} · {p.available ? "Available" : "Sold out"}
                        {p.variants.length > 1 ? ` · ${p.variants.length} variants` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pl-6">
                    <span className="text-xs text-muted-foreground">Your price ({data.currency})</span>
                    {p.productId ? (
                      <Link to="/products/$id" params={{ id: p.productId }} className="underline">Imported</Link>
                    ) : (
                      <Input
                        aria-label={`Your price for ${p.name}`}
                        name={`price-mobile-${p.id}`}
                        inputMode="decimal"
                        className="w-28"
                        value={chosen[p.id] ?? ""}
                        onChange={(e) => {
                          const value = e.target.value;
                          setChosen((c) => ({ ...c, [p.id]: value }));
                        }}
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block" tabIndex={0} role="region" aria-label="Supplier products">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Supplier cost</TableHead>
                  <TableHead>Stock</TableHead>
                  <TableHead>Your price ({data.currency})</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <span className="flex min-w-56 items-center gap-2.5">
                        {p.productId ? (
                          <span className="size-4 shrink-0" />
                        ) : (
                          <Checkbox aria-label={`Choose ${p.name}`} checked={p.id in chosen} onCheckedChange={(v) => toggle(p.id, v === true)} />
                        )}
                        {p.image ? <img src={p.image} alt="" width={40} height={40} loading="lazy" className="size-10 shrink-0 rounded-md border border-border-soft object-cover" /> : <span className="size-10 shrink-0 rounded-md bg-muted" />}
                        <span className="whitespace-normal">
                          <span className="block font-medium">{p.name}</span>
                          {p.variants.length > 1 ? <span className="text-xs text-muted-foreground">{p.variants.length} variants</span> : null}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell>{cost(p)}</TableCell>
                    <TableCell>{p.available ? "Available" : <Badge variant="secondary">Sold out</Badge>}</TableCell>
                    <TableCell>
                      {p.productId ? (
                        <Link to="/products/$id" params={{ id: p.productId }} className="underline">Imported</Link>
                      ) : (
                        <Input
                          aria-label={`Your price for ${p.name}`}
                          name={`price-${p.id}`}
                          inputMode="decimal"
                          className="w-28"
                          value={chosen[p.id] ?? ""}
                          onChange={(e) => {
                            const value = e.target.value;
                            setChosen((c) => ({ ...c, [p.id]: value }));
                          }}
                        />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
          </>
        )}
        {list.hasNextPage ? (
          <div className="p-3">
            <Button type="button" size="sm" variant="ghost" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Load more</Button>
          </div>
        ) : null}
      </TableSection>
    </form>
  );
}
