import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { AlertTriangle, Copy } from "lucide-react";
import type { PrivacySettings } from "@bs/contracts";
import { Badge, Button, EmptyState, Field, FormSkeleton, InfoTip, Input, PageSkeleton, toast } from "@bs/ui";
import { consentWith, fieldError, PROVIDERS, valuesOf, type ConnectionValues, type Provider } from "../../../components/connections/providers.ts";
import { HeaderActions, SettingsCard, SettingsPageFrame, useUnsavedGuard } from "../../../components/settings/settings-page.tsx";
import { errorMessage } from "../../../lib/errors.ts";
import { orpc } from "../../../lib/orpc.ts";
import { storefrontLink, useStorefrontUrl } from "../../../lib/storefront-url.ts";

export const Route = createFileRoute("/_store/settings/connections")({
  pendingComponent: () => <PageSkeleton />,
  component: ConnectionsPage,
});

const TITLE = "Connections";
const DESCRIPTION = "Connect Google and Meta to your store. Your own reports work without any of these.";

export function ConnectionsPage() {
  const query = useQuery(orpc.admin.customerPrivacy.getSettings.queryOptions());
  if (query.data) return <ConnectionsForm key={query.data.version} data={query.data} />;
  return (
    <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
      <SettingsCard>
        {query.isError ? (
          <EmptyState icon={AlertTriangle} title="Could not load your connections" description={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>Try again</Button>} />
        ) : (
          <FormSkeleton />
        )}
      </SettingsCard>
    </SettingsPageFrame>
  );
}

