import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createDb, type DbHandle, schema } from "@bs/db";
import { bootstrapRoles } from "@bs/db/bootstrap";
import { runMigrations } from "@bs/db/migrate";
import { sql } from "drizzle-orm";
import {
  createRuntime,
  type Runtime,
  provisionTenant,
  platformCreateTenantForClient,
  normalizeSubdomainSlug,
  validateSubdomainFormat,
  reserveSubdomain,
  evaluateStorefrontAccess,
} from "../src/index.ts";

const PW = { owner: "o_test", rw: "rw_test", platform: "p_test" };
let container: StartedPostgreSqlContainer | undefined;
let superUrl: string;
let rwDb: DbHandle;
let platformDb: DbHandle;
let rt: Runtime;
let rtPlatform: Runtime;

function as(role: "app_owner" | "app_rw" | "app_platform", password: string): string {
  const u = new URL(superUrl);
  u.username = role;
  u.password = password;
  return u.toString();
}

beforeAll(async () => {
  if (process.env.TEST_DATABASE_URL_SUPERUSER) {
    superUrl = process.env.TEST_DATABASE_URL_SUPERUSER;
  } else {
    container = await new PostgreSqlContainer("postgres:18").withReuse().start();
    superUrl = container.getConnectionUri();
  }
  await bootstrapRoles(superUrl, PW);
  await runMigrations(as("app_owner", PW.owner));
  rwDb = createDb(as("app_rw", PW.rw), { max: 15 });
  platformDb = createDb(as("app_platform", PW.platform), { max: 5 });
  rt = createRuntime({ service: "web", databaseUrl: as("app_rw", PW.rw), poolMax: 15 });
  rtPlatform = createRuntime({ service: "platform", databaseUrl: as("app_platform", PW.platform), poolMax: 5 });
}, 180_000);

afterAll(async () => {
  await rwDb?.close();
  await platformDb?.close();
  await rt?.close();
  await rtPlatform?.close();
  await container?.stop();
});

