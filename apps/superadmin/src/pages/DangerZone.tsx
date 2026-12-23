import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, EmptyState, PageBreadcrumbs, PageContainer, PageHeader, toast } from "@bs/ui";
import { PageState } from "../components/page-state.tsx";
import { TypedConfirm } from "../components/typed-confirm.tsx";
import { client } from "../lib/orpc.ts";
import { messageOf } from "../lib/errors.ts";
import { plural } from "../lib/format.ts";
import { useHasRole } from "../lib/user-context.tsx";

/** What a platform reset would remove. Only the owner may ask, and the server switch decides whether it can run at all. */
export function useResetPreview() {
  const isOwner = useHasRole("platform_owner");
  return useQuery({ queryKey: ["platform", "reset-preview"], queryFn: () => client.tenants.resetPreview(), enabled: isOwner });
}

/** Deletes every store. Reached from Health & queues only while PLATFORM_RESET_ENABLED is on (docs/SUPERADMIN-IMPROVEMENT-PLAN.md S5). */
export function DangerZone() {
  const isOwner = useHasRole("platform_owner");
  const preview = useResetPreview();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function reset(stores: number, phrase: string) {
    setBusy(true);
    try {
      const res = await client.tenants.resetAll({ confirmation: phrase, expectedStores: stores });
      toast.success(`Deleted ${plural(res.storesDeleted, "store")} and ${plural(res.usersDeleted, "account")}`);
      setOpen(false);
    } catch (err) {
      toast.error(messageOf(err, "Could not reset the platform"));
    } finally {
      setBusy(false);
      void preview.refetch();
    }
  }

  const header = (
    <>
      <PageBreadcrumbs items={[{ label: "Health & queues", href: "/system" }, { label: "Danger zone" }]} />
      <PageHeader title="Danger zone" description="Actions that remove data from the whole platform." />
    </>
  );
  if (!isOwner) {
    return (
      <PageContainer size="small">
        {header}
        <EmptyState title="Platform owner only" description="Only the platform owner can use this page." />
      </PageContainer>
    );
  }
  return (
    <PageState query={preview} what="the danger zone">
      {(p) => (
        <PageContainer size="small">
          {header}
          {!p.enabled ? (
            <EmptyState title="Reset is switched off" description="It can only run while PLATFORM_RESET_ENABLED=true is set on the platform service. Leave it off on a live platform." />
          ) : (
            <section className="grid gap-4 rounded-lg border border-destructive/40 bg-card p-5">
              <div>
                <h2 className="text-sm font-semibold text-destructive">Delete every store</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Removes all store data, files, custom domains, subscriptions, invoices and accounts for good. Staff logins, plans, themes, feature flags and settings stay.
                </p>
              </div>
              <p className="text-sm text-foreground">
                {plural(p.stores.length, "store")}, {plural(p.usersToDelete, "account")} and {plural(p.signupLeads, "signup")} would be deleted. {plural(p.staffKept, "staff login")} would stay.
              </p>
              <ul className="max-h-48 overflow-auto rounded-md bg-muted p-3 text-xs">
                {p.stores.map((s) => (
                  <li key={s.id}>
                    {s.slug} <span className="text-muted-foreground">({s.status})</span>
                  </li>
                ))}
              </ul>
              <div>
                <Button size="sm" variant="destructive" onClick={() => setOpen(true)}>
                  Delete every store
                </Button>
              </div>
            </section>
          )}
          <TypedConfirm
            open={open}
            onClose={() => setOpen(false)}
            title="Delete every store?"
            description={`${plural(p.stores.length, "store")} and ${plural(p.usersToDelete, "account")} will be deleted for good. This cannot be undone.`}
            phrase={p.phrase}
            confirmLabel="Delete everything"
            pending={busy}
            onConfirm={() => void reset(p.stores.length, p.phrase)}
          />
        </PageContainer>
      )}
    </PageState>
  );
}
