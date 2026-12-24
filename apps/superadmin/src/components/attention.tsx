import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import type { PlatformInsights } from "@bs/contracts";
import { count, fmtDate } from "../lib/format.ts";

type Item = PlatformInsights["attention"][number];
type Kind = Item["kind"];

/** What each kind means and where it is dealt with. */
const KINDS: Record<Kind, { label: (n: number) => string; to: string; search?: Record<string, string>; tab?: string }> = {
  plan_requests: { label: (n) => (n === 1 ? "plan change waiting for an answer" : "plan changes waiting for an answer"), to: "/billing/subscriptions", search: { tab: "requests" }, tab: "billing" },
  past_due: { label: (n) => (n === 1 ? "store is past due" : "stores are past due"), to: "/billing/subscriptions", search: { tab: "past_due" }, tab: "billing" },
  trials_ending: { label: (n) => (n === 1 ? "trial ends within 7 days" : "trials end within 7 days"), to: "/billing/subscriptions", search: { tab: "trial" } },
  waiting_payment: { label: (n) => (n === 1 ? "store is waiting for its first payment" : "stores are waiting for their first payment"), to: "/stores", tab: "billing" },
  domains: { label: (n) => (n === 1 ? "domain is not working" : "domains are not working"), to: "/domains", search: { tab: "attention" }, tab: "domains" },
  refunds: { label: (n) => (n === 1 ? "refund is not finished" : "refunds are not finished"), to: "/billing/refunds", search: { tab: "refunds" } },
  webhooks: { label: (n) => (n === 1 ? "webhook failed" : "webhooks failed"), to: "/system" },
  jobs: { label: (n) => (n === 1 ? "background job failed" : "background jobs failed"), to: "/system" },
};

/** A date in the detail says when; anything else (an address, a plan) is shown as it is. */
const detailText = (kind: Kind, detail: string): string => (kind === "trials_ending" ? `ends ${fmtDate(detail)}` : kind === "past_due" ? `since ${fmtDate(detail)}` : detail);

/** The things a person has to deal with, one line each. Each line goes to the place where it is fixed. */
export function AttentionList({ items, only }: { items: Item[]; only?: readonly Kind[] }) {
  const shown = items.filter((i) => i.count > 0 && (!only || only.includes(i.kind)));
  if (shown.length === 0) return <p className="text-sm text-muted-foreground">Nothing needs attention.</p>;
  const row = "flex min-h-9 items-baseline justify-between gap-3 py-2 text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring";
  return (
    <ul className="divide-y divide-border-soft text-sm">
      {shown.map((i) => {
        const k = KINDS[i.kind];
        const more = i.count - i.stores.length;
        return (
          <li key={i.kind}>
            <Link to={k.to as never} search={(k.search ?? {}) as never} className={`${row} font-medium`}>
              <span>
                {count(i.count)} {k.label(i.count)}
              </span>
              <ChevronRight className="size-3.5 shrink-0 self-center text-muted-foreground" aria-hidden />
            </Link>
            {i.stores.length > 0 ? (
              <ul className="divide-y divide-border-soft border-t border-border-soft">
                {i.stores.map((s, n) => (
                  <li key={`${s.tenantId}-${n}`}>
                    <Link to={"/stores/$id" as never} params={{ id: s.tenantId } as never} search={(k.tab ? { tab: k.tab } : {}) as never} className={row}>
                      <span className="min-w-0 break-words">{s.name}</span>
                      {s.detail ? <span className="shrink-0 text-xs text-muted-foreground">{detailText(i.kind, s.detail)}</span> : null}
                    </Link>
                  </li>
                ))}
                {more > 0 ? <li className="py-2 text-xs text-muted-foreground">and {count(more)} more</li> : null}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
