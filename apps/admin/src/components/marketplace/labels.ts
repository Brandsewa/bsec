import type { MarketplaceMode } from "@bs/contracts";

export const MODE_LABEL: Record<MarketplaceMode, string> = { wholesale: "Wholesale", private_label: "Private label", dropship: "Dropship" };
export const MEMBERSHIP_LABEL = { requested: "Waiting for the seller", active: "Joined", rejected: "Not accepted", blocked: "Blocked", left: "Left" } as const;
export const sellerCode = (n: number) => `BCSID-${String(n).padStart(4, "0")}`;
/** Prices are shown in rupees: the marketplace is for stores in India. */
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
