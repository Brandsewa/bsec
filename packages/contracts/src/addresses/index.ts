/**
 * The single source for address rules: countries' states or provinces, field labels, postal codes. Shared by every form
 * (admin, Super Admin, storefront) and by the server, which re-exports it as `@bs/domain/addresses`. Pure.
 */
import { phoneProblem } from "../phone.ts";

export * from "../phone.ts";

export interface RegionOption {
  /** What is stored in the address: the postal code for US, CA and Australia; the name elsewhere (India: GST name). */
  code: string;
  name: string;
}

const parseRegions = (packed: string): RegionOption[] =>
  packed.split(";").map((entry) => {
    const [code = "", name] = entry.split("|");
    return { code, name: name ?? code };
  });

/** States and union territories, as used for GST place of supply. */
export const INDIAN_STATES: readonly string[] = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir",
  "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
  "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
];

const IN_NAME_BY_CODE: Readonly<Record<string, string>> = {
  AN: "Andaman and Nicobar Islands", AP: "Andhra Pradesh", AR: "Arunachal Pradesh", AS: "Assam", BR: "Bihar", CH: "Chandigarh",
  CG: "Chhattisgarh", DD: "Dadra and Nagar Haveli and Daman and Diu", DN: "Dadra and Nagar Haveli and Daman and Diu", DL: "Delhi",
  GA: "Goa", GJ: "Gujarat", HR: "Haryana", HP: "Himachal Pradesh", JK: "Jammu and Kashmir", JH: "Jharkhand", KA: "Karnataka",
  KL: "Kerala", LA: "Ladakh", LD: "Lakshadweep", MP: "Madhya Pradesh", MH: "Maharashtra", MN: "Manipur", ML: "Meghalaya",
  MZ: "Mizoram", NL: "Nagaland", OD: "Odisha", OR: "Odisha", PY: "Puducherry", PB: "Punjab", RJ: "Rajasthan", SK: "Sikkim",
  TN: "Tamil Nadu", TG: "Telangana", TS: "Telangana", TR: "Tripura", UP: "Uttar Pradesh", UT: "Uttarakhand", UK: "Uttarakhand",
  WB: "West Bengal",
};

/** A state name or ISO code, as the GST name; "" when it is neither. */
export function indianStateName(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  return INDIAN_STATES.find((s) => s.toLowerCase() === raw.toLowerCase()) ?? IN_NAME_BY_CODE[raw.toUpperCase().replace(/^IN-/, "")] ?? "";
}

export const US_STATES: readonly RegionOption[] = parseRegions(
  "AL|Alabama;AK|Alaska;AZ|Arizona;AR|Arkansas;CA|California;CO|Colorado;CT|Connecticut;DE|Delaware;DC|District of Columbia;FL|Florida;GA|Georgia;HI|Hawaii;ID|Idaho;IL|Illinois;IN|Indiana;IA|Iowa;KS|Kansas;KY|Kentucky;LA|Louisiana;ME|Maine;MD|Maryland;MA|Massachusetts;MI|Michigan;MN|Minnesota;MS|Mississippi;MO|Missouri;MT|Montana;NE|Nebraska;NV|Nevada;NH|New Hampshire;NJ|New Jersey;NM|New Mexico;NY|New York;NC|North Carolina;ND|North Dakota;OH|Ohio;OK|Oklahoma;OR|Oregon;PA|Pennsylvania;RI|Rhode Island;SC|South Carolina;SD|South Dakota;TN|Tennessee;TX|Texas;UT|Utah;VT|Vermont;VA|Virginia;WA|Washington;WV|West Virginia;WI|Wisconsin;WY|Wyoming",
);

export const CA_PROVINCES: readonly RegionOption[] = parseRegions(
  "AB|Alberta;BC|British Columbia;MB|Manitoba;NB|New Brunswick;NL|Newfoundland and Labrador;NT|Northwest Territories;NS|Nova Scotia;NU|Nunavut;ON|Ontario;PE|Prince Edward Island;QC|Quebec;SK|Saskatchewan;YT|Yukon",
);

/** US and Canada only: the places tax rates and registrations are keyed by. Forms use `loadRegions`. */
export function regionsFor(country: string): readonly RegionOption[] {
  switch (country.toUpperCase()) {
    case "US":
      return US_STATES;
    case "CA":
      return CA_PROVINCES;
    default:
      return [];
  }
}

type Loader = () => Promise<{ default: string }>;
/** One chunk per country, fetched only when that country is chosen (the storefront has a JavaScript budget). */
const LOADERS: Readonly<Record<string, Loader>> = {
  AE: () => import("./regions/ae.ts"), AR: () => import("./regions/ar.ts"), AU: () => import("./regions/au.ts"),
  BR: () => import("./regions/br.ts"), CL: () => import("./regions/cl.ts"), CN: () => import("./regions/cn.ts"),
  CO: () => import("./regions/co.ts"), EG: () => import("./regions/eg.ts"), ES: () => import("./regions/es.ts"),
  GT: () => import("./regions/gt.ts"), HK: () => import("./regions/hk.ts"), ID: () => import("./regions/id.ts"),
  IE: () => import("./regions/ie.ts"), IT: () => import("./regions/it.ts"), JP: () => import("./regions/jp.ts"),
  KR: () => import("./regions/kr.ts"), MX: () => import("./regions/mx.ts"), MY: () => import("./regions/my.ts"),
  NG: () => import("./regions/ng.ts"), NZ: () => import("./regions/nz.ts"), PA: () => import("./regions/pa.ts"),
  PE: () => import("./regions/pe.ts"), PH: () => import("./regions/ph.ts"), PT: () => import("./regions/pt.ts"),
  RO: () => import("./regions/ro.ts"), RU: () => import("./regions/ru.ts"), TH: () => import("./regions/th.ts"),
  ZA: () => import("./regions/za.ts"),
};

