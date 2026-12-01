import path from "node:path";
import type { NextConfig } from "next";
import { storefrontCspReportOnly } from "./src/lib/csp.ts";

const config: NextConfig = {
  // PLAN §2: Cache Components; every cacheTag is tenant-prefixed (lint rule bs/tenant-cache-tag).
  cacheComponents: true,
  // Docker image copies .next/standalone (built in GitHub Actions, never on the VPS).
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  poweredByHeader: false,
  transpilePackages: ["@bs/ui"],
  // pg + pino use Node internals; keep them as runtime requires instead of bundling.
  // pdfkit (reached through the @bs/domain barrel, invoice PDFs) finds its data files from its own file URL since 0.21;
  // bundled, that URL comes from the wrong realm and the build fails ("Received an instance of URL"), so it stays external.
  serverExternalPackages: ["pg", "pino", "pg-boss", "pdfkit"],
  // IndexNow proves site ownership by fetching /<key>.txt from the root of the host (docs/SEO-GEO-AEO-PLAN.md Phase 2).
  // The key is 32 hex characters; the route answers only for the requesting store's own key.
  // Browser hardening that is safe without per-page tuning (audit A7-01; docs/audit/2026-11-A5-A15-findings.md). The
  // Content-Security-Policy (with frame-ancestors) is sent as Report-Only (decision D2: report first, then enforce); see src/lib/csp.ts.
  // API routes and media downloads are left out: they return data, and media sets its own sandboxing policy.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=()" },
          // Browsers ignore this over plain http, so local development is unaffected. No includeSubDomains or preload: stores
          // live on many subdomains and custom domains, each of which must opt in by being served over HTTPS (Cloudflare does).
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
      // Production builds only: `next dev` evaluates code with eval and writes many inline scripts, which floods the console
      // with reports that never happen in production.
      ...(process.env.NODE_ENV === "production"
        ? [{ source: "/((?!api/|media/|_next/).*)", headers: [{ key: "Content-Security-Policy-Report-Only", value: storefrontCspReportOnly() }] }]
        : []),
    ];
  },
  async rewrites() {
    return { beforeFiles: [{ source: "/:key([a-f0-9]{32}).txt", destination: "/api/indexnow-key/:key" }], afterFiles: [], fallback: [] };
  },
};

export default config;
