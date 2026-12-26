import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { Mail } from "lucide-react";
import { Button, CopyableId, DetailPageSkeleton, MetricCard, PageBreadcrumbs, PageContainer, PageHeader, ScrollTabs, StatusBadge, buttonVariants } from "@bs/ui";
import { formatStoreId, type PlatformTenantDetail } from "@bs/contracts";
import { PageState } from "../../components/page-state.tsx";
import { Facts, Panel, StaticTable } from "../../components/parts.tsx";
import { client } from "../../lib/orpc.ts";
import { count, fmtDate, fmtDateTime, fmtDaysFromNow, money } from "../../lib/format.ts";
import { StateBadge, gatewayName, intervalName, stateLabel } from "../../lib/labels.tsx";
import { useTab } from "../../lib/url-intents.ts";
import { useHasRole } from "../../lib/user-context.tsx";
import { AuditList } from "../AuditLog.tsx";
import { DomainsList } from "../Domains.tsx";
import { TenantPromotions } from "../TenantPromotions.tsx";
import { InvoicesList } from "../billing/Invoices.tsx";
import { ClosureNotice, DeletionNotice, StoreActions, type StoreDialog } from "./StoreActions.tsx";
import { StoreControlsTab } from "./StoreControlsTab.tsx";
import { StoreNotes } from "./StoreNotes.tsx";

const TABS = ["overview", "billing", "domains", "people", "apps", "activity", "notes"] as const;
type Tab = (typeof TABS)[number];
/** Tab names used in links before the page was rearranged. */
const OLD_TABS: Partial<Record<string, Tab>> = { members: "people", usage: "overview", health: "activity", audit: "activity" };

export function StoreDetail() {
  const { id } = useParams({ strict: false }) as { id: string };
  const query = useQuery({ queryKey: ["platform", "tenants", id, "detail"], queryFn: () => client.tenants.getDetail({ id }), retry: 1 });
  return (
    <PageState
      query={query}
      what="this store"
      missing={{
        title: "Store not found",
        action: (
          <Link to={"/stores" as never} className={buttonVariants({ size: "sm", variant: "outline" })}>
            Back to stores
          </Link>
        ),
      }}
      skeleton={
        <PageContainer>
          <DetailPageSkeleton />
        </PageContainer>
      }
    >
      {(detail) => <StorePage detail={detail} />}
    </PageState>
  );
}

function StorePage({ detail }: { detail: PlatformTenantDetail }) {
  const store = detail.overview;
  const queryClient = useQueryClient();
  const [tab, setTab] = useTab(TABS, OLD_TABS);
  const [dialog, setDialog] = useState<StoreDialog>(null);
  const changed = () => void queryClient.invalidateQueries({ queryKey: ["platform"] });
  const host = detail.domains.find((d) => d.isPrimary)?.hostname ?? detail.domains[0]?.hostname ?? `${store.slug}.bcom.si`;
  const number = formatStoreId(store.storeNumber);

  return (
    <PageContainer size="full">
      <PageBreadcrumbs items={[{ label: "Stores", href: "/stores" }, { label: store.name }]} />
      <PageHeader
        title={store.name}
        description={host}
        meta={
          <>
            <StateBadge kind="store" value={store.status} />
            {number ? <CopyableId value={number} /> : null}
          </>
        }
        aside={<StoreActions detail={detail} siteUrl={`https://${host}`} dialog={dialog} setDialog={setDialog} onChanged={changed} />}
      />
      <ClosureNotice detail={detail} setDialog={setDialog} />
      <DeletionNotice detail={detail} setDialog={setDialog} onChanged={changed} />
      <ScrollTabs
        value={tab}
        onChange={(v) => setTab(v as Tab)}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "billing", label: "Billing" },
          { id: "domains", label: "Domains", count: detail.domains.length },
          { id: "people", label: "People", count: detail.members.length },
          { id: "apps", label: "Limits & features" },
          { id: "activity", label: "Activity" },
          { id: "notes", label: "Notes", count: detail.notes.length },
        ]}
      />
      {tab === "overview" ? <OverviewTab detail={detail} openTab={setTab} openDialog={setDialog} /> : null}
      {tab === "billing" ? <BillingTab detail={detail} openDialog={setDialog} /> : null}
      {tab === "domains" ? <DomainsList tenantId={store.id} /> : null}
      {tab === "people" ? <PeopleTab detail={detail} openDialog={setDialog} /> : null}
      {tab === "apps" ? <StoreControlsTab id={store.id} name={store.name} /> : null}
      {tab === "activity" ? <ActivityTab detail={detail} /> : null}
      {tab === "notes" ? <StoreNotes storeId={store.id} notes={detail.notes} onChanged={changed} /> : null}
    </PageContainer>
  );
}

interface Issue {
  text: string;
  action: { label: string; run: () => void } | null;
}

