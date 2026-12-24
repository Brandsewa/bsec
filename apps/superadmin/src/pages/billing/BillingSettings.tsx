import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Button, ConfirmDialog, Input, PageContainer, PageHeader, ScrollTabs, StatusBadge, Switch, toast } from "@bs/ui";
import type { PlatformBillingSettingsView } from "@bs/contracts";
import { PageState } from "../../components/page-state.tsx";
import { Panel } from "../../components/parts.tsx";
import { SettingRow } from "../../components/setting-row.tsx";
import { client } from "../../lib/orpc.ts";
import { messageOf } from "../../lib/errors.ts";
import { fmtDateTime } from "../../lib/format.ts";
import { useTab } from "../../lib/url-intents.ts";
import { useHasRole } from "../../lib/user-context.tsx";
import { BillingReset } from "../BillingReset.tsx";
import { BillingTest } from "../BillingTest.tsx";
import { GATEWAY_NAME, InvoiceDetailsCard, TrialCard } from "../integrations/billing/cards.tsx";

type Gateway = keyof typeof GATEWAY_NAME;
type Change = Parameters<typeof client.integrations.updateBillingSettings>[0];
interface Ask {
  title: string;
  description: string;
  confirm: string;
  destructive?: boolean;
  change: Change;
}

/** Whether the keys for the mode in use are saved, so the gateway can actually charge. */
function keysReady(data: PlatformBillingSettingsView, gateway: Gateway): boolean {
  const set = gateway === "razorpay" ? data[data.mode] : gateway === "cashfree" ? data.cashfree[data.mode] : data.paypal[data.mode];
  return Boolean(set.keyId && set.secretConfigured) || (gateway === "razorpay" && data.usingEnvFallback);
}
const KeyState = ({ ready }: { ready: boolean }) => <StatusBadge tone={ready ? "success" : "warning"} label={ready ? "Keys saved" : "Keys missing"} className="normal-case" />;
const Main = () => <StatusBadge tone="brand" label="Used first" className="normal-case" />;

