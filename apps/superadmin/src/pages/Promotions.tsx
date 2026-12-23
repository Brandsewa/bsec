import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Pencil, Plus, Power, Trash2 } from "lucide-react";
import {
  Button,
  Checkbox,
  ConfirmDialog,
  DatePicker,
  EmptyState,
  Input,
  Label,
  PageContainer,
  PageHeader,
  PageSkeleton,
  ScrollTabs,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SimpleSelect,
  StatusBadge,
  Switch,
  Textarea,
  toast,
} from "@bs/ui";
import type { PromotionStoreView, PromotionView } from "@bs/contracts";
import { LoadError } from "../components/page-state.tsx";
import { StaticTable } from "../components/parts.tsx";
import { RowMenu } from "../components/row-menu.tsx";
import { StoreCell } from "../components/store-cell.tsx";
import { client } from "../lib/orpc.ts";
import { fmtDate } from "../lib/format.ts";
import { SearchBox } from "../components/search-box.tsx";
import { useCreateIntent, useSearchText } from "../lib/url-intents.ts";
import { messageOf } from "../lib/errors.ts";
import { useHasRole } from "../lib/user-context.tsx";

const PLAN_CODES = [
  { code: "starter", label: "Starter" },
  { code: "growth", label: "Growth" },
  { code: "pro", label: "Pro" },
];

type Kind = PromotionView["kind"];
const KIND_OPTIONS: Array<{ value: Kind; label: string }> = [
  { value: "percent_off", label: "Percent off" },
  { value: "free_months", label: "Free months" },
  { value: "lifetime_free", label: "Lifetime free" },
];

export function describePromotion(p: Pick<PromotionView, "kind" | "percentOff" | "durationMonths">): string {
  if (p.kind === "lifetime_free") return "Free for life";
  const months = `${p.durationMonths} month${p.durationMonths === 1 ? "" : "s"}`;
  return p.kind === "free_months" ? `Free for ${months}` : `${p.percentOff}% off for ${months}`;
}

/** Razorpay can only discount through an offer made in its dashboard, so without one the code cannot be paid there. */
const noOffer = (p: PromotionView) => p.kind === "percent_off" && p.percentOff !== 100 && !p.razorpayOfferIdTest && !p.razorpayOfferIdLive;

/** A promotion can be edited only while no store has used it; a used one keeps the terms stores were promised. */
const isUsed = (p: PromotionView) => p.redeemedCount > 0;

type Drawer = { kind: "create" } | { kind: "open"; promo: PromotionView } | null;

