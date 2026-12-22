import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Checkbox, ConfirmDialog, EmptyState, Input, Label, PageContainer, PageHeader, PageSkeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, toast } from "@bs/ui";
import type { BillingResetStoreView } from "@bs/contracts";
import { client } from "../lib/orpc.ts";
import { messageOf } from "../lib/errors.ts";
import { useHasRole } from "../lib/user-context.tsx";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN") : "-");
const PAYMENT = { approved: "Set up", unapproved: "Started, not approved" } as const;

/** Puts chosen stores back to a fresh trial on their current plan (platform owner only). Review the list, then confirm. */
export function BillingReset() {
  const isOwner = useHasRole("platform_owner");
  const query = useQuery({ queryKey: ["platform", "billing-reset"], queryFn: () => client.billingReset.preview(), enabled: isOwner });
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [days, setDays] = useState("30");
  const [phrase, setPhrase] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Array<{ tenantId: string; name: string; error: string }>>([]);

  if (!isOwner) {
    return (
      <PageContainer size="full">
        <PageHeader title="Reset billing" />
        <EmptyState title="Platform owner only" description="Only the platform owner can reset billing." />
      </PageContainer>
    );
  }
  if (query.isLoading) return <PageSkeleton />;
  if (!query.data) {
    return (
      <PageContainer size="full">
        <PageHeader title="Reset billing" />
        <EmptyState title="Could not load the stores" description={messageOf(query.error, "Try again.")} />
      </PageContainer>
    );
  }

  const stores = query.data.stores;
  // Until the owner changes anything, every store is ticked except those that are free for life.
  const selected = chosen ?? new Set(stores.filter((s) => !s.lifetimeFree).map((s) => s.tenantId));
  const picked = stores.filter((s) => selected.has(s.tenantId));
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setChosen(next);
  };
  const n = Number(days);
  const validDays = Number.isInteger(n) && n >= 1 && n <= 365;
  const ready = picked.length > 0 && validDays && phrase === query.data.phrase;

  async function run() {
    setBusy(true);
    try {
      const res = await client.billingReset.run({ tenantIds: picked.map((s) => s.tenantId), days: n, phrase, includeLifetime: picked.some((s) => s.lifetimeFree) });
      setFailed(res.failed);
      toast[res.failed.length > 0 ? "error" : "success"](`${res.reset} store${res.reset === 1 ? "" : "s"} reset${res.failed.length > 0 ? `, ${res.failed.length} not changed` : ""}`);
      setPhrase("");
      void query.refetch();
    } catch (err) {
      toast.error(messageOf(err, "Could not reset billing"));
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  }

  const row = (s: BillingResetStoreView) => (
    <TableRow key={s.tenantId} className="hover:bg-muted/30">
      <TableCell className="px-4">
        <Checkbox aria-label={`Reset ${s.name}`} checked={selected.has(s.tenantId)} onCheckedChange={(c) => toggle(s.tenantId, Boolean(c))} />
      </TableCell>
      <TableCell>
        <div className="text-xs font-medium text-foreground">{s.name}</div>
        <div className="text-[11px] text-muted-foreground">{s.slug}</div>
      </TableCell>
      <TableCell className="text-xs capitalize text-muted-foreground">{s.planCode ?? "-"}</TableCell>
      <TableCell className="text-xs text-muted-foreground">{(s.subscriptionStatus ?? "none").replaceAll("_", " ")}{s.storeStatus === "suspended" ? " (paused)" : ""}</TableCell>
      <TableCell className="text-xs text-muted-foreground">{day(s.periodEnd)}</TableCell>
      <TableCell className="text-xs text-muted-foreground">{s.lifetimeFree ? "Free for life" : (s.promotion ?? "-")}</TableCell>
      <TableCell className="px-4 text-xs text-muted-foreground">{s.payment ? PAYMENT[s.payment] : "-"}</TableCell>
    </TableRow>
  );

  return (
    <PageContainer size="full">
      <PageHeader title="Reset billing" description="Puts the ticked stores back to a fresh trial on their current plan. Payment subscriptions are cancelled and running promotions end. Products, orders and invoices are not touched. Take a database backup first." />

      {stores.length === 0 ? (
        <EmptyState title="No stores" description="There are no stores to reset." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="w-10 px-4">
                  <Checkbox aria-label="Tick all stores" checked={picked.length === stores.length} onCheckedChange={(c) => setChosen(new Set(c ? stores.map((s) => s.tenantId) : []))} />
                </TableHead>
                <TableHead>Store</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Ends</TableHead>
                <TableHead>Promotion</TableHead>
                <TableHead className="px-4">Payment</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>{stores.map(row)}</TableBody>
          </Table>
        </div>
      )}

      {failed.length > 0 ? (
        <div role="alert" className="mt-4 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
          <p className="font-semibold">Not changed:</p>
          {failed.map((f) => (
            <p key={f.tenantId}>{f.name}: {f.error}</p>
          ))}
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap items-end gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="reset-days" className="text-xs font-semibold">Trial length (days)</Label>
          <Input id="reset-days" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} className="w-32" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="reset-phrase" className="text-xs font-semibold">Type {query.data.phrase} to confirm</Label>
          <Input id="reset-phrase" value={phrase} onChange={(e) => setPhrase(e.target.value)} autoComplete="off" spellCheck={false} className="w-56" />
        </div>
        <Button variant="destructive" disabled={!ready || busy} onClick={() => setConfirmOpen(true)}>
          Reset {picked.length} store{picked.length === 1 ? "" : "s"}
        </Button>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Reset billing for ${picked.length} store${picked.length === 1 ? "" : "s"}?`}
        description={`Each gets a ${days}-day trial from today. Their payment subscriptions are cancelled and promotions end. This cannot be undone.`}
        confirmLabel="Reset billing"
        cancelLabel="Keep"
        destructive
        pending={busy}
        onConfirm={() => void run()}
      />
    </PageContainer>
  );
}
