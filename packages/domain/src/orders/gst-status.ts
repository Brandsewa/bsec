/**
 * An Indian store's own GST status (ADR-057). Pure, so checkout in the browser and the server share it.
 * null = the store has not answered; it keeps the behaviour it had before this setting.
 */
import { normalizeState } from "./tax-engine.ts";

export type GstStatus = "registered" | "unregistered" | "composition";

export function toGstStatus(value: unknown): GstStatus | null {
  return value === "registered" || value === "unregistered" || value === "composition" ? value : null;
}

/** Unregistered and composition sellers must not collect GST, and may only supply within their own state. */
export function isGstExempt(status: GstStatus | null | undefined): boolean {
  return status === "unregistered" || status === "composition";
}

export function canDeliverTo(sellerState: string | null | undefined, country: string, state: string | null | undefined): boolean {
  const seller = normalizeState(sellerState);
  return country.toUpperCase() === "IN" && seller !== "" && normalizeState(state) === seller;
}

export function deliveryRefusal(sellerState: string | null | undefined): string {
  return sellerState?.trim()
    ? `This store delivers only within ${sellerState.trim()}. Use a delivery address in ${sellerState.trim()}.`
    : "This store cannot accept delivery orders yet. Please contact the store.";
}
