import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { AlertTriangle } from "lucide-react";
import { Button, EmptyState, FormSkeleton, InfoTip, Input, PageSkeleton, Switch, Textarea, toast } from "@bs/ui";
import { DEFAULT_DIGITAL_CONSENT, DIGITAL_MAX_ACCESS_DAYS, DIGITAL_MAX_DOWNLOAD_LIMIT, type DigitalSettings } from "@bs/contracts/digital";
import { HeaderActions, SettingsCard, SettingsPageFrame, useUnsavedGuard } from "../../../components/settings/settings-page.tsx";
import PolicyRichEditor from "../../../components/policy-rich-editor.tsx";
import type { PolicyBlock } from "@bs/contracts";
import { errorMessage } from "../../../lib/errors.ts";
import { orpc } from "../../../lib/orpc.ts";

export const Route = createFileRoute("/_store/settings/digital")({
  pendingComponent: () => <PageSkeleton />,
  component: DigitalSettingsPage,
});

const TITLE = "Digital products";
const DESCRIPTION = "Defaults for downloads, access and the buyer's consent. Each product can override the limits.";

export function DigitalSettingsPage() {
  const query = useQuery(orpc.admin.digital.getSettings.queryOptions());
  if (query.data) return <DigitalSettingsForm initial={query.data} />;
  return (
    <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
      <SettingsCard>
        {query.isError ? (
          <EmptyState icon={AlertTriangle} title="Could not load digital product settings" description={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>Try again</Button>} />
        ) : (
          <FormSkeleton />
        )}
      </SettingsCard>
    </SettingsPageFrame>
  );
}

function Toggle({ id, label, tip, checked, onChange }: { id: string; label: string; tip: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-4">
      <span className="flex items-center gap-2">
        <label htmlFor={id} className="cursor-pointer text-sm font-medium text-foreground">
          {label}
        </label>
        <InfoTip>{tip}</InfoTip>
      </span>
      <Switch id={id} checked={checked} onCheckedChange={(v) => onChange(Boolean(v))} />
    </div>
  );
}

