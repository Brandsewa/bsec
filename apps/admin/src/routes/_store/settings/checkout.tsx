import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { AlertTriangle, Clock, FileText, Mail, Phone, UserCheck } from "lucide-react";
import { EmptyState, FormSkeleton, PageSkeleton, toast } from "@bs/ui";
import { Button } from "@bs/ui";
import { Input } from "@bs/ui";
import { Switch } from "@bs/ui";
import { InfoTip } from "@bs/ui";
import { RECOVERY_PRESETS, RecoverySteps, recoveryStepOrderErrors } from "../../../components/abandoned/recovery-steps.tsx";
import { SimpleSelect } from "@bs/ui";
import { Field } from "@bs/ui";
import { HeaderActions, SettingsCard, SettingsNote, SettingsPageFrame, useUnsavedGuard } from "../../../components/settings/settings-page.tsx";
import { orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";
import type { AbandonedCheckoutStep, CheckoutSettings } from "@bs/contracts";

export const Route = createFileRoute("/_store/settings/checkout")({
  pendingComponent: () => <PageSkeleton />,
  component: CheckoutSettingsPage,
});

const TITLE = "Checkout settings";
const DESCRIPTION = "Manage customer contact fields, account requirements, and abandoned checkout recovery.";

/** Stores with reminders on but no steps saved send one after an hour; everyone else starts from the three presets. */
function startingSteps(s: CheckoutSettings): AbandonedCheckoutStep[] {
  if (s.abandoned.steps.length) return s.abandoned.steps;
  return s.abandoned.recoveryEnabled ? [{ delayHours: 1 }] : RECOVERY_PRESETS;
}

interface CheckoutFormState {
  guestCheckout: boolean;
  accountCreation: "none" | "after_completed_order";
  phoneRequired: boolean;
  addressLine2: "hidden" | "optional";
  companyName: "hidden" | "optional";
  marketingEmailEnabled: boolean;
  marketingEmailLabel: string;
  termsConsentEnabled: boolean;
  recoveryEnabled: boolean;
  steps: AbandonedCheckoutStep[];
  detectAfterMinutes: number;
  shippingTitle: string;
  shippingFreeLabel: string;
  paymentTitle: string;
}

export function CheckoutSettingsPage() {
  const query = useQuery(orpc.admin.checkoutSettings.get.queryOptions());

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
            title="Could not load checkout settings"
            description={errorMessage(query.error)}
            action={<Button onClick={() => void query.refetch()}>Try again</Button>}
          />
        </SettingsCard>
      </SettingsPageFrame>
    );
  }

  return <CheckoutSettingsForm initial={query.data} />;
}

