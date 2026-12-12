# AI agent completeness guide (future plan)

- **Date:** 2026-12-12
- **Status:** Parked. Nothing below marked open is being built. Revisit when a trigger in section 6 happens.
- **Owner decisions (2026-12-12):** most open items are still early, so keep them as a plan. There are stores selling in the USA and Canada on Stripe: when ready, set up and test the full agent buying flow with them first, then adapt it for India when it opens there.
- **Related:** `docs/AGENT-READINESS-PLAN.md` (what was built), `docs/AGENT-READINESS-CHECKLIST.md` (audit of one store), `docs/MULTIMARKET-PLAN.md`, `docs/MCP-PLAN.md`.

"Agent complete" means an AI assistant can find a store, read correct facts, search its catalogue, and complete a purchase that the merchant accepts.

## 1. Done (live 2026-12-12)

- [x] Store open to search engines and AI answer bots; merchant switches per AI crawler
- [x] Sitemap, `llms.txt` with payment, delivery and return terms, `Link` header to it
- [x] `Content-Signal` in `robots.txt`
- [x] Product structured data with price, stock, brand, return and delivery terms
- [x] Real 404 for missing pages; links to unpublished policies hidden
- [x] Google product feed `/feeds/google.xml` and its setup steps in Settings > SEO health
- [x] Audit script: `node scripts/agent-audit.mjs <store url>`
- [ ] `http` to `https` as a permanent redirect (Cloudflare "Always Use HTTPS" on the `bcom.si` zone; owner's switch)

## 2. What the outside world offers today

Read on official pages on 2026-12-12. These change monthly: re-read before building.

| Channel | USA | Canada | India | What it needs |
|---|---|---|---|---|
| Google free product listings | Open | Open | Open | Merchant Center account and our feed |
| Google checkout in AI Mode and Gemini (UCP) | Early access, select merchants | Live for select retailers since 2026-11-04; wider Merchant Center access announced for 2027 | Not offered | Interest form, UCP integration, Google Pay |
| ChatGPT product discovery (ACP feed) | Shoppers in the US only; merchant waitlist | Merchants may apply; shoppers not yet | Not offered | Feed to OpenAI's specification; checkout stays on the store |
| Stripe agentic commerce tools | Varies by integration | Varies by integration | Not stated | Catalogue feed, shared payment tokens or UCP |

Sources: [Google Canada announcement, 2026-11-04](https://blog.google/intl/en-ca/products/explore-get-answers/a-new-way-to-shop-introducing-a-more-intuitive-agentic-shopping-experience-for-consumers-and-retailers-in-canada/), [Google UCP expansion, 2026-12-10](https://blog.google/products-and-platforms/products/shopping/ucp-checkout-expansion/) (names "merchants using Stripe" as a way in), [UCP developer guide](https://developers.google.com/merchant/ucp/guides) (integration hub said US products only, with a sandbox; Canada and Australia to follow early next year), [UCP merchant help](https://support.google.com/merchants/answer/16837055) (names US, Canada and Australia for select merchants), [ChatGPT merchants](https://chatgpt.com/merchants), [OpenAI, 2026-03-24](https://openai.com/index/powering-product-discovery-in-chatgpt/) (moving away from checkout inside ChatGPT), [Stripe agentic commerce](https://docs.stripe.com/agentic-commerce).

## 3. Checklist of what can be built

**Read and discover**
- [ ] Markdown for product, category, page and policy addresses on `Accept: text/markdown`, with `Vary: Accept` and the same visibility, market and price rules as the page. Size M
- [ ] Admin warnings for products with no barcode (GTIN) or brand, and policies with no delivery time or payment options. Size S
- [ ] Product feed per market (country, currency, delivery), not only the base market. Needed before a US or Canada pilot for a store whose base market is India. Size M
- [ ] ChatGPT feed in OpenAI's format, and the merchant application (US). Size M
- [ ] Ratings, sale price and price-valid-until in the feed, where the store has them. Size S

**Search and act**
- [ ] Read-only shopper MCP per store: search, product, stock, policies, delivery estimate, with its server card at `/.well-known/mcp/server-card.json`. Needs an ADR. Size L
- [ ] Cart tools on that server (create, update, hand over to the store's checkout page). Size M, after the read-only server
- [ ] WebMCP (browser-side tools) and an agent skills index. Early standards; look again after MCP

**Buy (UCP first, because Google names Stripe and Canada)**
- [ ] Apply through Google's UCP interest form for the pilot merchant
- [ ] Google Pay & Wallet Console account; confirm Google Pay through the store's Stripe account
- [ ] Mark eligible products with `native_commerce(checkout_eligibility)` in the feed
- [ ] UCP endpoints: create checkout, update shipping, complete the order, cart transfer. Totals, stock and shipping computed by our server, never taken from the agent (AGENTS rule 12)
- [ ] Order, refund and cancellation flows for agent orders; record the channel on the order; audit log; rate limits and idempotency
- [ ] Sign-in linking (Identity Linking) only if a pilot needs it
- [ ] Merchant switch per store, off by default

**Only if a real channel asks for them**
- [ ] ACP checkout endpoints and Stripe shared payment tokens (ChatGPT has moved to store checkout)
- [ ] AP2 (agent payment mandates)
- [ ] OAuth discovery, protected resource metadata, API catalog (for agents signing in to an account or public API)
- [ ] A2A agent card, Web Bot Auth (for sites that run their own agent)
- [ ] UPI agent payments (India; pilot stage)

**Not useful for these stores:** MPP, x402 (machine payments), DNS-AID (expired draft).

**Measure**
- [ ] Count visits and orders that come from AI assistants (referrer, feed channel, agent orders)
- [ ] Run the audit script on every pilot store before and after

## 4. US and Canada pilot (when the owner says go)

**Before starting**
1. Name the pilot store or stores, and confirm each has: base market USD or CAD (or the per-market feed above), Stripe connected, shipping and return settings, barcodes where products have them.
2. Verify the Stripe checkout end to end in test mode. Current rule (AGENTS rule 14): test or sandbox keys only. A real agent purchase needs live payments, which is a separate owner decision.
3. Re-read section 2.

| Phase | Work | Done when |
|---|---|---|
| 1. Listings | Merchant Center account, feed, delivery settings | Products approved and shown in free listings |
| 2. Discovery | ChatGPT application; Markdown pages; shopper MCP read-only | An assistant can search the store and quote the right price |
| 3. Checkout in sandbox | UCP endpoints with Stripe test keys | Google's integration hub validation passes; refunds work |
| 4. Live | Owner approves live payments and the merchant accepts Google's terms | A real order is placed, fulfilled and refunded |

## 5. Bringing it to India

- Keep UCP and feed code independent of country and payment provider: market, currency, tax and gateway come from store settings.
- The payment step is the part that changes: Razorpay or UPI instead of Stripe and Google Pay, and cash on delivery only if the channel allows it (not known today).
- Do not build India-specific checkout until Google or OpenAI names India on a merchant page.

## 6. When to revisit

- The owner asks to start the US or Canada pilot.
- Google opens Merchant Center UCP to Canada, or names India.
- ChatGPT shopping opens to Canada or India.
- A merchant asks for Markdown pages, an agent connection or agent checkout.

## 7. Not verified

- Which stores sell from the USA or Canada and the state of their Stripe setup (owner's statement; not checked).
- Eligibility of a custom platform for Google's or OpenAI's programmes: both pick merchants.
- Merchant Center has not been tried with a bsec store.
