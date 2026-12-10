ALTER TABLE "stock_movements" ADD COLUMN "lot_cost" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "additional_costs" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_lot_cost_ck" CHECK (("stock_movements"."lot_cost" IS NULL AND "stock_movements"."additional_costs" IS NULL)
        OR ("stock_movements"."type" = 'entry' AND "stock_movements"."lot_cost" >= 0 AND "stock_movements"."additional_costs" >= 0));