function formatMb(mb: number): string {
  return mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB` : `${mb} MB`;
}

function UsageCard() {
  const usage = useQuery(orpc.admin.digital.usage.queryOptions());
  if (!usage.data) return null;
  const usedMb = Math.ceil(usage.data.usedBytes / (1024 * 1024));
  const pct = usage.data.limitMb > 0 ? Math.min(100, Math.round((usedMb / usage.data.limitMb) * 100)) : 0;
  return (
    <SettingsCard title="Storage" description="Files you sell are kept privately and counted against your plan.">
      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="text-foreground">
            {formatMb(usedMb)} of {formatMb(usage.data.limitMb)} used
          </span>
          <span className="text-muted-foreground">Largest file: {formatMb(usage.data.maxFileMb)}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Digital storage used">
          <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
        </div>
        {!usage.data.uploadsAvailable ? <p className="text-sm text-muted-foreground">File uploads are not switched on for this platform yet. You can still sell links, messages and licence keys.</p> : null}
      </div>
    </SettingsCard>
  );
}

function DigitalSettingsForm({ initial }: { initial: DigitalSettings }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(initial);
  const set = (patch: Partial<DigitalSettings>) => setForm((f) => ({ ...f, ...patch }));
  const [emailKey, setEmailKey] = useState(0);
  const emailBlocks = useMemo<PolicyBlock[]>(() => (initial.deliveryEmail.body?.blocks as PolicyBlock[] | undefined) ?? [], [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const guard = useUnsavedGuard(dirty);

  const update = useMutation(
    orpc.admin.digital.updateSettings.mutationOptions({
      onSuccess: () => {
        toast.success("Digital product settings saved");
        void queryClient.invalidateQueries({ queryKey: orpc.admin.digital.key() });
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    update.mutate(form);
  }

  const unlimitedDownloads = form.defaultDownloadLimit === null;
  const foreverAccess = form.defaultAccessDays === null;

  return (
    <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
      {guard}
      <HeaderActions>
        <Button type="submit" form="settings-digital" disabled={update.isPending || !dirty}>
          {update.isPending ? "Saving…" : "Save changes"}
        </Button>
      </HeaderActions>
      <form id="settings-digital" onSubmit={onSubmit} className="space-y-6">
        <SettingsCard title="Downloads and access" description="Applies to every digital product unless the product sets its own.">
          <div className="space-y-4">
            <Toggle id="digital-unlimited" label="Unlimited downloads" tip="Off: each file can be downloaded a set number of times per purchase. You can give a buyer more downloads from the order." checked={unlimitedDownloads} onChange={(v) => set({ defaultDownloadLimit: v ? null : 5 })} />
            {unlimitedDownloads ? null : (
              <div className="grid gap-1.5">
                <label htmlFor="digital-limit" className="flex items-center gap-2 text-sm font-medium text-foreground">
                  Downloads per file
                  <InfoTip>How many times a buyer can download each file.</InfoTip>
                </label>
                <Input id="digital-limit" type="number" inputMode="numeric" min={1} max={DIGITAL_MAX_DOWNLOAD_LIMIT} className="w-32" value={form.defaultDownloadLimit ?? 5} onChange={(e) => set({ defaultDownloadLimit: Math.max(1, Math.min(DIGITAL_MAX_DOWNLOAD_LIMIT, Number(e.target.value) || 1)) })} />
              </div>
            )}
            <Toggle id="digital-forever" label="Access never expires" tip="Off: access ends a number of days after payment. The buyer sees the date in their account." checked={foreverAccess} onChange={(v) => set({ defaultAccessDays: v ? null : 365 })} />
            {foreverAccess ? null : (
              <div className="grid gap-1.5">
                <label htmlFor="digital-days" className="text-sm font-medium text-foreground">
                  Days of access after payment
                </label>
                <Input id="digital-days" type="number" inputMode="numeric" min={1} max={DIGITAL_MAX_ACCESS_DAYS} className="w-32" value={form.defaultAccessDays ?? 365} onChange={(e) => set({ defaultAccessDays: Math.max(1, Math.min(DIGITAL_MAX_ACCESS_DAYS, Number(e.target.value) || 1)) })} />
              </div>
            )}
          </div>
        </SettingsCard>
        <SettingsCard title="At checkout" description="Digital items are paid online only and need a signed-in customer.">
          <div className="space-y-4">
            <Toggle id="digital-consent" label="Ask for consent" tip="The buyer ticks a box agreeing to immediate delivery and no returns. It is saved with the order. Keep it on if you sell to the UK or EU." checked={form.requireConsent} onChange={(requireConsent) => set({ requireConsent })} />
            {form.requireConsent ? (
              <div className="grid gap-1.5">
                <label htmlFor="digital-consent-text" className="text-sm font-medium text-foreground">
                  Consent wording
                </label>
                <Textarea id="digital-consent-text" rows={3} maxLength={300} placeholder={DEFAULT_DIGITAL_CONSENT} value={form.consentText} onChange={(e) => set({ consentText: e.target.value })} />
                <p className="text-xs text-muted-foreground">Leave empty to use the standard wording shown above.</p>
              </div>
            ) : null}
            <Toggle id="digital-email" label="Email the buyer when access is ready" tip="A short email with a link to the Downloads page in their account. Files are never attached." checked={form.emailOnDelivery} onChange={(emailOnDelivery) => set({ emailOnDelivery })} />
          </div>
        </SettingsCard>
        <SettingsCard title="Delivery email" description="The email buyers get when their digital purchase is ready. Leave it empty to use our standard wording.">
          <div className="space-y-4">
            <div className="grid gap-1.5">
              <label htmlFor="digital-email-subject" className="text-sm font-medium text-foreground">
                Subject
              </label>
              <Input id="digital-email-subject" maxLength={120} placeholder="Your download is ready (order {{order}})" value={form.deliveryEmail.subject} onChange={(e) => set({ deliveryEmail: { ...form.deliveryEmail, subject: e.target.value } })} />
            </div>
            <div className="grid gap-1.5">
              <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                Message
                <InfoTip>Replaces the opening text of the email. The list of items, the button to the buyer's downloads and the order summary are always added below it. Files and keys are never put in an email.</InfoTip>
              </span>
              <PolicyRichEditor compact placeholder="Write your own opening text, for example: Hi {{name}}, thank you for buying {{product}}." label="Delivery email message" initialBlocks={emailBlocks} resetKey={emailKey} onChange={(blocks) => set({ deliveryEmail: { ...form.deliveryEmail, body: blocks.length > 0 ? { v: 1, blocks } : null } })} />
              <p className="text-xs text-muted-foreground">
                Add the buyer's details by typing <code>{"{{name}}"}</code>, <code>{"{{order}}"}</code>, <code>{"{{product}}"}</code> or <code>{"{{store}}"}</code>. Links must start with https://.
              </p>
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!form.deliveryEmail.body && !form.deliveryEmail.subject}
                  onClick={() => {
                    set({ deliveryEmail: { subject: "", body: null } });
                    setEmailKey((k) => k + 1);
                  }}
                >
                  Use our standard wording
                </Button>
              </div>
            </div>
          </div>
        </SettingsCard>
        <UsageCard />
      </form>
    </SettingsPageFrame>
  );
}
