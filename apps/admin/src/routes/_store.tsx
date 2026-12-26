import { useStorefrontUrl } from "../lib/storefront-url.ts";
import { StoreNotifications } from "../components/notifications/StoreNotifications.tsx";
import { useEffect } from "react";
import { loadRuttlForStore } from "../lib/ruttl.ts";
import { useQuery } from "@tanstack/react-query";
import { Outlet, createFileRoute, redirect, useNavigate, useRouterState } from "@tanstack/react-router";
import { Puzzle } from "lucide-react";
import {
  Button,
  EmptyState,
  PageContainer,
  PageSkeleton,
  SimpleSelect,
  type NavGroup,
} from "@bs/ui";
import { AppShell } from "@/components/app-shell";
import { AccountMenu } from "../components/account/account-menu.tsx";
import { TrialCard } from "../components/billing/trial-card.tsx";
import { apiBase } from "../lib/config.ts";
import { GlobalSearch } from "../components/global-search.tsx";
import { WhatsNewButton } from "../components/whats-new.tsx";
import { PendingItems } from "../components/home/pending-items.tsx";
import { hasPermission, type StorePermission } from "@bs/auth/permissions";
import { NAV, pagePermission } from "../lib/commands.ts";
import { visibleSettingsGroups } from "../components/settings/settings-nav.ts";
import { fetchMe, signOut } from "../lib/auth.ts";
import { disablePush, syncPush } from "../lib/push.ts";
import { orpc } from "../lib/orpc.ts";
import { appHref, appIcon, isAppOn } from "../lib/app-meta.ts";
import { getActiveStoreId, setActiveStoreId } from "../lib/session.ts";
import { clearSupportSession } from "../lib/support.ts";
import { ActivateStore } from "../components/billing/activate-store.tsx";
import { ClosedStore } from "../components/store-closure/closed-store.tsx";

/** Settings opens for anyone with at least one section, landing on the first one they may open (ADR-058). */
function settingsHref(permissions: readonly string[]): string | undefined {
  return visibleSettingsGroups(permissions)[0]?.items[0]?.href;
}

function visibleNav(permissions: readonly string[]): NavGroup[] {
  const settings = settingsHref(permissions);
  return NAV
    .map((g) => ({
      ...(g.label ? { label: g.label } : {}),
      ...(g.icon ? { icon: g.icon } : {}),
      items: g.items
        .filter((i) => (i.href === "/settings" ? Boolean(settings) : !i.perm || hasPermission(permissions, i.perm as StorePermission)))
        .map(({ label, href, icon }) => ({ label, href: href === "/settings" ? (settings ?? href) : href, icon })),
    }))
    .filter((g) => g.items.length > 0);
}

export const Route = createFileRoute("/_store")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.fetchQuery({ queryKey: ["me"], queryFn: fetchMe, staleTime: 60_000 });
    if (!me) throw redirect({ to: "/login" });
    // A link from signup or "Welcome back" names the store to open (?store=<address or id>); it wins over the last one used.
    const asked = typeof window === "undefined" || me.support ? null : new URLSearchParams(window.location.search).get("store");
    const saved = getActiveStoreId();
    const store = (asked ? me.stores.find((s) => s.slug === asked || s.tenantId === asked) : undefined) ?? me.stores.find((s) => s.tenantId === saved) ?? me.stores[0] ?? null;
    // A support session never overwrites the store the signed-in user last chose.
    if (store && !me.support) setActiveStoreId(store.tenantId);
    return { me, store };
  },
  pendingComponent: () => <PageSkeleton />,
  component: StoreShell,
});

function StoreShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { me, store } = Route.useRouteContext();
  const navigate = useNavigate();
  const storefrontUrl = useStorefrontUrl();
  useEffect(() => loadRuttlForStore(storefrontUrl), [storefrontUrl]);
  useEffect(() => {
    if (!me.support) void syncPush().catch(() => undefined);
  }, [me.support]);
  const canManageApps = (store?.permissions ?? []).includes("apps.manage");
  const appsQuery = useQuery({ ...orpc.admin.apps.list.queryOptions(), enabled: canManageApps, staleTime: 30_000 });
  const pinnedApps = (appsQuery.data ?? []).filter((a) => a.pinned && isAppOn(a) && appHref(a.key));

  const needed = pagePermission(pathname);

  async function onSignOut() {
    if (me.support) {
      clearSupportSession();
    } else {
      // A signed-out phone must stop receiving alerts.
      await disablePush().catch(() => undefined);
      await signOut();
    }
    window.location.assign("/login");
  }

  if (!store) {
    return (
      <PageContainer size="small">
        <EmptyState
          title="You do not have a store yet"
          description={`${me.user.email} is signed in but is not a member of any store. Create your own store, or ask a store owner to invite you.`}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button nativeButton={false} render={<a href={`${apiBase()}/get-started`} />}>Create your store</Button>
              <Button variant="outline" onClick={onSignOut}>Sign out</Button>
            </div>
          }
        />
      </PageContainer>
    );
  }

  // The owner closed the store (ADR-075): only the closed screen, billing and the account page open.
  if (store.status === "closed" && !me.support && pathname !== "/settings/plan-and-billing" && pathname !== "/account") {
    return (
      <ClosedStore
        onSignOut={() => void onSignOut()}
        onBilling={() => void navigate({ to: "/settings/plan-and-billing" })}
        stores={me.stores}
        activeStoreId={store.tenantId}
        onSwitchStore={(id) => {
          setActiveStoreId(id);
          window.location.assign("/");
        }}
      />
    );
  }

  // A store that signed up with the free trial off opens only after its first payment.
  if (store.paymentRequired && !me.support && store.status !== "closed") {
    return <ActivateStore storeName={store.name} onSignOut={onSignOut} />;
  }

  return (
    <>
      <AppShell
        brand={<span className="block truncate text-sm font-semibold">{store.name}</span>}
        hideBrandOnMobile={me.stores.length > 1}
        storeUrl={storefrontUrl}
        onSignOut={me.support ? undefined : () => void onSignOut()}
        groups={visibleNav(store.permissions).map((g) => {
          // Pinned apps sit under Apps; with none pinned the group stays a single "Apps" link.
          if (g.label === "Apps" && pinnedApps.length > 0) {
            return {
              ...g,
              items: [
                { label: "All apps", href: "/apps", icon: Puzzle },
                ...pinnedApps.map((a) => ({ label: a.name, href: appHref(a.key) as string, icon: appIcon(a.icon) })),
              ],
            };
          }
          return g;
        })}
        activeHref={pathname}
        banner={
          me.support ? (
            <div
              role="alert"
              data-testid="support-banner"
              className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-2 bg-amber-500 px-4 py-2 text-sm font-medium text-black"
            >
              <span>
                PLATFORM SUPPORT SESSION · {me.support.scope === "write" ? "read & WRITE access" : "read-only"} · ticket {me.support.ticketRef} · ends{" "}
                {new Date(me.support.expiresAt).toLocaleTimeString()} · everything you do here is recorded
              </span>
              <Button size="sm" variant="outline" onClick={onSignOut}>
                Leave support mode
              </Button>
            </div>
          ) : undefined
        }
        account={
          me.support ? undefined : <TrialCard />
        }
        topCenter={
          <GlobalSearch
            storeId={store.tenantId}
            permissions={store.permissions}
            support={!!me.support}
            pinned={pinnedApps.map((a) => ({ key: a.key, name: a.name, href: appHref(a.key) as string }))}
            storefrontUrl={storefrontUrl}
            onSignOut={() => void onSignOut()}
          />
        }
        topRight={
          <>
            {me.support ? null : <PendingItems />}
            {me.stores.length > 1 ? (
              <SimpleSelect
                ariaLabel="Switch store"
                className="h-8 w-32 sm:w-44"
                value={store.tenantId}
                onChange={(id) => {
                  setActiveStoreId(id);
                  window.location.assign("/");
                }}
                options={me.stores.map((s) => ({ value: s.tenantId, label: s.name }))}
              />
            ) : null}
            {me.support ? null : <WhatsNewButton />}
            {me.support || !store.permissions.includes("orders.read") ? null : <StoreNotifications canSeeActivity={store.permissions.includes("settings.read")} />}
            <span className="hidden text-sm text-muted-foreground sm:inline">{me.support ? `Support: ${me.user.email}` : null}</span>
            {me.support ? (
              <Button size="sm" variant="outline" onClick={onSignOut}>
                Leave support
              </Button>
            ) : null}
            <AccountMenu
              name={me.user.name}
              email={me.user.email}
              showSettings={visibleNav(store.permissions).some((g) => g.items.some((i) => i.href === "/settings"))}
              support={!!me.support}
            />
          </>
        }
      >
        {needed && !hasPermission(store.permissions, needed) ? (
          <PageContainer size="small">
            <EmptyState title="You do not have access to this page" description="Ask the store owner or an admin if your role should include it." />
          </PageContainer>
        ) : (
          <Outlet />
        )}
      </AppShell>
    </>
  );
}
