import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ConfirmDialog, CopyableId, PageContainer, PageHeader, StatusBadge, Switch, toast } from "@bs/ui";
import type { PlatformPaymentProviderView } from "@bs/contracts";
import { PageState } from "../../components/page-state.tsx";
import { Drawer, Facts, StaticTable } from "../../components/parts.tsx";
import { SettingRow } from "../../components/setting-row.tsx";
import { client } from "../../lib/orpc.ts";
import { messageOf } from "../../lib/errors.ts";
import { count } from "../../lib/format.ts";
import { useHasRole } from "../../lib/user-context.tsx";

type Provider = PlatformPaymentProviderView;

const BLURB: Record<Provider["provider"], string> = {
  razorpay: "India: UPI, cards, netbanking and wallets",
  cashfree: "India: UPI, cards, netbanking and wallets",
  stripe: "International cards, paid on Stripe's page",
  paypal: "International, paid on PayPal's page",
};
const badge = (p: Provider) => <StatusBadge tone={p.enabled ? "success" : "neutral"} label={p.enabled ? "On" : "Off"} />;

/** Which payment gateways stores may connect for their own customers. */
export function PaymentsIntegrations() {
  const queryClient = useQueryClient();
  const canEdit = useHasRole("platform_admin");
  const [openId, setOpenId] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ p: Provider; field: "enabled" | "liveModeAllowed"; value: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const query = useQuery({ queryKey: ["platform", "integrations", "payment-providers"], queryFn: () => client.integrations.paymentProviders() });

  async function apply() {
    if (!ask) return;
    setBusy(true);
    try {
      await client.integrations.updatePaymentProvider({ provider: ask.p.provider, [ask.field]: ask.value });
      toast.success(`${ask.p.displayName} updated`);
      setAsk(null);
      await queryClient.invalidateQueries({ queryKey: ["platform", "integrations"] });
    } catch (err) {
      toast.error(messageOf(err, "Could not change the gateway"));
    } finally {
      setBusy(false);
    }
  }
  const text = !ask
    ? { title: "", description: "", confirm: "Confirm" }
    : ask.field === "enabled"
      ? ask.value
        ? { title: `Turn on ${ask.p.displayName}?`, description: "Stores can connect their own account and take payments with it.", confirm: "Turn on" }
        : { title: `Turn off ${ask.p.displayName}?`, description: "Stores can no longer connect it, and shoppers no longer see it. Payments in progress and refunds keep working. Live mode is switched off too.", confirm: "Turn off" }
      : ask.value
        ? { title: `Allow live ${ask.p.displayName} keys?`, description: "Stores can save live keys and take real money.", confirm: "Allow live keys" }
        : { title: `Stop live ${ask.p.displayName} keys?`, description: "Stores can only use test keys for this gateway.", confirm: "Stop live keys" };

  return (
    <PageState query={query} what="the payment gateways">
      {(list) => {
        const open = list.find((p) => p.provider === openId);
        return (
          <PageContainer size="full">
            <PageHeader title="Store payment gateways" description="Gateways a store can connect to take payments from its own customers. How stores pay us is under Accounts & billing." />
            <StaticTable
              rows={list}
              getRowId={(p) => p.provider}
              onOpen={(p) => setOpenId(p.provider)}
              empty={{ title: "No gateways" }}
              columns={[
                {
                  id: "name",
                  header: "Gateway",
                  cell: (p) => (
                    <div>
                      <div className="font-medium text-foreground">{p.displayName}</div>
                      <div className="text-xs text-muted-foreground">{BLURB[p.provider]}</div>
                    </div>
                  ),
                },
                { id: "on", header: "Status", cell: badge },
                { id: "live", header: "Live keys", cell: (p) => (p.liveModeAllowed ? "Allowed" : "Test only") },
                { id: "connected", header: "Stores connected", cell: (p) => count(p.connectedStores) },
                { id: "active", header: "Stores using it", cell: (p) => count(p.activeStores) },
              ]}
              card={(p) => ({ title: p.displayName, badge: badge(p), lines: [BLURB[p.provider], `${count(p.connectedStores)} connected, ${count(p.activeStores)} using it`] })}
            />
            {open ? (
              <Drawer title={open.displayName} description={BLURB[open.provider]} badge={badge(open)} onClose={() => setOpenId(null)}>
                <div>
                  <SettingRow title="Stores can use it" hint="They connect their own account in their dashboard.">
                    <Switch aria-label={`Stores can use ${open.displayName}`} checked={open.enabled} disabled={!canEdit} onCheckedChange={(v) => setAsk({ p: open, field: "enabled", value: Boolean(v) })} />
                  </SettingRow>
                  <SettingRow title="Allow live keys" hint="Until this is on, stores can only save test keys.">
                    <Switch aria-label={`Allow live ${open.displayName} keys`} checked={open.liveModeAllowed} disabled={!canEdit || !open.enabled} onCheckedChange={(v) => setAsk({ p: open, field: "liveModeAllowed", value: Boolean(v) })} />
                  </SettingRow>
                </div>
                <Facts
                  rows={[
                    ["Stores connected", count(open.connectedStores)],
                    ["Stores using it", count(open.activeStores)],
                  ]}
                />
                <div className="grid gap-1">
                  <h3 className="font-semibold text-foreground">Webhook address</h3>
                  <p className="text-muted-foreground">Each store finds its own address in its dashboard, under Settings, Payments. It looks like this:</p>
                  <CopyableId value={`https://<store-domain>/api/webhooks/${open.provider}?tenantId=<store-id>`} />
                </div>
              </Drawer>
            ) : null}
            <ConfirmDialog open={ask !== null} onOpenChange={(o) => !o && setAsk(null)} title={text.title} description={text.description} confirmLabel={text.confirm} destructive={ask?.value === false || ask?.field === "liveModeAllowed"} pending={busy} onConfirm={() => void apply()} />
          </PageContainer>
        );
      }}
    </PageState>
  );
}
