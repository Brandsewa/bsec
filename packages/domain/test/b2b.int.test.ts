import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { primaryCategory } from "./helpers/primary-category.ts";
import { schema, withTenant } from "@bs/db";
import { startTestDb, type TestDb } from "@bs/db/test-env";
import {
  addContact,
  getAdminOrderDetail,
  listAdminOrders,
  getAdminCustomerDetail,
  listAdminCustomers,
  confirmGoodsReceived,
  getB2bSettings,
  getStorefrontAllProducts,
  getStorefrontCategory,
  createOrderForCompany,
  archiveB2bOrders,
  cancelB2bOrders,
  deleteB2bOrders,
  deleteB2bDraft,
  getB2bDraft,
  getCompany,
  getCompanyOrderCatalog,
  listB2bOrders,
  listBuyerB2bOrders,
  listCompanies,
  listPriceListItems,
  postB2bMessage,
  postBuyerB2bMessage,
  saveB2bDraft,
  exportTallyVouchers,
  reminderDue,
  runB2bReminderSweep,
  previewCompanyPrices,
  salesOrderPdf,
  b2bVoucherPdf,
  b2bVoucherPdfForBuyer,
  creditNoteDeadline,
  getCompanyStatement,
  addToCart,
  getOrCreateCart,
  getStorefrontProduct,
  placeOrder,
  priceCartForTrade,
  advanceAdminOrder,
  requestReturn,
  createProduct,
  createRuntime,
  decideB2bClaim,
  getB2bBuyer,
  getB2bCatalog,
  getB2bOrder,
  getBuyerB2bOrder,
  importPriceList,
  listPriceLists,
  provisionTenant,
  raiseB2bClaim,
  recordB2bPayment,
  replyToSalesOrder,
  reportBankPayment,
  saveB2bSettings,
  saveCompany,
  savePriceList,
  savePriceListItems,
  sendSalesOrder,
  settleB2bOnlinePayment,
  submitPurchaseOrder,
  confirmSalesOrder,
  verifyB2bPayment,
  DEFAULT_PAYMENT_TERMS,
  type Buyer,
  type Runtime,
  type SalesOrderInput,
  type TenantContext,
  deleteCompany,
} from "../src/index.ts";

let env: TestDb;
let rt: Runtime;
let web: Runtime;

interface Store {
  ctx: TenantContext;
  variants: string[];
  buyer: Buyer;
  listId: string;
  companyId: string;
}
let a: Store;
let b: Store;

const ADDRESS = { fullName: "Anand Traders", phone: "9876543210", addressLine1: "12 Market Road", city: "Pune", state: "Maharashtra", pincode: "411001", country: "IN" };

async function makeStore(slug: string): Promise<Store> {
  const t = await provisionTenant(rt, { storeName: slug, slug, owner: { email: `owner@${slug}.test`, name: "A" }, planCode: "growth", source: "platform_admin" });
  const ctx: TenantContext = {
    tenantId: t.tenantId,
    storeStatus: "live",
    actor: { type: "staff", userId: t.ownerId },
    roles: ["store_owner"],
    permissions: ["products.read", "products.write", "customers.read", "customers.write", "orders.read", "orders.write", "orders.refund", "settings.read", "settings.write", "checkout.manage", "inventory.write"],
    requestId: "req-b2b",
  };
  await withTenant(web._db.db, ctx.tenantId, (tx) =>
    tx.update(schema.storeSettings).set({ address: { state: "Maharashtra" } }).where(eq(schema.storeSettings.tenantId, ctx.tenantId)),
  );
  const category = await primaryCategory(web, ctx);
  for (const [i, price] of [100_000, 50_000].entries()) {
    await createProduct(web, ctx, { title: `Item ${i}`, status: "active", primaryCategoryId: category, variants: [{ sku: `${slug}-${i}`, title: "Default Title", price }] });
  }
  const variants = await withTenant(web._db.db, ctx.tenantId, async (tx) => {
    const rows = await tx.select({ id: schema.variants.id }).from(schema.variants).where(eq(schema.variants.tenantId, ctx.tenantId)).orderBy(schema.variants.sku);
    await tx.update(schema.variants).set({ trackInventory: false }).where(eq(schema.variants.tenantId, ctx.tenantId));
    return rows.map((r) => r.id);
  });
  await saveB2bSettings(web, ctx, { enabled: true, paymentTerms: DEFAULT_PAYMENT_TERMS, defaultTermId: "full-advance", allowOnline: true, allowBankTransfer: true, bankDetails: "HDFC 0001", claimWindowDays: 7, validityDays: 7 });
  const lists = await listPriceLists(web, ctx);
  const listId = lists.find((l) => l.name === "Retailer")!.id;
  await savePriceList(web, ctx, { id: listId, name: "Retailer", basePriceListId: null, adjustmentBps: -1000 });
  const company = await saveCompany(web, ctx, { name: "Anand Traders", status: "active", priceListId: listId, termId: null, shippingAddress: ADDRESS, billingAddress: null });
  await addContact(web, ctx, { companyId: company.id, email: `buyer@${slug}.test`, name: "Anand" });
  const customerId = await withTenant(web._db.db, ctx.tenantId, async (tx) => {
    const [c] = await tx.update(schema.customers).set({ emailVerified: true }).where(and(eq(schema.customers.tenantId, ctx.tenantId), eq(schema.customers.email, `buyer@${slug}.test`))).returning({ id: schema.customers.id });
    return c!.id;
  });
  const buyer = (await getB2bBuyer(web, ctx.tenantId, customerId))!;
  return { ctx, variants, buyer, listId, companyId: company.id };
}

beforeAll(async () => {
  env = await startTestDb();
  rt = createRuntime({ service: "platform", databaseUrl: env.as("app_platform"), poolMax: 5 });
  web = createRuntime({ service: "web", databaseUrl: env.as("app_rw"), poolMax: 5 });
  a = await makeStore("b2b-a");
  b = await makeStore("b2b-b");
}, 180_000);

afterAll(async () => {
  await web?.close?.();
  await rt?.close?.();
  await env?.stop?.();
});

/** A purchase order for 2 of the first item (₹900 each on the Retailer list). */
async function po(s: Store, quantity = 2) {
  return submitPurchaseOrder(web, s.ctx.tenantId, s.buyer, { lines: [{ variantId: s.variants[0]!, quantity }] });
}

async function send(s: Store, id: string, over: Partial<SalesOrderInput> = {}) {
  const current = await getB2bOrder(web, s.ctx, { id });
  return sendSalesOrder(web, s.ctx, {
    id,
    lines: current.lines.map((l) => ({ id: l.id, quantity: l.quantity, unitPrice: l.unitPrice })),
    shippingAmount: 10_000,
    packagingAmount: 0,
    otherAmount: 0,
    termName: "60% now, 40% on delivery",
    advancePercent: 60,
    balanceDue: "on_delivery",
    balanceDays: 0,
    allowOnline: true,
    allowBankTransfer: true,
    validDays: 7,
    ...over,
  });
}

async function deliver(s: Store, orderId: string) {
  await advanceAdminOrder(web, s.ctx, { id: orderId, to: "delivered" });
}

const orderOf = (s: Store, orderId: string) =>
  withTenant(web._db.db, s.ctx.tenantId, async (tx) => (await tx.select().from(schema.orders).where(eq(schema.orders.id, orderId)))[0]!);

