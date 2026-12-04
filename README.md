# Inventia

Inventia es un servicio en la nube (SaaS) de inventario y punto de venta para negocios pequeños: el vendedor cobra desde el celular o el computador del negocio y el dueño ve en la web cuánto vendió, cuánto ganó por lote y qué se le está acabando. La app móvil se publicará como **Inventia**.

**Recomendación central:** construirlo como una sola plataforma multi-tenant (todos los clientes en la misma instalación, datos separados por negocio), no como una instancia por cliente.

**Para quién:** tiendas de barrio, estancos, ferreterías y negocios pequeños con 1 a 5 puntos de venta, en su mayoría no declarantes, que hoy llevan el control en cuaderno, Excel o de memoria. Muchos no tienen computador en el local: el celular del negocio es el canal principal y el computador, un canal opcional más cómodo.

**Problema que resuelve:** el dueño no sabe con certeza qué se vendió, cuánto dinero debería haber en caja, qué productos le dejan margen ni cuándo reponer. Cuando no está en el local, pierde visibilidad.

## Estado del proyecto

Fase 1 en curso. La API se conecta a PostgreSQL y ya permite iniciar sesión (contraseña o PIN) y administrar comercios, puntos de venta, usuarios, asignaciones y dispositivos, con permisos por rol y separación por comercio (RLS). La web y la app móvil ya tienen inicio de sesión y una pantalla de bienvenida.

## Estructura

```
apps/
  api/          API REST (NestJS)
  web/          Aplicación web (Angular)
  mobile/       App móvil Inventia (Angular + Capacitor)
    android/    Proyecto nativo Android
    ios/        Proyecto nativo iOS
  api-e2e/      Pruebas de extremo a extremo de la API
  web-e2e/      Pruebas de extremo a extremo de la web
  mobile-e2e/   Pruebas de extremo a extremo de la app móvil (en navegador)
libs/
  db/             @org/db      Esquema, migraciones, seed y acceso a PostgreSQL
  shared/auth/    @org/auth    Autenticación compartida
  shared/models/  @org/models  Modelos compartidos
  ui/             @org/ui      Componentes de interfaz compartidos
docs/
  postman/      Colección de Postman de la API
docker/
  init.sql      Creación inicial de los usuarios de la base de datos
docker-compose.yml   Servicio de PostgreSQL para desarrollo local
.env.example         Plantilla de variables de entorno
```

## Tecnologías y librerías

| Área                    | Tecnología                                       | Versión               |
| ----------------------- | ------------------------------------------------ | --------------------- |
| Monorepo                | Nx                                               | 24.1                  |
| Gestor de paquetes      | pnpm                                             | 10.23                 |
| Lenguaje                | TypeScript                                       | 6.0                   |
| Web y móvil             | Angular (componentes standalone), SCSS, RxJS     | 22.2                  |
| Móvil nativo            | Capacitor (Android e iOS)                        | 9                     |
| Componentes web         | Angular Material (Material 3)                    | 22.2                  |
| Componentes móviles     | Ionic Angular (modo Material Design)             | 9                     |
| API                     | NestJS sobre Express                             | 12                    |
| Base de datos           | PostgreSQL                                       | 17                    |
| Acceso a datos          | Drizzle ORM                                      | 0.45                  |
| Documentación de la API | Swagger (@nestjs/swagger)                        | 12                    |
| Entorno local           | Docker Compose                                   |                       |
| Compilación             | Angular Build (web y móvil), Webpack (API), Vite |                       |
| Pruebas unitarias       | Vitest                                           | 4                     |
| Pruebas de la API (e2e) | Jest y Axios                                     | Jest 30               |
| Pruebas en navegador    | Playwright                                       |                       |
| Calidad de código       | ESLint, Prettier                                 | ESLint 10, Prettier 3 |

## Requisitos

- Node.js 24.15 o superior dentro de la versión 24
- pnpm 10.23
- Docker con Docker Compose
- Para Android: Android Studio, Android SDK 37 y JDK 21 (Android mínimo: API 26)
- Para iOS: macOS con Xcode (iOS mínimo: 16)

## Instalación

```bash
pnpm install
```

## Variables de entorno

