import { useStorefrontUrl } from "../lib/storefront-url.ts";
import { StoreNotifications } from "../components/notifications/StoreNotifications.tsx";
import { useEffect } from "react";
import { loadRuttlForStore } from "../lib/ruttl.ts";
import { useQuery } from "@tanstack/react-query";
import { Outlet, createFileRoute, redirect, useNavigate, useRouterState } from "@tanstack/react-router";
import { Puzzle, KeyRound, UserRound, Palette } from "lucide-react";
import {
  Avatar,
  AvatarFallback,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  EmptyState,
  PageContainer,
  PageSkeleton,
  SimpleSelect,
  ThemeToggle,
  type NavGroup,
} from "@bs/ui";
import { AppShell } from "@/components/app-shell";
import { GlobalSearch } from "../components/global-search.tsx";
import { hasPermission, type StorePermission } from "@bs/auth/permissions";
import { NAV, pagePermission } from "../lib/commands.ts";
import { visibleSettingsGroups } from "../components/settings/settings-nav.ts";
import { fetchMe, signOut } from "../lib/auth.ts";
import { orpc } from "../lib/orpc.ts";
import { appHref, appIcon, isAppOn } from "../lib/app-meta.ts";
import { getActiveStoreId, setActiveStoreId } from "../lib/session.ts";
import { clearSupportSession } from "../lib/support.ts";
import { ActivateStore } from "../components/billing/activate-store.tsx";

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
    const saved = getActiveStoreId();
    const store = me.stores.find((s) => s.tenantId === saved) ?? me.stores[0] ?? null;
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
  const canManageApps = (store?.permissions ?? []).includes("apps.manage");
  const appsQuery = useQuery({ ...orpc.admin.apps.list.queryOptions(), enabled: canManageApps, staleTime: 30_000 });
  const pinnedApps = (appsQuery.data ?? []).filter((a) => a.pinned && isAppOn(a) && appHref(a.key));

  const needed = pagePermission(pathname);

  async function onSignOut() {
    if (me.support) {
      clearSupportSession();
    } else {
      await signOut();
    }
    window.location.assign("/login");
  }

  if (!store) {
    return (
      <PageContainer size="small">
        <EmptyState
          title="No store access"
          description={`${me.user.email} is not a member of any store. Ask a store owner to invite you.`}
          action={<Button onClick={onSignOut}>Sign out</Button>}
        />
      </PageContainer>
    );
  }

  // A store that signed up with the free trial off opens only after its first payment.
  if (store.paymentRequired && !me.support) {
    return <ActivateStore storeName={store.name} onSignOut={onSignOut} />;
  }

  return (
    <>
      <AppShell
        brand={<span className="text-sm font-semibold">{store.name}</span>}
        groups={visibleNav(store.permissions).map((g) => {
          if (g.label === "Online Store" && storefrontUrl) return { ...g, external: { href: storefrontUrl, label: "View your store" } };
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
        topRight={
          <>
            <GlobalSearch
              storeId={store.tenantId}
              permissions={store.permissions}
              support={!!me.support}
              pinned={pinnedApps.map((a) => ({ key: a.key, name: a.name, href: appHref(a.key) as string }))}
              storefrontUrl={storefrontUrl}
              onSignOut={() => void onSignOut()}
            />
            {me.support || !store.permissions.includes("orders.read") ? null : <StoreNotifications canSeeActivity={store.permissions.includes("settings.read")} />}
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
            <span className="hidden text-sm text-muted-foreground sm:inline">{me.support ? `Support: ${me.user.email}` : null}</span>
            {me.support ? (
              <Button size="sm" variant="outline" onClick={onSignOut}>
                Leave support
              </Button>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      className="group flex items-center gap-2 rounded-full p-1 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label="User account menu"
                    >
                      <Avatar size="sm" className="border border-border-soft bg-muted">
                        <AvatarFallback className="bg-muted text-foreground font-semibold text-xs">{(me.user.name ?? me.user.email ?? "U").slice(0, 2).toUpperCase()}</AvatarFallback>
                      </Avatar>
                    </button>
                  }
                />
                <DropdownMenuContent align="end" className="w-56 p-1.5 shadow-lg">
                  <DropdownMenuLabel className="px-2 py-1.5 text-xs">
                    <p className="font-semibold text-foreground truncate">{me.user.name || store.name}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{me.user.email}</p>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => void navigate({ to: "/account" })}>
                    <UserRound className="size-3.5 mr-2" />
                    <span>My account</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void navigate({ to: "/account", search: { tab: "security" } })}>
                    <KeyRound className="size-3.5 mr-2" />
                    <span>Password and security</span>
                  </DropdownMenuItem>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <Palette className="size-3.5 mr-2" />
                      <span>Theme</span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-36 p-1">
                      <ThemeToggle variant="menu" />
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={onSignOut}>
                    <span>Sign out</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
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
