import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Building2, Download, Plus } from "lucide-react";
import { Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Input, PageContainer, PageHeader, PageSection, PageSkeleton, TableSkeleton, toast } from "@bs/ui";
import { DataTable, type Column } from "../../../components/data-table/data-table.tsx";
import { useDebouncedValue } from "../../../components/data-table/use-table-state.ts";
import { LabeledInput, Pager } from "../../../components/b2b/b2b-parts.tsx";
import { useAccess } from "../../../lib/use-can.ts";
import { B2bPlanNotice, useB2bPlanIncluded } from "../../../components/b2b/plan-notice.tsx";
import { errorMessage } from "../../../lib/errors.ts";
import { client, orpc } from "../../../lib/orpc.ts";

export const Route = createFileRoute("/_store/b2b/companies")({
  validateSearch: (raw: Record<string, unknown>): { q?: string } => (typeof raw["q"] === "string" && raw["q"] ? { q: raw["q"] } : {}),
  pendingComponent: () => (
    <PageSkeleton>
      <TableSkeleton rows={8} columns={6} />
    </PageSkeleton>
  ),
  component: CompaniesPage,
});

type Row = Awaited<ReturnType<typeof client.admin.b2b.companies.list>>["items"][number];

function CompaniesPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { can } = useAccess();
  const included = useB2bPlanIncluded();
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [text, setText] = useDebouncedValue(search.q ?? "", (v) => {
    setPage(1);
    void navigate({ to: "/b2b/companies", search: v.trim() ? { q: v.trim() } : {}, replace: true });
  });
  const list = useQuery({ ...orpc.admin.b2b.companies.list.queryOptions({ input: { page, ...(search.q ? { q: search.q } : {}) } }), placeholderData: keepPreviousData });
  const open = (id: string) => void navigate({ to: "/b2b/companies/$id", params: { id } });

  const columns: Column<Row>[] = [
    { id: "code", header: "Company ID", className: "whitespace-nowrap", cell: (r) => <span className="font-mono">{r.code}</span> },
    { id: "name", header: "Company name", cell: (r) => <span className="block max-w-72 truncate font-medium" title={r.name}>{r.name}</span> },
    { id: "list", header: "Price list", cell: (r) => r.priceListName ?? <span className="text-muted-foreground">Product prices</span> },
    { id: "gstin", header: "GSTIN", cell: (r) => (r.gstin ? <span className="font-mono text-xs">{r.gstin}</span> : <span className="text-muted-foreground">—</span>) },
    { id: "contacts", header: "Buyers", className: "text-right", cell: (r) => r.contacts },
    { id: "status", header: "Status", cell: (r) => <Badge variant={r.status === "active" ? "success" : "outline"}>{r.status === "active" ? "Active" : "Inactive"}</Badge> },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Companies"
        description="Businesses that buy from you, their price list and the people who can order."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            {can("finance.read") ? (
              <Button variant="outline" size="sm" onClick={() => setExporting(true)}>
                <Download aria-hidden /> Export for Tally
              </Button>
            ) : null}
            {included && can("customers.write") ? (
              <Button size="sm" onClick={() => open("new")}>
                <Plus aria-hidden /> Add company
              </Button>
            ) : null}
          </div>
        }
      />
      <PageSection>
        <B2bPlanNotice />
        <Input type="search" aria-label="Search companies" placeholder="Search by name, GSTIN or company ID" value={text} onChange={(e) => setText(e.target.value)} className="max-w-sm" />
        <DataTable
          columns={columns}
          rows={list.data?.items ?? []}
          getRowId={(r) => r.id}
          isLoading={list.isLoading}
          isFetching={list.isFetching}
          error={list.isError ? { message: errorMessage(list.error), onRetry: () => void list.refetch() } : null}
          onRowClick={(r) => open(r.id)}
          empty={<EmptyState icon={Building2} title="No companies yet" description="Add a company, give it a price list and invite its buyer." />}
        />
        <Pager page={page} pageSize={50} total={list.data?.total ?? 0} onPage={setPage} />
      </PageSection>
      <TallyExport open={exporting} onClose={() => setExporting(false)} />
    </PageContainer>
  );
}

/** Trade invoices, credit notes and receipts for the accountant's TallyPrime. */
function TallyExport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const download = useMutation({
    mutationFn: () => client.admin.b2b.companies.tally({ from, to }),
    onSuccess: ({ xml, vouchers }) => {
      if (vouchers === 0) return void toast.info("Nothing to export in these dates");
      const url = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `trade-vouchers-${from}-to-${to}.xml`;
      link.click();
      URL.revokeObjectURL(url);
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Export for Tally</DialogTitle>
          <DialogDescription>Vouchers in TallyPrime XML. Tally needs ledgers called Sales, CGST, SGST, IGST, Round Off and Bank, and one per company with the same name. Each voucher has a fixed ID: to import the same dates again, set TallyPrime to overwrite vouchers with the same GUID.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            download.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <LabeledInput label="From" type="date" required value={from} onChange={setFrom} />
            <LabeledInput label="To" type="date" required value={to} onChange={setTo} />
          </div>
          <DialogFooter>
            <Button type="submit" size="sm" disabled={download.isPending}>Download XML</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