/** What needs a person, with the one thing to do about it. */
function issuesOf(detail: PlatformTenantDetail, isAdmin: boolean, openTab: (t: Tab) => void, openDialog: (d: StoreDialog) => void): Issue[] {
  const { overview: store, billing, domains, health } = detail;
  const out: Issue[] = [];
  const admin = (label: string, d: StoreDialog) => (isAdmin ? { label, run: () => openDialog(d) } : null);
  if (store.status === "suspended") out.push({ text: `Suspended${store.suspendedReason ? `: ${store.suspendedReason}` : ""}`, action: admin("Restore store", "restore") });
  if (billing.subscription?.paymentRequired) out.push({ text: "Waiting for its first payment. The owner cannot use the store yet.", action: admin("Activate store", "activate") });
  if (store.billing === "past_due") out.push({ text: `Payment is past due${billing.subscription?.pastDueSince ? ` since ${fmtDate(billing.subscription.pastDueSince)}` : ""}.`, action: { label: "Open billing", run: () => openTab("billing") } });
  if (store.billing === "trial" && store.trialEndsAt) {
    const days = (new Date(store.trialEndsAt).getTime() - Date.now()) / 86_400_000;
    if (days < 7) out.push({ text: days < 0 ? `The trial ended on ${fmtDate(store.trialEndsAt)}.` : `The trial ends ${fmtDaysFromNow(store.trialEndsAt)}.`, action: admin("Extend trial", "trial") });
  }
  const broken = domains.filter((d) => d.status === "failed" || d.status === "degraded");
  if (broken.length > 0) out.push({ text: `${broken.map((d) => d.hostname).join(", ")} ${broken.length === 1 ? "is" : "are"} not working.`, action: { label: "Open domains", run: () => openTab("domains") } });
  if (health.failedWebhooksCount > 0) out.push({ text: `${count(health.failedWebhooksCount)} messages from payment or courier services failed.`, action: { label: "Open activity", run: () => openTab("activity") } });
  return out;
}

