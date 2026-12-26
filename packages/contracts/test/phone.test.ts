import { describe, expect, it } from "vitest";
import {
  clearE164,
  cleanPhoneValue,
  dialCodeFor,
  joinPhone,
  phoneProblem,
  phoneValueProblem,
  phoneVariants,
  splitPhone,
} from "../src/phone.ts";
import { hasSubdivisions, knownRegions, loadRegions, matchRegion, postalCodeProblem, postalRequired, regionsFor } from "../src/addresses/index.ts";

describe("phone numbers", () => {
  it("joins the country selector and the number, dropping a trunk zero", () => {
    expect(joinPhone("IN", "98765 43210")).toBe("+919876543210");
    expect(joinPhone("GB", "07911 123456")).toBe("+447911123456");
    expect(joinPhone("IT", "06 1234 5678")).toBe("+390612345678");
    expect(joinPhone("US", "(415) 555-2671")).toBe("+14155552671");
    expect(joinPhone("IN", "")).toBe("");
    // a pasted international number wins over the selector
    expect(joinPhone("IN", "+44 7911 123456")).toBe("+447911123456");
  });

  it("splits a stored value for the fields, keeping the chosen country when a dial code is shared", () => {
    expect(splitPhone("+14165550123", "CA")).toEqual({ country: "CA", national: "4165550123" });
    expect(splitPhone("+14155552671", "IN")).toEqual({ country: "US", national: "4155552671" });
    expect(splitPhone("9876543210", "IN")).toEqual({ country: "IN", national: "9876543210" });
    expect(splitPhone("", "us")).toEqual({ country: "US", national: "" });
  });

  it("keeps India's strict rule for a delivery contact and accepts other countries' numbers elsewhere", () => {
    expect(phoneProblem("IN", "+919876543210")).toBeNull();
    expect(phoneProblem("IN", "9876543210")).toBeNull();
    expect(phoneProblem("IN", "+14155552671")).not.toBeNull();
    expect(phoneProblem("IN", "+91123")).not.toBeNull();
    expect(phoneProblem("US", "+919876543210")).toBeNull();
    expect(phoneProblem("US", "415-555-2671")).toBeNull();
    expect(phoneValueProblem("+6591234567", "IN")).toBeNull();
    expect(phoneValueProblem("123", "IN")).not.toBeNull();
  });

  it("writes +digits only when a country code was given", () => {
    expect(cleanPhoneValue("+91 98765-43210")).toBe("+919876543210");
    expect(cleanPhoneValue("98765 43210")).toBe("9876543210");
    expect(cleanPhoneValue(" + ")).toBe("");
  });

  it("adds a country code only to numbers that clearly belong to the store's country", () => {
    expect(clearE164("9876543210", "IN")).toBe("+919876543210");
    expect(clearE164("919876543210", "IN")).toBe("+919876543210");
    expect(clearE164("09876543210", "IN")).toBe("+919876543210");
    expect(clearE164("9198765432", "IN")).toBe("+919198765432");
    expect(clearE164("(415) 555-2671", "US")).toBe("+14155552671");
    expect(clearE164("07911123456", "GB")).toBe("+447911123456");
    // unclear, foreign, already done or not a number: left alone
    for (const [value, country] of [["1234567890", "IN"], ["12345", "IN"], ["+919876543210", "IN"], ["9876543210", "DE"], ["call after 6", "IN"], ["9876543210 / 9876500000", "IN"]] as const) {
      expect(clearE164(value, country), `${value} ${country}`).toBeNull();
    }
  });

  it("finds the same number in every stored form, but only within the store's country", () => {
    expect(phoneVariants("+919876543210", "IN")).toEqual(expect.arrayContaining(["+919876543210", "919876543210", "9876543210"]));
    expect(phoneVariants("9876543210", "IN")).toContain("+919876543210");
    expect(phoneVariants("919876543210", "IN")).toContain("9876543210");
    expect(phoneVariants("+14155552671", "IN")).toEqual(["+14155552671", "14155552671"]);
    expect(phoneVariants("", "IN")).toEqual([]);
    expect(dialCodeFor("in")).toBe("91");
  });
});

describe("addresses", () => {
  it("knows which countries have a state list and loads it on demand", async () => {
    expect(hasSubdivisions("in")).toBe(true);
    expect(hasSubdivisions("AU")).toBe(true);
    expect(hasSubdivisions("DE")).toBe(false);
    expect((await loadRegions("AU")).find((r) => r.code === "NSW")?.name).toBe("New South Wales");
    expect((await loadRegions("AE")).map((r) => r.code)).toContain("Dubai");
    expect(await loadRegions("DE")).toEqual([]);
    expect((await loadRegions("US")).length).toBe(51);
    // tax places stay US and Canada only
    expect(regionsFor("AU")).toEqual([]);
  });

  it("matches a saved state by name, code or Indian ISO code", async () => {
    const india = knownRegions("IN")!;
    expect(matchRegion("IN", india, "karnataka")).toBe("Karnataka");
    expect(matchRegion("IN", india, "IN-KA")).toBe("Karnataka");
    expect(matchRegion("US", regionsFor("US"), "California")).toBe("CA");
    expect(matchRegion("AU", await loadRegions("AU"), "victoria")).toBe("VIC");
    expect(matchRegion("US", regionsFor("US"), "Karnataka")).toBe("");
  });

  it("does not ask for a postal code where there is none", () => {
    expect(postalRequired("AE")).toBe(false);
    expect(postalCodeProblem("AE", "")).toBeNull();
    expect(postalCodeProblem("DE", "")).not.toBeNull();
    expect(postalCodeProblem("IN", "")).not.toBeNull();
  });
});