describe("M8 Atomic Tenant Provisioning Engine (PLAN §5.1, §6.4, §7 / ADR-016)", () => {
  it("provisions a complete store with all required relational records in a single atomic transaction under 60 seconds", async () => {
    const slug = "artisan-crafts-83";
    const startTime = Date.now();

    // Optionally reserve slug beforehand to test reservation cleanup
    await reserveSubdomain(rtPlatform._db.db, slug);

    const result = await provisionTenant(rtPlatform, {
      storeName: "Artisan Crafts Studio",
      slug,
      owner: {
        email: "founder@artisancrafts.in",
        name: "Aarav Sharma",
        password: "SuperSecurePassword123!",
        phone: "+919876543210",
      },
      planCode: "growth",
      themeTemplate: "starter-minimal",
      currency: "INR",
      timezone: "Asia/Kolkata",
      source: "self_service",
    });

    const durationMs = Date.now() - startTime;
    // PLAN §7 exit bar: under 60 seconds server time
    expect(durationMs).toBeLessThan(60_000);

    expect(result.slug).toBe(slug);
    expect(result.hostname).toBe(`${slug}.bcom.si`);
    expect(result.storeUrl).toBe(`https://${slug}.bcom.si`);
    expect(result.adminUrl).toBe("https://admin.bcom.si");
    expect(result.tenantId).toBeDefined();
    expect(result.organizationId).toBeDefined();
    expect(result.ownerId).toBeDefined();
    expect(result.subscriptionId).toBeDefined();

    // Verify Organization and Tenant
    const [tenant] = await rt._db.db
      .select()
      .from(schema.tenants)
      .where(sql`id = ${result.tenantId}`);
    expect(tenant).toBeDefined();
    expect(tenant!.name).toBe("Artisan Crafts Studio");
    expect(tenant!.slug).toBe(slug);
    expect(tenant!.status).toBe("active");
    expect(tenant!.currency).toBe("INR");
    expect(tenant!.timezone).toBe("Asia/Kolkata");

    // Verify Platform Subdomain Record
    const domains = await rt._db.db
      .select()
      .from(schema.domains)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(domains).toHaveLength(1);
    expect(domains[0]!.hostname).toBe(`${slug}.bcom.si`);
    expect(domains[0]!.type).toBe("subdomain");
    expect(domains[0]!.isPrimary).toBe(true);
    expect(domains[0]!.status).toBe("active");

    // Verify Owner User & Password Account
    const [user] = await rt._db.db
      .select()
      .from(schema.users)
      .where(sql`id = ${result.ownerId}`);
    expect(user).toBeDefined();
    expect(user!.email).toBe("founder@artisancrafts.in");
    expect(user!.name).toBe("Aarav Sharma");
    expect(user!.phone).toBe("+919876543210");
    // Per B1 fix: emailVerified is false until verified
    expect(user!.emailVerified).toBe(false);

    const accounts = await rt._db.db
      .select()
      .from(schema.accounts)
      .where(sql`user_id = ${result.ownerId} AND provider_id = 'credential'`);
    expect(accounts).toHaveLength(1);
    expect(accounts[0]!.password).toBeDefined();
    expect(accounts[0]!.password!.length).toBeGreaterThan(20);

    // Verify Roles & Store Owner Membership (using platformDb to bypass RLS for verification)
    const roles = await platformDb.db
      .select()
      .from(schema.roles)
      .where(sql`tenant_id = ${result.tenantId}`);
    const ownerRole = roles.find((r) => r.name === "store_owner");
    const adminRole = roles.find((r) => r.name === "store_admin");
    expect(ownerRole).toBeDefined();
    expect(adminRole).toBeDefined();
    expect(ownerRole!.isSystem).toBe(true);

    const memberships = await platformDb.db
      .select()
      .from(schema.memberships)
      .where(sql`tenant_id = ${result.tenantId} AND user_id = ${result.ownerId}`);
    expect(memberships).toHaveLength(1);
    expect(memberships[0]!.roleId).toBe(ownerRole!.id);
    expect(memberships[0]!.status).toBe("active");

    // Verify Store Settings with COD default
    const [settings] = await platformDb.db
      .select()
      .from(schema.storeSettings)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(settings).toBeDefined();
    expect(settings!.storeName).toBe("Artisan Crafts Studio");
    expect(settings!.checkout).toMatchObject({
      cod: { enabled: true, feePaise: 0 },
    });

    // Verify the base market (ADR-040): one per store, India, in the store currency, covering IN
    const baseMarkets = await platformDb.db
      .select()
      .from(schema.markets)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(baseMarkets).toHaveLength(1);
    expect(baseMarkets[0]).toMatchObject({ isBase: true, currency: "INR", handle: "in", status: "active" });
    const baseCountries = await platformDb.db
      .select()
      .from(schema.marketCountries)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(baseCountries.map((c) => c.country)).toEqual(["IN"]);

    // Verify Warehouse Location
    const locations = await platformDb.db
      .select()
      .from(schema.locations)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(locations).toHaveLength(1);
    expect(locations[0]!.name).toBe("Main Warehouse");
    expect(locations[0]!.isDefault).toBe(true);

    // Verify India Shipping Zone & Rates
    const zones = await platformDb.db
      .select()
      .from(schema.shippingZones)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(zones).toHaveLength(1);
    expect(zones[0]!.name).toContain("India");

    const rates = await platformDb.db
      .select()
      .from(schema.shippingRates)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(rates.length).toBeGreaterThanOrEqual(2);
    const flatRate = rates.find((r) => r.rateType === "flat");
    const freeRate = rates.find((r) => r.rateType === "free_above_threshold");
    expect(flatRate?.pricePaise).toBe(9900); // ₹99
    expect(freeRate?.thresholdPaise).toBe(99900); // ₹999

    // Verify Size Tier Allocation (Growth Plan -> M Tier, per the shared plan-tier mapping)
    const tiers = await platformDb.db
      .select()
      .from(schema.tenantSizeTiers)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(tiers).toHaveLength(1);
    expect(tiers[0]!.tier).toBe("M");

    // Verify Subscription (14-day trialing)
    const [sub] = await platformDb.db
      .select()
      .from(schema.subscriptions)
      .where(sql`id = ${result.subscriptionId}`);
    expect(sub).toBeDefined();
    expect(sub!.tenantId).toBe(result.tenantId);
    expect(sub!.status).toBe("trialing");
    expect(sub!.provider).toBe("razorpay");
    expect(new Date(sub!.currentPeriodEnd!).getTime()).toBeGreaterThan(Date.now() + 13 * 24 * 3600 * 1000);

    // Verify Onboarding Progress
    const [onboarding] = await platformDb.db
      .select()
      .from(schema.onboardingProgress)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(onboarding).toBeDefined();
    expect(onboarding!.steps).toMatchObject({
      store_created: true,
      product_added: false,
      payment_configured: false,
      domain_connected: false,
      first_order_received: false,
    });

    // Verify Starter Theme & Pages
    const themes = await platformDb.db
      .select()
      .from(schema.themes)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(themes).toHaveLength(1);
    expect(themes[0]!.templateCode).toBe("starter-minimal");
    expect(themes[0]!.status).toBe("published");

    const pages = await platformDb.db
      .select()
      .from(schema.pages)
      .where(sql`tenant_id = ${result.tenantId}`);
    const homePage = pages.find((p) => p.type === "home");
    const aboutPage = pages.find((p) => p.slug === "about");
    const privacyPage = pages.find((p) => p.slug === "privacy");
    const termsPage = pages.find((p) => p.slug === "terms");

    expect(homePage).toBeDefined();
    expect(homePage?.publishedVersionId).toBeDefined();
    expect(aboutPage).toBeDefined();
    expect(aboutPage?.publishedVersionId).toBeDefined();
    expect(privacyPage).toBeDefined();
    expect(privacyPage?.publishedVersionId).toBeDefined();
    expect(termsPage).toBeDefined();
    expect(termsPage?.publishedVersionId).toBeDefined();

    // Verify Menus
    const menus = await platformDb.db
      .select()
      .from(schema.menus)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(menus.some((m) => m.handle === "header")).toBe(true);
    expect(menus.some((m) => m.handle === "footer")).toBe(true);

    // Verify slug reservation was cleaned up
    const reservations = await platformDb.db
      .select()
      .from(schema.slugReservations)
      .where(sql`slug = ${slug}`);
    expect(reservations).toHaveLength(0);

    // Verify Platform Audit Log
    const auditLogs = await platformDb.db
      .select()
      .from(schema.platformAuditLogs)
      .where(sql`tenant_id = ${result.tenantId} AND action = 'tenant.provisioned'`);
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0]!.diff).toMatchObject({
      slug,
      planCode: "growth",
      source: "self_service",
    });
  });

  it("rolls back entirely if provisioning encounters an error mid-transaction (zero orphaned records)", async () => {
    const slug = "midway-rollback-store";
    const ownerEmail = "midway@rollback.local";

    const preTenantsCount = (
      await platformDb.db.execute<{ count: string }>(sql`SELECT count(*) FROM tenants;`)
    ).rows[0]!.count;
    const preOrgsCount = (
      await platformDb.db.execute<{ count: string }>(sql`SELECT count(*) FROM organizations;`)
    ).rows[0]!.count;

    // Trigger failure mid-transaction (after org, user, tenant, and domain inserts)
    await expect(
      provisionTenant(rtPlatform, {
        storeName: "Midway Failure Store",
        slug,
        owner: {
          email: ownerEmail,
          name: "Midway Owner",
        },
        _failMidway: true,
      }),
    ).rejects.toThrow(/Simulated mid-transaction failure/);

    const postTenantsCount = (
      await platformDb.db.execute<{ count: string }>(sql`SELECT count(*) FROM tenants;`)
    ).rows[0]!.count;
    const postOrgsCount = (
      await platformDb.db.execute<{ count: string }>(sql`SELECT count(*) FROM organizations;`)
    ).rows[0]!.count;

    // Verify zero records were committed
    expect(postTenantsCount).toBe(preTenantsCount);
    expect(postOrgsCount).toBe(preOrgsCount);

    const orphanedUser = await platformDb.db
      .select()
      .from(schema.users)
      .where(sql`email = ${ownerEmail}`);
    expect(orphanedUser).toHaveLength(0);

    const orphanedDomain = await platformDb.db
      .select()
      .from(schema.domains)
      .where(sql`hostname = ${`${slug}.bcom.si`}`);
    expect(orphanedDomain).toHaveLength(0);
  });

  it("provisions store and storefront responds immediately on new subdomain in under 60 seconds (exit criterion)", async () => {
    const slug = "speedy-store-60s";
    const startTime = performance.now();

    const result = await provisionTenant(rtPlatform, {
      storeName: "Speedy 60s Store",
      slug,
      owner: {
        email: "speedy@sixtyseconds.local",
        name: "Speedy Merchant",
      },
      planCode: "starter",
    });

    // Storefront immediately resolves and responds 200 on the new subdomain
    const access = await evaluateStorefrontAccess(rt, `${slug}.bcom.si`);
    expect(access.httpStatus).toBe(200);
    expect(access.tenantId).toBe(result.tenantId);

    // With owner/staff session, full storefront access is allowed immediately
    const staffAccess = await evaluateStorefrontAccess(rt, `${slug}.bcom.si`, {
      session: {
        user: { id: result.ownerId, email: "speed@example.com" },
        type: "staff",
      },
    });
    expect(staffAccess.allowed).toBe(true);
    expect(staffAccess.httpStatus).toBe(200);

    const totalDurationMs = performance.now() - startTime;
    // PLAN exit bar: under 60,000ms
    expect(totalDurationMs).toBeLessThan(60_000);
    // Typical server execution time is well under 1,000ms
    expect(totalDurationMs).toBeLessThan(5_000);
  });

  it("rejects reserved subdomains and malformed slugs", async () => {
    // Reserved slug
    await expect(
      provisionTenant(rtPlatform, {
        storeName: "Admin System",
        slug: "admin",
        owner: {
          email: "admin@badslug.local",
          name: "Bad Slug Admin",
        },
      }),
    ).rejects.toThrow(/reserved/);

    // Invalid format (too short, spaces, uppercase normalization)
    const normalized = normalizeSubdomainSlug("  My--Store-Test  ");
    expect(normalized).toBe("my-store-test");

    const checkShort = validateSubdomainFormat("ab");
    expect(checkShort.valid).toBe(false);

    const checkDash = validateSubdomainFormat("-invalid");
    expect(checkDash.valid).toBe(false);
  });

  it("provisions a US store with USD, imperial units, US shipping zone, and base market", async () => {
    const slug = `us-store-${Date.now().toString(36)}`;
    const result = await provisionTenant(rtPlatform, {
      storeName: "Brooklyn Roasters",
      slug,
      country: "US",
      owner: {
        email: `us-owner-${Date.now()}@example.com`,
        name: "John Doe",
        password: "SuperSecurePassword123!",
      },
      business: {
        legalName: "Brooklyn Roasters LLC",
        line1: "123 Main St",
        city: "Brooklyn",
        state: "NY",
        pincode: "11201",
      },
      planCode: "starter",
      source: "self_service",
    });

    expect(result.tenantId).toBeDefined();

    // Verify tenant attributes
    const [tenant] = await platformDb.db
      .select()
      .from(schema.tenants)
      .where(sql`id = ${result.tenantId}`);
    expect(tenant).toBeDefined();
    expect(tenant!.country).toBe("US");
    expect(tenant!.currency).toBe("USD");
    expect(tenant!.timezone).toBe("America/New_York");
    expect(tenant!.locale).toBe("en-US");

    // Verify store settings: imperial, lb, no GSTIN
    const [settings] = await platformDb.db
      .select()
      .from(schema.storeSettings)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(settings).toBeDefined();
    expect(settings!.unitSystem).toBe("imperial");
    expect(settings!.weightUnit).toBe("lb");
    expect(settings!.currency).toBe("USD");
    expect(settings!.timezone).toBe("America/New_York");
    expect((settings!.address as Record<string, unknown>)?.countryCode).toBe("US");
    expect(settings!.checkout).toMatchObject({
      cod: { enabled: false },
      tax: { gstin: null, sellerState: null, pricesIncludeTax: false },
    });

    // Verify base market: United States, USD, exclusive tax
    const baseMarkets = await platformDb.db
      .select()
      .from(schema.markets)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(baseMarkets).toHaveLength(1);
    expect(baseMarkets[0]).toMatchObject({
      isBase: true,
      name: "United States",
      handle: "us",
      currency: "USD",
      taxDisplay: "exclusive",
      status: "active",
    });

    const baseCountries = await platformDb.db
      .select()
      .from(schema.marketCountries)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(baseCountries.map((c) => c.country)).toEqual(["US"]);

    // Verify shipping zone & sensible USD rates
    const zones = await platformDb.db
      .select()
      .from(schema.shippingZones)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(zones).toHaveLength(1);
    expect(zones[0]!.name).toBe("United States (National)");
    expect(zones[0]!.countries).toEqual(["US"]);
    expect(zones[0]!.marketId).toBe(baseMarkets[0]!.id);

    const rates = await platformDb.db
      .select()
      .from(schema.shippingRates)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(rates.length).toBeGreaterThanOrEqual(2);
    const flat = rates.find((r) => r.rateType === "flat");
    const free = rates.find((r) => r.rateType === "free_above_threshold");
    expect(flat?.pricePaise).toBe(500); // $5.00
    expect(free?.thresholdPaise).toBe(5000); // $50.00
  });

  it("provisions a Canadian store with CAD, metric units, CA shipping zone, and base market", async () => {
    const slug = `ca-store-${Date.now().toString(36)}`;
    const result = await provisionTenant(rtPlatform, {
      storeName: "Montreal Organics",
      slug,
      country: "CA",
      owner: {
        email: `ca-owner-${Date.now()}@example.com`,
        name: "Jean Dupont",
        password: "SuperSecurePassword123!",
      },
      business: {
        legalName: "Montreal Organics Inc",
        line1: "456 Rue Saint-Denis",
        city: "Montreal",
        state: "QC",
        pincode: "H2X 3K4",
      },
      planCode: "growth",
      source: "self_service",
    });

    expect(result.tenantId).toBeDefined();

    // Verify tenant attributes
    const [tenant] = await platformDb.db
      .select()
      .from(schema.tenants)
      .where(sql`id = ${result.tenantId}`);
    expect(tenant).toBeDefined();
    expect(tenant!.country).toBe("CA");
    expect(tenant!.currency).toBe("CAD");
    expect(tenant!.timezone).toBe("America/Toronto");
    expect(tenant!.locale).toBe("en-CA");

    // Verify store settings: metric, kg, no GSTIN
    const [settings] = await platformDb.db
      .select()
      .from(schema.storeSettings)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(settings).toBeDefined();
    expect(settings!.unitSystem).toBe("metric");
    expect(settings!.weightUnit).toBe("kg");
    expect(settings!.currency).toBe("CAD");
    expect(settings!.timezone).toBe("America/Toronto");
    expect((settings!.address as Record<string, unknown>)?.countryCode).toBe("CA");
    expect(settings!.checkout).toMatchObject({
      cod: { enabled: false },
      tax: { gstin: null, sellerState: null, pricesIncludeTax: false },
    });

    // Verify base market: Canada, CAD, exclusive tax
    const baseMarkets = await platformDb.db
      .select()
      .from(schema.markets)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(baseMarkets).toHaveLength(1);
    expect(baseMarkets[0]).toMatchObject({
      isBase: true,
      name: "Canada",
      handle: "ca",
      currency: "CAD",
      taxDisplay: "exclusive",
      status: "active",
    });

    // Verify shipping zone & sensible CAD rates
    const zones = await platformDb.db
      .select()
      .from(schema.shippingZones)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(zones).toHaveLength(1);
    expect(zones[0]!.name).toBe("Canada (National)");
    expect(zones[0]!.countries).toEqual(["CA"]);
    expect(zones[0]!.marketId).toBe(baseMarkets[0]!.id);

    const rates = await platformDb.db
      .select()
      .from(schema.shippingRates)
      .where(sql`tenant_id = ${result.tenantId}`);
    expect(rates.length).toBeGreaterThanOrEqual(2);
    const flat = rates.find((r) => r.rateType === "flat");
    const free = rates.find((r) => r.rateType === "free_above_threshold");
    expect(flat?.pricePaise).toBe(700); // $7.00 CAD
    expect(free?.thresholdPaise).toBe(7500); // $75.00 CAD
  });

  it("refuses taken subdomain with Conflict: (1-F5), validates owner phone (1-F2), and creates US store via platformCreateTenantForClient (1-F4)", async () => {
    const slug = `b2-us-${Date.now()}`;
    const res = await platformCreateTenantForClient(rtPlatform, {
      storeName: "US Test Store",
      slug,
      clientEmail: `us-${slug}@test.example`,
      clientName: "US Owner",
      clientPhone: "+14155552671",
      country: "US",
    });
    const [tenant] = await platformDb.db.select().from(schema.tenants).where(sql`id = ${res.tenantId}`);
    expect(tenant).toMatchObject({ country: "US", currency: "USD" });
    const [mkt] = await platformDb.db.select().from(schema.markets).where(sql`tenant_id = ${res.tenantId}`);
    expect(mkt).toMatchObject({ isBase: true, currency: "USD" });

    // Duplicate slug -> Conflict:
    await expect(
      platformCreateTenantForClient(rtPlatform, {
        storeName: "Dup",
        slug,
        clientEmail: `dup-${slug}@test.example`,
      }),
    ).rejects.toThrow(/^Conflict:/);

    // Invalid short owner phone -> Bad Request:
    await expect(
      platformCreateTenantForClient(rtPlatform, {
        storeName: "Bad Phone",
        slug: `b2-badph-${Date.now()}`,
        clientEmail: `badph-${slug}@test.example`,
        clientPhone: "+9112345",
      }),
    ).rejects.toThrow(/^Bad Request:/);
  });
});