describe("B2B price lists", () => {
  it("prices a buyer from their list, with slabs, minimums and a list built on another", async () => {
    const [item0, item1] = a.variants;
    await savePriceListItems(web, a.ctx, { id: a.listId, items: [{ variantId: item1!, fixedPrice: 40_000, minQty: 5, step: 5, hidden: false, breaks: [{ minQty: 20, unitPrice: 35_000 }] }] });
    const catalog = await getB2bCatalog(web, a.ctx.tenantId, a.buyer);
    expect(catalog.items.find((i) => i.variantId === item0)!.price).toBe(90_000);
    expect(catalog.items.find((i) => i.variantId === item1)).toMatchObject({ price: 40_000, minQty: 5, step: 5 });

    // A slab on its own keeps the list's 10% below the slab quantity.
    await savePriceListItems(web, a.ctx, { id: a.listId, items: [{ variantId: item0!, fixedPrice: null, minQty: null, step: null, hidden: false, breaks: [{ minQty: 10, unitPrice: 80_000 }] }] });
    const withSlab = (await getB2bCatalog(web, a.ctx.tenantId, a.buyer)).items.find((i) => i.variantId === item0)!;
    expect(withSlab).toMatchObject({ price: 90_000, breaks: [{ minQty: 10, unitPrice: 80_000 }] });
    await savePriceListItems(web, a.ctx, { id: a.listId, items: [{ variantId: item0!, fixedPrice: null, minQty: null, step: null, hidden: false, breaks: [] }] });

    const child = await savePriceList(web, a.ctx, { name: "Retailer VIP", basePriceListId: a.listId, adjustmentBps: -500 });
    await saveCompany(web, a.ctx, { id: a.companyId, name: "Anand Traders", status: "active", priceListId: child.id, termId: null, shippingAddress: ADDRESS, billingAddress: null });
    const vip = (await getB2bBuyer(web, a.ctx.tenantId, a.buyer.customerId))!;
    const vipCatalog = await getB2bCatalog(web, a.ctx.tenantId, vip);
    expect(vipCatalog.items.find((i) => i.variantId === item0)!.price).toBe(85_500);
    expect(vipCatalog.items.find((i) => i.variantId === item1)!.price).toBe(38_000);
    await saveCompany(web, a.ctx, { id: a.companyId, name: "Anand Traders", status: "active", priceListId: a.listId, termId: null, shippingAddress: ADDRESS, billingAddress: null });

    await expect(submitPurchaseOrder(web, a.ctx.tenantId, a.buyer, { lines: [{ variantId: item1!, quantity: 7 }] })).rejects.toThrow(/steps of 5/);
    await expect(submitPurchaseOrder(web, a.ctx.tenantId, a.buyer, { lines: [{ variantId: item1!, quantity: 2 }] })).rejects.toThrow(/minimum is 5/);
    await expect(savePriceList(web, a.ctx, { id: a.listId, name: "Retailer", basePriceListId: child.id, adjustmentBps: 0 })).rejects.toThrow(/loop/);
  });

  it("works a margin off MRP, using the product price when there is no MRP", async () => {
    const s = await makeStore("b2b-mrp");
    await withTenant(web._db.db, s.ctx.tenantId, (tx) => tx.update(schema.variants).set({ compareAtPrice: 120_000n }).where(eq(schema.variants.id, s.variants[0]!)));
    await savePriceList(web, s.ctx, { id: s.listId, name: "Retailer", basePriceListId: null, adjustmentBps: -3000, method: "margin_mrp" });
    const prices = await previewCompanyPrices(web, s.ctx, { id: s.companyId });
    expect(prices.map((p) => p.unitPrice)).toEqual([84_000, 35_000]);
    await expect(savePriceList(web, s.ctx, { id: s.listId, name: "Retailer", basePriceListId: null, adjustmentBps: 500, method: "margin_mrp" })).rejects.toThrow(/margin/);
  });

  it("lists a company's own prices for the order pop-up and lets staff order with charges and another address", async () => {
    const catalog = await getCompanyOrderCatalog(web, a.ctx, { id: a.companyId });
    const first = catalog.products.flatMap((p) => p.variants).find((v) => v.variantId === a.variants[0])!;
    expect(first.price).toBe(90_000);
    const created = await createOrderForCompany(web, a.ctx, { id: a.companyId, lines: [{ variantId: a.variants[0]!, quantity: 3 }], shippingAddress: { ...ADDRESS, city: "Nashik" }, charges: { shippingAmount: 5_000, packagingAmount: 0, otherAmount: 700, otherLabel: "Loading" } });
    const view = await getB2bOrder(web, a.ctx, { id: created.id });
    expect(view.lines[0]).toMatchObject({ quantity: 3 });
    expect(view).toMatchObject({ shippingAmount: 5_000, otherAmount: 700, otherLabel: "Loading" });
    expect(view.shippingAddress["city"]).toBe("Nashik");
    await expect(createOrderForCompany(web, a.ctx, { id: a.companyId, lines: [{ variantId: a.variants[0]!, quantity: 1 }], charges: { shippingAmount: 0, packagingAmount: 0, otherAmount: 1 } })).rejects.toThrow(/other charge/);
    await expect(getCompanyOrderCatalog(web, a.ctx, { id: b.companyId })).rejects.toThrow(/Not Found/);
    await expect(createOrderForCompany(web, a.ctx, { id: b.companyId, lines: [{ variantId: a.variants[0]!, quantity: 1 }] })).rejects.toThrow();
  });

  it("adds scheme goods as a free line and keeps the scheme through an import", async () => {
    const s = await makeStore("b2b-scheme");
    const row = { variantId: s.variants[0]!, fixedPrice: null, minQty: null, step: null, hidden: false, breaks: [] };
    await savePriceListItems(web, s.ctx, { id: s.listId, items: [{ ...row, freeEvery: 10, freeQty: 1 }] });
    await savePriceListItems(web, s.ctx, { id: s.listId, items: [row] });
    const created = await po(s, 25);
    const view = await getB2bOrder(web, s.ctx, { id: created.id });
    expect(view.lines.map((l) => [l.quantity, l.unitPrice])).toEqual([[25, 90_000], [2, 0]]);
    await send(s, created.id, { advancePercent: 0, balanceDue: "after_invoice", balanceDays: 30 });
    const sent = await getB2bOrder(web, s.ctx, { id: created.id });
    await confirmSalesOrder(web, s.ctx.tenantId, s.buyer, { id: created.id, version: sent.version });
    const placed = await getB2bOrder(web, s.ctx, { id: created.id });
    expect(placed.stage).toBe("confirmed");
    expect(placed.claimable.map((c) => c.quantity).sort((x, y) => x - y)).toEqual([2, 25]);
  });

  it("previews an import before writing anything", async () => {
    const rows = [{ sku: "b2b-a-0", fixedPrice: 70_000, minQty: null, step: null, hidden: false, breaks: [] }, { sku: "nope", fixedPrice: 1, minQty: null, step: null, hidden: false, breaks: [] }];
    const preview = await importPriceList(web, a.ctx, { id: a.listId, rows, apply: true });
    expect(preview).toMatchObject({ ready: 1, applied: false });
    expect(preview.errors[0]).toMatchObject({ row: 3 });
    const catalog = await getB2bCatalog(web, a.ctx.tenantId, a.buyer);
    expect(catalog.items.find((i) => i.variantId === a.variants[0])!.price).toBe(90_000);
  });

  it("never gives prices to an unverified contact or another store", async () => {
    await withTenant(web._db.db, a.ctx.tenantId, (tx) => tx.update(schema.customers).set({ emailVerified: false }).where(eq(schema.customers.id, a.buyer.customerId)));
    expect(await getB2bBuyer(web, a.ctx.tenantId, a.buyer.customerId)).toBeNull();
    await withTenant(web._db.db, a.ctx.tenantId, (tx) => tx.update(schema.customers).set({ emailVerified: true }).where(eq(schema.customers.id, a.buyer.customerId)));
    expect(await getB2bBuyer(web, b.ctx.tenantId, a.buyer.customerId)).toBeNull();
    const mine = await po(a);
    await expect(getB2bOrder(web, b.ctx, { id: mine.id })).rejects.toThrow(/Not Found/);
    await expect(getBuyerB2bOrder(web, b.ctx.tenantId, b.buyer, mine.id)).rejects.toThrow(/Not Found/);
    await expect(saveCompany(web, b.ctx, { name: "X", status: "active", priceListId: a.listId, termId: null, shippingAddress: null, billingAddress: null })).rejects.toThrow(/Not Found/);
  });
});

