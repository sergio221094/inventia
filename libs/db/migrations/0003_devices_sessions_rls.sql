-- RLS y funciones previas al login para dispositivos y sesiones.

ALTER TABLE devices        ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON devices, refresh_tokens TO inventia_app;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON devices
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
--> statement-breakpoint
CREATE POLICY tenant_isolation ON refresh_tokens
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
--> statement-breakpoint

-- Igual que auth_find_user: antes de autenticarse no se conoce el comercio.
CREATE FUNCTION auth_find_device(p_token_hash text)
RETURNS TABLE (id uuid, tenant_id uuid, revoked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT d.id, d.tenant_id, d.revoked_at IS NOT NULL
  FROM devices d
  WHERE d.token_hash = p_token_hash
$$;
--> statement-breakpoint
CREATE FUNCTION auth_find_refresh_token(p_token_hash text)
RETURNS TABLE (id uuid, tenant_id uuid, user_id uuid, device_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT r.id, r.tenant_id, r.user_id, r.device_id
  FROM refresh_tokens r
  WHERE r.token_hash = p_token_hash
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION auth_find_device(text), auth_find_refresh_token(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth_find_device(text), auth_find_refresh_token(text) TO inventia_app;