Crea tu archivo `.env` a partir de la plantilla (`-n` evita sobrescribir uno existente):

```bash
cp -n .env.example .env
```

| Variable               | Uso                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `DATABASE_URL_OWNER`   | Conexión con el usuario dueño de la base de datos                                    |
| `DATABASE_URL_APP`     | Conexión con el usuario de la aplicación                                             |
| `JWT_ACCESS_SECRET`    | Secreto para firmar los tokens de acceso; reemplázalo por un valor largo y aleatorio |
| `JWT_ACCESS_TTL`       | Duración del token de acceso                                                         |
| `REFRESH_TTL_DAYS`     | Días de vigencia del token de renovación                                             |
| `SEED_ADMIN_USERNAME`  | Usuario del primer administrador global (seed)                                       |
| `SEED_ADMIN_PASSWORD`  | Contraseña del primer administrador global, mínimo 8 caracteres                      |
| `SEED_ADMIN_FULL_NAME` | Nombre del primer administrador global (opcional)                                    |

El archivo `.env` no se sube al repositorio.

## Levantar la base de datos

Con Docker en ejecución, desde la raíz del proyecto:

```bash
docker compose up -d db
```

PostgreSQL queda disponible en `localhost:5432`, con la base de datos `inventia` y estos usuarios (credenciales solo para desarrollo local):

| Usuario          | Contraseña    | Rol                                                                                 |
| ---------------- | ------------- | ----------------------------------------------------------------------------------- |
| `postgres`       | `postgres`    | Administrador                                                                       |
| `inventia_owner` | `owner_local` | Dueño de la base de datos `inventia`                                                |
| `inventia_app`   | `app_local`   | Usuario de la aplicación; lo usa la API y está sujeto a la seguridad por fila (RLS) |

Comandos útiles:

```bash
docker compose ps                  # estado del contenedor
docker compose logs -f db          # ver los registros
docker compose exec db psql -U postgres -d inventia   # abrir la consola SQL (salir con \q)
docker compose stop db             # detener
docker compose down                # eliminar el contenedor (conserva los datos)
```

### Reiniciar la base de datos desde cero

`docker/init.sql` solo se ejecuta cuando la base de datos se crea por primera vez. Si lo modificas, hay que recrear el volumen.

> **Atención:** el siguiente comando borra todos los datos locales.

```bash
docker compose down -v
docker compose up -d db
```

## Migraciones y primer administrador

Con la base de datos arriba:

```bash
pnpm exec nx run db:migrate   # crea o actualiza las tablas
pnpm exec nx run db:seed      # crea el primer administrador global (SEED_ADMIN_*)
```

Después de cambiar `libs/db/src/schema.ts`, genera la migración con `pnpm exec nx run db:generate`. Cada tabla nueva necesita además su política RLS.

## Levantar la API

```bash
pnpm exec nx serve api
```

Disponible en `http://localhost:3000/api`. El puerto se cambia con la variable de entorno `PORT`.

### Documentación y pruebas manuales

- Swagger: `http://localhost:3000/api/docs` (OpenAPI en `/api/docs-json`).
- Postman: importa [la colección](docs/postman/inventia.postman_collection.json), define `rootUsername` y `rootPassword` en sus variables y ejecuta las carpetas en orden. Crea datos de ejemplo en la base.

### Permisos por rol

| Acción                                             | Administrador global                             | Administrador de comercio                | Vendedor |
| -------------------------------------------------- | ------------------------------------------------ | ---------------------------------------- | -------- |
| Crear, editar y suspender comercios                | Sí                                               | No                                       | No       |
| Consultar comercios y puntos de venta              | Todos                                            | El suyo                                  | No       |
| Crear, editar y suspender puntos de venta          | Sí                                               | No                                       | No       |
| Crear usuarios                                     | Administradores de comercio y vendedores         | Vendedores de su comercio                | No       |
| Modificar usuarios y restablecer contraseñas       | Administradores de comercio y vendedores         | Sus vendedores                           | No       |
| Activar y desactivar usuarios                      | Administradores de comercio y vendedores         | Sus vendedores                           | No       |
| Asignar o reiniciar PIN                            | No                                               | Sus vendedores                           | No       |
| Asignar puntos de venta a vendedores               | Cualquier comercio                               | Su comercio                              | No       |
| Cambiar la tienda de un administrador de comercio  | Sí                                               | No                                       | No       |
| Registrar y revocar dispositivos                   | No (solo consulta)                               | Su comercio                              | No       |
| Configurar el cierre de sesión por inactividad     | El general propio y el de cualquier otro usuario | El de su comercio y el de sus vendedores | No       |
| Ver la pantalla de bienvenida (`GET /api/auth/me`) | Sí                                               | Sí                                       | Sí       |

