/**
 * Image upload for AI apps (ADR-065, extends ADR-050). An AI app hands over an image as base64, a public https address, or (ChatGPT)
 * a temporary download address of a file the person attached. The bytes then take the same path as an admin upload
 * (`uploadMediaDirect`: allowed formats only, magic-byte check, quota, derivatives), so nothing here widens what the library accepts.
 *
 * Fetching an address is the risky part (SSRF), so it is narrow: https on port 443 only, no credentials in the address, every
 * resolved IP must be public (the connection is pinned to the checked IP, so a second DNS answer cannot redirect it), at most 3
 * redirects each re-checked, a hard size and time limit, and the response must really be a jpeg, png, webp, avif or gif.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import type { Runtime } from "../runtime.ts";
import type { TenantContext } from "../context.ts";
import { sniffMimeType } from "../media/connection.ts";
import { uploadMediaDirect } from "../media-services.ts";

export const AGENT_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"] as const;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif", "image/gif": "gif" };
const FETCH_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

export class AgentUploadError extends Error {}

function ipv4Parts(ip: string): number[] | null {
  const p = ip.split(".").map(Number);
  return p.length === 4 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? p : null;
}

/** True for any address that is not a normal public internet address (loopback, private, link-local, CGNAT, multicast, reserved, mapped). */
export function isBlockedAddress(ip: string): boolean {
  const v = ip.toLowerCase();
  const v4 = ipv4Parts(v);
  if (v4) {
    const [a, b] = v4 as [number, number, number, number];
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19))
    );
  }
  if (isIP(v) !== 6) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped?.[1]) return isBlockedAddress(mapped[1]);
  if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(v)) return true; // mapped, hex form: refuse rather than decode
  return v === "::" || v === "::1" || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || /^ff/.test(v) || v.startsWith("2001:db8") || v.startsWith("64:ff9b");
}

/** Checks the address text only (no network): https, no credentials, default port, a host name or public IP literal. */
export function parseImageUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new AgentUploadError("That is not a valid web address.");
  }
  if (u.protocol !== "https:") throw new AgentUploadError("Only https addresses are accepted.");
  if (u.username || u.password) throw new AgentUploadError("Addresses with a user name or password are not accepted.");
  if (u.port && u.port !== "443") throw new AgentUploadError("Only the standard https port is accepted.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) throw new AgentUploadError("That address is not public.");
  if (isIP(host) && isBlockedAddress(host)) throw new AgentUploadError("That address is not public.");
  return u;
}

async function resolvePublic(host: string): Promise<{ address: string; family: 4 | 6 }> {
  const bare = host.replace(/^\[|\]$/g, "");
  if (isIP(bare)) return { address: bare, family: isIP(bare) === 6 ? 6 : 4 };
  let all: Array<{ address: string; family: number }>;
  try {
    all = await dnsLookup(bare, { all: true });
  } catch {
    throw new AgentUploadError("That address could not be found.");
  }
  if (all.length === 0 || all.some((a) => isBlockedAddress(a.address))) throw new AgentUploadError("That address is not public.");
  const first = all[0];
  if (!first) throw new AgentUploadError("That address could not be found.");
  return { address: first.address, family: first.family === 6 ? 6 : 4 };
}

function getOnce(u: URL, pin: { address: string; family: 4 | 6 }): Promise<{ status: number; location: string | null; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      {
        protocol: "https:",
        hostname: u.hostname.replace(/^\[|\]$/g, ""),
        port: 443,
        path: `${u.pathname}${u.search}`,
        method: "GET",
        headers: { accept: "image/avif,image/webp,image/png,image/jpeg,image/gif", "user-agent": "BrandSewa-AI-Upload/1.0" },
        // The connection goes to the IP that was just checked, whatever DNS says now. TLS still verifies the host name.
        lookup: (_h, _o, cb) => (_o && (_o as { all?: boolean }).all ? (cb as unknown as (e: null, a: unknown) => void)(null, [{ address: pin.address, family: pin.family }]) : cb(null, pin.address, pin.family)),
        servername: isIP(u.hostname) ? undefined : u.hostname,
        timeout: FETCH_TIMEOUT_MS,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          resolve({ status, location: typeof res.headers.location === "string" ? res.headers.location : null, body: Buffer.alloc(0) });
          return;
        }
        const declared = Number(res.headers["content-length"] ?? 0);
        if (declared > AGENT_IMAGE_MAX_BYTES) {
          res.destroy();
          reject(new AgentUploadError("That image is larger than 10 MB."));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (c: Buffer) => {
          total += c.length;
          if (total > AGENT_IMAGE_MAX_BYTES) {
            res.destroy();
            reject(new AgentUploadError("That image is larger than 10 MB."));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => resolve({ status, location: null, body: Buffer.concat(chunks) }));
        res.on("error", () => reject(new AgentUploadError("The image could not be downloaded.")));
      },
    );
    req.on("timeout", () => req.destroy(new AgentUploadError("The image took too long to download.")));
    req.on("error", (e) => reject(e instanceof AgentUploadError ? e : new AgentUploadError("The image could not be downloaded.")));
    req.end();
  });
}

