import { useNavigate, useRouteContext, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

const asText = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");

/** A list's search box that also follows `?q=` (links from the command palette), including while the page is open. */
export function useSearchText(): [string, Dispatch<SetStateAction<string>>] {
  const search = useSearch({ strict: false }) as { q?: unknown };
  const fromUrl = asText(search.q);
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
 * reload and back do not reopen it. Without the permission nothing opens; the server still checks every write.
 */
export function useCreateIntent(permission: string, open: () => void): void {
  const search = useSearch({ strict: false }) as { create?: unknown };
  const context = useRouteContext({ strict: false }) as { store?: { permissions?: string[] } | null };
  const navigate = useNavigate();
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  const wanted = !!search.create;
  const allowed = context.store?.permissions?.includes(permission) ?? false;
  useEffect(() => {
    if (!wanted) return;
    void navigate({ to: ".", search: ((prev: object) => ({ ...prev, create: undefined })) as never, replace: true });
    if (allowed) openRef.current();
  }, [wanted, allowed, navigate]);
}
