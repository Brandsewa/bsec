/** Plans & limits, "Limits by size" tab: what each size of store may use, and the sizes themselves. */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, PowerOff, Trash2 } from "lucide-react";
import { Button, ConfirmDialog, InfoTip, Input, Label, SimpleSelect, StatusBadge, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea, cn, toast } from "@bs/ui";
import type { QuotaDefinitionView, QuotaTierView } from "@bs/contracts";
import { LoadError } from "../../components/page-state.tsx";
import { Drawer, StaticTable } from "../../components/parts.tsx";
import { RowMenu } from "../../components/row-menu.tsx";
import { client } from "../../lib/orpc.ts";
import { messageOf } from "../../lib/errors.ts";
import { count, plural } from "../../lib/format.ts";
import { useHasRole } from "../../lib/user-context.tsx";

/** Plans depend on these four, so they can be switched off but not deleted. */
const BUILT_IN = new Set(["XS", "S", "M", "L"]);
const ENFORCEMENT: Record<QuotaDefinitionView["enforcement"], { label: string; hint: string }> = {
  hard: { label: "Stops at the limit", hint: "The store cannot add more once it is reached." },
  soft: { label: "Warns only", hint: "The store can go over and sees a warning." },
  notify: { label: "Tells staff only", hint: "Nothing changes for the store; staff are told." },
};

