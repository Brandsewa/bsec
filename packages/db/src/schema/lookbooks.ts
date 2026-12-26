/** Lookbook app (ADR-079): the looks and clothing rails a store shows through the two Lookbook blocks. */
import { sql } from "drizzle-orm";
import { check, jsonb, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { tenantTable } from "../tenant-table.ts";

export const lookbooks = tenantTable(
  "lookbooks",
  {
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    name: text("name").notNull(),
    /** What a block stores to say which lookbook it shows. */
    handle: text("handle").notNull(),
    /** looks: pictures with products. rail: garments on a hanger rail. */
    kind: text("kind").notNull(),
    /** Validated by the domain service for the kind (contracts `LookbookLook` / `LookbookRailItem`). */
    items: jsonb("items").notNull().default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
  },
  (t) => [
    unique("lookbooks_tenant_id_uniq").on(t.tenantId, t.id),
    unique("lookbooks_tenant_handle_uniq").on(t.tenantId, t.handle),
    check("lookbooks_kind_chk", sql`${t.kind} in ('looks', 'rail')`),
  ],
);
