import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import {
  createDb,
  type DbHandle,
} from "@bs/db";
import { bootstrapRoles } from "@bs/db/bootstrap";
import { runMigrations } from "@bs/db/migrate";
import { pino } from "pino";
import { handleFulfillmentRtoJob, handleCartAbandonedJob } from "../src/jobs.ts";
import { sweepAbandonedCarts } from "../src/system/abandoned-carts.ts";
import type { Transporter } from "nodemailer";
import { setPlatformEmailTransportFactory } from "../src/system/platform-mailer.ts";
import { encryptSecret } from "@bs/payments";

const PW = { owner: "o_test", rw: "rw_test", platform: "p_test" };
let container: StartedPostgreSqlContainer | undefined;
let superUrl: string;
let rwDb: DbHandle;
const logger = pino({ level: "silent" });

function as(role: "app_owner" | "app_rw" | "app_platform", password: string): string {
  const u = new URL(superUrl);
  u.username = role;
  u.password = password;
  return u.toString();
}

const orgId = "0199a0e1-0000-7000-8000-000000000000";
const tenantId = "0199a0e1-0000-7000-8000-000000000001";
const locationId = "0199a0e1-0000-7000-8000-000000000010";
const orderId = "0199a0e1-0000-7000-8000-000000000020";
const fulfillmentId = "0199a0e1-0000-7000-8000-000000000030";
const cartId = "0199a0e1-0000-7000-8000-000000000040";

beforeAll(async () => {
  if (process.env.TEST_DATABASE_URL_SUPERUSER) {
    superUrl = process.env.TEST_DATABASE_URL_SUPERUSER;
  } else {
    container = await new PostgreSqlContainer("postgres:18").withReuse().start();
    superUrl = container.getConnectionUri();
  }
  await bootstrapRoles(superUrl, PW);
  await runMigrations(as("app_owner", PW.owner));
  rwDb = createDb(as("app_rw", PW.rw), { max: 10 });

  const pgClient = new (await import("pg")).default.Client({ connectionString: superUrl });
  await pgClient.connect();
  await pgClient.query("SET session_replication_role = 'replica'");
  await pgClient.query(`
    DELETE FROM email_log WHERE tenant_id = '${tenantId}';
    DELETE FROM fulfillments WHERE tenant_id = '${tenantId}';
    DELETE FROM orders WHERE tenant_id = '${tenantId}';
    DELETE FROM carts WHERE tenant_id = '${tenantId}';
    DELETE FROM customers WHERE tenant_id = '${tenantId}';
    DELETE FROM tenant_feature_overrides WHERE tenant_id = '${tenantId}';
    DELETE FROM locations WHERE tenant_id = '${tenantId}';
  `);
  await pgClient.query("SET session_replication_role = 'origin'");
  await pgClient.query(`
    INSERT INTO organizations (id, name) VALUES ('${orgId}', 'Test Org') ON CONFLICT DO NOTHING;
    INSERT INTO tenants (id, organization_id, slug, name) VALUES ('${tenantId}', '${orgId}', 'test-store-e1', 'Test Store E1') ON CONFLICT DO NOTHING;
    SELECT set_config('app.tenant_id', '${tenantId}', false);
    INSERT INTO locations (id, tenant_id, name, is_default) VALUES ('${locationId}', '${tenantId}', 'Main Warehouse', true) ON CONFLICT DO NOTHING;
    INSERT INTO orders (id, tenant_id, number, email, phone, subtotal, grand_total, shipping_address)
    VALUES ('${orderId}', '${tenantId}', 'ORD-E1-001', 'rto-customer@example.com', '+919876543210', 100000, 100000, '{"city":"Bengaluru"}')
    ON CONFLICT DO NOTHING;
    INSERT INTO fulfillments (id, tenant_id, order_id, location_id, status)
    VALUES ('${fulfillmentId}', '${tenantId}', '${orderId}', '${locationId}', 'shipped')
    ON CONFLICT DO NOTHING;
    INSERT INTO carts (id, tenant_id, token, email, status)
    VALUES ('${cartId}', '${tenantId}', 'cart_tok_e1', 'abandoned-cart@example.com', 'abandoned')
    ON CONFLICT DO NOTHING;
  `);

  const enc = encryptSecret("mock-token-0199a0e1");
  await pgClient.query(`
    INSERT INTO platform_email_settings (
      id, provider, host, port, secure_mode, username, password_ciphertext, password_iv, key_version,
      from_email, from_name, reply_to, enabled
    ) VALUES (
      'default', 'zoho_zeptomail', 'smtp.zeptomail.in', 587, 'starttls', 'emailapikey',
      '${enc.ciphertext}', '${enc.iv}', 1,
      'no-reply@bcom.si', 'Brand Sewa', 'support@bcom.si', true
    ) ON CONFLICT (id) DO UPDATE SET
      password_ciphertext = EXCLUDED.password_ciphertext,
      password_iv = EXCLUDED.password_iv,
      enabled = true;
  `);

  await pgClient.end();
}, 180_000);

