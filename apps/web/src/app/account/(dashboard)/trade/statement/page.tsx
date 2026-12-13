import Link from "next/link";
import { getBuyerStatement } from "@bs/domain";
import { tradeContext } from "@/server/b2b.ts";
import { cardClass, inr } from "@/components/account/b2b/shared.ts";

export const metadata = { title: "Statement", robots: { index: false, follow: false } };

/** "2026-12-12" as "12 Dec 2026". The day is already counted in India time. */
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const KIND = { order: "Order", payment: "Payment", refund: "Refund", credit: "Claim credit" } as const;

export default async function TradeStatementPage() {
  const ctx = await tradeContext();
  if (!ctx) return null;
  const account = await getBuyerStatement(ctx.rt, ctx.tenantId, ctx.buyer.company.id);
  return (
    <div className="space-y-4">
      <p><Link href="/account/trade" className="text-sm underline">Back to trade orders</Link></p>
      <h1 className="text-xl font-semibold">Statement</h1>
      <div className={cardClass}>
        <p className="text-sm">You owe <strong className="tabular-nums">{inr(account.outstanding)}</strong> on placed orders.</p>
        {account.overdue > 0 ? <p className="text-sm text-destructive">{inr(account.overdue)} is overdue ({account.overdueOrders.join(", ")}).</p> : null}
        {account.creditLimit !== null ? <p className="text-sm text-[var(--muted-foreground)]">Credit limit {inr(account.creditLimit)}.</p> : null}
      </div>
      {account.entries.length === 0 ? (
        <p className="text-sm text-[var(--muted-foreground)]">No orders placed yet.</p>
      ) : (
        <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
          {account.entries.map((e, i) => (
            <li key={i} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
              <span><time dateTime={e.date}>{day(e.date)}</time> · {KIND[e.kind]} · {e.reference}</span>
              <span className="tabular-nums">{e.debit > 0 ? inr(e.debit) : `- ${inr(e.credit)}`} <span className="text-[var(--muted-foreground)]">balance {inr(e.balance)}</span></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
