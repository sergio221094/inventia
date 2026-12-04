DROP FUNCTION auth_find_device(text);
--> statement-breakpoint
-- Cambia lo que devuelve, así que hay que crearla de nuevo.
DROP FUNCTION auth_find_refresh_token(text);
--> statement-breakpoint
CREATE FUNCTION auth_find_refresh_token(p_token_hash text)
RETURNS TABLE (id uuid, tenant_id uuid, user_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT r.id, r.tenant_id, r.user_id
  FROM refresh_tokens r
  WHERE r.token_hash = p_token_hash
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION auth_find_refresh_token(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth_find_refresh_token(text) TO inventia_app;
