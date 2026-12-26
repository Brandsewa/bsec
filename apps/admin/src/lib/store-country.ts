import { useRouteContext } from "@tanstack/react-router";

/** The country of the store being managed: address and phone fields start there. */
export function useStoreCountry(): string {
  // Loose on purpose: a few of these fields also render outside the store routes, where India is the default.
  const { store } = useRouteContext({ strict: false }) as { store?: { country?: string } | null };
  return (store?.country ?? "IN").toUpperCase();
}

/**
 * The country of a saved address. Admin saves before ADR-072 left every address marked "IN"; on a store elsewhere, one
 * without a 6-digit PIN code is read as the store's own country.
 */
export function addressCountry(a: { country?: string | null | undefined; pincode: string }, storeCountry: string): string {
  const country = (a.country ?? storeCountry).toUpperCase();
  return country === "IN" && storeCountry !== "IN" && !/^\d{6}$/.test(a.pincode) ? storeCountry : country;
}
