export const REFUND_METHOD_LABELS: Record<string, string> = {
  original_payment_method: "Original payment method",
  upi: "UPI",
  bank_transfer: "Bank transfer",
  cash: "Cash",
  manual: "Manual",
  other: "Other",
};

export const REFUND_REASON_LABELS: Record<string, string> = {
  customer_request: "Customer asked",
  damaged_or_wrong: "Damaged or wrong item",
  not_delivered: "Not delivered",
  order_cancelled: "Order cancelled",
  return: "Return",
  other: "Other",
};

export const REFUND_ACTION_LABELS: Record<string, string> = {
  created: "Refund started",
  approved: "Approved by an admin",
  sent: "Sent to the payment gateway",
  accepted: "Accepted by the payment gateway",
  unclear: "No clear answer from the gateway",
  succeeded: "Refund succeeded",
  failed: "Refund failed",
  cancelled: "Refund cancelled",
  reference: "Transaction ID updated",
  note: "Note",
  email_requested: "Email resend requested",
  email: "Email",
};

/** A short code staff can read out. Taken from the end of the id, where it is random. */
export const refundCode = (id: string) => `RF-${id.replace(/-/g, "").slice(-6).toUpperCase()}`;
