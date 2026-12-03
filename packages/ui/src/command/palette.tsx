import { ModalDialog } from "@bs/blocks/native-dialog";
import { Command as CommandPrimitive } from "cmdk";
import { ChevronRight, Search, X } from "lucide-react";
import { useState, type ComponentType, type KeyboardEvent, type ReactNode } from "react";
import { PALETTE_TEST_ID } from "./use-shortcuts.ts";

export interface PaletteAction {
  id: string;
  title: string;
  onSelect: (newTab: boolean) => void;
}

export interface PaletteItem {
  /** Unique across groups. */
  id: string;
  title: string;
  subtitle?: string | null | undefined;
  badge?: string | null | undefined;
  meta?: ReactNode;
  icon?: ComponentType<{ className?: string }> | undefined;
  shortcut?: readonly string[] | undefined;
  /** `newTab` is true for Ctrl/Cmd+Enter and Ctrl/Cmd+click. */
  onSelect: (newTab: boolean) => void;
  /** Secondary actions, opened with the arrow button or the Right arrow key. */
  actions?: readonly PaletteAction[] | undefined;
}

export interface PaletteGroup {
  id: string;
  heading: string;
  items: readonly PaletteItem[];
}

export interface PaletteScope {
  id: string;
  label: string;
}

export interface CommandPaletteViewProps {
  open: boolean;
  onClose: () => void;
  query: string;
  onQueryChange: (q: string) => void;
  placeholder: string;
  groups: readonly PaletteGroup[];
  scopes?: readonly PaletteScope[] | undefined;
  scope?: string | undefined;
  onScopeChange?: ((id: string) => void) | undefined;
  status?: "idle" | "loading" | "error" | "limited" | undefined;
  onRetry?: (() => void) | undefined;
  emptyText?: string | undefined;
}

const ITEM = "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm select-none data-[selected=true]:bg-muted data-[selected=true]:text-foreground sm:min-h-9";

const HINTS: readonly (readonly [readonly string[], string])[] = [
  [["↑", "↓"], "move"],
  [["Enter"], "open"],
  [["Ctrl/⌘", "Enter"], "new tab"],
  [["Esc"], "close"],
];

export function CommandPaletteView(props: CommandPaletteViewProps) {
  return (
    <ModalDialog
      open={props.open}
      onClose={props.onClose}
      label="Search"
      testId={PALETTE_TEST_ID}
      initialFocus="input"
      className="m-auto mt-[10dvh] w-[min(40rem,calc(100vw-2rem))] max-w-none rounded-xl border border-border-soft bg-popover p-0 text-popover-foreground shadow-xl overscroll-contain backdrop:bg-black/40 backdrop:overflow-hidden backdrop:overscroll-contain max-sm:m-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-screen max-sm:rounded-none max-sm:border-0"
    >
      {/* Mounted only while open, so the highlight and the drill-in reset each time. */}
      {props.open ? <PaletteBody {...props} /> : null}
    </ModalDialog>
  );
}

