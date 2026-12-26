import { oc } from "@orpc/contract";
import { z } from "zod";

/** GSTIN and FSSAI for stores in India (ADR-077). */

export const ComplianceKind = z.enum(["gst", "fssai"]);
export type ComplianceKind = z.infer<typeof ComplianceKind>;

export const ComplianceDocumentView = z.object({
  number: z.string(),
  legalName: z.string().nullable(),
  state: z.string().nullable(),
  fssaiType: z.enum(["registration", "licence"]).nullable(),
  expiresOn: z.string().nullable(),
  expired: z.boolean(),
  status: z.enum(["pending", "verified", "rejected"]),
  rejectionReason: z.string().nullable(),
  submittedAt: z.string(),
});

export const ComplianceView = z.object({
  /** False for stores outside India: nothing is asked of them. */
  applies: z.boolean(),
  /** Null until the store has answered. */
  sellsFood: z.boolean().nullable(),
  gstRequired: z.boolean(),
  fssaiRequired: z.boolean(),
  actionNeeded: z.boolean(),
  /** A target date shown to the store. Sales are never blocked. */
  submitBy: z.string(),
  suggested: z.object({ gstin: z.string().nullable(), legalName: z.string().nullable() }),
  gst: ComplianceDocumentView.nullable(),
  fssai: ComplianceDocumentView.nullable(),
});
export type ComplianceView = z.infer<typeof ComplianceView>;

export const ComplianceReviewItem = ComplianceDocumentView.extend({ id: z.string().uuid(), tenantId: z.string().uuid(), storeName: z.string(), kind: ComplianceKind });
export type ComplianceReviewItem = z.infer<typeof ComplianceReviewItem>;

const Ok = z.object({ ok: z.literal(true) });

export const complianceAdminContract = {
  get: oc.route({ method: "GET", path: "/admin/compliance" }).output(ComplianceView),
  setSellsFood: oc.route({ method: "PUT", path: "/admin/compliance/food" }).input(z.object({ sellsFood: z.boolean() })).output(Ok),
  requestUpload: oc
    .route({ method: "POST", path: "/admin/compliance/upload" })
    .input(z.object({ kind: ComplianceKind, mime: z.enum(["application/pdf", "image/jpeg", "image/png"]), bytes: z.number().int().positive().max(5 * 1024 * 1024) }))
    .output(z.object({ key: z.string(), uploadUrl: z.string(), headers: z.record(z.string(), z.string()) })),
  submit: oc
    .route({ method: "POST", path: "/admin/compliance/submit" })
    .input(
      z.object({
        kind: ComplianceKind,
        number: z.string().min(1).max(30),
        certificateKey: z.string().min(1).max(200),
        legalName: z.string().max(200).optional(),
        state: z.string().max(60).optional(),
        fssaiType: z.enum(["registration", "licence"]).optional(),
        expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }),
    )
    .output(Ok),
  certificateUrl: oc.route({ method: "GET", path: "/admin/compliance/certificate" }).input(z.object({ kind: ComplianceKind })).output(z.object({ url: z.string() })),
};

export const platformComplianceContract = {
  list: oc.route({ method: "GET", path: "/platform/compliance" }).input(z.object({ status: z.enum(["pending", "verified", "rejected"]).optional() }).optional()).output(z.array(ComplianceReviewItem)),
  certificate: oc.route({ method: "POST", path: "/platform/compliance/{id}/certificate" }).input(z.object({ id: z.string().uuid() })).output(z.object({ url: z.string() })),
  review: oc.route({ method: "POST", path: "/platform/compliance/{id}/review" }).input(z.object({ id: z.string().uuid(), decision: z.enum(["verified", "rejected"]), reason: z.string().max(500).optional() })).output(Ok),
};

const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** True when an FSSAI licence expiry date (YYYY-MM-DD) is before today in India time. */
export const isFssaiExpired = (expiresOn: string | null | undefined, now = new Date()) =>
  Boolean(expiresOn && expiresOn < istDay(now));

/** Pure FSSAI validation shared between the admin form and the server. */
export function validateFssai(
  number: string | null | undefined,
  fssaiType: string | null | undefined,
  expiresOn: string | null | undefined,
  now = new Date(),
): { valid: true } | { valid: false; field: "number" | "type" | "expiry"; error: string } {
  const clean = (number ?? "").replace(/\s+/g, "");
  if (!/^\d{14}$/.test(clean)) return { valid: false, field: "number", error: "An FSSAI number has 14 digits." };
  if (fssaiType !== "registration" && fssaiType !== "licence") return { valid: false, field: "type", error: "Choose registration or licence." };
  if (!expiresOn || !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) || Number.isNaN(Date.parse(expiresOn))) {
    return { valid: false, field: "expiry", error: "Enter the expiry date." };
  }
  if (isFssaiExpired(expiresOn, now)) return { valid: false, field: "expiry", error: "This licence has already expired." };
  return { valid: true };
}
