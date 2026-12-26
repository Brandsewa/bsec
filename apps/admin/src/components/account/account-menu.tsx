import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Monitor, Moon, Settings, Sun, UserRound } from "lucide-react";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  useTheme,
} from "@bs/ui";
import { orpc } from "../../lib/orpc.ts";

const THEMES = [
  { key: "light", label: "Light", icon: Sun },
  { key: "dark", label: "Dark", icon: Moon },
  { key: "system", label: "System", icon: Monitor },
] as const;

/**
 * The profile picture at the right of the top bar: My account, Settings and the light and dark choice (owner,
 * 2026-12-25; Sign out is at the foot of the sidebar). A platform support session has no account of its own here.
 */
export function AccountMenu({ name, email, showSettings, support }: { name: string; email: string; showSettings: boolean; support: boolean }) {
  const { preference, setPreference } = useTheme();
  const profile = useQuery({ ...orpc.admin.account.get.queryOptions({ staleTime: 5 * 60_000 }), enabled: !support });
  const shownName = profile.data?.name || name || email;
  const image = profile.data?.image;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label="Account menu" className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring max-md:size-10">
        <Avatar size="sm" className="border border-border-soft">
          {image ? <AvatarImage src={image} alt="" /> : null}
          <AvatarFallback className="bg-brand-soft text-[11px] font-semibold text-brand-ink">{shownName.slice(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="grid gap-0.5">
            <span className="truncate text-[13px] font-semibold text-foreground">{shownName}</span>
            <span className="truncate text-xs font-normal text-muted-foreground">{email}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {support ? null : (
          <DropdownMenuItem render={<Link to="/account" />}>
            <UserRound aria-hidden />
            My account
          </DropdownMenuItem>
        )}
        {showSettings ? (
          <DropdownMenuItem render={<Link to="/settings" />}>
            <Settings aria-hidden />
            Settings
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Theme</DropdownMenuLabel>
          {/* Three buttons in a row, still menu radio items so the arrow keys reach them. */}
          <DropdownMenuRadioGroup value={preference} onValueChange={(v) => setPreference(v as (typeof THEMES)[number]["key"])} className="grid grid-cols-3 gap-0.5 rounded-full border border-border-soft bg-muted p-0.5">
            {THEMES.map(({ key, label, icon: Icon }) => (
              <DropdownMenuRadioItem
                key={key}
                value={key}
                closeOnClick={false}
                className="justify-center gap-1 rounded-full px-1 py-1 text-[11px] data-checked:bg-card data-checked:font-medium data-checked:shadow-xs *:data-[slot=dropdown-menu-radio-item-indicator]:hidden"
              >
                <Icon aria-hidden />
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
