import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Archive, ArchiveRestore, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import {
  Button,
  Checkbox,
  ConfirmDialog,
  DatePicker,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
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
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from "@bs/ui";
import type { PromotionStoreView, PromotionView } from "@bs/contracts";
import { client } from "../lib/orpc.ts";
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

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN");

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

  const { data, isLoading, refetch } = useQuery({ queryKey: ["platform", "promotions"], queryFn: () => client.promotions.list() });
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

  const rowMenu = (p: PromotionView) => (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`Actions for ${p.code}`} disabled={busyId === p.id} onClick={(e) => e.stopPropagation()} />}>
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem onClick={() => setDrawer({ kind: "open", promo: p })}>
          <Pencil /> {isOwner && !isUsed(p) && !p.archivedAt ? "Edit" : "View details"}
        </DropdownMenuItem>
        {isOwner ? <DropdownMenuSeparator /> : null}
        {isOwner && !p.archivedAt ? (
          <DropdownMenuItem onClick={() => void setArchived(p, true)}>
            <Archive /> Archive
          </DropdownMenuItem>
        ) : null}
        {isOwner && p.archivedAt ? (
          <DropdownMenuItem onClick={() => void setArchived(p, false)}>
            <ArchiveRestore /> Restore
          </DropdownMenuItem>
        ) : null}
        {isOwner && p.archivedAt ? (
          <DropdownMenuItem variant="destructive" onClick={() => setToDelete(p)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <PageContainer size="full">
      <PageHeader
        title="Promotions"
        description="Discounts and free periods for new and existing stores. A promotion lasts at most 12 months, or is free for life. Only the platform owner can create or grant them."
        aside={
          isOwner ? (
            <Button size="sm" onClick={() => setDrawer({ kind: "create" })}>
              <Plus className="mr-1.5 h-3.5 w-3.5" /> New promotion
            </Button>
          ) : undefined
        }
      />

      <div className="my-4 flex flex-wrap items-center justify-between gap-3">
        <SearchBox value={search} onChange={setSearch} label="Search promotions" placeholder="Code or name" />
        <ScrollTabs
          value={tab}
          onChange={(v) => setTab(v as "live" | "archived")}
          tabs={[
            { id: "live", label: "Promotions", count: all.length - archivedCount },
            { id: "archived", label: "Archived", count: archivedCount },
          ]}
        />
      </div>

      {shown.length === 0 ? (
        <EmptyState
          title={q ? "No promotions match your search" : tab === "archived" ? "Nothing archived" : "No promotions yet"}
          description={tab === "archived" ? "Archived promotions wait here until you restore or delete them." : "Create a promo code for signups, or grant a free period to a store from its Billing tab."}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="px-4">Code</TableHead>
                <TableHead>Offer</TableHead>
                <TableHead>Plans</TableHead>
                <TableHead>Used</TableHead>
                <TableHead>Valid</TableHead>
                <TableHead className="text-right">{tab === "archived" ? "Archived" : "On"}</TableHead>
                <TableHead className="w-12 px-4"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((p) => (
                <TableRow key={p.id} className="cursor-pointer hover:bg-muted/30" onClick={() => setDrawer({ kind: "open", promo: p })}>
                  <TableCell className="px-4">
                    <div className="font-mono text-xs font-semibold text-foreground">{p.code}</div>
                    <div className="text-[11px] text-muted-foreground">{p.name}</div>
                  </TableCell>
                  <TableCell className="text-xs text-foreground">
                    {describePromotion(p)}
                    {p.kind === "percent_off" && p.percentOff !== 100 && !p.razorpayOfferIdTest && !p.razorpayOfferIdLive ? <div className="text-[11px] text-amber-600 dark:text-amber-400">No Razorpay offer yet</div> : null}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{p.appliesToPlanCodes.length === 0 ? "All plans" : p.appliesToPlanCodes.join(", ")}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {p.redeemedCount}
                    {p.maxRedemptions ? ` / ${p.maxRedemptions}` : ""}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {p.validFrom ? shortDate(p.validFrom) : "Now"} to {p.validUntil ? shortDate(p.validUntil) : "No end"}
                  </TableCell>
                  <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                    {p.archivedAt ? (
                      <span className="text-xs text-muted-foreground">{shortDate(p.archivedAt)}</span>
                    ) : (
                      <Switch checked={p.isActive} disabled={!isOwner || busyId === p.id} onCheckedChange={(c) => void setActive(p, Boolean(c))} aria-label={`${p.code} active`} />
                    )}
                  </TableCell>
                  <TableCell className="px-4 text-right" onClick={(e) => e.stopPropagation()}>
                    {rowMenu(p)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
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
        <SheetHeader className="border-b border-border/60 p-5 sm:p-8 sm:pb-5">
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
          <div className="flex-1 overflow-y-auto p-5 text-xs sm:p-8">
            {stores.isLoading ? (
              <p className="text-muted-foreground">Loading...</p>
            ) : (stores.data ?? []).length === 0 ? (
              <EmptyState title="No stores yet" description="Stores that redeem this code, or that you grant it to from their Billing tab, show up here." />
            ) : (
              <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="px-4">Store</TableHead>
                      <TableHead>Plan</TableHead>
                      <TableHead>Since</TableHead>
                      <TableHead>Ends</TableHead>
                      <TableHead className="px-4 text-right">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(stores.data ?? []).map((s) => (
                      <TableRow key={s.grantId} className="hover:bg-muted/30">
                        <TableCell className="px-4">
                          <Link to={`/tenants/${s.tenantId}`} className="font-medium text-foreground hover:underline">{s.storeName}</Link>
                          <div className="text-[11px] text-muted-foreground">{s.slug} · {s.source === "code" ? "code at signup" : "granted by staff"}</div>
                        </TableCell>
                        <TableCell className="text-muted-foreground capitalize">{s.planCode ?? "-"}</TableCell>
                        <TableCell className="text-muted-foreground">{shortDate(s.startsAt)}</TableCell>
                        <TableCell className="text-muted-foreground">{s.endsAt ? shortDate(s.endsAt) : "Never"}</TableCell>
                        <TableCell className="px-4 text-right">
                          <span className={s.status === "active" ? "rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400" : "rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium capitalize text-muted-foreground"}>{s.status}</span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        ) : null}

        <div className={`grid flex-1 content-start gap-6 overflow-y-auto p-5 text-xs sm:p-8${pane === "stores" && promo ? " hidden" : ""}`}>
          {promo && used ? (
            <p className="rounded-md bg-muted/50 p-3 text-muted-foreground">
              {promo.redeemedCount} store{promo.redeemedCount === 1 ? " has" : "s have"} used this promotion, so its terms are locked: stores were promised them. You can switch it off from the list. To change the terms, archive and delete it, then create a new promotion.
            </p>
          ) : null}
          {promo && archived && !used ? <p className="rounded-md bg-muted/50 p-3 text-muted-foreground">This promotion is archived. Restore it from the list to edit it.</p> : null}
          {!isOwner && !creating ? <p className="rounded-md bg-muted/50 p-3 text-muted-foreground">Only the platform owner can change promotions.</p> : null}

          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="promo-code" className="text-xs font-semibold">Code</Label>
              <Input id="promo-code" value={code} disabled={locked} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="LAUNCH2026" maxLength={32} className="font-mono" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="promo-name" className="text-xs font-semibold">Name</Label>
              <Input id="promo-name" value={name} disabled={locked} onChange={(e) => setName(e.target.value)} placeholder="Launch offer" maxLength={80} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="promo-desc" className="text-xs font-semibold">Description (optional)</Label>
            <Textarea id="promo-desc" rows={2} value={description} disabled={locked} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder="Only you see this" />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-1.5">
              <span className="font-semibold">Type</span>
              <SimpleSelect ariaLabel="Promotion type" value={kind} disabled={locked} onChange={(v) => {
                  setKind(v as Kind);
                  setError(null);
                }} options={KIND_OPTIONS} />
            </div>
            {kind === "percent_off" ? (
              <div className="grid gap-1.5">
                <Label htmlFor="promo-pct" className="text-xs font-semibold">Percent off</Label>
                <Input id="promo-pct" type="number" min={1} max={100} value={percent} disabled={locked} onChange={(e) => setPercent(e.target.value)} />
              </div>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-4">
            {kind !== "lifetime_free" ? (
              <div className="grid gap-1.5">
                <Label htmlFor="promo-months" className="text-xs font-semibold">Lasts (months, max 12)</Label>
                <Input id="promo-months" type="number" min={1} max={12} value={months} disabled={locked} onChange={(e) => setMonths(e.target.value)} />
              </div>
            ) : null}
            <div className="grid gap-1.5">
              <Label htmlFor="promo-max" className="text-xs font-semibold">Redemption limit (optional)</Label>
              <Input id="promo-max" type="number" min={1} value={max} disabled={locked} onChange={(e) => setMax(e.target.value)} placeholder="No limit" />
            </div>
          </div>
          {kind === "lifetime_free" ? (
            <p className="rounded-md bg-muted/50 p-3 text-muted-foreground">
              A store that redeems or is granted this never pays, on any plan it picks, until you cancel the grant. Cancelling gives the store the usual grace period to choose a plan, then it is paused until it pays. A store already paying through a payment subscription must cancel that first.
            </p>
          ) : null}

          <div className="grid gap-3">
            <span className="font-semibold">Plans it applies to</span>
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
              <Label htmlFor="promo-from" className="text-xs font-semibold">Valid from (optional)</Label>
              <DatePicker id="promo-from" value={validFrom} disabled={locked} onChange={setValidFrom} placeholder="Now" className="w-full" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="promo-until" className="text-xs font-semibold">Valid until (optional)</Label>
              <DatePicker id="promo-until" value={validUntil} disabled={locked} onChange={setValidUntil} placeholder="No end" className="w-full" />
            </div>
          </div>

          {kind === "percent_off" ? (
            <div className="grid gap-3">
              <span className="font-semibold">Razorpay discount offer</span>
              <p className="rounded-md bg-muted/50 p-3 text-muted-foreground">
                Razorpay only discounts a subscription through an offer made in its Dashboard (Offers, then Create offer for Subscriptions). Make one with the same percentage ({percent || "?"}%), applied to the first {months || "?"} billing cycle{months === "1" ? "" : "s"}, for card and UPI, then paste its ID here. Without it, stores with this code cannot pay by Razorpay. PayPal needs nothing. Monthly billing only.
              </p>
              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="promo-offer-test" className="text-xs font-semibold">Test mode offer ID</Label>
                  <Input id="promo-offer-test" value={offerTest} disabled={!offersEditable} onChange={(e) => setOfferTest(e.target.value)} placeholder="offer_XXXXXXXXXXXXXX" className="font-mono" autoComplete="off" spellCheck={false} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="promo-offer-live" className="text-xs font-semibold">Live mode offer ID</Label>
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

        <div className="flex items-center justify-end gap-2 border-t border-border/60 p-4 sm:px-8">
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>
            {locked || pane === "stores" ? "Close" : "Cancel"}
          </Button>
          {locked && offersEditable && offersChanged && pane === "settings" && kind === "percent_off" ? (
            <Button size="sm" onClick={() => void saveOffers()} disabled={busy}>
              {busy ? "Saving..." : "Save offer IDs"}
            </Button>
          ) : null}
          {!locked && pane === "settings" ? (
            <Button size="sm" onClick={() => void submit()} disabled={busy || !code.trim() || !name.trim()}>
              {busy ? "Saving..." : creating ? "Create promotion" : "Save changes"}
            </Button>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
