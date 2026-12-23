import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { SearchX } from "lucide-react";
import { EmptyState, PageBreadcrumbs, PageContainer, PageHeader, StatusBadge, buttonVariants } from "@bs/ui";
import { PageState } from "../../components/page-state.tsx";
import { client } from "../../lib/orpc.ts";
import { useHasRole } from "../../lib/user-context.tsx";
import { CashfreeKeysCard, CashfreePlansCard, GATEWAY_NAME, KeysCard, PayPalKeysCard, PayPalPlansCard, PlansCard, WebhookDeliveriesCard, WebhookUrlCard } from "../integrations/billing/cards.tsx";

const BLURB = {
  razorpay: "Charges stores in India in rupees, and stores outside India in dollars by card.",
  cashfree: "Charges stores in India in rupees, with UPI AutoPay and cards.",
  paypal: "Charges stores outside India in dollars.",
} as const;

/** One gateway of platform billing: its keys, its plans and the messages it sent us. */
export function GatewaySettings() {
  const queryClient = useQueryClient();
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
        const active = gateway === "paypal" ? data.paypalEnabled : data.provider === gateway;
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
            <PageHeader title={GATEWAY_NAME[gateway]} description={BLURB[gateway]} meta={<StatusBadge tone={active ? "success" : "neutral"} label={active ? "In use" : "Not in use"} className="normal-case" />} />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
              <div className="grid grid-cols-1 content-start gap-4">
                {gateway === "razorpay" ? <PlansCard canEdit={canEdit} /> : gateway === "cashfree" ? <CashfreePlansCard /> : <PayPalPlansCard />}
                <WebhookDeliveriesCard gateway={gateway} />
              </div>
              <div className="grid grid-cols-1 content-start gap-4">
                {keys("test")}
                {keys("live")}
                <WebhookUrlCard gateway={gateway} url={url} />
              </div>
            </div>
          </PageContainer>
        );
      }}
    </PageState>
  );
}
