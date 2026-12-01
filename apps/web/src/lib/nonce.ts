import "server-only";
import { headers } from "next/headers";

/**
 * This request's CSP nonce, set by the middleware (src/lib/csp.ts). Every <script> we render ourselves (inline or with a
 * src) must carry it, or the browser refuses to run it. Undefined outside a request (tests, build).
 */
export async function getNonce(): Promise<string | undefined> {
  try {
    return (await headers()).get("x-nonce") ?? undefined;
  } catch {
    return undefined;
  }
}
