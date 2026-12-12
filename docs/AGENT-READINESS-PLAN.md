# Agent readiness plan for merchant stores

- **Date:** 2026-12-12
- **Status:** Audit checklist and script written; B0 (except `http` to `https`, a Cloudflare setting), B1, B2 (the feed address and Merchant Center steps) and B3 merged in #406 (a5d6180a) and live 2026-12-12. The rest is parked in `docs/AGENT-COMPLETENESS-GUIDE.md`.
- **Scope (owner decision 2026-12-12):** merchant stores only. `bcom.si` is out of scope. Build only what benefits stores now and is usable in India.
- **Files:** `docs/AGENT-READINESS-CHECKLIST.md`, `scripts/agent-audit.mjs` (tests in `scripts/agent-audit.test.mjs`).
- **Related:** `docs/SEO-GEO-AEO-PLAN.md`, `docs/MCP-PLAN.md`, ADR-050.

## 1. How we work

1. Run `node scripts/agent-audit.mjs <store> --md report.md` on a store the owner names, then the manual Google checks.
2. Sort findings into: merchant settings or content (fix in that store), platform bugs, and missing platform features.
3. Build only the features the audit shows matter, in the order in section 3.
4. Run the audit again and compare.

## 2. What is usable in India today

Read on 2026-12-12. Re-check before building anything that depends on it.

| Channel | Status for an Indian, cash-on-delivery, non-Shopify store | Source |
|---|---|---|
| AI assistants reading and citing store pages | Works now; nothing to join | our own robots, sitemap, `llms.txt` |
| Google free product listings | India is a supported country and needs shipping set up. Google's policy lists payment on delivery as a conventional payment method (not stated India-specifically) | [free listings](https://support.google.com/merchants/answer/13889434), [guidelines](https://support.google.com/merchants/answer/6363310), [checkout warnings](https://support.google.com/merchants/answer/10249082) |
| Google checkout inside AI Mode (UCP) | Not to build now. Google's pages disagree on India: shopper help mentions Indian retailers, merchant and developer pages name the US, Canada and Australia for select merchants and need a payment provider | [merchant help](https://support.google.com/merchants/answer/16837055), [developer guide](https://developers.google.com/merchant/ucp/guides), [shopper help](https://support.google.com/websearch/answer/16833721) |
| ChatGPT shopping feed | Not open: OpenAI says shopping is live for US users | [chatgpt.com/merchants](https://chatgpt.com/merchants) |
| UPI payments by AI agents | Pilot with selected merchants, per secondary reports | not verified on an official page |

So the one shopping channel a merchant can join today is **Google's free listings**. AI checkout waits.

## 3. Build order

Sizes are relative. First audit: `docs/audit/2026-12-12-agent-readiness-ricwell.md` (13 of 20 passed). It adds one item ahead of the features:

| # | Item | Why | Size |
|---|---|---|---|
| B0 | **Fix what is broken:** missing pages answer 200 instead of 404; the footer can link to an unpublished policy that shows "not found"; `http` answers 302 | Affects search engines and agents today. The first is likely on every store (not verified on a second one) | S to M |

| # | Item | Why | Size |
|---|---|---|---|
| B1 | **Google product feed per store** (`/feeds/google.xml`): title, description, link, picture, price in INR, availability, brand, GTIN, variants; on for every live store, because it holds only what the product pages already show; hidden stores serve nothing | Puts products into Merchant Center without manual entry; keeps price and stock current | M |
| B2 | Admin checklist in Settings > SEO health: Merchant Center steps, COD and delivery time missing from policies, products without barcode or brand | Merchants fix most audit warnings themselves | S |
| B3 | Cheap agent signals: `Content-Signal` in `robots.txt`, `Link` header to `llms.txt`, price and COD and delivery summary in `llms.txt` | Closes M2 and M4 for all stores at once | S |
| B4 | Markdown for product, category, page and policy URLs on `Accept: text/markdown` | Cleaner reading for agents. Built by us: Cloudflare's version needs a paid plan on our zone | M |
| B5 | Read-only shopper MCP per store: search, product, stock, policies, shipping estimate, with its discovery card | Lets an agent query the store directly. Few assistants use this on their own yet, so it comes after the above. Needs its own ADR | L |

**Not planned:** ACP, AP2, UCP checkout, MPP, x402, A2A, Web Bot Auth, DNS-AID, Auth.md, OAuth metadata for stores, API catalog, skills index, WebMCP. Revisit UCP when a Google merchant page names India and stores take online payments; revisit WebMCP and the skills index after B5.

Detail that applies when B3 and B4 are built:
- `Content-Signal`: `search=yes`, `ai-input=yes`; `ai-train=yes` only if the merchant's switches allow the training bots. **[owner]** confirm.
- Do not use Cloudflare's "managed robots.txt" toggle: it adds Cloudflare's rules before ours, per zone, not per merchant.
- Allowed bots keep following the `*` group; a bot with its own group would ignore it and could crawl cart and checkout.
- Markdown responses need `Vary: Accept` and the same visibility, market and price rules as the HTML page.

## 4. Where stores already stand (from code and direct requests, not yet audited)

Per-store `robots.txt` with AI crawler switches, sitemap, `/llms.txt`, product and organisation structured data with return and shipping details exist. Missing: a product feed, `Content-Signal`, a `Link` header for agents, Markdown pages and a shopper connection.

## 5. Not verified

- Only one store (ricwell.com) has been audited.
- Merchant Center has not been tried with a bsec store.
- Cloudflare's zone settings for merchant custom domains.
