/** Turns an order's free-form shipping address into what a supplier expects. */
import { listCountries } from "@bs/contracts";
import { stateCodeForName } from "../apps/regions.ts";
import { toCountryCode } from "../orders/shipping-rules.ts";
import { readAddress } from "../shipping/delhivery.ts";
import type { SupplierAddress } from "./types.ts";

const US =
  "AL:Alabama,AK:Alaska,AZ:Arizona,AR:Arkansas,CA:California,CO:Colorado,CT:Connecticut,DE:Delaware,DC:District of Columbia," +
  "FL:Florida,GA:Georgia,HI:Hawaii,ID:Idaho,IL:Illinois,IN:Indiana,IA:Iowa,KS:Kansas,KY:Kentucky,LA:Louisiana,ME:Maine," +
  "MD:Maryland,MA:Massachusetts,MI:Michigan,MN:Minnesota,MS:Mississippi,MO:Missouri,MT:Montana,NE:Nebraska,NV:Nevada," +
  "NH:New Hampshire,NJ:New Jersey,NM:New Mexico,NY:New York,NC:North Carolina,ND:North Dakota,OH:Ohio,OK:Oklahoma,OR:Oregon," +
  "PA:Pennsylvania,PR:Puerto Rico,RI:Rhode Island,SC:South Carolina,SD:South Dakota,TN:Tennessee,TX:Texas,UT:Utah," +
  "VT:Vermont,VA:Virginia,WA:Washington,WV:West Virginia,WI:Wisconsin,WY:Wyoming";
const CA =
  "AB:Alberta,BC:British Columbia,MB:Manitoba,NB:New Brunswick,NL:Newfoundland and Labrador,NS:Nova Scotia,NT:Northwest Territories," +
  "NU:Nunavut,ON:Ontario,PE:Prince Edward Island,QC:Quebec,SK:Saskatchewan,YT:Yukon";

const table = (raw: string) => new Map(raw.split(",").flatMap((p) => {
  const [code, name] = p.split(":") as [string, string];
  return [[code.toLowerCase(), code], [name.toLowerCase(), code]] as [string, string][];
}));
const STATES: Readonly<Record<string, Map<string, string>>> = { US: table(US), CA: table(CA) };

let byName: Map<string, string> | null = null;
function countryCode(raw: string): string | null {
  const code = toCountryCode(raw);
  if (code && code.length === 2) return code.toUpperCase();
  byName ??= new Map(listCountries().map((c) => [c.name.toLowerCase(), c.code]));
  return byName.get(raw.trim().toLowerCase()) ?? null;
}

export function stateFor(country: string, raw: string): string {
  const value = raw.trim();
  if (country === "IN") return stateCodeForName(value) ?? value;
  return STATES[country]?.get(value.toLowerCase().replace(new RegExp(`^${country.toLowerCase()}-`), "")) ?? value;
}

/** The address, or a sentence saying what is missing from it. */
export function supplierAddress(raw: unknown, fallbackCountry: string | null): SupplierAddress | string {
  const a = readAddress(raw);
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const country = countryCode(a.country || (fallbackCountry ?? ""));
  const words = a.name.split(/\s+/).filter(Boolean);
  if (!words.length) return "The order address has no name";
  if (!a.line) return "The order address has no street";
  if (!a.city) return "The order address has no city";
  if (!a.pincode) return "The order address has no postal code";
  if (!country) return "The order address has no recognised country";
  const text = (k: string) => (typeof o[k] === "string" ? (o[k] as string).trim() : "");
  const line1 = text("addressLine1") || text("line1") || a.line;
  return {
    name: words.join(" "),
    firstName: words[0] ?? "",
    // Suppliers require both parts; a single name is repeated rather than invented.
    lastName: words.slice(1).join(" ") || (words[0] ?? ""),
    company: text("company"),
    phone: a.phone,
    line1,
    line2: line1 === a.line ? "" : text("addressLine2") || text("line2"),
    city: a.city,
    state: a.state ? stateFor(country, a.state) : "",
    postalCode: a.pincode,
    country,
  };
}

