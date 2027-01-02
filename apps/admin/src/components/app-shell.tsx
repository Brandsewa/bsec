import { Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { orpc } from "../lib/orpc.ts";
import { ChevronDown, ChevronsLeft, ChevronsRight, ExternalLink, LogOut } from "lucide-react";
import {
  cn,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
  TooltipProvider,
  type NavGroup,
} from "@bs/ui";
import { adminColorRule } from "../lib/admin-theme-tokens.ts";
import { MobileTabBar } from "./mobile/mobile-tab-bar.tsx";
import { SidebarBrand } from "./sidebar-brand.tsx";

/** The one item that matches the current path best (longest matching href), so /settings does not stay lit on /settings/taxes. */
function bestMatch(groups: NavGroup[], activeHref: string): string | undefined {
  let best: string | undefined;
  for (const g of groups) {
    for (const item of g.items) {
      const matches = activeHref === item.href || (item.href !== "/" && activeHref.startsWith(`${item.href}/`));
      if (matches && (best === undefined || item.href.length > best.length)) best = item.href;
    }
  }
  return best;
}

/** sidebar_state cookie is written by SidebarProvider; read it so a collapsed rail stays collapsed after reload. */
function savedOpen(): boolean {
  try {
    return !/(?:^|;\s*)sidebar_state=false/.test(document.cookie);
  } catch {
    return true;
  }
}

/**
 * Store admin shell with collapsible grouped navigation. Desktop: left rail that collapses to icons (Ctrl/Cmd+B or the rail edge).
 * Mobile: drawer opened from the header trigger.
 */

/** Applies the store's admin sidebar colours (Settings > Branding, or the dark default) as CSS variables, per colour mode. */
function useAdminDashboardColors() {
  const brand = useQuery(orpc.admin.branding.get.queryOptions());
  const colors = brand.data?.adminColors;
  const css = adminColorRule("html:root", colors?.light, "light") + adminColorRule('html:root[data-theme="dark"]', colors?.dark, "dark");
  useEffect(() => {
    const el = document.createElement("style");
    el.setAttribute("data-admin-colors", "");
    el.textContent = css;
    document.head.appendChild(el);
    return () => el.remove();
  }, [css]);
}

/**
 * The foot of the sidebar: Sign out on the left, collapse or expand on the right (stacked on the collapsed rail).
 * Phones close the sheet by tapping outside it, so they get Sign out only.
 */
function SidebarFoot({ onSignOut }: { onSignOut?: (() => void) | undefined }) {
  const { state, toggleSidebar } = useSidebar();
  const Icon = state === "collapsed" ? ChevronsRight : ChevronsLeft;
  const label = state === "collapsed" ? "Expand sidebar" : "Collapse sidebar";
  const button = "flex h-8 cursor-pointer items-center justify-center gap-2 rounded-md text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";
  return (
    <div className="flex items-center justify-between gap-2 p-2 group-data-[collapsible=icon]:flex-col">
      {onSignOut ? (
        <button type="button" onClick={onSignOut} aria-label="Sign out" title="Sign out" className={`${button} min-w-8 px-2 text-xs group-data-[collapsible=icon]:px-0`}>
          <LogOut className="size-4" aria-hidden />
          <span className="group-data-[collapsible=icon]:hidden">Sign out</span>
        </button>
      ) : (
        <span />
      )}
      <button type="button" onClick={toggleSidebar} aria-label={label} title={label} className={`${button} size-8 max-md:hidden`}>
        <Icon className="size-4" aria-hidden />
      </button>
    </div>
  );
}

/** Pulls the search left by half the sidebar, so on wide screens it sits in the middle of the window, not of the page area. */
function CentredInWindow({ children }: { children: ReactNode }) {
  const { state } = useSidebar();
  return <div className={`ml-auto flex min-w-0 shrink items-center md:ml-0 md:flex-1 md:justify-start lg:justify-center xl:relative xl:flex-none xl:shrink-0 ${state === "collapsed" ? "xl:right-6" : "xl:right-26"}`}>{children}</div>;
}

export function AppShell({
  brand,
  hideBrandOnMobile = false,
  storeUrl,
  groups,
  activeHref,
  topCenter,
  onSignOut,
  topRight,
  account,
  banner,
  children,
}: {
  brand: ReactNode;
  /** Hide the mobile top-bar store name when a store switcher is already shown beside it. */
  hideBrandOnMobile?: boolean;
  /** The store's public address: an icon beside its name opens it. */
  storeUrl?: string | undefined;
  groups: NavGroup[];
  activeHref: string;
  /** Sits in the middle of the top bar on tablet and desktop (the search). */
  topCenter?: ReactNode;
  topRight?: ReactNode;
  /** Sign out, at the foot of the sidebar. Absent in a support session. */
  onSignOut?: (() => void) | undefined;
  /** Shown at the foot of the sidebar (the trial card). */
  account?: ReactNode;
  banner?: ReactNode;
  children: ReactNode;
}) {
  useAdminDashboardColors();
  const current = bestMatch(groups, activeHref);

  const isGroupActive = (g: NavGroup) => {
    return g.items.some(
      (item) => activeHref === item.href || (item.href !== "/" && activeHref.startsWith(`${item.href}/`))
    );
  };

  const activeGroup = groups.find((g) => g.label && isGroupActive(g))?.label ?? null;
  const [openGroup, setOpenGroup] = useState<string | null>(activeGroup);
  const [prevActiveGroup, setPrevActiveGroup] = useState<string | null>(activeGroup);

  if (activeGroup !== prevActiveGroup) {
    setPrevActiveGroup(activeGroup);
    if (activeGroup) {
      setOpenGroup(activeGroup);
    }
  }

  const settingsGroup = groups.find((g) => g.label === "Settings" || g.items.some((i) => i.href === "/settings"));
  const mainGroups = groups.filter((g) => g !== settingsGroup);

  return (
    <TooltipProvider>
      <SidebarProvider defaultOpen={savedOpen()} style={{ "--sidebar-width": "13rem" } as React.CSSProperties}>
        {/* No lines around or across the sidebar: it shares the frame colour with the top bar (owner, 2026-12-25). */}
        <Sidebar collapsible="icon" className="group-data-[side=left]:border-r-0">
          {/* As tall as the top bar, so the store name lines up with it. */}
          <SidebarHeader className="h-12 md:h-[59px] flex-row items-center justify-between gap-1">
            <div className="min-w-0 flex-1">
              <SidebarBrand fallback={brand} />
            </div>
            {storeUrl ? (
              <a
                href={storeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="View your store"
                title="View your store"
                className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-data-[collapsible=icon]:hidden"
              >
                <ExternalLink className="size-3.5" aria-hidden />
              </a>
            ) : null}
          </SidebarHeader>
          <SidebarContent className="flex flex-col justify-between">
            <SidebarGroup className="py-1">
              <SidebarMenu>
                {mainGroups.map((g) => {
                  const isCollapsible = Boolean(g.label && g.items.length > 1);
                  const Icon = g.icon ?? g.items[0]?.icon;
                  const isOpen = g.label ? openGroup === g.label : false;
                  const hasActiveChild = isGroupActive(g);

                  if (!isCollapsible) {
                    return g.items.map((item) => {
                      const ItemIcon = item.icon;
                      const active = item.href === current;
                      return (
                        <SidebarMenuItem key={item.href}>
                          <SidebarMenuButton
                            isActive={active}
                            tooltip={item.label}
                            aria-label={item.label}
                            render={<Link to={item.href} aria-label={item.label} aria-current={active ? "page" : undefined} />}
                          >
                            {ItemIcon ? <ItemIcon /> : null}
                            <span>{item.label}</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    });
                  }

                  const label = g.label ?? "";
                  const flyoutTooltip = {
                    align: "start" as const,
                    sideOffset: 8,
                    showArrow: false,
                    className:
                      "flex flex-col gap-0.5 min-w-48 p-1.5 bg-background text-foreground border border-border-soft rounded-xl shadow-xl z-50",
                    children: (
                      <div className="flex flex-col gap-1 w-full">
                        <div className="px-2 py-1 text-xs font-semibold text-muted-foreground border-b border-border-soft">
                          {label}
                        </div>
                        <div className="flex flex-col gap-0.5">
                          {g.items.map((item) => {
                            const ItemIcon = item.icon;
                            const active = item.href === current;
                            return (
                              <Link
                                key={item.href}
                                to={item.href}
                                aria-current={active ? "page" : undefined}
                                className={cn(
                                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-foreground/80 hover:bg-muted hover:text-foreground transition-colors cursor-pointer",
                                  active && "bg-muted font-medium text-foreground"
                                )}
                              >
                                {ItemIcon ? <ItemIcon className="size-4 shrink-0 text-muted-foreground" /> : null}
                                <span>{item.label}</span>
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    ),
                  };

                  return (
                    <SidebarMenuItem key={label}>
                      {/* Click toggles the group. Opening on hover made links shift under the pointer while the
                          previous group animated closed, so clicks landed on the wrong item. The collapsed icon rail
                          still shows its flyout through the tooltip. */}
                      <SidebarMenuButton
                        aria-label={label}
                        aria-expanded={isOpen}
                        onClick={() => {
                          setOpenGroup((prev) => (prev === label ? null : label));
                        }}
                        tooltip={flyoutTooltip}
                        className={cn(
                          "justify-between font-normal",
                          hasActiveChild && !isOpen && "bg-sidebar-accent/50 font-medium"
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {Icon ? <Icon /> : null}
                          <span className="truncate">{g.label}</span>
                        </div>
                        <ChevronDown
                          aria-hidden
                          className={cn(
                            "size-4 shrink-0 text-faint-foreground/70 transition-transform duration-200 motion-reduce:transition-none group-data-[collapsible=icon]:hidden",
                            isOpen && "rotate-180"
                          )}
                        />
                      </SidebarMenuButton>
                      <div
                        data-state={isOpen ? "open" : "closed"}
                        className="nav-accordion-content group-data-[collapsible=icon]:hidden"
                        aria-hidden={!isOpen}
                      >
                        <div>
                          <SidebarMenuSub className="mr-0 pr-0">
                            {g.items.map((item) => {
                              const ItemIcon = item.icon;
                              const active = item.href === current;
                              return (
                                <SidebarMenuSubItem key={item.href}>
                                  <SidebarMenuSubButton
                                    isActive={active}
                                    tabIndex={isOpen ? 0 : -1}
                                    render={<Link to={item.href} aria-current={active ? "page" : undefined} />}
                                  >
                                    {ItemIcon ? <ItemIcon /> : null}
                                    <span>{item.label}</span>
                                  </SidebarMenuSubButton>
                                </SidebarMenuSubItem>
                              );
                            })}
                          </SidebarMenuSub>
                        </div>
                      </div>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroup>

            {/* Account, Settings, theme and Sign out are in the top bar's profile menu (components/account/account-menu.tsx). */}
            {account ? <SidebarGroup className="mt-auto gap-1 pt-2">{account}</SidebarGroup> : null}
          </SidebarContent>
          {/* No hover rail on the sidebar's edge: the button here (or Ctrl+B) collapses it (owner, 2026-12-25). */}
          <SidebarFoot onSignOut={onSignOut} />
        </Sidebar>
        {/* The frame around the page is the sidebar's colour (the canvas unless the store chose its own). */}
        <SidebarInset className="min-w-0 bg-sidebar">
          {banner}
          <header data-chrome className="flex h-12 md:h-[59px] items-center justify-between gap-2 border-b border-border-soft bg-sidebar px-3 md:gap-3 md:border-b-0 md:px-4 xl:grid xl:grid-cols-[1fr_auto_1fr]">
            <div className="flex min-w-0 items-center gap-2 md:hidden xl:flex">
              {/* Phones only: the sidebar is a sheet there, so it needs a button outside it. */}
              <SidebarTrigger aria-label="Toggle sidebar" className="md:hidden" />
              {hideBrandOnMobile ? null : <span className="min-w-0 max-w-[7rem] truncate md:hidden">{brand}</span>}
            </div>
            <CentredInWindow>{topCenter}</CentredInWindow>
            <div className="flex min-w-0 shrink-0 items-center gap-2 md:justify-self-end">{topRight}</div>
          </header>
          {/* The bottom padding keeps content clear of the phone tab bar (ADR-063). */}
          <div className="min-w-0 flex-1 bg-background pb-[calc(3.5rem+env(safe-area-inset-bottom,0px))] md:ml-6 md:overflow-clip md:rounded-tl-(--radius-panel) md:bg-background md:pb-0">{children}</div>
        </SidebarInset>
        <MobileTabBar hrefs={groups.flatMap((g) => g.items.map((i) => i.href))} activeHref={activeHref} />
      </SidebarProvider>
    </TooltipProvider>
  );
}
