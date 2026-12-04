-- RLS para el PIN personal de la app móvil.

ALTER TABLE user_device_pins ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON user_device_pins TO inventia_app;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON user_device_pins
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
--> statement-breakpoint

-- Antes de autenticarse no se conoce el comercio.
CREATE FUNCTION auth_find_device_pin(p_token_hash text)
RETURNS TABLE (id uuid, tenant_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.id, p.tenant_id
  FROM user_device_pins p
  WHERE p.token_hash = p_token_hash
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION auth_find_device_pin(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth_find_device_pin(text) TO inventia_app;
