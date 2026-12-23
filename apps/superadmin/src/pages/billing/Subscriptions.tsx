import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { FileText, Receipt, Store } from "lucide-react";
import { Button, Checkbox, ConfirmDialog, Label, PageContainer, PageHeader, ScrollTabs, StatusBadge, Textarea, toast } from "@bs/ui";
import { ListView, sortKeys, type ListFilter } from "../../components/list-view.tsx";
import { LoadError } from "../../components/page-state.tsx";
import { StaticTable } from "../../components/parts.tsx";
import { RowMenu } from "../../components/row-menu.tsx";
import { StoreCell } from "../../components/store-cell.tsx";
import { client } from "../../lib/orpc.ts";
import { messageOf } from "../../lib/errors.ts";
import { fmtDate, money } from "../../lib/format.ts";
import { StateBadge, gatewayName, intervalName, stateLabel, stateOptions } from "../../lib/labels.tsx";
import { useParam } from "../../lib/url-intents.ts";
import { useHasRole } from "../../lib/user-context.tsx";
import { planText, usePlanOptions } from "../stores/StoresList.tsx";

type Row = Awaited<ReturnType<typeof client.lists.subscriptions>>["rows"][number];
type Request = Awaited<ReturnType<typeof client.plans.listRequests>>[number];

const TABS = [
  { id: "all", label: "All" },
  { id: "trial", label: "Trial" },
  { id: "paid", label: "Paid" },
  { id: "past_due", label: "Past due" },
  { id: "free", label: "Free" },
] as const;
const SORTS = [
  ["renews_asc", "Next date soonest"],
  ["renews_desc", "Next date latest"],
  ["store_asc", "Store A to Z"],
  ["store_desc", "Store Z to A"],
  ["amount_desc", "Highest amount"],
  ["amount_asc", "Lowest amount"],
  ["plan_asc", "Plan A to Z"],
  ["plan_desc", "Plan Z to A"],
  ["state_asc", "State A to Z"],
  ["state_desc", "State Z to A"],
] as const;

const GATEWAYS: [string, string][] = [["razorpay", "Razorpay"], ["cashfree", "Cashfree"], ["paypal", "PayPal"], ["none", "None"]];

/** What happens on the next date, which depends on the billing state. */
const nextLabel = (r: Row) => (r.cancelAt ? "Ends" : r.billing === "trial" ? "Trial ends" : r.billing === "paid" ? "Next charge" : r.billing === "past_due" ? "Was due" : "Ends");
const nextDate = (r: Row) => (r.billing === "free" || r.billing === "none" ? null : (r.cancelAt ?? r.periodEnd));
const amount = (r: Row) => (r.amount === null ? "–" : `${money(r.amount, r.currency)}${r.interval ? ` ${intervalName(r.interval).toLowerCase()}` : ""}`);
const payment = (r: Row) => (r.gateway ? `${gatewayName(r.gateway)}${r.paymentApproved ? "" : ", not approved yet"}` : "Not set up");

