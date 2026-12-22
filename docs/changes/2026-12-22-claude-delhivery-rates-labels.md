# Delhivery rates on manual orders, label and booking screens

- **Date:** 2026-12-22
- **Agent:** Claude Code
- **Branch:** `feat/delhivery-rates-labels` (merged in #472, b9401ec9)
- **Type:** feature
- **Area:** shipping, orders, admin, web

## Summary

The owner's list after the first live test (ADR-067 update 2): "Ship by Delhivery" on manual orders with a stored, GST-inclusive quote; volume weight; A6 label like Delhivery's (their wordmark taken from a label the owner supplied), in a new tab, trying their PDF first; booking pop-up, order card and Shipments card redesigned; pickup days and slots; full tracking history for staff and shoppers; hourly checks in transit. Fixes: "might have been saved" refusals stay unconfirmed; prepaid/COD pincode flags checked before booking. Migration `0164_courier_quotes`, expand-only. B2B not built.

## Verification

- Real database: `delhivery.int` 9/9, `isolation.int` 2542/2542, `order-phase2.int` 12/12; `@bs/shipping` 17/17; unit tests for the tax split and pickup slots; typecheck and lint.
- Browser with a stand-in courier: manual order with a rate (total matched), order created, booked, card, pickup pop-up, label; order page at 375 px.
- Modern Web Guidance: native form controls and `<details>`; `legacy-scan` of the touched admin folders.
- Not verified: anything new against Delhivery (PDF label option, pickup acceptance, volume divisor, COD fee in the rate), printing on a label printer, the shopper tracking page in a browser.

## Open questions

- B2B needs Delhivery's API documents and access.

## Release note

Shoppers can open the full tracking history of a parcel. (The Delhivery changes are in a private app.)
