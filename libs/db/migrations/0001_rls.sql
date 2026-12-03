-- 0001_rls.sql
-- Seguridad por fila (RLS) para la fase 1 de Inventia.
-- Se aplica con inventia_owner (dueño de las tablas).
-- inventia_owner NO queda sujeto a RLS (es el dueño y no usamos FORCE);
-- inventia_app, el usuario con el que se conecta la API, SÍ.

-- ---------- Permisos básicos para la API ----------

GRANT USAGE ON SCHEMA public TO inventia_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE
  ON tenants, points_of_sale, users, user_points_of_sale
  TO inventia_app;
--> statement-breakpoint
-- Tablas futuras creadas por inventia_owner también serán accesibles para la API
-- (cada tabla nueva igual necesita su propia política RLS).
ALTER DEFAULT PRIVILEGES FOR ROLE inventia_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO inventia_app;
--> statement-breakpoint

-- ---------- Funciones auxiliares de contexto ----------
-- La API fija estos valores al inicio de cada transacción:
--   SELECT set_config('app.tenant_id', '<uuid>', true);
--   SELECT set_config('app.platform_admin', 'on', true);   -- solo administrador global

CREATE FUNCTION app_tenant_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.tenant_id', true), '')::uuid
$$;
--> statement-breakpoint
CREATE FUNCTION app_is_platform_admin() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.platform_admin', true), '') = 'on'
$$;
--> statement-breakpoint

-- ---------- Activar RLS ----------

ALTER TABLE tenants             ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE points_of_sale      ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE users               ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE user_points_of_sale ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- ---------- Políticas ----------

-- Un comercio solo se ve a sí mismo; el administrador global ve todos.
CREATE POLICY tenant_isolation ON tenants
  USING      (id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (app_is_platform_admin());   -- solo el administrador global crea o edita comercios
--> statement-breakpoint
CREATE POLICY tenant_isolation ON points_of_sale
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
--> statement-breakpoint
-- Los usuarios con tenant_id nulo (administradores globales) solo los ve otro administrador global.
CREATE POLICY tenant_isolation ON users
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
--> statement-breakpoint
CREATE POLICY tenant_isolation ON user_points_of_sale
  USING      (tenant_id = app_tenant_id() OR app_is_platform_admin())
  WITH CHECK (tenant_id = app_tenant_id() OR app_is_platform_admin());
--> statement-breakpoint

-- ---------- Funciones de login ----------
-- Antes de autenticarse no se conoce el comercio, así que RLS ocultaría al usuario.
-- Estas funciones corren con los permisos de inventia_owner (SECURITY DEFINER)
-- y exponen solo lo necesario para validar credenciales.

CREATE FUNCTION auth_find_user(p_username text)
RETURNS TABLE (
  id uuid, tenant_id uuid, role user_role, full_name text, password_hash text,
  active boolean, failed_attempts integer, locked_until timestamptz, tenant_active boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.tenant_id, u.role, u.full_name, u.password_hash,
         u.active, u.failed_attempts, u.locked_until,
         coalesce(t.status = 'active', true) AS tenant_active
  FROM users u
  LEFT JOIN tenants t ON t.id = u.tenant_id
  WHERE u.username = lower(p_username)
$$;
--> statement-breakpoint
-- Suma un intento fallido y bloquea 15 minutos al llegar a 5. Devuelve los intentos acumulados.
CREATE FUNCTION auth_register_failed_login(p_user_id uuid)
RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE users
     SET failed_attempts = failed_attempts + 1,
         locked_until = CASE WHEN failed_attempts + 1 >= 5
                             THEN now() + interval '15 minutes'
                             ELSE locked_until END,
         updated_at = now()
   WHERE id = p_user_id
  RETURNING failed_attempts
$$;
--> statement-breakpoint
CREATE FUNCTION auth_register_successful_login(p_user_id uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE users
     SET failed_attempts = 0, locked_until = NULL, updated_at = now()
   WHERE id = p_user_id
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION auth_find_user(text), auth_register_failed_login(uuid),
  auth_register_successful_login(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth_find_user(text), auth_register_failed_login(uuid),
  auth_register_successful_login(uuid) TO inventia_app;