function ConnectionsForm({ data }: { data: PrivacySettings }) {
  const queryClient = useQueryClient();
  const storeUrl = useStorefrontUrl();
  const saved = valuesOf(data.consent);
  const [values, setValues] = useState<ConnectionValues>(saved);
  const dirty = JSON.stringify(values) !== JSON.stringify(saved);
  const invalid = PROVIDERS.some((p) => p.fields.some((f) => fieldError(f, values[f.key])));
  const guard = useUnsavedGuard(dirty);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: orpc.admin.customerPrivacy.getSettings.key() });

  const save = useMutation(
    orpc.admin.customerPrivacy.updateSettings.mutationOptions({
      onSuccess: () => {
        toast.success("Connections saved");
        refresh();
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!invalid) save.mutate({ consent: consentWith(data.consent, values), expectedVersion: data.version });
  }

  const feed = storefrontLink(storeUrl, "/feeds/google.xml");
  async function copyFeed() {
    if (!feed) return;
    try {
      await navigator.clipboard.writeText(feed);
      toast.success("Feed link copied");
    } catch {
      toast.error("Could not copy. Select the link and copy it yourself.");
    }
  }

  const connected = (p: Provider) => (p.fields[0] ? saved[p.fields[0].key] !== "" : false);

  return (
    <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
      {guard}
      <HeaderActions>
        <Button type="submit" form="settings-connections" disabled={save.isPending || !dirty || invalid}>
          {save.isPending ? "Saving…" : "Save changes"}
        </Button>
      </HeaderActions>

      <form id="settings-connections" onSubmit={onSubmit} noValidate className="grid gap-4">
        {PROVIDERS.map((p) => (
          <SettingsCard
            key={p.id}
            title={p.name}
            actions={
              <>
                <InfoTip>
                  <ol className="list-decimal space-y-1 pl-4">
                    {p.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </InfoTip>
                {p.fields.length === 0 ? <Badge variant="outline">Feed ready</Badge> : <Badge variant={connected(p) ? "default" : "secondary"}>{connected(p) ? "Set up" : "Not set up"}</Badge>}
              </>
            }
          >
            <p className="text-sm text-muted-foreground">{p.summary}</p>
            {p.fields.length > 0 ? (
              <div className="grid items-start gap-3 md:grid-cols-2">
                {p.fields.map((f) => (
                  <ConnectionInput key={f.key} field={f} value={values[f.key]} onChange={(v) => setValues((prev) => ({ ...prev, [f.key]: v }))} />
                ))}
              </div>
            ) : null}
            {p.id === "merchant-center" ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="min-w-0 break-all rounded bg-muted px-2 py-1 text-xs">{feed ?? "Your store address is not ready yet."}</code>
                  <Button type="button" variant="outline" size="sm" disabled={!feed} onClick={() => void copyFeed()}>
                    <Copy className="mr-1.5 size-3.5" aria-hidden /> Copy link
                  </Button>
                </div>
                {data.feedSummary ? (() => {
                  const s = data.feedSummary;
                  const reasons: string[] = [];
                  if (s.excludedNoImage > 0) reasons.push(`${s.excludedNoImage} without a picture`);
                  if (s.excludedNoPrice > 0) reasons.push(`${s.excludedNoPrice} without a price`);
                  if (s.excludedDigital > 0) reasons.push(`${s.excludedDigital} digital`);
                  if (s.excludedQuoteOnly > 0) reasons.push(`${s.excludedQuoteOnly} price on request`);
                  const excluded = s.excludedNoImage + s.excludedNoPrice + s.excludedDigital + s.excludedQuoteOnly;
                  return (
                    <p className="text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{s.included}</span> {s.included === 1 ? "product" : "products"} in feed
                      {excluded > 0 ? ` · ${excluded} left out (${reasons.join(", ")})` : ""}.
                    </p>
                  );
                })() : null}
              </div>
            ) : null}
            <p className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">What is tracked:</span> {p.tracked}
            </p>
          </SettingsCard>
        ))}
      </form>

      {data.consent.integrations.ga4MeasurementId || data.consent.integrations.metaPixelId ? <ServerEvents data={data} onChanged={refresh} /> : null}

      <SettingsCard title="Your own figures">
        <p className="text-sm text-muted-foreground">
          Sales, visitors and the shopping funnel are counted by your store itself, without cookies.{" "}
          <Link to="/analytics" className="font-medium text-foreground underline underline-offset-2">
            Open Analytics
          </Link>
          . The cookie banner that asks visitors before any tool above runs is in{" "}
          <Link to="/settings/customer-privacy" className="font-medium text-foreground underline underline-offset-2">
            Customer privacy
          </Link>
          .
        </p>
      </SettingsCard>
    </SettingsPageFrame>
  );
}

function ConnectionInput({ field, value, onChange }: { field: Provider["fields"][number]; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <Field id={id} label={field.label} error={fieldError(field, value)}>
      <Input id={id} value={value} placeholder={field.placeholder} maxLength={field.maxLength} autoComplete="off" aria-invalid={Boolean(fieldError(field, value))} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/** Purchases sent from our server as well. The credentials are write-only: the screen only says whether they are saved. */
function ServerEvents({ data, onChanged }: { data: PrivacySettings; onChanged: () => void }) {
  const id = useId();
  const [metaToken, setMetaToken] = useState("");
  const [ga4Secret, setGa4Secret] = useState("");
  const save = useMutation(
    orpc.admin.customerPrivacy.saveConversionCredentials.mutationOptions({
      onSuccess: () => {
        setMetaToken("");
        setGa4Secret("");
        onChanged();
        toast.success("Saved. The values are stored encrypted and cannot be shown again.");
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );
  const clear = useMutation(
    orpc.admin.customerPrivacy.clearConversionCredentials.mutationOptions({
      onSuccess: () => {
        onChanged();
        toast.success("Removed");
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );
  const { metaPixelId, ga4MeasurementId } = data.consent.integrations;
  const stats = data.conversionStats.byProvider;
  const last7 = (s: { sent: number; failed: number; pending: number }) => `Last 7 days: ${s.sent} sent, ${s.failed} failed, ${s.pending} waiting.`;

  return (
    <SettingsCard title="Server-side events" description="Purchases still count when a browser blocks the script.">
      {ga4MeasurementId ? (
        <div className="space-y-2">
          <Field id={`${id}-ga4`} label="Google Analytics API secret" hint="Google Analytics, Admin, Data streams, your stream, Measurement Protocol API secrets, Create.">
            <Input id={`${id}-ga4`} type="password" autoComplete="off" value={ga4Secret} onChange={(e) => setGa4Secret(e.target.value)} placeholder={data.conversionCredentials.ga4ApiSecretSet ? "Saved. Paste a new one to replace it." : "Paste the API secret"} />
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{last7(stats.ga4)}</p>
            {data.conversionCredentials.ga4ApiSecretSet ? (
              <Button type="button" variant="outline" size="sm" disabled={clear.isPending} onClick={() => clear.mutate({ provider: "ga4" })}>
                Remove secret
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      {metaPixelId ? (
        <div className="space-y-2">
          <Field id={`${id}-meta`} label="Meta Conversions API access token" hint="Events Manager, your Pixel, Settings, Conversions API, Generate access token.">
            <Input id={`${id}-meta`} type="password" autoComplete="off" value={metaToken} onChange={(e) => setMetaToken(e.target.value)} placeholder={data.conversionCredentials.metaAccessTokenSet ? "Saved. Paste a new one to replace it." : "Paste the access token"} />
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{last7(stats.meta)}</p>
            {data.conversionCredentials.metaAccessTokenSet ? (
              <Button type="button" variant="outline" size="sm" disabled={clear.isPending} onClick={() => clear.mutate({ provider: "meta" })}>
                Remove token
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      <Button
        type="button"
        variant="outline"
        disabled={save.isPending || (metaToken.trim() === "" && ga4Secret.trim() === "")}
        onClick={() => save.mutate({ ...(metaToken.trim() ? { metaAccessToken: metaToken.trim() } : {}), ...(ga4Secret.trim() ? { ga4ApiSecret: ga4Secret.trim() } : {}) })}
      >
        {save.isPending ? "Saving…" : "Save credentials"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Sent with each purchase: order number, items, total, and for Meta the customer's email and phone as one-way hashes plus their IP address and browser details. Google receives no personal data. Only for visitors who accepted the matching cookies.
      </p>
    </SettingsCard>
  );
}
