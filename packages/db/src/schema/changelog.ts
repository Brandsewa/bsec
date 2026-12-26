import { sql } from "drizzle-orm";
import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./identity.ts";

/**
 * The product changelog for merchants (ADR-076). Platform-wide content with no tenant column. Staff write it (app_platform);
 * the web app only reads it (migration 0171).
 */
export const changelogEntries = pgTable("changelog_entries", {
  id: uuid("id").default(sql`uuidv7()`).primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  /** Plain structured text, never HTML (contracts `parseChangelogBody`). */
  body: text("body").notNull().default(""),
  label: text("label").notNull(),
  area: text("area").notNull(),
  tryPath: text("try_path"),
  /** A picture in the platform website's media library. */
  imageMediaId: uuid("image_media_id"),
  imageAlt: text("image_alt"),
  status: text("status").notNull().default("draft"), // draft, published
  /** In the future for a scheduled entry. */
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** When each person last opened "What's new". */
export const changelogReads = pgTable("changelog_reads", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  seenAt: timestamp("seen_at", { withTimezone: true }).notNull().default(sql`now()`),
});
