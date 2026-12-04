-- RLS para la configuración de sesión. Quién puede modificarla lo decide la API.

ALTER TABLE session_settings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON session_settings TO inventia_app;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON session_settings
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
