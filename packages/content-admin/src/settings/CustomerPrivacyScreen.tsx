import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, Download, Shield, Trash2, UserMinus } from "lucide-react";
import { EmptyState, FormSkeleton, InfoTip, SimpleSelect, Switch, Textarea, toast } from "@bs/ui";
import { Button } from "@bs/ui";
import { Input } from "@bs/ui";
import { Field } from "@bs/ui";
import { ConfirmDialog } from "@bs/ui";
import { HeaderActions, SettingsCard, SettingsPageFrame, useUnsavedGuard } from "../settings-page.tsx";
import { orpc, siteName } from "../host.ts";
import { errorMessage } from "../errors.ts";
import type { ConsentPosition, CookieInventoryItem, PrivacyRequestItem, PrivacySettings } from "@bs/contracts";
import { DEFAULT_CONSENT_SETTINGS, GA4_ID, META_PIXEL_ID, META_TEST_EVENT_CODE } from "@bs/contracts";

const TITLE = "Customer Privacy";
const DESCRIPTION = "Manage customer data privacy requests, contact points, statutory turnaround times, and cookie disclosure.";

/**
 * `connections`: where the host keeps the Google and Meta IDs on their own page, a note linking to it replaces the ID
 * fields here. The saved IDs are still sent back unchanged when the banner is saved.
 */
export function CustomerPrivacyScreen({ connections }: { connections?: ReactNode } = {}) {
  const query = useQuery(orpc.admin.customerPrivacy.getSettings.queryOptions());
  const requestsQuery = useQuery(orpc.admin.customerPrivacy.listRequests.queryOptions({ input: {} }));
  const cookiesQuery = useQuery(orpc.admin.customerPrivacy.cookieInventory.queryOptions());

  if (query.isLoading) {
    return (
      <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
        <SettingsCard>
          <FormSkeleton />
        </SettingsCard>
      </SettingsPageFrame>
    );
  }

  if (query.isError || !query.data) {
    return (
      <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
        <SettingsCard>
          <EmptyState
            icon={AlertTriangle}
            title="Could not load privacy settings"
            description={errorMessage(query.error)}
            action={<Button onClick={() => void query.refetch()}>Try again</Button>}
          />
        </SettingsCard>
      </SettingsPageFrame>
    );
  }

  return (
    <PrivacyForm
      data={query.data}
      requests={requestsQuery.data?.items ?? []}
      requestsLoading={requestsQuery.isLoading}
      onRequestsRefetch={() => void requestsQuery.refetch()}
      cookies={cookiesQuery.data ?? []}
      connections={connections}
    />
  );
}