function CheckoutSettingsForm({
  initial,
}: {
  initial: CheckoutSettings;
}) {
  const queryClient = useQueryClient();

  const [form, setForm] = useState<CheckoutFormState>({
    guestCheckout: initial.guestCheckout,
    accountCreation: initial.accountCreation,
    phoneRequired: initial.phoneRequired,
    addressLine2: initial.addressLine2,
    companyName: initial.companyName,
    marketingEmailEnabled: initial.marketingEmail.enabled,
    marketingEmailLabel: initial.marketingEmail.label,
    termsConsentEnabled: initial.termsConsent?.enabled === true,
    recoveryEnabled: initial.abandoned.recoveryEnabled,
    steps: startingSteps(initial),
    detectAfterMinutes: initial.abandoned.detectAfterMinutes,
    shippingTitle: initial.display.shippingTitle,
    shippingFreeLabel: initial.display.shippingFreeLabel,
    paymentTitle: initial.display.paymentTitle,
  });

  const dirty =
    form.guestCheckout !== initial.guestCheckout ||
    form.accountCreation !== initial.accountCreation ||
    form.phoneRequired !== initial.phoneRequired ||
    form.addressLine2 !== initial.addressLine2 ||
    form.companyName !== initial.companyName ||
    form.marketingEmailEnabled !== initial.marketingEmail.enabled ||
    form.marketingEmailLabel !== initial.marketingEmail.label ||
    form.termsConsentEnabled !== (initial.termsConsent?.enabled === true) ||
    form.recoveryEnabled !== initial.abandoned.recoveryEnabled ||
    form.detectAfterMinutes !== initial.abandoned.detectAfterMinutes ||
    JSON.stringify(form.steps) !== JSON.stringify(startingSteps(initial)) ||
    form.shippingTitle !== initial.display.shippingTitle ||
    form.shippingFreeLabel !== initial.display.shippingFreeLabel ||
    form.paymentTitle !== initial.display.paymentTitle;

  const guard = useUnsavedGuard(dirty);
  const [rawThreshold, setRawThreshold] = useState(String(initial.abandoned.detectAfterMinutes));
  const thresholdError = (() => {
    const trimmed = rawThreshold.trim();
    const n = Number(trimmed);
    if (!trimmed || !Number.isInteger(n)) return "Enter a whole number between 15 and 10,080.";
    if (n < 15 || n > 10080) return "Enter a number between 15 and 10,080 minutes.";
    return "";
  })();
  const stepOrderError = form.recoveryEnabled && recoveryStepOrderErrors(form.steps).some(Boolean);

  const update = useMutation(
    orpc.admin.checkoutSettings.update.mutationOptions({
      onSuccess: () => {
        toast.success("Checkout settings saved");
        void queryClient.invalidateQueries({ queryKey: orpc.admin.checkoutSettings.key() });
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (thresholdError || stepOrderError) {
      toast.error(thresholdError || "Fix the reminder times before saving.");
      return;
    }
    update.mutate({
      guestCheckout: form.guestCheckout,
      accountCreation: form.accountCreation,
      phoneRequired: form.phoneRequired,
      addressLine2: form.addressLine2,
      companyName: form.companyName,
      marketingEmail: {
        enabled: form.marketingEmailEnabled,
        label: form.marketingEmailLabel,
      },
      termsConsent: { enabled: form.termsConsentEnabled },
      abandoned: {
        recoveryEnabled: form.recoveryEnabled,
        detectAfterMinutes: form.detectAfterMinutes,
        steps: form.steps,
      },
      display: {
        shippingTitle: form.shippingTitle.trim() || "Shipping Method",
        shippingFreeLabel: form.shippingFreeLabel.trim() || "Free",
        paymentTitle: form.paymentTitle.trim() || "Payment Method",
      },
      expectedUpdatedAt: initial.updatedAt,
    });
  }

  return (
    <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
      {guard}
      <HeaderActions>
        <Button
          type="submit"
          form="settings-checkout"
          disabled={update.isPending || !dirty}
        >
          {update.isPending ? "Saving…" : "Save changes"}
        </Button>
      </HeaderActions>

      <form id="settings-checkout" onSubmit={onSubmit} className="space-y-4">
        <SettingsCard
          title="Customer accounts & contact"
          description="Account requirements, phone verification, and form field display"
        >
          <div className="grid gap-3 xl:grid-cols-2">
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
              <div className="space-y-0.5">
                <label htmlFor="guest-checkout" className="text-sm font-medium text-foreground cursor-pointer flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-muted-foreground" />
                  Allow guest checkout
                </label>
                <p className="text-xs text-muted-foreground">
                  Customers can check out with just an email address without creating a password or signing in first.
                </p>
              </div>
              <Switch
                id="guest-checkout"
                checked={form.guestCheckout}
                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, guestCheckout: Boolean(checked) }))}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
              <div className="space-y-0.5">
                <label htmlFor="phone-required" className="text-sm font-medium text-foreground cursor-pointer flex items-center gap-2">
                  <Phone className="h-4 w-4 text-muted-foreground" />
                  Require phone number at checkout
                </label>
                <p className="text-xs text-muted-foreground">
                  Require a mobile phone number for shipping updates and courier delivery verification. Always required for Cash on Delivery (COD).
                </p>
              </div>
              <Switch
                id="phone-required"
                checked={form.phoneRequired}
                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, phoneRequired: Boolean(checked) }))}
              />
            </div>

            <div className="grid gap-4 pt-1 sm:grid-cols-3 xl:col-span-2">
              <Field
                id="accountCreation"
                label="Account creation prompt"
                hint="When to encourage customers to create an account."
              >
                <SimpleSelect
                  value={form.accountCreation}
                  onChange={(val) => setForm((prev) => ({ ...prev, accountCreation: val as "none" | "after_completed_order" }))}
                  options={[
                    { value: "after_completed_order", label: "On order confirmation page" },
                    { value: "none", label: "Do not prompt" },
                  ]}
                />
              </Field>

              <Field
                id="addressLine2"
                label="Apartment, suite, unit (Line 2)"
                hint="Visibility of optional address details on shipping form."
              >
                <SimpleSelect
                  value={form.addressLine2}
                  onChange={(val) => setForm((prev) => ({ ...prev, addressLine2: val as "hidden" | "optional" }))}
                  options={[
                    { value: "optional", label: "Optional (recommended)" },
                    { value: "hidden", label: "Hidden" },
                  ]}
                />
              </Field>

              <Field
                id="companyName"
                label="Company name"
                hint="Visibility of company / business field."
              >
                <SimpleSelect
                  value={form.companyName}
                  onChange={(val) => setForm((prev) => ({ ...prev, companyName: val as "hidden" | "optional" }))}
                  options={[
                    { value: "hidden", label: "Hidden (default)" },
                    { value: "optional", label: "Optional" },
                  ]}
                />
              </Field>
            </div>
          </div>
        </SettingsCard>

        <SettingsCard
          title="Checkout wording"
          description="The headings shoppers read in the shipping and payment steps."
        >
          <SettingsNote>Each shipping option's name and description are edited under Settings, Shipping. Payment option text and card logos are edited on the gateway, under Settings, Payments.</SettingsNote>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="shippingTitle" label="Shipping section heading" hint="Shown above the shipping options.">
              <Input id="shippingTitle" value={form.shippingTitle} maxLength={80} onChange={(e) => setForm((prev) => ({ ...prev, shippingTitle: e.target.value }))} />
            </Field>
            <Field id="shippingFreeLabel" label="Free shipping label" hint="Shown instead of a price when shipping costs nothing.">
              <Input id="shippingFreeLabel" value={form.shippingFreeLabel} maxLength={40} onChange={(e) => setForm((prev) => ({ ...prev, shippingFreeLabel: e.target.value }))} />
            </Field>
            <Field id="paymentTitle" label="Payment section heading" hint="Shown above the payment options.">
              <Input id="paymentTitle" value={form.paymentTitle} maxLength={80} onChange={(e) => setForm((prev) => ({ ...prev, paymentTitle: e.target.value }))} />
            </Field>
          </div>
        </SettingsCard>

        <SettingsCard
          title="Consent at checkout"
          description="Terms agreement and promotional marketing opt-in options"
        >
          <div className="grid items-start gap-3 xl:grid-cols-2">
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
              <div className="space-y-0.5">
                <label htmlFor="terms-consent" className="text-sm font-medium text-foreground cursor-pointer flex items-center gap-2">
                  <FileText className="h-4 w-4 text-muted-foreground" />
                  Require agreement to Terms
                </label>
                <p className="text-xs text-muted-foreground">
                  Customers must tick a box agreeing to your Terms and Conditions, and to receive order emails, before they can place an order. Publish your Terms policy first (Settings, Policies).
                </p>
              </div>
              <Switch
                id="terms-consent"
                checked={form.termsConsentEnabled}
                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, termsConsentEnabled: Boolean(checked) }))}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
              <div className="space-y-0.5">
                <label htmlFor="marketing-enabled" className="text-sm font-medium text-foreground cursor-pointer flex items-center gap-2">
                  <Mail className="h-4 w-4 text-muted-foreground" />
                  Email marketing opt-in checkbox
                </label>
                <p className="text-xs text-muted-foreground">
                  Display an opt-in checkbox during checkout for store updates and promotional discounts.
                </p>
              </div>
              <Switch
                id="marketing-enabled"
                checked={form.marketingEmailEnabled}
                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, marketingEmailEnabled: Boolean(checked) }))}
              />
            </div>

            {form.marketingEmailEnabled && (
              <div className="rounded-lg border border-border/60 bg-muted/20 p-3 xl:col-span-2">
                <Field
                  id="marketing-label"
                  label="Opt-in checkbox label"
                  hint="The text customers read before consenting."
                >
                  <Input
                    id="marketing-label"
                    value={form.marketingEmailLabel}
                    maxLength={120}
                    onChange={(e) => setForm((prev) => ({ ...prev, marketingEmailLabel: e.target.value }))}
                  />
                </Field>
              </div>
            )}
          </div>
        </SettingsCard>

        <SettingsCard
          title="Abandoned checkouts"
          description="Email shoppers who leave with items in their cart"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
              <div className="space-y-0.5">
                <label htmlFor="recovery-enabled" className="text-sm font-medium text-foreground cursor-pointer flex items-center gap-2">
                  <Mail className="h-4 w-4 text-muted-foreground" />
                  Send automatic recovery emails
                  <InfoTip>
                    Emails go only to shoppers who left an email address, and only for carts left after you turn this on. Reminders stop
                    when they order, and every email has a link to stop them.
                  </InfoTip>
                </label>
                <p className="text-xs text-muted-foreground">Each email has a button that brings their cart back, on any device.</p>
              </div>
              <Switch
                id="recovery-enabled"
                checked={form.recoveryEnabled}
                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, recoveryEnabled: Boolean(checked) }))}
              />
            </div>

            <div className="grid gap-2 sm:grid-cols-2 sm:items-center">
              <div>
                <label htmlFor="detectAfterMinutes" className="text-sm font-medium text-foreground">
                  Abandonment threshold
                </label>
                <p className="text-xs text-muted-foreground">
                  Inactivity delay before checkout is marked abandoned (15 to 10,080 minutes)
                </p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-start sm:justify-end gap-2">
                  <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
                  <Input
                    id="detectAfterMinutes"
                    type="number"
                    min={15}
                    max={10080}
                    step={1}
                    className="w-28 text-right"
                    aria-invalid={Boolean(thresholdError) || undefined}
                    aria-describedby={thresholdError ? "detectAfterMinutes-err" : undefined}
                    value={rawThreshold}
                    onChange={(e) => {
                      setRawThreshold(e.target.value);
                      const val = Number(e.target.value.trim());
                      if (Number.isInteger(val) && val >= 15 && val <= 10080) {
                        setForm((prev) => ({ ...prev, detectAfterMinutes: val }));
                      }
                    }}
                  />
                  <span className="text-xs text-muted-foreground w-12">mins</span>
                </div>
                {thresholdError ? <p id="detectAfterMinutes-err" role="alert" className="text-right text-xs text-destructive">{thresholdError}</p> : null}
              </div>
            </div>

            {form.recoveryEnabled ? <RecoverySteps steps={form.steps} onChange={(steps) => setForm((prev) => ({ ...prev, steps }))} /> : null}
          </div>
        </SettingsCard>
      </form>
    </SettingsPageFrame>
  );
}
