import { eq, and } from "drizzle-orm";
import {
  invoices,
  orderEvents,
  orders,
  orderItems,
  storeSettings,
  taxRegistrations,
  withTenant,
  type Db,
} from "@bs/db";
import type { Runtime } from "../runtime.ts";
import type { TenantContext } from "../context.ts";
import { allocateSequenceNumber } from "./sequences.ts";
import { readStoreConfig } from "../admin/store-config.ts";

/**
 * Returns Indian Financial Year string (e.g. 2026-27).
 * Financial year begins on April 1 and ends on March 31.
 */
export function getIndianFinancialYear(date: Date = new Date()): string {
  const month = date.getMonth(); // 0 = Jan, 3 = April
  const year = date.getFullYear();
  if (month >= 3) {
    const nextYearShort = String((year + 1) % 100).padStart(2, "0");
    return `${year}-${nextYearShort}`;
  } else {
    const currentYearShort = String(year % 100).padStart(2, "0");
    return `${year - 1}-${currentYearShort}`;
  }
}

export interface TaxLineCalculation {
  orderItemId: string;
  /** null when the variant was deleted after the order (the line keeps its own SKU and title). */
  variantId: string | null;
  sku?: string | null | undefined;
  productTitle: string;
  hsn?: string | null | undefined;
  quantity: number;
  unitPrice: number; // in paise
  discountAmount: number; // in paise
  taxableAmount: number; // in paise = (unitPrice * quantity) - discountAmount
  taxRateBps: number; // basis points, e.g. 1800 = 18%
  isInterState: boolean;
  cgst: number; // in paise
  sgst: number; // in paise
  igst: number; // in paise
  totalTax: number; // in paise
  lineTotal: number; // in paise = taxableAmount + totalTax
}

export interface InvoiceTotals {
  subtotal: number;
  discountTotal: number;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
  shippingTaxable: number;
  shippingCgst: number;
  shippingSgst: number;
  shippingIgst: number;
  shippingTotal: number;
  /** Packaging, handling or other named charges inside shippingTotal, printed as their own rows (never on credit notes). */
  extraCharges?: Array<{ label: string; amount: number }> | undefined;
  grandTotal: number;
  isInterState: boolean;
  /** Set on invoices taxed by a market's own rows (not GST): one row per tax name. Their cgst/sgst/igst are 0. */
  taxLines?: Array<{ name: string; rateBps: number; amount: number }> | undefined;
  /** Market tax: the combined rate on shipping, when the order says which rows taxed it. */
  shippingRateBps?: number | undefined;
  /** The seller's tax registration numbers for the destination, as they were when invoiced (ADR-056). */
  /** Set when the seller could not collect GST on this order (ADR-057): it is not a tax invoice. */
  gstStatus?: "unregistered" | "composition";
  registrations?: string[] | undefined;
}

import { isFeatureEnabled } from "../features.ts";
import { normalizeState } from "./tax-engine.ts";
import { resolveTaxClass } from "../admin/tax-settings.ts";
import { orderInvoiceTax } from "./invoice-tax.ts";
import { isGstExempt, toGstStatus } from "./gst-status.ts";
import { roundHalfUp } from "../markets/rules.ts";
import { toCountryCode } from "./shipping-rules.ts";

export interface GenerateInvoiceInput {
  orderId: string;
  type?: "invoice" | "credit_note" | undefined;
  sellerGstin?: string | undefined;
  sellerState?: string | undefined; // default store state
  buyerGstin?: string | undefined;
  placeOfSupplyState?: string | undefined;
  pricesIncludeTax?: boolean | undefined;
  returnId?: string | undefined;
  parentInvoiceId?: string | undefined;
  creditLines?: Array<{ orderItemId: string; quantity: number }> | undefined;
}

export interface GenerateInvoiceResult {
  invoiceId: string;
  number: string;
  fy: string;
  type: string;
  issuedAt: Date;
  totals: InvoiceTotals;
  lineItems: TaxLineCalculation[];
  /** True when the order already had its invoice and that one was returned instead of issuing another. */
  alreadyIssued?: boolean;
}