afterAll(async () => {
  await rwDb?.close();
  await container?.stop();
});

const sentMails: Array<Record<string, unknown>> = [];

beforeEach(() => {
  sentMails.length = 0;
  setPlatformEmailTransportFactory((config) => {
    return {
      sendMail: async (opts: Record<string, unknown>) => {
        sentMails.push({ ...opts, _config: config });
        return { messageId: "msg_platform_mock_0199a0e1" };
      },
    } as unknown as Transporter;
  });
});

afterEach(() => {
  setPlatformEmailTransportFactory(null);
  vi.restoreAllMocks();
});

describe("Queue Consumers Integration", () => {
  it("fulfillment.rto consumer looks up order and sends order_rto email", async () => {
    await handleFulfillmentRtoJob(rwDb.db, logger, {
      tenantId,
      fulfillmentId,
      orderId,
    });

    expect(sentMails).toHaveLength(1);
    const sent = sentMails[0]!;
    expect(sent.to).toBe("rto-customer@example.com");
    expect(sent.subject).toContain("Return to Origin Initiated");
    expect(String(sent.from)).toContain("Test Store E1");
    expect(String(sent.html)).toContain("We couldn&#39;t deliver your order");
    expect(String(sent.html)).toContain("ORD-E1-001");
    expect(String(sent.text)).toContain("being returned to us");
    expect(String(sent.text)).not.toContain("Template:");
  });

  it("cart.abandoned consumer sends abandoned_cart_recovery email", async () => {
    await handleCartAbandonedJob(rwDb.db, logger, {
      tenantId,
      cartId,
      token: "cart_tok_e1",
      email: "abandoned-cart@example.com",
    });

    expect(sentMails).toHaveLength(1);
    const sent = sentMails[0]!;
    expect(sent.to).toBe("abandoned-cart@example.com");
    expect(sent.subject).toBe("Did you leave something behind?");
    expect(String(sent.html)).toContain("Did you leave something behind?");
    expect(String(sent.html)).toContain("https://test-store-e1.bcom.si/cart");
    expect(String(sent.text)).toContain("Return to your cart: https://test-store-e1.bcom.si/cart");
    expect(String(sent.text)).not.toContain("Template:");
  });

  it("cart.abandoned consumer sends the reminder to any shopper, subscribed or not, even with settings.notifications on", async () => {
    // Abandoned-cart recovery is a transactional (order-related) email: no marketing consent is needed.
    const flagClient = new (await import("pg")).default.Client({ connectionString: superUrl });
    await flagClient.connect();
    await flagClient.query(
      `INSERT INTO tenant_feature_overrides (tenant_id, key, enabled) VALUES ($1, 'settings.notifications', true)
       ON CONFLICT (tenant_id, key) DO UPDATE SET enabled = true`,
      [tenantId],
    );
    await flagClient.end();

    await handleCartAbandonedJob(rwDb.db, logger, {
      tenantId,
      cartId,
      token: "cart_tok_e1",
      email: "never-subscribed@example.com",
    });

    expect(sentMails).toHaveLength(1);
    expect(sentMails[0]!.to).toBe("never-subscribed@example.com");
  });

  it("cart.abandoned consumer skips email when no email address is on payload", async () => {
    await handleCartAbandonedJob(rwDb.db, logger, {
      tenantId,
      cartId,
      token: "cart_tok_no_email",
    });

    expect(sentMails).toHaveLength(0);
  });

  it("throws error on retryable email delivery failure to trigger pg-boss retry", async () => {
    setPlatformEmailTransportFactory(() => {
      return {
        sendMail: async () => {
          throw new Error("SMTP connection timeout");
        },
      } as unknown as Transporter;
    });

    await expect(
      handleFulfillmentRtoJob(rwDb.db, logger, {
        tenantId,
        fulfillmentId,
        orderId,
      }),
    ).rejects.toThrow(/Transactional email \[order_rto\] delivery failed: SMTP connection timeout/);
  });

  it("does not throw when platform email is unconfigured (non-retryable)", async () => {
    // Disable platform email settings in DB
    const pgClient = new (await import("pg")).default.Client({ connectionString: superUrl });
    await pgClient.connect();
    await pgClient.query("UPDATE platform_email_settings SET enabled = false WHERE id = 'default'");
    await pgClient.end();

    try {
      // Should complete cleanly without throwing (logged as warning)
      await expect(
        handleFulfillmentRtoJob(rwDb.db, logger, {
          tenantId,
          fulfillmentId,
          orderId,
        }),
      ).resolves.toBeUndefined();
    } finally {
      const pgClient2 = new (await import("pg")).default.Client({ connectionString: superUrl });
      await pgClient2.connect();
      await pgClient2.query("UPDATE platform_email_settings SET enabled = true WHERE id = 'default'");
      await pgClient2.end();
    }
  });

  describe("sweepAbandonedCarts", () => {
    const sweepCartA = "0199a0e1-0000-7000-8000-000000000041";
    const sweepCartB = "0199a0e1-0000-7000-8000-000000000042";

    /** The store's checkout settings decide whether a reminder goes out and after how long. */
    async function setRecovery(recoveryEnabled: boolean, detectAfterMinutes = 60) {
      const pgClient = new (await import("pg")).default.Client({ connectionString: superUrl });
      await pgClient.connect();
      await pgClient.query(
        `INSERT INTO store_settings (tenant_id, store_name, checkout) VALUES ($1, 'Test Store E1', $2)
         ON CONFLICT (tenant_id) DO UPDATE SET checkout = EXCLUDED.checkout`,
        [tenantId, JSON.stringify({ v: 1, abandoned: { recoveryEnabled, detectAfterMinutes, steps: [] } })],
      );
      await pgClient.end();
    }

    it("sends nothing while the store has recovery switched off, but still marks the cart abandoned", async () => {
      await setRecovery(false);
      await seedStaleCart(sweepCartA, "sweep_tok_off");
      const send = vi.fn().mockResolvedValue("job-1");

      const res = await sweepAbandonedCarts(rwDb.db, tenantId, { jobs: { send } });

      expect(res).toMatchObject({ abandonedCount: 1, emailsSentCount: 0 });
      expect(send.mock.calls.map((c) => c[0])).toEqual(["cart.abandoned"]);
      expect(await recoverySentAt(sweepCartA)).toBeNull();
    });

    it("waits as long as the store's delay says", async () => {
      await setRecovery(true, 240);
      await seedStaleCart(sweepCartA, "sweep_tok_wait"); // idle for 3 hours
      const send = vi.fn().mockResolvedValue("job-1");

      const res = await sweepAbandonedCarts(rwDb.db, tenantId, { jobs: { send } });

      expect(res.abandonedCount).toBe(0);
      expect(send).not.toHaveBeenCalled();
    });

    async function seedStaleCart(id: string, token: string) {
      const pgClient = new (await import("pg")).default.Client({ connectionString: superUrl });
      await pgClient.connect();
      await pgClient.query(`DELETE FROM carts WHERE id IN ('${sweepCartA}', '${sweepCartB}')`);
      await pgClient.query(
        `INSERT INTO carts (id, tenant_id, token, email, status, last_activity_at)
         VALUES ('${id}', '${tenantId}', '${token}', 'sweep@example.com', 'active', now() - interval '3 hours')`,
      );
      await pgClient.end();
    }

    /** A reminder is only worth sending for a cart with something in it. */
    async function addLine(cartRowId: string) {
      const pgClient = new (await import("pg")).default.Client({ connectionString: superUrl });
      await pgClient.connect();
      await pgClient.query("SET session_replication_role = 'replica'");
      await pgClient.query(
        `INSERT INTO cart_items (tenant_id, cart_id, variant_id, quantity, unit_price_snapshot) VALUES ($1, $2, uuidv7(), 1, 1000)`,
        [tenantId, cartRowId],
      );
      await pgClient.end();
    }

    async function recoverySentAt(id: string): Promise<unknown> {
      const pgClient = new (await import("pg")).default.Client({ connectionString: superUrl });
      await pgClient.connect();
      const { rows } = await pgClient.query(`SELECT recovery_sent_at FROM carts WHERE id = '${id}'`);
      await pgClient.end();
      return rows[0]?.recovery_sent_at;
    }

    it("with a jobs provider, enqueues the event and the reminder job and does NOT send directly", async () => {
      await setRecovery(true);
      await seedStaleCart(sweepCartA, "sweep_tok_a");
      await addLine(sweepCartA);
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock;
      const send = vi.fn().mockResolvedValue("job-1");

      const res = await sweepAbandonedCarts(rwDb.db, tenantId, { jobs: { send } });

      expect(res).toMatchObject({ abandonedCount: 1, emailsSentCount: 1 });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(sentMails).toHaveLength(0);
      expect(send.mock.calls.map((c) => c[0])).toEqual(["cart.abandoned", "cart.recovery_email"]);
      expect(send.mock.calls[0]?.[1]).toMatchObject({ cartId: sweepCartA });
    });

    it("without a jobs provider, logs a warning and leaves recovery unsent when the email fails", async () => {
      await setRecovery(true);
      await seedStaleCart(sweepCartB, "sweep_tok_b");
      await addLine(sweepCartB);
      setPlatformEmailTransportFactory(() => {
        return {
          sendMail: async () => {
            throw new Error("boom");
          },
        } as unknown as Transporter;
      });
      const warn = vi.fn();

      const res = await sweepAbandonedCarts(rwDb.db, tenantId, { log: { warn } });

      expect(res.emailsSentCount).toBe(0);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toMatchObject({ status: "retry" });
      expect(await recoverySentAt(sweepCartB)).toBeNull();
    });
  });
});
