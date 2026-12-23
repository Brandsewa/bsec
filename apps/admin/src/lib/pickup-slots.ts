/**
 * The pickup days and slots Delhivery's own dashboard offers. There is no API that lists them, so these mirror the
 * dashboard: three days, two slots, and nothing already started.
 */
export const PICKUP_SLOTS = [
  { time: "10:00", label: "10:00 – 14:00" },
  { time: "14:00", label: "14:00 – 18:00" },
] as const;

export interface PickupDay {
  date: string;
  label: string;
  slots: string[];
}

/** `now` in any timezone; days and times are Indian. */
export function pickupChoices(now: Date): PickupDay[] {
  const ist = new Date(now.getTime() + 5.5 * 3_600_000);
  const clock = ist.toISOString().slice(11, 16);
  const days: PickupDay[] = [];
  for (let offset = 0; days.length < 3; offset += 1) {
    const day = new Date(ist.getTime() + offset * 86_400_000);
    const slots = PICKUP_SLOTS.map((s) => s.time as string).filter((time) => offset > 0 || time > clock);
    if (slots.length === 0) continue;
    const date = day.toISOString().slice(0, 10);
    const label = offset === 0 ? "Today" : day.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
    days.push({ date, label, slots });
  }
  return days;
}
