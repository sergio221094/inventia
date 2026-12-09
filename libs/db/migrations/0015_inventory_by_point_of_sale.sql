ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_lot_fk";--> statement-breakpoint
ALTER TABLE "inventory_lots" DROP CONSTRAINT "inventory_lots_product_code_uq";--> statement-breakpoint
ALTER TABLE "inventory_lots" DROP CONSTRAINT "inventory_lots_tenant_product_id_uq";--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD COLUMN "point_of_sale_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_imports" ADD COLUMN "point_of_sale_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "point_of_sale_id" uuid;--> statement-breakpoint
-- Datos previos al cambio: el inventario era del comercio. Se asigna a su punto de
-- venta más antiguo; un comercio con existencias pero sin ningún punto de venta
-- recibe antes una "Sede principal" para no perder esas existencias.
INSERT INTO "points_of_sale" ("tenant_id", "name")
SELECT DISTINCT x."tenant_id", 'Sede principal'
FROM (
  SELECT "tenant_id" FROM "inventory_lots"
  UNION SELECT "tenant_id" FROM "stock_imports"
) x
WHERE NOT EXISTS (SELECT 1 FROM "points_of_sale" p WHERE p."tenant_id" = x."tenant_id");--> statement-breakpoint
UPDATE "inventory_lots" l SET "point_of_sale_id" = (
  SELECT p."id" FROM "points_of_sale" p WHERE p."tenant_id" = l."tenant_id"
  ORDER BY p."created_at", p."id" LIMIT 1
);--> statement-breakpoint
UPDATE "stock_movements" m SET "point_of_sale_id" = l."point_of_sale_id"
  FROM "inventory_lots" l WHERE l."id" = m."lot_id";--> statement-breakpoint
UPDATE "stock_imports" i SET "point_of_sale_id" = (
  SELECT p."id" FROM "points_of_sale" p WHERE p."tenant_id" = i."tenant_id"
  ORDER BY p."created_at", p."id" LIMIT 1
);--> statement-breakpoint
ALTER TABLE "inventory_lots" ALTER COLUMN "point_of_sale_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_imports" ALTER COLUMN "point_of_sale_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ALTER COLUMN "point_of_sale_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_product_code_uq" UNIQUE("tenant_id","product_id","point_of_sale_id","lot_code");--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_tenant_product_id_uq" UNIQUE("tenant_id","product_id","point_of_sale_id","id");--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_pos_fk" FOREIGN KEY ("tenant_id","point_of_sale_id") REFERENCES "public"."points_of_sale"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_imports" ADD CONSTRAINT "stock_imports_pos_fk" FOREIGN KEY ("tenant_id","point_of_sale_id") REFERENCES "public"."points_of_sale"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_lot_fk" FOREIGN KEY ("tenant_id","product_id","point_of_sale_id","lot_id") REFERENCES "public"."inventory_lots"("tenant_id","product_id","point_of_sale_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inventory_lots_pos_idx" ON "inventory_lots" USING btree ("point_of_sale_id","product_id");--> statement-breakpoint
CREATE INDEX "stock_movements_pos_idx" ON "stock_movements" USING btree ("point_of_sale_id","created_at");
