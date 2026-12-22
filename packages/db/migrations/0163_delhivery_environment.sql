-- Delhivery live mode (ADR-067). Test and live are separate Delhivery accounts: a parcel and a registered pickup address
-- belong to the one they were made in. Existing rows are test ones.
ALTER TABLE "courier_bookings" ADD COLUMN "environment" text DEFAULT 'test' NOT NULL;
--> statement-breakpoint
ALTER TABLE "courier_bookings" ADD CONSTRAINT "courier_bookings_environment_chk" CHECK ("environment" in ('test', 'live'));
--> statement-breakpoint
ALTER TABLE "courier_pickup_points" ADD COLUMN "environment" text DEFAULT 'test' NOT NULL;
--> statement-breakpoint
ALTER TABLE "courier_pickup_points" ADD CONSTRAINT "courier_pickup_points_environment_chk" CHECK ("environment" in ('test', 'live'));
--> statement-breakpoint
ALTER TABLE "courier_pickup_points" DROP CONSTRAINT "courier_pickup_points_name_uniq";
--> statement-breakpoint
ALTER TABLE "courier_pickup_points" DROP CONSTRAINT "courier_pickup_points_location_uniq";
--> statement-breakpoint
ALTER TABLE "courier_pickup_points" ADD CONSTRAINT "courier_pickup_points_env_name_uniq" UNIQUE ("tenant_id","provider","environment","name");
--> statement-breakpoint
ALTER TABLE "courier_pickup_points" ADD CONSTRAINT "courier_pickup_points_env_location_uniq" UNIQUE ("tenant_id","provider","environment","location_id");
