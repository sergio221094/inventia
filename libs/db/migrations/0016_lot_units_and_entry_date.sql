CREATE TYPE "public"."lot_unit_status" AS ENUM('in_stock', 'sold', 'damaged');--> statement-breakpoint
CREATE TABLE "inventory_lot_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"point_of_sale_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"unit_barcode" text NOT NULL,
	"status" "lot_unit_status" DEFAULT 'in_stock' NOT NULL,
	"movement_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_lot_units_barcode_uq" UNIQUE("tenant_id","unit_barcode"),
	CONSTRAINT "inventory_lot_units_barcode_ck" CHECK ("inventory_lot_units"."unit_barcode" = btrim("inventory_lot_units"."unit_barcode") AND "inventory_lot_units"."unit_barcode" <> '')
);
--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "entry_date" date DEFAULT CURRENT_DATE NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory_lot_units" ADD CONSTRAINT "inventory_lot_units_movement_id_stock_movements_id_fk" FOREIGN KEY ("movement_id") REFERENCES "public"."stock_movements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_lot_units" ADD CONSTRAINT "inventory_lot_units_lot_fk" FOREIGN KEY ("tenant_id","product_id","point_of_sale_id","lot_id") REFERENCES "public"."inventory_lots"("tenant_id","product_id","point_of_sale_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inventory_lot_units_lot_idx" ON "inventory_lot_units" USING btree ("lot_id","status");--> statement-breakpoint
CREATE INDEX "inventory_lot_units_pos_idx" ON "inventory_lot_units" USING btree ("point_of_sale_id","product_id");--> statement-breakpoint
-- Los movimientos previos conservan el día en que se registraron.
UPDATE "stock_movements" SET "entry_date" = ("created_at" AT TIME ZONE 'UTC')::date;--> statement-breakpoint
-- RLS de las unidades: cada fila pertenece a un comercio, como el resto del inventario.
ALTER TABLE "inventory_lot_units" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Las unidades se crean y cambian de estado; no se borran desde la API.
REVOKE DELETE, TRUNCATE ON "inventory_lot_units" FROM inventia_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "inventory_lot_units" TO inventia_app;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "inventory_lot_units"
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
