import { describe, expect, it } from "vitest";
import { pickupChoices } from "./pickup-slots.ts";

describe("pickupChoices", () => {
  it("offers three days and drops today's slots that have started (Indian time)", () => {
    const morning = pickupChoices(new Date("2026-12-22T03:00:00Z")); // 08:30 IST
    expect(morning.map((d) => d.date)).toEqual(["2026-12-22", "2026-12-23", "2026-12-24"]);
    expect(morning[0]!.slots).toEqual(["10:00", "14:00"]);
    expect(pickupChoices(new Date("2026-12-22T06:00:00Z"))[0]!.slots).toEqual(["14:00"]); // 11:30 IST
    expect(pickupChoices(new Date("2026-12-22T13:00:00Z"))[0]!.date).toBe("2026-12-23"); // 18:30 IST
  });
});