/** Downloads an image from a public https address under the limits above. */
export async function fetchPublicImage(raw: string): Promise<{ bytes: Buffer; host: string }> {
  let u = parseImageUrl(raw);
  const firstHost = u.hostname;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const pin = await resolvePublic(u.hostname);
    const r = await getOnce(u, pin);
    if (r.status >= 300 && r.status < 400) {
      if (!r.location || hop === MAX_REDIRECTS) throw new AgentUploadError("The image address redirects too many times.");
      u = parseImageUrl(new URL(r.location, u).toString());
      continue;
    }
    if (r.status !== 200) throw new AgentUploadError(`The image could not be downloaded (the site answered ${r.status}).`);
    if (r.body.length === 0) throw new AgentUploadError("The image is empty.");
    return { bytes: r.body, host: firstHost };
  }
  throw new AgentUploadError("The image could not be downloaded.");
}

export interface AgentUploadInput {
  /** Exactly one source. */
  url?: string | undefined;
  base64?: string | undefined;
  /** ChatGPT: the file the person attached (`openai/fileParams`). Fetched like `url`. */
  file?: { download_url: string; file_name?: string | undefined } | undefined;
  filename?: string | undefined;
  alt: string;
  title?: string | undefined;
}

function cleanFilename(raw: string | undefined, ext: string): string {
  const base = (raw ?? "image").replace(/^.*[\\/]/, "").replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[^A-Za-z0-9._ -]+/g, "").trim().slice(0, 80) || "image";
  return `${base}.${ext}`;
}

/** Brings the image in, checks it really is an allowed image, and stores it in the library like an admin upload. */
export async function uploadMediaForAgent(rt: Runtime, ctx: TenantContext, input: AgentUploadInput) {
  const sources = [input.url, input.base64, input.file].filter((s) => s !== undefined && s !== "").length;
  if (sources !== 1) throw new AgentUploadError("Give exactly one of url, base64 or file.");

  let bytes: Buffer;
  let source: string;
  let suggestedName = input.filename;
  if (input.base64 !== undefined) {
    const b64 = input.base64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
    if (b64.length > Math.ceil((AGENT_IMAGE_MAX_BYTES * 4) / 3) + 4) throw new AgentUploadError("That image is larger than 10 MB.");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) throw new AgentUploadError("The image data is not valid base64.");
    bytes = Buffer.from(b64, "base64");
    source = "base64";
  } else {
    const target = input.url ?? input.file?.download_url;
    if (!target) throw new AgentUploadError("Give exactly one of url, base64 or file.");
    const r = await fetchPublicImage(target);
    bytes = r.bytes;
    source = input.file ? "chatgpt-file" : r.host;
    suggestedName ??= input.file?.file_name;
  }
  if (bytes.length === 0) throw new AgentUploadError("The image is empty.");
  if (bytes.length > AGENT_IMAGE_MAX_BYTES) throw new AgentUploadError("That image is larger than 10 MB.");

  const mime = sniffMimeType(bytes);
  if (!mime || !(ALLOWED_IMAGE_MIMES as readonly string[]).includes(mime)) {
    throw new AgentUploadError("Only JPEG, PNG, WebP, AVIF and GIF images can be uploaded.");
  }
  const item = await uploadMediaDirect(rt, ctx, {
    fileBytes: bytes,
    filename: cleanFilename(suggestedName, EXT[mime] ?? "jpg"),
    mime,
    folder: "ai-uploads",
    alt: input.alt,
    ...(input.title ? { title: input.title } : {}),
  });
  return { item, source };
}
