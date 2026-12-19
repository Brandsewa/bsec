-- Form builder (owner request 2026-12-19): forms now have a free list of fields, so each submission also keeps every answer as
-- an ordered list of {id, kind, label, value}. Expand-only: one nullable column; older rows keep using the fixed columns.
ALTER TABLE "form_submissions" ADD COLUMN "answers" jsonb;
