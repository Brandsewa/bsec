import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  SimpleSelect,
  StatusBadge,
  toast,
} from "@bs/ui";
import type { TenantPromotionView, TermQuoteView } from "@bs/contracts";
import { Panel } from "../components/parts.tsx";
import { client } from "../lib/orpc.ts";
import { fmtDate, money } from "../lib/format.ts";
import { gatewayName } from "../lib/labels.tsx";
import { messageOf } from "../lib/errors.ts";
import { useHasRole } from "../lib/user-context.tsx";
import { describePromotion } from "./Promotions.tsx";

const inr = (paise: number) => money(paise, "INR");

/** Promotions of one store: what is active, what ended, and (platform owner) give or cancel one. Shown on the Billing tab. */
export function TenantPromotions({ tenantId, planCode }: { tenantId: string; planCode: string }) {
  const isOwner = useHasRole("platform_owner");
  const [granting, setGranting] = useState(false);
  const { data, refetch } = useQuery({ queryKey: ["platform", "tenant-promotions", tenantId], queryFn: () => client.promotions.listForTenant({ tenantId }) });
  const active = (data ?? []).find((g) => g.status === "active");
  const subscription = useQuery({ queryKey: ["platform", "tenant-subscription", tenantId], queryFn: () => client.promotions.subscription({ tenantId }) });
  const [ending, setEnding] = useState<TenantPromotionView | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopping, setStopping] = useState(false);

  async function stopPayment() {
    setStopping(true);
    try {
      const res = await client.promotions.cancelSubscription({ tenantId });
      toast.success(res.cancelAt ? `Automatic payment ends on ${fmtDate(res.cancelAt)}` : "Automatic payment cancelled");
      void subscription.refetch();
    } catch (err) {
      toast.error(messageOf(err, "Could not cancel the subscription"));
    } finally {
      setStopping(false);
      setConfirmStop(false);
    }
  }

  async function cancel(g: TenantPromotionView) {
    try {
      await client.promotions.cancelGrant({ id: g.id });
      toast.success(g.kind === "lifetime_free" ? "Lifetime free ended. The store has the usual grace period to choose a plan." : "Promotion cancelled. The store is back on list price.");
      void refetch();
    } catch (err) {
      toast.error(messageOf(err, "Could not cancel the promotion"));
    }
  }

  return (
    <Panel
      title="Promotions and free periods"
      action={
        isOwner && !active ? (
          <Button size="sm" variant="outline" className="bg-card" onClick={() => setGranting(true)}>
            Give a promotion
          </Button>
        ) : undefined
      }
    >

      {subscription.data?.hasSubscription ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 p-3 text-sm">
          <p className="text-muted-foreground">
            {subscription.data.approved ? "Automatic payment is set up" : "A payment checkout was started but not approved"} ({gatewayName(subscription.data.gateway)})
            {subscription.data.cancelAt ? `. It ends on ${fmtDate(subscription.data.cancelAt)}` : ""}.
          </p>
          {isOwner && !subscription.data.cancelAt ? (
            <Button size="sm" variant="outline" onClick={() => setConfirmStop(true)}>
              Stop automatic payment
            </Button>
          ) : null}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmStop}
        onOpenChange={setConfirmStop}
        title="Stop automatic payment?"
        description="An active subscription ends at the end of the paid period. One that has not charged yet is cancelled at once and the trial carries on."
        confirmLabel="Stop payment"
        cancelLabel="Keep"
        destructive
        pending={stopping}
        onConfirm={() => void stopPayment()}
      />

      {(data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No promotions for this store.</p>
      ) : (
        <ul className="divide-y divide-border-soft text-sm">
          {(data ?? []).map((g) => (
            <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
              <div>
                <div className="font-medium text-foreground">
                  {describePromotion(g)}
                  {g.promotionCode ? <span className="ml-2 font-mono text-muted-foreground">{g.promotionCode}</span> : <span className="ml-2 text-muted-foreground">custom</span>}
                </div>
                <div className="text-muted-foreground">
                  {g.source === "code" ? "Used at signup" : "Given by staff"}{g.kind === "lifetime_free" ? "" : ` · ${g.termMonths}-month prepaid term`} · {fmtDate(g.startsAt)} to {g.kind === "lifetime_free" ? "no end" : fmtDate(g.endsAt)}
                  {g.note ? ` · ${g.note}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge tone={g.status === "active" ? "success" : "neutral"} label={g.status} />
                {g.status === "active" && isOwner ? (
                  <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setEnding(g)}>
                    End
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {active?.kind === "lifetime_free" ? (
        <p className="mt-3 text-xs text-muted-foreground">This store never pays and keeps this on any plan it chooses. If you cancel it, the store gets the usual grace period to choose a plan, then is paused until it pays.</p>
      ) : null}
      {active?.kind === "free_months" ? (
        <p className="mt-3 text-xs text-muted-foreground">
          When the free period ends on {fmtDate(active.endsAt)}, the store is suspended until its owner chooses a plan, unless it has started paying.
        </p>
      ) : null}

      <GrantDialog
        open={granting}
        tenantId={tenantId}
        planCode={planCode}
        approvedSubscription={Boolean(subscription.data?.approved)}
        onClose={() => setGranting(false)}
        onGranted={() => {
          setGranting(false);
          void refetch();
          void subscription.refetch();
        }}
      />
      <ConfirmDialog
        open={ending !== null}
        onOpenChange={(o) => !o && setEnding(null)}
        title="End this promotion?"
        description={ending?.kind === "lifetime_free" ? "The store gets the usual grace period to choose a plan, then is paused until it pays." : "The store goes back to the normal price."}
        confirmLabel="End promotion"
        cancelLabel="Keep"
        destructive
        onConfirm={() => {
          if (ending) void cancel(ending).then(() => setEnding(null));
        }}
      />
    </Panel>
  );
}

function GrantDialog({ open, tenantId, planCode, approvedSubscription, onClose, onGranted }: { open: boolean; tenantId: string; planCode: string; approvedSubscription: boolean; onClose: () => void; onGranted: () => void }) {
  const [cancelSub, setCancelSub] = useState(false);
  const [mode, setMode] = useState<"promotion" | "custom">("custom");
  const [promotionId, setPromotionId] = useState("");
  const [kind, setKind] = useState<"free_months" | "percent_off" | "lifetime_free">("free_months");
  const [percent, setPercent] = useState("50");
  const [months, setMonths] = useState("12");
  const [term, setTerm] = useState("12");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const promos = useQuery({ queryKey: ["platform", "promotions"], queryFn: () => client.promotions.list(), enabled: open });
  const activePromos = (promos.data ?? []).filter((p) => p.isActive && !p.archivedAt);

  const terms = (): { promotionId: string } | { custom: { kind: "free_months" | "percent_off" | "lifetime_free"; percentOff?: number; durationMonths: number } } | null => {
    if (mode === "promotion") return promotionId ? { promotionId } : null;
    if (kind === "lifetime_free") return { custom: { kind, durationMonths: 12 } };
    const m = Number(months);
    if (!Number.isInteger(m) || m < 1 || m > 12) return null;
    if (kind === "percent_off") {
      const p = Number(percent);
      if (!Number.isInteger(p) || p < 1 || p > 100) return null;
      return { custom: { kind, percentOff: p, durationMonths: m } };
    }
    return { custom: { kind, durationMonths: m } };
  };

  // Live preview of what the prepaid term costs with these terms.
  const t0 = terms();
  const chosenPromo = mode === "promotion" ? activePromos.find((p) => p.id === promotionId) : undefined;
  const chosenKind = mode === "promotion" ? chosenPromo?.kind : kind;
  const chosenPercent = mode === "promotion" ? chosenPromo?.percentOff : Number(percent);
  const lifetime = chosenKind === "lifetime_free";
  // Free terms cannot sit on top of automatic payment: it has to be cancelled first.
  const needsCancel = approvedSubscription && chosenKind !== undefined && (chosenKind !== "percent_off" || chosenPercent === 100);
  const quoteQuery = useQuery({
    queryKey: ["platform", "promotion-quote", planCode, term, JSON.stringify(t0)],
    queryFn: () => client.promotions.quote({ planCode, termMonths: Number(term) as 6 | 12 | 36, ...(t0 as NonNullable<typeof t0>) }),
    enabled: open && t0 !== null && planCode !== "",
    retry: false,
  });
  const quote: TermQuoteView | null = t0 !== null && quoteQuery.data ? quoteQuery.data : null;

  async function submit() {
    const t = terms();
    if (!t) return setError("Check the promotion terms: 1 to 12 months, and a percentage from 1 to 100.");
    if (needsCancel && !cancelSub) return setError("Tick the box to cancel the store's subscription, or choose a discount instead.");
    setError(null);
    setBusy(true);
    try {
      await client.promotions.grant({ tenantId, termMonths: (lifetime ? 12 : Number(term)) as 6 | 12 | 36, note: note.trim() || undefined, ...(needsCancel ? { cancelSubscription: true } : {}), ...t });
      toast.success("Promotion given");
      onGranted();
    } catch (err) {
      setError(messageOf(err, "Could not give the promotion"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Give a promotion</DialogTitle>
          <DialogDescription>The store keeps the promotion if it changes plan. One promotion at a time: at most 12 months, or free for life.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2 text-sm">
          <div className="grid gap-1.5">
            <span className="font-medium">Use</span>
            <SimpleSelect ariaLabel="Promotion source" value={mode} onChange={(v) => setMode(v as typeof mode)} options={[{ value: "custom", label: "Custom terms (for example a free year)" }, { value: "promotion", label: "An existing promotion" }]} />
          </div>
          {mode === "promotion" ? (
            <div className="grid gap-1.5">
              <span className="font-medium">Promotion</span>
              <SimpleSelect ariaLabel="Promotion" value={promotionId} onChange={setPromotionId} placeholder="Choose…" options={activePromos.map((p) => ({ value: p.id, label: `${p.code}: ${describePromotion(p)}` }))} />
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              <div className="grid gap-1.5">
                <span className="font-medium">Type</span>
                <SimpleSelect ariaLabel="Type" value={kind} onChange={(v) => setKind(v as typeof kind)} options={[{ value: "free_months", label: "Free months" }, { value: "percent_off", label: "Percent off" }, { value: "lifetime_free", label: "Lifetime free" }]} />
              </div>
              {kind === "percent_off" ? (
                <div className="grid gap-1.5">
                  <label htmlFor="grant-pct" className="font-medium">Percent off</label>
                  <Input id="grant-pct" type="number" min={1} max={100} value={percent} onChange={(e) => setPercent(e.target.value)} />
                </div>
              ) : (
                <div />
              )}
              {kind === "lifetime_free" ? (
                <div />
              ) : (
                <div className="grid gap-1.5">
                  <label htmlFor="grant-months" className="font-medium">Months (max 12)</label>
                  <Input id="grant-months" type="number" min={1} max={12} value={months} onChange={(e) => setMonths(e.target.value)} />
                </div>
              )}
            </div>
          )}
          {lifetime ? null : (
            <div className="grid gap-1.5">
              <span className="font-medium">Prepaid term (for the price preview)</span>
              <SimpleSelect ariaLabel="Prepaid term" value={term} onChange={setTerm} options={[{ value: "6", label: "6 months" }, { value: "12", label: "1 year" }, { value: "36", label: "3 years" }]} />
            </div>
          )}
          <div className="grid gap-1.5">
            <label htmlFor="grant-note" className="font-medium">Note (optional)</label>
            <Input id="grant-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Why this store gets it" />
          </div>

          {needsCancel ? (
            <label className="flex items-start gap-2 rounded-md bg-muted/40 p-3 text-muted-foreground">
              <Checkbox checked={cancelSub} onCheckedChange={(c) => setCancelSub(Boolean(c))} />
              <span>This store has automatic payment set up. Cancel that subscription now, so it is never charged again.</span>
            </label>
          ) : null}

          {quote && !lifetime ? (
            <div className="rounded-md border border-border bg-muted/30 p-3" aria-label="Term quote">
              <p className="font-semibold text-foreground">
                {quote.planName} for {quote.termMonths} months: {inr(quote.totalPaise)}
                {quote.discountPaise > 0 ? <span className="font-normal text-muted-foreground"> (list {inr(quote.listTotalPaise)}, you save {inr(quote.discountPaise)})</span> : null}
              </p>
              <ul className="mt-1 text-muted-foreground">
                {quote.lines.map((l) => (
                  <li key={l.fromMonth}>
                    Months {l.fromMonth} to {l.toMonth}: {l.label}, {inr(l.monthlyPaise)} a month
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-muted-foreground">A preview of the price with these terms, in rupees.</p>
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-2.5 font-medium text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? "Saving…" : "Give promotion"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
