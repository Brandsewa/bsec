import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Copy } from "lucide-react";
import { Button, PageContainer, PageHeader, StatusBadge, toast } from "@bs/ui";
import { ListView, sortKeys, type ListFilter } from "../components/list-view.tsx";
import { Drawer, Facts } from "../components/parts.tsx";
import { StoreCell } from "../components/store-cell.tsx";
import { client } from "../lib/orpc.ts";
import { messageOf } from "../lib/errors.ts";
import { fmtDateTime, words } from "../lib/format.ts";
import { actionLabel } from "../lib/labels.tsx";
import { useHasRole } from "../lib/user-context.tsx";

export type AuditRow = Awaited<ReturnType<typeof client.lists.audit>>["rows"][number];

const SORTS = [
  ["created_desc", "Newest first"],
  ["created_asc", "Oldest first"],
  ["action_asc", "Action A to Z"],
  ["action_desc", "Action Z to A"],
  ["store_asc", "Store A to Z"],
  ["store_desc", "Store Z to A"],
] as const;

/** Replaces values of keys that look like secrets, so an entry is safe to show and to paste into a ticket. */
function redact(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, /secret|token|password|passwd|authorization|api[-_]?key|private[-_]?key/i.test(k) ? "[redacted]" : redact(v, depth + 1)]),
  );
}

const who = (r: { actorName?: string | null; actorEmail: string | null; actorType: string }) => r.actorName || r.actorEmail || (r.actorType === "system" ? "The platform" : words(r.actorType));

/** What was changed: its kind, and its id unless that is the store already named beside it. */
const about = (r: AuditRow) => (r.targetType === "tenant" && r.targetId === r.tenantId ? "The store" : `${words(r.targetType)} ${r.targetId}`);

const short = (v: unknown): string => {
  if (v === null || v === undefined || v === "") return "nothing";
  if (typeof v === "boolean") return v ? "yes" : "no";
  // A code such as free_months reads as words; anything with other signs (addresses, ids) stays as it is.
  const s = typeof v === "object" ? JSON.stringify(v) : typeof v === "string" && /^[a-z]+(_[a-z]+)+$/.test(v) ? words(v).toLowerCase() : String(v);
  return s.length > 120 ? `${s.slice(0, 119)}…` : s;
};

/** What changed, one line per field. Handles `{before, after}` and flat details. */
export function changesOf(diff: unknown): { field: string; text: string }[] {
  const d = redact(diff);
  if (!d || typeof d !== "object" || Array.isArray(d)) return [];
  const o = d as Record<string, unknown>;
  const isObj = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === "object" && !Array.isArray(x);
  if ("before" in o || "after" in o) {
    const before = isObj(o["before"]) ? o["before"] : { value: o["before"] };
    const after = isObj(o["after"]) ? o["after"] : { value: o["after"] };
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
      .map((k) => ({ field: words(k), text: `${short(before[k])} → ${short(after[k])}` }));
  }
  return Object.entries(o).map(([k, v]) => ({ field: words(k), text: short(v) }));
}

export function Changes({ diff }: { diff: unknown }) {
  const list = changesOf(diff);
  if (list.length === 0) return <p className="text-muted-foreground">No extra details were recorded.</p>;
  return <Facts rows={list.map((c) => [c.field, <span key={c.field} className="break-all">{c.text}</span>])} />;
}