export function Subscriptions() {
  const requests = useQuery({ queryKey: ["platform", "plan-requests"], queryFn: () => client.plans.listRequests() });
  const onRequests = useParam("tab") === "requests";
  const navigate = useNavigate();
  const plans = usePlanOptions();
  const waiting = (requests.data ?? []).filter((r) => r.status === "open").length;
  const go = (r: Row, tab?: string) => void navigate({ to: "/stores/$id" as never, params: { id: r.tenantId } as never, ...(tab ? { search: { tab } as never } : {}) } as never);
  const requestTab = { id: "requests", label: "Plan requests", count: waiting };

  const filters: ListFilter[] = [
    { key: "billing", label: "State", options: stateOptions("billing", ["paid", "trial", "past_due", "free", "test", "cancelled", "none"]) },
    { key: "plan", label: "Plan", options: plans, open: true },
    { key: "gateway", label: "Gateway", options: GATEWAYS },
    { key: "currency", label: "Currency", options: [["INR", "INR"], ["USD", "USD"]] },
    { kind: "date", label: "Next date" },
  ];

  return (
    <PageContainer size="full">
      <PageHeader title="Subscriptions" description="What every store pays, how, and when the next charge is due." />
      {onRequests ? (
        <div className="grid grid-cols-1 gap-3">
          <ScrollTabs value="requests" onChange={(v) => void navigate({ to: ".", search: (v === "all" ? {} : { tab: v }) as never, replace: true })} tabs={[...TABS, requestTab]} />
          {requests.error && !requests.data ? <LoadError error={requests.error} what="the plan requests" onRetry={() => void requests.refetch()} /> : requests.data ? <PlanRequests rows={requests.data} plans={plans} /> : null}
        </div>
      ) : (
        <ListView<Row>
          id="subscriptions"
          noun="subscription"
          load={(input) => client.lists.subscriptions(input)}
          getRowId={(r) => r.tenantId}
          tabs={[...TABS, requestTab]}
          filters={filters}
          sorts={SORTS}
          searchPlaceholder="Store or owner"
          onOpen={(r) => go(r, "billing")}
          empty={{ title: "No subscriptions yet", description: "A store gets one when it is created." }}
          columns={[
            { id: "store", header: "Store", sort: sortKeys("store"), cell: (r) => <StoreCell id={r.tenantId} name={r.storeName} tab="billing" /> },
            { id: "plan", header: "Plan", sort: sortKeys("plan"), cell: planText },
            {
              id: "state",
              header: "State",
              sort: sortKeys("state"),
              cell: (r) => (
                <div className="grid justify-items-start gap-1">
                  <StateBadge kind="billing" value={r.billing} />
                  {r.promotion ? <span className="text-xs text-muted-foreground">{r.promotion}</span> : null}
                </div>
              ),
            },
            { id: "amount", header: "Amount", sort: sortKeys("amount"), cell: (r) => <span className="tabular-nums">{amount(r)}</span> },
            { id: "gateway", header: "Payment", optional: true, cell: payment },
            {
              id: "next",
              header: "Next date",
              sort: sortKeys("renews"),
              cell: (r) =>
                nextDate(r) ? (
                  <div>
                    <div className="whitespace-nowrap">{fmtDate(nextDate(r))}</div>
                    <div className="text-xs text-muted-foreground">{nextLabel(r)}</div>
                  </div>
                ) : (
                  "–"
                ),
            },
          ]}
          rowActions={(r) => (
            <RowMenu
              label={r.storeName}
              actions={[
                { label: "Open store", icon: Store, onSelect: () => go(r) },
                { label: "Store billing", icon: FileText, onSelect: () => go(r, "billing") },
                { label: "Invoices", icon: Receipt, onSelect: () => void navigate({ to: "/billing/invoices" as never, search: { q: r.storeName } as never } as never) },
              ]}
            />
          )}
          card={(r) => ({ title: r.storeName, badge: <StateBadge kind="billing" value={r.billing} />, lines: [`${planText(r)} · ${amount(r)}`, payment(r), nextDate(r) ? `${nextLabel(r)} ${fmtDate(nextDate(r))}` : null] })}
          exportAs={{
            name: "subscriptions",
            header: ["Store", "Plan", "Billed", "State", "Currency", "Amount", "Per month", "Gateway", "Payment approved", "Next date", "Promotion"],
            row: (r) => [r.storeName, r.planName, intervalName(r.interval), stateLabel("billing", r.billing), r.currency, r.amount === null ? "" : r.amount / 100, r.monthlyAmount / 100, gatewayName(r.gateway), r.paymentApproved ? "Yes" : "No", fmtDate(nextDate(r), ""), r.promotion],
          }}
        />
      )}
    </PageContainer>
  );
}

const REQUEST_STATE: Record<string, readonly [string, "warning" | "success" | "neutral"]> = { open: ["Waiting", "warning"], approved: ["Approved", "success"], declined: ["Declined", "neutral"], cancelled: ["Withdrawn", "neutral"] };

