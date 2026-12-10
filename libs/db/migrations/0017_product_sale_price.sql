CREATE TABLE "product_price_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"sale_price" numeric(14, 2) NOT NULL,
	"previous_price" numeric(14, 2),
	"reason" text,
	"changed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_price_history_price_ck" CHECK ("product_price_history"."sale_price" > 0)
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "sale_price" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "product_price_history" ADD CONSTRAINT "product_price_history_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_price_history" ADD CONSTRAINT "product_price_history_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "public"."products"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_price_history_product_idx" ON "product_price_history" USING btree ("product_id","created_at");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_sale_price_ck" CHECK ("products"."sale_price" IS NULL OR "products"."sale_price" > 0);--> statement-breakpoint
-- RLS del historial de valores: cada fila pertenece a un comercio.
ALTER TABLE "product_price_history" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Bitácora inmutable para la API: solo se lee y se inserta (como stock_movements).
REVOKE UPDATE, DELETE, TRUNCATE ON "product_price_history" FROM inventia_app;--> statement-breakpoint
GRANT SELECT, INSERT ON "product_price_history" TO inventia_app;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "product_price_history"
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
