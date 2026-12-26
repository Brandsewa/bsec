import { Suspense, lazy, useMemo, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { LogOut, Monitor, Moon, ExternalLink, Sun, UserRound } from "lucide-react";
import { useTheme } from "@bs/ui";
import { SearchTrigger, SequenceHint, pushRecent, useShortcuts } from "@bs/ui/command";
import { useStoreCountry } from "../lib/store-country.ts";
import { buildCommands, type Command, type PinnedApp } from "../lib/commands.ts";

const Palette = lazy(() => import("./global-search-palette.tsx"));
const Help = lazy(() => import("@bs/ui/command/help").then((m) => ({ default: m.ShortcutHelp })));

export interface GlobalSearchProps {
  storeId: string;
  permissions: readonly string[];
  /** A platform support session: one search request per pause, because each one is written to the audit log. */
  support: boolean;
  pinned: readonly PinnedApp[];
  storefrontUrl: string | null | undefined;
  onSignOut: () => void;
}

export function GlobalSearch({ storeId, permissions, support, pinned, storefrontUrl, onSignOut }: GlobalSearchProps) {
  const router = useRouter();
  const { setPreference } = useTheme();
  const country = useStoreCountry();

  const commands = useMemo<Command[]>(() => {
    const account: Command[] = [
      ...(storefrontUrl ? [{ id: "storefront", title: "View storefront", group: "Account", icon: ExternalLink, run: () => void window.open(storefrontUrl, "_blank", "noopener") }] : []),
      ...(support ? [] : [{ id: "account", title: "My account", group: "Account", icon: UserRound, to: "/account", keywords: "profile password security two factor" }]),
      { id: "theme:light", title: "Light theme", group: "Account", icon: Sun, run: () => setPreference("light") },
      { id: "theme:dark", title: "Dark theme", group: "Account", icon: Moon, run: () => setPreference("dark") },
      { id: "theme:system", title: "System theme", group: "Account", icon: Monitor, run: () => setPreference("system") },
      { id: "sign-out", title: support ? "Leave support session" : "Sign out", group: "Account", icon: LogOut, run: onSignOut, keywords: "log out" },
    ];
    return [...buildCommands(permissions, pinned, country), ...account];
  }, [permissions, pinned, country, storefrontUrl, support, onSignOut, setPreference]);

  /** Open a route, here or in a new tab. */
  const open = (to: string, search: Record<string, string> | undefined, newTab: boolean) => {
    const target = { to, ...(search ? { search } : {}) } as never;
    if (newTab) window.open(router.history.createHref(router.buildLocation(target).href), "_blank", "noopener");
    else void router.navigate(target);
  };

  const run = (id: string, newTab = false) => {
    const command = commands.find((c) => c.id === id);
    if (!command) return;
    pushRecent("admin", id);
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
            storeId={storeId}
            permissions={permissions}
            support={support}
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
