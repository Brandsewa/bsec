import { GA4_ID, GOOGLE_SITE_VERIFICATION, META_PIXEL_ID, META_TEST_EVENT_CODE, type ConsentSettings } from "@bs/contracts";

/**
 * The services a store can connect (ADR-047). A later provider is one entry here (and, if it needs a saved value, a field in
 * `ConsentSettings.integrations`): the page draws the card, the guided setup, the validation and the status from it.
 */

export type ConnectionField = "ga4MeasurementId" | "metaPixelId" | "metaTestEventCode" | "googleSiteVerification";
export type ConnectionValues = Record<ConnectionField, string>;

export interface ProviderField {
  key: ConnectionField;
  label: string;
  placeholder: string;
  maxLength: number;
  pattern: RegExp;
  error: string;
  /** Applied before validating and saving. */
  clean: (value: string) => string;
}

export interface Provider {
  id: "ga4" | "meta" | "search-console" | "merchant-center";
  name: string;
  summary: string;
  steps: string[];
  tracked: string;
  fields: ProviderField[];
}

const trim = (v: string) => v.trim();
const upper = (v: string) => v.trim().toUpperCase();

export const PROVIDERS: Provider[] = [
  {
    id: "ga4",
    name: "Google Analytics 4",
    summary: "Visits and the shopping journey in your own Google Analytics.",
    steps: [
      "At analytics.google.com create an account and a property for your store, if you do not have one.",
      "Open Admin, then Data streams, add a Web stream with your store address.",
      "Copy the Measurement ID (it starts with G-), paste it here and save.",
      "Key event: mark only purchase (Admin, then Events or Key events). Google usually marks it for you once the first purchase arrives.",
    ],
    tracked:
      "Page views, view item list, view item, search, add to cart, view cart, remove from cart, begin checkout, shipping and payment choice, and purchase. Only for visitors who accept analytics cookies.",
    fields: [{ key: "ga4MeasurementId", label: "Measurement ID", placeholder: "G-ABC123XYZ", maxLength: 20, pattern: GA4_ID, error: "Use the format G-XXXXXXXXXX", clean: upper }],
  },
  {
    id: "meta",
    name: "Meta Pixel",
    summary: "Measure and improve Facebook and Instagram ads.",
    steps: [
      "In Meta Events Manager, connect a Web data source (a Pixel) if you do not have one.",
      "Copy the Pixel ID (numbers only), paste it here and save.",
      "To check it, paste the code from the Test events tab; clear it when you go live.",
    ],
    tracked: "Page views, view content, search, add to cart, begin checkout, payment choice and purchase. Only for visitors who accept marketing cookies.",
    fields: [
      { key: "metaPixelId", label: "Pixel ID", placeholder: "1234567890123456", maxLength: 20, pattern: META_PIXEL_ID, error: "Use the numeric Pixel ID (8 to 20 digits)", clean: trim },
      { key: "metaTestEventCode", label: "Test event code (optional)", placeholder: "TEST12345", maxLength: 20, pattern: META_TEST_EVENT_CODE, error: "Use the test code from Meta Events Manager", clean: upper },
    ],
  },
  {
    id: "search-console",
    name: "Google Search Console",
    summary: "See how your store appears in Google Search.",
    steps: [
      "At search.google.com/search-console add a property with your store's full address (URL prefix).",
      "Choose the HTML tag method. Copy only the text inside content=\"...\", not the whole tag.",
      "Paste it here, save, then press Verify in Search Console.",
      "After verifying, submit sitemap.xml under Sitemaps.",
    ],
    tracked: "Nothing about visitors. The code only proves to Google that the store is yours.",
    fields: [{ key: "googleSiteVerification", label: "Verification code", placeholder: "The content value only", maxLength: 100, pattern: GOOGLE_SITE_VERIFICATION, error: "Paste only the code, not the whole tag", clean: trim }],
  },
  {
    id: "merchant-center",
    name: "Google Merchant Center",
    summary: "Show your products in Google Shopping.",
    steps: [
      "At merchants.google.com create an account and verify your store address (Search Console above does this).",
      "Add products, choose a file from a link (scheduled fetch).",
      "Paste the feed link below and set it to fetch every day.",
    ],
    tracked: "Nothing about visitors. Google reads your product names, prices, pictures and stock from the feed.",
    fields: [],
  },
];

export function valuesOf(c: ConsentSettings): ConnectionValues {
  return {
    ga4MeasurementId: c.integrations.ga4MeasurementId ?? "",
    metaPixelId: c.integrations.metaPixelId ?? "",
    metaTestEventCode: c.integrations.metaTestEventCode ?? "",
    googleSiteVerification: c.integrations.googleSiteVerification ?? "",
  };
}

export function fieldError(field: ProviderField, value: string): string | undefined {
  const v = field.clean(value);
  return v === "" || field.pattern.test(v) ? undefined : field.error;
}

/** The banner settings to save: the wording as it was, the new IDs, and the banner on whenever a cookie tool is connected. */
export function consentWith(current: ConsentSettings, values: ConnectionValues): ConsentSettings {
  const fields = PROVIDERS.flatMap((p) => p.fields);
  const of = (key: ConnectionField) => fields.find((f) => f.key === key)?.clean(values[key]) || null;
  const integrations = {
    ga4MeasurementId: of("ga4MeasurementId"),
    metaPixelId: of("metaPixelId"),
    metaTestEventCode: of("metaTestEventCode"),
    googleSiteVerification: of("googleSiteVerification"),
  };
  return { ...current, enabled: current.enabled || Boolean(integrations.ga4MeasurementId || integrations.metaPixelId), integrations };
}
