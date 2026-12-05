/**
 * Suggested tax rates a merchant may load, review and confirm (ADR-056). Never applied automatically, and a later change
 * here never changes a store's saved rates. Check each against its source when changing it, and move SUGGESTED_AS_OF.
 */
export const SUGGESTED_AS_OF = "5 December 2026";

export interface SuggestedRate {
  region: string;
  taxName: string;
  rateBps: number;
  mode: "add" | "replace";
}

/** QST is 9.975%; rates are whole basis points, so it is stored as 9.98%. Canada: federal GST, HST provinces (instead of GST), and provincial taxes (on top of GST). */
export const CANADA_RATES: readonly SuggestedRate[] = [
  { region: "*", taxName: "GST", rateBps: 500, mode: "add" },
  { region: "ON", taxName: "HST", rateBps: 1300, mode: "replace" },
  { region: "NB", taxName: "HST", rateBps: 1500, mode: "replace" },
  { region: "NL", taxName: "HST", rateBps: 1500, mode: "replace" },
  { region: "NS", taxName: "HST", rateBps: 1400, mode: "replace" },
  { region: "PE", taxName: "HST", rateBps: 1500, mode: "replace" },
  { region: "BC", taxName: "PST", rateBps: 700, mode: "add" },
  { region: "SK", taxName: "PST", rateBps: 600, mode: "add" },
  { region: "MB", taxName: "RST", rateBps: 700, mode: "add" },
  { region: "QC", taxName: "QST", rateBps: 998, mode: "add" },
];

export const CANADA_SOURCE_URL = "https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/charge-collect-which-rate.html";

/** India GST slabs since 22 September 2025, offered as tax classes. */
export const INDIA_CLASSES: ReadonlyArray<{ name: string; rateBps: number }> = [
  { name: "GST 0%", rateBps: 0 },
  { name: "GST 3%", rateBps: 300 },
  { name: "GST 5%", rateBps: 500 },
  { name: "GST 18%", rateBps: 1800 },
  { name: "GST 40%", rateBps: 4000 },
];

export const INDIA_SOURCE_URL = "https://www.cbic.gov.in/";
