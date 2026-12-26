import { sql } from "drizzle-orm";
import { check, integer, text, timestamp, date, uuid, unique, index } from "drizzle-orm/pg-core";
import { tenantTable } from "../tenant-table.ts";

/**
 * GSTIN and FSSAI details a store submitted, with the review of each (ADR-077). One row per store and kind; submitting again
 * replaces it and goes back to "pending".
 */
export const complianceDocuments = tenantTable(
  "compliance_documents",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    kind: text("kind").notNull(), // gst, fssai
    number: text("number").notNull(),
    legalName: text("legal_name"),
    state: text("state"),
    fssaiType: text("fssai_type"), // registration, licence
    expiresOn: date("expires_on"),
    /** In the private bucket only. */
    certificateKey: text("certificate_key").notNull(),
    status: text("status").notNull().default("pending"), // pending, verified, rejected
    rejectionReason: text("rejection_reason"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().default(sql`now()`),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewedBy: uuid("reviewed_by"),
    /** The last expiry reminder sent, as days before expiry. */
    reminderDays: integer("reminder_days"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("compliance_documents_tenant_kind_uniq").on(t.tenantId, t.kind),
    index("compliance_documents_status_idx").on(t.status, t.submittedAt),
    check("compliance_documents_kind_check", sql`${t.kind} in ('gst', 'fssai')`),
  ],
);