/** How the platform charges stores for their plan. A store's own payment gateways are under Integrations. */
export function BillingSettings() {
  const isOwner = useHasRole("platform_owner");
  const queryClient = useQueryClient();
  const [tab, setTab] = useTab(["general", "gateways", "invoices", "tools"]);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const query = useQuery({ queryKey: ["platform", "integrations", "billing"], queryFn: () => client.integrations.billingSettings() });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["platform", "integrations", "billing"] });

  async function save(change: Change, done: string) {
    setBusy(true);
    try {
      await client.integrations.updateBillingSettings(change);
      toast.success(done);
      await refresh();
      return true;
    } catch (err) {
      toast.error(messageOf(err, "Could not save the setting"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageState query={query} what="the billing settings">
      {(data) => (
        <PageContainer size="full">
          <PageHeader
            title="Billing settings"
            description="How stores pay the platform for their plan. Payments a store takes from its own customers are under Integrations."
            meta={
              <>
                <StatusBadge tone={data.enabled ? "success" : "neutral"} label={data.enabled ? "Billing on" : "Billing off"} className="normal-case" />
                <StatusBadge tone={data.mode === "live" ? "destructive" : "neutral"} label={data.mode === "live" ? "Live, real money" : "Test mode"} className="normal-case" />
              </>
            }
          />
          <ScrollTabs
            value={tab}
            onChange={(v) => setTab(v as typeof tab)}
            tabs={[
              { id: "general", label: "General" },
              { id: "gateways", label: "Gateways" },
              { id: "invoices", label: "Tax & invoice details" },
              ...(isOwner ? [{ id: "tools", label: "Tools" }] : []),
            ]}
          />
          {isOwner ? null : <p className="text-sm text-muted-foreground">Only the platform owner can change these settings.</p>}

          {tab === "general" ? (
            <div className="grid grid-cols-1 content-start items-start gap-4 lg:grid-cols-2">
              <Panel title="Charging">
                <SettingRow title="Charge stores" hint="While this is off, no store can start a subscription or be charged by us.">
                  <Switch
                    aria-label="Charge stores"
                    checked={data.enabled}
                    disabled={!isOwner}
                    onCheckedChange={(on) =>
                      setAsk(
                        on
                          ? { title: "Turn billing on?", description: "Stores can subscribe and are charged with the keys of the mode in use.", confirm: "Turn on", change: { enabled: true } }
                          : { title: "Turn billing off?", description: "No new subscription or charge can start. Subscriptions that already run continue at the gateway.", confirm: "Turn off", destructive: true, change: { enabled: false } },
                      )
                    }
                  />
                </SettingRow>
                <SettingRow title="Live mode" hint="Uses the live keys of every gateway and charges real money.">
                  <Switch
                    aria-label="Live mode"
                    checked={data.mode === "live"}
                    disabled={!isOwner}
                    onCheckedChange={(on) =>
                      setAsk(
                        on
                          ? { title: "Switch to live mode?", description: "Stores are charged real money with the live keys. Make sure a full test has passed.", confirm: "Switch to live", destructive: true, change: { mode: "live" } }
                          : { title: "Switch to test mode?", description: "New subscriptions use the test keys, so no real money is taken.", confirm: "Switch to test", change: { mode: "test" } },
                      )
                    }
                  />
                </SettingRow>
                <GraceRow key={data.graceDays} days={data.graceDays} disabled={!isOwner || busy} onSave={(graceDays) => void save({ graceDays }, "Grace period saved")} />
                {data.lastTestAt ? (
                  <SettingRow title="Last connection test" hint={`${fmtDateTime(data.lastTestAt)}${data.lastTestError ? `. ${data.lastTestError}` : ""}`}>
                    <StatusBadge tone={data.lastTestStatus === "success" ? "success" : "destructive"} label={data.lastTestStatus === "success" ? "Passed" : "Failed"} />
                  </SettingRow>
                ) : null}
              </Panel>
              <TrialCard key={`${data.trial.enabled}-${data.trial.days}-${data.updatedAt ?? ""}`} view={data.trial} canEdit={isOwner} onSaved={refresh} />
            </div>
          ) : null}

          {tab === "gateways" ? <GatewaysTab data={data} canEdit={isOwner && !busy} ask={setAsk} save={save} /> : null}

          {tab === "invoices" ? (
            <div className="grid max-w-3xl grid-cols-1 gap-3">
              {data.invoice.sac ? null : <p className="text-sm text-warning">The service code (SAC) is empty. It is printed on every tax invoice.</p>}
              <InvoiceDetailsCard key={`inv-${data.updatedAt ?? "new"}`} view={data.invoice} canEdit={isOwner} onSaved={refresh} />
            </div>
          ) : null}

          {tab === "tools" && isOwner ? (
            <div className="grid grid-cols-1 gap-8">
              <BillingTest />
              <div className="border-t border-border pt-6">
                <BillingReset />
              </div>
            </div>
          ) : null}

          <ConfirmDialog
            open={ask !== null}
            onOpenChange={(o) => !o && setAsk(null)}
            title={ask?.title ?? ""}
            description={ask?.description ?? ""}
            confirmLabel={ask?.confirm ?? "Confirm"}
            destructive={ask?.destructive ?? false}
            pending={busy}
            onConfirm={() => {
              if (ask) void save(ask.change, "Billing settings saved").then((ok) => ok && setAsk(null));
            }}
          />
        </PageContainer>
      )}
    </PageState>
  );
}

function GraceRow({ days, disabled, onSave }: { days: number; disabled: boolean; onSave: (days: number) => void }) {
  const [value, setValue] = useState(String(days));
  const n = Number(value);
  const ok = value.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 30;
  return (
    <SettingRow title="Grace period" hint="Days (0 to 30) after a failed payment or an ended trial before the store is limited, or paused if it never paid.">
      <Input type="number" inputMode="numeric" min={0} max={30} className="w-20" aria-label="Grace period in days" aria-invalid={!ok} value={value} disabled={disabled} onChange={(e) => setValue(e.target.value)} />
      <Button size="sm" variant="outline" className="bg-card" disabled={disabled || !ok || n === days} onClick={() => onSave(n)}>
        Save
      </Button>
    </SettingRow>
  );
}

function GatewaysTab({ data, canEdit, ask, save }: { data: PlatformBillingSettingsView; canEdit: boolean; ask: (a: Ask) => void; save: (change: Change, done: string) => Promise<boolean> }) {
  const navigate = useNavigate();
  const manage = (gateway: Gateway) => (
    <Button size="sm" variant="outline" className="bg-card" aria-label={`Manage ${GATEWAY_NAME[gateway]}`} onClick={() => void navigate({ to: "/billing/settings/$gateway", params: { gateway } } as never)}>
      Manage
    </Button>
  );
  const indiaBackup = data.provider === "razorpay" ? "Cashfree" : "Razorpay";
  const worldFirst = data.internationalProvider === "razorpay" ? "Razorpay" : "PayPal";
  const worldBackup = data.internationalProvider === "razorpay" ? "PayPal" : "Razorpay";
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <Panel title="Stores in India, in rupees">
        {(["razorpay", "cashfree"] as const).map((g) => (
          <SettingRow
            key={g}
            title={
              <>
                {GATEWAY_NAME[g]} <KeyState ready={keysReady(data, g)} /> {data.provider === g ? <Main /> : null}
              </>
            }
            hint={g === "razorpay" ? "UPI, cards and netbanking." : "UPI AutoPay and cards. Needs the owner's mobile number."}
          >
            {data.provider === g ? null : (
              <Button
                size="sm"
                variant="outline"
                className="bg-card"
                disabled={!canEdit}
                onClick={() => ask({ title: `Use ${GATEWAY_NAME[g]} first in India?`, description: "New subscriptions from Indian stores start on this gateway. Subscriptions that already run stay where they are. Its keys must be saved.", confirm: `Use ${GATEWAY_NAME[g]}`, change: { provider: g } })}
              >
                Use first
              </Button>
            )}
            {manage(g)}
          </SettingRow>
        ))}
        <SettingRow title="Backup" hint={keysReady(data, data.provider === "razorpay" ? "cashfree" : "razorpay") ? `If ${GATEWAY_NAME[data.provider]} cannot start a payment, use ${indiaBackup}.` : `${indiaBackup} has no keys for this mode, so there is no backup now.`}>
          <Switch aria-label="Backup gateway in India" checked={data.nationalBackupEnabled} disabled={!canEdit} onCheckedChange={(on) => void save({ nationalBackupEnabled: on }, on ? "Backup gateway on" : "Backup gateway off")} />
        </SettingRow>
        {data.usingEnvFallback && data.provider === "razorpay" ? <p className="border-t border-border-soft pt-3 text-sm text-muted-foreground">Razorpay uses the keys set on the server. Open Manage to save keys here instead.</p> : null}
      </Panel>

      <Panel title="Stores outside India, in dollars">
        <SettingRow
          title={
            <>
              PayPal <KeyState ready={keysReady(data, "paypal")} /> {data.internationalProvider === "paypal" ? <Main /> : null}
            </>
          }
          hint={data.paypalEnabled ? (keysReady(data, "paypal") ? "Charges once per term. It does not renew by itself." : <span className="text-warning">It cannot take payments until its keys are saved. Open Manage to add them, or turn it off.</span>) : "Off. Stores outside India cannot pay with PayPal."}
        >
          <Switch
            aria-label="PayPal on"
            checked={data.paypalEnabled}
            disabled={!canEdit}
            onCheckedChange={(on) =>
              ask(
                on
                  ? { title: "Turn PayPal on?", description: "Stores outside India can pay for their plan in dollars with PayPal.", confirm: "Turn on", change: { paypalEnabled: true } }
                  : { title: "Turn PayPal off?", description: "Stores outside India can no longer start a payment with PayPal. Subscriptions that already run stay.", confirm: "Turn off", destructive: true, change: { paypalEnabled: false } },
              )
            }
          />
          {manage("paypal")}
        </SettingRow>
        <SettingRow
          title={
            <>
              Razorpay, dollar cards <KeyState ready={keysReady(data, "razorpay")} /> {data.internationalProvider === "razorpay" ? <Main /> : null}
            </>
          }
          hint="Renews by card. Razorpay must allow international payments for the account."
        />
        <SettingRow title="Use first" hint={`${worldFirst} is used first now.`}>
          <Button size="sm" variant="outline" className="bg-card" disabled={!canEdit} onClick={() => void save({ internationalProvider: data.internationalProvider === "razorpay" ? "paypal" : "razorpay" }, `${worldBackup} is used first now`)}>
            Use {worldBackup} first
          </Button>
        </SettingRow>
        <SettingRow title="Backup" hint={!keysReady(data, worldBackup === "PayPal" ? "paypal" : "razorpay") || (worldBackup === "PayPal" && !data.paypalEnabled) ? `${worldBackup} is not ready, so there is no backup now.` : `If ${worldFirst} cannot start a payment, use ${worldBackup}.`}>
          <Switch aria-label="Backup gateway outside India" checked={data.internationalBackupEnabled} disabled={!canEdit} onCheckedChange={(on) => void save({ internationalBackupEnabled: on }, on ? "Backup gateway on" : "Backup gateway off")} />
        </SettingRow>
      </Panel>
    </div>
  );
}
