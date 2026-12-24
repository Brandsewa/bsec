import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { SearchX } from "lucide-react";
import { EmptyState, PageBreadcrumbs, PageContainer, PageHeader, ScrollTabs, StatusBadge, buttonVariants } from "@bs/ui";
import type { PlatformBillingSettingsView } from "@bs/contracts";
import { ListView, sortKeys } from "../../components/list-view.tsx";
import { PageState } from "../../components/page-state.tsx";
import { client } from "../../lib/orpc.ts";
import { fmtDateTime, words } from "../../lib/format.ts";
import { useTab } from "../../lib/url-intents.ts";
import { useHasRole } from "../../lib/user-context.tsx";
import { CashfreeKeysCard, CashfreePlansCard, GATEWAY_NAME, KeysCard, PayPalKeysCard, PayPalPlansCard, PlansCard, WebhookUrlCard } from "../integrations/billing/cards.tsx";

type Gateway = keyof typeof GATEWAY_NAME;
const BLURB = {
  razorpay: "Charges stores in India in rupees, and stores outside India in dollars by card.",
  cashfree: "Charges stores in India in rupees, with UPI AutoPay and cards.",
  paypal: "Charges stores outside India in dollars.",
} as const;

/** Where platform billing uses this gateway now, in words; empty when nowhere. */
function gatewayUses(d: PlatformBillingSettingsView, g: Gateway): string[] {
  const other = d.internationalProvider === "razorpay" ? "paypal" : "razorpay";
  const abroad = g !== "cashfree" && (g !== "paypal" || d.paypalEnabled);
  return [
    ...(g === "paypal" ? [] : d.provider === g ? ["First in India"] : d.nationalBackupEnabled ? ["Backup in India"] : []),
    ...(!abroad ? [] : d.internationalProvider === g ? ["First outside India"] : d.internationalBackupEnabled && other === g ? ["Backup outside India"] : []),
  ];
}

type Delivery = Awaited<ReturnType<typeof client.lists.billingWebhooks>>["rows"][number];
const result = (d: Delivery) =>
  !d.signatureValid ? (
    <StatusBadge tone="destructive" label={`Refused${d.attempts > 1 ? `, ${d.attempts} times` : ""}`} className="normal-case" />
  ) : (
    <StatusBadge tone={d.status === "processed" ? "success" : "warning"} label={words(d.status)} className="normal-case" />
  );
/** Cashfree's dashboard sends a message of type WEBHOOK when somebody presses its Test button. */
const eventName = (d: Delivery) => (d.eventType === "WEBHOOK" ? "Test message" : `${words(d.eventType)}${d.detail ? `: ${words(d.detail).toLowerCase()}` : ""}`);
const why = (d: Delivery) => (!d.signatureValid ? "Its signature does not match the webhook secret saved here." : d.error);

/** Every message the gateway sent us, newest first. */
function Deliveries({ gateway }: { gateway: Gateway }) {
  return (
    <ListView<Delivery>
      key={gateway}
      id={`webhooks-${gateway}`}
      noun="delivery"
      nouns="deliveries"
      load={(input) => client.lists.billingWebhooks({ ...input, gateway })}
      getRowId={(d) => d.id}
      searchPlaceholder="Event or error"
      filters={[
        { key: "result", label: "Result", options: [["processed", "Processed"], ["refused", "Refused"], ["other", "Not processed"]] },
        { kind: "date", label: "Received" },
      ]}
      sorts={[
        ["when_desc", "Newest first"],
        ["when_asc", "Oldest first"],
        ["event_asc", "Event A to Z"],
        ["event_desc", "Event Z to A"],
      ]}
      empty={{ title: "Nothing received yet", description: `If a payment was made, check that the webhook address under Settings is registered at ${GATEWAY_NAME[gateway]}.` }}
      columns={[
        { id: "event", header: "Event", sort: sortKeys("event"), cell: (d) => (
            <div>
              <div className="font-medium text-foreground">{eventName(d)}</div>
              <div className="text-xs text-muted-foreground">{d.eventType}</div>
            </div>
          ) },
        { id: "result", header: "Result", cell: result },
        { id: "note", header: "Note", cell: (d) => <span className="block max-w-md whitespace-normal text-muted-foreground">{why(d) ?? "–"}</span> },
        { id: "when", header: "Received", sort: sortKeys("when"), cell: (d) => fmtDateTime(d.updatedAt) },
      ]}
      card={(d) => ({ title: eventName(d), badge: result(d), lines: [d.eventType, why(d), fmtDateTime(d.updatedAt)] })}
    />
  );
}

