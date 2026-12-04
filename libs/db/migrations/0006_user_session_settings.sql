ALTER TABLE "users" ADD COLUMN "idle_logout" boolean;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "idle_minutes" integer;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_idle_settings_ck" CHECK (("users"."idle_logout" IS NULL) = ("users"."idle_minutes" IS NULL) AND "users"."idle_minutes" BETWEEN 1 AND 120);