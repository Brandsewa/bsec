import { apiBase } from "./config.ts";
import { getActiveStoreId } from "./session.ts";
import { getSupportStoreId, getSupportToken } from "./support.ts";

/**
 * Downloads a platform invoice PDF through the API origin with the session cookie and store header (a plain link cannot
 * send `x-store-id`, same reason as the Finance CSV export).
 */
export async function downloadInvoicePdf(invoiceId: string, fallbackName: string): Promise<void> {
  await downloadPdf(`/api/admin/billing/invoices/${encodeURIComponent(invoiceId)}/pdf`, fallbackName);
}

/** The credit note of a refund Brand Sewa made to this store. */
export async function downloadPlatformCreditNotePdf(refundId: string, fallbackName: string): Promise<void> {
  await downloadPdf(`/api/admin/billing/credit-notes/${encodeURIComponent(refundId)}/pdf`, fallbackName);
}

/** The store's own GST invoice or credit note for a customer order. */
export async function downloadOrderInvoicePdf(invoiceId: string, fallbackName: string): Promise<void> {
  await downloadPdf(`/api/admin/orders/invoices/${encodeURIComponent(invoiceId)}/pdf`, fallbackName);
}

/** A receipt or refund voucher of a trade order. */
export async function downloadB2bVoucherPdf(paymentId: string, fallbackName: string): Promise<void> {
  await downloadPdf(`/api/admin/b2b/vouchers/${encodeURIComponent(paymentId)}/pdf`, fallbackName);
}

/** Shows the order invoice PDF in a new browser tab instead of saving it. */
export async function viewOrderInvoicePdf(invoiceId: string, fallbackName: string): Promise<void> {
  // The tab is opened now, inside the click: opened after the request it would be blocked as a pop-up.
  const tab = window.open("", "_blank");
  if (!tab) throw new Error("Your browser blocked the new tab. Allow pop-ups for this site, or use Download.");
  tab.opener = null;
  try {
    const { blob } = await fetchPdf(`/api/admin/orders/invoices/${encodeURIComponent(invoiceId)}/pdf`, fallbackName);
    const url = URL.createObjectURL(blob);
    tab.location.replace(url);
    // Kept for a while so the tab can finish loading and be saved or printed from the viewer.
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
  } catch (e) {
    tab.close();
    throw e;
  }
}

/** A trade order's purchase order or sales order. */
export async function downloadTradeOrderPdf(orderId: string, type: "po" | "so", fallbackName: string): Promise<void> {
  await downloadPdf(`/api/admin/b2b/orders/${encodeURIComponent(orderId)}/pdf?type=${type}`, fallbackName);
}

async function downloadPdf(path: string, fallbackName: string): Promise<void> {
  const { blob, filename } = await fetchPdf(path, fallbackName);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function fetchPdf(path: string, fallbackName: string): Promise<{ blob: Blob; filename: string }> {
  const headers: Record<string, string> = {};
  const support = getSupportToken();
  const storeId = support ? getSupportStoreId() : getActiveStoreId();
  if (support) headers["x-support-token"] = support;
  if (storeId) headers["x-store-id"] = storeId;

  const res = await fetch(`${apiBase()}${path}`, { credentials: "include", headers });
  if (!res.ok) {
    let message = `Download failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // not JSON: keep the status message
    }
    throw new Error(message);
  }
  const disposition = res.headers.get("content-disposition") ?? "";
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `invoice-${fallbackName}.pdf`;
  return { blob: await res.blob(), filename };
}
