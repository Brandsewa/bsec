/** The store page's "Limits & features" tab: what this store may use, against what it uses, with its own exceptions. */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { Button, ConfirmDialog, DatePicker, Input, Label, Progress, SimpleSelect, StatusBadge, toast } from "@bs/ui";
import type { StoreControls } from "@bs/contracts";
import { LoadError } from "../../components/page-state.tsx";
import { Panel, StaticTable } from "../../components/parts.tsx";
import { client } from "../../lib/orpc.ts";
import { messageOf } from "../../lib/errors.ts";
import { count, flagName, fmtDate, words } from "../../lib/format.ts";
import { useHasRole } from "../../lib/user-context.tsx";

type Limit = StoreControls["limits"][number];
type Feature = StoreControls["features"][number];

/** "count" says nothing after a number. */
const unit = (u: string) => (u === "count" ? "" : ` ${u}`);

export function StoreControlsTab({ id, name }: { id: string; name: string }) {
  const isAdmin = useHasRole("platform_admin");
  const queryClient = useQueryClient();
  const key = ["platform", "tenants", id, "controls"];
  const query = useQuery({ queryKey: key, queryFn: () => client.tenants.controls({ id }) });
  const [limit, setLimit] = useState<Limit | null>(null);
  const [feature, setFeature] = useState<Feature | null>(null);
  const done = (message: string) => {
    toast.success(message);
    setLimit(null);
    setFeature(null);
    void queryClient.invalidateQueries({ queryKey: ["platform"] });
  };
  if (query.error && !query.data) return <LoadError error={query.error} what="the store's limits" onRetry={() => void query.refetch()} />;
  if (!query.data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const { limits, features, apps, tier } = query.data;

  return (
    <div className="grid grid-cols-1 gap-6">
      <section className="grid gap-2">
        <h2 className="text-sm font-semibold text-foreground">Limits</h2>
        <p className="text-sm text-muted-foreground">This store has the limits of size {tier}, which comes with its plan. You can give it its own limit.</p>
        <StaticTable
          rows={limits}
          getRowId={(l) => l.key}
          empty={{ title: "No limits are set up" }}
          columns={[
            {
              id: "limit",
              header: "Limit",
              cell: (l) => (
                <div>
                  <span className="font-medium text-foreground">{l.label}</span>
                  {l.override ? (
                    <div className="text-xs text-muted-foreground">
                      Own limit{l.override.expired ? " (ended)" : l.override.expiresAt ? ` until ${fmtDate(l.override.expiresAt)}` : ""}
                      {l.override.reason ? `: ${l.override.reason}` : ""}
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              id: "used",
              header: "Used",
              cell: (l) =>
                l.counted ? (
                  <div className="grid w-40 gap-1">
                    <span className="tabular-nums">
                      {count(l.used)} of {count(l.limit)}
                      {unit(l.unit)}
                    </span>
                    <Progress value={l.limit > 0 ? Math.min(100, Math.round((l.used / l.limit) * 100)) : 0} aria-label={`${l.label} used`} />
                  </div>
                ) : (
                  <span className="tabular-nums">
                    Up to {count(l.limit)}
                    {unit(l.unit)}
                  </span>
                ),
            },
          ]}
          {...(isAdmin
            ? {
                rowActions: (l: Limit) =>
                  l.editable ? (
                    <Button size="icon-sm" variant="ghost" aria-label={`Change the limit for ${l.label}`} onClick={() => setLimit(l)}>
                      <Pencil className="size-3.5" aria-hidden />
                    </Button>
                  ) : null,
              }
            : {})}
          card={(l) => ({ title: l.label, badge: l.override && !l.override.expired ? <StatusBadge tone="info" label="Own limit" className="normal-case" /> : undefined, lines: [l.counted ? `${count(l.used)} of ${count(l.limit)}${unit(l.unit)}` : `Up to ${count(l.limit)}${unit(l.unit)}`, l.override?.reason] })}
        />
      </section>

      <section className="grid gap-2">
        <h2 className="text-sm font-semibold text-foreground">Features</h2>
        <p className="text-sm text-muted-foreground">A store follows the platform's feature flags unless you give it its own setting.</p>
        <StaticTable
          rows={features}
          getRowId={(f) => f.key}
          empty={{ title: "No feature flags" }}
          columns={[
            {
              id: "feature",
              header: "Feature",
              cell: (f) => (
                <div className="max-w-md">
                  <span className="font-medium text-foreground">{flagName(f.key)}</span>
                  {f.description ? <div className="text-xs text-muted-foreground">{f.description}</div> : null}
                </div>
              ),
            },
            { id: "state", header: "For this store", cell: (f) => <StatusBadge tone={f.on ? "success" : "neutral"} label={f.on ? "On" : "Off"} /> },
            { id: "why", header: "Set by", cell: (f) => (f.stopped ? "Emergency stop" : f.override ? `This store${f.override.reason ? `: ${f.override.reason}` : ""}` : "Platform") },
          ]}
          {...(isAdmin
            ? {
                rowActions: (f: Feature) =>
                  f.stopped ? null : (
                    <Button size="icon-sm" variant="ghost" aria-label={`Change ${flagName(f.key)} for this store`} onClick={() => setFeature(f)}>
                      <Pencil className="size-3.5" aria-hidden />
                    </Button>
                  ),
              }
            : {})}
          card={(f) => ({ title: flagName(f.key), badge: <StatusBadge tone={f.on ? "success" : "neutral"} label={f.on ? "On" : "Off"} />, lines: [f.stopped ? "Emergency stop is on" : f.override ? "Set for this store" : "Follows the platform"] })}
        />
      </section>

      <Panel title="Installed apps">
        {apps.length === 0 ? (
          <p className="text-sm text-muted-foreground">No marketplace apps are installed.</p>
        ) : (
          <ul className="divide-y divide-border-soft text-sm">
            {apps.map((a) => (
              <li key={a.key} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <span className="font-medium text-foreground">{a.name}</span>
                {a.suspended ? <StatusBadge tone="destructive" label="Stopped by the platform" className="normal-case" /> : <StatusBadge tone={a.status === "active" ? "success" : "neutral"} label={words(a.status)} className="normal-case" />}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {limit ? <LimitDialog store={{ id, name }} limit={limit} onClose={() => setLimit(null)} onDone={done} /> : null}
      {feature ? <FeatureDialog store={{ id, name }} feature={feature} onClose={() => setFeature(null)} onDone={done} /> : null}
    </div>
  );
}

function ReasonField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="control-reason">Reason</Label>
      <Input id="control-reason" value={value} maxLength={300} onChange={(e) => onChange(e.target.value)} placeholder="Why this store is different" />
    </div>
  );
}

function LimitDialog({ store, limit, onClose, onDone }: { store: { id: string; name: string }; limit: Limit; onClose: () => void; onDone: (message: string) => void }) {
  const [own, setOwn] = useState(true);
  const [value, setValue] = useState(String(limit.override?.value ?? limit.limit));
  const [reason, setReason] = useState(limit.override?.reason ?? "");
  const [until, setUntil] = useState<Date | undefined>(limit.override?.expiresAt && !limit.override.expired ? new Date(limit.override.expiresAt) : undefined);
  const [busy, setBusy] = useState(false);
  const n = Number(value);
  const valid = !own || (value.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 2_000_000_000 && reason.trim().length > 0);

  async function save() {
    setBusy(true);
    try {
      // The limit runs until the end of the chosen day.
      const expiresAt = until ? new Date(until.getFullYear(), until.getMonth(), until.getDate(), 23, 59, 59).toISOString() : null;
      await client.tenants.setLimit(own ? { id: store.id, key: limit.key, value: n, reason: reason.trim(), expiresAt } : { id: store.id, key: limit.key, value: null });
      onDone(own ? `${limit.label}: ${count(n)} for ${store.name}` : `${limit.label} is back to the plan's limit`);
    } catch (err) {
      toast.error(messageOf(err, "Could not change the limit"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog open onOpenChange={(o) => !o && onClose()} title={limit.label} description={`Changes this limit for ${store.name} only. It applies at once.`} confirmLabel="Save limit" pending={busy} confirmDisabled={!valid} onConfirm={() => void save()}>
      <div className="grid gap-4">
        {limit.override ? (
          <SimpleSelect ariaLabel="Which limit" value={own ? "own" : "plan"} onChange={(v) => setOwn(v === "own")} options={[{ value: "own", label: "Its own limit" }, { value: "plan", label: "The limit of its plan" }]} />
        ) : null}
        {own ? (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor="limit-value">Limit{limit.unit === "count" ? "" : ` (${limit.unit})`}</Label>
              <Input id="limit-value" type="number" inputMode="numeric" min={0} className="w-40" value={value} onChange={(e) => setValue(e.target.value)} />
              {limit.counted && Number.isFinite(n) && value.trim() !== "" && n < limit.used ? <p className="text-xs text-warning">The store already uses {count(limit.used)}. It keeps what it has but cannot add more.</p> : null}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="limit-until">Until (optional)</Label>
              <DatePicker id="limit-until" value={until} onChange={setUntil} placeholder="No end date" className="w-full" />
            </div>
            <ReasonField value={reason} onChange={setReason} />
          </>
        ) : null}
      </div>
    </ConfirmDialog>
  );
}

function FeatureDialog({ store, feature, onClose, onDone }: { store: { id: string; name: string }; feature: Feature; onClose: () => void; onDone: (message: string) => void }) {
  const start = feature.override ? (feature.override.enabled ? "on" : "off") : "platform";
  const [choice, setChoice] = useState(start);
  const [reason, setReason] = useState(feature.override?.reason ?? "");
  const [busy, setBusy] = useState(false);
  const title = words(feature.key);
  async function save() {
    setBusy(true);
    try {
      await client.tenants.setFeature(choice === "platform" ? { id: store.id, key: feature.key, enabled: null } : { id: store.id, key: feature.key, enabled: choice === "on", reason: reason.trim() });
      onDone(choice === "platform" ? `${title} follows the platform again` : `${title} is ${choice} for ${store.name}`);
    } catch (err) {
      toast.error(messageOf(err, "Could not change the feature"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={`Changes this feature for ${store.name} only. It applies at once.`}
      confirmLabel="Save setting"
      destructive={choice === "off"}
      pending={busy}
      confirmDisabled={choice === start || (choice !== "platform" && !reason.trim())}
      onConfirm={() => void save()}
    >
      <div className="grid gap-4">
        <SimpleSelect
          ariaLabel={`${title} for this store`}
          value={choice}
          onChange={setChoice}
          options={[
            { value: "platform", label: `Follow the platform (${feature.platformOn ? "on" : "off"})` },
            { value: "on", label: "Always on for this store" },
            { value: "off", label: "Always off for this store" },
          ]}
        />
        {choice === "platform" ? null : <ReasonField value={reason} onChange={setReason} />}
      </div>
    </ConfirmDialog>
  );
}
