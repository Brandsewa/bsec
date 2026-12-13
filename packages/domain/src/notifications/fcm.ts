import { createSign } from "node:crypto";

/**
 * Alerts to the Android app through Firebase Cloud Messaging (ADR-064). The HTTP v1 API needs an access token signed with
 * the Firebase service account, which is small enough to do here without the Firebase SDK. Without FCM_SERVICE_ACCOUNT the
 * app channel is off and the web push channel is unaffected.
 */

export interface FcmAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/** The service account JSON, as it is or base64 encoded (easier to paste into a one-line variable). */
export function fcmAccount(): FcmAccount | null {
  const raw = process.env.FCM_SERVICE_ACCOUNT?.trim();
  if (!raw) return null;
  try {
    const json = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")) as Record<string, unknown>;
    const { project_id: projectId, client_email: clientEmail, private_key: privateKey } = json;
    if (typeof projectId !== "string" || typeof clientEmail !== "string" || typeof privateKey !== "string") return null;
    if (!/^[a-z0-9-]+$/.test(projectId)) return null;
    return { projectId, clientEmail, privateKey };
  } catch {
    return null;
  }
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
/** Must match the notification channel the Android app creates (apps/mobile, MainActivity). */
export const FCM_CHANNEL = "orders";

let cached: { email: string; token: string; expiresAt: number } | null = null;

async function accessToken(account: FcmAccount, fetcher: typeof fetch): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.email === account.clientEmail && cached.expiresAt > now + 60) return cached.token;
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: account.clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(account.privateKey, "base64url");
  const res = await fetcher(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Firebase sign-in failed (${res.status})`);
  const body = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error("Firebase sign-in returned no token");
  cached = { email: account.clientEmail, token: body.access_token, expiresAt: now + (body.expires_in ?? 3600) };
  return body.access_token;
}

export interface FcmMessage {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** Resolves "gone" when the app was removed or its token replaced, so the row can be deleted. */
export async function sendFcm(account: FcmAccount, deviceToken: string, message: FcmMessage, fetcher: typeof fetch = fetch): Promise<"sent" | "gone" | "failed"> {
  const token = await accessToken(account, fetcher);
  const res = await fetcher(`https://fcm.googleapis.com/v1/projects/${account.projectId}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        token: deviceToken,
        notification: { title: message.title, body: message.body },
        data: { url: message.url },
        android: { priority: "HIGH", ttl: "86400s", notification: { channel_id: FCM_CHANNEL, tag: message.tag } },
      },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.ok) return "sent";
  return res.status === 404 ? "gone" : "failed";
}
