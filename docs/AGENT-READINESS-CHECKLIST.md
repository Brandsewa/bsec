# Store agent readiness checklist

For one merchant store. Modelled on Cloudflare's Agent Readiness scan, but it keeps only what helps a store **now, in India**, and adds the things that scan does not look at (product data, policies, Google listings).

Run the automatic part against any store:

```bash
node scripts/agent-audit.mjs https://store.example --md report.md
```

It makes read-only GET requests and changes nothing. Then fill in the manual checks in section 6.

**How to read it**

- **Fail:** agents are blocked or get wrong or no information. Fix first.
- **Warn:** works, but weaker than it should be.
- **Info:** not scored (not built yet, or cannot be judged from outside).
- **Who fixes:** *Platform* = our code, fixes every store at once. *Merchant* = settings or content in that store's admin.

## 1. Access: can AI agents reach the store?

| ID | Check | Passes when | If it fails | Who fixes |
|---|---|---|---|---|
| A1 | Store is open to indexing | `robots.txt` does not disallow the whole site and the home page is not `noindex` | Fail | Merchant |
| A2 | AI answer bots allowed | `OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`, `Perplexity-User` are not disallowed | Fail | Merchant |
| A3 | AI agents are not turned away at the edge | A request naming itself as an AI agent gets the page, not a block or challenge. Indicative only: we are not the real bot | Warn | Platform (Cloudflare) |
| A4 | Sitemap | `/sitemap.xml` lists product pages and `robots.txt` names it | Fail | Platform |
| A5 | One address | `http://` goes permanently (301 or 308) to `https://` | Warn | Platform (Cloudflare) |
| A6 | Missing pages | A product or page that does not exist answers 404 or 410, not 200 | Fail | Platform |

## 2. Product facts: can an agent answer "what, how much, is it in stock"?

Checked on a sample of product pages.

| ID | Check | Passes when | If it fails | Who fixes |
|---|---|---|---|---|
| P1 | Product data | Page has `Product` structured data | Fail | Platform |
| P2 | Price and stock | Offer has price, currency and availability, and the price is visible in the page without JavaScript | Fail | Platform |
| P3 | Picture and description | Product data has both | Warn | Merchant |
| P4 | Brand and identifier | Has a brand, and a GTIN (barcode) or SKU | Warn | Merchant |
| P5 | Return terms | Offer carries the return policy | Warn | Merchant (Settings > Returns) |
| P6 | Delivery terms | Offer carries shipping details | Warn | Merchant (shipping rates) |

## 3. Trust: can an agent tell who sells it and on what terms?

| ID | Check | Passes when | If it fails | Who fixes |
|---|---|---|---|---|
| T1 | Store identity | Home page has `Organization` data with a logo and a way to contact | Warn | Merchant |
| T2 | Policies published | Shipping, refund, privacy and terms pages are the store's own (stock text is `noindex`) | Fail | Merchant |
| T3 | Payment options stated | Cash on delivery, UPI or cards are named in readable text | Warn | Merchant |
| T4 | Delivery time stated | The shipping policy gives delivery time in days | Warn | Merchant |

**Shopping**

| ID | Check | Passes when | If it fails | Who fixes |
|---|---|---|---|---|
| S1 | Google product feed | `/feeds/google.xml` lists every product in the sitemap | Warn | Platform, or merchant (missing picture or price) |

## 4. Machine-friendly reading

| ID | Check | Passes when | If it fails | Who fixes |
|---|---|---|---|---|
| M1 | `/llms.txt` | Present and lists products | Fail | Platform |
| M2 | AI usage preference | `Content-Signal` line in `robots.txt` | Warn | Platform (not built) |
| M3 | Markdown pages | `Accept: text/markdown` returns Markdown | Warn | Platform (not built) |
| M4 | `Link` header | Home page points agents at `llms.txt` | Warn | Platform (not built) |

## 5. Not available yet (never scored)

| ID | Check | Meaning |
|---|---|---|
| F1 | Shopper agent connection | `/.well-known/mcp/server-card.json`: an agent can search this store's catalogue directly. Not built |

## 6. Manual checks: Google (the shopping channel open in India today)

The script cannot see a merchant's accounts.

| ID | Check | How |
|---|---|---|
| G1 | Search Console verified and sitemap submitted | Ask the merchant, or check Search Console |
| G2 | Merchant Center account, website verified and claimed | Merchant Center |
| G3 | Products in Merchant Center, free listings on, India shipping set | Merchant Center > add products from a file, with the address `https://<store>/feeds/google.xml`, fetched daily |
| G4 | No disapproved products | Merchant Center > Products > Needs attention |
| G5 | Spot test: ask Google AI Mode, ChatGPT, Gemini and Claude for the store's best product by name and by need | Record whether the store is cited and whether price and stock are right |

## 7. Left out on purpose

| Cloudflare check | Why not now |
|---|---|
| ACP, AP2, UCP checkout | Not open to an Indian, cash-on-delivery, non-Shopify store that we can confirm (see the plan, section 2) |
| MPP, x402 | Machine payments in crypto or by card; no use for these stores |
| A2A agent card, Web Bot Auth | For sites that run their own AI agent |
| DNS-AID | Expired draft |
| Auth.md, OAuth discovery, protected resource, API catalog | For agents signing in to an account or a public API; shoppers need neither today |
| Agent Skills index, WebMCP | Early; revisit after F1 exists |