export function LimitsTab({ plansBySize }: { plansBySize: Record<string, string[]> }) {
  const isAdmin = useHasRole("platform_admin");
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["platform", "quotas", "matrix"], queryFn: () => client.quotas.matrix() });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [reviewing, setReviewing] = useState(false);
  const [size, setSize] = useState<QuotaTierView | "new" | null>(null);
  const [def, setDef] = useState<QuotaDefinitionView | null>(null);
  const [removing, setRemoving] = useState<{ tier: QuotaTierView; how: "off" | "delete" } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>, done: string, failed: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      await queryClient.invalidateQueries({ queryKey: ["platform"] });
      return true;
    } catch (err) {
      toast.error(messageOf(err, failed));
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (query.error && !query.data) return <LoadError error={query.error} what="the limits" onRetry={() => void query.refetch()} />;
  if (!query.data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const { tiers, definitions, limits } = query.data;
  const saved = new Map(limits.map((l) => [`${l.tierCode}:${l.quotaKey}`, l.value]));
  const changes = Object.entries(draft).flatMap(([key, text]) => {
    const [tierCode = "", quotaKey = ""] = key.split(":");
    const from = saved.get(key) ?? 0;
    const to = Number(text);
    const ok = text.trim() !== "" && Number.isInteger(to) && to >= 0;
    return ok && to === from ? [] : [{ key, tierCode, quotaKey, from, to, ok }];
  });
  const invalid = changes.some((c) => !c.ok);
  const sizesTouched = tiers.filter((t) => changes.some((c) => c.tierCode === t.code));
  const affected = sizesTouched.reduce((n, t) => n + t.storeCount, 0);
  const label = (key: string) => definitions.find((d) => d.key === key)?.description ?? key;

  return (
    <div className="grid grid-cols-1 gap-6">
      <section className="grid grid-cols-1 gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          Limits
          <InfoTip>A store gets the limits of its size, and the size comes from its plan. To give one store its own limit, open the store and choose Limits & features.</InfoTip>
        </h2>
        <div className="overflow-x-auto rounded-(--radius-card) border border-border-soft bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="sticky left-0 z-10 min-w-44 bg-card">Limit</TableHead>
                <TableHead>What happens</TableHead>
                {tiers.map((t) => (
                  <TableHead key={t.code} className="text-center whitespace-nowrap">
                    {t.code}
                    <span className="block text-xs font-normal text-muted-foreground">{plansBySize[t.code]?.join(", ") ?? "No plan"}</span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {definitions.map((d) => (
                <TableRow key={d.key}>
                  <TableCell className="sticky left-0 z-10 bg-card">
                    <span className="flex items-center gap-1">
                      <span className="font-medium text-foreground">{d.description ?? d.key}</span>
                      {isAdmin ? (
                        <Button size="icon-sm" variant="ghost" aria-label={`Edit ${d.description ?? d.key}`} onClick={() => setDef(d)}>
                          <Pencil aria-hidden />
                        </Button>
                      ) : null}
                    </span>
                    <span className="text-xs text-muted-foreground">{d.unit}</span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{ENFORCEMENT[d.enforcement].label}</TableCell>
                  {tiers.map((t) => {
                    const key = `${t.code}:${d.key}`;
                    const changed = changes.find((c) => c.key === key);
                    return (
                      <TableCell key={t.code} className="text-center">
                        {isAdmin && t.isActive ? (
                          <Input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            aria-label={`${d.description ?? d.key} for size ${t.code}`}
                            aria-invalid={changed ? !changed.ok : undefined}
                            className={cn("mx-auto w-28 text-right tabular-nums", changed && "border-warning ring-1 ring-warning/40")}
                            value={draft[key] ?? String(saved.get(key) ?? 0)}
                            onChange={(e) => setDraft((p) => ({ ...p, [key]: e.target.value }))}
                          />
                        ) : (
                          <span className="tabular-nums">{count(saved.get(key) ?? 0)}</span>
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {changes.length > 0 ? (
          <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-(--radius-card) border border-border-soft bg-card p-3 shadow-md">
            <span className="text-sm text-foreground">
              {plural(changes.length, "unsaved change")}
              {invalid ? ". Limits must be whole numbers, zero or more." : ""}
            </span>
            <span className="flex gap-2">
              <Button size="sm" variant="outline" className="bg-card" onClick={() => setDraft({})}>
                Discard
              </Button>
              <Button size="sm" disabled={invalid} onClick={() => setReviewing(true)}>
                Review and save
              </Button>
            </span>
          </div>
        ) : null}
      </section>

      <section className="grid grid-cols-1 gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">Sizes</h2>
          {isAdmin ? (
            <Button size="sm" variant="outline" className="bg-card" onClick={() => setSize("new")}>
              <Plus aria-hidden /> Add size
            </Button>
          ) : null}
        </div>
        <StaticTable
          rows={tiers}
          getRowId={(t) => t.code}
          empty={{ title: "No sizes" }}
          columns={[
            {
              id: "size",
              header: "Size",
              cell: (t) => (
                <div>
                  <span className="font-medium text-foreground">
                    {t.code}, {t.name}
                  </span>
                  {t.description ? <div className="max-w-md text-xs text-muted-foreground">{t.description}</div> : null}
                </div>
              ),
            },
            { id: "plan", header: "Plan", cell: (t) => plansBySize[t.code]?.join(", ") ?? "–" },
            { id: "stores", header: "Stores", cell: (t) => count(t.storeCount) },
            { id: "status", header: "Status", cell: (t) => <StatusBadge tone={t.isActive ? "success" : "neutral"} label={t.isActive ? "In use" : "Off"} className="normal-case" /> },
          ]}
          {...(isAdmin
            ? {
                rowActions: (t: QuotaTierView) => (
                  <RowMenu
                    label={`size ${t.code}`}
                    actions={[
                      { label: "Edit", icon: Pencil, onSelect: () => setSize(t) },
                      t.isActive && { label: "Turn off", icon: PowerOff, disabled: t.storeCount > 0, separated: true, onSelect: () => setRemoving({ tier: t, how: "off" }) },
                      !BUILT_IN.has(t.code) && { label: "Delete", icon: Trash2, destructive: true, disabled: t.storeCount > 0, onSelect: () => setRemoving({ tier: t, how: "delete" }) },
                    ]}
                  />
                ),
              }
            : {})}
          card={(t) => ({ title: `${t.code}, ${t.name}`, badge: <StatusBadge tone={t.isActive ? "success" : "neutral"} label={t.isActive ? "In use" : "Off"} className="normal-case" />, lines: [plansBySize[t.code]?.join(", ") ?? "No plan uses it", plural(t.storeCount, "store")] })}
        />
      </section>

      <ConfirmDialog
        open={reviewing}
        onOpenChange={setReviewing}
        title={`Save ${plural(changes.length, "limit")}?`}
        description={`${plural(affected, "store")} on size ${sizesTouched.map((t) => t.code).join(", ")} ${affected === 1 ? "gets" : "get"} the new limits at once. Stores with their own limit are not changed.`}
        confirmLabel="Save limits"
        pending={busy}
        onConfirm={() =>
          void run(() => client.quotas.updateLimits({ updates: changes.map((c) => ({ tierCode: c.tierCode, quotaKey: c.quotaKey, value: c.to })) }), "Limits saved", "Could not save the limits").then((ok) => {
            if (!ok) return;
            setDraft({});
            setReviewing(false);
          })
        }
      >
        <ul className="max-h-60 divide-y divide-border-soft overflow-y-auto text-sm">
          {changes.map((c) => (
            <li key={c.key} className="flex flex-wrap justify-between gap-2 py-1.5">
              <span>
                {label(c.quotaKey)}, {c.tierCode}
              </span>
              <span className="tabular-nums">
                {count(c.from)} → <strong className="font-semibold">{c.ok ? count(c.to) : "?"}</strong>
              </span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={removing?.how === "delete" ? `Delete size ${removing.tier.code}?` : `Turn off size ${removing?.tier.code ?? ""}?`}
        description={removing?.how === "delete" ? "The size and its limits are removed. This cannot be undone." : "New stores can no longer get this size. You can turn it on again from Edit."}
        confirmLabel={removing?.how === "delete" ? "Delete size" : "Turn off"}
        destructive
        pending={busy}
        onConfirm={() => {
          if (!removing) return;
          const { tier, how } = removing;
          void run(() => (how === "delete" ? client.quotas.deleteTier({ code: tier.code }) : client.quotas.deactivateTier({ code: tier.code })), how === "delete" ? "Size deleted" : "Size turned off", "Could not change the size").then((ok) => ok && setRemoving(null));
        }}
      />
      {size ? <SizeDrawer key={size === "new" ? "new" : size.code} tier={size === "new" ? null : size} nextSort={tiers.length * 10} busy={busy} onClose={() => setSize(null)} run={run} /> : null}
      {def ? <DefinitionDialog key={def.key} def={def} busy={busy} onClose={() => setDef(null)} run={run} /> : null}
    </div>
  );
}

type Run = (fn: () => Promise<unknown>, done: string, failed: string) => Promise<boolean>;

function SizeDrawer({ tier, nextSort, busy, onClose, run }: { tier: QuotaTierView | null; nextSort: number; busy: boolean; onClose: () => void; run: Run }) {
  const [code, setCode] = useState(tier?.code ?? "");
  const [name, setName] = useState(tier?.name ?? "");
  const [description, setDescription] = useState(tier?.description ?? "");
  const [active, setActive] = useState(tier?.isActive ?? true);
  const ready = /^[A-Z0-9_-]+$/.test(code) && name.trim().length > 0;
  const save = () =>
    void run(
      () =>
        tier
          ? client.quotas.updateTier({ code: tier.code, name: name.trim(), description: description.trim() || null, isActive: active })
          : client.quotas.createTier({ code, name: name.trim(), sort: nextSort, isPublic: false, ...(description.trim() ? { description: description.trim() } : {}) }),
      tier ? "Size saved" : `Size ${code} added. Set its limits in the table.`,
      "Could not save the size",
    ).then((ok) => ok && onClose());
  return (
    <Drawer
      title={tier ? `Size ${tier.code}` : "Add size"}
      description="A size is a set of limits. Prices are on the plans, not here."
      onClose={onClose}
      footer={
        <>
          <Button size="sm" variant="outline" className="bg-card" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={!ready || busy} onClick={save}>
            {tier ? "Save size" : "Add size"}
          </Button>
        </>
      }
    >
      {tier ? null : (
        <div className="grid gap-1.5">
          <Label htmlFor="size-code">Code</Label>
          <Input id="size-code" className="w-40" maxLength={32} value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))} placeholder="XL" />
          <p className="text-xs text-muted-foreground">Cannot be changed later.</p>
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="size-name">Name</Label>
        <Input id="size-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="size-description">Description (optional)</Label>
        <Textarea id="size-description" rows={2} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      {tier && !tier.isActive ? (
        <Label className="flex items-center justify-between gap-3 rounded-md border border-border p-3 font-normal">
          Stores can get this size
          <Switch checked={active} onCheckedChange={(c) => setActive(Boolean(c))} />
        </Label>
      ) : null}
    </Drawer>
  );
}

function DefinitionDialog({ def, busy, onClose, run }: { def: QuotaDefinitionView; busy: boolean; onClose: () => void; run: Run }) {
  const [description, setDescription] = useState(def.description ?? "");
  const [enforcement, setEnforcement] = useState(def.enforcement);
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={def.description ?? def.key}
      description="Changes the name of this limit and what happens when a store reaches it, for every store."
      confirmLabel="Save"
      pending={busy}
      confirmDisabled={!description.trim()}
      onConfirm={() => void run(() => client.quotas.updateDefinition({ key: def.key, description: description.trim(), unit: def.unit, enforcement }), "Limit saved", "Could not save the limit").then((ok) => ok && onClose())}
    >
      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="def-name">Name</Label>
          <Input id="def-name" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <span className="text-sm font-medium">At the limit</span>
          <SimpleSelect ariaLabel="At the limit" value={enforcement} onChange={(v) => setEnforcement(v as typeof enforcement)} options={Object.entries(ENFORCEMENT).map(([value, x]) => ({ value, label: x.label }))} />
          <p className="text-xs text-muted-foreground">{ENFORCEMENT[enforcement].hint}</p>
        </div>
      </div>
    </ConfirmDialog>
  );
}
