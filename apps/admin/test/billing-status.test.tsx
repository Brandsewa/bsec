import { describe, it, expect } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { BillingStatus } from "../src/routes/_store/settings/plan-and-billing.tsx";

// The sentence at the top of Plan and billing that tells the owner where the store stands (free trial, payment set up, intro price, paid, failed).
type Props = React.ComponentProps<typeof BillingStatus>;
const baseBilling = {
  available: true,
  testMode: false,
  provider: "razorpay" as const,
  currency: "INR",
  hasSubscription: true,
  authorized: false,
  intro: null,
  activationRequired: false,
  phoneOnFile: false,
  firstChargeAt: null,
  freePeriodEndsAt: null,
  promotion: null,
  firstPaymentCoupon: null,
  cancelAt: null,
  lapse: null,
};
const plan = (status: "trialing" | "active" | "past_due" | "cancelled", extra: Record<string, unknown> = {}) =>
  ({ code: "growth", name: "Growth", interval: "monthly", status, features: {}, limits: {}, ...extra }) as NonNullable<Props["plan"]>;
const html = (p: Partial<Props>) =>
  renderToString(
    React.createElement(BillingStatus, { plan: plan("trialing"), billing: baseBilling, planPricePaise: 249900, isOwner: false, ...p } as Props),
  ).replace(/<!-- -->/g, "");

describe("billing status message", () => {
  it("trial without payment: says so, with the days left", () => {
    const out = html({ plan: plan("trialing", { daysLeftInTrial: 5 }), billing: { ...baseBilling, firstChargeAt: "2026-12-26T00:00:00.000Z" } });
    expect(out).toContain("Free trial (5 days left) · payment not set up yet");
    expect(out).toContain("26 Dec 2026");
  });

  it("trial with the intro offer set up: a plain timeline of free, intro price, then the plan", () => {
    const out = html({
      plan: plan("trialing", { daysLeftInTrial: 7 }),
      billing: { ...baseBilling, authorized: true, firstChargeAt: "2026-12-19T00:00:00.000Z", intro: { pricePaise: 9900, endsAt: "2027-02-19T00:00:00.000Z", nextPlanName: "Growth", nextPlanPricePaise: 249900 } },
    });
    expect(out).toContain("payment is set up");
    expect(out).toContain("₹99");
    expect(out).toContain("19 Feb 2027");
    expect(out).toContain("Growth at ₹2,499");
  });

  it("an ended trial says until when the storefront stays online, then that it is paused", () => {
    const lapsed = html({ plan: plan("past_due"), billing: { ...baseBilling, lapse: { pauseAt: "2026-12-26T00:00:00.000Z", paused: false } } });
    expect(lapsed).toContain("Your free trial has ended");
    expect(lapsed).toContain("26 Dec 2026");
    expect(html({ plan: plan("past_due"), billing: { ...baseBilling, lapse: { pauseAt: "2026-12-26T00:00:00.000Z", paused: true } } })).toContain("Your store is paused");
  });

  it("paid plan, a cancelled-at-end plan, a failed payment and an ended subscription each have their own message", () => {
    expect(html({ plan: plan("active", { currentPeriodEnd: "2027-01-19T00:00:00.000Z" }) })).toContain("Subscribed to Growth");
    expect(html({ plan: plan("active"), billing: { ...baseBilling, cancelAt: "2027-01-19T00:00:00.000Z" } })).toContain("ends 19 Jan 2027");
    expect(html({ plan: plan("past_due") })).toContain("did not go through");
    expect(html({ plan: plan("cancelled") })).toContain("subscription has ended");
  });

  it("shows nothing for a store with no plan", () => {
    expect(html({ plan: null })).toBe("");
  });

  it("says a free period from a promo code is active, and lifetime free needs no payment", () => {
    const free = { code: "THREE-FREE", kind: "free_months" as const, percentOff: null, durationMonths: 3, endsAt: "2027-03-22T00:00:00.000Z" };
    const trialing = html({ plan: plan("trialing", { daysLeftInTrial: 90 }), billing: { ...baseBilling, promotion: free }, isOwner: false });
    expect(trialing).toContain("Promotion active: 3 months free (90 days left)");
    expect(trialing).toContain("Code THREE-FREE");
    const life = html({ plan: plan("active"), billing: { ...baseBilling, promotion: { code: null, kind: "lifetime_free", percentOff: null, durationMonths: 12, endsAt: null } } });
    expect(life).toContain("Free for life");
  });
});
