-- RLS para la bitácora de importaciones de existencias.

ALTER TABLE stock_imports ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- La API inserta el registro al empezar y actualiza sus totales al terminar; no se borra.
REVOKE DELETE, TRUNCATE ON stock_imports FROM inventia_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON stock_imports TO inventia_app;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON stock_imports
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
