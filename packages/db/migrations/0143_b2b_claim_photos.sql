-- Photos on a B2B claim (plan section 2.5). Expand-only: one column with a default. The media rows are the private return photos.
ALTER TABLE "b2b_claims" ADD COLUMN "photos" uuid[] DEFAULT '{}' NOT NULL;