/** True when addresses in this country name a state or province, so the form shows a list and requires one. */
export function hasSubdivisions(country: string): boolean {
  const c = country.toUpperCase();
  return c === "IN" || c === "US" || c === "CA" || c in LOADERS;
}

/** The lists that need no download; null when the country's list must be loaded or it has none. */
export function knownRegions(country: string): readonly RegionOption[] | null {
  const c = country.toUpperCase();
  if (c === "IN") return INDIAN_STATES.map((s) => ({ code: s, name: s }));
  return c === "US" || c === "CA" ? regionsFor(c) : null;
}

export async function loadRegions(country: string): Promise<readonly RegionOption[]> {
  const known = knownRegions(country);
  if (known) return known;
  const loader = LOADERS[country.toUpperCase()];
  return loader ? parseRegions((await loader()).default) : [];
}

/** The option a saved value (code or name, any case) stands for, as the value the list holds; "" when none does. */
export function matchRegion(country: string, options: readonly RegionOption[], value: string | null | undefined): string {
  const raw = (value ?? "").trim().toLowerCase();
  if (!raw) return "";
  const hit = options.find((o) => o.code.toLowerCase() === raw || o.name.toLowerCase() === raw);
  if (hit) return hit.code;
  return country.toUpperCase() === "IN" ? indianStateName(value) : "";
}

const REGION_LABELS: Readonly<Record<string, string>> = {
  IN: "State", US: "State", CA: "Province", AU: "State / territory", AE: "Emirate", JP: "Prefecture", IE: "County",
  CN: "Province", ES: "Province", IT: "Province", ZA: "Province", KR: "Province", AR: "Province", BR: "State", MX: "State",
  MY: "State", NG: "State", NZ: "Region", CL: "Region", PE: "Region", PH: "Province", TH: "Province",
};

export function regionLabel(country: string): string {
  return REGION_LABELS[country.toUpperCase()] ?? "State / region";
}

export const POSTAL_LABEL: Readonly<Record<string, string>> = { IN: "pincode", US: "ZIP code", CA: "postal code" };

export function postalLabel(country: string): string {
  const c = country.toUpperCase();
  return c === "IN" ? "PIN code" : c === "US" ? "ZIP code" : c === "IE" ? "Eircode" : "Postal code";
}

/** Countries whose addresses have no postal code (or, for Ireland, where few people use it). */
const NO_POSTAL = new Set(
  "AE AG AO AW BF BI BJ BS BW BZ CD CF CG CI CK CM DJ DM ER FJ GA GD GM GQ GY HK IE JM KI KM KN KP LC ML MO MR MW NR NU QA RW SB SC SL SO SR ST SY TD TG TK TL TO TT TV UG VU YE ZW".split(" "),
);

export function postalRequired(country: string): boolean {
  return !NO_POSTAL.has(country.toUpperCase());
}

const CA_POSTAL = /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d$/i;

export function postalCodeProblem(country: string, postalCode: string | undefined): string | null {
  const code = (postalCode ?? "").trim();
  const c = country.toUpperCase();
  switch (c) {
    case "IN":
      return /^[1-9][0-9]{5}$/.test(code) ? null : "Valid 6-digit Indian pincode required";
    case "US":
      return /^\d{5}(-\d{4})?$/.test(code) ? null : "Valid US ZIP code required (12345 or 12345-6789)";
    case "CA":
      return CA_POSTAL.test(code) ? null : "Valid Canadian postal code required (for example M5V 2T6)";
    default:
      if (!code && !postalRequired(c)) return null;
      return /^[A-Za-z0-9][A-Za-z0-9 -]{1,10}$/.test(code) ? null : "A valid postal code is required";
  }
}

export interface AddressCheck {
  country: string;
  state?: string | undefined;
  postalCode?: string | undefined;
  phone?: string | undefined;
}

export function addressProblem(a: AddressCheck, opts: { phoneRequired?: boolean | undefined } = {}): string | null {
  const postal = postalCodeProblem(a.country, a.postalCode);
  if (postal) return postal;
  if (a.phone !== undefined && (opts.phoneRequired || a.phone.trim() !== "")) {
    const p = phoneProblem(a.country, a.phone);
    if (p) return p;
  }
  const c = a.country.toUpperCase();
  if ((c === "US" || c === "CA") && !/^[A-Za-z]{2}$/.test((a.state ?? "").trim())) {
    return c === "US" ? "Choose a US state" : "Choose a Canadian province";
  }
  return null;
}

