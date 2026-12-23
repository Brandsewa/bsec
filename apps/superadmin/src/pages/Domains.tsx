import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ExternalLink, Info, RefreshCw, Star, Store } from "lucide-react";
import { Button, ConfirmDialog, CopyableId, PageContainer, PageHeader, StatusBadge, toast } from "@bs/ui";
import { ListView, sortKeys, type ListFilter } from "../components/list-view.tsx";
import { Drawer, Facts } from "../components/parts.tsx";
import { RowMenu } from "../components/row-menu.tsx";
import { StoreCell } from "../components/store-cell.tsx";
import { client } from "../lib/orpc.ts";
import { messageOf } from "../lib/errors.ts";
import { fmtDate, fmtDateTime } from "../lib/format.ts";
import { StateBadge, domainReason, stateLabel, stateOptions } from "../lib/labels.tsx";
import { useHasRole } from "../lib/user-context.tsx";

export type DomainRow = Awaited<ReturnType<typeof client.lists.domains>>["rows"][number];

const TABS = [
  { id: "all", label: "All" },
  { id: "attention", label: "Needs attention" },
  { id: "custom", label: "Custom domains" },
  { id: "subdomain", label: "Free addresses" },
] as const;
const FILTERS: ListFilter[] = [
  { key: "status", label: "Status", options: stateOptions("domain") },
  { key: "ssl", label: "Certificate", options: [["active", "Active"], ["pending", "Not active"]] },
  { key: "primary", label: "Main address", options: [["yes", "Yes"], ["no", "No"]] },
];
const SORTS = [
  ["created_desc", "Newest first"],
  ["created_asc", "Oldest first"],
  ["hostname_asc", "Domain A to Z"],
  ["hostname_desc", "Domain Z to A"],
  ["store_asc", "Store A to Z"],
  ["store_desc", "Store Z to A"],
  ["status_asc", "Status A to Z"],
  ["status_desc", "Status Z to A"],
  ["checked_asc", "Checked longest ago"],
  ["checked_desc", "Checked most recently"],
] as const;

const ssl = (d: DomainRow) => (d.type !== "custom" || d.sslStatus === "active" ? "Active" : d.sslStatus ? "Pending" : "Not started");

/** Check and "make main" for one domain, with the lists refreshed afterwards. */
export function useDomainActions() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<unknown>, done: string, failed: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      return true;
    } catch (err) {
      toast.error(messageOf(err, failed));
      return false;
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    }
  }
  const of = (d: DomainRow) => ({ tenantId: d.tenantId, domainId: d.id });
  return {
    busy,
    recheck: (d: DomainRow) => run(() => client.domains.recheck(of(d)), `Checked ${d.hostname}`, "Could not check the domain"),
    makeMain: (d: DomainRow) => run(() => client.domains.setPrimary(of(d)), `${d.hostname} is now the main address`, "Could not change the main address"),
  };
}

