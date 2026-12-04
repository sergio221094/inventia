CREATE TABLE "session_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid,
	"idle_logout" boolean DEFAULT true NOT NULL,
	"idle_minutes" integer DEFAULT 3 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_settings_tenant_uq" UNIQUE NULLS NOT DISTINCT("tenant_id"),
	CONSTRAINT "session_settings_idle_minutes_ck" CHECK ("session_settings"."idle_minutes" BETWEEN 1 AND 120)
);
--> statement-breakpoint
ALTER TABLE "session_settings" ADD CONSTRAINT "session_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;