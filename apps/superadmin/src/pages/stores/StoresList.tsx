import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { CalendarPlus, ExternalLink, FileText, Plus, Store } from "lucide-react";
import { Button, ConfirmDialog, Input, Label, PageContainer, PageHeader, StatusBadge, buttonVariants, toast } from "@bs/ui";
import { ListView, sortKeys, type ListFilter } from "../../components/list-view.tsx";
import { RowMenu } from "../../components/row-menu.tsx";
import { client } from "../../lib/orpc.ts";
import { messageOf } from "../../lib/errors.ts";
import { count, fmtDate, plural } from "../../lib/format.ts";
import { ATTENTION_LABEL, StateBadge, intervalName, stateLabel, stateOptions } from "../../lib/labels.tsx";
import { useHasRole } from "../../lib/user-context.tsx";

type Row = Awaited<ReturnType<typeof client.lists.stores>>["rows"][number];

const TABS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "trial", label: "Trial" },
  { id: "attention", label: "Needs attention" },
  { id: "suspended", label: "Suspended" },
  { id: "closed", label: "Closed by owner" },
  { id: "deletion", label: "Deletion queued" },
] as const;

const SORTS = [
  ["created_desc", "Newest first"],
  ["created_asc", "Oldest first"],
  ["name_asc", "Name A to Z"],
  ["name_desc", "Name Z to A"],
  ["renews_asc", "Ends or renews soonest"],
  ["renews_desc", "Ends or renews latest"],
  ["plan_asc", "Plan A to Z"],
  ["plan_desc", "Plan Z to A"],
  ["owner_asc", "Owner A to Z"],
  ["owner_desc", "Owner Z to A"],
  ["status_asc", "Status A to Z"],
  ["status_desc", "Status Z to A"],
] as const;

const COUNTRIES: [string, string][] = [
  ["IN", "India"],
  ["other", "Outside India"],
];

/** Plans as filter options. Test plans are left out; a store on one is found by its billing state. */
export function usePlanOptions(): [string, string][] {
  const { data } = useQuery({ queryKey: ["platform", "plans"], queryFn: () => client.plans.list(), staleTime: 300_000 });
  return (data ?? []).filter((p) => !p.isTest).map((p) => [p.code, p.name]);
}

export const planText = (r: { planName: string | null; interval: string | null }) => (r.planName ? `${r.planName}${r.interval ? `, ${intervalName(r.interval).toLowerCase()}` : ""}` : "No plan");

