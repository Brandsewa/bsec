/** A store admin changing their own sign-in email: code to the new address, password check, lockout (real database). */
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { hashPassword } from "@bs/auth";
import { schema } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import { confirmEmailChange, createRuntime, getAccountProfile, listSecurityEvents, requestEmailChange, type Runtime } from "../src/index.ts";

let env: TestDb;
let rt: Runtime;

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 3 });
}, 180_000);

afterAll(async () => {
  await rt?.close();
  await env?.stop();
});

const hashOf = (userId: string, code: string) => createHash("sha256").update(`${userId}:${code}`).digest("hex");
const NEW = "111111";
const OLD = "999999";

async function makeUser(label: string, password?: string) {
  const [u] = await rt._db.db.insert(schema.users).values({ email: `${label}-${randomUUID()}@mail.test`, name: label, emailVerified: true }).returning();
  if (password) {
    await rt._db.db.insert(schema.accounts).values({ id: randomUUID(), userId: u!.id, accountId: u!.id, providerId: "credential", password: await hashPassword(password) });
  }
  return u!;
}

/** Plants a pending request with a code we know (the real one is only in the email). */
async function pend(userId: string, newEmail: string, code: string = NEW, opts: { tries?: number; expiresInMs?: number } = {}) {
  await rt._db.db.insert(schema.verifications).values({
    id: randomUUID(),
    identifier: `email-change:${userId}`,
    value: JSON.stringify({ newEmail, codeHash: hashOf(userId, `new:${code}`), oldCodeHash: hashOf(userId, `old:${OLD}`), tries: opts.tries ?? 0 }),
    expiresAt: new Date(Date.now() + (opts.expiresInMs ?? 900_000)),
  });
}

describe("requesting an email change", () => {
  it("asks for the current password when the account has one, and checks it", async () => {
    const u = await makeUser("pw", "correct horse battery");
    expect((await getAccountProfile(rt, u.id)).hasPassword).toBe(true);
    await expect(requestEmailChange(rt, u.id, { newEmail: `new-${randomUUID()}@mail.test` })).rejects.toThrow(/current password/);
    await expect(requestEmailChange(rt, u.id, { newEmail: `new-${randomUUID()}@mail.test`, currentPassword: "wrong wrong wrong" })).rejects.toThrow(/not right/);
  });

  it("refuses your own address, a malformed address and one another account already uses", async () => {
    const a = await makeUser("a");
    const b = await makeUser("b");
    await expect(requestEmailChange(rt, a.id, { newEmail: String(a.email).toUpperCase() })).rejects.toThrow(/already your email/);
    await expect(requestEmailChange(rt, a.id, { newEmail: "not-an-email" })).rejects.toThrow(/valid email/);
    await expect(requestEmailChange(rt, a.id, { newEmail: String(b.email) })).rejects.toThrow(/already used/);
  });
});

describe("confirming an email change", () => {
  it("moves the email, keeps this device signed in, signs the others out and records it", async () => {
    const u = await makeUser("move");
    const here = randomUUID();
    const there = randomUUID();
    for (const id of [here, there]) {
      await rt._db.db.insert(schema.sessions).values({ id, userId: u.id, token: `t-${id}`, expiresAt: new Date(Date.now() + 3_600_000) });
    }
    const next = `moved-${randomUUID()}@mail.test`;
    await pend(u.id, next, "123456");

    expect(await confirmEmailChange(rt, u.id, { code: "123456", oldCode: OLD }, here)).toEqual({ email: next });
    expect(String((await getAccountProfile(rt, u.id)).email)).toBe(next);
    const left = await rt._db.db.select({ id: schema.sessions.id }).from(schema.sessions).where(eq(schema.sessions.userId, u.id));
    expect(left.map((s) => s.id)).toEqual([here]);
    expect((await listSecurityEvents(rt, u.id)).some((e) => e.type === "email_changed")).toBe(true);
    // The code is single use.
    await expect(confirmEmailChange(rt, u.id, { code: "123456", oldCode: OLD }, here)).rejects.toThrow(/expired/);
  });

  it("rejects a wrong code, and locks the request after five wrong tries", async () => {
    const u = await makeUser("lock");
    const next = `lock-${randomUUID()}@mail.test`;
    await pend(u.id, next, "111111");
    for (let i = 0; i < 5; i++) await expect(confirmEmailChange(rt, u.id, { code: "000000", oldCode: OLD }, undefined)).rejects.toThrow(/not right/);
    await expect(confirmEmailChange(rt, u.id, { code: "111111", oldCode: OLD }, undefined)).rejects.toThrow(/Too many wrong codes/);
    expect(String((await getAccountProfile(rt, u.id)).email)).not.toBe(next);
  });

  it("needs both codes: the right new code with a wrong current-address code changes nothing", async () => {
    const u = await makeUser("both");
    const next = `both-${randomUUID()}@mail.test`;
    await pend(u.id, next, "555555");
    await expect(confirmEmailChange(rt, u.id, { code: "555555", oldCode: "000000" }, undefined)).rejects.toThrow(/not right/);
    expect(String((await getAccountProfile(rt, u.id)).email)).not.toBe(next);
    expect(await confirmEmailChange(rt, u.id, { code: "555555", oldCode: OLD }, undefined)).toEqual({ email: next });
  });

  it("rejects an expired code and never touches another user's request", async () => {
    const u = await makeUser("late");
    const other = await makeUser("other");
    await pend(u.id, `late-${randomUUID()}@mail.test`, "222222", { expiresInMs: -1000 });
    await expect(confirmEmailChange(rt, u.id, { code: "222222", oldCode: OLD }, undefined)).rejects.toThrow(/expired/);
    await pend(other.id, `other-${randomUUID()}@mail.test`, "333333");
    // The code belongs to `other`'s request: it means nothing for `u`.
    await expect(confirmEmailChange(rt, u.id, { code: "333333", oldCode: OLD }, undefined)).rejects.toThrow(/expired/);
    const row = await rt._db.db.select().from(schema.verifications).where(and(eq(schema.verifications.identifier, `email-change:${other.id}`)));
    expect(row).toHaveLength(1);
  });

  it("fails cleanly when the new address was taken in the meantime", async () => {
    const u = await makeUser("race");
    const rival = await makeUser("rival");
    await pend(u.id, String(rival.email), "444444");
    await expect(confirmEmailChange(rt, u.id, { code: "444444", oldCode: OLD }, undefined)).rejects.toThrow(/already used/);
  });
});
