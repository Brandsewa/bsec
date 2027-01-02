import { Search } from "lucide-react";
import { modKeyLabel } from "./logic.ts";

/** Header button: an icon on phones, a search-shaped button with the shortcut from `sm` up. */
export function SearchTrigger({ onClick }: { onClick: () => void }) {
  const mod = modKeyLabel();
  return (
    <button
      type="button"
      data-slot="search-trigger"
      onClick={onClick}
      aria-label="Search"
      aria-keyshortcuts="Control+K Meta+K"
      className="flex size-8 items-center justify-center gap-2 rounded-lg border border-border-soft bg-muted/40 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-44 lg:w-56 sm:max-w-full sm:min-w-0 sm:justify-between sm:px-2.5"
    >
      <span className="flex min-w-0 items-center gap-2">
        <Search aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="hidden truncate sm:inline">Search</span>
      </span>
      <kbd className="hidden shrink-0 whitespace-nowrap rounded border border-border-soft bg-background px-1.5 font-mono text-[10px] sm:inline">{mod} K</kbd>
    </button>
  );
}

export function SequenceHint({ prefix }: { prefix: string | null }) {
  return (
    <div role="status" className="pointer-events-none fixed bottom-4 left-1/2 z-50 -translate-x-1/2">
      {prefix ? <span className="rounded-md border border-border-soft bg-popover px-3 py-1.5 text-xs text-popover-foreground shadow-md">{prefix.toUpperCase()} then…</span> : null}
    </div>
  );
}