export { normalizeState } from "./tax-engine.ts";

/**
 * Calculates GST line item amounts according strictly to PLAN §15 V1 rules:
 * - Tax-inclusive vs tax-exclusive calculation.
 * - HSN and taxRateBps snapshotting.
 * - Intra-state (CGST + SGST: rate split 50/50) vs Inter-state (IGST: full rate).
 * - Discounts reduce taxable value before tax is applied.
 * - Rounding to nearest paise / integer.
 */
export function calculateGstLineItem(opts: {
  orderItemId: string;
  variantId: string | null;
  sku?: string | null | undefined;
  productTitle: string;
  hsn?: string | null | undefined;
  quantity: number;
  unitPrice: number; // in paise
  discountAmount?: number | undefined; // in paise
  taxRateBps: number;
  pricesIncludeTax: boolean;
  isInterState: boolean;
}): TaxLineCalculation {
  const {
    orderItemId,
    variantId,
    sku,
    productTitle,
    hsn,
    quantity,
    unitPrice,
    discountAmount = 0,
    taxRateBps,
    pricesIncludeTax,
    isInterState,
  } = opts;

  let taxableAmount: number;
  let totalTax: number;

  const grossTotal = unitPrice * quantity;
  const netAmount = Math.max(0, grossTotal - discountAmount);

  if (pricesIncludeTax && taxRateBps > 0) {
    // Taxable = Net / (1 + Rate)
    // with taxRateBps (e.g. 1800 bps = 0.18): Net * 10000 / (10000 + taxRateBps)
    taxableAmount = Math.round((netAmount * 10000) / (10000 + taxRateBps));
    totalTax = netAmount - taxableAmount;
  } else {
    taxableAmount = netAmount;
    totalTax = Math.round((taxableAmount * taxRateBps) / 10000);
  }

  let cgst = 0;
  let sgst = 0;
  let igst = 0;

  if (isInterState) {
    igst = totalTax;
  } else {
    // Split equally into CGST & SGST
    cgst = Math.floor(totalTax / 2);
    sgst = totalTax - cgst;
  }

  return {
    orderItemId,
    variantId,
    sku,
    productTitle,
    hsn,
    quantity,
    unitPrice,
    discountAmount,
    taxableAmount,
    taxRateBps,
    isInterState,
    cgst,
    sgst,
    igst,
    totalTax,
    lineTotal: taxableAmount + totalTax,
  };
}

/** Tax of one amount at one rate, rounded the way checkout rounds it (markets/rules.ts computeTax). */
function taxOn(base: number, rateBps: number, included: boolean): number {
  if (base <= 0 || rateBps <= 0) return 0;
  return roundHalfUp(included ? base - base / (1 + rateBps / 10_000) : (base * rateBps) / 10_000);
}

/**
 * Generates and commits a GST Tax Invoice or Credit Note per PLAN §15 / §11.2.
 * Allocates sequence number gaplessly per financial year inside the transaction.
 */
