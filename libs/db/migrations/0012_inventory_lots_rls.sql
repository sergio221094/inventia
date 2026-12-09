-- RLS para el inventario por lotes. Cada fila pertenece a un comercio.

ALTER TABLE products        ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE inventory_lots  ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON products, inventory_lots TO inventia_app;
--> statement-breakpoint
-- La bitácora es inmutable para la API: solo se lee y se inserta.
-- (Las tablas nuevas heredan DML completo por ALTER DEFAULT PRIVILEGES; se retira aquí.)
REVOKE UPDATE, DELETE, TRUNCATE ON stock_movements FROM inventia_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON stock_movements TO inventia_app;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON products
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
--> statement-breakpoint
CREATE POLICY tenant_isolation ON inventory_lots
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
--> statement-breakpoint
CREATE POLICY tenant_isolation ON stock_movements
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