/** Domains of every store, or of one store when `tenantId` is given (the store page's Domains tab). */
export function DomainsList({ tenantId }: { tenantId?: string }) {
  const navigate = useNavigate();
  const isAdmin = useHasRole("platform_admin");
  const [main, setMain] = useState<DomainRow | null>(null);
  const actions = useDomainActions();
  const canMakeMain = (d: DomainRow) => isAdmin && !d.isPrimary && d.status === "active";

  return (
    <>
      <ListView<DomainRow>
        id={tenantId ? "store-domains" : "domains"}
        noun="domain"
        load={(input) => client.lists.domains(input)}
        getRowId={(d) => d.id}
        {...(tenantId ? { fixed: { tenantId } } : { tabs: TABS })}
        filters={FILTERS}
        sorts={SORTS}
        searchPlaceholder={tenantId ? "Domain" : "Domain or store"}
        empty={{ title: "No domains yet", description: "Every store gets a free address when it is created." }}
        columns={[
          {
            id: "hostname",
            header: "Domain",
            sort: sortKeys("hostname"),
            cell: (d) => (
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium break-all text-foreground">{d.hostname}</span>
                {d.isPrimary ? <StatusBadge tone="outline" label="Main" /> : null}
              </span>
            ),
          },
          ...(tenantId ? [] : [{ id: "store", header: "Store", sort: sortKeys("store"), cell: (d: DomainRow) => <StoreCell id={d.tenantId} name={d.storeName} /> }]),
          { id: "type", header: "Type", optional: true, cell: (d) => (d.type === "custom" ? "Custom" : "Free address") },
          { id: "status", header: "Status", sort: sortKeys("status"), cell: (d) => <StateBadge kind="domain" value={d.status} /> },
          { id: "ssl", header: "Certificate", optional: true, cell: ssl },
          { id: "checked", header: "Last checked", optional: true, sort: sortKeys("checked"), cell: (d) => (d.type === "custom" ? fmtDateTime(d.lastCheckedAt, "Never") : "–") },
          { id: "created", header: "Added", optional: true, sort: sortKeys("created"), cell: (d) => fmtDate(d.createdAt) },
        ]}
        rowActions={(d, open) => (
          <RowMenu
            label={d.hostname}
            actions={[
              { label: "Details", icon: Info, onSelect: open },
              { label: "Visit website", icon: ExternalLink, onSelect: () => void window.open(`https://${d.hostname}`, "_blank", "noopener") },
              !tenantId && { label: "Open store", icon: Store, onSelect: () => void navigate({ to: "/stores/$id" as never, params: { id: d.tenantId } as never } as never) },
              d.type === "custom" && { label: "Check now", icon: RefreshCw, separated: true, disabled: actions.busy, onSelect: () => void actions.recheck(d) },
              canMakeMain(d) && { label: "Make main address", icon: Star, onSelect: () => setMain(d) },
            ]}
          />
        )}
        card={(d) => ({ title: d.hostname, badge: <StateBadge kind="domain" value={d.status} />, lines: [tenantId ? null : d.storeName, d.isPrimary ? "Main address" : null, d.status !== "active" ? domainReason(d) : null] })}
        exportAs={{
          name: "domains",
          header: ["Domain", "Store", "Type", "Main address", "Status", "Certificate", "Last checked", "Added"],
          row: (d) => [d.hostname, d.storeName, d.type === "custom" ? "Custom" : "Free address", d.isPrimary ? "Yes" : "No", stateLabel("domain", d.status), ssl(d), fmtDateTime(d.lastCheckedAt, ""), fmtDate(d.createdAt, "")],
        }}
        drawer={(opened, close) => (
        <Drawer
          title={<span className="break-all">{opened.hostname}</span>}
          badge={<StateBadge kind="domain" value={opened.status} />}
          description={domainReason(opened)}
          onClose={close}
          footer={
            <>
              <Button size="sm" variant="outline" className="bg-card" onClick={() => window.open(`https://${opened.hostname}`, "_blank", "noopener")}>
                <ExternalLink aria-hidden /> Visit
              </Button>
              {canMakeMain(opened) ? (
                <Button size="sm" variant="outline" className="bg-card" onClick={() => setMain(opened)}>
                  Make main address
                </Button>
              ) : null}
              {opened.type === "custom" ? (
                <Button size="sm" disabled={actions.busy} onClick={() => void actions.recheck(opened)}>
                  <RefreshCw aria-hidden /> {actions.busy ? "Checking…" : "Check now"}
                </Button>
              ) : null}
            </>
          }
        >
          <Facts
            rows={[
              ["Store", <StoreCell key="s" id={opened.tenantId} name={opened.storeName} />],
              ["Type", opened.type === "custom" ? "Custom domain" : "Free address"],
              ["Main address", opened.isPrimary ? "Yes" : "No"],
              ["Certificate", ssl(opened)],
              opened.type === "custom" && (["Last checked", fmtDateTime(opened.lastCheckedAt, "Never")] as const),
              ["Added", fmtDate(opened.createdAt)],
            ]}
          />
          {opened.records.length > 0 ? (
            <section className="grid gap-2">
              <h3 className="text-sm font-semibold">DNS records the store owner needs</h3>
              <ul className="grid gap-2">
                {opened.records.map((r) => (
                  <li key={`${r.type}-${r.name}-${r.value}`} className="grid gap-1.5 rounded-md border border-border p-3">
                    <span className="text-xs font-medium text-muted-foreground">{r.type}</span>
                    <span className="flex items-center justify-between gap-2">
                      <span className="min-w-0 font-mono text-xs break-all">{r.name}</span>
                      <CopyableId value={r.name} label="Copy name" iconOnly />
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className="min-w-0 font-mono text-xs break-all">{r.value}</span>
                      <CopyableId value={r.value} label="Copy value" iconOnly />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </Drawer>
        )}
      />

      <ConfirmDialog
        open={main !== null}
        onOpenChange={(o) => !o && setMain(null)}
        title={`Make ${main?.hostname ?? ""} the main address?`}
        description="Shoppers who open the store's other addresses are sent to this one. Links in emails and search results change too."
        confirmLabel="Make main address"
        pending={actions.busy}
        onConfirm={() => {
          if (main) void actions.makeMain(main).then((ok) => ok && setMain(null));
        }}
      />
    </>
  );
}

export function Domains() {
  return (
    <PageContainer size="full">
      <PageHeader title="Domains" description="Every address stores use, and whether it works. Open one for its DNS records." />
      <DomainsList />
    </PageContainer>
  );
}
