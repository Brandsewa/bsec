import { must } from "../../../components/b2b/b2b-parts.tsx";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { Button, Checkbox, EmptyState, Field, FieldLabel, FormSkeleton, PageSkeleton, SimpleSelect, Textarea, toast } from "@bs/ui";
import type { B2bBalanceDue, B2bSettingsData } from "@bs/contracts";
import { LabeledInput, toCount } from "../../../components/b2b/b2b-parts.tsx";
import { SettingsCard, SettingsPageFrame, useUnsavedGuard } from "../../../components/settings/settings-page.tsx";
import { B2bPlanNotice } from "../../../components/b2b/plan-notice.tsx";
import { orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";

export const Route = createFileRoute("/_store/settings/b2b")({
  pendingComponent: () => <PageSkeleton />,
  component: B2bSettingsPage,
});

const TITLE = "B2B settings";
const DESCRIPTION = "Trade ordering, payment terms, how buyers pay and the claim window.";

function B2bSettingsPage() {
  const query = useQuery(orpc.admin.b2b.settings.get.queryOptions({}));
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
          <EmptyState icon={AlertTriangle} title="Could not load B2B settings" description={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>Try again</Button>} />
        </SettingsCard>
      </SettingsPageFrame>
    );
  }
  if (!query.data.planIncluded) {
    return (
      <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
        <B2bPlanNotice />
      </SettingsPageFrame>
    );
  }
  return <SettingsForm key={query.dataUpdatedAt} initial={query.data} />;
}

const BALANCE: Array<{ value: B2bBalanceDue; label: string }> = [
  { value: "before_dispatch", label: "Before dispatch" },
  { value: "on_delivery", label: "On delivery" },
  { value: "after_delivery", label: "Days after delivery" },
  { value: "after_invoice", label: "Days after invoice" },
];

function SettingsForm({ initial }: { initial: B2bSettingsData }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(initial);
  const [claimDays, setClaimDays] = useState(String(initial.claimWindowDays));
  const [validity, setValidity] = useState(String(initial.validityDays));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || claimDays !== String(initial.claimWindowDays) || validity !== String(initial.validityDays);
  const guard = useUnsavedGuard(dirty);
  const save = useMutation(
    orpc.admin.b2b.settings.save.mutationOptions({
      onSuccess: () => {
        toast.success("B2B settings saved");
        void queryClient.invalidateQueries({ queryKey: orpc.admin.b2b.key() });
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );
  const set = (patch: Partial<B2bSettingsData>) => setForm((f) => ({ ...f, ...patch }));
  const term = (id: string, patch: Partial<B2bSettingsData["paymentTerms"][number]>) => set({ paymentTerms: form.paymentTerms.map((t) => (t.id === id ? { ...t, ...patch } : t)) });

  function submit(e: FormEvent) {
    e.preventDefault();
    const claim = toCount(claimDays);
    const valid = toCount(validity);
    if (claim === null || valid === null) return void toast.error("Days must be whole numbers");
    save.mutate({ ...form, claimWindowDays: claim, validityDays: valid });
  }

  return (
    <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
      {guard}
      <form onSubmit={submit} className="space-y-4">
        <SettingsCard>
          <label className="flex items-start gap-3 text-sm">
            <Checkbox checked={form.enabled} onCheckedChange={(v) => set({ enabled: v === true })} />
            <span>
              <span className="font-medium">Take trade orders on your store</span>
              <span className="block text-muted-foreground">Buyers you add to a company see their prices under Trade orders in their account.</span>
            </span>
          </label>
        </SettingsCard>

        <SettingsCard>
          <h2 className="mb-1 text-sm font-semibold">Payment terms</h2>
          <p className="mb-3 text-xs text-muted-foreground">Offered when you prepare a sales order. Advance 100% means paid in full before dispatch; 0% means credit or cash on delivery.</p>
          <div className="space-y-3">
            {form.paymentTerms.map((t) => (
              <div key={t.id} className="grid items-end gap-2 border-b border-border/60 pb-3 sm:grid-cols-[1.4fr_6rem_1fr_6rem_auto]">
                <LabeledInput label="Name" value={t.name} onChange={(v) => term(t.id, { name: v })} />
                <LabeledInput label="Advance %" inputMode="numeric" value={String(t.advancePercent)} onChange={(v) => term(t.id, { advancePercent: Math.min(100, toCount(v) ?? 0) })} />
                <Field>
                  <FieldLabel htmlFor={`due-${t.id}`}>Balance due</FieldLabel>
                  <SimpleSelect id={`due-${t.id}`} value={t.balanceDue} onChange={(v) => term(t.id, { balanceDue: v as B2bBalanceDue })} options={BALANCE} />
                </Field>
                <LabeledInput label="Days" inputMode="numeric" value={String(t.balanceDays)} onChange={(v) => term(t.id, { balanceDays: Math.min(365, toCount(v) ?? 0) })} />
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${t.name}`} disabled={form.paymentTerms.length === 1} onClick={() => {
                  const rest = form.paymentTerms.filter((x) => x.id !== t.id);
                  set({ paymentTerms: rest, defaultTermId: form.defaultTermId === t.id ? must(rest[0]).id : form.defaultTermId });
                }}>
                  <Trash2 aria-hidden />
                </Button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
            <Button type="button" variant="outline" size="sm" onClick={() => set({ paymentTerms: [...form.paymentTerms, { id: `term-${Date.now()}`, name: "New term", advancePercent: 0, balanceDue: "after_invoice", balanceDays: 15 }] })}>
              <Plus aria-hidden /> Add a term
            </Button>
            <Field className="w-64">
              <FieldLabel htmlFor="default-term">Default term</FieldLabel>
              <SimpleSelect id="default-term" value={form.defaultTermId} onChange={(v) => set({ defaultTermId: v })} options={form.paymentTerms.map((t) => ({ value: t.id, label: t.name }))} />
            </Field>
          </div>
        </SettingsCard>

        <SettingsCard>
          <h2 className="mb-3 text-sm font-semibold">How buyers pay</h2>
          <div className="flex flex-wrap gap-5 text-sm">
            <label className="flex items-center gap-2"><Checkbox checked={form.allowOnline} onCheckedChange={(v) => set({ allowOnline: v === true })} /> Online (your Razorpay account, set up in Settings, Payments)</label>
            <label className="flex items-center gap-2"><Checkbox checked={form.allowBankTransfer} onCheckedChange={(v) => set({ allowBankTransfer: v === true })} /> Bank transfer</label>
          </div>
          <Field className="mt-3">
            <FieldLabel htmlFor="bank-details">Bank details shown to buyers</FieldLabel>
            <Textarea id="bank-details" rows={4} value={form.bankDetails} onChange={(e) => set({ bankDetails: e.target.value })} placeholder={"Account name\nAccount number\nIFSC\nUPI ID"} />
          </Field>
        </SettingsCard>

        <SettingsCard>
          <div className="grid gap-3 sm:grid-cols-2">
            <LabeledInput label="Claim window after delivery (days)" inputMode="numeric" value={claimDays} onChange={setClaimDays} hint="How long a buyer has to report damaged or missing goods." />
            <LabeledInput label="Sales order validity (days)" inputMode="numeric" value={validity} onChange={setValidity} />
          </div>
        </SettingsCard>

        <div className="flex justify-end">
          <Button type="submit" disabled={save.isPending || !dirty}>{save.isPending ? "Saving..." : "Save"}</Button>
        </div>
      </form>
    </SettingsPageFrame>
  );
}
