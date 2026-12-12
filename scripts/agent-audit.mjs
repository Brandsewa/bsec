#!/usr/bin/env node
// Read-only agent readiness audit of one deployed storefront (docs/AGENT-READINESS-CHECKLIST.md).
// Usage: node scripts/agent-audit.mjs https://store.example [--sample 5] [--md report.md] [--delay 500]
// Plain GET requests only. Exit code 1 when a check fails, 2 for a usage error or an unreachable store.
import { writeFile } from "node:fs/promises";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};
const input = args.find((a) => /^https?:\/\//.test(a));
if (!input) {
  console.error("Usage: node scripts/agent-audit.mjs https://store.example [--sample 5] [--md report.md]");
  process.exit(2);
}
const sample = Number(option("--sample", "5")) || 5;
const delay = Number(option("--delay", "500"));
const reportPath = option("--md", "");

const UA = "bsec-agent-audit/1 (read-only)";
const ANSWER_BOTS = ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User"];
const GROUPS = { A: "Access", P: "Product facts", T: "Trust", S: "Shopping", M: "Machine-friendly reading", F: "Not available yet" };

const results = [];
/** status: pass | fail | warn | info */
const record = (id, status, title, detail, fixer = "") => results.push({ id, status, title, detail, fixer });

async function get(url, { headers = {}, redirect = "follow" } = {}) {
  if (delay > 0) await new Promise((r) => setTimeout(r, delay));
  try {
    const res = await fetch(url, { redirect, headers: { "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(20000) });
    return { status: res.status, url: res.url || url, headers: res.headers, text: await res.text() };
  } catch (err) {
    return { status: 0, url, headers: new Headers(), text: "", error: err instanceof Error ? err.message : String(err) };
  }
}

const decode = (s) =>
  s.replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");

const visibleText = (html) =>
  decode(
    html
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ");

function jsonLd(html) {
  const out = [];
  const add = (node) => {
    if (Array.isArray(node)) node.forEach(add);
    else if (node && typeof node === "object") {
      if (node["@graph"]) add(node["@graph"]);
      else out.push(node);
    }
  };
  for (const m of html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      add(JSON.parse(m[1]));
    } catch {
      // An unreadable block counts as missing data, which the product checks report.
    }
  }
  return out;
}

const ofType = (nodes, type) => nodes.find((n) => [n["@type"]].flat().includes(type));
const isNoindex = (res) =>
  /noindex/i.test(res.headers.get("x-robots-tag") ?? "") || /<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i.test(res.text);

/** RFC 9309 groups: consecutive User-agent lines share the rules that follow them. */
function parseRobots(text) {
  const groups = [];
  let current = null;
  let collectingAgents = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === "user-agent") {
      if (!collectingAgents) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(m[2].toLowerCase());
      collectingAgents = true;
    } else if ((key === "allow" || key === "disallow") && current) {
      current.rules.push([key, m[2]]);
      collectingAgents = false;
    }
  }
  return groups;
}

function siteBlocked(groups, bot) {
  const own = groups.filter((g) => g.agents.includes(bot.toLowerCase()));
  const rules = (own.length ? own : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  return rules.some(([k, v]) => k === "disallow" && v === "/") && !rules.some(([k, v]) => k === "allow" && v === "/");
}

// ---- Resolve the store's real address first (a platform address may redirect to the custom domain).
const home = await get(input);
if (home.status === 0) {
  console.error(`Could not reach ${input}: ${home.error}`);
  process.exit(2);
}
const origin = new URL(home.url).origin;
const at = (path) => origin + path;

const robots = await get(at("/robots.txt"));
const groups = robots.status === 200 ? parseRobots(robots.text) : [];

// ---- A. Access
const closed = siteBlocked(groups, "*");
if (home.status !== 200) record("A1", "fail", "Store is open to indexing", `home page answers ${home.status}`, "Merchant");
else if (closed || isNoindex(home)) record("A1", "fail", "Store is open to indexing", closed ? "robots.txt disallows the whole site" : "home page is noindex", "Merchant");
else record("A1", "pass", "Store is open to indexing", "home page 200 and indexable");

const blocked = ANSWER_BOTS.filter((b) => siteBlocked(groups, b));
record("A2", blocked.length ? "fail" : "pass", "AI answer bots allowed", blocked.length ? `blocked: ${blocked.join(", ")}` : "none blocked in robots.txt", "Merchant");

const turnedAway = [];
for (const bot of ["ChatGPT-User", "Claude-User", "PerplexityBot"]) {
  const res = await get(at("/"), { headers: { "User-Agent": `Mozilla/5.0 (compatible; ${bot}/1.0)` } });
  if (res.status !== 200 || /cf-challenge|Just a moment\.\.\./.test(res.text)) turnedAway.push(`${bot} (${res.status})`);
}
record("A3", turnedAway.length ? "warn" : "pass", "AI agents are not turned away", turnedAway.length ? `indicative only, we are not the real bot: ${turnedAway.join(", ")}` : "agent-named requests get the page", "Platform");

const sitemap = await get(at("/sitemap.xml"));
let locs = [...sitemap.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decode(m[1].trim()));
if (/<sitemapindex/.test(sitemap.text)) {
  const children = [];
  for (const url of locs.slice(0, 5)) children.push(...[...(await get(url)).text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decode(m[1].trim())));
  locs = children;
}
const productUrls = locs.filter((u) => /\/products\/[^/?]+$/.test(u) && !/\/products\/all$/.test(u));
const namesSitemap = /^\s*sitemap\s*:/im.test(robots.text);
record(
  "A4",
  sitemap.status === 200 && productUrls.length && namesSitemap ? "pass" : "fail",
  "Sitemap",
  `sitemap ${sitemap.status}, ${locs.length} URLs, ${productUrls.length} products${namesSitemap ? "" : ", not named in robots.txt"}`,
  "Platform",
);

if (origin.startsWith("https://")) {
  const plain = await get(origin.replace("https://", "http://") + "/", { redirect: "manual" });
  const permanent = [301, 308].includes(plain.status) && (plain.headers.get("location") ?? "").startsWith("https://");
  record("A5", permanent ? "pass" : "warn", "One address (http to https)", `http answers ${plain.status}`, "Platform");
} else record("A5", "info", "One address (http to https)", "not checked for a non-https address");

const missing = [];
for (const path of ["/products/agent-audit-no-such-product", "/pages/agent-audit-no-such-page"]) {
  const res = await get(at(path));
  if (res.status !== 404 && res.status !== 410) missing.push(`${path.split("/")[1]} ${res.status}`);
}
record("A6", missing.length ? "fail" : "pass", "Missing pages answer 404", missing.length ? `a page that does not exist answers: ${missing.join(", ")}` : "404 for unknown addresses", "Platform");

// ---- P. Product facts
const picks = productUrls.filter((_, i) => i % Math.max(1, Math.floor(productUrls.length / sample)) === 0).slice(0, sample);
const problems = { P1: [], P2: [], P3: [], P4: [], P5: [], P6: [] };
let productText = "";
for (const url of picks) {
  // Sitemap URLs are read on the audited origin, so a staging or local copy is not sent to production.
  const path = new URL(url).pathname;
  const res = await get(at(path));
  const text = visibleText(res.text);
  productText += ` ${text}`;
  const product = ofType(jsonLd(res.text), "Product");
  if (res.status !== 200 || !product) {
    problems.P1.push(`${path} (${res.status !== 200 ? res.status : "no Product data"})`);
    continue;
  }
  const offers = [product.offers].flat().filter(Boolean);
  // Lookarounds stop 637 from matching inside 1637 or 637.50.
  const shown = text.replace(/(\d),(?=\d)/g, "$1");
  const priceShown = (price) => new RegExp(`(?<![\\d.])${Number(price)}(?:\\.0+)?(?![\\d])(?!\\.\\d*[1-9])`).test(shown);
  if (!offers.length || offers.some((o) => !(Number(o.price) > 0) || !o.priceCurrency || !o.availability)) problems.P2.push(`${path} (price, currency or availability missing)`);
  else if (!offers.some((o) => priceShown(o.price))) problems.P2.push(`${path} (price ${offers[0].price} not visible in the page)`);
  if (![product.image].flat().filter(Boolean).length || !product.description) problems.P3.push(path);
  const hasId = product.gtin || product.gtin8 || product.gtin12 || product.gtin13 || product.gtin14 || product.sku || offers.some((o) => o.gtin || o.sku);
  if (!product.brand || !hasId) problems.P4.push(path);
  if (!offers.some((o) => o.hasMerchantReturnPolicy) && !product.hasMerchantReturnPolicy) problems.P5.push(path);
  if (!offers.some((o) => o.shippingDetails)) problems.P6.push(path);
}
const productCheck = (id, status, title, fixer) => {
  const bad = problems[id];
  if (!picks.length) record(id, "fail", title, "no product pages to check", fixer);
  else if (id !== "P1" && problems.P1.length === picks.length) record(id, "fail", title, "no product data to check", fixer);
  else record(id, bad.length ? status : "pass", title, bad.length ? `${bad.length} of ${picks.length}: ${bad.slice(0, 3).join("; ")}` : `${picks.length} pages checked`, fixer);
};
productCheck("P1", "fail", "Product data", "Platform");
productCheck("P2", "fail", "Price and stock", "Platform");
productCheck("P3", "warn", "Picture and description", "Merchant");
productCheck("P4", "warn", "Brand and identifier", "Merchant");
productCheck("P5", "warn", "Return terms", "Merchant");
productCheck("P6", "warn", "Delivery terms", "Merchant");

// ---- T. Trust
const org = ofType(jsonLd(home.text), "Organization") ?? ofType(jsonLd(home.text), "OnlineStore");
const missingIdentity = !org ? ["Organization data"] : [!org.logo && "logo", !(org.contactPoint || org.email || org.telephone) && "contact"].filter(Boolean);
record("T1", missingIdentity.length ? "warn" : "pass", "Store identity", missingIdentity.length ? `missing ${missingIdentity.join(", ")}` : "name, logo and contact", "Merchant");

const policyText = {};
const unpublished = [];
for (const handle of ["shipping", "refund", "privacy", "terms"]) {
  const res = await get(at(`/policies/${handle}`));
  if (res.status !== 200 || isNoindex(res)) unpublished.push(handle);
  else policyText[handle] = visibleText(res.text);
}
record("T2", unpublished.length ? "fail" : "pass", "Policies published", unpublished.length ? `missing or stock text: ${unpublished.join(", ")}` : "shipping, refund, privacy and terms", "Merchant");

const llms = await get(at("/llms.txt"));
const readable = [llms.status === 200 ? llms.text : "", productText, visibleText(home.text), ...Object.values(policyText)].join(" ");
const PAYMENT_WORDS = /cash on delivery|pay on delivery|\bCOD\b|\bUPI\b|credit card|debit card|net ?banking|prepaid/gi;
const payments = [...new Set((readable.match(PAYMENT_WORDS) ?? []).map((w) => w.toLowerCase()))];
record("T3", payments.length ? "pass" : "warn", "Payment options stated", payments.length ? `mentions ${payments.join(", ")}` : "no payment option named on home, products, policies or llms.txt", "Merchant");
const statesDays = /\b\d+\s*(?:(?:-|–|to)\s*\d+\s*)?(?:business\s+|working\s+)?days?\b/i.test(policyText.shipping ?? "");
record("T4", statesDays ? "pass" : "warn", "Delivery time stated", statesDays ? "shipping policy gives days" : "no delivery time in days in the shipping policy", "Merchant");

// ---- S. Shopping
const feed = await get(at("/feeds/google.xml"));
const feedItems = feed.status === 200 ? [...feed.text.matchAll(/<item>[\s\S]*?<\/item>/g)].map((m) => m[0]) : [];
const feedProducts = new Set(feedItems.map((item) => /<g:link>([^<?]+)/.exec(item)?.[1]).filter(Boolean)).size;
const feedShort = feedProducts < productUrls.length;
record(
  "S1",
  feedItems.length && !feedShort ? "pass" : "warn",
  "Google product feed",
  !feedItems.length ? `no feed at /feeds/google.xml (${feed.status})` : `${feedItems.length} items for ${feedProducts} of ${productUrls.length} products${feedShort ? " (the rest have no picture or price, or cannot be listed)" : ""}`,
  "Platform",
);

// ---- M. Machine-friendly reading
const llmsProducts = llms.status === 200 && /\/products\//.test(llms.text);
record("M1", llmsProducts && llms.text.startsWith("# ") ? "pass" : "fail", "llms.txt", llms.status !== 200 ? `status ${llms.status}` : llmsProducts ? "lists products" : "no product links", "Platform");
const signal = /^\s*content-signal\s*:/im.test(robots.text);
record("M2", signal ? "pass" : "warn", "AI usage preference", signal ? "Content-Signal present" : "no Content-Signal line", "Platform");
const md = await get(picks[0] ? at(new URL(picks[0]).pathname) : at("/"), { headers: { Accept: "text/markdown" } });
const isMd = md.status === 200 && /text\/markdown/i.test(md.headers.get("content-type") ?? "");
record("M3", isMd ? "pass" : "warn", "Markdown pages", isMd ? "Markdown returned" : `got ${md.headers.get("content-type") ?? md.status}`, "Platform");
const linked = /llms\.txt|rel="?describedby/i.test(home.headers.get("link") ?? "");
record("M4", linked ? "pass" : "warn", "Link header", linked ? "home page points to llms.txt" : "no Link header for agents", "Platform");

// ---- F. Not scored
const card = await get(at("/.well-known/mcp/server-card.json"));
const hasCard = card.status === 200 && /json/i.test(card.headers.get("content-type") ?? "");
record("F1", "info", "Shopper agent connection", hasCard ? "MCP server card found" : "not available");

// ---- Report
const scored = results.filter((r) => r.status !== "info");
const count = (list, status) => list.filter((r) => r.status === status).length;
const lines = [`# Agent readiness: ${origin}`, "", `Checked ${new Date().toISOString().slice(0, 10)}, ${picks.length} product pages sampled.`, "", `**${count(scored, "pass")} of ${scored.length} passed**, ${count(scored, "fail")} failed, ${count(scored, "warn")} warnings.`];
for (const [prefix, name] of Object.entries(GROUPS)) {
  lines.push("", `## ${name}`, "", "| ID | Result | Check | Detail | Who fixes |", "|---|---|---|---|---|");
  for (const r of results.filter((x) => x.id.startsWith(prefix))) {
    const fixer = r.status === "pass" || r.status === "info" ? "" : r.fixer;
    lines.push(`| ${r.id} | ${r.status.toUpperCase()} | ${r.title} | ${r.detail.replace(/\|/g, "/")} | ${fixer} |`);
  }
}
lines.push("", "Manual Google checks (G1 to G5) are in `docs/AGENT-READINESS-CHECKLIST.md` section 6.", "");

console.log(`\nAgent readiness: ${origin}`);
for (const r of results) console.log(`  ${r.status.toUpperCase().padEnd(4)}  ${r.id}  ${r.title}: ${r.detail}`);
console.log(`\n${count(scored, "pass")}/${scored.length} passed, ${count(scored, "fail")} failed, ${count(scored, "warn")} warnings`);
if (reportPath) {
  await writeFile(reportPath, lines.join("\n"), "utf8");
  console.log(`Report written to ${reportPath}`);
}
process.exitCode = count(scored, "fail") > 0 ? 1 : 0;
