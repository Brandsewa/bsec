import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

const asText = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

/** A query parameter as text, or "" when absent. */
export function useParam(name: "q" | "tab"): string {
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  return asText(search[name]);
}

/** A list's search box that also follows `?q=` (links from the command palette), including while the page is open. */
export function useSearchText(): [string, Dispatch<SetStateAction<string>>] {
  const fromUrl = useParam("q");
  const [text, setText] = useState(fromUrl);
  const [seen, setSeen] = useState(fromUrl);
  if (seen !== fromUrl) {
    setSeen(fromUrl);
    setText(fromUrl);
  }
  return [text, setText];
}

/**
 * `?create=1` opens a page's own create form (command palette and shortcuts). The parameter is dropped at once, so
 * reload and back do not reopen it. Without the role nothing opens; the server still checks every write.
 */
export function useCreateIntent(allowed: boolean, open: () => void): void {
  const search = useSearch({ strict: false }) as { create?: unknown };
  const navigate = useNavigate();
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  const wanted = !!search.create;
  useEffect(() => {
    if (!wanted) return;
    void navigate({ to: ".", search: ((prev: object) => ({ ...prev, create: undefined })) as never, replace: true });
    if (allowed) openRef.current();
  }, [wanted, allowed, navigate]);
}

/** The open tab of a page, kept in `?tab=` so a link can open one directly. The first id is the default. */
export function useTab<T extends string>(ids: readonly [T, ...T[]], aliases: Partial<Record<string, T>> = {}): [T, (next: T) => void] {
  const raw = useParam("tab");
  const navigate = useNavigate();
  const tab = ids.find((t) => t === raw) ?? aliases[raw] ?? ids[0];
  return [tab, (next) => void navigate({ to: ".", search: (next === ids[0] ? {} : { tab: next }) as never, replace: true })];
}
