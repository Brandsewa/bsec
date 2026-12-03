import { useCallback, useEffect, useRef, useState } from "react";
import { keyIntent, readSingleKey, SEQUENCE_TIMEOUT_MS, writeSingleKey, type ShortcutCommand } from "./logic.ts";

export const PALETTE_TEST_ID = "command-palette";

const MODAL_SELECTOR = 'dialog[open], [role="dialog"], [role="alertdialog"]';

/** A visible modal or overlay other than the palette. */
function otherModalOpen(): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>(MODAL_SELECTOR)).some(
    (el) => el.dataset["testid"] !== PALETTE_TEST_ID && el.getClientRects().length > 0,
  );
}

export interface UseShortcutsOptions {
  commands: readonly ShortcutCommand[];
  onRun: (id: string) => void;
}

export function useShortcuts({ commands, onRun }: UseShortcutsOptions) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [prefix, setPrefix] = useState<string | null>(null);
  const [singleKey, setSingleKeyState] = useState(() => readSingleKey());

  const live = useRef({ commands, onRun, paletteOpen, singleKey });
  useEffect(() => {
    live.current = { commands, onRun, paletteOpen, singleKey };
  });
  const pending = useRef<{ key: string; timer: number } | null>(null);

  const clearPending = useCallback(() => {
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
    setPrefix(null);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const state = live.current;
      const intent = keyIntent(e, e.target as Element | null, state.commands, {
        prefix: pending.current?.key ?? null,
        paletteOpen: state.paletteOpen,
        otherModalOpen: otherModalOpen(),
        singleKey: state.singleKey,
      });
      // A lone modifier must not break a sequence; any other key ends it.
      if (!["Shift", "Control", "Alt", "Meta"].includes(e.key)) clearPending();
      if (intent.type === "none") return;
      e.preventDefault();
      if (intent.type === "toggle-palette") setPaletteOpen((v) => !v);
      else if (intent.type === "open-palette") setPaletteOpen(true);
      else if (intent.type === "help") setHelpOpen(true);
      else if (intent.type === "run") state.onRun(intent.id);
      else {
        pending.current = { key: intent.key, timer: window.setTimeout(clearPending, SEQUENCE_TIMEOUT_MS) };
        setPrefix(intent.key);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      clearPending();
    };
  }, [clearPending]);

  const setSingleKey = useCallback((on: boolean) => {
    writeSingleKey(on);
    setSingleKeyState(on);
  }, []);

  return { paletteOpen, setPaletteOpen, helpOpen, setHelpOpen, prefix, singleKey, setSingleKey };
}

/** The value after it stopped changing for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return debounced;
}
