import { PageContainer, PageHeader } from "@bs/ui";
import { ListView, sortKeys, type ListFilter } from "../components/list-view.tsx";
import { Drawer, Facts } from "../components/parts.tsx";
import { StoreCell } from "../components/store-cell.tsx";
import { client } from "../lib/orpc.ts";
import { count, fmtDate, fmtDateTime, words } from "../lib/format.ts";
import { StateBadge, stateLabel, stateOptions } from "../lib/labels.tsx";

type Row = Awaited<ReturnType<typeof client.lists.signups>>["rows"][number];

const FILTERS: ListFilter[] = [
  { key: "step", label: "Step reached", options: stateOptions("signup") },
  { key: "finished", label: "Store created", options: [["yes", "Yes"], ["no", "No"]] },
  { kind: "date", label: "Started" },
];
const SORTS = [
  ["created_desc", "Newest first"],
  ["created_asc", "Oldest first"],
  ["step_asc", "Step A to Z"],
  ["step_desc", "Step Z to A"],
  ["business_asc", "Business A to Z"],
  ["business_desc", "Business Z to A"],
] as const;

/** Each person's furthest step, so the row reads "12 stopped at Chose plan". */
function Funnel({ counts }: { counts: Record<string, number> }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1" aria-label="People by the furthest step they reached">
      {stateOptions("signup").map(([step, label]) => (
        <li key={step}>
          {label} <span className="font-medium text-foreground tabular-nums">{count(counts[step] ?? 0)}</span>
        </li>
      ))}
    </ul>
  );
}

/** People who started signing up, and how far they got. */
export function Signups() {
  return (
    <PageContainer size="full">
      <PageHeader title="Signups" description="People who started creating a store, and how far they got." />
      <ListView<Row>
        id="signups"
        noun="signup"
        load={(input) => client.lists.signups(input)}
        getRowId={(r) => r.id}
        filters={FILTERS}
        sorts={SORTS}
        searchPlaceholder="Email, name, business, address or phone"
        empty={{ title: "No signups yet", description: "People appear here as soon as they start the signup form." }}
        summary={(page) => <Funnel counts={page.counts ?? {}} />}
        columns={[
          {
            id: "contact",
            header: "Person",
            cell: (r) => (
              <div className="min-w-0 max-w-64">
                <div className="truncate font-medium text-foreground">{r.name || r.email || "No name yet"}</div>
                {r.name && r.email ? <div className="truncate text-xs text-muted-foreground">{r.email}</div> : null}
              </div>
            ),
          },
          { id: "business", header: "Business", sort: sortKeys("business"), optional: true, cell: (r) => r.businessName || "–" },
          { id: "step", header: "Step reached", sort: sortKeys("step"), cell: (r) => <StateBadge kind="signup" value={r.step} /> },
          { id: "store", header: "Store", cell: (r) => (r.storeId ? <StoreCell id={r.storeId} name={r.storeName} /> : <span className="text-muted-foreground">{r.desiredSlug ? `Wants ${r.desiredSlug}` : "–"}</span>) },
          { id: "phone", header: "Phone", optional: true, defaultHidden: true, cell: (r) => r.phone || "–" },
          { id: "industry", header: "Industry", optional: true, defaultHidden: true, cell: (r) => (r.industry ? words(r.industry) : "–") },
          { id: "source", header: "Came from", optional: true, cell: (r) => (r.source ? words(r.source) : "Direct") },
          { id: "created", header: "Started", sort: sortKeys("created"), cell: (r) => fmtDate(r.createdAt) },
        ]}
        card={(r) => ({ title: r.name || r.email || "No name yet", badge: <StateBadge kind="signup" value={r.step} />, lines: [r.businessName, r.email, r.phone, `Started ${fmtDate(r.createdAt)}`] })}
        exportAs={{
          name: "signups",
          header: ["Name", "Email", "Phone", "Business", "Industry", "Wanted address", "Step reached", "Store", "Came from", "Started"],
          row: (r) => [r.name, r.email, r.phone, r.businessName, r.industry, r.desiredSlug, stateLabel("signup", r.step), r.storeName, r.source, fmtDateTime(r.createdAt, "")],
        }}
        drawer={(r, close) => (
          <Drawer title={r.name || r.email || "Signup"} badge={<StateBadge kind="signup" value={r.step} />} description={`Started ${fmtDateTime(r.createdAt)}`} onClose={close}>
            <Facts
              rows={[
                ["Email", r.email ? <a key="e" className="text-primary hover:underline" href={`mailto:${r.email}`}>{r.email}</a> : null],
                ["Phone", r.phone ? <a key="p" className="text-primary hover:underline" href={`tel:${r.phone}`}>{r.phone}</a> : null],
                ["Business", r.businessName],
                ["Industry", r.industry ? words(r.industry) : null],
                ["Wanted address", r.desiredSlug],
                ["Came from", r.source ? words(r.source) : "Direct"],
                ["Store", r.storeId ? <StoreCell key="s" id={r.storeId} name={r.storeName} /> : "Not created"],
              ]}
            />
          </Drawer>
        )}
      />
    </PageContainer>
  );
}
