-- The Razorpay plan behind the introductory price is created by the platform (Super Admin, plan sync) and only read by the web app, like
-- platform_razorpay_plans (0070). app_saas gets SELECT in saas-grants.ts. Not writable by the tenant runtime (B2 grants test).
REVOKE ALL ON TABLE "platform_intro_plans" FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON TABLE "platform_intro_plans" FROM "app_rw";
--> statement-breakpoint
GRANT ALL ON TABLE "platform_intro_plans" TO "app_platform";
