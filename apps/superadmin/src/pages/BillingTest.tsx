import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Checkbox, EmptyState, Input, Label, Switch, toast } from "@bs/ui";
import type { BillingTestView } from "@bs/contracts";
import { ToolHeading } from "../components/parts.tsx";
import { client } from "../lib/orpc.ts";
import { messageOf } from "../lib/errors.ts";
import { useHasRole } from "../lib/user-context.tsx";

type Plan = BillingTestView["plans"][number];

/** The hidden live-billing test plans (docs/LIVE-BILLING-TEST-GUIDE.md) and the lock that limits live payments to their stores. */
export function BillingTest() {
  const isOwner = useHasRole("platform_owner");
  const query = useQuery({ queryKey: ["platform", "billing-test"], queryFn: () => client.billingTest.get(), enabled: isOwner });
  const [locking, setLocking] = useState(false);

  if (!isOwner) {
    return (
      <section className="grid grid-cols-1 gap-4">
        <ToolHeading title="Billing test" />
        <EmptyState title="Platform owner only" description="Only the platform owner can set up billing tests." />
      </section>
    );
  }
  if (query.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!query.data) {
    return (
      <section className="grid grid-cols-1 gap-4">
        <ToolHeading title="Billing test" />
        <EmptyState title="Could not load" description={messageOf(query.error, "Try again.")} />
      </section>
    );
  }
  const data = query.data;

  async function setLock(locked: boolean) {
    setLocking(true);
    try {
      await client.billingTest.setLock({ locked });
      toast.success(locked ? "Only test stores can pay now" : "Every store can pay now");
      void query.refetch();
    } catch (err) {
      toast.error(messageOf(err, "Could not change the lock"));
    } finally {
      setLocking(false);
    }
  }

  return (
    <section className="grid grid-cols-1 gap-4">
      <ToolHeading title="Billing test" description="Two hidden plans for testing real subscription charges. Only the ticked stores see them; your real plans are not touched." />

      <div className="flex items-center justify-between gap-4 rounded-(--radius-card) border border-border-soft bg-card p-4">
        <div className="text-sm">
          <p className="text-sm font-semibold text-foreground">Limit live payments to test stores</p>
          <p className="text-muted-foreground">While the keys are live, no other store can start a payment. Payments are in {data.mode} mode now.</p>
        </div>
        <Switch checked={data.liveTestLock} disabled={locking} onCheckedChange={(c) => void setLock(Boolean(c))} aria-label="Limit live payments to test stores" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {data.plans.map((p) => (
          <PlanCard key={p.gateway} plan={p} stores={data.stores} onSaved={() => void query.refetch()} />
        ))}
      </div>
    </section>
  );
}

function PlanCard({ plan, stores, onSaved }: { plan: Plan; stores: BillingTestView["stores"]; onSaved: () => void }) {
  const [price, setPrice] = useState((plan.pricePaise / 100).toString());
  const [usd, setUsd] = useState(plan.priceUsdCents === null ? "" : (plan.priceUsdCents / 100).toString());
  const [days, setDays] = useState(plan.cycleDays.toString());
  const [chosen, setChosen] = useState(() => new Set(plan.tenantIds));
  const [busy, setBusy] = useState(false);
  const razorpay = plan.gateway === "razorpay";

  async function save() {
    setBusy(true);
    try {
      await client.billingTest.save({ gateway: plan.gateway, pricePaise: Math.round(Number(price) * 100), priceUsdCents: usd.trim() ? Math.round(Number(usd) * 100) : null, cycleDays: Number(days), tenantIds: [...chosen] });
      toast.success(razorpay ? "Saved. Now sync plans in Billing settings, Gateways, Razorpay" : "Saved");
      onSaved();
    } catch (err) {
      toast.error(messageOf(err, "Could not save"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid content-start gap-4 rounded-(--radius-card) border border-border-soft bg-card p-4 text-sm">
      <div>
        <p className="text-sm font-semibold text-foreground">{plan.name}</p>
        <p className="text-muted-foreground">
          {razorpay ? "Razorpay's shortest cycle is 7 days. After saving, sync plans in Billing settings, Gateways, Razorpay." : "Cashfree can charge every day with UPI AutoPay."}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`${plan.gateway}-price`}>Price (₹)</Label>
          <Input id={`${plan.gateway}-price`} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${plan.gateway}-days`}>Every (days)</Label>
          <Input id={`${plan.gateway}-days`} type="number" min={razorpay ? 7 : 1} max={365} value={days} onChange={(e) => setDays(e.target.value)} />
        </div>
        {razorpay ? (
          <div className="grid gap-1.5">
            <Label htmlFor={`${plan.gateway}-usd`}>USD (optional)</Label>
            <Input id={`${plan.gateway}-usd`} inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} />
          </div>
        ) : null}
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 font-semibold">Stores that can use it</legend>
        <div className="grid max-h-48 gap-2 overflow-y-auto">
          {stores.map((s) => (
            <label key={s.tenantId} className="flex items-center gap-2">
              <Checkbox
                checked={chosen.has(s.tenantId)}
                onCheckedChange={(c) =>
                  setChosen((prev) => {
                    const next = new Set(prev);
                    if (c) next.add(s.tenantId);
                    else next.delete(s.tenantId);
                    return next;
                  })
                }
              />
              {s.name} <span className="text-muted-foreground">{s.slug}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <Button size="sm" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save plan"}</Button>
      </div>
    </div>
  );
}
