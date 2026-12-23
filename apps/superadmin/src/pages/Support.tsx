import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Clock, Info, PencilLine, Square, Store } from "lucide-react";
import { ConfirmDialog, PageContainer, PageHeader, StatusBadge, toast } from "@bs/ui";
import { ListView, sortKeys, type ListFilter } from "../components/list-view.tsx";
import { Drawer, Facts } from "../components/parts.tsx";
import { RowMenu } from "../components/row-menu.tsx";
import { StoreCell } from "../components/store-cell.tsx";
import { client } from "../lib/orpc.ts";
import { messageOf } from "../lib/errors.ts";
import { fmtDateTime, plural } from "../lib/format.ts";
import { StateBadge, stateLabel } from "../lib/labels.tsx";
import { useHasRole, useStaff } from "../lib/user-context.tsx";

type Row = Awaited<ReturnType<typeof client.lists.support>>["rows"][number];

const TABS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active now" },
  { id: "waiting", label: "Waiting for owner" },
  { id: "ended", label: "Ended" },
] as const;
const SORTS = [
  ["started_desc", "Newest first"],
  ["started_asc", "Oldest first"],
  ["store_asc", "Store A to Z"],
  ["store_desc", "Store Z to A"],
  ["expires_asc", "Ends soonest"],
  ["expires_desc", "Ends latest"],
] as const;
const CONSENT: Record<string, string> = { owner_approved: "Owner approved it", standing_consent: "Owner allows support any time", emergency: "Emergency, without consent" };

const isLive = (r: Row) => r.status === "active" || r.status === "pending_owner_approval";
function timeLeft(r: Row): string {
  if (r.status !== "active") return r.endedAt ? `Ended ${fmtDateTime(r.endedAt)}` : `Ended ${fmtDateTime(r.expiresAt)}`;
  const min = Math.max(0, Math.round((new Date(r.expiresAt).getTime() - Date.now()) / 60_000));
  return `${plural(min, "minute")} left`;
}

