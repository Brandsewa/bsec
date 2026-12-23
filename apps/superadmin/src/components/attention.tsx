import { Link } from "@tanstack/react-router";
import type { PlatformInsights } from "@bs/contracts";
import { count } from "../lib/format.ts";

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

/** The list of things a person has to deal with. Each line goes to the place where it is fixed. */
export function AttentionList({ items, only }: { items: Item[]; only?: readonly Kind[] }) {
  const shown = items.filter((i) => i.count > 0 && (!only || only.includes(i.kind)));
  if (shown.length === 0) return <p className="text-sm text-muted-foreground">Nothing needs attention.</p>;
  return (
    <div className="@container">
    <ul className="grid gap-x-8 text-sm @3xl:grid-cols-2">
      {shown.map((i) => {
        const k = KINDS[i.kind];
        return (
          <li key={i.kind} className="grid content-start gap-1 border-t border-border-soft py-2.5">
            <Link to={k.to as never} search={(k.search ?? {}) as never} className="inline-flex min-h-6 items-center gap-1 justify-self-start font-medium text-foreground hover:underline">
              <span className="tabular-nums">{count(i.count)}</span> {k.label(i.count)}
            </Link>
            {i.stores.length > 0 ? (
              <span className="flex flex-wrap gap-x-3 text-muted-foreground">
                {i.stores.map((s, n) => (
                  <span key={`${s.tenantId}-${n}`} className="py-0.5">
                    <Link to={"/stores/$id" as never} params={{ id: s.tenantId } as never} search={(k.tab ? { tab: k.tab } : {}) as never} className="text-primary hover:underline">
                      {s.name}
                    </Link>
                    {s.detail ? ` (${s.detail})` : null}
                  </span>
                ))}
                {i.count > i.stores.length ? <span className="inline-flex min-h-6 items-center">and {count(i.count - i.stores.length)} more</span> : null}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
    </div>
  );
}