/** Everything staff did. With `tenantId`, one store's history (the store page's Activity tab). */
export function AuditList({ tenantId }: { tenantId?: string }) {
  const queryClient = useQueryClient();
  const canArchive = useHasRole("platform_admin") && !tenantId;
  const options = useQuery({ queryKey: ["platform", "audit-filters"], queryFn: () => client.lists.auditFilters(), staleTime: 300_000 });
  const filters: ListFilter[] = [
    { key: "actorId", label: "Person", options: (options.data?.people ?? []).map((p) => [p.id, p.email] as const), open: true },
    { key: "area", label: "About", options: (options.data?.areas ?? []).map((a) => [a, words(a)] as const), open: true },
    ...(tenantId ? [] : [{ key: "archived", label: "Archived", options: [["only", "Only archived"], ["all", "Include archived"]] } satisfies ListFilter]),
    { kind: "date", label: "Date" },
  ];

  async function archive(rows: AuditRow[], on: boolean, done: () => void) {
    try {
      const ids = rows.map((r) => r.id);
      if (on) await client.audit.archive({ ids });
      else await client.audit.unarchive({ ids });
      toast.success(on ? "Archived. The entries are kept and can be brought back." : "Back in the main list");
      done();
      void queryClient.invalidateQueries({ queryKey: ["platform", "list", "audit"] });
    } catch (err) {
      toast.error(messageOf(err, "Could not change the entries"));
    }
  }
  async function copy(row: AuditRow) {
    try {
      await navigator.clipboard.writeText(JSON.stringify(redact(row), null, 2));
      toast.success("Copied");
    } catch {
      toast.error("Could not copy");
    }
  }

  return (
    <ListView<AuditRow>
      id={tenantId ? "store-audit" : "audit"}
      noun="entry"
      nouns="entries"
      load={(input) => client.lists.audit(input)}
      getRowId={(r) => r.id}
      {...(tenantId ? { fixed: { tenantId } } : {})}
      filters={filters}
      sorts={tenantId ? SORTS.slice(0, 4) : SORTS}
      searchPlaceholder={tenantId ? "Action or person" : "Action, person or store"}
      empty={{ title: "Nothing recorded yet", description: "Every change staff make is listed here." }}
      columns={[
        {
          id: "action",
          header: "What happened",
          sort: sortKeys("action"),
          cell: (r) => (
            <div className="min-w-0 max-w-96">
              <div className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                {actionLabel(r.action)}
                {r.archived ? <StatusBadge tone="neutral" label="Archived" /> : null}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {changesOf(r.diff)
                  .slice(0, 2)
                  .map((c) => `${c.field}: ${c.text}`)
                  .join(" · ")}
              </div>
            </div>
          ),
        },
        { id: "person", header: "Person", cell: (r) => <span className="break-all">{who(r)}</span> },
        ...(tenantId ? [] : [{ id: "store", header: "Store", sort: sortKeys("store"), cell: (r: AuditRow) => (r.tenantId ? <StoreCell id={r.tenantId} name={r.storeName} /> : <span className="text-muted-foreground">Platform</span>) }]),
        { id: "ip", header: "IP address", optional: true, defaultHidden: true, cell: (r) => r.ip ?? "–" },
        { id: "created", header: "When", sort: sortKeys("created"), cell: (r) => <span className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</span> },
      ]}
      card={(r) => ({ title: actionLabel(r.action), lines: [tenantId ? null : (r.storeName ?? "Platform"), `${who(r)} · ${fmtDateTime(r.createdAt)}`] })}
      exportAs={{
        name: "audit-log",
        header: ["When", "Action", "Code", "Person", "Email", "Store", "About", "IP address", "Request ID", "Details"],
        row: (r) => [fmtDateTime(r.createdAt), actionLabel(r.action), r.action, r.actorName, r.actorEmail, r.storeName, about(r), r.ip, r.requestId, r.diff ? JSON.stringify(redact(r.diff)) : ""],
      }}
      {...(canArchive
        ? {
            bulk: (rows: AuditRow[], done: () => void) =>
              rows.every((r) => r.archived) ? (
                <Button size="sm" variant="outline" className="bg-card" onClick={() => void archive(rows, false, done)}>
                  <ArchiveRestore aria-hidden /> Bring back
                </Button>
              ) : (
                <Button size="sm" variant="outline" className="bg-card" onClick={() => void archive(rows, true, done)}>
                  <Archive aria-hidden /> Archive
                </Button>
              ),
          }
        : {})}
      drawer={(r, close) => (
        <Drawer
          title={actionLabel(r.action)}
          description={fmtDateTime(r.createdAt)}
          onClose={close}
          footer={
            <Button size="sm" variant="outline" className="bg-card" onClick={() => void copy(r)}>
              <Copy aria-hidden /> Copy entry
            </Button>
          }
        >
          <Facts
            rows={[
              ["Person", who(r)],
              ["Email", r.actorEmail],
              ["Store", r.tenantId ? <StoreCell key="s" id={r.tenantId} name={r.storeName} /> : "Platform"],
              ["About", <span key="t" className="break-all">{about(r)}</span>],
            ]}
          />
          <section className="grid gap-2">
            <h3 className="text-sm font-semibold">What changed</h3>
            <Changes diff={r.diff} />
          </section>
          <section className="grid gap-2">
            <h3 className="text-sm font-semibold">Technical details</h3>
            <Facts
              rows={[
                ["Action code", <span key="a" className="font-mono text-xs">{r.action}</span>],
                ["IP address", r.ip],
                ["Browser", r.userAgent],
                ["Request ID", r.requestId ? <span key="r" className="font-mono text-xs break-all">{r.requestId}</span> : null],
              ]}
            />
          </section>
        </Drawer>
      )}
    />
  );
}

export function AuditLog() {
  return (
    <PageContainer size="full">
      <PageHeader title="Audit log" description="Every change made by staff. Entries are never deleted; archiving only hides them from this list." />
      <AuditList />
    </PageContainer>
  );
}
