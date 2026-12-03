import { useMemo, useState } from "react";
import { keepPreviousData, useQueries } from "@tanstack/react-query";
import { ArrowRight, Keyboard, Search } from "lucide-react";
import { toast } from "@bs/ui";
import { matchCommands, readRecent, useDebounced } from "@bs/ui/command";
import { CommandPaletteView, type PaletteAction, type PaletteGroup, type PaletteItem } from "@bs/ui/command/palette";
import { formatMoney } from "@bs/contracts/money";
import type { PlatformSearchResult } from "@bs/contracts";
import { client } from "../lib/orpc.ts";
import { webBase } from "../lib/config.ts";
import type { Command } from "../lib/commands.ts";
import type { PlatformRole } from "../lib/auth.ts";
import { SEARCH_KINDS, SEARCH_SCOPES, STORE_TABS, searchBatches, storeTarget, type Hit, type Target } from "../lib/search-routes.ts";

export interface PaletteProps {
  open: boolean;
  onClose: () => void;
  role: PlatformRole;
  commands: readonly Command[];
  run: (id: string, newTab: boolean) => void;
  openRoute: (to: string, search: Record<string, string> | undefined, newTab: boolean) => void;
  onHelp: () => void;
}

const GROUPS = ["Create", "Go to", "Account"];

/** A store's public address; local hosts are served by the web app's dev port. */
function storefrontUrl(hostname: string): string {
  const local = hostname === "localhost" || hostname.endsWith(".localhost");
  return local ? `http://${hostname}:${new URL(webBase()).port || "3000"}` : `https://${hostname}`;
}

export default function GlobalSearchPalette({ open, onClose, role, commands, run, openRoute, onHelp }: PaletteProps) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("all");
  const [wasOpen, setWasOpen] = useState(open);
  // Each opening starts empty.
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setQuery("");
      setScope("all");
    }
  }

  const typed = query.trim();
  const q = useDebounced(typed, 200);
  const searching = open && typed.length >= 2;
  const batches = useMemo(() => searchBatches(scope, role), [scope, role]);
  const limit = scope === "stores" || scope === "domains" ? 10 : 5;

  const results = useQueries({
    queries: batches.map((types, i) => ({
      queryKey: ["platform", "search", scope, q, i],
      queryFn: ({ signal }: { signal: AbortSignal }): Promise<PlatformSearchResult> => client.search.global({ q, types, limit }, { signal }),
      enabled: searching && q.length >= 2,
      placeholderData: keepPreviousData,
      staleTime: 30_000,
      gcTime: 60_000,
      retry: false,
    })),
  });

  const settling = searching && (q !== typed || results.some((r) => r.isFetching));
  const failed = results.find((r) => r.isError);
  const status = !searching ? "idle" : failed ? ((failed.error as { code?: string }).code === "TOO_MANY_REQUESTS" ? "limited" : "error") : settling ? "loading" : "idle";

  const toItem = (c: Command, prefix = ""): PaletteItem => ({
    id: `${prefix}${c.id}`,
    title: c.title,
    icon: c.icon,
    shortcut: c.shortcut,
    onSelect: (newTab) => run(c.id, newTab),
  });
  const toTarget = (t: Target) => (newTab: boolean) => openRoute(t.to, t.search, newTab);

  const storeActions = (hit: Hit): PaletteAction[] => {
    const host = hit.primaryHostname;
    return [
      ...STORE_TABS.map(([tab, title]) => ({ id: tab, title, onSelect: toTarget(storeTarget(hit.id, tab)) })),
      ...(host
        ? [
            {
              id: "storefront",
              title: "Open storefront",
              onSelect: () => {
                onClose();
                window.open(storefrontUrl(host), "_blank", "noopener");
              },
            },
          ]
        : []),
      {
        id: "copy",
        title: "Copy store ID",
        onSelect: () => {
          onClose();
          navigator.clipboard.writeText(hit.id).then(
            () => toast.success("Store ID copied"),
            () => toast.error("Could not copy the store ID"),
          );
        },
      },
    ];
  };

  const groups: PaletteGroup[] = [];
  if (!typed) {
    const recent = readRecent("superadmin").flatMap((id) => commands.filter((c) => c.id === id));
    groups.push({ id: "recent", heading: "Recent", items: recent.map((c) => toItem(c, "recent:")) });
    for (const heading of ["Create", "Go to"]) groups.push({ id: heading, heading, items: commands.filter((c) => c.group === heading).map((c) => toItem(c)) });
  } else if (scope === "all") {
    const matched = matchCommands(commands, typed);
    for (const heading of GROUPS) groups.push({ id: heading, heading, items: matched.filter((c) => c.group === heading).slice(0, 5).map((c) => toItem(c)) });
  }
  if (!typed || matchCommands([{ id: "help", title: "Keyboard shortcuts", group: "Account", keywords: "help keys" }], typed).length) {
    groups.push({ id: "help", heading: "Help", items: [{ id: "help", title: "Keyboard shortcuts", icon: Keyboard, onSelect: onHelp }] });
  }

  if (searching && q.length >= 2) {
    for (const group of results.flatMap((r) => r.data?.groups ?? [])) {
      const kind = SEARCH_KINDS[group.type];
      const items: PaletteItem[] = group.items.map((hit) => ({
        id: `${group.type}:${hit.id}`,
        title: hit.title,
        subtitle: hit.subtitle,
        badge: hit.status,
        meta: hit.money ? formatMoney(hit.money.amount, hit.money.currency) : null,
        icon: Search,
        onSelect: toTarget(kind.open(hit)),
        actions: group.type === "tenant" ? storeActions(hit) : undefined,
      }));
      if (group.hasMore && kind.all) items.push({ id: `${group.type}:all`, title: `See all ${kind.label.toLowerCase()} for “${q}”`, icon: ArrowRight, onSelect: toTarget(kind.all(q)) });
      groups.push({ id: group.type, heading: kind.label, items });
    }
  }

  return (
    <CommandPaletteView
      open={open}
      onClose={onClose}
      query={query}
      onQueryChange={setQuery}
      placeholder="Search stores, domains, invoices or pages"
      groups={groups}
      scopes={SEARCH_SCOPES}
      scope={scope}
      onScopeChange={setScope}
      status={status}
      onRetry={() => results.forEach((r) => void (r.isError && r.refetch()))}
      emptyText={typed.length === 1 ? "Type one more character to search the platform." : "No results."}
    />
  );
}
