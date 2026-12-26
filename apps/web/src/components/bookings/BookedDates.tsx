"use client";

import { LocalTime } from "./LocalTime.tsx";

/** A class with its dates chosen: its quantity is fixed and nothing is shipped. */
export const isBookedLine = (item: { properties?: unknown }) => Boolean((item.properties as { booking?: { sessions?: unknown[] } } | null | undefined)?.booking?.sessions?.length);

/** The dates on a class line in the cart, in the shopper's time zone. */
export function BookedDates({ properties }: { properties: Record<string, unknown> | null | undefined }) {
  const sessions = (properties as { booking?: { sessions?: Array<{ id: string; startsAt: string; places: number }> } } | null)?.booking?.sessions;
  if (!sessions?.length) return null;
  return (
    <ul className="text-xs text-muted-foreground">
      {sessions.map((s) => (
        <li key={s.id}>
          <LocalTime iso={s.startsAt} />
          {s.places > 1 ? ` × ${s.places}` : ""}
        </li>
      ))}
    </ul>
  );
}