describe("B2B on the normal storefront", () => {
  const reader = (s: Store, tradePriceList?: string): TenantContext => ({ tenantId: s.ctx.tenantId, storeStatus: "live", actor: { type: "system" }, roles: ["store_admin"], permissions: ["products.read"], requestId: "req-shop", tradePriceList });

  it("shows list prices on product pages to the trade buyer only, and hides what the list hides", async () => {
    const [first, second] = await withTenant(web._db.db, a.ctx.tenantId, (tx) =>
      tx.select({ slug: schema.products.slug }).from(schema.products).where(eq(schema.products.tenantId, a.ctx.tenantId)).orderBy(schema.products.title),
    );
    expect((await getStorefrontProduct(web, reader(a), first!.slug))!.variants[0]!.price).toBe(100_000);
    expect((await getStorefrontProduct(web, reader(a, a.listId), first!.slug))!.variants[0]!.price).toBe(90_000);
    await savePriceListItems(web, a.ctx, { id: a.listId, items: [{ variantId: a.variants[1]!, fixedPrice: null, minQty: null, step: null, hidden: true, breaks: [] }] });
    expect(await getStorefrontProduct(web, reader(a, a.listId), second!.slug)).toBeNull();
    expect(await getStorefrontProduct(web, reader(a), second!.slug)).not.toBeNull();
    await savePriceListItems(web, a.ctx, { id: a.listId, items: [{ variantId: a.variants[1]!, fixedPrice: null, minQty: null, step: null, hidden: false, breaks: [] }] });
  });

  it("leaves digital products at retail: same price, same checkout", async () => {
    const [product] = await withTenant(web._db.db, a.ctx.tenantId, (tx) =>
      tx.select({ id: schema.products.id, slug: schema.products.slug }).from(schema.products).where(eq(schema.products.tenantId, a.ctx.tenantId)).orderBy(schema.products.title),
    );
    await withTenant(web._db.db, a.ctx.tenantId, (tx) => tx.update(schema.products).set({ kind: "digital" }).where(eq(schema.products.id, product!.id)));
    try {
      expect((await getStorefrontProduct(web, reader(a, a.listId), product!.slug))!.variants[0]!.price).toBe(100_000);
      const cart = await getOrCreateCart(web, reader(a));
      const filled = await addToCart(web, reader(a), { token: cart.token, variantId: a.variants[0]!, quantity: 1 });
      const priced = await priceCartForTrade(web, a.ctx.tenantId, a.buyer, filled);
      expect(priced.cart.subtotal).toBe(100_000);
      expect(priced.digitalItemIds).toEqual([priced.cart.items[0]!.id]);
      expect(priced.problems).toEqual({});
      // Nothing here goes on a purchase order, so the mini cart keeps its checkout button.
      expect(priced.cart.purchaseOrder).toBe(false);
    } finally {
      await withTenant(web._db.db, a.ctx.tenantId, (tx) => tx.update(schema.products).set({ kind: "physical" }).where(eq(schema.products.id, product!.id)));
    }
  });

  it("re-prices the cart for the buyer and refuses them retail checkout", async () => {
    const cart = await getOrCreateCart(web, reader(a));
    const filled = await addToCart(web, reader(a), { token: cart.token, variantId: a.variants[0]!, quantity: 2 });
    const priced = await priceCartForTrade(web, a.ctx.tenantId, a.buyer, filled);
    expect(filled.subtotal).toBe(200_000);
    expect(priced.cart.subtotal).toBe(180_000);
    expect(priced.cart.purchaseOrder).toBe(true);
    expect(priced.problems).toEqual({});
    await expect(
      placeOrder(web, reader(a), { cartToken: cart.token, customerId: a.buyer.customerId, email: a.buyer.email, phone: "9876543210", shippingAddress: ADDRESS, paymentMethod: "cod" } as unknown as Parameters<typeof placeOrder>[2]),
    ).rejects.toThrow(/purchase order/);
  });
});

describe("B2B product page and listings for a trade buyer", () => {
  const reader = (s: Store, tradePriceList?: string): TenantContext => ({ tenantId: s.ctx.tenantId, storeStatus: "live", actor: { type: "system" }, roles: ["store_admin"], permissions: ["products.read"], requestId: "req-shop", tradePriceList });
  let s: Store;
  let slugs: string[];
  let categorySlug: string;

  beforeAll(async () => {
    s = await makeStore("b2b-listing");
    // Item 0 (public 1,000) is cheapest for the trade buyer; Item 1 (public 500) is cheapest for everyone else.
    await savePriceListItems(web, s.ctx, { id: s.listId, items: [{ variantId: s.variants[0]!, fixedPrice: 40_000, minQty: 6, step: 3, hidden: false, breaks: [{ minQty: 12, unitPrice: 35_000 }] }] });
    await withTenant(web._db.db, s.ctx.tenantId, async (tx) => {
      slugs = (await tx.select({ slug: schema.products.slug }).from(schema.products).where(eq(schema.products.tenantId, s.ctx.tenantId)).orderBy(schema.products.title)).map((r) => r.slug);
      const [category] = await tx.select({ slug: schema.categories.slug }).from(schema.categories)
        .innerJoin(schema.productCategories, and(eq(schema.productCategories.tenantId, schema.categories.tenantId), eq(schema.productCategories.categoryId, schema.categories.id)))
        .where(eq(schema.categories.tenantId, s.ctx.tenantId)).limit(1);
      categorySlug = category!.slug;
      const items = [{ type: "filter", filter: { kind: "price", label: "Price", display: "range" } }];
      await tx.insert(schema.menus).values({ tenantId: s.ctx.tenantId, handle: "trade-filter", title: "Filters", kind: "filter", items })
        .onConflictDoNothing();
    });
  }, 120_000);

  it("gives the buyer their rules and the public price, and a guest neither", async () => {
    const mine = (await getStorefrontProduct(web, reader(s, s.listId), slugs[0]!))!.variants[0]!;
    expect(mine.price).toBe(40_000);
    expect(mine.trade).toEqual({ publicPrice: 100_000, minQty: 6, step: 3, breaks: [{ minQty: 12, unitPrice: 35_000 }], scheme: null });
    const guest = (await getStorefrontProduct(web, reader(s), slugs[0]!))!.variants[0]!;
    expect(guest.price).toBe(100_000);
    expect(guest.trade).toBeUndefined();
  });

  it("sorts and filters by what the buyer pays, on the all-products and category pages", async () => {
    const names = (items: Array<{ title: string }>) => items.map((p) => p.title);
    for (const filterMenuHandle of ["trade-filter", undefined]) {
      const opts = filterMenuHandle ? { filterMenuHandle } : {};
      const category = async (list: string | undefined, sort: "price_asc" | "price_desc") => (await getStorefrontCategory(web, reader(s, list), categorySlug, { ...opts, sort }))!.products.items;
      expect(names(await category(undefined, "price_asc"))).toEqual(["Item 1", "Item 0"]);
      expect(names(await category(s.listId, "price_asc"))).toEqual(["Item 0", "Item 1"]);
      expect(names(await category(s.listId, "price_desc"))).toEqual(["Item 1", "Item 0"]);
    }
    const all = (list: string | undefined, price: string) => getStorefrontAllProducts(web, reader(s, list), { filterMenuHandle: "trade-filter", filters: { price } });
    expect(names((await all(undefined, "0-42000"))!.products.items)).toEqual([]);
    const trade = (await all(s.listId, "0-42000"))!;
    expect(names(trade.products.items)).toEqual(["Item 0"]);
    expect(trade.products.total).toBe(1);
    expect(trade.filterData!.facets[0]!.range).toMatchObject({ min: 40_000, max: 45_000 });
    expect((await all(undefined, "0-42000"))!.filterData!.facets[0]!.range).toMatchObject({ min: 50_000, max: 100_000 });
    expect(names((await all(s.listId, "90000-"))!.products.items)).toEqual([]);
  });
});

describe("B2B receipt of goods", () => {
  it("lets the buyer confirm once everything has left, marks the order delivered and tells the store", async () => {
    const s = await makeStore("b2b-received");
    const send_ = vi.fn(async () => "job");
    const queued = { ...web, _jobs: { send: send_ } as unknown as NonNullable<Runtime["_jobs"]> };
    const created = await po(s);
    await send(s, created.id);
    await expect(confirmGoodsReceived(queued, s.ctx.tenantId, s.buyer, { id: created.id })).rejects.toThrow(/dispatched/);
    await reportBankPayment(web, s.ctx.tenantId, s.buyer, { id: created.id, amount: 114_000, reference: "UTR-RCPT" });
    let view = await getB2bOrder(web, s.ctx, { id: created.id });
    await verifyB2bPayment(web, s.ctx, { paymentId: view.payments[0]!.id, approve: true });
    await expect(confirmGoodsReceived(queued, s.ctx.tenantId, s.buyer, { id: created.id })).rejects.toThrow(/dispatched/);
    await advanceAdminOrder(web, s.ctx, { id: view.orderId!, to: "shipped" });
    expect((await getBuyerB2bOrder(web, s.ctx.tenantId, s.buyer, created.id)).canConfirmReceipt).toBe(true);
    // Another company's buyer cannot confirm it.
    await expect(confirmGoodsReceived(queued, s.ctx.tenantId, a.buyer, { id: created.id })).rejects.toThrow(/Not Found/);

    send_.mockClear();
    await confirmGoodsReceived(queued, s.ctx.tenantId, s.buyer, { id: created.id });
    await confirmGoodsReceived(queued, s.ctx.tenantId, s.buyer, { id: created.id });
    view = await getB2bOrder(web, s.ctx, { id: created.id });
    expect(view.receivedAt).not.toBeNull();
    expect(view.stage).toBe("delivered");
    expect((await orderOf(s, view.orderId!)).status).toBe("delivered");
    // Money is untouched, and the balance is now due.
    expect(view.money).toMatchObject({ verified: 114_000, owed: 76_000, dueNow: 76_000 });
    const alerts = send_.mock.calls.filter((c) => (c as unknown[])[1] && ((c as unknown[])[1] as { eventKey?: string }).eventKey === "store_b2b_reply");
    expect(alerts).toHaveLength(1);
    const audit = await withTenant(web._db.db, s.ctx.tenantId, (tx) => tx.select().from(schema.auditLogs).where(and(eq(schema.auditLogs.tenantId, s.ctx.tenantId), eq(schema.auditLogs.action, "b2b.receipt_confirmed"))));
    expect(audit).toHaveLength(1);
    expect((await getBuyerB2bOrder(web, s.ctx.tenantId, s.buyer, created.id)).canConfirmReceipt).toBe(false);
  });
});

