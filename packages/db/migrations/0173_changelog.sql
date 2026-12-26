-- The merchant changelog (ADR-076): platform-wide entries written in Super Admin, and when each person last read them.
-- Expand-only. No tenant column, so no RLS: the web app (app_rw) may only read entries, staff (app_platform) write them.
CREATE TABLE "changelog_entries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"label" text NOT NULL,
	"area" text NOT NULL,
	"try_path" text,
	"image_media_id" uuid,
	"image_alt" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "changelog_entries_slug_unique" UNIQUE("slug"),
	CONSTRAINT "changelog_entries_status_check" CHECK ("status" IN ('draft', 'published') AND ("status" = 'draft' OR "published_at" IS NOT NULL)),
	CONSTRAINT "changelog_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX "changelog_entries_published_idx" ON "changelog_entries" ("published_at" DESC) WHERE "status" = 'published';
--> statement-breakpoint
CREATE TABLE "changelog_reads" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "changelog_reads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade
);
--> statement-breakpoint
REVOKE ALL ON TABLE "changelog_entries" FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON TABLE "changelog_entries" FROM "app_rw";
--> statement-breakpoint
GRANT SELECT ON TABLE "changelog_entries" TO "app_rw";
--> statement-breakpoint
GRANT ALL ON TABLE "changelog_entries" TO "app_platform";
--> statement-breakpoint
-- Drafts for the last month's merchant-visible changes (from CHANGELOG.md). Drafts only: nothing is published until a person does it.
INSERT INTO "changelog_entries" ("slug", "title", "summary", "label", "area", "try_path") VALUES
  ('a-refreshed-dashboard-light-and-dark', 'A refreshed dashboard, light and dark', 'Today''s sales, work waiting and your latest orders on Home, setup steps under To do, and new sign-in pages.', 'new', 'settings', '/'),
  ('several-boxes-in-one-delhivery-shipment', 'Several boxes in one Delhivery shipment', 'Give each box its own weight and size when you create an order or book a courier. Each box gets its own label.', 'improved', 'shipping', '/orders'),
  ('clearer-delhivery-labels-and-pickups', 'Clearer Delhivery labels and pickups', 'A compact label, one pickup request for every waiting parcel, and a clear message when your Delhivery wallet is too low.', 'improved', 'shipping', '/orders'),
  ('payment-notices-and-refunds-in-plan-and-billing', 'Payment notices and refunds in Plan and billing', 'You are told when a plan payment is received, and refunds show under your invoices with a credit note.', 'new', 'settings', '/settings/plan-and-billing'),
  ('full-tracking-history-for-shoppers', 'Full tracking history for shoppers', 'Shoppers can open every tracking update of a parcel, not only the latest one.', 'improved', 'shipping', NULL),
  ('a-theme-library-with-preview', 'A theme library with preview', 'Customise, publish, duplicate or delete installed themes, and preview one in a new tab. Theme updates keep your changes.', 'improved', 'online_store', '/online-store'),
  ('b2b-minimum-order-value-and-purchase-order-pdf', 'B2B minimum order value and purchase order PDF', 'Set a minimum order value per price list, filter orders by B2B and download a purchase order PDF.', 'new', 'b2b', '/b2b'),
  ('sign-in-with-an-emailed-code', 'Sign in with an emailed code', 'Shoppers and staff can get a 6-digit code by email instead of typing a password.', 'new', 'customers', NULL),
  ('promo-codes-apply-at-payment', 'Promo codes apply at payment', 'Percentage codes now apply at payment, and you can apply a code after signing up under Plan and billing.', 'improved', 'payments', '/settings/plan-and-billing'),
  ('ai-apps-can-connect-and-add-images', 'AI apps can connect and add images', 'Connect Claude or ChatGPT to your store under Settings, AI access, and let it add images to your library.', 'new', 'apps', '/settings/ai-access'),
  ('forms-library-and-form-builder', 'Forms library and form builder', 'Create contact, newsletter and lead forms once, build your own fields and place them on any page.', 'new', 'marketing', '/forms'),
  ('mark-orders-paid-and-see-where-they-were-sold', 'Mark orders paid and see where they were sold', 'Mark an unpaid order as paid, filter by Online or POS, and see gross and net profit in Analytics.', 'improved', 'orders', '/orders'),
  ('about-privacy-and-terms-pages-open-on-new-stores', 'About, Privacy and Terms pages open on new stores', 'The starter pages of a new store open instead of showing not found.', 'fixed', 'online_store', '/online-store')
ON CONFLICT ("slug") DO NOTHING;
