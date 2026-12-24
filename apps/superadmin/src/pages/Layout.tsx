import React, { useCallback, useState, type FormEvent } from "react";
import { Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { Database, KeyRound, LogOut, Sliders, UserRound } from "lucide-react";
import {
  AppShell,
  Avatar,
  AvatarFallback,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Label,
  ThemeToggle,
  setPlatformBrand,
} from "@bs/ui";
import { PasswordInput } from "@bs/ui";
import { changePassword, signOut, type PlatformUser } from "../lib/auth.ts";
import { UserContext } from "../lib/user-context.tsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { client } from "../lib/orpc.ts";
import { PlatformNotifications } from "../components/PlatformNotifications.tsx";
import { GlobalSearch } from "../components/global-search.tsx";
import { navFor } from "../lib/commands.ts";

interface LayoutProps {
  user: PlatformUser;
  onLogout: () => void;
}

/** Applies the platform brand: CSS variables, favicon and the sidebar logo (dark logo on dark surfaces, light on light). */
function useBrand() {
  const { data } = useQuery({ queryKey: ["platform", "branding"], queryFn: () => client.branding.get(), staleTime: 60_000 });
  React.useEffect(() => {
    if (data) setPlatformBrand(data);
  }, [data]);
  return data?.tokens ?? null;
}

function BrandMark({ tokens }: { tokens: NonNullable<ReturnType<typeof useBrand>> | null }) {
  const dark = tokens?.logo.dark.full ?? tokens?.logo.dark.icon ?? tokens?.logo.light.full ?? tokens?.logo.light.icon ?? null;
  const light = tokens?.logo.light.full ?? tokens?.logo.light.icon ?? dark;
  if (!dark || !light) {
    return (
      <div className="flex items-center gap-2">
        <Database className="h-5 w-5 text-primary" />
        <span className="text-sm font-bold tracking-tight">Super Admin</span>
      </div>
    );
  }
  return (
    <div className="flex items-center">
      <img src={light.url} alt={light.alt || "Platform logo"} className="h-5 max-w-28 object-contain object-left dark:hidden" />
      <img src={dark.url} alt={dark.alt || "Platform logo"} className="hidden h-5 max-w-28 object-contain object-left dark:block" />
    </div>
  );
}

export function Layout({ user, onLogout }: LayoutProps) {
  const brandTokens = useBrand();
  const location = useLocation();
  // Items the server would refuse this role are not shown.
  const groups = navFor(user.role);
  const navigate = useNavigate();
  // The browser tab names the page, so several open tabs can be told apart.
  const pageName = groups.flatMap((g) => g.items).filter((i) => location.pathname === i.href || (i.href !== "/" && location.pathname.startsWith(`${i.href}/`))).sort((a, b) => b.href.length - a.href.length)[0]?.label;
  React.useEffect(() => {
    document.title = pageName ? `${pageName} | Super Admin` : "Super Admin";
  }, [pageName]);

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const resetPasswordForm = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setError(null);
    setSuccess(false);
    setBusy(false);
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 10) {
      setError("New password must be at least 10 characters.");
      return;
    }
    if (newPassword.length > 128) {
      setError("New password cannot exceed 128 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    setError(null);

    const res = await changePassword(currentPassword, newPassword);
    setBusy(false);

    if (!res.ok) {
      setError(res.message);
      return;
    }

    setSuccess(true);
  };

  const queryClient = useQueryClient();
  const handleSignOut = useCallback(async () => {
    await signOut();
    onLogout();
    // The next person to sign in on this browser must not see cached platform records.
    queryClient.clear();
    void navigate({ to: "/login" });
  }, [onLogout, navigate, queryClient]);
  const openPassword = useCallback(() => {
    resetPasswordForm();
    setPasswordOpen(true);
  }, []);

  return (
    <UserContext.Provider value={user}>
      <AppShell
        brand={<BrandMark tokens={brandTokens} />}
        groups={groups}
        sidebarWidth="13rem"
        activeHref={location.pathname}
        topRight={
          <div className="flex items-center gap-2">
            <GlobalSearch role={user.role} onPassword={openPassword} onSignOut={handleSignOut} />
            <PlatformNotifications />
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    className="group flex items-center gap-2 rounded-full p-1 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label="Staff account menu"
                  >
                    <Avatar size="sm" className="border border-border-soft bg-muted">
                      <AvatarFallback className="bg-muted text-foreground font-semibold text-xs">{(user.name ?? user.email ?? "SA").slice(0, 2).toUpperCase()}</AvatarFallback>
                    </Avatar>
                  </button>
                }
              />
              <DropdownMenuContent align="end" className="w-56 p-1.5 shadow-lg">
                <DropdownMenuLabel className="px-2 py-1.5 text-xs">
                  <p className="font-semibold text-foreground truncate">{user.name || "Platform Staff"}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{user.email}</p>
                  <span className="mt-1 inline-block text-[10px] uppercase font-semibold text-primary tracking-wider">
                    {user.role.replace("platform_", "")}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate({ to: "/account" })}>
                  <UserRound className="size-3.5 mr-2" />
                  <span>My account</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={openPassword}>
                  <KeyRound className="size-3.5 mr-2" />
                  <span>Password</span>
                </DropdownMenuItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Sliders className="size-3.5 mr-2" />
                    <span>Theme</span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-36 p-1">
                    <ThemeToggle variant="menu" />
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={handleSignOut}>
                  <LogOut className="size-3.5 mr-2" />
                  <span>Sign out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      >
        <Outlet />
      </AppShell>

      <Dialog open={passwordOpen} onOpenChange={(open) => {
        if (!open) resetPasswordForm();
        setPasswordOpen(open);
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change Platform Password</DialogTitle>
            <DialogDescription>
              Update your password. All other active platform sessions will be signed out.
            </DialogDescription>
          </DialogHeader>

          {success ? (
            <div className="space-y-4 py-2">
              <div className="rounded-md bg-emerald-500/10 p-3 text-xs text-emerald-700 border border-emerald-500/20 font-medium">
                Your password has been changed successfully. Other active sessions have been signed out.
              </div>
              <DialogFooter>
                <Button onClick={() => setPasswordOpen(false)} size="sm">
                  Done
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="current-pw">Current Password</Label>
                <PasswordInput
                  id="current-pw"
                  
                  required
                  autoFocus
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-pw">New Password (min 10 characters)</Label>
                <PasswordInput
                  id="new-pw"
                  
                  required
                  minLength={10}
                  maxLength={128}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm-pw">Confirm New Password</Label>
                <PasswordInput
                  id="confirm-pw"
                  
                  required
                  minLength={10}
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>

              {error && (
                <div role="alert" className="rounded-md bg-destructive/10 p-2 text-xs text-destructive font-medium border border-destructive/20">
                  {error}
                </div>
              )}

              <DialogFooter>
                <Button type="button" variant="ghost" size="sm" onClick={() => setPasswordOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={busy || !currentPassword || !newPassword || !confirmPassword}>
                  {busy ? "Updating…" : "Update Password"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </UserContext.Provider>
  );
}