describe("B2B starts at the Growth plan", () => {
  const setPlan = (s: Store, code: string) =>
    rt._db.db.execute(sql`update subscriptions set plan_id = (select id from plans where code = ${code}) where tenant_id = ${s.ctx.tenantId}`);

  it("keeps the data of a lower plan but takes no new trade business", async () => {
    const s = await makeStore("b2b-starter");
    const placed = await po(s);
    await send(s, placed.id, { advancePercent: 0, balanceDue: "after_invoice", balanceDays: 30, termName: "Net 30" });
    await confirmSalesOrder(web, s.ctx.tenantId, s.buyer, { id: placed.id, version: 1 });
    const waiting = await po(s);

    await setPlan(s, "starter");
    expect((await getB2bSettings(web, s.ctx)).planIncluded).toBe(false);
    expect(await getB2bBuyer(web, s.ctx.tenantId, s.buyer.customerId)).toBeNull();
    const refused = [
      () => saveB2bSettings(web, s.ctx, { enabled: true, paymentTerms: DEFAULT_PAYMENT_TERMS, defaultTermId: "full-advance", allowOnline: true, allowBankTransfer: true, bankDetails: "", claimWindowDays: 7, validityDays: 7 }),
      () => savePriceList(web, s.ctx, { name: "New", basePriceListId: null, adjustmentBps: 0 }),
      () => savePriceListItems(web, s.ctx, { id: s.listId, items: [] }),
      () => importPriceList(web, s.ctx, { id: s.listId, rows: [], apply: true }),
      () => saveCompany(web, s.ctx, { name: "New", status: "active", priceListId: null, termId: null, shippingAddress: null, billingAddress: null }),
      () => addContact(web, s.ctx, { companyId: s.companyId, email: "second@b2b-starter.test", name: "B" }),
      () => createOrderForCompany(web, s.ctx, { id: s.companyId, lines: [{ variantId: s.variants[0]!, quantity: 1 }] }),
      () => send(s, waiting.id),
    ];
    for (const act of refused) await expect(act()).rejects.toThrow(/Growth plan/);

    // Data is kept and readable, and an order already placed can still be paid off.
    expect((await listPriceLists(web, s.ctx)).length).toBeGreaterThan(0);
    await recordB2bPayment(web, s.ctx, { id: placed.id, amount: 180_000 + 10_000, method: "cash" });
    expect((await getB2bOrder(web, s.ctx, { id: placed.id })).money.owed).toBe(0);

    await setPlan(s, "pro");
    expect((await getB2bSettings(web, s.ctx)).planIncluded).toBe(true);
    expect(await getB2bBuyer(web, s.ctx.tenantId, s.buyer.customerId)).not.toBeNull();
  });
});

describe("B2B credit and statements", () => {
  const terms = { termName: "Net 30", advancePercent: 0, balanceDue: "after_invoice" as const, balanceDays: 30 };

  it("refuses credit over the limit, and the statement adds up", async () => {
    const s = await makeStore("b2b-credit");
    await saveCompany(web, s.ctx, { id: s.companyId, name: "Anand Traders", status: "active", priceListId: s.listId, termId: null, creditLimit: 100_000, holdWhenOverdue: true, shippingAddress: ADDRESS, billingAddress: null });
    const offer = async () => {
      const created = await po(s);
      await send(s, created.id, { ...terms, shippingAmount: 0, allowOnline: false });
      return { id: created.id, version: (await getB2bOrder(web, s.ctx, { id: created.id })).version, total: (await getB2bOrder(web, s.ctx, { id: created.id })).money.grandTotal };
    };
    const first = await offer();
    await saveCompany(web, s.ctx, { id: s.companyId, name: "Anand Traders", status: "active", priceListId: s.listId, termId: null, creditLimit: first.total, shippingAddress: ADDRESS, billingAddress: null });
    await confirmSalesOrder(web, s.ctx.tenantId, s.buyer, first);
    const second = await offer();
    await expect(confirmSalesOrder(web, s.ctx.tenantId, s.buyer, second)).rejects.toThrow(/credit limit/);
    // Paying in full now needs no credit, so it is still allowed.
    await reportBankPayment(web, s.ctx.tenantId, s.buyer, { id: second.id, amount: second.total, reference: "UTR-CREDIT-1" });
    const account = await getCompanyStatement(web, s.ctx, { id: s.companyId });
    expect(account.outstanding).toBe(first.total + second.total);
    expect(account.entries.at(-1)!.balance).toBe(first.total + second.total);
    expect(account.overdue).toBe(0);
    const [priced] = await previewCompanyPrices(web, s.ctx, { id: s.companyId, q: "Item 0" });
    expect(priced).toMatchObject({ unitPrice: 90_000, source: "adjusted", sourceList: "Retailer" });
    const { pdf } = await salesOrderPdf(web, s.ctx.tenantId, s.buyer, first.id);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");

    const accountant: TenantContext = { ...s.ctx, permissions: [...s.ctx.permissions, "exports.run", "finance.read"] };
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const tally = await exportTallyVouchers(web, accountant, { from: today, to: today });
    expect(tally.xml).toContain("<REPORTNAME>Vouchers</REPORTNAME>");
    await expect(exportTallyVouchers(web, s.ctx, { from: today, to: today })).rejects.toThrow();

    // Nothing has been delivered, so no balance has a due date and nobody is reminded.
    const sent: string[] = [];
    await runB2bReminderSweep(web._db.db, async (m) => sent.push(m.eventRef), s.ctx.tenantId);
    expect(sent).toEqual([]);
    expect([4, 3, 1, 0, -1, -2, -8].map(reminderDue)).toEqual([false, true, false, true, true, false, true]);
  });
});

