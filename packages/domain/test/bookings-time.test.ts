import { describe, expect, it } from "vitest";
import { addMonth, formatWhen, isoWeekday, localDate, zonedToUtc } from "../src/bookings/time.ts";
import { calendarInvite } from "../src/bookings/ics.ts";

describe("class times", () => {
  it("keeps the local start time across a daylight saving change", () => {
    // New York moves its clocks forward on 14 March 2027: 18:00 there is 23:00 UTC before it and 22:00 UTC after.
    expect(zonedToUtc("2027-03-09", "18:00", "America/New_York").toISOString()).toBe("2027-03-09T23:00:00.000Z");
    expect(zonedToUtc("2027-03-16", "18:00", "America/New_York").toISOString()).toBe("2027-03-16T22:00:00.000Z");
    expect(zonedToUtc("2027-01-06", "18:30", "Asia/Kolkata").toISOString()).toBe("2027-01-06T13:00:00.000Z");
  });

  it("handles the skipped and the repeated hour", () => {
    expect(zonedToUtc("2027-03-14", "02:30", "America/New_York").toISOString()).toBe("2027-03-14T07:30:00.000Z");
    expect(zonedToUtc("2027-11-07", "01:30", "America/New_York").toISOString()).toBe("2027-11-07T05:30:00.000Z");
  });

  it("names dates and weekdays in the store's zone, and months without overflowing", () => {
    expect(localDate(new Date("2027-01-05T20:00:00Z"), "Asia/Kolkata")).toBe("2027-01-06");
    expect(isoWeekday("2027-01-04")).toBe(1);
    expect(addMonth(new Date("2027-01-31T10:00:00Z")).toISOString()).toBe("2027-02-28T10:00:00.000Z");
    expect(formatWhen(new Date("2027-01-06T13:00:00Z"), "Europe/London")).toContain("13:00");
  });
});

describe("calendar invite", () => {
  it("is a valid event with the joining link, escaped and folded", () => {
    const ics = calendarInvite([{ uid: "b1", start: new Date("2027-01-06T13:00:00Z"), durationMinutes: 60, title: "Yoga, level 1; " + "स".repeat(60), url: "https://zoom.example/j/1", sequence: 0, cancelled: false }], new Date("2027-01-01T00:00:00Z"));
    expect(ics).toContain("DTSTART:20270106T130000Z\r\nDTEND:20270106T140000Z");
    expect(ics).toContain("SUMMARY:Yoga\\, level 1\\; ");
    expect(ics).toContain("LOCATION:https://zoom.example/j/1");
    for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });
});
