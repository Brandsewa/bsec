import { describe, expect, it } from "vitest";
import { keyIntent, matchCommands, modKeyLabel, pushRecent, readRecent, readSingleKey, writeSingleKey, type KeyState, type KeyTarget, type ShortcutCommand } from "../src/command/logic.ts";

const commands: ShortcutCommand[] = [
  { id: "orders", title: "Orders", group: "Go to", shortcut: ["g", "o"] },
  { id: "new-order", title: "Create order", group: "Create", shortcut: ["c", "o"] },
  { id: "taxes", title: "Taxes", group: "Settings", keywords: "gst vat" },
];
const state: KeyState = { prefix: null, paletteOpen: false, otherModalOpen: false, singleKey: true };
const page: KeyTarget = { closest: () => null };
/** A target that matches any selector containing `part`. */
const inside = (part: string): KeyTarget => ({ closest: (selector) => (selector.split(", ").some((s) => s.startsWith(part)) ? {} : null) });

describe("keyIntent", () => {
  it("runs a two-key sequence", () => {
    expect(keyIntent({ key: "g" }, page, commands, state)).toEqual({ type: "prefix", key: "g" });
    expect(keyIntent({ key: "o" }, page, commands, { ...state, prefix: "g" })).toEqual({ type: "run", id: "orders" });
    expect(keyIntent({ key: "z" }, page, commands, { ...state, prefix: "g" })).toEqual({ type: "none" });
  });

  it("opens search with /, help with ? and toggles with Ctrl or Cmd+K", () => {
    expect(keyIntent({ key: "/" }, page, commands, state).type).toBe("open-palette");
    expect(keyIntent({ key: "?", shiftKey: true }, page, commands, state).type).toBe("help");
    expect(keyIntent({ key: "k", ctrlKey: true }, page, commands, state).type).toBe("toggle-palette");
    expect(keyIntent({ key: "K", metaKey: true }, page, commands, { ...state, paletteOpen: true }).type).toBe("toggle-palette");
  });

  it("stays out of the way while typing, composing, repeating or behind a dialog", () => {
    for (const target of [inside("input"), inside("textarea"), inside("select"), inside("[contenteditable]"), inside('[role="grid"]'), inside('[role="menu"]')]) {
      expect(keyIntent({ key: "g" }, target, commands, state).type).toBe("none");
    }
    expect(keyIntent({ key: "g", isComposing: true }, page, commands, state).type).toBe("none");
    expect(keyIntent({ key: "g", keyCode: 229 }, page, commands, state).type).toBe("none");
    expect(keyIntent({ key: "g", repeat: true }, page, commands, state).type).toBe("none");
    expect(keyIntent({ key: "g", defaultPrevented: true }, page, commands, state).type).toBe("none");
    expect(keyIntent({ key: "g", ctrlKey: true }, page, commands, state).type).toBe("none");
    expect(keyIntent({ key: "g" }, page, commands, { ...state, otherModalOpen: true }).type).toBe("none");
    expect(keyIntent({ key: "k", ctrlKey: true }, page, commands, { ...state, otherModalOpen: true }).type).toBe("none");
  });

  it("lets Ctrl+K work from a plain input but leaves it to a rich text editor", () => {
    expect(keyIntent({ key: "k", ctrlKey: true }, inside("input"), commands, state).type).toBe("toggle-palette");
    expect(keyIntent({ key: "k", ctrlKey: true }, inside("[contenteditable]"), commands, state).type).toBe("none");
  });

  it("honours the single-key switch but keeps Ctrl+K", () => {
    const off = { ...state, singleKey: false };
    expect(keyIntent({ key: "/" }, page, commands, off).type).toBe("none");
    expect(keyIntent({ key: "g" }, page, commands, off).type).toBe("none");
    expect(keyIntent({ key: "k", ctrlKey: true }, page, commands, off).type).toBe("toggle-palette");
  });

  it("ignores a keydown without a key, as Chrome sends when an autofill suggestion is picked (BSEC-ADMIN-5)", () => {
    expect(keyIntent({}, page, commands, state).type).toBe("none");
    expect(keyIntent({ key: undefined, ctrlKey: true }, page, commands, { ...state, prefix: "g" }).type).toBe("none");
  });

  it("never claims Ctrl+B, which toggles the sidebar", () => {
    expect(keyIntent({ key: "b", ctrlKey: true }, page, commands, state).type).toBe("none");
  });
});

describe("matchCommands", () => {
  it("matches every word against title, group and keywords, title first", () => {
    expect(matchCommands(commands, "ord").map((c) => c.id)).toEqual(["orders", "new-order"]);
    expect(matchCommands(commands, "gst").map((c) => c.id)).toEqual(["taxes"]);
    expect(matchCommands(commands, "create ord").map((c) => c.id)).toEqual(["new-order"]);
    expect(matchCommands(commands, "nothing")).toEqual([]);
  });
});

describe("preferences", () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  };
  const blocked = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  };

  it("defaults single-key shortcuts on and remembers off", () => {
    const s = memory();
    expect(readSingleKey(s)).toBe(true);
    writeSingleKey(false, s);
    expect(readSingleKey(s)).toBe(false);
    expect(readSingleKey(blocked)).toBe(true);
    expect(() => writeSingleKey(false, blocked)).not.toThrow();
  });

  it("keeps the five most recent ids without duplicates", () => {
    const s = memory();
    for (const id of ["a", "b", "c", "d", "e", "f", "c"]) pushRecent("t", id, s);
    expect(readRecent("t", s)).toEqual(["c", "f", "e", "d", "b"]);
    expect(readRecent("t", blocked)).toEqual([]);
  });

  it("labels the modifier by platform", () => {
    expect(modKeyLabel("MacIntel")).toBe("⌘");
    expect(modKeyLabel("Win32")).toBe("Ctrl");
  });
});