describe("B2B vouchers and accounting", () => {
  it("numbers an advance, leaves money after the invoice alone, and keeps Tally numbers fixed", async () => {
    const s = await makeStore("b2b-voucher");
    await withTenant(web._db.db, s.ctx.tenantId, (tx) => tx.update(schema.storeSettings).set({ checkout: { tax: { gstin: "27ABCDE1234F1Z5" } } }).where(eq(schema.storeSettings.tenantId, s.ctx.tenantId)));
    const created = await po(s);
    await send(s, created.id);
    const total = (await getB2bOrder(web, s.ctx, { id: created.id })).money.grandTotal;
    await recordB2bPayment(web, s.ctx, { id: created.id, amount: 114_000, method: "bank_transfer" });
    let view = await getB2bOrder(web, s.ctx, { id: created.id });
    const advance = view.payments[0]!;
    expect(advance.voucherNumber).toMatch(/^RV-\d{4}-\d{2}-0001$/);
    expect((await b2bVoucherPdf(web, s.ctx, advance.id)).pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect((await b2bVoucherPdfForBuyer(web, s.ctx.tenantId, s.buyer, advance.id)).number).toBe(advance.voucherNumber);
    await expect(b2bVoucherPdf(web, b.ctx, advance.id)).rejects.toThrow(/Not Found/);
    await expect(b2bVoucherPdfForBuyer(web, b.ctx.tenantId, b.buyer, advance.id)).rejects.toThrow(/Not Found/);

    await deliver(s, view.orderId!);
    await recordB2bPayment(web, s.ctx, { id: created.id, amount: total - 114_000, method: "cash" });
    view = await getB2bOrder(web, s.ctx, { id: created.id });
    expect(view.payments.map((p) => p.voucherNumber)).toEqual([advance.voucherNumber, null]);

    const accountant: TenantContext = { ...s.ctx, permissions: [...s.ctx.permissions, "exports.run", "finance.read"] };
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const numbers = async (from: string) => [...(await exportTallyVouchers(web, accountant, { from, to: today })).xml.matchAll(/<VOUCHERNUMBER>([^<]+)</g)].map((m) => m[1]).sort();
    expect(await numbers(today)).toEqual(await numbers("2026-01-01"));
    expect(await numbers(today)).toContain(`${created.number}-P2`);
  });

  it("stops adjusting GST after 30 November of the next financial year", () => {
    expect(creditNoteDeadline("2025-26").toISOString()).toBe("2026-11-30T18:29:59.000Z");
  });

  it("keeps columns the file does not have, warns before clearing, and reports unreadable cells on their row", async () => {
    const s = await makeStore("b2b-csv");
    const variantId = s.variants[0]!;
    await savePriceListItems(web, s.ctx, { id: s.listId, items: [{ variantId, fixedPrice: 70_000, minQty: 2, step: 2, hidden: false, breaks: [{ minQty: 10, unitPrice: 60_000 }] }] });
    const only = await importPriceList(web, s.ctx, { id: s.listId, rows: [{ sku: "b2b-csv-0", fixedPrice: 65_000 }], apply: true });
    expect(only).toMatchObject({ applied: true, warnings: [] });
    let rule = (await getB2bCatalog(web, s.ctx.tenantId, s.buyer)).items.find((i) => i.variantId === variantId)!;
    expect(rule).toMatchObject({ price: 65_000, minQty: 2, step: 2, breaks: [{ minQty: 10, unitPrice: 60_000 }] });

    const clearing = await importPriceList(web, s.ctx, { id: s.listId, rows: [{ sku: "b2b-csv-0", minQty: null, breaks: [] }], apply: false });
    expect(clearing.warnings[0]!.message).toBe("removes the minimum quantity, the slabs");
    const bad = await importPriceList(web, s.ctx, { id: s.listId, rows: [{ sku: "b2b-csv-0", fixedPrice: null, problem: 'Fixed price "abc" is not a number' }], apply: true });
    expect(bad).toMatchObject({ applied: false, errors: [{ row: 2, message: 'Fixed price "abc" is not a number' }] });
    rule = (await getB2bCatalog(web, s.ctx.tenantId, s.buyer)).items.find((i) => i.variantId === variantId)!;
    expect(rule.price).toBe(65_000);
  });
});

describe("B2B price list quantity override", () => {
  it("lets a buyer order more than the stock held once the item is marked, and reserves nothing", async () => {
    const s = await makeStore("b2b-override");
    const variantId = s.variants[0]!;
    // Tracked, with nothing in stock.
    await withTenant(web._db.db, s.ctx.tenantId, (tx) => tx.update(schema.variants).set({ trackInventory: true }).where(eq(schema.variants.id, variantId)));
    const created = await po(s);
    const sent = await send(s, created.id, { termName: "Full advance", advancePercent: 100, balanceDue: "before_dispatch" });
    await expect(reportBankPayment(web, s.ctx.tenantId, s.buyer, { id: created.id, amount: sent.money.advanceAmount, reference: "UTR-OVR1" })).rejects.toThrow(/out of stock/);

    await savePriceListItems(web, s.ctx, { id: s.listId, items: [{ variantId, fixedPrice: null, minQty: null, step: null, hidden: false, ignoreStock: true, breaks: [] }] });
    const listed = await listPriceListItems(web, s.ctx, { id: s.listId });
    expect(listed.items.find((i) => i.variantId === variantId)?.ignoreStock).toBe(true);
    await reportBankPayment(web, s.ctx.tenantId, s.buyer, { id: created.id, amount: sent.money.advanceAmount, reference: "UTR-OVR2" });
    const view = await getB2bOrder(web, s.ctx, { id: created.id });
    expect(view.orderId).toBeTruthy();
    const reservations = await withTenant(web._db.db, s.ctx.tenantId, (tx) => tx.select().from(schema.inventoryReservations).where(eq(schema.inventoryReservations.orderId, view.orderId!)));
    expect(reservations).toHaveLength(0);

    // A save that leaves the flag out keeps it; clearing it works.
    await savePriceListItems(web, s.ctx, { id: s.listId, items: [{ variantId, fixedPrice: 80_000, minQty: null, step: null, hidden: false, breaks: [] }] });
    expect((await listPriceListItems(web, s.ctx, { id: s.listId })).items.find((i) => i.variantId === variantId)?.ignoreStock).toBe(true);
    await savePriceListItems(web, s.ctx, { id: s.listId, items: [{ variantId, fixedPrice: null, minQty: null, step: null, hidden: false, ignoreStock: false, breaks: [] }] });
    expect((await listPriceListItems(web, s.ctx, { id: s.listId })).items.find((i) => i.variantId === variantId)?.ignoreStock).toBe(false);
  });
});

describe("B2B quantity override in the shop", () => {
  it("shows a buyer an out-of-stock item as available everywhere, and everyone else as before", async () => {
    const s = await makeStore("b2b-override-shop");
    const [variantId, plain] = [s.variants[0]!, s.variants[1]!];
    // Both tracked with nothing in stock; only the first may be ordered in any quantity.
    await withTenant(web._db.db, s.ctx.tenantId, (tx) => tx.update(schema.variants).set({ trackInventory: true }).where(eq(schema.variants.tenantId, s.ctx.tenantId)));
    await savePriceListItems(web, s.ctx, { id: s.listId, items: [{ variantId, fixedPrice: null, minQty: null, step: null, hidden: false, ignoreStock: true, breaks: [] }] });
    const slugOf = async (id: string) =>
      (await withTenant(web._db.db, s.ctx.tenantId, (tx) =>
        tx.select({ slug: schema.products.slug }).from(schema.variants).innerJoin(schema.products, eq(schema.products.id, schema.variants.productId)).where(eq(schema.variants.id, id))))[0]!.slug;
    const reader = (tradePriceList?: string): TenantContext => ({ tenantId: s.ctx.tenantId, storeStatus: "live", actor: { type: "system" }, roles: ["store_admin"], permissions: ["products.read"], requestId: "req-shop", tradePriceList });

    const mine = (await getStorefrontProduct(web, reader(s.listId), await slugOf(variantId)))!.variants[0]!;
    expect(mine.stockStatus).toBe("in_stock");
    expect(mine.availableQuantity).toBeUndefined();
    expect((await getStorefrontProduct(web, reader(), await slugOf(variantId)))!.variants[0]!.stockStatus).toBe("out_of_stock");
    expect((await getStorefrontProduct(web, reader(s.listId), await slugOf(plain)))!.variants[0]!.stockStatus).toBe("out_of_stock");

    // Cards can be added from, and the "in stock" filter keeps it.
    const cards = async (list?: string, inStockOnly?: boolean) => (await getStorefrontAllProducts(web, reader(list), inStockOnly ? { inStockOnly } : {}))!.products.items;
    const buyable = (await cards(s.listId)).filter((p) => p.quickAdd?.inStock).map((p) => p.title);
    expect(buyable).toEqual(["Item 0"]);
    expect((await cards()).filter((p) => p.quickAdd?.inStock)).toEqual([]);
    expect((await cards(s.listId, true)).map((p) => p.title)).toEqual(["Item 0"]);
    expect(await cards(undefined, true)).toEqual([]);
  });
});

describe("B2B minimum order value", () => {
  it("blocks a purchase order below the list's minimum for buyers and staff, but lets it be saved as a draft", async () => {
    const lines = [{ variantId: b.variants[0]!, quantity: 2 }]; // 2 × ₹900
    const list = { id: b.listId, name: "Retailer", basePriceListId: null, adjustmentBps: -1000 };
    await savePriceList(web, b.ctx, { ...list, minOrderValue: 200_000 });
    await expect(submitPurchaseOrder(web, b.ctx.tenantId, b.buyer, { lines })).rejects.toThrow(/minimum order value/i);
    await expect(createOrderForCompany(web, b.ctx, { id: b.companyId, lines })).rejects.toThrow(/minimum order value/i);
    expect(await saveB2bDraft(web, b.ctx.tenantId, b.buyer, { lines })).toMatchObject({ number: "Draft" });
    expect((await getCompanyOrderCatalog(web, b.ctx, { id: b.companyId })).minOrderValue).toBe(200_000);
    // Saving the list rule without the field keeps the minimum.
    await savePriceList(web, b.ctx, list);
    await expect(submitPurchaseOrder(web, b.ctx.tenantId, b.buyer, { lines })).rejects.toThrow(/minimum order value/i);
    await submitPurchaseOrder(web, b.ctx.tenantId, b.buyer, { lines: [{ variantId: b.variants[0]!, quantity: 3 }] });
    await savePriceList(web, b.ctx, { ...list, minOrderValue: null });
    await submitPurchaseOrder(web, b.ctx.tenantId, b.buyer, { lines });
  });
});

describe("B2B charges on the placed order", () => {
  it("keeps packaging and the other charge as their own lines inside shipping, and marks the order online", async () => {
    const created = await po(a);
    const sent = await send(a, created.id, { packagingAmount: 10_000, otherAmount: 5_000, otherLabel: "Handling", termName: "Full advance", advancePercent: 100, balanceDue: "before_dispatch" });
    await reportBankPayment(web, a.ctx.tenantId, a.buyer, { id: created.id, amount: sent.money.advanceAmount, reference: "UTR-CHG1" });
    const view = await getB2bOrder(web, a.ctx, { id: created.id });
    const row = await orderOf(a, view.orderId!);
    expect(row).toMatchObject({ source: "b2b", extraCharges: [{ label: "Packaging", amount: 10_000 }, { label: "Handling", amount: 5_000 }] });
    // Shipping 10 000 + packaging 10 000 + handling 5 000 stay in one shipping total, so tax and the books are unchanged.
    expect(Number(row.shippingTotal)).toBe(25_000);
    const detail = await getAdminOrderDetail(web, a.ctx, { id: view.orderId! });
    expect(detail.order.channel).toBe("online");
    expect(detail.order.extraCharges).toHaveLength(2);
    const list = await listAdminOrders(web, a.ctx, { channel: "online" });
    expect(list.items.find((o) => o.id === view.orderId)).toMatchObject({ isB2b: true, channel: "online" });
    expect((await listAdminOrders(web, a.ctx, { orderType: "b2b" })).items.map((o) => o.id)).toContain(view.orderId);
    expect((await listAdminOrders(web, a.ctx, { orderType: "retail" })).items.map((o) => o.id)).not.toContain(view.orderId);
  });
});

describe("B2B with an old phone number on file", () => {
  it("still places the paid order: only a number typed now is checked", async () => {
    const who = and(eq(schema.customers.tenantId, a.ctx.tenantId), eq(schema.customers.id, a.buyer.customerId));
    const [before] = await withTenant(web._db.db, a.ctx.tenantId, (tx) => tx.select({ phone: schema.customers.phone }).from(schema.customers).where(who));
    await withTenant(web._db.db, a.ctx.tenantId, (tx) => tx.update(schema.customers).set({ phone: "12345" }).where(who));
    const created = await po(a);
    const sent = await send(a, created.id);
    await reportBankPayment(web, a.ctx.tenantId, a.buyer, { id: created.id, amount: sent.money.advanceAmount, reference: "UTR-OLDPHONE" });
    expect((await getB2bOrder(web, a.ctx, { id: created.id })).stage).toBe("confirmed");
    await withTenant(web._db.db, a.ctx.tenantId, (tx) => tx.update(schema.customers).set({ phone: before?.phone ?? null }).where(who));
  });
});

describe("B2B order journeys", () => {
  it("60/40 with a damage claim: advance by bank, dispatch only after checking, credit note, closed", async () => {
    const created = await po(a);
    const sent = await send(a, created.id);
    expect(sent.grandTotal).toBe(190_000);
    expect(sent.money.advanceAmount).toBe(114_000);

    await expect(reportBankPayment(web, a.ctx.tenantId, a.buyer, { id: created.id, amount: 100_000, reference: "UTR-LOW1" })).rejects.toThrow(/advance/);
    await reportBankPayment(web, a.ctx.tenantId, a.buyer, { id: created.id, amount: 114_000, reference: "UTR-0001" });
    let view = await getB2bOrder(web, a.ctx, { id: created.id });
    expect(view.stage).toBe("confirmed");
    const orderId = view.orderId!;
    expect(await orderOf(a, orderId)).toMatchObject({ status: "confirmed", paymentStatus: "pending", grandTotal: 190_000, source: "b2b" });

    // Unverified money does not release the goods.
    await expect(deliver(a, orderId)).rejects.toThrow(/cannot be dispatched/);
    await verifyB2bPayment(web, a.ctx, { paymentId: view.payments[0]!.id, approve: true });
    expect((await orderOf(a, orderId)).paymentStatus).toBe("partially_paid");
    await deliver(a, orderId);
    // The tax invoice is issued as the goods leave, once.
    const issued = await withTenant(web._db.db, a.ctx.tenantId, (tx) => tx.select().from(schema.invoices).where(and(eq(schema.invoices.orderId, orderId), eq(schema.invoices.type, "invoice"))));
    expect(issued).toHaveLength(1);

    view = await getB2bOrder(web, a.ctx, { id: created.id });
    expect(view.stage).toBe("delivered");
    // The buyer cannot also run an ordinary return on the same goods.
    await expect(
      requestReturn(web, { ...a.ctx, actor: { type: "customer", customerId: a.buyer.customerId }, roles: [], permissions: [] }, { orderId, reason: "Damaged", items: [{ orderItemId: view.claimable[0]!.orderItemId, quantity: 1 }] }),
    ).rejects.toThrow(/trade order/);
    expect(view.money.dueNow).toBe(76_000);
    const item = view.claimable[0]!;
    // Photos uploaded for this order: two, because one and several are read differently by a naive query.
    const photoIds = [crypto.randomUUID(), crypto.randomUUID()];
    await withTenant(web._db.db, a.ctx.tenantId, (tx) =>
      tx.insert(schema.media).values(photoIds.map((id) => ({ id, tenantId: a.ctx.tenantId, storageKey: `tenants/${a.ctx.tenantId}/returns/${orderId}/${id}.png`, mime: "image/png", bytes: 10, folder: "returns" }))),
    );
    await raiseB2bClaim(web, a.ctx.tenantId, a.buyer, { id: created.id, type: "damaged", note: "One box crushed", lines: [{ orderItemId: item.orderItemId, quantity: 1, amount: 5_000 }], photos: photoIds });
    // Signing a link needs a private bucket and keys; nothing is sent anywhere.
    for (const [k, v] of Object.entries({ R2_PRIVATE_BUCKET_NAME: "private-test", R2_ACCOUNT_ID: "acct", R2_ACCESS_KEY_ID: "key", R2_SECRET_ACCESS_KEY: "secret" })) vi.stubEnv(k, v);
    expect((await getB2bOrder(web, a.ctx, { id: created.id })).claims[0]!.photos).toHaveLength(2);
    vi.unstubAllEnvs();
    await expect(raiseB2bClaim(web, a.ctx.tenantId, a.buyer, { id: created.id, type: "damaged", note: "again", lines: [{ orderItemId: item.orderItemId, quantity: 1, amount: 5_000 }] })).rejects.toThrow(/already/);

    const buyerView = await getBuyerB2bOrder(web, a.ctx.tenantId, a.buyer, created.id);
    expect(buyerView.money.dueNow).toBe(71_000);
    await reportBankPayment(web, a.ctx.tenantId, a.buyer, { id: created.id, amount: 71_000, reference: "UTR-0002" });
    view = await getB2bOrder(web, a.ctx, { id: created.id });
    await verifyB2bPayment(web, a.ctx, { paymentId: view.payments.find((p) => p.reference === "UTR-0002")!.id, approve: true });
    await decideB2bClaim(web, a.ctx, { claimId: view.claims[0]!.id, decision: "accepted" });

    view = await getB2bOrder(web, a.ctx, { id: created.id });
    expect(view.money).toMatchObject({ payable: 185_000, verified: 185_000, owed: 0, refundDue: 0 });
    expect(view.stage).toBe("closed");
    expect((await orderOf(a, orderId)).paymentStatus).toBe("paid");
    const notes = await withTenant(web._db.db, a.ctx.tenantId, (tx) => tx.select().from(schema.invoices).where(and(eq(schema.invoices.orderId, orderId), eq(schema.invoices.type, "credit_note"))));
    expect(notes).toHaveLength(1);
    expect((notes[0]!.totals as { grandTotal: number }).grandTotal).toBe(-5_000);
    type Line = { orderItemId: string; taxableAmount: number; lineTotal: number };
    const invoiced = (issued[0]!.totals as unknown as { lines: Line[] }).lines.find((l) => l.orderItemId === item.orderItemId)!;
    const noteTotals = notes[0]!.totals as unknown as { taxableAmount: number; totalTax: number };
    expect(noteTotals.taxableAmount).toBe(-Math.round((5_000 * invoiced.taxableAmount) / invoiced.lineTotal));
    expect(noteTotals.totalTax).toBeLessThan(0);
    await expect(decideB2bClaim(web, a.ctx, { claimId: view.claims[0]!.id, decision: "accepted" })).rejects.toThrow(/already/);
  });

  it("partly accepted and rejected claims leave the right amount owed; a rejected transfer blocks dispatch", async () => {
    const created = await po(a);
    await send(a, created.id);
    await reportBankPayment(web, a.ctx.tenantId, a.buyer, { id: created.id, amount: 114_000, reference: "UTR-FAKE" });
    let view = await getB2bOrder(web, a.ctx, { id: created.id });
    await verifyB2bPayment(web, a.ctx, { paymentId: view.payments[0]!.id, approve: false, reason: "Not in our account" });
    await expect(deliver(a, view.orderId!)).rejects.toThrow(/cannot be dispatched/);
    await recordB2bPayment(web, a.ctx, { id: created.id, amount: 114_000, method: "cash" });
    await deliver(a, view.orderId!);

    view = await getB2bOrder(web, a.ctx, { id: created.id });
    const item = view.claimable[0]!;
    await raiseB2bClaim(web, a.ctx.tenantId, a.buyer, { id: created.id, type: "short", note: "Short", lines: [{ orderItemId: item.orderItemId, quantity: 1, amount: 5_000 }] });
    view = await getB2bOrder(web, a.ctx, { id: created.id });
    await decideB2bClaim(web, a.ctx, { claimId: view.claims[0]!.id, decision: "partly_accepted", acceptedAmount: 2_000, note: "One unit only" });
    view = await getB2bOrder(web, a.ctx, { id: created.id });
    expect(view.money).toMatchObject({ owed: 74_000, dueNow: 74_000 });
    // Paying less than is due needs a reason.
    await expect(reportBankPayment(web, a.ctx.tenantId, a.buyer, { id: created.id, amount: 1_000, reference: "UTR-PART" })).rejects.toThrow(/reason/);
    await reportBankPayment(web, a.ctx.tenantId, a.buyer, { id: created.id, amount: 1_000, reference: "UTR-PART", shortReason: "paying_rest_later", shortNote: "Friday" });
    await expect(reportBankPayment(web, a.ctx.tenantId, a.buyer, { id: created.id, amount: 100_000, reference: "UTR-OVER" })).rejects.toThrow(/left to pay/);
    await expect(reportBankPayment(web, a.ctx.tenantId, a.buyer, { id: created.id, amount: 1_000, reference: "utr-part", shortReason: "other", shortNote: "x" })).rejects.toThrow(/already been used/);
  });

  it("full online advance: one payment records once, only for the asked amount", async () => {
    const created = await po(a);
    await send(a, created.id, { advancePercent: 100, termName: "Full advance" });
    const providerOrderId = `order_test_${created.id}`;
    await withTenant(web._db.db, a.ctx.tenantId, (tx) =>
      tx.insert(schema.b2bPayments).values({ tenantId: a.ctx.tenantId, b2bOrderId: created.id, amount: 190_000, method: "online", status: "started", providerOrderId, submittedBy: "buyer" }),
    );
    expect(await settleB2bOnlinePayment(web._db.db, a.ctx.tenantId, { providerOrderId, providerPaymentId: "pay_1", amount: 100, source: "webhook" })).toBe("ignored");
    expect(await settleB2bOnlinePayment(web._db.db, a.ctx.tenantId, { providerOrderId, providerPaymentId: "pay_1", amount: 190_000, currency: "INR", source: "webhook" })).toBe("paid");
    expect(await settleB2bOnlinePayment(web._db.db, a.ctx.tenantId, { providerOrderId, providerPaymentId: "pay_1", amount: 190_000, source: "browser" })).toBe("already_paid");
    const view = await getB2bOrder(web, a.ctx, { id: created.id });
    expect(view.money).toMatchObject({ verified: 190_000, owed: 0 });
    expect((await orderOf(a, view.orderId!)).paymentStatus).toBe("paid");
  });

  it("Net 30 and change requests: nothing to pay up front, only the newest version counts", async () => {
    const created = await po(a);
    await send(a, created.id, { advancePercent: 0, balanceDue: "after_invoice", balanceDays: 30, termName: "Net 30" });
    await replyToSalesOrder(web, a.ctx.tenantId, a.buyer, { id: created.id, reply: "change", note: "Less freight please" });
    await expect(confirmSalesOrder(web, a.ctx.tenantId, a.buyer, { id: created.id, version: 1 })).rejects.toThrow(/changed/);
    const resent = await send(a, created.id, { advancePercent: 0, balanceDue: "after_invoice", balanceDays: 30, shippingAmount: 0, termName: "Net 30" });
    expect(resent.grandTotal).toBe(180_000);
    await expect(confirmSalesOrder(web, a.ctx.tenantId, a.buyer, { id: created.id, version: 1 })).rejects.toThrow(/changed/);
    await confirmSalesOrder(web, a.ctx.tenantId, a.buyer, { id: created.id, version: 2 });
    const view = await getB2bOrder(web, a.ctx, { id: created.id });
    expect(view.stage).toBe("confirmed");
    await deliver(a, view.orderId!);
    await expect(send(a, created.id)).rejects.toThrow(/no longer/);
  });

  it("refuses to change prices without a reason and to send a paid sales order again", async () => {
    const created = await po(a);
    const current = await getB2bOrder(web, a.ctx, { id: created.id });
    await expect(send(a, created.id, { lines: [{ id: current.lines[0]!.id, quantity: 2, unitPrice: 80_000 }] })).rejects.toThrow(/reason/);
    await expect(send(a, created.id, { lines: [{ id: current.lines[0]!.id, quantity: 0, unitPrice: 90_000 }] })).rejects.toThrow(/at least one item/);
    const sent = await send(a, created.id, { lines: [{ id: current.lines[0]!.id, quantity: 2, unitPrice: 80_000, priceReason: "Festival" }] });
    expect(sent.grandTotal).toBe(170_000);
  });
});

describe("B2B drafts, conversation, ids and housekeeping", () => {
  const perms = (s: Store, ...extra: string[]): TenantContext => ({ ...s.ctx, permissions: [...s.ctx.permissions, ...extra] as TenantContext["permissions"] });

  it("keeps a draft to the buyer until it is sent", async () => {
    const s = await makeStore("b2b-draft");
    const other = await makeStore("b2b-draft-other");
    const draft = await saveB2bDraft(web, s.ctx.tenantId, s.buyer, { lines: [{ variantId: s.variants[0]!, quantity: 2 }], note: "later" });
    expect(draft.number).toBe("Draft");
    expect((await listB2bOrders(web, s.ctx)).items).toHaveLength(0);
    await expect(getB2bOrder(web, s.ctx, { id: draft.id })).rejects.toThrow(/Not Found/);
    await expect(postB2bMessage(web, s.ctx, { id: draft.id, body: "hi" })).rejects.toThrow(/Not Found/);
    await expect(getB2bDraft(web, other.ctx.tenantId, other.buyer, draft.id)).rejects.toThrow(/Not Found/);
    await expect(deleteB2bDraft(web, other.ctx.tenantId, other.buyer, { id: draft.id })).rejects.toThrow(/Not Found/);
    expect((await getB2bDraft(web, s.ctx.tenantId, s.buyer, draft.id)).items[0]).toMatchObject({ quantity: 2 });

    const sent = await submitPurchaseOrder(web, s.ctx.tenantId, s.buyer, { id: draft.id, lines: [{ variantId: s.variants[0]!, quantity: 4 }], note: "now" });
    expect(sent).toMatchObject({ id: draft.id, number: "B2B-0001" });
    const view = await getB2bOrder(web, s.ctx, { id: draft.id });
    expect(view.lines.map((l) => l.quantity)).toEqual([4]);
    expect(view.messages.map((m) => m.body)).toEqual(["now"]);
    await expect(deleteB2bDraft(web, s.ctx.tenantId, s.buyer, { id: draft.id })).rejects.toThrow(/Not Found/);
  });

  it("keeps every message from both sides and never shows one store's thread to another", async () => {
    const s = await makeStore("b2b-thread");
    const created = await po(s);
    await send(s, created.id, { merchantNote: "Ready in a week" });
    await replyToSalesOrder(web, s.ctx.tenantId, s.buyer, { id: created.id, reply: "change", note: "Make it 12" });
    await postB2bMessage(web, s.ctx, { id: created.id, body: "12 is fine" });
    await postBuyerB2bMessage(web, s.ctx.tenantId, s.buyer, { id: created.id, body: "Thank you" });
    await send(s, created.id);
    const view = await getBuyerB2bOrder(web, s.ctx.tenantId, s.buyer, created.id);
    expect(view.messages.map((m) => [m.author, m.body])).toEqual([["merchant", "Ready in a week"], ["buyer", "Make it 12"], ["merchant", "12 is fine"], ["buyer", "Thank you"]]);
    await expect(postB2bMessage(web, a.ctx, { id: created.id, body: "x" })).rejects.toThrow(/Not Found/);
    await expect(postBuyerB2bMessage(web, a.ctx.tenantId, a.buyer, { id: created.id, body: "x" })).rejects.toThrow(/Not Found/);
    await expect(postB2bMessage(web, s.ctx, { id: created.id, body: "   " })).rejects.toThrow(/message/);
  });

  it("gives companies, price lists and statement lines ids that stay", async () => {
    const s = await makeStore("b2b-ids");
    expect((await listCompanies(web, s.ctx)).items.map((c) => c.code)).toEqual(["BCCID-0001"]);
    expect((await listPriceLists(web, s.ctx)).map((l) => l.code)).toEqual(["BCPL-0001", "BCPL-0002", "BCPL-0003"]);
    const second = await saveCompany(web, s.ctx, { name: "Second", status: "active", priceListId: null, termId: null, shippingAddress: null, billingAddress: null });
    expect((await getCompany(web, s.ctx, { id: second.id })).code).toBe("BCCID-0002");
    await deleteCompany(web, s.ctx, { id: second.id });
    const third = await saveCompany(web, s.ctx, { name: "Third", status: "active", priceListId: null, termId: null, shippingAddress: null, billingAddress: null });
    expect((await getCompany(web, s.ctx, { id: third.id })).code).toBe("BCCID-0003");

    const created = await po(s);
    await send(s, created.id);
    await reportBankPayment(web, s.ctx.tenantId, s.buyer, { id: created.id, amount: 114_000, reference: "UTR-ID-1" });
    const view = await getB2bOrder(web, s.ctx, { id: created.id });
    await verifyB2bPayment(web, s.ctx, { paymentId: view.payments[0]!.id, approve: true });
    const first = await getCompanyStatement(web, s.ctx, { id: s.companyId });
    expect(first.entries.map((e) => [e.kind, e.entryNo])).toEqual([["order", "BCTX-000001"], ["payment", "BCTX-000002"]]);
    expect(first.entries[1]!.transactionId).toBe("UTR-ID-1");
    const again = await getCompanyStatement(web, s.ctx, { id: s.companyId });
    expect(again.entries.map((e) => e.entryNo)).toEqual(first.entries.map((e) => e.entryNo));
  });

  it("cancels, archives and deletes only in that order", async () => {
    const s = await makeStore("b2b-manage");
    const ctx = perms(s, "orders.cancel", "orders.delete");
    const created = await po(s);
    const open = await archiveB2bOrders(web, ctx, { ids: [created.id], archived: true });
    expect(open).toMatchObject({ successCount: 0, skippedCount: 1 });
    expect((await deleteB2bOrders(web, ctx, { ids: [created.id] })).results[0]!.reason).toMatch(/Archive it/);
    await expect(deleteB2bOrders(web, s.ctx, { ids: [created.id] })).rejects.toThrow(/orders.delete|permission/i);
    // Another store's staff cannot touch it.
    expect((await cancelB2bOrders(web, perms(a, "orders.cancel"), { ids: [created.id], reason: "x" })).successCount).toBe(0);

    expect((await cancelB2bOrders(web, ctx, { ids: [created.id], reason: "Discontinued" })).successCount).toBe(1);
    expect((await getB2bOrder(web, ctx, { id: created.id })).stage).toBe("cancelled");
    expect((await archiveB2bOrders(web, ctx, { ids: [created.id], archived: true })).successCount).toBe(1);
    expect((await listB2bOrders(web, ctx)).items).toHaveLength(0);
    expect((await listB2bOrders(web, ctx, { tab: "archived" })).items).toHaveLength(1);
    // The buyer sees no difference.
    expect((await listBuyerB2bOrders(web, s.ctx.tenantId, s.buyer, { placed: false })).items.map((o) => o.stage)).toEqual(["cancelled"]);
    expect((await listBuyerB2bOrders(web, s.ctx.tenantId, s.buyer, { placed: true })).total).toBe(0);
    expect((await deleteB2bOrders(web, ctx, { ids: [created.id] })).successCount).toBe(1);
    expect((await listB2bOrders(web, ctx, { tab: "archived" })).items).toHaveLength(0);
    // The number is not issued again.
    expect((await po(s)).number).toBe("B2B-0002");
  });

  it("cancels a placed order with its stock and money, and deletes it with its ordinary order", async () => {
    const s = await makeStore("b2b-placed");
    const ctx = perms(s, "orders.cancel", "orders.delete");
    const created = await po(s);
    await send(s, created.id);
    await reportBankPayment(web, s.ctx.tenantId, s.buyer, { id: created.id, amount: 114_000, reference: "UTR-PLACED" });
    expect((await cancelB2bOrders(web, ctx, { ids: [created.id], reason: "x" })).results[0]!.reason).toMatch(/waiting for your check/);
    const view = await getB2bOrder(web, ctx, { id: created.id });
    await verifyB2bPayment(web, ctx, { paymentId: view.payments[0]!.id, approve: true });
    expect((await cancelB2bOrders(web, ctx, { ids: [created.id], reason: "No longer made" })).successCount).toBe(1);
    const cancelled = await getB2bOrder(web, ctx, { id: created.id });
    expect(cancelled.stage).toBe("cancelled");
    expect(cancelled.money.refundDue).toBe(114_000);
    expect((await archiveB2bOrders(web, ctx, { ids: [created.id], archived: true })).results[0]!.reason).toMatch(/due back/);
    await recordB2bPayment(web, perms(s, "orders.refund"), { id: created.id, amount: 114_000, method: "refund" });
    expect((await archiveB2bOrders(web, ctx, { ids: [created.id], archived: true })).successCount).toBe(1);
    expect((await deleteB2bOrders(web, ctx, { ids: [created.id] })).successCount).toBe(1);
    const left = await withTenant(web._db.db, s.ctx.tenantId, (tx) => tx.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.tenantId, s.ctx.tenantId)));
    expect(left).toHaveLength(0);
  });

  it("filters by date and keeps a product's variants on one page of a price list", async () => {
    const s = await makeStore("b2b-pages");
    await po(s);
    expect((await listB2bOrders(web, s.ctx, { from: new Date(Date.now() + 86_400_000).toISOString() })).total).toBe(0);
    expect((await listB2bOrders(web, s.ctx, { to: new Date(Date.now() + 86_400_000).toISOString() })).total).toBe(1);
    const page = await listPriceListItems(web, s.ctx, { id: s.listId, pageSize: 1 });
    expect(page.total).toBe(2);
    expect(new Set(page.items.map((i) => i.productId)).size).toBe(1);
  });
});

