"use client";

import { useSyncExternalStore } from "react";

const noChanges = () => () => undefined;

export const whenHere = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/**
 * A moment in the shopper's own time zone. Only the browser knows it, so nothing is written on the server: hydration keeps
 * the server's text, which would leave the server's time zone on the page.
 */
export function LocalTime({ iso }: { iso: string }) {
  const mounted = useSyncExternalStore(noChanges, () => true, () => false);
  return <time dateTime={iso}>{mounted ? whenHere(iso) : "…"}</time>;
}
