CREATE TYPE "public"."lot_status" AS ENUM('active', 'depleted', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."stock_movement_type" AS ENUM('entry', 'exit', 'adjustment');--> statement-breakpoint
CREATE TABLE "inventory_lots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"lot_code" text NOT NULL,
	"initial_quantity" integer NOT NULL,
	"current_quantity" integer NOT NULL,
	"unit_cost" numeric(14, 4) NOT NULL,
	"manufactured_at" date,
	"expires_at" date,
	"status" "lot_status" DEFAULT 'active' NOT NULL,
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_lots_product_code_uq" UNIQUE("tenant_id","product_id","lot_code"),
	CONSTRAINT "inventory_lots_tenant_product_id_uq" UNIQUE("tenant_id","product_id","id"),
	CONSTRAINT "inventory_lots_code_ck" CHECK (btrim("inventory_lots"."lot_code") <> ''),
	CONSTRAINT "inventory_lots_initial_qty_ck" CHECK ("inventory_lots"."initial_quantity" > 0),
	CONSTRAINT "inventory_lots_current_qty_ck" CHECK ("inventory_lots"."current_quantity" >= 0),
	CONSTRAINT "inventory_lots_cost_ck" CHECK ("inventory_lots"."unit_cost" >= 0),
	CONSTRAINT "inventory_lots_dates_ck" CHECK ("inventory_lots"."manufactured_at" IS NULL OR "inventory_lots"."expires_at" IS NULL OR "inventory_lots"."expires_at" >= "inventory_lots"."manufactured_at"),
	CONSTRAINT "inventory_lots_depleted_ck" CHECK (("inventory_lots"."current_quantity" = 0) = ("inventory_lots"."status" = 'depleted')),
	CONSTRAINT "inventory_lots_attributes_ck" CHECK (jsonb_typeof("inventory_lots"."attributes") = 'object')
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"barcode" text,
	"name" text NOT NULL,
	"description" text,
	"unit" text DEFAULT 'unit' NOT NULL,
	"tracks_expiration" boolean DEFAULT false NOT NULL,
	"tracks_lots" boolean DEFAULT false NOT NULL,
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_tenant_sku_uq" UNIQUE("tenant_id","sku"),
	CONSTRAINT "products_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "products_sku_ck" CHECK ("products"."sku" = btrim("products"."sku") AND "products"."sku" <> ''),
	CONSTRAINT "products_barcode_ck" CHECK ("products"."barcode" IS NULL OR ("products"."barcode" = btrim("products"."barcode") AND "products"."barcode" <> '')),
	CONSTRAINT "products_name_ck" CHECK (btrim("products"."name") <> ''),
	CONSTRAINT "products_attributes_ck" CHECK (jsonb_typeof("products"."attributes") = 'object')
);
--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"type" "stock_movement_type" NOT NULL,
	"quantity_delta" integer NOT NULL,
	"quantity_after" integer NOT NULL,
	"unit_cost" numeric(14, 4) NOT NULL,
	"reason" text,
	"reference" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_movements_delta_ck" CHECK (("stock_movements"."type" = 'entry' AND "stock_movements"."quantity_delta" > 0)
        OR ("stock_movements"."type" = 'exit' AND "stock_movements"."quantity_delta" < 0)
        OR ("stock_movements"."type" = 'adjustment' AND "stock_movements"."quantity_delta" <> 0)),
	CONSTRAINT "stock_movements_after_ck" CHECK ("stock_movements"."quantity_after" >= 0),
	CONSTRAINT "stock_movements_cost_ck" CHECK ("stock_movements"."unit_cost" >= 0),
	CONSTRAINT "stock_movements_adjustment_reason_ck" CHECK ("stock_movements"."type" <> 'adjustment' OR btrim(coalesce("stock_movements"."reason", '')) <> '')
);
--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "public"."products"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_lot_fk" FOREIGN KEY ("tenant_id","product_id","lot_id") REFERENCES "public"."inventory_lots"("tenant_id","product_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inventory_lots_product_idx" ON "inventory_lots" USING btree ("product_id","status");--> statement-breakpoint
CREATE INDEX "inventory_lots_lot_code_idx" ON "inventory_lots" USING btree ("tenant_id","lot_code");--> statement-breakpoint
CREATE INDEX "inventory_lots_fefo_idx" ON "inventory_lots" USING btree ("product_id","expires_at","created_at") WHERE "inventory_lots"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "products_tenant_barcode_uq" ON "products" USING btree ("tenant_id","barcode") WHERE "products"."barcode" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "stock_movements_product_idx" ON "stock_movements" USING btree ("product_id","created_at");--> statement-breakpoint
CREATE INDEX "stock_movements_lot_idx" ON "stock_movements" USING btree ("lot_id","created_at");--> statement-breakpoint
CREATE INDEX "stock_movements_tenant_idx" ON "stock_movements" USING btree ("tenant_id");