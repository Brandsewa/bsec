/**
 * Phone numbers, one rule for every form and for the server. A number is stored as `+<dial code><national number>` when
 * the country is known; numbers saved before this (bare digits) stay readable through `phoneVariants`.
 * Pure and small: the storefront ships it to the browser.
 */
import { DIAL_DATA, SHARED_DIAL_DATA } from "./addresses/dial-codes.ts";

interface DialRule {
  dial: string;
  lengths: number[];
  trunk: string;
}

const RULES: ReadonlyMap<string, DialRule> = new Map(
  DIAL_DATA.split(",").map((row) => {
    const [country = "", dial = "", lengths = "", trunk = ""] = row.split(":");
    return [country, { dial, lengths: lengths ? lengths.split(".").map(Number) : [], trunk }] as const;
  }),
);

const SHARED: ReadonlyMap<string, string> = new Map(SHARED_DIAL_DATA.split(",").map((p) => p.split(":") as [string, string]));

/** Every country that has a dial code, alphabetical by ISO code. */
export const PHONE_COUNTRIES: readonly string[] = [...RULES.keys()];

export function dialCodeFor(country: string): string | null {
  return RULES.get(country.toUpperCase())?.dial ?? null;
}

const digitsOnly = (v: string | null | undefined): string => (v ?? "").replace(/\D/g, "");

/** What is written to the database: `+digits` when the number was given with a country code, else the digits alone. */
export function cleanPhoneValue(raw: string | null | undefined): string {
  const text = (raw ?? "").trim();
  const digits = digitsOnly(text);
  return digits && text.startsWith("+") ? `+${digits}` : digits;
}

/** Splits `+<dial><national>`. `preferred` wins when several countries share the dial code (US and Canada). */
function splitInternational(digits: string, preferred: string): { country: string; dial: string; national: string } | null {
  for (let n = 1; n <= 3; n++) {
    const dial = digits.slice(0, n);
    const own = RULES.get(preferred)?.dial === dial ? preferred : (SHARED.get(dial) ?? [...RULES].find(([, r]) => r.dial === dial)?.[0]);
    if (own) return { country: own, dial, national: digits.slice(n) };
  }
  return null;
}

/** What the country selector and the number box show for a stored value. */
export function splitPhone(value: string | null | undefined, defaultCountry: string): { country: string; national: string } {
  const fallback = defaultCountry.toUpperCase();
  const clean = cleanPhoneValue(value);
  if (clean.startsWith("+")) {
    const parts = splitInternational(clean.slice(1), fallback);
    if (parts) return { country: parts.country, national: parts.national };
  }
  return { country: fallback, national: clean.replace(/^\+/, "") };
}

/** Joins the selector and the number box. A leading trunk zero is dropped. Empty number, empty value. */
export function joinPhone(country: string, national: string): string {
  const rule = RULES.get(country.toUpperCase());
  let digits = digitsOnly(national);
  if (!rule) return digits;
  // A whole international number pasted into the box replaces the selection.
  if (national.trim().startsWith("+")) return `+${digits}`;
  if (rule.trunk && digits.startsWith(rule.trunk) && rule.lengths.includes(digits.length - rule.trunk.length)) digits = digits.slice(rule.trunk.length);
  return digits ? `+${rule.dial}${digits}` : "";
}

/** The national digits of a number for `country`, whether or not it was written with the country code. */
export function normalizePhone(country: string, phone: string | null | undefined): string {
  const c = country.toUpperCase();
  const digits = digitsOnly(phone);
  const dial = dialCodeFor(c);
  if (dial && (phone ?? "").trim().startsWith("+") && digits.startsWith(dial)) return digits.slice(dial.length);
  if ((c === "US" || c === "CA") && digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  if (c === "IN" && digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  return digits;
}

function nationalProblem(country: string, national: string): string | null {
  switch (country) {
    case "IN":
      return /^[6-9][0-9]{9}$/.test(national) ? null : "Valid 10-digit Indian phone number required";
    case "US":
    case "CA":
      return /^[2-9]\d{2}[2-9]\d{6}$/.test(national) ? null : "Valid 10-digit phone number required";
    default: {
      const lengths = RULES.get(country)?.lengths ?? [];
      const ok = lengths.length > 0 ? lengths.includes(national.length) : national.length >= 7 && national.length <= 15;
      return ok ? null : "A valid phone number is required";
    }
  }
}

/** A number as a record holds it: judged by its own country code, or by `defaultCountry` when it has none. */
export function phoneValueProblem(value: string | null | undefined, defaultCountry: string): string | null {
  const { country } = splitPhone(value, defaultCountry);
  return nationalProblem(country, normalizePhone(country, value));
}

/**
 * The contact number for a delivery to `country`. India needs an Indian mobile (its couriers call it); elsewhere a number
 * from any country is accepted when it is valid for its own country code.
 */
export function phoneProblem(country: string, phone: string | undefined): string | null {
  const c = country.toUpperCase();
  const text = (phone ?? "").trim();
  if (c !== "IN" && text.startsWith("+")) return phoneValueProblem(text, c);
  if (c === "IN" && text.startsWith("+") && !digitsOnly(text).startsWith("91")) return nationalProblem("IN", "");
  return nationalProblem(c, normalizePhone(c, text));
}

/**
 * Numbers that clearly belong to a country: used to add the country code to old records. Deliberately narrow; anything
 * else is left exactly as it is.
 */
const CLEAR_NATIONAL: Readonly<Record<string, RegExp>> = {
  IN: /^(?:91|0)?([6-9]\d{9})$/,
  US: /^1?([2-9]\d{2}[2-9]\d{6})$/,
  CA: /^1?([2-9]\d{2}[2-9]\d{6})$/,
  GB: /^0(7\d{9})$/,
  AU: /^0(4\d{8})$/,
  AE: /^0(5\d{8})$/,
  SG: /^([89]\d{7})$/,
};

/** `+…` for an old number that clearly matches the store's country, else null (leave it). Never changes a `+` number. */
export function clearE164(raw: string | null | undefined, storeCountry: string): string | null {
  const text = (raw ?? "").trim();
  if (!text || !/^[0-9 ().-]+$/.test(text)) return null;
  const country = storeCountry.toUpperCase();
  const dial = dialCodeFor(country);
  const national = CLEAR_NATIONAL[country]?.exec(digitsOnly(text))?.[1];
  return dial && national ? `+${dial}${national}` : null;
}

/**
 * Every way the same number may already be stored, for finding a customer or their orders. The bare national form only
 * counts for the store's own country, so two countries' numbers are never mixed up.
 */
export function phoneVariants(raw: string | null | undefined, storeCountry: string): string[] {
  const clean = cleanPhoneValue(raw);
  if (!clean) return [];
  const country = storeCountry.toUpperCase();
  const dial = dialCodeFor(country);
  const out = new Set([clean, clean.replace(/^\+/, "")]);
  if (dial) {
    let national: string | null = null;
    if (clean.startsWith(`+${dial}`)) national = clean.slice(dial.length + 1);
    else if (!clean.startsWith("+")) {
      national = clean.startsWith(dial) && nationalProblem(country, clean.slice(dial.length)) === null ? clean.slice(dial.length) : clean;
      if (nationalProblem(country, national) !== null) national = null;
    }
    if (national) for (const v of [national, `+${dial}${national}`, `${dial}${national}`]) out.add(v);
  }
  return [...out];
}