function PrivacyForm({
  data,
  requests,
  requestsLoading,
  onRequestsRefetch,
  cookies,
  connections,
}: {
  data: PrivacySettings;
  requests: PrivacyRequestItem[];
  requestsLoading: boolean;
  onRequestsRefetch: () => void;
  cookies: CookieInventoryItem[];
  connections?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    privacyContactEmail: data.privacyContactEmail ?? "",
    grievanceOfficerName: data.grievanceOfficerName ?? "",
    requestSlaDays: data.requestSlaDays,
    consent: {
      ...data.consent,
      ga4MeasurementId: data.consent.integrations.ga4MeasurementId ?? "",
      metaPixelId: data.consent.integrations.metaPixelId ?? "",
      metaTestEventCode: data.consent.integrations.metaTestEventCode ?? "",
    },
  });

  const consent = form.consent;
  const setConsent = (patch: Partial<typeof consent>) => setForm({ ...form, consent: { ...consent, ...patch } });
  const ga4Bad = consent.ga4MeasurementId.trim() !== "" && !GA4_ID.test(consent.ga4MeasurementId.trim().toUpperCase());
  const pixelBad = consent.metaPixelId.trim() !== "" && !META_PIXEL_ID.test(consent.metaPixelId.trim());
  const testCodeBad = consent.metaTestEventCode.trim() !== "" && !META_TEST_EVENT_CODE.test(consent.metaTestEventCode.trim().toUpperCase());
  const hasIntegration = consent.ga4MeasurementId.trim() !== "" || consent.metaPixelId.trim() !== "";

  const [saved, setSaved] = useState(form);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  useUnsavedGuard(dirty);

  const [activeRequest, setActiveRequest] = useState<PrivacyRequestItem | null>(null);
  const [confirmAction, setConfirmAction] = useState<"export" | "erase" | "withdraw" | null>(null);

  const settingsMutation = useMutation(
    orpc.admin.customerPrivacy.updateSettings.mutationOptions({
      onSuccess: (updated) => {
        void queryClient.invalidateQueries({ queryKey: orpc.admin.customerPrivacy.getSettings.key() });
        const nextState = {
          privacyContactEmail: updated.privacyContactEmail ?? "",
          grievanceOfficerName: updated.grievanceOfficerName ?? "",
          requestSlaDays: updated.requestSlaDays,
          consent: {
            ...updated.consent,
            ga4MeasurementId: updated.consent.integrations.ga4MeasurementId ?? "",
            metaPixelId: updated.consent.integrations.metaPixelId ?? "",
            metaTestEventCode: updated.consent.integrations.metaTestEventCode ?? "",
          },
        };
        setForm(nextState);
        setSaved(nextState);
        toast.success("Privacy settings saved");
      },
      onError: (err) => {
        toast.error(errorMessage(err));
      },
    }),
  );

  const [metaToken, setMetaToken] = useState("");
  const [ga4Secret, setGa4Secret] = useState("");
  const credsMutation = useMutation(
    orpc.admin.customerPrivacy.saveConversionCredentials.mutationOptions({
      onSuccess: () => {
        setMetaToken("");
        setGa4Secret("");
        void queryClient.invalidateQueries({ queryKey: orpc.admin.customerPrivacy.getSettings.key() });
        toast.success("Saved. The values are stored encrypted and cannot be shown again.");
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );
  const clearCredsMutation = useMutation(
    orpc.admin.customerPrivacy.clearConversionCredentials.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: orpc.admin.customerPrivacy.getSettings.key() });
        toast.success("Removed");
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );

  const updateStatusMutation = useMutation(
    orpc.admin.customerPrivacy.updateRequestStatus.mutationOptions({
      onSuccess: () => {
        toast.success("Request updated");
        onRequestsRefetch();
      },
      onError: (err) => {
        toast.error(errorMessage(err));
      },
    }),
  );

  const exportMutation = useMutation(
    orpc.admin.customerPrivacy.exportCustomerData.mutationOptions({
      onSuccess: () => {
        setConfirmAction(null);
        toast.success("Export generated successfully");
        onRequestsRefetch();
      },
      onError: (err) => {
        toast.error(errorMessage(err));
      },
    }),
  );

  const eraseMutation = useMutation(
    orpc.admin.customerPrivacy.eraseCustomerData.mutationOptions({
      onSuccess: (res) => {
        setConfirmAction(null);
        toast.success(`Customer data erased (${res.mode})`);
        onRequestsRefetch();
      },
      onError: (err) => {
        toast.error(errorMessage(err));
      },
    }),
  );

  const withdrawMutation = useMutation(
    orpc.admin.customerPrivacy.withdrawConsent.mutationOptions({
      onSuccess: () => {
        setConfirmAction(null);
        toast.success("Marketing consent withdrawn");
        onRequestsRefetch();
      },
      onError: (err) => {
        toast.error(errorMessage(err));
      },
    }),
  );

  const handleSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    settingsMutation.mutate({
      privacyContactEmail: form.privacyContactEmail.trim() || null,
      grievanceOfficerName: form.grievanceOfficerName.trim() || null,
      requestSlaDays: Number(form.requestSlaDays),
      consent: {
        enabled: form.consent.enabled || hasIntegration,
        position: form.consent.position,
        title: form.consent.title.trim() || DEFAULT_CONSENT_SETTINGS.title,
        message: form.consent.message.trim() || DEFAULT_CONSENT_SETTINGS.message,
        acceptLabel: form.consent.acceptLabel.trim() || DEFAULT_CONSENT_SETTINGS.acceptLabel,
        rejectLabel: form.consent.rejectLabel.trim() || DEFAULT_CONSENT_SETTINGS.rejectLabel,
        customizeLabel: form.consent.customizeLabel.trim() || DEFAULT_CONSENT_SETTINGS.customizeLabel,
        policyPath: form.consent.policyPath.trim(),
        integrations: {
          ga4MeasurementId: form.consent.ga4MeasurementId.trim().toUpperCase() || null,
          metaPixelId: form.consent.metaPixelId.trim() || null,
          metaTestEventCode: form.consent.metaTestEventCode.trim().toUpperCase() || null,
        },
      },
      expectedVersion: data.version,
    });
  };

  return (
    <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
      <HeaderActions>
        <Button
          type="submit"
          form="settings-privacy"
          disabled={settingsMutation.isPending || !dirty}
        >
          {settingsMutation.isPending ? "Saving…" : "Save changes"}
        </Button>
      </HeaderActions>

      <div className="rounded-lg border border-border bg-card p-4">
        <div className="flex items-start gap-3">
          <Shield className="size-5 text-primary mt-0.5 shrink-0" />
          <div className="text-xs/relaxed text-muted-foreground space-y-1">
            <p className="font-semibold text-foreground text-sm">Customer Data Protection (DPDP Act, 2023)</p>
            <p>
              Merchants must address data principal rights including access, correction, erasure, and consent withdrawal. Requests from customers require identity confirmation via single-use email verification before fulfillment.
            </p>
            <p>
              Note: Commercial transaction history and tax invoices must be retained for required accounting compliance and are preserved during customer profile erasure.
            </p>
          </div>
        </div>
      </div>

      <form id="settings-privacy" onSubmit={handleSubmit} className="space-y-6">
        <SettingsCard
          title="Privacy contacts & SLA"
          description="Designate official contact points and turnaround timeframes"
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="privacyContactEmail" label="Privacy contact email" hint="Public contact point for inquiries.">
              <Input
                id="privacyContactEmail"
                type="email"
                value={form.privacyContactEmail}
                onChange={(e) => setForm({ ...form, privacyContactEmail: e.target.value })}
                placeholder="privacy@example.com"
              />
            </Field>

            <Field id="grievanceOfficerName" label="Grievance officer name" hint="Statutory redressal officer.">
              <Input
                id="grievanceOfficerName"
                value={form.grievanceOfficerName}
                onChange={(e) => setForm({ ...form, grievanceOfficerName: e.target.value })}
                placeholder="Full name"
                maxLength={120}
              />
            </Field>

            <Field id="requestSlaDays" label="Response SLA (Days)" hint="Statutory limit (7 to 90 days).">
              <Input
                id="requestSlaDays"
                type="number"
                min={7}
                max={90}
                value={form.requestSlaDays}
                onChange={(e) => setForm({ ...form, requestSlaDays: Number(e.target.value) })}
              />
            </Field>
          </div>
        </SettingsCard>

        <SettingsCard
          title="Cookie banner and tracking"
          description="Ask visitors before any optional tracking runs. Your store's own sales and visitor reports never need this: they set no cookies."
        >
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                  Show a cookie banner
                  <InfoTip>Visitors can accept, reject or choose. Their choice is remembered for 180 days and asked again if you change the wording or the tracking IDs.</InfoTip>
                </p>
                <p className="text-xs text-muted-foreground">{hasIntegration ? "Required while a tracking ID is set." : "Optional until you add a tracking ID."}</p>
              </div>
              <Switch id="consent-enabled" checked={consent.enabled || hasIntegration} disabled={hasIntegration} onCheckedChange={(v) => setConsent({ enabled: Boolean(v) })} aria-label="Show a cookie banner" />
            </div>

            {connections ? (
              <p className="text-sm text-muted-foreground">{connections}</p>
            ) : (
              <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="ga4MeasurementId" label="Google Analytics 4 ID" hint="Looks like G-ABC123XYZ. Loads only after the visitor accepts analytics." error={ga4Bad ? "Use the format G-XXXXXXXXXX" : undefined}>
                  <Input id="ga4MeasurementId" value={consent.ga4MeasurementId} onChange={(e) => setConsent({ ga4MeasurementId: e.target.value })} placeholder="G-ABC123XYZ" maxLength={20} />
                </Field>
                <Field id="metaPixelId" label="Meta Pixel ID" hint="The numeric Pixel ID. Loads only after the visitor accepts marketing." error={pixelBad ? "Use the numeric Pixel ID (8 to 20 digits)" : undefined}>
                  <Input id="metaPixelId" value={consent.metaPixelId} onChange={(e) => setConsent({ metaPixelId: e.target.value })} placeholder="1234567890123456" maxLength={20} inputMode="numeric" />
                </Field>
              </div>
              {consent.metaPixelId.trim() !== "" ? (
                <Field id="metaTestEventCode" label="Meta test event code" hint="Optional. From Events Manager, Test events. While set, server-side events are marked as tests; clear it when you go live." error={testCodeBad ? "Use the test code from Meta Events Manager" : undefined}>
                  <Input id="metaTestEventCode" value={consent.metaTestEventCode} onChange={(e) => setConsent({ metaTestEventCode: e.target.value })} placeholder="TEST12345" maxLength={20} />
                </Field>
              ) : null}
              </>
            )}
            {hasIntegration ? (
              <p className="text-xs text-muted-foreground">
                These tools set their own cookies and are run by Google or Meta, not by us. Mention them in your privacy policy. They receive page views and shop events (view item, add to cart, begin checkout and purchase) from visitors who accepted. The browser events carry no customer details; see Server-side events below for what the server adds.
              </p>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="consentTitle" label="Banner title">
                <Input id="consentTitle" value={consent.title} maxLength={80} onChange={(e) => setConsent({ title: e.target.value })} />
              </Field>
              <Field id="consentPosition" label="Position">
                <SimpleSelect
                  id="consentPosition"
                  value={consent.position}
                  onChange={(v) => setConsent({ position: v as ConsentPosition })}
                  options={[
                    { value: "bottom", label: "Bottom, full width" },
                    { value: "bottom-left", label: "Bottom left" },
                    { value: "bottom-right", label: "Bottom right" },
                    { value: "center", label: "Center" },
                  ]}
                />
              </Field>
            </div>
            <Field id="consentMessage" label="Message" hint="Plain text, up to 400 characters.">
              <Textarea id="consentMessage" rows={3} value={consent.message} maxLength={400} onChange={(e) => setConsent({ message: e.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="consentAccept" label="Accept button">
                <Input id="consentAccept" value={consent.acceptLabel} maxLength={30} onChange={(e) => setConsent({ acceptLabel: e.target.value })} />
              </Field>
              <Field id="consentReject" label="Reject button">
                <Input id="consentReject" value={consent.rejectLabel} maxLength={30} onChange={(e) => setConsent({ rejectLabel: e.target.value })} />
              </Field>
              <Field id="consentChoose" label="Choose button" hint="Shown when both tools are set.">
                <Input id="consentChoose" value={consent.customizeLabel} maxLength={30} onChange={(e) => setConsent({ customizeLabel: e.target.value })} />
              </Field>
            </div>
            <Field id="consentPolicyPath" label="Privacy policy link" hint={`A path on ${siteName}, like /policies/privacy. Leave empty for no link.`}>
              <Input id="consentPolicyPath" value={consent.policyPath} maxLength={120} onChange={(e) => setConsent({ policyPath: e.target.value })} placeholder="/policies/privacy" />
            </Field>
            <p className="text-xs text-muted-foreground">
              To let visitors change their choice later, add a link to <span className="font-mono">#cookie-settings</span> in your footer or menu. Visitors sending a Global Privacy Control signal are treated as having rejected.
            </p>
          </div>
        </SettingsCard>
      </form>


      {!connections && (saved.consent.metaPixelId.trim() !== "" || saved.consent.ga4MeasurementId.trim() !== "") ? (
        <SettingsCard
          title="Server-side events"
          description="Send purchases from our server as well, so they still count when a visitor's browser blocks the tracking script. Meta also gets add to cart and begin checkout from the server. Only for visitors who accepted the matching cookie choice."
        >
          <div className="space-y-5">
            {saved.consent.metaPixelId.trim() !== "" ? (
              <div className="space-y-2">
                <Field id="metaAccessToken" label="Meta Conversions API access token" hint="Events Manager, your Pixel, Settings, Conversions API, Generate access token. Stored encrypted; it cannot be shown again.">
                  <Input
                    id="metaAccessToken"
                    type="password"
                    autoComplete="off"
                    value={metaToken}
                    onChange={(e) => setMetaToken(e.target.value)}
                    placeholder={data.conversionCredentials.metaAccessTokenSet ? "Saved. Paste a new token to replace it." : "Paste the access token"}
                  />
                </Field>
                {data.conversionCredentials.metaAccessTokenSet ? (
                  <Button type="button" variant="outline" size="sm" disabled={clearCredsMutation.isPending} onClick={() => clearCredsMutation.mutate({ provider: "meta" })}>
                    Remove token
                  </Button>
                ) : null}
              </div>
            ) : null}
            {saved.consent.ga4MeasurementId.trim() !== "" ? (
              <div className="space-y-2">
                <Field id="ga4ApiSecret" label="GA4 Measurement Protocol API secret" hint="Google Analytics, Admin, Data streams, your stream, Measurement Protocol API secrets, Create. Stored encrypted; it cannot be shown again.">
                  <Input
                    id="ga4ApiSecret"
                    type="password"
                    autoComplete="off"
                    value={ga4Secret}
                    onChange={(e) => setGa4Secret(e.target.value)}
                    placeholder={data.conversionCredentials.ga4ApiSecretSet ? "Saved. Paste a new secret to replace it." : "Paste the API secret"}
                  />
                </Field>
                {data.conversionCredentials.ga4ApiSecretSet ? (
                  <Button type="button" variant="outline" size="sm" disabled={clearCredsMutation.isPending} onClick={() => clearCredsMutation.mutate({ provider: "ga4" })}>
                    Remove secret
                  </Button>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                disabled={credsMutation.isPending || (metaToken.trim() === "" && ga4Secret.trim() === "")}
                onClick={() => credsMutation.mutate({ ...(metaToken.trim() ? { metaAccessToken: metaToken.trim() } : {}), ...(ga4Secret.trim() ? { ga4ApiSecret: ga4Secret.trim() } : {}) })}
              >
                {credsMutation.isPending ? "Saving…" : "Save credentials"}
              </Button>
              <p className="text-xs text-muted-foreground" aria-live="polite">
                Last 7 days: {data.conversionStats.sent} sent, {data.conversionStats.failed} failed, {data.conversionStats.pending} waiting.
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              Sent with each purchase: order number, items, total, and the customer's email and phone as one-way hashes (Meta only), plus the visitor's IP address and browser details (Meta only). Add to cart and begin checkout (Meta only) carry items, value and the visitor's IP address and browser details, but no email or phone. Google receives no personal data. This information is kept only until the event is sent.
            </p>
          </div>
        </SettingsCard>
      ) : null}

      <SettingsCard
        title="Privacy requests queue"
        description="Data principal requests submitted by customers through the portal"
      >
        {requestsLoading ? (
          <FormSkeleton />
        ) : requests.length === 0 ? (
          <p className="text-xs text-muted-foreground py-2">No privacy requests logged yet.</p>
        ) : (
          <div className="rounded-lg border border-border divide-y divide-border text-xs">
            {requests.map((req) => (
              <div key={req.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium text-foreground">{req.requesterEmail}</span>
                    <span className="inline-flex rounded-full bg-muted px-1.5 py-0.2 text-[10px] uppercase font-semibold text-muted-foreground">
                      {req.kind.replace("_", " ")}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium capitalize ${
                        req.status === "completed"
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                          : req.status === "pending_verification"
                          ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
                          : "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400"
                      }`}
                    >
                      {req.status.replace("_", " ")}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-3 text-muted-foreground">
                    <span>Due: {new Date(req.dueAt).toLocaleDateString()}</span>
                    {req.details ? <span>· {req.details}</span> : null}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {req.status === "pending_verification" ? (
                    <span className="text-[11px] text-muted-foreground italic">Awaiting email click</span>
                  ) : (
                    <>
                      {req.kind === "access" && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setActiveRequest(req);
                            setConfirmAction("export");
                          }}
                        >
                          <Download className="mr-1 size-3" /> Export
                        </Button>
                      )}
                      {req.kind === "erasure" && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setActiveRequest(req);
                            setConfirmAction("erase");
                          }}
                        >
                          <Trash2 className="mr-1 size-3 text-destructive" /> Erase
                        </Button>
                      )}
                      {req.kind === "withdraw_consent" && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setActiveRequest(req);
                            setConfirmAction("withdraw");
                          }}
                        >
                          <UserMinus className="mr-1 size-3" /> Unsubscribe
                        </Button>
                      )}
                      {req.status !== "completed" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            updateStatusMutation.mutate({
                              id: req.id,
                              status: "completed",
                              resolutionNote: "Fulfilled by store staff",
                            })
                          }
                        >
                          Mark Complete
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </SettingsCard>

      <SettingsCard
        title="Cookie inventory"
        description="Strictly necessary cookies used by the platform storefront"
      >
        <div className="divide-y divide-border rounded-lg border border-border">
          {cookies.map((c) => (
            <div key={c.name} className="flex items-center justify-between p-3 text-xs">
              <div>
                <span className="font-mono font-semibold text-foreground">{c.name}</span>
                <p className="text-muted-foreground mt-0.5">{c.purpose}</p>
              </div>
              <div className="text-right">
                <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
                  Strictly Necessary
                </span>
                <p className="text-[10px] text-muted-foreground mt-0.5">{c.duration}</p>
              </div>
            </div>
          ))}
        </div>
      </SettingsCard>

      <ConfirmDialog
        open={confirmAction === "export"}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title="Export Customer Data"
        description={
          <div>
            <p>
              Compile an official JSON data bundle for <strong>{activeRequest?.requesterEmail}</strong>?
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Internal staff notes and other customers' private data will be strictly omitted. The signed download link expires after 7 days.
            </p>
          </div>
        }
        confirmLabel="Generate Export"
        pending={exportMutation.isPending}
        onConfirm={() => activeRequest && exportMutation.mutate({ id: activeRequest.id })}
      />

      <ConfirmDialog
        open={confirmAction === "erase"}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        destructive
        title="Erase Customer Data"
        description={
          <div>
            <p>
              Are you sure you want to erase personal data for <strong>{activeRequest?.requesterEmail}</strong>?
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              If past orders exist, profile PII will be anonymized while order transaction records will be retained for statutory tax compliance. If no orders exist, the profile will be deleted.
            </p>
          </div>
        }
        confirmLabel="Erase Data"
        pending={eraseMutation.isPending}
        onConfirm={() => activeRequest && eraseMutation.mutate({ id: activeRequest.id })}
      />

      <ConfirmDialog
        open={confirmAction === "withdraw"}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title="Withdraw Marketing Consent"
        description={
          <p>
            Record an immediate consent withdrawal and unsubscribe <strong>{activeRequest?.requesterEmail}</strong> from all promotional and newsletter communications?
          </p>
        }
        confirmLabel="Confirm Unsubscribe"
        pending={withdrawMutation.isPending}
        onConfirm={() => activeRequest && withdrawMutation.mutate({ id: activeRequest.id })}
      />
    </SettingsPageFrame>
  );
}