export function Promotions() {
  const isOwner = useHasRole("platform_owner");
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [tab, setTab] = useState<"live" | "archived">("live");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<PromotionView | null>(null);
  const [deleting, setDeleting] = useState(false);

  const query = useQuery({ queryKey: ["platform", "promotions"], queryFn: () => client.promotions.list() });
  const { data, isLoading, refetch } = query;
  const [search, setSearch] = useSearchText();
  useCreateIntent(isOwner, () => setDrawer({ kind: "create" }));
  const q = search.trim().toLowerCase();
  const all = data ?? [];
  const archivedCount = all.filter((p) => p.archivedAt).length;
  // The list is complete (not capped), so filtering here finds everything.
  const shown = all.filter((p) => (tab === "archived" ? Boolean(p.archivedAt) : !p.archivedAt)).filter((p) => !q || `${p.code} ${p.name}`.toLowerCase().includes(q));

  async function run(p: PromotionView, action: () => Promise<unknown>, done: string, fail: string) {
    setBusyId(p.id);
    try {
      await action();
      toast.success(done);
      void refetch();
    } catch (err) {
      toast.error(messageOf(err, fail));
    } finally {
      setBusyId(null);
    }
  }

  const setActive = (p: PromotionView, isActive: boolean) =>
    run(p, () => client.promotions.update({ id: p.id, isActive }), `${p.code} ${isActive ? "turned on" : "turned off"}`, "Could not update the promotion");
  const setArchived = (p: PromotionView, archived: boolean) =>
    run(p, () => client.promotions.setArchived({ id: p.id, archived }), archived ? `${p.code} archived` : `${p.code} restored. Turn it on when you are ready.`, archived ? "Could not archive the promotion" : "Could not restore the promotion");

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await client.promotions.delete({ id: toDelete.id });
      toast.success(`${toDelete.code} deleted`);
      setToDelete(null);
      void refetch();
    } catch (err) {
      toast.error(messageOf(err, "Could not delete the promotion"));
      setToDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  if (isLoading) return <PageSkeleton />;

  return (
    <PageContainer size="full">
      <PageHeader
        title="Promotions"
        description="Discounts and free periods for new and existing stores. A promotion lasts at most 12 months, or is free for life. Only the platform owner can create or grant them."
        aside={
          isOwner ? (
            <Button size="sm" onClick={() => setDrawer({ kind: "create" })}>
              <Plus aria-hidden /> New promotion
            </Button>
          ) : undefined
        }
      />

      <ScrollTabs
        value={tab}
        onChange={(v) => setTab(v as "live" | "archived")}
        tabs={[
          { id: "live", label: "Promotions", count: all.length - archivedCount },
          { id: "archived", label: "Archived", count: archivedCount },
        ]}
      />
      <SearchBox value={search} onChange={setSearch} label="Search promotions" placeholder="Code or name" />
      {query.error && !data ? (
        <LoadError error={query.error} what="promotions" onRetry={() => void refetch()} />
      ) : (
        <StaticTable
          rows={shown}
          getRowId={(p) => p.id}
          onOpen={(p) => setDrawer({ kind: "open", promo: p })}
          empty={{
            title: q ? "No promotions match" : tab === "archived" ? "Nothing archived" : "No promotions yet",
            description: tab === "archived" ? "Archived promotions wait here until you restore or delete them." : "Create a code for signups, or give a free period to a store from its Billing tab.",
          }}
          columns={[
            {
              id: "code",
              header: "Code",
              cell: (p) => (
                <div>
                  <div className="font-mono font-medium text-foreground">{p.code}</div>
                  <div className="text-xs text-muted-foreground">{p.name}</div>
                </div>
              ),
            },
            {
              id: "offer",
              header: "Offer",
              cell: (p) => (
                <div>
                  {describePromotion(p)}
                  {noOffer(p) ? <div className="text-xs text-warning">Cannot be used with Razorpay yet</div> : null}
                </div>
              ),
            },
            { id: "plans", header: "Plans", cell: (p) => (p.appliesToPlanCodes.length === 0 ? "All plans" : p.appliesToPlanCodes.map((c) => PLAN_CODES.find((x) => x.code === c)?.label ?? c).join(", ")) },
            { id: "used", header: "Used", cell: (p) => `${p.redeemedCount}${p.maxRedemptions ? ` of ${p.maxRedemptions}` : ""}` },
            { id: "valid", header: "Valid", cell: (p) => `${p.validFrom ? fmtDate(p.validFrom) : "Now"} to ${p.validUntil ? fmtDate(p.validUntil) : "no end"}` },
            {
              id: "on",
              header: tab === "archived" ? "Archived" : "On",
              cell: (p) =>
                p.archivedAt ? (
                  fmtDate(p.archivedAt)
                ) : (
                  <span onClick={(e) => e.stopPropagation()}>
                    <Switch checked={p.isActive} disabled={!isOwner || busyId === p.id} onCheckedChange={(c) => void setActive(p, Boolean(c))} aria-label={`${p.code} on`} />
                  </span>
                ),
            },
          ]}
          rowActions={(p) => (
            <RowMenu
              label={p.code}
              actions={[
                { label: isOwner && !isUsed(p) && !p.archivedAt ? "Edit" : "Details", icon: Pencil, onSelect: () => setDrawer({ kind: "open", promo: p }) },
                isOwner && !p.archivedAt && { label: p.isActive ? "Turn off" : "Turn on", icon: Power, onSelect: () => void setActive(p, !p.isActive) },
                isOwner && !p.archivedAt && { label: "Archive", icon: Archive, separated: true, onSelect: () => void setArchived(p, true) },
                isOwner && Boolean(p.archivedAt) && { label: "Restore", icon: ArchiveRestore, separated: true, onSelect: () => void setArchived(p, false) },
                isOwner && Boolean(p.archivedAt) && { label: "Delete", icon: Trash2, destructive: true, onSelect: () => setToDelete(p) },
              ]}
            />
          )}
          card={(p) => ({ title: p.code, badge: p.archivedAt ? undefined : <StatusBadge tone={p.isActive ? "success" : "neutral"} label={p.isActive ? "On" : "Off"} />, lines: [p.name, describePromotion(p), `Used ${p.redeemedCount}${p.maxRedemptions ? ` of ${p.maxRedemptions}` : ""}`] })}
        />
      )}

      {drawer ? (
        <PromotionDrawer
          key={drawer.kind === "open" ? drawer.promo.id : "new"}
          promo={drawer.kind === "open" ? drawer.promo : null}
          isOwner={isOwner}
          onClose={() => setDrawer(null)}
          onSaved={() => {
            setDrawer(null);
            void refetch();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete ${toDelete?.code ?? "promotion"}?`}
        description={
          toDelete && isUsed(toDelete)
            ? `This cannot be undone. ${toDelete.redeemedCount} store${toDelete.redeemedCount === 1 ? "" : "s"} used it; their promotions keep their terms and the code, but the promo code itself stops existing.`
            : "This cannot be undone. Nobody has used this promotion."
        }
        confirmLabel="Delete"
        cancelLabel="Keep"
        destructive
        pending={deleting}
        onConfirm={() => void confirmDelete()}
      />
    </PageContainer>
  );
}

const toDay = (iso: string | null): Date | undefined => (iso ? new Date(iso) : undefined);

function PromotionDrawer({ promo, isOwner, onClose, onSaved }: { promo: PromotionView | null; isOwner: boolean; onClose: () => void; onSaved: () => void }) {
  const creating = promo === null;
  const used = promo ? isUsed(promo) : false;
  const archived = Boolean(promo?.archivedAt);
  // Read-only once a store has used it, once archived, and for anyone but the platform owner.
  const locked = !isOwner || used || archived;

  const [code, setCode] = useState(promo?.code ?? "");
  const [name, setName] = useState(promo?.name ?? "");
  const [description, setDescription] = useState(promo?.description ?? "");
  const [kind, setKind] = useState<Kind>(promo?.kind ?? "percent_off");
  const [percent, setPercent] = useState(String(promo?.percentOff ?? 20));
  const [months, setMonths] = useState(String(promo?.durationMonths ?? 12));
  const [plans, setPlans] = useState<string[]>(promo?.appliesToPlanCodes ?? []);
  const [max, setMax] = useState(promo?.maxRedemptions ? String(promo.maxRedemptions) : "");
  const [validFrom, setValidFrom] = useState<Date | undefined>(toDay(promo?.validFrom ?? null));
  const [validUntil, setValidUntil] = useState<Date | undefined>(toDay(promo?.validUntil ?? null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offerTest, setOfferTest] = useState(promo?.razorpayOfferIdTest ?? "");
  const [offerLive, setOfferLive] = useState(promo?.razorpayOfferIdLive ?? "");
  // Payment set-up is not a term: the owner can add it to a promotion stores have already used.
  const offersEditable = isOwner && !archived;
  const offersChanged = offerTest.trim() !== (promo?.razorpayOfferIdTest ?? "") || offerLive.trim() !== (promo?.razorpayOfferIdLive ?? "");
  const [pane, setPane] = useState<"settings" | "stores">("settings");
  const stores = useQuery({
    queryKey: ["platform", "promotion-stores", promo?.id],
    queryFn: () => (promo ? client.promotions.listStores({ id: promo.id }) : Promise.resolve<PromotionStoreView[]>([])),
    enabled: promo !== null,
  });
  const activeStores = (stores.data ?? []).filter((s) => s.status === "active").length;

  async function submit() {
    const m = Number(months);
    if (kind !== "lifetime_free" && (!Number.isInteger(m) || m < 1 || m > 12)) return setError("A promotion lasts 1 to 12 months.");
    if (kind === "percent_off" && !(Number.isInteger(Number(percent)) && Number(percent) >= 1 && Number(percent) <= 100)) return setError("Enter a whole percentage from 1 to 100.");
    if (max.trim() && !(Number.isInteger(Number(max)) && Number(max) >= 1)) return setError("The redemption limit is a whole number of 1 or more.");
    if (validFrom && validUntil && validUntil < validFrom) return setError("The end date must be after the start date.");
    setError(null);
    setBusy(true);
    const body = {
      code,
      name,
      description: description.trim() || null,
      kind,
      percentOff: kind === "percent_off" ? Number(percent) : null,
      durationMonths: kind === "lifetime_free" ? 12 : m,
      appliesToPlanCodes: plans,
      maxRedemptions: max.trim() ? Number(max) : null,
      validFrom: validFrom ? new Date(validFrom.getFullYear(), validFrom.getMonth(), validFrom.getDate(), 0, 0, 0).toISOString() : null,
      validUntil: validUntil ? new Date(validUntil.getFullYear(), validUntil.getMonth(), validUntil.getDate(), 23, 59, 59).toISOString() : null,
      razorpayOfferIdTest: kind === "percent_off" ? offerTest.trim() || null : null,
      razorpayOfferIdLive: kind === "percent_off" ? offerLive.trim() || null : null,
    };
    try {
      if (promo) {
        await client.promotions.update({ id: promo.id, ...body });
        toast.success(`Promotion ${body.code.toUpperCase()} saved`);
      } else {
        await client.promotions.create(body);
        toast.success(`Promotion ${body.code.toUpperCase()} created`);
      }
      onSaved();
    } catch (err) {
      setError(messageOf(err, creating ? "Could not create the promotion" : "Could not save the promotion"));
    } finally {
      setBusy(false);
    }
  }

  async function saveOffers() {
    if (!promo) return;
    setError(null);
    setBusy(true);
    try {
      await client.promotions.update({ id: promo.id, razorpayOfferIdTest: offerTest.trim() || null, razorpayOfferIdLive: offerLive.trim() || null });
      toast.success(`${promo.code}: offer IDs saved`);
      onSaved();
    } catch (err) {
      setError(messageOf(err, "Could not save the offer IDs"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onOpenChange={(o) => (o ? undefined : onClose())}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 data-[side=right]:sm:w-[40vw] data-[side=right]:sm:min-w-[480px] data-[side=right]:sm:max-w-[760px]">
        <SheetHeader className="border-b border-border p-5 pr-12">
          <SheetTitle className="text-base font-semibold">{creating ? "New promotion" : locked ? promo.code : `Edit ${promo.code}`}</SheetTitle>
          <SheetDescription>
            {creating
              ? "Stores can enter the code at signup, or you can grant it from a store's Billing tab. Terms can be edited until a store uses it."
              : promo.name}
          </SheetDescription>
          {promo ? (
            <div className="mt-3 -mb-5">
              <ScrollTabs
                value={pane}
                onChange={(v) => setPane(v as "settings" | "stores")}
                tabs={[
                  { id: "settings", label: "Settings" },
                  { id: "stores", label: "In use", count: activeStores },
                ]}
              />
            </div>
          ) : null}
        </SheetHeader>

        {pane === "stores" && promo ? (
          <div className="flex-1 overflow-y-auto p-5 text-sm">
            {stores.isLoading ? (
              <p className="text-muted-foreground">Loading…</p>
            ) : (stores.data ?? []).length === 0 ? (
              <EmptyState title="No stores yet" description="Stores that redeem this code, or that you grant it to from their Billing tab, show up here." />
            ) : (
              <StaticTable
                rows={stores.data ?? []}
                getRowId={(g) => g.grantId}
                empty={{ title: "No stores yet" }}
                columns={[
                  { id: "store", header: "Store", cell: (g) => <StoreCell id={g.tenantId} name={g.storeName} tab="billing" sub={g.source === "code" ? "Used the code at signup" : "Given by staff"} /> },
                  { id: "plan", header: "Plan", cell: (g) => PLAN_CODES.find((x) => x.code === g.planCode)?.label ?? g.planCode ?? "–" },
                  { id: "ends", header: "Ends", cell: (g) => (g.endsAt ? fmtDate(g.endsAt) : "Never") },
                  { id: "status", header: "Status", cell: (g) => <StatusBadge tone={g.status === "active" ? "success" : "neutral"} label={g.status} /> },
                ]}
                card={(g) => ({ title: g.storeName, badge: <StatusBadge tone={g.status === "active" ? "success" : "neutral"} label={g.status} />, lines: [`From ${fmtDate(g.startsAt)} to ${g.endsAt ? fmtDate(g.endsAt) : "no end"}`] })}
              />
            )}
          </div>
        ) : null}

        <div className={`grid flex-1 content-start gap-6 overflow-y-auto p-5 text-sm${pane === "stores" && promo ? " hidden" : ""}`}>
          {promo && used ? (
            <p className="rounded-md bg-muted/50 p-3 text-muted-foreground">
              {promo.redeemedCount} store{promo.redeemedCount === 1 ? " has" : "s have"} used this promotion, so its terms are locked: stores were promised them. You can switch it off from the list. To change the terms, archive and delete it, then create a new promotion.
            </p>
          ) : null}
          {promo && archived && !used ? <p className="rounded-md bg-muted/50 p-3 text-muted-foreground">This promotion is archived. Restore it from the list to edit it.</p> : null}
          {!isOwner && !creating ? <p className="rounded-md bg-muted/50 p-3 text-muted-foreground">Only the platform owner can change promotions.</p> : null}

          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="promo-code">Code</Label>
              <Input id="promo-code" value={code} disabled={locked} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="LAUNCH2026" maxLength={32} className="font-mono" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="promo-name">Name</Label>
              <Input id="promo-name" value={name} disabled={locked} onChange={(e) => setName(e.target.value)} placeholder="Launch offer" maxLength={80} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="promo-desc">Description (optional)</Label>
            <Textarea id="promo-desc" rows={2} value={description} disabled={locked} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder="Only you see this" />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <span className="text-sm font-medium">Type</span>
              <SimpleSelect ariaLabel="Promotion type" value={kind} disabled={locked} onChange={(v) => {
                  setKind(v as Kind);
                  setError(null);
                }} options={KIND_OPTIONS} />
            </div>
            {kind === "percent_off" ? (
              <div className="grid gap-1.5">
                <Label htmlFor="promo-pct">Percent off</Label>
                <Input id="promo-pct" type="number" min={1} max={100} value={percent} disabled={locked} onChange={(e) => setPercent(e.target.value)} />
              </div>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-4">
            {kind !== "lifetime_free" ? (
              <div className="grid gap-1.5">
                <Label htmlFor="promo-months">Lasts (months, max 12)</Label>
                <Input id="promo-months" type="number" min={1} max={12} value={months} disabled={locked} onChange={(e) => setMonths(e.target.value)} />
              </div>
            ) : null}
            <div className="grid gap-1.5">
              <Label htmlFor="promo-max">Redemption limit (optional)</Label>
              <Input id="promo-max" type="number" min={1} value={max} disabled={locked} onChange={(e) => setMax(e.target.value)} placeholder="No limit" />
            </div>
          </div>
          {kind === "lifetime_free" ? (
            <p className="rounded-md bg-muted/50 p-3 text-muted-foreground">
              A store that redeems or is granted this never pays, on any plan it picks, until you cancel the grant. Cancelling gives the store the usual grace period to choose a plan, then it is paused until it pays. A store already paying through a payment subscription must cancel that first.
            </p>
          ) : null}

          <div className="grid gap-3">
            <span className="text-sm font-medium">Plans it applies to</span>
            <div className="flex flex-wrap gap-x-6 gap-y-3">
              {PLAN_CODES.map((p) => (
                <label key={p.code} className="flex items-center gap-2">
                  <Checkbox
                    checked={plans.includes(p.code)}
                    disabled={locked}
                    onCheckedChange={(c) => setPlans((prev) => (c ? [...new Set([...prev, p.code])] : prev.filter((x) => x !== p.code)))}
                  />
                  {p.label}
                </label>
              ))}
            </div>
            <p className="mt-1 text-muted-foreground">None ticked means every plan.</p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="promo-from">Valid from (optional)</Label>
              <DatePicker id="promo-from" value={validFrom} disabled={locked} onChange={setValidFrom} placeholder="Now" className="w-full" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="promo-until">Valid until (optional)</Label>
              <DatePicker id="promo-until" value={validUntil} disabled={locked} onChange={setValidUntil} placeholder="No end" className="w-full" />
            </div>
          </div>

          {kind === "percent_off" ? (
            <div className="grid gap-3">
              <span className="text-sm font-medium">Razorpay discount offer</span>
              <p className="rounded-md bg-muted/50 p-3 text-muted-foreground">
                Razorpay only discounts a subscription through an offer made in its Dashboard (Offers, then Create offer for Subscriptions). Make one with the same percentage ({percent || "?"}%), applied to the first {months || "?"} billing cycle{months === "1" ? "" : "s"}, for card and UPI, then paste its ID here. Without it, stores with this code cannot pay by Razorpay. PayPal needs nothing. Monthly billing only.
              </p>
              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="promo-offer-test">Test mode offer ID</Label>
                  <Input id="promo-offer-test" value={offerTest} disabled={!offersEditable} onChange={(e) => setOfferTest(e.target.value)} placeholder="offer_XXXXXXXXXXXXXX" className="font-mono" autoComplete="off" spellCheck={false} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="promo-offer-live">Live mode offer ID</Label>
                  <Input id="promo-offer-live" value={offerLive} disabled={!offersEditable} onChange={(e) => setOfferLive(e.target.value)} placeholder="offer_XXXXXXXXXXXXXX" className="font-mono" autoComplete="off" spellCheck={false} />
                </div>
              </div>
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-2.5 font-medium text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border p-4">
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
            {locked || pane === "stores" ? "Close" : "Cancel"}
          </Button>
          {locked && offersEditable && offersChanged && pane === "settings" && kind === "percent_off" ? (
            <Button size="sm" onClick={() => void saveOffers()} disabled={busy}>
              {busy ? "Saving…" : "Save offer IDs"}
            </Button>
          ) : null}
          {!locked && pane === "settings" ? (
            <Button size="sm" onClick={() => void submit()} disabled={busy || !code.trim() || !name.trim()}>
              {busy ? "Saving…" : creating ? "Create promotion" : "Save changes"}
            </Button>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