La configuración de sesión se puede personalizar por usuario o aplicar a todos a la vez; el cambio masivo del administrador global alcanza a todos los comercios. Las contraseñas nuevas requieren mínimo 8 caracteres, una mayúscula y un número. Nadie puede crear administradores globales desde la API. Tras 5 intentos fallidos de contraseña o PIN, el usuario se bloquea 15 minutos. En la app móvil cada usuario, de cualquier rol, puede además activar un PIN personal de 4 dígitos desde Configuración (confirma con su contraseña); a los 5 PIN errados se anula y hay que ingresar con contraseña. Restablecer la contraseña o cambiar de comercio también lo anula.

## Levantar la web

```bash
pnpm exec nx serve web
```

Disponible en `http://localhost:4200`. Para iniciar sesión la API debe estar arriba: el servidor de desarrollo reenvía `/api` a `http://localhost:3000` ([proxy.conf.json](apps/web/proxy.conf.json)). En producción, la web y la API deben publicarse bajo el mismo dominio con esa misma ruta.

La interfaz usa Angular Material (Material 3). Los colores de marca y el tema están en `libs/ui/src/styles`, el logo en `libs/ui/assets` y la lógica de sesión en `@org/auth`.

## Levantar la app móvil

### En el navegador

```bash
pnpm exec nx serve mobile --port=4201
```

Disponible en `http://localhost:4201`. Se usa el puerto 4201 para poder levantarla junto con la web. Con la API arriba, `/api` se reenvía igual que en la web.

### En Android o iOS

1. Compila la app. Para probar contra la API local usa la configuración de desarrollo:

   ```bash
   pnpm exec nx build mobile --configuration=development
   ```

2. Copia la compilación a los proyectos nativos:

   ```bash
   cd apps/mobile
   pnpm exec cap sync
   ```

3. Ejecútala o ábrela en el IDE:

   ```bash
   pnpm exec cap run android     # o: pnpm exec cap open android
   pnpm exec cap run ios         # o: pnpm exec cap open ios
   ```

Repite los pasos 1 y 2 después de cada cambio en el código.

En el teléfono las peticiones salen por la capa nativa de Capacitor (`CapacitorHttp`), así que la API no necesita CORS. La dirección de la API está en `apps/mobile/src/environments`:

- Desarrollo: `localhost:3000` en el simulador de iOS y `10.0.2.2:3000` en el emulador de Android. En un teléfono real, pon la IP de tu computador. En Android, HTTP sin cifrar solo se permite en compilaciones de depuración.
- Producción: **pendiente**. Antes de distribuir la app, define la URL HTTPS en `environment.ts`; sin ella no puede iniciar sesión.

La app usa Ionic en modo Material Design, con los mismos colores de la web.

Datos de la app: nombre `Inventia`, identificador `co.inventia.app`.

## Compilar

```bash
pnpm exec nx run-many -t build
```

El resultado queda en `dist/apps/`.

## Pruebas y calidad

```bash
pnpm exec nx run-many -t lint       # análisis estático
pnpm exec nx test web               # pruebas unitarias de un proyecto
pnpm exec nx e2e api-e2e            # e2e de la API (la levanta; requiere base migrada y seed)

pnpm exec playwright install        # solo la primera vez
pnpm exec nx e2e web-e2e            # e2e de la web
pnpm exec nx e2e mobile-e2e         # e2e de la app móvil
```

## Utilidades de Nx

```bash
pnpm exec nx show projects          # lista los proyectos
pnpm exec nx show project api       # tareas disponibles de un proyecto
pnpm exec nx graph                  # grafo de dependencias
```
