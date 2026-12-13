// Runs the audit against small local fixture stores: node --test scripts/agent-audit.test.mjs
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./agent-audit.mjs", import.meta.url));

function store({ robots, productHtml, policies = true }) {
  return (req, res) => {
    const origin = `http://${req.headers.host}`;
    const send = (status, type, body) => {
      res.writeHead(status, { "content-type": type });
      res.end(body);
    };
    if (req.url === "/robots.txt") return send(200, "text/plain", robots(origin));
    if (req.url === "/sitemap.xml") return send(200, "application/xml", `<urlset><url><loc>${origin}/products/tea</loc></url></urlset>`);
    if (req.url === "/feeds/google.xml") return send(200, "application/xml", `<rss><channel><item><g:link>${origin}/products/tea?variant=1</g:link></item></channel></rss>`);
    if (req.url === "/llms.txt") return send(200, "text/plain", `# Shop\n\n- [Tea](${origin}/products/tea)\n`);
    if (req.url === "/") {
      return send(200, "text/html", `<script nonce="x" type="application/ld+json">{"@type":"Organization","logo":"l.png","email":"a@b.in"}</script><p>Cash on delivery available</p>`);
    }
    if (req.url === "/products/tea") return send(200, "text/html", productHtml);
    if (policies && req.url.startsWith("/policies/")) return send(200, "text/html", "<p>Delivery in 3 to 5 business days.</p>");
    return send(404, "text/plain", "Not found");
  };
}

async function audit(handler) {
  const server = createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    return await new Promise((resolve) => {
      execFile(process.execPath, [script, url, "--delay", "0"], (error, stdout) => resolve({ code: error?.code ?? 0, stdout }));
    });
  } finally {
    server.close();
  }
}

const status = (out, id) => new RegExp(`^\\s+(\\w+)\\s+${id}\\s`, "m").exec(out)?.[1];

const goodProduct = (shownPrice) => `<p>₹<!-- -->${shownPrice}</p><script type="application/ld+json">${JSON.stringify({
  "@type": "Product",
  image: ["t.png"],
  description: "Tea",
  brand: { name: "Shop" },
  sku: "T1",
  offers: [{ price: 637, priceCurrency: "INR", availability: "https://schema.org/InStock", hasMerchantReturnPolicy: {}, shippingDetails: {} }],
})}</script>`;

test("a complete store passes the product, trust and access checks", async () => {
  const { code, stdout } = await audit(store({
    robots: (o) => `User-agent: *\nAllow: /\nDisallow: /cart\n\nUser-agent: CCBot\nDisallow: /\n\nSitemap: ${o}/sitemap.xml\n`,
    productHtml: goodProduct("637"),
  }));
  for (const id of ["A1", "A2", "A4", "A6", "P1", "P2", "P3", "P4", "P5", "P6", "T1", "T2", "T3", "T4", "S1", "M1"]) {
    assert.equal(status(stdout, id), "PASS", `${id}\n${stdout}`);
  }
  assert.equal(status(stdout, "M3"), "WARN");
  assert.equal(code, 0, stdout);
});

test("blocked bots, a price that is not on the page and missing policies fail", async () => {
  const { code, stdout } = await audit(store({
    robots: () => "User-agent: ChatGPT-User\nUser-agent: Claude-User\nDisallow: /\n\nUser-agent: *\nAllow: /\n",
    productHtml: goodProduct("1637"),
    policies: false,
  }));
  assert.equal(status(stdout, "A1"), "PASS", stdout);
  assert.equal(status(stdout, "A2"), "FAIL", stdout);
  assert.equal(status(stdout, "A4"), "FAIL", stdout);
  assert.equal(status(stdout, "P2"), "FAIL", stdout);
  assert.equal(status(stdout, "T2"), "FAIL", stdout);
  assert.equal(code, 1);
});

test("a hidden store fails the first check", async () => {
  const { stdout } = await audit(store({ robots: () => "User-agent: *\nDisallow: /\n", productHtml: "<p>nothing</p>" }));
  assert.equal(status(stdout, "A1"), "FAIL", stdout);
  assert.equal(status(stdout, "P1"), "FAIL", stdout);
});