function PaletteBody({
  onClose,
  query,
  onQueryChange,
  placeholder,
  groups,
  scopes,
  scope,
  onScopeChange,
  status = "idle",
  onRetry,
  emptyText = "No results.",
}: CommandPaletteViewProps) {
  const [picked, setSelected] = useState("");
  const [drill, setDrill] = useState<PaletteItem | null>(null);

  const shown: readonly PaletteGroup[] = drill
    ? [{ id: "actions", heading: drill.title, items: (drill.actions ?? []).map((a) => ({ id: `action:${a.id}`, title: a.title, onSelect: a.onSelect })) }]
    : groups;
  const items = shown.flatMap((g) => g.items);
  // Results that arrive later must not leave the highlight on a row that is gone.
  const selected = items.some((i) => i.id === picked) ? picked : (items[0]?.id ?? "");

  const current = () => items.find((i) => i.id === selected);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    const input = e.currentTarget;
    const atEnd = input.selectionStart === input.value.length;
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      current()?.onSelect(true);
    } else if (e.key === "ArrowRight" && atEnd && !drill && current()?.actions?.length) {
      e.preventDefault();
      setDrill(current() ?? null);
    } else if (drill && (e.key === "ArrowLeft" || (e.key === "Backspace" && input.value === ""))) {
      e.preventDefault();
      setDrill(null);
    } else if (e.key === "Backspace" && input.value === "" && scopes?.[0] && scope !== scopes[0].id) {
      e.preventDefault();
      onScopeChange?.(scopes[0].id);
    }
  }

  return (
    <CommandPrimitive label="Search" shouldFilter={false} loop value={selected} onValueChange={setSelected} className="flex flex-col max-sm:h-full">
      <div className="flex items-center gap-2 border-b border-border-soft p-3">
        {/* The box, not the bare input, carries the border and the focus ring. */}
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border-soft px-3 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring">
        <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <CommandPrimitive.Input
          value={query}
          onValueChange={(v) => {
            setDrill(null);
            onQueryChange(v);
          }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          maxLength={100}
          enterKeyHint="go"
          className="h-9 min-w-0 flex-1 bg-transparent text-base outline-none! placeholder:text-muted-foreground sm:text-sm"
        />
        </div>
        <button type="button" onClick={onClose} aria-label="Close search" className="rounded-md p-2 text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      {scopes && scopes.length > 1 ? (
        <div role="radiogroup" aria-label="Search in" className="flex gap-1 overflow-x-auto px-3 pt-2">
          {scopes.map((s) => (
            <label key={s.id} className="cursor-pointer rounded-full border border-border-soft px-3 py-1 text-xs whitespace-nowrap has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-2 has-focus-visible:outline-ring">
              <input type="radio" name="bs-search-scope" className="sr-only" checked={scope === s.id} onChange={() => onScopeChange?.(s.id)} />
              {s.label}
            </label>
          ))}
        </div>
      ) : null}

      <CommandPrimitive.List className="max-h-[50dvh] overflow-y-auto overscroll-contain p-1.5 max-sm:max-h-none max-sm:flex-1">
        {shown.map((group) =>
          group.items.length === 0 ? null : (
            <CommandPrimitive.Group key={group.id} heading={group.heading} className="**:[[cmdk-group-heading]]:px-2.5 **:[[cmdk-group-heading]]:py-1.5 **:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-muted-foreground">
              {group.items.map((item) => (
                <Row key={item.id} item={item} onDrill={() => setDrill(item)} />
              ))}
            </CommandPrimitive.Group>
          ),
        )}
        {status === "loading" ? <p className="px-2.5 py-2 text-xs text-muted-foreground">Searching…</p> : null}
        {status === "error" ? (
          <p className="px-2.5 py-2 text-xs text-destructive">
            Search failed.{" "}
            <button type="button" onClick={onRetry} className="underline">
              Try again
            </button>
          </p>
        ) : null}
        {status === "limited" ? <p className="px-2.5 py-2 text-xs text-muted-foreground">Too many searches. Wait a moment and type again.</p> : null}
        {status === "idle" && items.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">{emptyText}</p> : null}
      </CommandPrimitive.List>

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border-soft px-4 py-2.5 text-xs text-muted-foreground max-sm:hidden">
        {HINTS.map(([keys, label]) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            {keys.map((k) => (
              <kbd key={k} className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-border-soft bg-muted px-1 font-sans text-[11px] leading-none">
                {k}
              </kbd>
            ))}
            {label}
          </span>
        ))}
      </p>
      <p role="status" className="sr-only">
        {status === "idle" && query.trim() ? `${items.length} result${items.length === 1 ? "" : "s"}` : ""}
      </p>
    </CommandPrimitive>
  );
}

function Row({ item, onDrill }: { item: PaletteItem; onDrill: () => void }) {
  const Icon = item.icon;
  const [modified, setModified] = useState(false);
  return (
    <CommandPrimitive.Item
      value={item.id}
      onPointerDown={(e) => setModified(e.ctrlKey || e.metaKey)}
      onSelect={() => {
        item.onSelect(modified);
        setModified(false);
      }}
      className={ITEM}
    >
      {Icon ? <Icon className="size-4 shrink-0 text-muted-foreground" /> : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{item.title}</span>
        {item.subtitle ? <span className="block truncate text-xs text-muted-foreground">{item.subtitle}</span> : null}
      </span>
      {item.meta ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{item.meta}</span> : null}
      {item.badge ? <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{item.badge.replace(/_/g, " ")}</span> : null}
      {item.shortcut ? (
        <span aria-hidden="true" className="shrink-0 font-mono text-[11px] text-muted-foreground max-sm:hidden">
          {item.shortcut.join(" ").toUpperCase()}
        </span>
      ) : null}
      {item.actions?.length ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={`More for ${item.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onDrill();
          }}
          className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-background"
        >
          <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      ) : null}
    </CommandPrimitive.Item>
  );
}
