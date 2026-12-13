# Agent readiness: https://ricwell.com

Checked 2026-12-12, 20 product pages sampled.

**13 of 20 passed**, 2 failed, 5 warnings.

## Access

| ID | Result | Check | Detail | Who fixes |
|---|---|---|---|---|
| A1 | PASS | Store is open to indexing | home page 200 and indexable |  |
| A2 | PASS | AI answer bots allowed | none blocked in robots.txt |  |
| A3 | PASS | AI agents are not turned away | agent-named requests get the page |  |
| A4 | PASS | Sitemap | sitemap 200, 166 URLs, 96 products |  |
| A5 | WARN | One address (http to https) | http answers 302 | Platform |
| A6 | FAIL | Missing pages answer 404 | a page that does not exist answers: products 200, pages 200 | Platform |

## Product facts

| ID | Result | Check | Detail | Who fixes |
|---|---|---|---|---|
| P1 | PASS | Product data | 20 pages checked |  |
| P2 | PASS | Price and stock | 20 pages checked |  |
| P3 | PASS | Picture and description | 20 pages checked |  |
| P4 | PASS | Brand and identifier | 20 pages checked |  |
| P5 | PASS | Return terms | 20 pages checked |  |
| P6 | PASS | Delivery terms | 20 pages checked |  |

## Trust

| ID | Result | Check | Detail | Who fixes |
|---|---|---|---|---|
| T1 | PASS | Store identity | name, logo and contact |  |
| T2 | FAIL | Policies published | missing or stock text: shipping | Merchant |
| T3 | PASS | Payment options stated | mentions upi, debit card, net banking |  |
| T4 | WARN | Delivery time stated | no delivery time in days in the shipping policy | Merchant |

## Machine-friendly reading

| ID | Result | Check | Detail | Who fixes |
|---|---|---|---|---|
| M1 | PASS | llms.txt | lists products |  |
| M2 | WARN | AI usage preference | no Content-Signal line | Platform |
| M3 | WARN | Markdown pages | got text/html; charset=utf-8 | Platform |
| M4 | WARN | Link header | no Link header for agents | Platform |

## Not available yet

| ID | Result | Check | Detail | Who fixes |
|---|---|---|---|---|
| F1 | INFO | Shopper agent connection | not available |  |

Manual Google checks (G1 to G5) are in `docs/AGENT-READINESS-CHECKLIST.md` section 6.

## Findings checked by hand

1. **The footer "Shipping Policy" link leads to a "404, page not found" screen** (`/policies/shipping`, seen in a browser). Product data already carries delivery terms (free above ₹999, otherwise ₹99; 3 days or more in transit), so only the readable page is missing. This also explains T4.
2. **Missing products, pages and policies answer 200, not 404**, for a normal browser and for requests naming Googlebot, Claude-User, ChatGPT-User or OAI-SearchBot. They carry `noindex` next to a contradictory `index, follow`. Likely cause, not verified: the page starts streaming (`loading.tsx`) before "not found" is decided. If so, every store has this.
3. **`http://` answers 302** instead of 301 or 308. `www.ricwell.com` does not resolve.
4. **Payment options** are named only in the Terms (UPI, debit card, net banking), not on product pages. Cash on delivery is not mentioned anywhere read; whether the store offers it was not checked.
5. **No barcodes (GTIN).** Products have SKUs and the store name as brand. Normal for own-brand tea; a Google feed has to declare that these products have no GTIN.

## Google (manual checks)

| ID | Finding |
|---|---|
| G1 | No Google verification record in DNS and no verification tag on the home page. Search Console may be verified another way: ask the owner |
| G2 to G4 | Not checked: needs the Merchant Center account |
| G5 | Not done in Google, ChatGPT, Gemini or Claude. Two searches with a US-only search tool did not return ricwell.com; weak evidence, confirm in Search Console |
