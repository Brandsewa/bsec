import { useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button, PageContainer, PageSkeleton, SectionCard, SimpleSelect, toast } from "@bs/ui";
import { orpc } from "../../lib/orpc.ts";
import { errorMessage } from "../../lib/errors.ts";

const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

/**
 * Shown instead of the dashboard while the owner has closed the store (ADR-075): how long the data is kept, Reactivate and billing.
 * `onSignOut` and `onBilling` come from the shell; billing is the only other page that opens while the store is closed.
 */
export function ClosedStore({
  onSignOut,
  onBilling,
  stores,
  activeStoreId,
  onSwitchStore,
}: {
  onSignOut: () => void;
  onBilling: () => void;
  stores?: ReadonlyArray<{ tenantId: string; name: string }> | undefined;
  activeStoreId?: string | undefined;
  onSwitchStore?: ((tenantId: string) => void) | undefined;
}) {
  const query = useQuery(orpc.admin.storeClosure.get.queryOptions());
  const reactivate = useMutation(orpc.admin.storeClosure.reactivate.mutationOptions());
  const submittingRef = useRef(false);
  if (query.isPending) return <PageSkeleton />;

  const data = query.data;
  const closure = data?.closure;

  const handleReactivate = () => {
    if (submittingRef.current || reactivate.isPending) return;
    submittingRef.current = true;
    reactivate.mutate(undefined, {
      onSuccess: () => window.location.assign("/"),
      onError: (e) => {
        const msg = errorMessage(e);
        if (/not closed/i.test(msg)) {
          window.location.assign("/");
          return;
        }
        submittingRef.current = false;
        toast.error(msg);
      },
    });
  };

  return (
    <PageContainer size="small">
      <div className="space-y-4 py-10">
        {stores && stores.length > 1 && onSwitchStore ? (
          <div className="flex justify-end">
            <SimpleSelect
              ariaLabel="Switch store"
              className="h-8 w-52"
              value={activeStoreId ?? ""}
              onChange={onSwitchStore}
              options={stores.map((s) => ({ value: s.tenantId, label: s.name }))}
            />
          </div>
        ) : null}
        <SectionCard title="Your store is closed" {...(data ? { description: data.storeName } : {})}>
          <div className="space-y-3 text-sm text-muted-foreground">
            {query.isError ? (
              // Staff without access to settings only learn that the store is closed.
              <p>Ask the store owner: only they can reactivate it.</p>
            ) : closure ? (
              <>
                <p>Shoppers see a “store closed” page. Nothing is being sold and no marketing e-mail is sent.</p>
                <p>
                  Your data is kept until at least <strong className="text-foreground">{longDate(closure.retainUntil)}</strong> ({data.retentionDays} days from closing). You can reactivate on any day while it exists. Nothing is deleted automatically.
                </p>
                {data.isOwner && data.needsPlan ? <p className="text-foreground">Your plan has ended. Choose a plan and pay first, then reactivate.</p> : null}
                {!data.isOwner ? <p>Only the store owner can reactivate it.</p> : null}
              </>
            ) : (
              <p>This store is closed.</p>
            )}
          </div>
          {data?.isOwner ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button disabled={reactivate.isPending || data.needsPlan} onClick={handleReactivate}>
                {reactivate.isPending ? "Reactivating…" : "Reactivate store"}
              </Button>
              <Button variant="outline" onClick={onBilling}>
                {data.needsPlan ? "Choose a plan" : "Plan and billing"}
              </Button>
            </div>
          ) : null}
        </SectionCard>
        <button type="button" onClick={onSignOut} className="text-xs text-muted-foreground underline underline-offset-2">
          Sign out
        </button>
      </div>
    </PageContainer>
  );
}
