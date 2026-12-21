/**
 * Integration: the media library tools for AI apps on a real Postgres (ADR-065): upload from base64 (the path every app can use),
 * the permission row, real image-type checks, alt text, and using the uploaded image on a blog post.
 * The https and ChatGPT-file download paths are covered by the address-guard unit tests; no network is used here.
 */
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STORE_PERMISSIONS } from "@bs/auth";
import { setQuotaOverrideForTest, startTestDb, type TestDb } from "@bs/domain/test-support";
import {
  AI_CONSENT_VERSION,
  approveAuthorizationRequest,
  authenticateAgent,
  createAuthorizationRequest,
  createRuntime,
  exchangeAuthorizationCode,
  listAiChanges,
  provisionTenant,
  registerOAuthClient,
  updateAiSettings,
  type AgentSession,
  type Runtime,
  type TenantContext,
} from "@bs/domain";
import { ALL_CAPABILITIES, runCapability } from "../src/index.ts";

const RUN = randomBytes(3).toString("hex");
const BASE = "https://root.test";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

let env: TestDb;
let rtPlatform: Runtime;
let rtWeb: Runtime;
let ctx: TenantContext;
let dir: string;

async function sessionWith(matrix: object, allowPublishing = false): Promise<AgentSession> {
  await updateAiSettings(rtWeb, ctx, { matrix, allowPublishing });
  const db = rtWeb._db.db;
  const client = await registerOAuthClient(db, { client_name: "Any app", redirect_uris: [REDIRECT] });
  const verifier = randomBytes(48).toString("base64url");
  const { requestId } = await createAuthorizationRequest(db, BASE, { responseType: "code", clientId: client.client_id, redirectUri: REDIRECT, codeChallenge: createHash("sha256").update(verifier).digest("base64url"), codeChallengeMethod: "S256", state: undefined, scope: undefined, resource: undefined });
  const { redirectTo } = await approveAuthorizationRequest(rtWeb, ctx, requestId);
  const tokens = await exchangeAuthorizationCode(db, BASE, { code: new URL(redirectTo).searchParams.get("code")!, clientId: client.client_id, redirectUri: REDIRECT, codeVerifier: verifier, resource: undefined });
  return authenticateAgent(rtWeb, tokens.access_token, "req-mu");
}
const run = (s: AgentSession, name: string, input: unknown = {}) => runCapability(rtWeb, s, name, input);
type Ok<T> = { ok: true; data: T };
type Fail = { ok: false; error: { code: string; message: string } };
const ok = <T = Record<string, unknown>>(r: unknown): T => {
  const x = r as Ok<T> | Fail;
  if (!x.ok) throw new Error(`expected ok, got ${x.error.code}: ${x.error.message}`);
  return x.data;
};
const fail = (r: unknown): Fail["error"] => {
  const x = r as Ok<unknown> | Fail;
  if (x.ok) throw new Error("expected a failure");
  return x.error;
};

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "bsec-ai-media-"));
  process.env.MEDIA_LOCAL_DIR = dir;
  env = await startTestDb();
  rtPlatform = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  rtWeb = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  const t = await provisionTenant(rtPlatform, { storeName: "MU", slug: `mu-${RUN}`, planCode: "growth", owner: { email: `mu-${RUN}@test.com`, name: "Owner" }, source: "platform_admin" });
  ctx = { tenantId: t.tenantId, storeStatus: "live", actor: { type: "staff", userId: t.ownerId }, roles: ["store_owner"], permissions: [...STORE_PERMISSIONS], requestId: "req-mu" };
  await updateAiSettings(rtWeb, ctx, { enabled: true, acceptConsentVersion: AI_CONSENT_VERSION, readOnlyPreset: true });
  for (const key of ["ai_calls_min_conn", "ai_calls_min_store", "ai_writes_min_store"]) await setQuotaOverrideForTest(rtPlatform, t.tenantId, key, 10_000);
}, 240_000);

