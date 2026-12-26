/** Everything staff can do to one store: the buttons in the store page's header and the dialog each one opens. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Archive, ArrowRightLeft, CalendarPlus, ChevronDown, CreditCard, Download, ExternalLink, Headphones, RotateCcw, ShieldAlert, Trash2 } from "lucide-react";
import { Button, ConfirmDialog, CopyableId, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Input, Label, SimpleSelect, toast } from "@bs/ui";
import type { PlatformTenantDetail } from "@bs/contracts";
import { TypedConfirm } from "../../components/typed-confirm.tsx";
import { apiBase, storeAdminBase } from "../../lib/config.ts";
import { client } from "../../lib/orpc.ts";
import { messageOf } from "../../lib/errors.ts";
import { fmtDate, money, plural } from "../../lib/format.ts";
import { useHasRole } from "../../lib/user-context.tsx";

export type StoreDialog = "suspend" | "restore" | "archive" | "delete" | "purge" | "undelete" | "trial" | "activate" | "plan" | "transfer" | "support" | null;
type Consent = "owner_approved" | "standing_consent" | "emergency";

const whole = (v: string, min: number, max: number) => {
  const n = Number(v);
  return v.trim() !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export function StoreActions({ detail, siteUrl, dialog, setDialog, onChanged }: { detail: PlatformTenantDetail; siteUrl: string; dialog: StoreDialog; setDialog: (d: StoreDialog) => void; onChanged: () => void }) {
  const store = detail.overview;
  const isAdmin = useHasRole("platform_admin");
  const [exporting, setExporting] = useState(false);
  const sub = detail.billing.subscription;
  // A store its owner closed is only reopened by the owner; staff delete it through its closure notice (ADR-075).
  const gone = ["archived", "closed", "deletion_requested", "deleted"].includes(store.status);
  const paused = store.status === "suspended" || store.status === "archived";

  async function exportData() {
    setExporting(true);
    try {
      const res = await client.tenants.export({ id: store.id });
      toast.success("The store's data is ready");
      if (res.downloadUrl) window.open(`${apiBase()}${res.downloadUrl}`, "_blank", "noopener");
    } catch (err) {
      toast.error(messageOf(err, "Could not export the store's data"));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {gone ? null : (
        <Button size="sm" variant="outline" className="bg-card" onClick={() => window.open(siteUrl, "_blank", "noopener")}>
          <ExternalLink aria-hidden /> Visit website
        </Button>
      )}
      {store.status === "deleted" ? null : (
        <Button size="sm" variant="outline" className="bg-card" onClick={() => setDialog("support")}>
          <Headphones aria-hidden /> Support session
        </Button>
      )}
      {isAdmin ? (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button size="sm" variant="outline" className="bg-card" aria-label="More actions" />}>
            Actions <ChevronDown aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            {gone ? null : (
              <>
                <DropdownMenuItem onClick={() => setDialog("plan")}>
                  <CreditCard className="mr-2 size-3.5" aria-hidden /> Change plan
                </DropdownMenuItem>
                {sub?.status === "trialing" || sub?.paymentRequired ? (
                  <DropdownMenuItem onClick={() => setDialog("trial")}>
                    <CalendarPlus className="mr-2 size-3.5" aria-hidden /> Extend trial
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem onClick={() => setDialog("transfer")}>
                  <ArrowRightLeft className="mr-2 size-3.5" aria-hidden /> Transfer ownership
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuItem disabled={exporting} onClick={() => void exportData()}>
              <Download className="mr-2 size-3.5" aria-hidden /> {exporting ? "Preparing the export…" : "Export data"}
            </DropdownMenuItem>
            {paused || store.status === "deleted" ? <DropdownMenuSeparator /> : null}
            {paused ? (
              <DropdownMenuItem onClick={() => setDialog("restore")}>
                <RotateCcw className="mr-2 size-3.5" aria-hidden /> Restore store
              </DropdownMenuItem>
            ) : null}
            {store.status === "deleted" ? (
              <DropdownMenuItem onClick={() => setDialog("undelete")}>
                <RotateCcw className="mr-2 size-3.5" aria-hidden /> Restore deleted store
              </DropdownMenuItem>
            ) : null}
            {gone && store.status !== "archived" ? null : <DropdownMenuSeparator />}
            {gone ? null : (
              <>
                {store.status === "suspended" ? null : (
                  <DropdownMenuItem variant="destructive" onClick={() => setDialog("suspend")}>
                    <ShieldAlert className="mr-2 size-3.5" aria-hidden /> Suspend
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem variant="destructive" onClick={() => setDialog("archive")}>
                  <Archive className="mr-2 size-3.5" aria-hidden /> Archive
                </DropdownMenuItem>
              </>
            )}
            {gone && store.status !== "archived" ? null : (
              <DropdownMenuItem variant="destructive" onClick={() => setDialog("delete")}>
                <Trash2 className="mr-2 size-3.5" aria-hidden /> Delete store
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {dialog ? <StoreDialogs key={dialog} detail={detail} dialog={dialog} onClose={() => setDialog(null)} onChanged={onChanged} /> : null}
    </div>
  );
}

/** One dialog at a time. Mounted per dialog, so every form starts empty. */
function StoreDialogs({ detail, dialog, onClose, onChanged }: { detail: PlatformTenantDetail; dialog: NonNullable<StoreDialog>; onClose: () => void; onChanged: () => void }) {
  const store = detail.overview;
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [days, setDays] = useState(dialog === "activate" || dialog === "delete" ? "30" : "14");
  const [email, setEmail] = useState("");

  async function run(fn: () => Promise<string>, failed: string) {
    setBusy(true);
    try {
      toast.success(await fn());
      onChanged();
      onClose();
    } catch (err) {
      toast.error(messageOf(err, failed));
    } finally {
      setBusy(false);
    }
  }
  const common = { open: true, onOpenChange: (o: boolean) => !o && onClose(), pending: busy };
  const reasonField = (hint: string, required: boolean) => (
    <div className="grid gap-1.5">
      <Label htmlFor="action-reason">Reason{required ? "" : " (optional)"}</Label>
      <Input id="action-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={hint} />
    </div>
  );
  const daysField = (label: string, min: number, max: number) => (
    <div className="grid gap-1.5">
      <Label htmlFor="action-days">
        {label} ({min} to {max})
      </Label>
      <Input id="action-days" type="number" inputMode="numeric" min={min} max={max} className="w-28" value={days} onChange={(e) => setDays(e.target.value)} />
    </div>
  );

  switch (dialog) {
    case "suspend":
      return (
        <ConfirmDialog
          {...common}
          title={`Suspend ${store.name}?`}
          description="Shoppers can no longer check out or sign in, and the owner can only look at the dashboard. You can restore the store at any time."
          confirmLabel="Suspend store"
          destructive
          confirmDisabled={!reason.trim()}
          onConfirm={() => void run(async () => (await client.tenants.suspend({ id: store.id, reason: reason.trim() }), "Store suspended"), "Could not suspend the store")}
        >
          {reasonField("For example, not paid after the grace period", true)}
        </ConfirmDialog>
      );
    case "restore":
      return (
        <ConfirmDialog
          {...common}
          title={`Restore ${store.name}?`}
          description="The website and the owner's dashboard open again straight away."
          confirmLabel="Restore store"
          onConfirm={() => void run(async () => (await client.tenants.restore({ id: store.id }), "Store restored"), "Could not restore the store")}
        />
      );
    case "archive":
      return (
        <ConfirmDialog
          {...common}
          title={`Archive ${store.name}?`}
          description="The website goes offline and custom domains are released. The store can be restored later, but its domains have to be connected again."
          confirmLabel="Archive store"
          destructive
          onConfirm={() => void run(async () => (await client.tenants.archive({ id: store.id }), "Store archived"), "Could not archive the store")}
        />
      );
    case "trial": {
      const n = whole(days, 1, 90);
      return (
        <ConfirmDialog
          {...common}
          title={`Extend the trial of ${store.name}`}
          description={store.trialEndsAt ? `It ends on ${fmtDate(store.trialEndsAt)} now. The extra days are added to that date.` : "The extra days are added to the current end date."}
          confirmLabel="Extend trial"
          confirmDisabled={n === null}
          onConfirm={() => void run(async () => `The trial now ends on ${fmtDate((await client.tenants.extendTrial({ id: store.id, additionalDays: n ?? 14 })).trialEndsAt)}`, "Could not extend the trial")}
        >
          {daysField("Extra days", 1, 90)}
        </ConfirmDialog>
      );
    }
    case "activate": {
      const n = whole(days, 1, 365);
      return (
        <ConfirmDialog
          {...common}
          title={`Open ${store.name} without payment?`}
          description="This store is waiting for its first payment. The owner can use it for the days below as a trial, then the usual trial rules apply."
          confirmLabel="Activate store"
          confirmDisabled={n === null || reason.trim().length < 3}
          onConfirm={() => void run(async () => `Active until ${fmtDate((await client.tenants.activate({ id: store.id, days: n ?? 30, reason: reason.trim() })).activeUntil)}`, "Could not activate the store")}
        >
          <div className="grid gap-4">
            {daysField("Days of access", 1, 365)}
            {reasonField("For example, the owner is paying by bank transfer", true)}
          </div>
        </ConfirmDialog>
      );
    }
    case "plan":
      return <ChangePlan detail={detail} onClose={onClose} busy={busy} run={run} />;
    case "transfer": {
      const to = email.trim();
      return (
        <ConfirmDialog
          {...common}
          title={`Transfer ownership of ${store.name}`}
          description={`The new owner takes over at once and must already have an account.${store.owner ? ` ${store.owner.email} stops being the owner.` : ""}`}
          confirmLabel="Transfer ownership"
          destructive
          confirmDisabled={!/^\S+@\S+\.\S+$/.test(to)}
          onConfirm={() => void run(async () => (await client.tenants.transferOwnership({ id: store.id, newOwnerEmail: to }), `${to} is now the owner`), "Could not transfer ownership")}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="new-owner">New owner's email</Label>
            <Input id="new-owner" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        </ConfirmDialog>
      );
    }
    case "delete": {
      const n = whole(days, 30, 90);
      return (
        <TypedConfirm
          open
          onClose={onClose}
          title={`Delete ${store.name}?`}
          description="The store goes offline now. Its data is kept for the days below, and you can cancel until then. After that, only the platform owner can delete it for good."
          phrase={`DELETE ${store.slug}`}
          confirmLabel="Schedule deletion"
          pending={busy}
          ready={n !== null}
          onConfirm={() => void run(async () => `Deletion scheduled for ${fmtDate((await client.tenants.requestDeletion({ id: store.id, confirmSlug: store.slug, reason: reason.trim() || undefined, graceDays: n ?? 30 })).scheduledFor)}`, "Could not schedule the deletion")}
        >
          {daysField("Days to keep the data", 30, 90)}
          {reasonField("For example, the owner asked to close the store", false)}
        </TypedConfirm>
      );
    }
    case "purge":
      return (
        <TypedConfirm
          open
          onClose={onClose}
          title={`Delete ${store.name} for good?`}
          description="This cannot be undone. A last export is taken, billing stops, domains are released, and the store's data and files are deleted. Invoices and the audit log are kept, as tax rules require."
          phrase={`PURGE ${store.slug}`}
          confirmLabel="Delete for good"
          pending={busy}
          onConfirm={() => void run(async () => (await client.tenants.purge({ id: store.id, confirmSlug: store.slug }), "Approved. The data is deleted in the background."), "Could not approve the deletion")}
        />
      );
    case "undelete":
      return (
        <TypedConfirm
          open
          onClose={onClose}
          destructive={false}
          title={`Restore ${store.name}?`}
          description="The store comes back under the same address, suspended, with its owner, invoices and history. Its products, orders, customers and files were deleted and do not come back. Billing is not restarted."
          phrase={store.slug}
          confirmLabel="Restore store"
          pending={busy}
          onConfirm={() => void run(async () => (await client.tenants.restoreDeleted({ id: store.id, confirmSlug: store.slug, reason: reason.trim() || undefined }), "The store is back, empty and suspended. Restore it when it is ready."), "Could not restore the store")}
        >
          {reasonField("For example, the owner asked to reopen", false)}
        </TypedConfirm>
      );
    case "support":
      return <SupportSession detail={detail} onClose={onClose} onChanged={onChanged} />;
  }
}

