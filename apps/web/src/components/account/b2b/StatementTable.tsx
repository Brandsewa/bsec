"use client";

import React, { useState } from "react";
import { DateRangePicker, SimpleSelect } from "@bs/ui";
import { cardClass, inr, quietButtonClass, smallControlClass, tableBoxClass, tableClass, tdClass, thClass } from "./shared.ts";
import { TablePager } from "./TablePager.tsx";

interface Entry {
  entryNo: string;
  orderId: string;
  transactionId: string | null;
  document: string | null;
  date: string;
  kind: "order" | "payment" | "refund" | "credit";
  reference: string;
  debit: number;
  credit: number;
  balance: number;
}

const KIND = { order: "Order", payment: "Payment", refund: "Refund", credit: "Claim credit" } as const;
const TYPES = [{ value: "all", label: "All types" }, ...Object.entries(KIND).map(([value, label]) => ({ value, label }))];
/** "2026-12-12" as "12 Dec 2026". The day is already counted in India time. */
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
// A cell starting with =, +, - or @ is run as a formula by spreadsheets, so it is quoted as text.
const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;

export function StatementTable({ entries, outstanding, overdue, creditLimit }: { entries: Entry[]; outstanding: number; overdue: number; creditLimit: number | null }) {
  const [from, setFrom] = useState<string>();
  const [to, setTo] = useState<string>();
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");
  const [paging, setPaging] = useState({ page: 1, size: 25 });
  const first = () => setPaging((p) => ({ ...p, page: 1 }));
  const needle = q.trim().toLowerCase();
  const shown = entries.filter(
    (e) =>
      (!from || e.date >= from) &&
      (!to || e.date <= to) &&
      (type === "all" || e.kind === type) &&
      (!needle || [e.entryNo, e.reference, e.transactionId, e.document].some((v) => v?.toLowerCase().includes(needle))),
  );
  const rows = shown.slice((paging.page - 1) * paging.size, paging.page * paging.size);
  // Balances come from the whole history, so a date filter starts from what was already owed.
  const opening = from && paging.page === 1 ? (entries.findLast((e) => e.date < from)?.balance ?? 0) : null;

  function download() {
    const amount = (v: number) => (v / 100).toFixed(2);
    const lines = [["Date", "Entry ID", "Type", "Order", "Document", "Transaction ID", "Debit", "Credit", "Balance"], ...shown.map((e) => [e.date, e.entryNo, KIND[e.kind], e.reference, e.document ?? "", e.transactionId ?? "", amount(e.debit), amount(e.credit), amount(e.balance)])];
    const url = URL.createObjectURL(new Blob([lines.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "statement.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  const card = (label: string, value: string, alert = false) => (
    <div className={cardClass}>
      <dt className="text-xs text-[var(--muted-foreground)]">{label}</dt>
      <dd className={`text-lg font-semibold tabular-nums ${alert ? "text-destructive" : ""}`}>{value}</dd>
    </div>
  );

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {card("You owe", inr(outstanding))}
        {card("Overdue", inr(overdue), overdue > 0)}
        {card("Credit limit", creditLimit === null ? "No limit" : inr(creditLimit))}
        {card("Credit available", creditLimit === null ? "No limit" : inr(Math.max(0, creditLimit - outstanding)))}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" aria-label="Search the statement" placeholder="Entry ID, order or transaction ID" value={q} onChange={(e) => { setQ(e.target.value); first(); }} className={`${smallControlClass} w-full max-w-xs border border-[var(--border)] bg-white px-3 text-[var(--foreground)]`} />
        <SimpleSelect ariaLabel="Entry type" value={type} onChange={(v) => { setType(v); first(); }} options={TYPES} className={`${smallControlClass} min-w-36 bg-white`} />
        <DateRangePicker className={`${smallControlClass} bg-white`} emptyLabel="Date: any date" from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); first(); }} />
        <button type="button" className={`${quietButtonClass} ${smallControlClass} ml-auto`} disabled={shown.length === 0} onClick={download}>Download CSV</button>
      </div>
      <div className={tableBoxClass}>
        {/* phones: one card per entry, so nothing needs swiping sideways */}
        <ul className="divide-y divide-[var(--border)] text-[12.5px] md:hidden">
          {rows.map((e) => (
            <li key={e.entryNo} className="space-y-0.5 px-3.5 py-2.5">
              <div className="flex items-start justify-between gap-3">
                <span className="font-medium">{KIND[e.kind]} · <a href={`/account/trade/orders/${e.orderId}`} className="font-mono underline">{e.reference}</a></span>
                <span className="shrink-0 font-medium tabular-nums">{e.debit > 0 ? inr(e.debit) : e.credit > 0 ? `−${inr(e.credit)}` : ""}</span>
              </div>
              <div className="flex items-start justify-between gap-3 text-[var(--muted-foreground)]">
                <span className="min-w-0"><time dateTime={e.date}>{day(e.date)}</time> · {e.entryNo}</span>
                <span className="shrink-0 tabular-nums">Balance {inr(e.balance)}</span>
              </div>
            </li>
          ))}
          {shown.length === 0 ? <li className="px-3.5 py-6 text-center text-[var(--muted-foreground)]">{entries.length === 0 ? "No orders placed yet." : "No entries match."}</li> : null}
        </ul>
        <div role="region" aria-label="Statement entries" tabIndex={0} className="hidden overflow-x-auto md:block">
          <table className={tableClass}>
            <thead>
              <tr>
                {["Date", "Entry ID", "Type", "Order", "Transaction ID"].map((h) => <th key={h} scope="col" className={thClass}>{h}</th>)}
                {["Debit", "Credit", "Balance"].map((h) => <th key={h} scope="col" className={`${thClass} text-right`}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {opening !== null ? (
                <tr>
                  <td colSpan={7} className={`${tdClass} text-[var(--muted-foreground)]`}>Opening balance</td>
                  <td className={`${tdClass} text-right tabular-nums`}>{inr(opening)}</td>
                </tr>
              ) : null}
              {rows.map((e) => (
                <tr key={e.entryNo}>
                  <td className={`${tdClass} whitespace-nowrap`}><time dateTime={e.date}>{day(e.date)}</time></td>
                  <td className={`${tdClass} whitespace-nowrap font-mono`}>{e.entryNo}</td>
                  <td className={`${tdClass} whitespace-nowrap`}>{KIND[e.kind]}{e.document ? <span className="block text-xs text-[var(--muted-foreground)]">{e.document}</span> : null}</td>
                  <td className={`${tdClass} whitespace-nowrap`}><a href={`/account/trade/orders/${e.orderId}`} className="font-mono underline">{e.reference}</a></td>
                  <td className={tdClass}><span className="block max-w-40 truncate font-mono" title={e.transactionId ?? ""}>{e.transactionId ?? "—"}</span></td>
                  <td className={`${tdClass} text-right tabular-nums`}>{e.debit > 0 ? inr(e.debit) : ""}</td>
                  <td className={`${tdClass} text-right tabular-nums`}>{e.credit > 0 ? inr(e.credit) : ""}</td>
                  <td className={`${tdClass} text-right tabular-nums`}>{inr(e.balance)}</td>
                </tr>
              ))}
              {shown.length === 0 ? (
                <tr><td colSpan={8} className={`${tdClass} py-6 text-center text-[var(--muted-foreground)]`}>{entries.length === 0 ? "No orders placed yet." : "No entries match."}</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <TablePager page={paging.page} pageSize={paging.size} total={shown.length} onChange={(page, size) => setPaging({ page, size })} />
      </div>
    </div>
  );
}