function OverviewTab({ detail, openTab, openDialog }: { detail: PlatformTenantDetail; openTab: (t: Tab) => void; openDialog: (d: StoreDialog) => void }) {
  const isAdmin = useHasRole("platform_admin");
  const { overview: store, usage, notes } = detail;
  const issues = store.status === "deleted" ? [] : issuesOf(detail, isAdmin, openTab, openDialog);
  const pinned = notes.filter((n) => n.pinned);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
      <div className="grid grid-cols-1 content-start gap-4">
        {issues.length > 0 ? (
          <Panel title="Needs attention">
            <ul className="divide-y divide-border-soft text-sm">
              {issues.map((i) => (
                <li key={i.text} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                  <span className="min-w-0 flex-1 basis-56 text-foreground">{i.text}</span>
                  {i.action ? (
                    <Button size="sm" variant="outline" className="bg-card" onClick={i.action.run}>
                      {i.action.label}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <MetricCard label="Orders, last 30 days" value={count(usage.ordersLast30)} description={usage.lastOrderAt ? `Last order ${fmtDate(usage.lastOrderAt)}` : "No orders yet"} />
          <MetricCard label="All orders" value={count(usage.ordersCount)} description={usage.salesByCurrency.length ? `Sales: ${usage.salesByCurrency.map((s) => money(s.total, s.currency)).join(", ")}` : "No sales yet"} />
          <MetricCard label="Products" value={count(usage.productsCount)} description="Active in the catalogue" />
        </div>
        {pinned.length > 0 ? (
          <Panel
            title="Pinned notes"
            action={
              <Button size="sm" variant="ghost" onClick={() => openTab("notes")}>
                All notes
              </Button>
            }
          >
            <ul className="grid gap-3 text-sm">
              {pinned.map((n) => (
                <li key={n.id}>
                  <p className="break-words whitespace-pre-wrap text-foreground">{n.body}</p>
                  <p className="text-xs text-muted-foreground">
                    {n.authorName || n.authorEmail || "Staff"}, {fmtDate(n.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
      </div>
      <div className="grid grid-cols-1 content-start gap-4">
        <Panel
          title="Plan"
          action={
            <Button size="sm" variant="ghost" onClick={() => openTab("billing")}>
              Open billing
            </Button>
          }
        >
          <PlanFacts detail={detail} />
        </Panel>
        <Panel title="Store">
          <Facts
            rows={[
              ["Owner", store.owner ? <OwnerLink key="o" owner={store.owner} /> : "No owner"],
              ["Free address", `${store.slug}.bcom.si`],
              ["Country", store.country],
              ["Currency", store.currency],
              ["Created", fmtDate(store.createdAt)],
              ["Archived", store.archivedAt ? fmtDate(store.archivedAt) : null],
            ]}
          />
        </Panel>
      </div>
    </div>
  );
}

function OwnerLink({ owner }: { owner: { email: string; name?: string | null | undefined } }) {
  return (
    <a href={`mailto:${owner.email}`} className="inline-flex min-h-6 items-center gap-1.5 text-primary hover:underline">
      <Mail className="size-3.5 shrink-0" aria-hidden />
      <span className="break-all">{owner.name ? `${owner.name} (${owner.email})` : owner.email}</span>
    </a>
  );
}

function PlanFacts({ detail }: { detail: PlatformTenantDetail }) {
  const { overview: store, billing } = detail;
  const sub = billing.subscription;
  const ends = store.billing === "trial" ? (["Trial ends", store.trialEndsAt] as const) : store.billing === "paid" ? ([sub?.cancelAt ? "Ends" : "Next charge", sub?.cancelAt ?? sub?.currentPeriodEnd] as const) : null;
  return (
    <Facts
      rows={[
        ["Plan", store.planName ?? "No plan"],
        ["State", <StateBadge key="b" kind="billing" value={store.billing} />],
        sub && store.billing !== "free" && (["Price", `${money(sub.amount, sub.currency)} ${intervalName(sub.interval).toLowerCase()}`] as const),
        ends && ends[1] ? ([ends[0], `${fmtDate(ends[1])} (${fmtDaysFromNow(ends[1])})`] as const) : null,
        ["Automatic payment", sub?.gateway ? `${gatewayName(sub.gateway)}${sub.paymentApproved ? "" : ", not approved yet"}` : "Not set up"],
        ["Size", store.tier],
      ]}
    />
  );
}

function BillingTab({ detail, openDialog }: { detail: PlatformTenantDetail; openDialog: (d: StoreDialog) => void }) {
  const isAdmin = useHasRole("platform_admin");
  const { overview: store } = detail;
  const open = !["archived", "deletion_requested", "deleted"].includes(store.status);
  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel
          title="Subscription"
          action={
            isAdmin && open ? (
              <Button size="sm" variant="outline" className="bg-card" onClick={() => openDialog("plan")}>
                Change plan
              </Button>
            ) : undefined
          }
        >
          <PlanFacts detail={detail} />
        </Panel>
        <TenantPromotions tenantId={store.id} planCode={store.planCode ?? ""} />
      </div>
      <section className="grid grid-cols-1 gap-2">
        <h2 className="text-sm font-semibold text-foreground">Invoices</h2>
        <InvoicesList tenantId={store.id} />
      </section>
    </div>
  );
}

function PeopleTab({ detail, openDialog }: { detail: PlatformTenantDetail; openDialog: (d: StoreDialog) => void }) {
  const isAdmin = useHasRole("platform_admin");
  const role = (r: string) => <StatusBadge tone={r === "owner" ? "brand" : "neutral"} label={r} />;
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">People who can sign in to this store's dashboard.</p>
        {isAdmin && !detail.deletion && detail.overview.status !== "deleted" ? (
          <Button size="sm" variant="outline" className="bg-card" onClick={() => openDialog("transfer")}>
            Transfer ownership
          </Button>
        ) : null}
      </div>
      <StaticTable
        rows={detail.members}
        getRowId={(m) => m.id}
        empty={{ title: "Nobody has access", description: "The owner may not have accepted the invitation yet." }}
        columns={[
          { id: "name", header: "Name", cell: (m) => <span className="font-medium text-foreground">{m.name || "–"}</span> },
          { id: "email", header: "Email", cell: (m) => <a className="inline-flex min-h-6 items-center break-all text-primary hover:underline" href={`mailto:${m.email}`}>{m.email}</a> },
          { id: "role", header: "Role", cell: (m) => role(m.role) },
          { id: "status", header: "Status", cell: (m) => stateLabel("store", m.status) },
          { id: "joined", header: "Joined", cell: (m) => fmtDate(m.createdAt) },
        ]}
        card={(m) => ({ title: m.name || m.email, badge: role(m.role), lines: [m.name ? m.email : null, `Joined ${fmtDate(m.createdAt)}`] })}
      />
    </div>
  );
}

function ActivityTab({ detail }: { detail: PlatformTenantDetail }) {
  const { health } = detail;
  return (
    <div className="grid grid-cols-1 gap-6">
      {health.failedWebhooksCount > 0 ? (
        <section className="grid grid-cols-1 gap-2">
          <h2 className="text-sm font-semibold text-foreground">Failed messages from payment and courier services ({count(health.failedWebhooksCount)})</h2>
          <StaticTable
            rows={health.recentErrors}
            getRowId={(w) => w.id}
            empty={{ title: "None" }}
            columns={[
              { id: "from", header: "From", cell: (w) => <span className="font-medium text-foreground">{gatewayName(w.provider)}</span> },
              { id: "error", header: "What went wrong", cell: (w) => <span className="line-clamp-2 max-w-lg break-words">{w.error || "No reason was recorded"}</span> },
              { id: "received", header: "Received", cell: (w) => fmtDateTime(w.receivedAt) },
            ]}
            card={(w) => ({ title: gatewayName(w.provider), lines: [w.error || "No reason was recorded", fmtDateTime(w.receivedAt)] })}
          />
          <Link to="/system" className="text-sm font-medium text-primary hover:underline">
            Run failed messages again in Health & queues
          </Link>
        </section>
      ) : null}
      <section className="grid grid-cols-1 gap-2">
        <h2 className="text-sm font-semibold text-foreground">What staff did</h2>
        <AuditList tenantId={detail.overview.id} />
      </section>
    </div>
  );
}
