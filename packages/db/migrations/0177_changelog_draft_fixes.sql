-- Fix seeded draft changelog entries (7-F2): corrected try_path links, US spelling, area matching /settings/plan-and-billing,
-- and plain 2-4 sentence details sourced from CHANGELOG.md. Touches ONLY rows still in 'draft'.

UPDATE "changelog_entries"
SET "body" = E'Home now opens with today''s sales, work waiting for you and your latest orders, in both light and dark modes. Setup steps and reminders moved into the "To do" drawer in the top bar with a progress ring.\n\nThe staff and customer sign-in screens share the same clean layout with clear labels above each field.'
WHERE "slug" = 'a-refreshed-dashboard-light-and-dark' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "changelog_entries"
SET "body" = E'When creating an order or booking a Delhivery shipment, you can now split an order across several boxes. Each box can have its own weight and dimensions.\n\nDelhivery generates a separate shipping label for each box so every parcel in the order can be tracked clearly.'
WHERE "slug" = 'several-boxes-in-one-delhivery-shipment' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "changelog_entries"
SET "body" = E'Delhivery shipping labels now use a compact layout matching Delhivery''s standard format. One pickup request covers every waiting parcel instead of booking pickups separately.\n\nIf your Delhivery wallet balance is too low to book a shipment, you now see a clear message telling you before retrying.'
WHERE "slug" = 'clearer-delhivery-labels-and-pickups' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "changelog_entries"
SET "body" = E'You now receive a notice whenever a plan payment is received, so billing status stays clear without checking manually.\n\nPlan refunds also appear under your invoices in Plan and billing, along with a credit note you can download for your records.'
WHERE "slug" = 'payment-notices-and-refunds-in-plan-and-billing' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "changelog_entries"
SET "body" = E'Shoppers can now open the full tracking history for a parcel instead of seeing only the latest scan.\n\nEvery courier checkpoint is listed in order so customers can follow their delivery from pickup to arrival.'
WHERE "slug" = 'full-tracking-history-for-shoppers' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "changelog_entries"
SET "summary" = 'Customize, publish, duplicate or delete installed themes, and preview one in a new tab. Theme updates keep your changes.',
    "try_path" = '/online-store/theme-library',
    "body" = E'Installed themes are now organized in a theme library where you can customize, publish, duplicate, rename or delete them. Preview opens your draft in a new tab and keeps navigation inside the preview.\n\nWhen a theme update arrives, you can preview it before publishing while keeping your earlier changes and saved copies to switch back to.'
WHERE "slug" = 'a-theme-library-with-preview' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "changelog_entries"
SET "try_path" = '/b2b/orders',
    "body" = E'You can now set a minimum order value on each B2B price list. Trade orders in the order list show a B2B pill and can be filtered separately from retail orders.\n\nEach B2B order also offers a downloadable purchase order PDF for your buyers and accounting records.'
WHERE "slug" = 'b2b-minimum-order-value-and-purchase-order-pdf' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "changelog_entries"
SET "body" = E'Shoppers and store staff can now sign in using a 6-digit one-time code sent by email instead of typing a password.\n\nAccounts that use an authenticator app keep their extra verification step so security stays intact.'
WHERE "slug" = 'sign-in-with-an-emailed-code' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "changelog_entries"
SET "area" = 'settings',
    "body" = E'Percentage promo codes now apply at payment for monthly Razorpay billing and PayPal.\n\nYou can also enter a promo code after signing up under Settings, Plan and billing. A free-months code replaces the free trial, and your dashboard shows when the promotion ends.'
WHERE "slug" = 'promo-codes-apply-at-payment' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "changelog_entries"
SET "body" = E'You can connect Claude, ChatGPT, Codex or Google Antigravity to your store from Settings, AI access. Each store reports its own name and domain so you can tell multiple stores apart.\n\nA new Media library option lets connected AI apps upload images directly for use on products, blog posts and pages.'
WHERE "slug" = 'ai-apps-can-connect-and-add-images' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "changelog_entries"
SET "body" = E'Build contact, newsletter and lead forms once under Forms and place them on any page, either inline or as a pop-up. Choose your own fields including name, phone, company, dropdown, checkbox and consent.\n\nPick what happens after submission (thank-you message, free download or redirect), send extra notification emails and preview your styling live.'
WHERE "slug" = 'forms-library-and-form-builder' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "changelog_entries"
SET "body" = E'You can now mark an unpaid order as paid (online or bank transfer, with an optional transaction ID). Every order records its sales channel as Online or POS / Offline so Analytics can filter by where it was sold.\n\nAnalytics also shows gross and net profit, and creating a new order fills in the selected customer''s phone and saved address.'
WHERE "slug" = 'mark-orders-paid-and-see-where-they-were-sold' AND "status" = 'draft';
--> statement-breakpoint
UPDATE "changelog_entries"
SET "try_path" = '/online-store/pages',
    "body" = E'New stores now create working starter About, Privacy and Terms pages that open cleanly on the storefront instead of returning a not-found page.\n\nYou can edit and publish these pages under Online Store, Pages.'
WHERE "slug" = 'about-privacy-and-terms-pages-open-on-new-stores' AND "status" = 'draft';
