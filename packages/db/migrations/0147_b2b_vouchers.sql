-- Receipt and refund voucher numbers for money that moves before the tax invoice exists (CGST Act s.31(3)(d) and (e),
-- rules 50 and 51). Expand-only: one nullable column on an existing tenant table, so no new RLS.
ALTER TABLE "b2b_payments" ADD COLUMN "voucher_number" text;