function ChangePlan({ detail, onClose, busy, run }: { detail: PlatformTenantDetail; onClose: () => void; busy: boolean; run: (fn: () => Promise<string>, failed: string) => Promise<void> }) {
  const store = detail.overview;
  const plans = useQuery({ queryKey: ["platform", "plans"], queryFn: () => client.plans.list() });
  // Test plans exist for payment tests only; the store's own plan stays in the list even if it is one.
  const choices = (plans.data ?? []).filter((p) => !p.isTest || p.code === store.planCode);
  const [picked, setPicked] = useState("");
  const code = picked || (store.planCode ?? "");
  const name = choices.find((p) => p.code === code)?.name ?? code;
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Change the plan of ${store.name}`}
      description="This changes the plan and its limits. It does not charge the store. A store that pays automatically keeps paying its old price until its owner changes plan."
      confirmLabel="Change plan"
      pending={busy}
      confirmDisabled={!code || code === store.planCode}
      onConfirm={() => void run(async () => (await client.tenants.changePlan({ id: store.id, planCode: code }), `${store.name} is now on ${name}`), "Could not change the plan")}
    >
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">Plan</span>
        <SimpleSelect ariaLabel="Plan" value={code} onChange={setPicked} placeholder={plans.isLoading ? "Loading plans…" : "Choose a plan"} options={choices.map((p) => ({ value: p.code, label: `${p.name}, ${money(p.priceMonthlyPaise, "INR")} a month${p.code === store.planCode ? " (current)" : ""}` }))} />
      </div>
    </ConfirmDialog>
  );
}

const CONSENT: { value: Consent; label: string }[] = [
  { value: "owner_approved", label: "Ask the owner to approve it" },
  { value: "standing_consent", label: "The owner allows support any time" },
  { value: "emergency", label: "Emergency, without consent (platform owner only)" },
];

/** Starts a session, then shows its link once. */
function SupportSession({ detail, onClose, onChanged }: { detail: PlatformTenantDetail; onClose: () => void; onChanged: () => void }) {
  const store = detail.overview;
  const isOwner = useHasRole("platform_owner");
  const [reason, setReason] = useState("");
  const [ticket, setTicket] = useState("");
  const [consent, setConsent] = useState<Consent>("owner_approved");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ url: string; waiting: boolean } | null>(null);

  async function start() {
    setBusy(true);
    try {
      const res = await client.support.start({ tenantId: store.id, reason: reason.trim(), ticketRef: ticket.trim(), scope: "read_only", consent });
      onChanged();
      if (res.token) setMade({ url: `${storeAdminBase()}/support#token=${encodeURIComponent(res.token)}&store=${encodeURIComponent(store.id)}`, waiting: res.status === "pending_owner_approval" });
      else onClose();
    } catch (err) {
      toast.error(messageOf(err, "Could not start the session"));
    } finally {
      setBusy(false);
    }
  }

  if (made) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Support session created</DialogTitle>
            <DialogDescription>{made.waiting ? "The link works once the owner approves it in their dashboard, under Settings, Support access." : "The link works now, for 60 minutes."}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="support-link">Link to the store's dashboard</Label>
            <div className="flex items-center gap-2">
              <Input id="support-link" readOnly value={made.url} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
              <CopyableId value={made.url} label="Copy link" iconOnly />
            </div>
            <p className="text-xs text-muted-foreground">Shown only once. If you lose it, start a new session.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Done
            </Button>
            <Button onClick={() => window.open(made.url, "_blank", "noopener")}>Open dashboard</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Start a support session for ${store.name}`}
      description="You see the store's dashboard for 60 minutes, view only. An admin can allow changes later from Support sessions. Everything you do is recorded."
      confirmLabel="Start session"
      pending={busy}
      confirmDisabled={!reason.trim() || !ticket.trim()}
      onConfirm={() => void start()}
    >
      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="support-reason">Reason (the owner sees this)</Label>
          <Input id="support-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="support-ticket">Ticket or message reference</Label>
          <Input id="support-ticket" value={ticket} maxLength={100} onChange={(e) => setTicket(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <span className="text-sm font-medium">Permission</span>
          <SimpleSelect ariaLabel="Permission" value={consent} onChange={(v) => setConsent(v as Consent)} options={CONSENT.filter((c) => isOwner || c.value !== "emergency")} />
        </div>
      </div>
    </ConfirmDialog>
  );
}

/** Shown while the store is closed by its owner: how long the data is kept and, afterwards, the manual delete (ADR-075). */
export function ClosureNotice({ detail, setDialog }: { detail: PlatformTenantDetail; setDialog: (d: StoreDialog) => void }) {
  const isOwner = useHasRole("platform_owner");
  const c = detail.closure;
  if (!c || detail.overview.status !== "closed") return null;
  return (
    <div role="status" className="grid gap-2 rounded-lg bg-warning/10 p-4 text-sm">
      <p className="font-semibold text-foreground">Closed by the owner on {fmtDate(c.closedAt)}</p>
      <p className="text-foreground">
        {c.readyForDeletion
          ? `The data was kept until ${fmtDate(c.retainUntil)}. It is ready for manual deletion. Nothing is deleted until someone does it here.`
          : `The data is kept until ${fmtDate(c.retainUntil)}. The owner can reopen the store any time before it is deleted.`}
      </p>
      {c.reason ? <p className="text-muted-foreground">What they said: {c.reason}</p> : null}
      {c.readyForDeletion && isOwner ? (
        <div>
          <Button size="sm" variant="destructive" onClick={() => setDialog("purge")}>
            <Trash2 aria-hidden /> Delete for good
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Shown while a store is queued for deletion. */
export function DeletionNotice({ detail, setDialog, onChanged }: { detail: PlatformTenantDetail; setDialog: (d: StoreDialog) => void; onChanged: () => void }) {
  const isAdmin = useHasRole("platform_admin");
  const isOwner = useHasRole("platform_owner");
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  const d = detail.deletion;
  if (!d) return null;
  const daysLeft = Math.max(0, Math.ceil((new Date(d.scheduledFor).getTime() - now) / 86_400_000));

  async function cancel() {
    setBusy(true);
    try {
      await client.tenants.cancelDeletion({ id: detail.overview.id });
      toast.success("Deletion cancelled. The store is back as it was.");
      onChanged();
    } catch (err) {
      toast.error(messageOf(err, "Could not cancel the deletion"));
    } finally {
      setBusy(false);
    }
  }
  const next = d.purgeApprovedAt
    ? "Permanent deletion was approved and is running in the background."
    : !d.manualPurge
      ? null
      : !d.purgeAvailable
        ? `The data is kept until ${fmtDate(d.purgeAvailableFrom)}. After that the platform owner can delete it for good.`
        : isOwner
          ? "The keeping period is over. You can now delete the data for good."
          : "The keeping period is over. Only the platform owner can delete the data for good.";
  return (
    <div role="status" className="grid gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
      <p className="font-semibold text-destructive">
        Queued for deletion on {fmtDate(d.scheduledFor)}
        {daysLeft > 0 ? `, ${plural(daysLeft, "day")} from now` : ""}
      </p>
      {d.reason ? <p className="text-foreground">Reason: {d.reason}</p> : null}
      {next ? <p className="text-foreground">{next}</p> : null}
      {d.error ? <p className="text-destructive">The last attempt failed and will run again: {d.error}</p> : null}
      {d.canCancel && isAdmin ? (
        <div>
          <Button size="sm" variant="outline" className="bg-card" disabled={busy} onClick={() => void cancel()}>
            Cancel deletion
          </Button>
        </div>
      ) : null}
      {d.manualPurge && !d.purgeApprovedAt && d.purgeAvailable && isOwner ? (
        <div>
          <Button size="sm" variant="destructive" onClick={() => setDialog("purge")}>
            <Trash2 aria-hidden /> Delete for good
          </Button>
        </div>
      ) : null}
    </div>
  );
}