/** Requests merchants made from their Plan and billing page. */
function PlanRequests({ rows, plans }: { rows: Request[]; plans: [string, string][] }) {
  const isAdmin = useHasRole("platform_admin");
  const queryClient = useQueryClient();
  const [deciding, setDeciding] = useState<{ request: Request; approve: boolean } | null>(null);
  const [note, setNote] = useState("");
  const [apply, setApply] = useState(true);
  const [busy, setBusy] = useState(false);
  const name = (code: string | null | undefined) => plans.find(([c]) => c === code)?.[1] ?? code ?? "No plan";
  const change = (r: Request) => `${name(r.fromPlanCode)} to ${r.toPlanName}, ${intervalName(r.interval).toLowerCase()}`;
  const start = (request: Request, approve: boolean) => {
    setNote("");
    setApply(true);
    setDeciding({ request, approve });
  };

  async function decide() {
    if (!deciding) return;
    setBusy(true);
    try {
      await client.plans.decideRequest({ id: deciding.request.id, decision: deciding.approve ? "approved" : "declined", ...(note.trim() ? { note: note.trim() } : {}), ...(deciding.approve ? { applyPlan: apply } : {}) });
      toast.success(deciding.approve ? "Approved. The store owner is told." : "Declined. The store owner is told.");
      setDeciding(null);
    } catch (err) {
      toast.error(messageOf(err, "Could not save the decision"));
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    }
  }

  return (
    <>
      <StaticTable
        rows={rows}
        getRowId={(r) => r.id}
        empty={{ title: "No plan requests", description: "When a store owner asks to change plan, it shows up here." }}
        columns={[
          { id: "store", header: "Store", cell: (r) => <StoreCell id={r.tenantId} name={r.tenantName} tab="billing" /> },
          { id: "change", header: "Change", cell: change },
          { id: "note", header: "Their note", cell: (r) => <span className="line-clamp-2 max-w-72 break-words">{r.note || "–"}</span> },
          { id: "status", header: "Status", cell: (r) => <StatusBadge tone={REQUEST_STATE[r.status]?.[1] ?? "neutral"} label={REQUEST_STATE[r.status]?.[0] ?? r.status} /> },
          { id: "date", header: "Asked", cell: (r) => fmtDate(r.createdAt) },
        ]}
        rowActions={(r) =>
          isAdmin && r.status === "open" ? (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="bg-card" onClick={() => start(r, false)}>
                Decline
              </Button>
              <Button size="sm" variant="outline" className="bg-card" onClick={() => start(r, true)}>
                Approve
              </Button>
            </div>
          ) : null
        }
        card={(r) => ({ title: r.tenantName ?? "Store", badge: <StatusBadge tone={REQUEST_STATE[r.status]?.[1] ?? "neutral"} label={REQUEST_STATE[r.status]?.[0] ?? r.status} />, lines: [change(r), r.note, `Asked ${fmtDate(r.createdAt)}`] })}
      />
      <ConfirmDialog
        open={deciding !== null}
        onOpenChange={(o) => !o && setDeciding(null)}
        title={deciding?.approve ? "Approve this plan change?" : "Decline this plan change?"}
        description={deciding ? `${deciding.request.tenantName ?? "The store"}: ${change(deciding.request)}.` : ""}
        confirmLabel={deciding?.approve ? "Approve" : "Decline"}
        pending={busy}
        onConfirm={() => void decide()}
      >
        <div className="grid gap-4">
          {deciding?.approve ? (
            <Label className="flex items-start gap-2 text-sm font-normal">
              <Checkbox className="mt-0.5" checked={apply} onCheckedChange={(c) => setApply(Boolean(c))} />
              <span>
                Change the plan now
                <span className="block text-xs text-muted-foreground">This changes the plan and its limits. It does not charge the store. A store that pays automatically has to change plan itself.</span>
              </span>
            </Label>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor="decision-note">Note to the store owner (optional)</Label>
            <Textarea id="decision-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
      </ConfirmDialog>
    </>
  );
}
