"use client";

import React, { useSyncExternalStore } from "react";

const STYLE: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
const never = () => () => {};

/**
 * A date and time in the visitor's own timezone. The server cannot know it, so it writes India time and the browser
 * replaces that with its own once the page is interactive.
 */
export function LocalTime({ iso }: { iso: string }) {
  const text = useSyncExternalStore(
    never,
    () => new Date(iso).toLocaleString(undefined, STYLE),
    () => new Date(iso).toLocaleString("en-IN", { ...STYLE, timeZone: "Asia/Kolkata" }),
  );
  return <time dateTime={iso}>{text}</time>;
}
