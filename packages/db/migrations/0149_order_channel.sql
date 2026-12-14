-- Order channel (owner request 2026-12-14): where the sale happened, for reports split by channel. Expand-only: a column
-- with a constant default is a metadata change in Postgres, so existing orders read as 'online' without a table rewrite.
-- Admin-made orders keep 'online' too: some were typed in from the old website, so the merchant corrects them by hand.
ALTER TABLE "orders" ADD COLUMN "channel" text DEFAULT 'online' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_channel_chk" CHECK ("orders"."channel" in ('online', 'offline'));
