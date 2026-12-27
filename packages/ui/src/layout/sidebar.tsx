import { useState, type ComponentType, type ReactNode } from "react";
import { ChevronDown, ChevronsLeft, ChevronsRight, LogOut } from "lucide-react";
import {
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
  TooltipProvider,
  useSidebar,
} from "../index.ts";
import { cn } from "../lib/cn.ts";
import { UiLink } from "../lib/link.tsx";

export interface NavItem {
  label: string;
  href: string;
  icon?: ComponentType<{ className?: string }>;
}
export interface NavGroup {
  label?: string;
  icon?: ComponentType<{ className?: string }>;
  items: NavItem[];
  /** Shows a small "open in a new tab" icon on the group row (for example, a link to the live storefront). */
  external?: { href: string; label: string };
}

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

/** Read sidebar_state cookie so a collapsed rail stays collapsed after reload. */
function savedOpen(): boolean {
  try {
    return !/(?:^|;\s*)sidebar_state=false/.test(document.cookie);
  } catch {
    return true;
  }
}

/** The foot of the menu: Sign out on the left, collapse or expand on the right (stacked on the collapsed rail). */
function SidebarFoot({ onSignOut }: { onSignOut?: (() => void) | undefined }) {
  const { state, toggleSidebar } = useSidebar();
  const Icon = state === "collapsed" ? ChevronsRight : ChevronsLeft;
  const label = state === "collapsed" ? "Expand sidebar" : "Collapse sidebar";
  const button = "flex h-8 cursor-pointer items-center justify-center gap-2 rounded-md text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";
  return (
    <div className="flex items-center justify-between gap-2 p-2 group-data-[collapsible=icon]:flex-col">
      {onSignOut ? (
        <button type="button" onClick={onSignOut} aria-label="Sign out" title="Sign out" className={`${button} min-w-8 px-2 text-xs group-data-[collapsible=icon]:px-0`}>
          <LogOut aria-hidden className="size-4 shrink-0" />
          <span className="group-data-[collapsible=icon]:hidden">Sign out</span>
        </button>
      ) : (
        <span />
      )}
      <button type="button" onClick={toggleSidebar} aria-label={label} title={label} className={`${button} size-8 max-md:hidden`}>
        <Icon aria-hidden className="size-4" />
      </button>
    </div>
  );
}

/** Pulls the search left by half the menu, so on wide screens it sits in the middle of the window. */
function CentredInWindow({ children }: { children: ReactNode }) {
  const { state } = useSidebar();
  return <div className={cn("ml-auto flex min-w-0 shrink items-center md:ml-0 md:flex-1 md:justify-center xl:relative xl:flex-none xl:shrink-0", state === "collapsed" ? "xl:right-6" : "xl:right-26")}>{children}</div>;
}

/**
 * Universal AppShell with collapsible grouped navigation.
 * The frame of the merchant design (docs/MERCHANT-DESIGN-SYSTEM.md): menu and top bar share one colour, the page is a rounded
 * panel. Desktop: the menu collapses to icons (its foot button or Ctrl/Cmd+B).
 * Mobile: drawer opened from the header trigger.
 */
export function AppShell({
  brand,
  groups,
  activeHref,
  topCenter,
  topRight,
  onSignOut,
  banner,
  sidebarWidth = "16rem",
  children,
}: {
  brand: ReactNode;
  groups: NavGroup[];
  activeHref: string;
  /** Sits in the middle of the top bar (the search). */
  topCenter?: ReactNode;
  topRight?: ReactNode;
  /** Sign out, at the foot of the menu. */
  onSignOut?: (() => void) | undefined;
  banner?: ReactNode;
  /** Width of the open menu. It must fit the longest label. */
  sidebarWidth?: string;
  children: ReactNode;
}) {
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

  return (
    <TooltipProvider>
      <SidebarProvider defaultOpen={savedOpen()} style={{ "--sidebar-width": sidebarWidth } as React.CSSProperties}>
        <Sidebar collapsible="icon" className="group-data-[side=left]:border-r-0">
          <SidebarHeader className="h-12 md:h-[59px] justify-center">
            <div className="flex items-center px-2 group-data-[collapsible=icon]:hidden">{brand}</div>
          </SidebarHeader>
          <SidebarContent className="flex flex-col justify-between">
            <SidebarGroup className="py-1">
              <SidebarMenu>
                {groups.map((g) => {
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
                            render={<UiLink href={item.href} aria-current={active ? "page" : undefined} />}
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
                              <UiLink
                                key={item.href}
                                href={item.href}
                                aria-current={active ? "page" : undefined}
                                className={cn(
                                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-foreground/80 hover:bg-muted hover:text-foreground transition-colors cursor-pointer",
                                  active && "bg-muted font-medium text-foreground"
                                )}
                              >
                                {ItemIcon ? <ItemIcon className="size-4 shrink-0 text-muted-foreground" /> : null}
                                <span>{item.label}</span>
                              </UiLink>
                            );
                          })}
                        </div>
                      </div>
                    ),
                  };

                  return (
                    <SidebarMenuItem key={label}>
                      <SidebarMenuButton
                        aria-expanded={isOpen}
                        tooltip={flyoutTooltip}
                        onClick={() => setOpenGroup(isOpen ? null : label)}
                        className={cn("group/btn", hasActiveChild && !isOpen && "bg-sidebar-accent/50 font-medium")}
                      >
                        {Icon ? <Icon /> : null}
                        <span>{label}</span>
                        <ChevronDown
                          aria-hidden
                          className={cn(
                            "ml-auto size-4 shrink-0 text-faint-foreground/70 transition-transform duration-200 motion-reduce:transition-none group-data-[collapsible=icon]:hidden",
                            isOpen && "rotate-180"
                          )}
                        />
                      </SidebarMenuButton>

                      <div
                        className={cn(
                          "grid transition-all duration-200 ease-in-out group-data-[collapsible=icon]:hidden",
                          isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 pointer-events-none"
                        )}
                      >
                        <div className="overflow-hidden">
                          <SidebarMenuSub className="mr-0 pr-0">
                            {g.items.map((item) => {
                              const ItemIcon = item.icon;
                              const active = item.href === current;
                              return (
                                <SidebarMenuSubItem key={item.href}>
                                  <SidebarMenuSubButton
                                    isActive={active}
                                    tabIndex={isOpen ? 0 : -1}
                                    render={<UiLink href={item.href} aria-current={active ? "page" : undefined} />}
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
          </SidebarContent>
          <SidebarFoot onSignOut={onSignOut} />
        </Sidebar>
        <SidebarInset className="min-w-0 bg-sidebar">
          {banner}
          <header className="flex h-12 md:h-[59px] items-center justify-between gap-2 border-b border-border-soft bg-sidebar px-3 md:grid md:grid-cols-[1fr_auto_auto] md:border-b-0 md:px-4 xl:grid-cols-[1fr_auto_1fr]">
            <div className="flex min-w-0 items-center gap-2">
              {/* Phones only: the menu is a sheet there, so it needs a button outside it. */}
              <SidebarTrigger aria-label="Toggle sidebar" className="md:hidden" />
              <span className="min-w-0 max-w-[7rem] truncate md:hidden">{brand}</span>
            </div>
            <CentredInWindow>{topCenter}</CentredInWindow>
            <div className="flex min-w-0 shrink-0 items-center gap-2 md:justify-self-end">{topRight}</div>
          </header>
          <main className="min-w-0 flex-1 bg-background md:ml-6 md:overflow-clip md:rounded-tl-(--radius-panel)">{children}</main>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
