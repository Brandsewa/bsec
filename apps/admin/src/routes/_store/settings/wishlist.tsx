import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { AlertTriangle } from "lucide-react";
import { Button, EmptyState, FormSkeleton, InfoTip, PageSkeleton, SimpleSelect, Switch, toast } from "@bs/ui";
import type { WishlistSettings } from "@bs/contracts/wishlist";
import { HeaderActions, SettingsCard, SettingsPageFrame, useUnsavedGuard } from "../../../components/settings/settings-page.tsx";
import { errorMessage } from "../../../lib/errors.ts";
import { orpc } from "../../../lib/orpc.ts";

export const Route = createFileRoute("/_store/settings/wishlist")({
  pendingComponent: () => <PageSkeleton />,
  component: WishlistSettingsPage,
});

const TITLE = "Wishlist";
const DESCRIPTION = "Let shoppers save products and see what they are interested in.";

export function WishlistSettingsPage() {
  const query = useQuery(orpc.admin.wishlist.getSettings.queryOptions());
  if (query.data) return <WishlistSettingsForm initial={query.data} />;
  return (
    <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
      <SettingsCard>
        {query.isError ? (
          <EmptyState icon={AlertTriangle} title="Could not load wishlist settings" description={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>Try again</Button>} />
        ) : (
          <FormSkeleton />
        )}
      </SettingsCard>
    </SettingsPageFrame>
  );
}

function Toggle({ id, label, tip, checked, disabled, onChange }: { id: string; label: string; tip: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-4">
      <span className="flex items-center gap-2">
        <label htmlFor={id} className="cursor-pointer text-sm font-medium text-foreground">
          {label}
        </label>
        <InfoTip>{tip}</InfoTip>
      </span>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(Boolean(v))} />
    </div>
  );
}

function WishlistSettingsForm({ initial }: { initial: WishlistSettings }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(initial);
  const set = (patch: Partial<WishlistSettings>) => setForm((f) => ({ ...f, ...patch }));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const guard = useUnsavedGuard(dirty);

  const update = useMutation(
    orpc.admin.wishlist.updateSettings.mutationOptions({
      onSuccess: () => {
        toast.success("Wishlist settings saved");
        void queryClient.invalidateQueries({ queryKey: orpc.admin.wishlist.key() });
      },
      onError: (err) => toast.error(errorMessage(err)),
    }),
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    update.mutate(form);
  }

  return (
    <SettingsPageFrame title={TITLE} description={DESCRIPTION}>
      {guard}
      <HeaderActions>
        <Button type="submit" form="settings-wishlist" disabled={update.isPending || !dirty}>
          {update.isPending ? "Saving…" : "Save changes"}
        </Button>
      </HeaderActions>
      <form id="settings-wishlist" onSubmit={onSubmit} className="space-y-6">
        <SettingsCard title="Storefront" description="Heart buttons on products, a header link and a saved list page.">
          <div className="space-y-4">
            <Toggle id="wishlist-enabled" label="Let shoppers save products" tip="Guests keep their list in their browser; it moves to their account when they sign in." checked={form.enabled} onChange={(enabled) => set({ enabled })} />
            <div className="grid gap-1.5">
              <label htmlFor="wishlist-label" className="text-sm font-medium text-foreground">
                Name shoppers see
              </label>
              <SimpleSelect
                id="wishlist-label"
                className="w-full sm:w-64"
                value={form.label}
                options={[
                  { value: "wishlist", label: "Wishlist" },
                  { value: "favourites", label: "Favourites" },
                ]}
                onChange={(label) => set({ label: label as WishlistSettings["label"] })}
              />
            </div>
          </div>
        </SettingsCard>
        <SettingsCard title="Emails and sharing" description="Alert emails go only to customers who agreed to marketing, at most one a day.">
          <div className="space-y-4">
            <Toggle id="wishlist-restock" label="Back in stock emails" tip="Sent when a saved product that was sold out is available again." checked={form.backInStockAlerts} disabled={!form.enabled} onChange={(backInStockAlerts) => set({ backInStockAlerts })} />
            <Toggle id="wishlist-price" label="Price drop emails" tip="Sent when a saved product is at least 5% cheaper than when it was saved." checked={form.priceDropAlerts} disabled={!form.enabled} onChange={(priceDropAlerts) => set({ priceDropAlerts })} />
            <Toggle id="wishlist-sharing" label="Share links" tip="A signed-in customer can create a read-only link to their list. Names and contact details are not shown." checked={form.sharing} disabled={!form.enabled} onChange={(sharing) => set({ sharing })} />
          </div>
        </SettingsCard>
        <p className="text-sm text-muted-foreground">
          See which products are saved most in the{" "}
          <Link to="/saved-products" className="underline">
            saved products report
          </Link>
          .
        </p>
      </form>
    </SettingsPageFrame>
  );
}
