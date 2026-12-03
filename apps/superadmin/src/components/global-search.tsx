import { Suspense, lazy, useMemo, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { KeyRound, LogOut, Monitor, Moon, Sun, UserRound } from "lucide-react";
import { useTheme } from "@bs/ui";
import { SearchTrigger, SequenceHint, pushRecent, useShortcuts } from "@bs/ui/command";
import { buildCommands, type Command } from "../lib/commands.ts";
import type { PlatformRole } from "../lib/auth.ts";

const Palette = lazy(() => import("./global-search-palette.tsx"));
const Help = lazy(() => import("@bs/ui/command/help").then((m) => ({ default: m.ShortcutHelp })));

export interface GlobalSearchProps {
  role: PlatformRole;
  onPassword: () => void;
  onSignOut: () => void;
}

export function GlobalSearch({ role, onPassword, onSignOut }: GlobalSearchProps) {
  const router = useRouter();
  const { setPreference } = useTheme();

  const commands = useMemo<Command[]>(
    () => [
      ...buildCommands(role),
      { id: "account", title: "My account", group: "Account", icon: UserRound, to: "/account", keywords: "profile security two factor" },
      { id: "password", title: "Change password", group: "Account", icon: KeyRound, run: onPassword },
      { id: "theme:light", title: "Light theme", group: "Account", icon: Sun, run: () => setPreference("light") },
      { id: "theme:dark", title: "Dark theme", group: "Account", icon: Moon, run: () => setPreference("dark") },
      { id: "theme:system", title: "System theme", group: "Account", icon: Monitor, run: () => setPreference("system") },
      { id: "sign-out", title: "Sign out", group: "Account", icon: LogOut, run: onSignOut, keywords: "log out" },
    ],
    [role, onPassword, onSignOut, setPreference],
  );

  /** Open a route, here or in a new tab. */
  const open = (to: string, search: Record<string, string> | undefined, newTab: boolean) => {
    const target = { to, ...(search ? { search } : {}) } as never;
    if (newTab) window.open(router.history.createHref(router.buildLocation(target).href), "_blank", "noopener");
    else void router.navigate(target);
  };

  const run = (id: string, newTab = false) => {
    const command = commands.find((c) => c.id === id);
    if (!command) return;
    pushRecent("superadmin", id);
    if (command.run) command.run();
    else if (command.to) open(command.to, command.search, newTab);
  };

  const shortcuts = useShortcuts({ commands, onRun: (id) => run(id) });
  // Loaded on first use, then kept so closing returns focus properly.
  const [paletteUsed, setPaletteUsed] = useState(false);
  const [helpUsed, setHelpUsed] = useState(false);
  if (shortcuts.paletteOpen && !paletteUsed) setPaletteUsed(true);
  if (shortcuts.helpOpen && !helpUsed) setHelpUsed(true);

  return (
    <>
      <SearchTrigger onClick={() => shortcuts.setPaletteOpen(true)} />
      <SequenceHint prefix={shortcuts.prefix} />
      <Suspense fallback={null}>
        {paletteUsed || shortcuts.paletteOpen ? (
          <Palette
            open={shortcuts.paletteOpen}
            onClose={() => shortcuts.setPaletteOpen(false)}
            role={role}
            commands={commands}
            run={(id, newTab) => {
              shortcuts.setPaletteOpen(false);
              run(id, newTab);
            }}
            openRoute={(to, search, newTab) => {
              shortcuts.setPaletteOpen(false);
              open(to, search, newTab);
            }}
            onHelp={() => {
              shortcuts.setPaletteOpen(false);
              shortcuts.setHelpOpen(true);
            }}
          />
        ) : null}
        {helpUsed || shortcuts.helpOpen ? (
          <Help
            open={shortcuts.helpOpen}
            onClose={() => shortcuts.setHelpOpen(false)}
            commands={commands}
            singleKey={shortcuts.singleKey}
            onSingleKeyChange={shortcuts.setSingleKey}
          />
        ) : null}
      </Suspense>
    </>
  );
}
