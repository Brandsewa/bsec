import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Button, DateRangePicker, Input, MetricCard, SectionCard, SimpleSelect, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@bs/ui";
import type { B2bStatement } from "@bs/contracts";
import { money } from "../order-parts.tsx";
import { downloadCsv, toCsv } from "../../lib/csv.ts";
import { errorMessage } from "../../lib/errors.ts";
import { orpc } from "../../lib/orpc.ts";

type Entry = B2bStatement["entries"][number];
const KIND = { order: "Order", payment: "Payment", refund: "Refund", credit: "Claim credit" } as const;
const TYPES = [{ value: "all", label: "All types" }, ...Object.entries(KIND).map(([value, label]) => ({ value, label }))];
/** "2026-12-12" as "12 Dec 2026". The day is already counted in India time. */
const dayText = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The company's running account: what was ordered, paid and credited, with filters and a CSV download. */
export function StatementTab({ companyId, name, currency }: { companyId: string; name: string; currency: string }) {
  const statement = useQuery(orpc.admin.b2b.companies.statement.queryOptions({ input: { id: companyId } }));
  const [from, setFrom] = useState<string>();
  const [to, setTo] = useState<string>();
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");
  const data = statement.data;
  if (statement.error) return <p className="text-sm text-destructive">{errorMessage(statement.error)}</p>;
  if (!data) return <p className="text-sm text-muted-foreground">Loading...</p>;

  const needle = q.trim().toLowerCase();
  const shown = data.entries.filter(
    (e) =>
      (!from || e.date >= from) &&
      (!to || e.date <= to) &&
      (type === "all" || e.kind === type) &&
      (!needle || [e.entryNo, e.reference, e.transactionId, e.document].some((v) => v?.toLowerCase().includes(needle))),
  );
  // Balances always come from the whole history, so a date filter starts from what was already owed.
  const opening = from ? (data.entries.findLast((e) => e.date < from)?.balance ?? 0) : null;
  const available = data.creditLimit === null ? null : Math.max(0, data.creditLimit - data.outstanding);

  const download = () => {
    const amount = (v: number) => (v / 100).toFixed(2);
    const row = (e: Entry) => [e.date, e.entryNo, KIND[e.kind], e.reference, e.document ?? "", e.transactionId ?? "", amount(e.debit), amount(e.credit), amount(e.balance)];
    downloadCsv(`statement-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.csv`, toCsv(["Date", "Entry ID", "Type", "Order", "Document", "Transaction ID", "Debit", "Credit", "Balance"], shown.map(row)));
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Owed" value={money(data.outstanding, currency)} />
        <MetricCard label="Overdue" value={money(data.overdue, currency)} />
        <MetricCard label="Credit limit" value={data.creditLimit === null ? "No limit" : money(data.creditLimit, currency)} />
        <MetricCard label="Credit available" value={available === null ? "No limit" : money(available, currency)} />
      </div>
      <SectionCard title="Statement" {...(data.overdueOrders.length ? { description: `Overdue on ${data.overdueOrders.join(", ")}.` } : {})}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Input type="search" aria-label="Search the statement" placeholder="Entry ID, order or transaction ID" value={q} onChange={(e) => setQ(e.target.value)} className="w-full max-w-xs" />
          <SimpleSelect ariaLabel="Entry type" className="min-w-36" value={type} options={TYPES} onChange={setType} />
          <DateRangePicker emptyLabel="Date: any date" from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} />
          <Button type="button" variant="outline" size="sm" className="ml-auto" disabled={shown.length === 0} onClick={download}>
            <Download aria-hidden /> Download CSV
          </Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Entry ID</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Order</TableHead>
              <TableHead>Transaction ID</TableHead>
              <TableHead className="text-right">Debit</TableHead>
              <TableHead className="text-right">Credit</TableHead>
              <TableHead className="text-right">Balance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {opening !== null ? (
              <TableRow>
                <TableCell colSpan={7} className="text-muted-foreground">Opening balance</TableCell>
                <TableCell className="text-right tabular-nums">{money(opening, currency)}</TableCell>
              </TableRow>
            ) : null}
            {shown.map((e) => (
              <TableRow key={e.entryNo}>
                <TableCell className="whitespace-nowrap">{dayText(e.date)}</TableCell>
                <TableCell className="whitespace-nowrap font-mono">{e.entryNo}</TableCell>
                <TableCell className="whitespace-nowrap">{KIND[e.kind]}{e.document ? <span className="block text-xs text-muted-foreground">{e.document}</span> : null}</TableCell>
                <TableCell className="whitespace-nowrap font-mono">{e.reference}</TableCell>
                <TableCell><span className="block max-w-48 truncate font-mono" title={e.transactionId ?? ""}>{e.transactionId ?? "—"}</span></TableCell>
                <TableCell className="text-right tabular-nums">{e.debit > 0 ? money(e.debit, currency) : ""}</TableCell>
                <TableCell className="text-right tabular-nums">{e.credit > 0 ? money(e.credit, currency) : ""}</TableCell>
                <TableCell className="text-right tabular-nums">{money(e.balance, currency)}</TableCell>
              </TableRow>
            ))}
            {shown.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-6 text-center text-muted-foreground">{data.entries.length === 0 ? "Nothing yet." : "No entries match."}</TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </SectionCard>
    </div>
  );
}
