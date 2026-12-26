/** A calendar invite (RFC 5545) for booked classes. */
export interface IcsEvent {
  uid: string;
  start: Date;
  durationMinutes: number;
  title: string;
  url: string | null;
  /** Raised each time the booking changes, so calendars replace the earlier entry. */
  sequence: number;
  cancelled: boolean;
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const escape = (v: string) => v.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Lines are folded at 75 octets, never inside a character. */
function fold(line: string): string {
  const out: string[] = [];
  let current = "";
  for (const ch of line) {
    if (Buffer.byteLength(current + ch) > (out.length === 0 ? 75 : 74)) {
      out.push(current);
      current = "";
    }
    current += ch;
  }
  out.push(current);
  return out.join("\r\n ");
}

export function calendarInvite(events: IcsEvent[], now = new Date()): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//bsec//Bookings//EN", "METHOD:PUBLISH"];
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}@bookings`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(e.start)}`,
      `DTEND:${stamp(new Date(e.start.getTime() + e.durationMinutes * 60_000))}`,
      `SEQUENCE:${e.sequence}`,
      `SUMMARY:${escape(e.title)}`,
      ...(e.url ? [`LOCATION:${escape(e.url)}`, `DESCRIPTION:${escape(`Join: ${e.url}`)}`] : []),
      `STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
