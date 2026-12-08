import { useQuery } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { LogOut, UserRound } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage, SidebarMenu, SidebarMenuButton, SidebarMenuItem, ThemeToggle } from "@bs/ui";
import { orpc } from "../../lib/orpc.ts";

/** Foot of the sidebar, above Settings: who is signed in, and the link to their account. */
export function SidebarAccount({ name, email }: { name: string; email: string }) {
  const onAccount = useRouterState({ select: (s) => s.location.pathname.startsWith("/account") });
  const profile = useQuery(orpc.admin.account.get.queryOptions({ staleTime: 5 * 60_000 }));
  const shownName = profile.data?.name || name || email;
  const image = profile.data?.image;

  return (
    <SidebarMenu className="gap-1">
      <SidebarMenuItem>
        {/* Collapsed rail: only the picture fits. */}
        <div className="flex items-center gap-2 rounded-md border border-border-soft p-2 group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:p-1">
          <Avatar size="sm" className="shrink-0 border border-border-soft bg-muted">
            {image ? <AvatarImage src={image} alt="" /> : null}
            <AvatarFallback className="bg-muted text-xs font-semibold text-foreground">{shownName.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 group-data-[collapsible=icon]:hidden">
            <p className="truncate text-xs font-semibold" title={shownName}>{shownName}</p>
            <p className="truncate text-[11px] text-muted-foreground" title={email}>{email}</p>
          </div>
        </div>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton isActive={onAccount} tooltip="My account" render={<Link to="/account" aria-current={onAccount ? "page" : undefined} />}>
          <UserRound />
          <span>My account</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/** Below Settings, the last things in the sidebar: Sign out and the theme switch. */
export function SidebarSignOut({ onSignOut }: { onSignOut: () => void }) {
  return (
    <SidebarMenu className="gap-2 pb-2">
      <SidebarMenuItem>
        <SidebarMenuButton tooltip="Sign out" className="text-destructive hover:text-destructive" onClick={onSignOut}>
          <LogOut />
          <span>Sign out</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      {/* Three choices do not fit the collapsed rail. */}
      <SidebarMenuItem className="group-data-[collapsible=icon]:hidden">
        <ThemeToggle className="flex w-full [&>button]:flex-1" />
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