/** Every store on the platform. The reference screen for lists (docs/admin-ui-standards.md). */
export function StoresList() {
  const navigate = useNavigate();
  const isAdmin = useHasRole("platform_admin");
  const plans = usePlanOptions();
  const [extending, setExtending] = useState<{ rows: Row[]; done: () => void } | null>(null);
  const open = (r: Row, tab?: string) => void navigate({ to: "/stores/$id" as never, params: { id: r.id } as never, ...(tab ? { search: { tab } as never } : {}) } as never);

  const filters: ListFilter[] = [
    { key: "status", label: "Status", options: stateOptions("store") },
    { key: "plan", label: "Plan", options: plans, open: true },
    { key: "billing", label: "Billing", options: stateOptions("billing") },
    { key: "country", label: "Country", options: COUNTRIES },
    { kind: "date", label: "Created" },
  ];

  return (
    <PageContainer size="full">
      <PageHeader
        title="Stores"
        description="Every store on the platform: who owns it, what it pays, and what needs attention."
        aside={
          isAdmin ? (
            <Link to={"/stores/new" as never} className={buttonVariants({ size: "sm" })}>
              <Plus aria-hidden /> Create store
            </Link>
          ) : undefined
        }
      />
      <ListView<Row>
        id="stores"
        noun="store"
        load={(input) => client.lists.stores(input)}
        getRowId={(r) => r.id}
        tabs={TABS}
        filters={filters}
        sorts={SORTS}
        searchPlaceholder="Store, owner, address or domain"
        onOpen={(r) => open(r)}
        empty={{ title: "No stores yet", description: "Stores appear here when someone signs up or you create one." }}
        columns={[
          {
            id: "name",
            header: "Store",
            sort: sortKeys("name"),
            cell: (r) => (
              <div className="min-w-0 max-w-72">
                <Link to={"/stores/$id" as never} params={{ id: r.id } as never} onClick={(e) => e.stopPropagation()} className="inline-flex min-h-6 items-center font-medium text-foreground hover:underline">
                  {r.name}
                </Link>
                <div className="truncate text-xs text-muted-foreground">{r.hostname}</div>
              </div>
            ),
          },
          {
            id: "status",
            header: "Status",
            sort: sortKeys("status"),
            cell: (r) => (
              <div className="grid justify-items-start gap-1">
                <StateBadge kind="store" value={r.status} />
                {r.attention.map((a) => (
                  <span key={a} className="text-xs text-warning">
                    {ATTENTION_LABEL[a]}
                  </span>
                ))}
              </div>
            ),
          },
          {
            id: "plan",
            header: "Plan",
            sort: sortKeys("plan"),
            cell: (r) => (
              <div className="grid justify-items-start gap-1">
                <StateBadge kind="billing" value={r.billing} />
                <span>{planText(r)}</span>
              </div>
            ),
          },
          { id: "renews", header: "Ends or renews", sort: sortKeys("renews"), optional: true, cell: (r) => fmtDate(r.periodEnd) },
          {
            id: "owner",
            header: "Owner",
            sort: sortKeys("owner"),
            optional: true,
            cell: (r) => (
              <div className="min-w-0 max-w-56">
                <div className="truncate">{r.ownerName || r.ownerEmail || "–"}</div>
                {r.ownerName && r.ownerEmail ? <div className="truncate text-xs text-muted-foreground">{r.ownerEmail}</div> : null}
              </div>
            ),
          },
          { id: "orders", header: "Orders (30d)", optional: true, className: "text-right", cell: (r) => <span className="tabular-nums">{count(r.orders30d)}</span> },
          { id: "products", header: "Products", optional: true, defaultHidden: true, className: "text-right", cell: (r) => <span className="tabular-nums">{count(r.products)}</span> },
          { id: "country", header: "Country", optional: true, defaultHidden: true, cell: (r) => r.country ?? "–" },
          { id: "tier", header: "Size", optional: true, defaultHidden: true, cell: (r) => r.tier },
          { id: "lastOrder", header: "Last order", optional: true, defaultHidden: true, cell: (r) => fmtDate(r.lastOrderAt) },
          { id: "created", header: "Created", sort: sortKeys("created"), optional: true, cell: (r) => fmtDate(r.createdAt) },
        ]}
        rowActions={(r) => (
          <RowMenu
            label={r.name}
            actions={[
              { label: "Open", icon: Store, onSelect: () => open(r) },
              { label: "Visit website", icon: ExternalLink, onSelect: () => void window.open(`https://${r.hostname}`, "_blank", "noopener") },
              { label: "Billing", icon: FileText, onSelect: () => open(r, "billing") },
              isAdmin && r.billing === "trial" && { label: "Extend trial", icon: CalendarPlus, separated: true, onSelect: () => setExtending({ rows: [r], done: () => undefined }) },
            ]}
          />
        )}
        card={(r) => ({
          title: r.name,
          badge: <StateBadge kind="store" value={r.status} />,
          lines: [r.hostname, `${planText(r)} · ${stateLabel("billing", r.billing)}`, r.attention.length ? <span className="text-warning">{r.attention.map((a) => ATTENTION_LABEL[a]).join(", ")}</span> : null, `${plural(r.orders30d, "order")} in 30 days · created ${fmtDate(r.createdAt)}`],
        })}
        exportAs={{
          name: "stores",
          header: ["Store", "Address", "Status", "Plan", "Billing", "Ends or renews", "Owner", "Owner email", "Country", "Currency", "Size", "Orders in 30 days", "Products", "Last order", "Created"],
          row: (r) => [r.name, r.hostname, stateLabel("store", r.status), r.planName, stateLabel("billing", r.billing), fmtDate(r.periodEnd, ""), r.ownerName, r.ownerEmail, r.country, r.currency, r.tier, r.orders30d, r.products, fmtDate(r.lastOrderAt, ""), fmtDate(r.createdAt, "")],
        }}
        {...(isAdmin
          ? {
              bulk: (rows: Row[], done: () => void) => (
                <Button size="sm" variant="outline" className="bg-card" onClick={() => setExtending({ rows, done })}>
                  Extend trial
                </Button>
              ),
            }
          : {})}
      />
      {extending ? <ExtendTrials rows={extending.rows} onClose={() => setExtending(null)} onDone={extending.done} /> : null}
    </PageContainer>
  );
}

/** Extends the trial of the ticked stores. Stores that are not on a trial are listed, not changed. */
function ExtendTrials({ rows, onClose, onDone }: { rows: Row[]; onClose: () => void; onDone: () => void }) {
  const [days, setDays] = useState("14");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ tenantId: string; error: string }[]>([]);
  const n = Number(days);
  const valid = Number.isInteger(n) && n >= 1 && n <= 90;
  const onTrial = rows.filter((r) => r.billing === "trial");

  async function run() {
    setBusy(true);
    try {
      const res = await client.tenants.bulkExtendTrial({ tenantIds: onTrial.map((r) => r.id), additionalDays: n });
      if (res.extended > 0) toast.success(`Trial extended for ${plural(res.extended, "store")}`);
      onDone();
      if (res.failed.length > 0) setFailed(res.failed);
      else onClose();
    } catch (err) {
      toast.error(messageOf(err, "Could not extend the trial"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={rows.length === 1 ? `Extend the trial of ${rows[0]?.name}` : `Extend the trial of ${plural(onTrial.length, "store")}`}
      description={onTrial.length < rows.length ? `${plural(rows.length - onTrial.length, "ticked store")} not on a trial will be left as they are.` : "The extra days are added to the current end date."}
      confirmLabel="Extend trial"
      pending={busy}
      confirmDisabled={!valid || onTrial.length === 0 || failed.length > 0}
      onConfirm={() => void run()}
    >
      <div className="grid gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="extend-days">Extra days (1 to 90)</Label>
          <Input id="extend-days" type="number" inputMode="numeric" min={1} max={90} className="w-28" value={days} onChange={(e) => setDays(e.target.value)} />
        </div>
        {failed.length > 0 ? (
          <div role="alert" className="grid gap-1 text-sm">
            <StatusBadge tone="warning" label={`${plural(failed.length, "store")} not changed`} className="justify-self-start normal-case" />
            {failed.map((f) => (
              <p key={f.tenantId} className="text-muted-foreground">
                {rows.find((r) => r.id === f.tenantId)?.name}: {f.error}
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </ConfirmDialog>
  );
}
