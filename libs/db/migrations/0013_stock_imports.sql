CREATE TYPE "public"."stock_movement_source" AS ENUM('manual', 'import');--> statement-breakpoint
CREATE TABLE "stock_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"file_hash" text NOT NULL,
	"format" text NOT NULL,
	"mode" text NOT NULL,
	"reference" text,
	"total_rows" integer DEFAULT 0 NOT NULL,
	"imported_rows" integer DEFAULT 0 NOT NULL,
	"skipped_rows" integer DEFAULT 0 NOT NULL,
	"total_quantity" integer DEFAULT 0 NOT NULL,
	"lots_created" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_imports_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "stock_imports_format_ck" CHECK ("stock_imports"."format" IN ('xlsx', 'csv')),
	CONSTRAINT "stock_imports_mode_ck" CHECK ("stock_imports"."mode" IN ('strict', 'skip_invalid')),
	CONSTRAINT "stock_imports_counts_ck" CHECK ("stock_imports"."total_rows" >= 0 AND "stock_imports"."imported_rows" >= 0 AND "stock_imports"."skipped_rows" >= 0 AND "stock_imports"."total_quantity" >= 0 AND "stock_imports"."lots_created" >= 0)
);
--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "source" "stock_movement_source" DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "import_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "import_row" integer;--> statement-breakpoint
ALTER TABLE "stock_imports" ADD CONSTRAINT "stock_imports_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_imports" ADD CONSTRAINT "stock_imports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_imports_tenant_hash_idx" ON "stock_imports" USING btree ("tenant_id","file_hash");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_import_fk" FOREIGN KEY ("tenant_id","import_id") REFERENCES "public"."stock_imports"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_movements_import_idx" ON "stock_movements" USING btree ("import_id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_source_ck" CHECK (("stock_movements"."source" = 'import') = ("stock_movements"."import_id" IS NOT NULL) AND ("stock_movements"."import_row" IS NULL OR "stock_movements"."source" = 'import'));