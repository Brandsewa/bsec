/** Pure rules of the dashboard palette and keyboard shortcuts. No data, permission or route knowledge lives here. */

export interface KeyTarget {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

export interface KeyInput {
  /** Missing on the keydown that Chrome fires when an autofill suggestion is picked (Sentry BSEC-ADMIN-5). */
  key?: string | undefined;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  defaultPrevented?: boolean;
}

export interface ShortcutCommand {
  id: string;
  title: string;
  group: string;
  keywords?: string;
  /** A two-key sequence, such as ["g", "o"]. */
  shortcut?: readonly [string, string];
}

export const SEQUENCE_TIMEOUT_MS = 1500;

/** Places where typing belongs to the control: rich text, grids, comboboxes. Ctrl/Cmd+K is theirs too. */
const EDITOR_SELECTOR = '[contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="grid"]';
/** Places where a bare character is input or type-ahead. */
const TYPING_SELECTOR = `input, textarea, select, [role="combobox"], [role="menu"], [role="listbox"], ${EDITOR_SELECTOR}`;

const within = (target: KeyTarget | null, selector: string): boolean => !!target?.closest?.(selector);

export type KeyIntent =
  | { type: "toggle-palette" }
  | { type: "open-palette" }
  | { type: "help" }
  | { type: "prefix"; key: string }
  | { type: "run"; id: string }
  | { type: "none" };

const NONE: KeyIntent = { type: "none" };

export interface KeyState {
  /** First key of a sequence still waiting for its second. */
  prefix: string | null;
  paletteOpen: boolean;
  /** A modal other than the palette is open: shortcuts must not act behind it. */
  otherModalOpen: boolean;
  /** The user's switch for character shortcuts (WCAG 2.1.4). */
  singleKey: boolean;
}

/** Decides what one key press means. The caller prevents the default only for a result other than "none". */
export function keyIntent(e: KeyInput, target: KeyTarget | null, commands: readonly ShortcutCommand[], state: KeyState): KeyIntent {
  // 229 is what some input methods send while composing without setting isComposing.
  if (e.defaultPrevented || e.repeat || e.isComposing || e.keyCode === 229 || typeof e.key !== "string") return NONE;
  const key = e.key.toLowerCase();

  if ((e.ctrlKey || e.metaKey) && key === "k" && !e.altKey && !e.shiftKey) {
    if (state.otherModalOpen) return NONE;
    if (!state.paletteOpen && within(target, EDITOR_SELECTOR)) return NONE;
    return { type: "toggle-palette" };
  }

  if (!state.singleKey || e.ctrlKey || e.metaKey || e.altKey) return NONE;
  if (state.paletteOpen || state.otherModalOpen || within(target, TYPING_SELECTOR)) return NONE;
  if (e.key === "?") return { type: "help" };
  if (e.key === "/") return { type: "open-palette" };
  if (key.length !== 1) return NONE;

  if (state.prefix) {
    const hit = commands.find((c) => c.shortcut?.[0] === state.prefix && c.shortcut[1] === key);
    return hit ? { type: "run", id: hit.id } : NONE;
  }
  return commands.some((c) => c.shortcut?.[0] === key) ? { type: "prefix", key } : NONE;
}

/** Local matching for pages and actions: every word must occur; title matches rank before keyword matches. */
export function matchCommands<T extends ShortcutCommand>(commands: readonly T[], query: string): T[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...commands];
  const scored: { command: T; score: number; index: number }[] = [];
  commands.forEach((command, index) => {
    const title = command.title.toLowerCase();
    const all = `${title} ${command.group.toLowerCase()} ${(command.keywords ?? "").toLowerCase()}`;
    if (!words.every((w) => all.includes(w))) return;
    const phrase = words.join(" ");
    const score = title.startsWith(phrase) ? 0 : words.every((w) => ` ${title}`.includes(` ${w}`)) ? 1 : words.every((w) => title.includes(w)) ? 2 : 3;
    scored.push({ command, score, index });
  });
  return scored.sort((a, b) => a.score - b.score || a.index - b.index).map((s) => s.command);
}

const SINGLE_KEY = "bs:shortcuts:single-key";
const MAX_RECENT = 5;

type Store = Pick<Storage, "getItem" | "setItem">;
const store = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

export function readSingleKey(s: Store | null = store()): boolean {
  try {
    return s?.getItem(SINGLE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function writeSingleKey(on: boolean, s: Store | null = store()): void {
  try {
    s?.setItem(SINGLE_KEY, on ? "on" : "off");
  } catch {
    // Storage can be blocked; the switch then lasts for this page only.
  }
}

/** Recents hold command ids only, never record names or ids: browsers are often shared. */
export function readRecent(app: string, s: Store | null = store()): string[] {
  try {
    const value: unknown = JSON.parse(s?.getItem(`bs:recent:${app}`) ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

export function pushRecent(app: string, id: string, s: Store | null = store()): void {
  try {
    s?.setItem(`bs:recent:${app}`, JSON.stringify([id, ...readRecent(app, s).filter((v) => v !== id)].slice(0, MAX_RECENT)));
  } catch {
    // Recents are a convenience only.
  }
}

export function modKeyLabel(platform: string = typeof navigator === "undefined" ? "" : navigator.platform): string {
  return /mac|iphone|ipad|ipod/i.test(platform) ? "⌘" : "Ctrl";
}