afterAll(async () => {
  await rtWeb?.close();
  await rtPlatform?.close();
  await env?.stop();
  delete process.env.MEDIA_LOCAL_DIR;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("upload_media", () => {
  it("is one shared tool, not tied to any app", () => {
    const cap = ALL_CAPABILITIES.find((c) => c.name === "upload_media")!;
    expect(cap.resource).toBe("media");
    expect(cap.action).toBe("write");
    expect(cap.publishes).toBeFalsy();
  });

  it("needs the Media library write switch", async () => {
    const readOnly = await sessionWith({ media: { read: true }, blog: { read: true, write: true } });
    expect(fail(await run(readOnly, "upload_media", { base64: PNG_1X1, alt: "A pixel" })).code).toBe("forbidden");
    const none = await sessionWith({ blog: { read: true, write: true } });
    expect(fail(await run(none, "list_media")).code).toBe("forbidden");
  });

  it("uploads from base64, lists it, and the image can be a blog post's featured image (draft only)", async () => {
    const s = await sessionWith({ media: { read: true, write: true }, blog: { read: true, write: true } });
    const up = ok<{ id: string; mime: string; width: number; alt: string; name: string }>(await run(s, "upload_media", { base64: `data:image/png;base64,${PNG_1X1}`, filename: "Summer Banner.jpg", alt: "A tiny test pixel" }));
    expect(up.mime).toBe("image/png");
    expect(up.width).toBe(1);
    expect(up.alt).toBe("A tiny test pixel");
    expect(up.name).toBe("Summer Banner.png"); // the extension follows the real type, not the name given
    const found = ok<Array<{ id: string }>>(await run(s, "list_media", { search: "Summer" }));
    expect(found.some((m) => m.id === up.id)).toBe(true);
    const post = ok<{ id: string; status: string; featuredImageMediaId: string }>(await run(s, "create_blog_post", { title: `With image ${RUN}`, featuredImageMediaId: up.id, featuredImageAlt: "Pixel" }));
    expect(post.status).toBe("draft");
    expect(post.featuredImageMediaId).toBe(up.id);
    // Publishing still needs its own switch, which is off here.
    expect(fail(await run(s, "publish_blog_post", { id: post.id })).message).toMatch(/Allow publishing/);
    const changes = await listAiChanges(rtWeb, ctx, 50);
    expect(changes.some((c) => c.action === "media.uploaded")).toBe(true);
  });

  it("refuses files that are not allowed images, whatever they claim to be", async () => {
    const s = await sessionWith({ media: { read: true, write: true } });
    for (const base64 of [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>").toString("base64"), Buffer.from("%PDF-1.4 hello world").toString("base64"), Buffer.from("MZ\x90\x00 not an image at all").toString("base64")]) {
      expect(fail(await run(s, "upload_media", { base64, alt: "x", filename: "evil.png" })).code).toBe("invalid_input");
    }
  });

  it("refuses private addresses and several sources at once", async () => {
    const s = await sessionWith({ media: { read: true, write: true } });
    expect(fail(await run(s, "upload_media", { url: "https://169.254.169.254/latest/meta-data/", alt: "x" })).message).toMatch(/not public/);
    expect(fail(await run(s, "upload_media", { url: "https://localhost/a.png", alt: "x" })).message).toMatch(/not public/);
    expect(fail(await run(s, "upload_media", { url: "https://cdn.example.com/a.png", base64: PNG_1X1, alt: "x" })).message).toMatch(/exactly one/);
    expect(fail(await run(s, "upload_media", { alt: "x" })).message).toMatch(/exactly one/);
  });

  it("edits alt text and title, and needs at least one field", async () => {
    const s = await sessionWith({ media: { read: true, write: true } });
    const up = ok<{ id: string }>(await run(s, "upload_media", { base64: PNG_1X1, alt: "first" }));
    const upd = ok<{ alt: string }>(await run(s, "update_media_details", { id: up.id, alt: "second", title: "Hero" }));
    expect(upd.alt).toBe("second");
    expect(fail(await run(s, "update_media_details", { id: up.id })).code).toBe("invalid_input");
  });
});