describe("B2B buyers: existing customers and the B2B tag", () => {
  it("links a customer who already has an account, without touching their password, and tags them", async () => {
    const s = await makeStore("b2b-existing");
    const email = "existing-shopper@b2b-existing.test";
    const [customer] = await withTenant(web._db.db, s.ctx.tenantId, (tx) =>
      tx.insert(schema.customers).values({ tenantId: s.ctx.tenantId, email, name: "Existing Shopper", passwordHash: "hash-stays", emailVerified: true }).returning({ id: schema.customers.id }),
    );
    // Shows as a plain customer first.
    const before = await listAdminCustomers(web, s.ctx, { search: email });
    expect(before.items[0]?.b2bCompany).toBeNull();

    await addContact(web, s.ctx, { companyId: s.companyId, email: email.toUpperCase(), name: "Someone Else" });
    const after = await listAdminCustomers(web, s.ctx, { search: email });
    expect(after.items).toHaveLength(1);
    expect(after.items[0]?.b2bCompany).toEqual({ id: s.companyId, name: "Anand Traders" });
    expect((await getAdminCustomerDetail(web, s.ctx, { id: customer!.id })).customer.b2bCompany?.name).toBe("Anand Traders");

    const [row] = await withTenant(web._db.db, s.ctx.tenantId, (tx) => tx.select({ hash: schema.customers.passwordHash, name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.id, customer!.id)));
    expect(row).toEqual({ hash: "hash-stays", name: "Existing Shopper" });
    // A verified account with a password gets B2B at once: no password step.
    expect(await getB2bBuyer(web, s.ctx.tenantId, customer!.id)).not.toBeNull();
    expect((await getCompany(web, s.ctx, { id: s.companyId })).contacts.find((c) => c.email === email)?.verified).toBe(true);
  });

  it("tells the merchant what is switched off, because a buyer sees nothing of B2B until it is on", async () => {
    const s = await makeStore("b2b-switch");
    expect((await getCompany(web, s.ctx, { id: s.companyId })).access).toEqual({ enabled: true, planIncluded: true });
    await saveB2bSettings(web, s.ctx, { enabled: false, paymentTerms: DEFAULT_PAYMENT_TERMS, defaultTermId: "full-advance", allowOnline: true, allowBankTransfer: true, bankDetails: "", claimWindowDays: 7, validityDays: 7 });
    expect((await getCompany(web, s.ctx, { id: s.companyId })).access.enabled).toBe(false);
    expect(await getB2bBuyer(web, s.ctx.tenantId, s.buyer.customerId)).toBeNull();
  });
});
