import { describe, expect, it } from "vitest";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { fcmAccount, sendFcm } from "../src/notifications/fcm.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const account = { projectId: "demo-project", clientEmail: "push@demo-project.iam.gserviceaccount.com", privateKey };
const message = { title: "New order", body: "A store", url: "/orders/1", tag: "order-1" };

function google(sendStatus: number) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    if (String(url).includes("oauth2")) return Response.json({ access_token: "at-1", expires_in: 3600 });
    return new Response("{}", { status: sendStatus });
  }) as typeof fetch;
  return { calls, fetcher };
}

describe("Firebase sender", () => {
  it("signs in with the service account and sends to the app's order channel", async () => {
    const { calls, fetcher } = google(200);
    expect(await sendFcm(account, "device-token", message, fetcher)).toBe("sent");

    const assertion = new URLSearchParams(String(calls[0]?.init.body)).get("assertion") ?? "";
    const [head, claims, signature] = assertion.split(".");
    expect(createVerify("RSA-SHA256").update(`${head}.${claims}`).verify(publicKey, signature ?? "", "base64url")).toBe(true);
    expect(calls[1]?.url).toBe("https://fcm.googleapis.com/v1/projects/demo-project/messages:send");
    const sent = JSON.parse(String(calls[1]?.init.body)) as { message: { token: string; data: { url: string }; android: { notification: { channel_id: string } } } };
    expect(sent.message.token).toBe("device-token");
    expect(sent.message.data.url).toBe("/orders/1");
    expect(sent.message.android.notification.channel_id).toBe("orders");
  });

  it("reports a removed app as gone and other errors as failed", async () => {
    expect(await sendFcm(account, "t", message, google(404).fetcher)).toBe("gone");
    expect(await sendFcm(account, "t", message, google(500).fetcher)).toBe("failed");
  });

  it("reads the account from the variable, plain or base64, and ignores anything else", () => {
    const before = process.env.FCM_SERVICE_ACCOUNT;
    const json = JSON.stringify({ project_id: "demo-project", client_email: account.clientEmail, private_key: privateKey });
    try {
      for (const value of [json, Buffer.from(json).toString("base64")]) {
        process.env.FCM_SERVICE_ACCOUNT = value;
        expect(fcmAccount()?.projectId).toBe("demo-project");
      }
      for (const value of ["", "nonsense", "{}"]) {
        process.env.FCM_SERVICE_ACCOUNT = value;
        expect(fcmAccount(), value).toBeNull();
      }
    } finally {
      if (before === undefined) delete process.env.FCM_SERVICE_ACCOUNT;
      else process.env.FCM_SERVICE_ACCOUNT = before;
    }
  });
});
