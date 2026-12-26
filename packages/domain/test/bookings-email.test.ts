import { describe, expect, it } from "vitest";
import { renderEmail } from "../src/system/email-templates.ts";

const brand = { storeName: "Yoga Room", baseUrl: "https://yoga.example" };
const line = { title: "Morning yoga", when: "Wednesday, 6 January 2027 at 13:00 GMT", joinUrl: "https://zoom.example/j/1" };

describe("booking emails", () => {
  it("carry the date as formatted for the shopper, the joining link and the account link", () => {
    for (const template of ["booking_confirmed", "booking_reminder", "booking_changed"]) {
      const r = renderEmail(template, brand, { bookingLines: [line], accountUrl: "https://yoga.example/account/bookings" }, "Booking");
      for (const part of [line.when, line.joinUrl, "https://yoga.example/account/bookings"]) {
        expect(r.html).toContain(part);
        expect(r.text).toContain(part);
      }
    }
  });

  it("give no joining link for a cancelled booking, and never link anything but https", () => {
    const r = renderEmail("booking_changed", brand, { bookingCancelled: true, bookingLines: [{ ...line, joinUrl: null }] }, "Cancelled");
    expect(r.text).toContain("cancelled");
    expect(r.html).not.toContain("zoom.example");
    expect(renderEmail("booking_confirmed", brand, { bookingLines: [{ ...line, joinUrl: "javascript:alert(1)" }] }, "x").html).not.toContain("javascript:");
  });

  it("asks a pass holder to renew, without charging anything", () => {
    const r = renderEmail("booking_pass_renewal", brand, { productUrl: "https://yoga.example/products/yoga" }, "Pass");
    expect(r.text).toContain("does not renew by itself");
    expect(r.html).toContain("https://yoga.example/products/yoga");
  });
});