/** One gateway of platform billing: its keys, its plans and the messages it sent us. */
export function GatewaySettings() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useTab(["deliveries", "plans", "settings"]);
  const canEdit = useHasRole("platform_owner");
  const { gateway: raw } = useParams({ strict: false }) as { gateway?: string };
  const gateway = raw === "razorpay" || raw === "cashfree" || raw === "paypal" ? raw : null;
  const query = useQuery({ queryKey: ["platform", "integrations", "billing"], queryFn: () => client.integrations.billingSettings() });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["platform", "integrations", "billing"] });

  if (!gateway) {
    return (
      <PageContainer>
        <EmptyState
          icon={SearchX}
          title="Unknown gateway"
          description="Choose Razorpay, Cashfree or PayPal in Billing settings."
          action={
            <Link to={"/billing/settings" as never} search={{ tab: "gateways" } as never} className={buttonVariants({ size: "sm", variant: "outline" })}>
              Back to billing settings
            </Link>
          }
        />
      </PageContainer>
    );
  }
  return (
    <PageState query={query} what="the gateway settings">
      {(data) => {
        const uses = gatewayUses(data, gateway);
        const active = uses.length > 0;
        const url = gateway === "paypal" ? data.paypalWebhookUrl : gateway === "cashfree" ? data.cashfreeWebhookUrl : data.webhookUrl;
        const keys = (mode: "test" | "live") => {
          const inUse = active && data.mode === mode;
          if (gateway === "razorpay") return <KeysCard key={mode} mode={mode} view={data[mode]} active={inUse} canEdit={canEdit} onSaved={refresh} />;
          if (gateway === "cashfree") return <CashfreeKeysCard key={mode} mode={mode} view={data.cashfree[mode]} active={inUse} canEdit={canEdit} onSaved={refresh} />;
          return <PayPalKeysCard key={mode} mode={mode} view={data.paypal[mode]} active={inUse} canEdit={canEdit} onSaved={refresh} />;
        };
        return (
          <PageContainer size="full">
            <PageBreadcrumbs items={[{ label: "Billing settings", href: "/billing/settings?tab=gateways" }, { label: GATEWAY_NAME[gateway] }]} />
            <PageHeader
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {GATEWAY_NAME[gateway]}
                  {active ? uses.map((u) => <StatusBadge key={u} tone="success" label={u} className="normal-case" />) : <StatusBadge tone="neutral" label="Not in use" className="normal-case" />}
                </span>
              }
              description={BLURB[gateway]}
            />
            <ScrollTabs
              value={tab}
              onChange={(v) => setTab(v as typeof tab)}
              tabs={[
                { id: "deliveries", label: "Webhook deliveries" },
                { id: "plans", label: "Plans" },
                { id: "settings", label: "Settings" },
              ]}
            />
            {tab === "deliveries" ? <Deliveries gateway={gateway} /> : null}
            {tab === "plans" ? gateway === "razorpay" ? <PlansCard canEdit={canEdit} /> : gateway === "cashfree" ? <CashfreePlansCard /> : <PayPalPlansCard /> : null}
            {tab === "settings" ? (
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                {keys("test")}
                {keys("live")}
                <WebhookUrlCard gateway={gateway} url={url} />
              </div>
            ) : null}
          </PageContainer>
        );
      }}
    </PageState>
  );
}
