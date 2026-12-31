import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Power, Settings2 } from "lucide-react";
import { Button, ConfirmDialog, CopyableId, MultiSelect, PageContainer, PageHeader, ScrollTabs, SimpleSelect, StatusBadge, Switch, toast } from "@bs/ui";
import { formatAppId, type PlatformAppRecord } from "@bs/contracts";
import { PageState } from "../components/page-state.tsx";
import { Drawer, Panel, StaticTable } from "../components/parts.tsx";
import { RowMenu } from "../components/row-menu.tsx";
import { SearchBox } from "../components/search-box.tsx";
import { SettingRow } from "../components/setting-row.tsx";
import { client } from "../lib/orpc.ts";
import { messageOf } from "../lib/errors.ts";
import { count, plural, words } from "../lib/format.ts";
import { useSearchText } from "../lib/url-intents.ts";
import { useHasRole } from "../lib/user-context.tsx";

const audience = (a: PlatformAppRecord) => (a.visibility === "public" && !a.grantOnly ? "Every store" : a.allowedTenantIds.length ? plural(a.allowedTenantIds.length, "chosen store") : "Nobody yet");
const onOff = (a: PlatformAppRecord) => <StatusBadge tone={a.enabled ? "success" : "neutral"} label={a.enabled ? "On" : "Off"} />;

type Ask = { app: PlatformAppRecord; store?: { id: string; name: string } };

/** Marketplace (ADR-043): one row per app; its settings and its stores open in a drawer. */
export function Marketplace() {
  const canManage = useHasRole("platform_admin");
  const queryClient = useQueryClient();
  const [search, setSearch] = useSearchText();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const apps = useQuery({ queryKey: ["platform", "marketplace"], queryFn: () => client.marketplace.list() });

  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      await queryClient.invalidateQueries({ queryKey: ["platform", "marketplace"] });
      setAsk(null);
    } catch (err) {
      toast.error(messageOf(err, "Could not save the change"));
    } finally {
      setBusy(false);
    }
  }
  const turnOn = (app: PlatformAppRecord) => void act(() => client.marketplace.update({ key: app.key, enabled: true }), `${app.name} is on`);

  return (
    <PageState query={apps} what="the marketplace">
      {(list) => {
        const q = search.trim().toLowerCase();
        const shown = list.filter((a) => !q || `${a.name} ${a.description} ${a.category} ${formatAppId(a.appNumber)}`.toLowerCase().includes(q));
        const open = list.find((a) => a.key === openKey) ?? null;
        return (
          <PageContainer size="full">
            <PageHeader title="Apps" description="Apps stores can install. Open an app to choose who sees it and to manage its stores." />
            <SearchBox value={search} onChange={setSearch} label="Search apps" placeholder="App name or ID" />
            <StaticTable
              rows={shown}
              getRowId={(a) => a.key}
              onOpen={(a) => setOpenKey(a.key)}
              empty={{ title: q ? "No apps match" : "No apps" }}
              columns={[
                {
                  id: "app",
                  header: "App",
                  cell: (a) => (
                    <div className="max-w-lg">
                      <div className="font-medium text-foreground">{a.name}</div>
                      <div className="line-clamp-1 text-xs text-muted-foreground">{a.description}</div>
                    </div>
                  ),
                },
                { id: "id", header: "App ID", cell: (a) => <CopyableId value={formatAppId(a.appNumber)} label="Copy app ID" /> },
                { id: "category", header: "Category", cell: (a) => words(a.category) },
                { id: "seen", header: "Who sees it", cell: audience },
                { id: "stores", header: "Installed by", cell: (a) => plural(a.installCount, "store") },
                { id: "on", header: "Status", cell: onOff },
              ]}
              rowActions={(a) => (
                <RowMenu
                  label={a.name}
                  actions={[
                    { label: "Settings and stores", icon: Settings2, onSelect: () => setOpenKey(a.key) },
                    canManage && !a.enabled && { label: "Turn on", icon: Power, onSelect: () => turnOn(a) },
                    canManage && a.enabled && { label: "Turn off for every store", icon: Power, destructive: true, separated: true, onSelect: () => setAsk({ app: a }) },
                  ]}
                />
              )}
              card={(a) => ({ title: a.name, badge: onOff(a), lines: [formatAppId(a.appNumber), a.description, `${audience(a)}, installed by ${plural(a.installCount, "store")}`] })}
            />
            <PincodePanel canManage={canManage} />

            {open ? (
              <AppDrawer
                key={open.key}
                app={open}
                canManage={canManage}
                busy={busy}
                onClose={() => setOpenKey(null)}
                onToggle={(on) => (on ? turnOn(open) : setAsk({ app: open }))}
                onStop={(store) => setAsk({ app: open, store })}
                onResume={(store) => void act(() => client.marketplace.setSuspended({ key: open.key, tenantId: store.id, suspended: false }), `${open.name} works again for ${store.name}`)}
                onAudience={(change, done) => void act(() => client.marketplace.update({ key: open.key, ...change }), done)}
              />
            ) : null}
            <ConfirmDialog
              open={ask !== null}
              onOpenChange={(o) => !o && setAsk(null)}
              title={ask?.store ? `Turn off ${ask.app.name} for ${ask.store.name}?` : `Turn off ${ask?.app.name ?? ""} for every store?`}
              description={ask?.store ? "It stops working for this store until you turn it on again. Its settings are kept." : `It stops working for ${plural(ask?.app.installCount ?? 0, "store")} that installed it, and nobody can install it. Settings are kept.`}
              confirmLabel="Turn off"
              destructive
              pending={busy}
              onConfirm={() => {
                if (!ask) return;
                const { app, store } = ask;
                void (store
                  ? act(() => client.marketplace.setSuspended({ key: app.key, tenantId: store.id, suspended: true }), `${app.name} is off for ${store.name}`)
                  : act(() => client.marketplace.update({ key: app.key, enabled: false }), `${app.name} is off for every store`));
              }}
            />
          </PageContainer>
        );
      }}
    </PageState>
  );
}