export async function generateInvoice(
  rt: Runtime,
  ctx: TenantContext,
  input: GenerateInvoiceInput,
  tx?: Db,
): Promise<GenerateInvoiceResult> {
  const runner = async (db: Db): Promise<GenerateInvoiceResult> => {
    // 1. Fetch order and items. The row lock serialises concurrent requests (double clicks), so the
    // "already invoiced" check below cannot be passed twice.
    const [order] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.id, input.orderId)))
      .for("update");

    if (!order) {
      throw new Error(`Order not found: ${input.orderId}`);
    }

    // One tax invoice per order (ADR-054): a second request returns the first one. Corrections are credit notes.
    // Not a unique index: stores already hold duplicate numbers issued before this rule, and an issued number is never deleted.
    if ((input.type ?? "invoice") === "invoice") {
      const [existing] = await db
        .select()
        .from(invoices)
        .where(and(eq(invoices.tenantId, ctx.tenantId), eq(invoices.orderId, input.orderId), eq(invoices.type, "invoice")))
        .orderBy(invoices.createdAt, invoices.number)
        .limit(1);

      if (existing) {
        return {
          invoiceId: existing.id,
          number: existing.number,
          fy: existing.fy,
          type: "invoice",
          issuedAt: existing.issuedAt,
          totals: existing.totals as unknown as InvoiceTotals,
          lineItems: [],
          alreadyIssued: true,
        };
      }
    }

    // Idempotency: if credit note for this return already exists, return it
    if (input.type === "credit_note" && input.returnId) {
      const [existingCn] = await db
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.tenantId, ctx.tenantId),
            eq(invoices.returnId, input.returnId),
            eq(invoices.type, "credit_note"),
          ),
        )
        .limit(1);

      if (existingCn) {
        return {
          invoiceId: existingCn.id,
          number: existingCn.number,
          fy: existingCn.fy,
          type: "credit_note",
          issuedAt: existingCn.issuedAt,
          totals: existingCn.totals as unknown as InvoiceTotals,
          lineItems: [],
        };
      }
    }

    const items = await db
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.tenantId, ctx.tenantId), eq(orderItems.orderId, input.orderId)));

    // 2. Check feature flag & resolve place of supply
    const gstV2Enabled = await isFeatureEnabled(db, ctx.tenantId, "settings.gst_v2");
    const storeCfg = await readStoreConfig(db);
    const [settingsRow] = await db
      .select({ address: storeSettings.address, checkout: storeSettings.checkout })
      .from(storeSettings)
      .limit(1);
    const addressState = (settingsRow?.address as { state?: string } | null | undefined)?.state;
    const shippingAddr = (order.shippingAddress ?? {}) as { state?: string };
    const rawTaxObj = ((settingsRow?.checkout ?? {}) as Record<string, unknown>).tax as Record<string, unknown> | undefined;

    // The order's own snapshot decides how it is invoiced, not today's settings.
    const tax = await orderInvoiceTax(db, ctx.tenantId, order, items);

    let destinationState: string;
    let originState: string;

    if (tax.regime !== "gst") {
      destinationState = input.placeOfSupplyState ?? order.placeOfSupplyState ?? shippingAddr.state ?? "";
      originState = destinationState;
    } else if (gstV2Enabled) {
      const explicitDest = input.placeOfSupplyState ?? order.placeOfSupplyState ?? shippingAddr.state;
      if (!explicitDest || !explicitDest.trim()) {
        throw new Error("Bad Request: Shipping destination state is required to calculate GST.");
      }
      destinationState = explicitDest.trim();

      const explicitOrigin = input.sellerState ?? storeCfg.tax.sellerState ?? addressState;
      if (!explicitOrigin || !explicitOrigin.trim()) {
        throw new Error("Bad Request: Seller state is missing. Please configure your registered state in Settings > Taxes.");
      }
      originState = explicitOrigin.trim();
    } else {
      // Flag-off: preserve legacy Delhi default
      destinationState = input.placeOfSupplyState ?? order.placeOfSupplyState ?? shippingAddr.state ?? "Delhi";
      originState = input.sellerState ?? storeCfg.tax.sellerState ?? addressState ?? "Delhi";
    }

    // An order placed while the seller was unregistered never carries a GSTIN, even if the store registers later (ADR-057).
    const gstStatus = toGstStatus(order.gstStatus);
    const sellerGstin = tax.merchantCountry === "IN" && gstStatus !== "unregistered" ? (input.sellerGstin ?? storeCfg.tax.gstin ?? undefined) : undefined;
    const pricesIncludeTax = input.pricesIncludeTax ?? tax.pricesIncludeTax ?? storeCfg.tax.pricesIncludeTax;
    const isInterState = tax.regime === "gst" && normalizeState(originState) !== normalizeState(destinationState);

    // 3. Financial year and sequence numbering (PLAN §11.2)
    const fy = getIndianFinancialYear(new Date());
    const invoiceType = input.type ?? "invoice";
    const sequenceKind = invoiceType === "credit_note" ? "credit_note" : "invoice";
    const prefix = invoiceType === "credit_note" ? `CN-${fy}-` : `INV-${fy}-`;

    const seq = await allocateSequenceNumber(db, ctx.tenantId, sequenceKind, fy, {
      defaultPrefix: prefix,
      defaultPadding: 4,
    });

    // 4. Calculate lines
    let totalTaxable = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let totalDiscount = 0;
    let computedSubtotal = 0;

    // Credit Note quantity mapping if creditLines provided
    const creditQtyMap = input.creditLines
      ? new Map(input.creditLines.map((cl) => [cl.orderItemId, cl.quantity]))
      : null;

    const lineCalculations: TaxLineCalculation[] = [];
    const marketTaxAmounts = tax.marketLines.map(() => 0);
    // Orders placed since ADR-056 say what each line was charged; older ones apply every order row to every line.
    type Charged = Array<{ name: string; rateBps: number; amount: number }>;
    const chargedOn = (it: (typeof items)[number]) => (it.taxLines ?? null) as Charged | null;
    const hasLineTax = tax.regime !== "gst" && items.length > 0 && items.every((it) => chargedOn(it) !== null);
    const ruleKey = (r: { name: string; rateBps: number }) => `${r.name}|${r.rateBps}`;

    for (const it of items) {
      // If generating credit note with specific returned items, filter/scale
      let qty = it.quantity;
      if (creditQtyMap) {
        qty = creditQtyMap.get(it.id) ?? 0;
        if (qty <= 0) continue;
      }

      // Proportional discount for partial return
      const proportionalDiscount = Math.round((it.discountAmount * qty) / Math.max(1, it.quantity));
      totalDiscount += proportionalDiscount;

      let rateBps: number;
      let hsn: string | null = it.hsn ?? null;

      if (tax.regime !== "gst") {
        const net = Math.max(0, it.unitPrice * qty - proportionalDiscount);
        const own = hasLineTax ? chargedOn(it) : null;
        const perRule = tax.marketLines.map((rule) => {
          if (!own) return taxOn(net, rule.rateBps, pricesIncludeTax);
          const charged = own.filter((l) => ruleKey(l) === ruleKey(rule)).reduce((sum, l) => sum + l.amount, 0);
          return Math.round((charged * qty) / Math.max(1, it.quantity));
        });
        perRule.forEach((amount, i) => (marketTaxAmounts[i] = (marketTaxAmounts[i] ?? 0) + amount));
        const lineTax = perRule.reduce((a, b) => a + b, 0);
        const taxable = pricesIncludeTax ? net - lineTax : net;
        computedSubtotal += it.unitPrice * qty;
        totalTaxable += taxable;
        lineCalculations.push({
          orderItemId: it.id, variantId: it.variantId, sku: it.sku, productTitle: it.productTitle, hsn,
          quantity: qty, unitPrice: it.unitPrice, discountAmount: proportionalDiscount, taxableAmount: taxable,
          taxRateBps: (own ?? tax.marketLines).reduce((a, r) => a + r.rateBps, 0), isInterState: false,
          cgst: 0, sgst: 0, igst: 0, totalTax: lineTax, lineTotal: taxable + lineTax,
        });
        continue;
      }

      if (it.taxableValuePaise != null) {
        // Taxed at order time: use that rate, including 0 for exempt goods or a store that does not collect.
        rateBps = (it.taxPaise ?? 0) > 0 ? it.taxRateBps : 0;
      } else if (gstV2Enabled) {
        if (it.taxRateBps != null && it.taxRateBps > 0) {
          rateBps = it.taxRateBps;
        } else {
          // Resolve from store tax classes
          const resolved = await resolveTaxClass(db, ctx.tenantId, null);
          rateBps = resolved.rateBps;
          if (!hsn) hsn = resolved.defaultHsn;
        }
      } else {
        rateBps = it.taxRateBps || 1800; // Legacy default
      }

      const calc = calculateGstLineItem({
        orderItemId: it.id,
        variantId: it.variantId,
        sku: it.sku,
        productTitle: it.productTitle,
        hsn,
        quantity: qty,
        unitPrice: it.unitPrice,
        discountAmount: proportionalDiscount,
        taxRateBps: rateBps,
        pricesIncludeTax,
        isInterState,
      });

      computedSubtotal += it.unitPrice * qty;
      totalTaxable += calc.taxableAmount;
      totalCgst += calc.cgst;
      totalSgst += calc.sgst;
      totalIgst += calc.igst;

      lineCalculations.push(calc);
    }

    // 5. Shipping tax treatment
    // Credit notes do not credit shipping unless explicitly specified (no freight return)
    const isCreditNote = invoiceType === "credit_note";
    // The COD fee is a charge the buyer pays with the delivery, so it is invoiced with shipping (as the books do).
    const shippingTotal = isCreditNote ? 0 : order.shippingTotal + order.codFee;
    let shippingTaxable = shippingTotal;
    let shippingCgst = 0;
    let shippingSgst = 0;
    let shippingIgst = 0;

    // Market tax: shipping was taxed when the order's tax is more than the lines alone account for.
    let shippingMarketTax = 0;
    let shippingMarketBps: number | undefined;
    if (hasLineTax && !isCreditNote) {
      // Whatever the order charged beyond its lines was charged on shipping.
      shippingMarketBps = 0;
      for (const [i, rule] of tax.marketLines.entries()) {
        const amount = Math.max(0, rule.amount - (marketTaxAmounts[i] ?? 0));
        if (amount === 0) continue;
        marketTaxAmounts[i] = (marketTaxAmounts[i] ?? 0) + amount;
        shippingMarketTax += amount;
        shippingMarketBps += rule.rateBps;
      }
      if (pricesIncludeTax) shippingTaxable = shippingTotal - shippingMarketTax;
    } else if (tax.regime !== "gst" && !isCreditNote) {
      const base = order.shippingTotal;
      const shippingTaxed = tax.marketLines.some((rule, i) => rule.amount > (marketTaxAmounts[i] ?? 0));
      if (shippingTaxed) {
        tax.marketLines.forEach((rule, i) => {
          const amount = taxOn(base, rule.rateBps, pricesIncludeTax);
          marketTaxAmounts[i] = (marketTaxAmounts[i] ?? 0) + amount;
          shippingMarketTax += amount;
        });
      }
      if (pricesIncludeTax) shippingTaxable = shippingTotal - shippingMarketTax;
    }

    if (shippingTotal > 0 && tax.regime === "gst") {
      let shippingTaxRate = 1800;
      if (tax.shippingTaxed !== null) {
        shippingTaxRate = tax.shippingTaxed ? lineCalculations.reduce((max, l) => Math.max(max, l.taxRateBps), 0) : 0;
      } else if (gstV2Enabled) {
        const rawShippingTaxMode = (rawTaxObj?.shippingTax as string | undefined) ?? "highest_line_rate";
        if (rawShippingTaxMode === "none") {
          shippingTaxRate = 0;
        } else {
          // Highest line rate
          shippingTaxRate = lineCalculations.reduce((max, l) => Math.max(max, l.taxRateBps), 0);
        }
      }

      if (shippingTaxRate === 0) {
        shippingTaxable = shippingTotal;
      } else {
        // The part whose tax is inside the amount charged: everything for inclusive prices. A COD fee that was charged
        // without tax on top is also split out of the fee, so it is still taxed and the invoice matches what was paid.
        const contained = pricesIncludeTax ? shippingTotal : tax.codFeeTaxed === false ? order.codFee : 0;
        const onTop = shippingTotal - contained;
        const containedTax = contained - Math.round((contained * 10000) / (10000 + shippingTaxRate));
        const shippingTax = containedTax + Math.round((onTop * shippingTaxRate) / 10000);
        shippingTaxable = shippingTotal - containedTax;
        if (isInterState) {
          shippingIgst = shippingTax;
        } else {
          shippingCgst = Math.floor(shippingTax / 2);
          shippingSgst = shippingTax - shippingCgst;
        }
      }
    }

    const grandTaxable = totalTaxable + shippingTaxable;
    const grandCgst = totalCgst + shippingCgst;
    const grandSgst = totalSgst + shippingSgst;
    const grandIgst = totalIgst + shippingIgst;
    const grandTax = grandCgst + grandSgst + grandIgst + marketTaxAmounts.reduce((a, b) => a + b, 0);
    const grandTotal = grandTaxable + grandTax;

    const multiplier = isCreditNote ? -1 : 1;

    const registrationRows =
      tax.regime === "market"
        ? await db.select().from(taxRegistrations).where(eq(taxRegistrations.tenantId, ctx.tenantId))
        : [];
    const shipTo = (order.shippingAddress ?? {}) as { country?: string; state?: string };
    const country = toCountryCode(shipTo.country) ?? tax.merchantCountry;
    const registrations = registrationRows
      .filter((r) => r.country === country && (r.region === "*" || r.region === (shipTo.state ?? "").trim().toUpperCase()))
      .map((r) => `Tax registration${r.region === "*" ? "" : ` (${r.region})`}: ${r.number}`);

    const totals: InvoiceTotals = {
      ...(shippingMarketBps !== undefined ? { shippingRateBps: shippingMarketBps } : {}),
      ...(registrations.length > 0 ? { registrations } : {}),
      ...(isGstExempt(gstStatus) ? { gstStatus: gstStatus as "unregistered" | "composition" } : {}),
      subtotal: multiplier * (isCreditNote ? computedSubtotal : order.subtotal),
      discountTotal: multiplier * totalDiscount,
      taxableAmount: multiplier * grandTaxable,
      cgst: multiplier * grandCgst,
      sgst: multiplier * grandSgst,
      igst: multiplier * grandIgst,
      totalTax: multiplier * grandTax,
      shippingTaxable: multiplier * shippingTaxable,
      shippingCgst: multiplier * shippingCgst,
      shippingSgst: multiplier * shippingSgst,
      shippingIgst: multiplier * shippingIgst,
      shippingTotal: multiplier * shippingTotal,
      ...(!isCreditNote && order.extraCharges.length > 0 ? { extraCharges: order.extraCharges } : {}),
      grandTotal: multiplier * grandTotal,
      isInterState,
      ...(tax.regime === "market"
        ? { taxLines: tax.marketLines.map((r, i) => ({ name: r.name, rateBps: r.rateBps, amount: multiplier * (marketTaxAmounts[i] ?? 0) })) }
        : tax.regime === "none"
          ? { taxLines: [] }
          : {}),
    };

    // 6. Insert invoice / credit note record
    const [inserted] = await db
      .insert(invoices)
      .values({
        tenantId: ctx.tenantId,
        orderId: input.orderId,
        number: seq.formatted,
        fy,
        type: invoiceType,
        sellerGstin: sellerGstin ?? null,
        // A business order carries the buyer's GSTIN on its billing address (entered at checkout); an explicit value wins.
        buyerGstin: input.buyerGstin ?? ((order.billingAddress as { taxId?: string } | null | undefined)?.taxId || null),
        placeOfSupplyState: destinationState,
        // The lines are snapshotted with the totals so the PDF always shows what was invoiced.
        totals: { ...totals, lines: lineCalculations } as unknown as Record<string, unknown>,
        returnId: input.returnId ?? null,
        parentInvoiceId: input.parentInvoiceId ?? null,
      })
      .returning();

    if (!inserted) {
      throw new Error("Failed to insert invoice");
    }

    await db.insert(orderEvents).values({
      tenantId: ctx.tenantId,
      orderId: input.orderId,
      type: invoiceType === "credit_note" ? "invoice.credit_note_issued" : "invoice.issued",
      message: `${invoiceType === "credit_note" ? "Credit note" : "Invoice"} ${seq.formatted} issued`,
      actorType: ctx.actor.type,
      actorId: ctx.actor.type === "staff" ? ctx.actor.userId : null,
    });

    return {
      invoiceId: inserted.id,
      number: seq.formatted,
      fy,
      type: invoiceType,
      issuedAt: inserted.issuedAt,
      totals,
      lineItems: lineCalculations,
    };
  };

  if (tx) {
    return runner(tx);
  }
  return withTenant(rt._db.db, ctx.tenantId, runner);
}