/** Time-limited access to store dashboards by platform staff. */
export function Support() {
  const staff = useStaff();
  const isAdmin = useHasRole("platform_admin");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState<{ row: Row; what: "write" | "end" } | null>(null);
  const [busy, setBusy] = useState(false);
  const people = useQuery({ queryKey: ["platform", "audit-filters"], queryFn: () => client.lists.auditFilters(), staleTime: 300_000, enabled: isAdmin });

  const filters: ListFilter[] = [
    ...(people.data ? [{ key: "staffId", label: "Staff", options: people.data.people.map((p) => [p.id, p.email] as const), open: true } satisfies ListFilter] : []),
    { kind: "date", label: "Started" },
  ];
  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      setAsking(null);
    } catch (err) {
      toast.error(messageOf(err, "Could not change the session"));
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({ queryKey: ["platform", "list", "support"] });
    }
  }

  return (
    <PageContainer size="full">
      <PageHeader title="Support sessions" description="Staff access to a store's dashboard: 60 minutes, view only until an admin allows changes, and every action is recorded. Start one from a store's page." />
      <ListView<Row>
        id="support"
        noun="session"
        load={(input) => client.lists.support(input)}
        getRowId={(r) => r.id}
        tabs={TABS}
        filters={filters}
        sorts={SORTS}
        searchPlaceholder="Store, ticket or reason"
        empty={{ title: "No support sessions yet", description: "Open a store and choose Actions, Support session to start one." }}
        columns={[
          { id: "store", header: "Store", sort: sortKeys("store"), cell: (r) => <StoreCell id={r.tenantId} name={r.storeName} /> },
          {
            id: "reason",
            header: "Reason",
            cell: (r) => (
              <div className="max-w-72 min-w-0">
                <div className="line-clamp-2 break-words">{r.reason}</div>
                <div className="truncate text-xs text-muted-foreground">{r.ticketRef}</div>
              </div>
            ),
          },
          { id: "staff", header: "Staff", optional: true, cell: (r) => r.staffEmail ?? "–" },
          {
            id: "status",
            header: "Status",
            sort: sortKeys("expires"),
            cell: (r) => (
              <div className="grid justify-items-start gap-1">
                <StateBadge kind="session" value={r.status} />
                {r.status === "pending_owner_approval" ? null : <span className="text-xs text-muted-foreground">{timeLeft(r)}</span>}
              </div>
            ),
          },
          { id: "scope", header: "Access", optional: true, cell: (r) => (r.scope === "write" ? <StatusBadge tone="warning" label="Can change" className="normal-case" /> : "View only") },
          { id: "actions", header: "Requests", optional: true, defaultHidden: true, className: "text-right", cell: (r) => r.actionsCount },
          { id: "started", header: "Started", sort: sortKeys("started"), cell: (r) => fmtDateTime(r.startedAt) },
        ]}
        rowActions={(r, open) => {
          const manage = isLive(r) && (r.staffId === staff.id || isAdmin);
          return (
            <RowMenu
              label={`the session for ${r.storeName ?? "this store"}`}
              actions={[
                { label: "Details", icon: Info, onSelect: open },
                { label: "Open store", icon: Store, onSelect: () => void navigate({ to: "/stores/$id" as never, params: { id: r.tenantId } as never } as never) },
                manage && r.status === "active" && { label: "Add 60 minutes", icon: Clock, separated: true, onSelect: () => void run(() => client.support.extend({ id: r.id }), "The session has 60 more minutes") },
                manage && isAdmin && r.status === "active" && r.scope !== "write" && { label: "Allow changes", icon: PencilLine, onSelect: () => setAsking({ row: r, what: "write" }) },
                manage && { label: "End session", icon: Square, destructive: true, separated: true, onSelect: () => setAsking({ row: r, what: "end" }) },
              ]}
            />
          );
        }}
        card={(r) => ({ title: r.storeName ?? "Deleted store", badge: <StateBadge kind="session" value={r.status} />, lines: [r.reason, `${r.staffEmail ?? "Staff"} · ${fmtDateTime(r.startedAt)}`, isLive(r) && r.status === "active" ? timeLeft(r) : null] })}
        exportAs={{
          name: "support-sessions",
          header: ["Store", "Staff", "Reason", "Ticket", "Consent", "Access", "Status", "Started", "Ended", "Requests"],
          row: (r) => [r.storeName, r.staffEmail, r.reason, r.ticketRef, CONSENT[r.consent] ?? r.consent, r.scope === "write" ? "Can change" : "View only", stateLabel("session", r.status), fmtDateTime(r.startedAt, ""), fmtDateTime(r.endedAt, ""), r.actionsCount],
        }}
        drawer={(r, close) => (
          <Drawer title={r.storeName ?? "Deleted store"} badge={<StateBadge kind="session" value={r.status} />} description={r.reason} onClose={close}>
            <Facts
              rows={[
                ["Store", <StoreCell key="s" id={r.tenantId} name={r.storeName} />],
                ["Staff", r.staffEmail],
                ["Ticket", r.ticketRef],
                ["Consent", CONSENT[r.consent] ?? r.consent],
                ["Access", r.scope === "write" ? "Can change the store" : "View only"],
                ["Started", fmtDateTime(r.startedAt)],
                [r.status === "active" ? "Ends" : "Ended", fmtDateTime(r.endedAt ?? r.expiresAt)],
                ["Requests made", String(r.actionsCount)],
              ]}
            />
          </Drawer>
        )}
      />
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(o) => !o && setAsking(null)}
        title={asking?.what === "write" ? "Allow changes in this session?" : "End this session?"}
        description={
          asking?.what === "write"
            ? `Changes made in ${asking.row.storeName ?? "the store"} will happen in the store's name. Each one is recorded.`
            : "Access stops at once. Start a new session from the store's page if you need it again."
        }
        confirmLabel={asking?.what === "write" ? "Allow changes" : "End session"}
        destructive={asking?.what === "end"}
        pending={busy}
        onConfirm={() => {
          if (!asking) return;
          const { row, what } = asking;
          void (what === "write" ? run(() => client.support.elevateWrite({ id: row.id }), "This session can now make changes") : run(() => client.support.end({ id: row.id }), "Session ended"));
        }}
      />
    </PageContainer>
  );
}