type Audience = { visibility: "public" | "private" } | { allowedTenantIds: string[] };

function AppDrawer({ app, canManage, busy, onClose, onToggle, onStop, onResume, onAudience }: { app: PlatformAppRecord; canManage: boolean; busy: boolean; onClose: () => void; onToggle: (on: boolean) => void; onStop: (s: { id: string; name: string }) => void; onResume: (s: { id: string; name: string }) => void; onAudience: (change: Audience, done: string) => void }) {
  const [tab, setTab] = useState("settings");
  const [find, setFind] = useState("");
  const tenants = useQuery({ queryKey: ["platform", "tenants", "marketplace"], queryFn: () => client.tenants.list({}) });
  const term = find.trim().toLowerCase();
  const installs = app.installs.filter((i) => !term || `${i.hostname} ${i.storeName} ${i.tenantSlug}`.toLowerCase().includes(term));
  // Saved with a button: the list is chosen one store at a time, and each pick should not reach stores by itself.
  const [allowed, setAllowed] = useState(app.allowedTenantIds);
  const changed = allowed.toSorted().join() !== app.allowedTenantIds.toSorted().join();
  return (
    <Drawer title={app.name} description={app.description} badge={onOff(app)} onClose={onClose}>
      <ScrollTabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "settings", label: "Settings" },
          { id: "stores", label: "Active stores", count: app.installs.length },
        ]}
      />
      {tab === "settings" ? (
      <div>
        <SettingRow title="App ID" hint="Our own reference for this app.">
          <CopyableId value={formatAppId(app.appNumber)} label="Copy app ID" />
        </SettingRow>
        <SettingRow title="Available" hint={app.enabled ? "Stores that see it can install and use it." : "Off for every store."}>
          <Switch aria-label={`${app.name} available`} checked={app.enabled} disabled={!canManage || busy} onCheckedChange={(on) => onToggle(Boolean(on))} />
        </SettingRow>
        {app.grantOnly ? (
          <SettingRow title="Who sees it" hint="Only the stores you choose can see, install and use it.">
            <span className="text-muted-foreground">Chosen stores</span>
          </SettingRow>
        ) : (
          <SettingRow title="Who sees it" hint={app.visibility === "public" ? "Every store can see and install it." : "Only the stores you choose can see and install it."}>
            <SimpleSelect
              ariaLabel="Who sees it"
              className="w-44"
              value={app.visibility}
              disabled={!canManage || busy}
              onChange={(v) => onAudience({ visibility: v as "public" | "private" }, v === "public" ? `Every store sees ${app.name}` : `Only chosen stores see ${app.name}`)}
              options={[
                { value: "public", label: "Every store" },
                { value: "private", label: "Chosen stores" },
              ]}
            />
          </SettingRow>
        )}
        {app.grantOnly || app.visibility === "private" ? (
          <div className="grid gap-2 border-t border-border-soft pt-3">
            <span className="font-medium text-foreground">Chosen stores</span>
            {canManage ? (
              <>
                <MultiSelect options={(tenants.data ?? []).filter((t) => t.status !== "deleted").map((t) => ({ value: t.id, label: `${t.name} (${t.slug})` }))} value={allowed} onChange={setAllowed} placeholder="Choose stores" />
                {changed ? (
                  <div className="flex gap-2">
                    <Button size="sm" disabled={busy} onClick={() => onAudience({ allowedTenantIds: allowed }, "Store list saved")}>
                      Save stores
                    </Button>
                    <Button size="sm" variant="outline" className="bg-card" onClick={() => setAllowed(app.allowedTenantIds)}>
                      Discard
                    </Button>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="text-muted-foreground">{audience(app)}</p>
            )}
          </div>
        ) : null}
      </div>
      ) : (
        <section className="grid gap-3" aria-label="Active stores">
          {app.installs.length > 8 ? <SearchBox value={find} onChange={setFind} label="Search stores" placeholder="Domain or store name" /> : null}
          {installs.length === 0 ? <p className="text-muted-foreground">{term ? "No store matches." : "No store has installed it yet."}</p> : null}
          <ul className="divide-y divide-border-soft">
            {installs.map((i) => (
              <li key={i.tenantId} className="flex min-h-10 items-center justify-between gap-3 py-1.5">
                <Link to={"/stores/$id" as never} params={{ id: i.tenantId } as never} search={{ tab: "apps" } as never} title={i.storeName} className="min-w-0 truncate font-medium text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                  {i.hostname}
                </Link>
                <span className="flex shrink-0 items-center gap-2">
                  {i.suspended ? <StatusBadge tone="destructive" label="Turned off by us" className="normal-case" /> : <StatusBadge tone={i.status === "installed" ? "success" : "neutral"} label={i.status === "installed" ? "In use" : "Off"} className="normal-case" />}
                  {canManage ? (
                    <Switch
                      aria-label={`${app.name} for ${i.hostname}`}
                      checked={!i.suspended}
                      disabled={busy}
                      onCheckedChange={(on) => (on ? onResume({ id: i.tenantId, name: i.storeName }) : onStop({ id: i.tenantId, name: i.storeName }))}
                    />
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Drawer>
  );
}

/** The pincode file State Pricing uses when a shopper types a pincode. */
function PincodePanel({ canManage }: { canManage: boolean }) {
  const pins = useQuery({ queryKey: ["platform", "marketplace", "pincodes"], queryFn: () => client.marketplace.pincodeStatus() });
  const [busy, setBusy] = useState(false);
  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const res = await client.marketplace.importPincodes({ data: await file.text() });
      toast.success(`${count(res.imported)} pincodes loaded${res.skipped ? `, ${count(res.skipped)} skipped` : ""}`);
      await pins.refetch();
    } catch (err) {
      toast.error(messageOf(err, "Could not load the pincode file"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel title="Pincode list">
      <SettingRow title={pins.data ? `${count(pins.data.count)} pincodes loaded` : pins.error ? "Could not check the list" : "Checking…"} hint="State Pricing uses it to turn a pincode into a state. Choose the India Post file (JSON). Loading it again updates the list.">
        {canManage ? (
          <label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-muted has-focus-visible:outline-2 has-focus-visible:outline-ring">
            {busy ? "Loading…" : "Choose file"}
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        ) : null}
      </SettingRow>
    </Panel>
  );
}
