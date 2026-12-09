<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

# General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax

<!-- nx configuration end-->

# Guía de diseño UI (web)

Toda pantalla interna de `apps/web` debe verse como el Login: limpia, clara y con la misma identidad. Estas reglas ya están implementadas de forma centralizada; **úsalas en vez de reinventarlas**.

## Dónde vive cada cosa

- Colores de marca: `libs/ui/src/styles/_tokens.scss` (compartido con la app móvil). No escribas hex nuevos en componentes si existe un token o variable `--inv-*` / `--mat-sys-*`.
- Tokens de componentes Material (botones, campos, tarjetas) y utilidades globales (`.back-link`, `.banner`): `apps/web/src/styles.scss`.
- Marco (sidebar y topbar): `apps/web/src/app/shell/shell.scss`.
- Estilos compartidos de listados y formularios: `apps/web/src/app/users/users.scss` (lo reutilizan usuarios, comercios, puntos de venta y configuraciones con `styleUrl: '../users/users.scss'`). Para formularios de creación, ver `users/create-user.scss`.

## Paleta

| Uso | Valor |
| --- | --- |
| Fondo de la app | `#F4F6F9` (`--inv-background`), nunca gris oscuro |
| Superficies / tarjetas | `#FFFFFF` |
| Acento primario (acciones, foco, activo, enlaces) | `#2563EB`; hover/texto fuerte `#1D4ED8` |
| Éxito / requisito cumplido | `#10B981`; texto sobre fondo claro `#047857` |
| Advertencia | ámbar, `--inv-warning-*` |
| Error | `--mat-sys-error`, fondo `--inv-error-soft` |
| Título / texto principal | `#0F172A` |
| Texto secundario / ayudas | `#64748B` |
| Bordes de campo / separadores | `#CBD5E1` / `#E2E8F0` |

El verde y el ámbar base no alcanzan contraste 4.5:1 como texto sobre claro: usa las variantes `*-strong`.

## Tipografía

Roboto (la del Login), sin cambiar de fuente. Títulos `h1` 1.5rem bold; `h2` 1.05–1.1rem semibold; labels y botones medium/semibold; cuerpo regular.

## Superficies y layout

- Tarjetas: `<mat-card appearance="outlined">` (los tokens globales la vuelven blanca, radio 16px, sombra difusa, sin borde duro). Padding interior 24px; no lo sobrescribas.
- Contenido centrado, `max-width: 768px` (lo da el shell; los listados usan 1200px con `page-wide`). No pongas `max-width` propios en formularios: ocupan el ancho de la tarjeta.
- Separación vertical entre campos de formulario: `gap: 20px` en el `<form>`. Entre bloques de página (título → tarjeta): 20px.
- Sidebar blanco; ítem activo con `routerLinkActive` + `[activated]` (fondo azul suave, texto azul, barra de acento a la izquierda). Topbar blanco fijo, solo con el botón de menú y el logo. "Cerrar sesión" vive al final del menú lateral (con ícono de candado), igual que en la móvil; el botón de menú se muestra a todos los roles.

## Formularios

- `mat-form-field appearance="outline"`: 44px de alto, radio 10px, borde `#CBD5E1`, foco azul de 2px. Etiqueta flotante (`mat-label`), igual que el Login. No cambies alto ni radio por pantalla.
- Errores de validación con `<mat-error>`; ayudas con `<mat-hint>`.
- Requisitos de contraseña: componente `app-new-password-fields` (círculo gris que pasa a verde con ✓ al cumplirse). Reutilízalo, no lo dupliques.

## Botones

- Una sola forma en toda la app: **pill** (`rounded-full`), 44px, texto semibold.
- Acción principal: `matButton="filled"` (azul). Secundaria/cancelar/reintentar de formulario: `matButton="outlined"`. Una sola acción principal por bloque.
- Navegación hacia atrás: `<a class="back-link" routerLink="…">← Destino</a>` como primer elemento de la página.

## Mensajes de estado

Nunca texto plano para éxito/error. Usa el banner con ícono:

```html
<p class="banner banner--success" role="status">Cambios guardados.</p>
<p class="banner banner--error" role="alert">{{ error() }}</p>
<p class="banner banner--info" role="status">Aún no hay comercios.</p>
```

- Éxito/error van arriba del botón de envío dentro del formulario; los de carga de página, bajo el encabezado.
- Mantén `role="alert"` para errores y `role="status"` para éxito/info (accesibilidad).
- "Cargando…" y listas vacías pueden quedar como `<p role="status">` simple.
- Confirmaciones destructivas (suspender, aplicar a todos): panel ámbar suave con `role="group"` y botones Confirmar (filled) / Cancelar (outlined).

## Listados

Estructura (ver `users/user-list.html`, `tenants/tenant-list.html`):

1. `<app-list-header>` (título + botón de crear).
2. Fila `.toolbar`: buscador `mat-form-field.search` con ícono de lupa (`matPrefix`, `subscriptSizing="dynamic"`) y a la derecha `.count` ("N usuarios encontrados", con singular/plural).
3. `<ul class="list">`: **grilla responsive** (`auto-fill`, columnas de mínimo 340px; se ajusta sola al ancho) de tarjetas del mismo alto: `.item` = `.avatar` (círculo azul suave con ícono de la entidad) + `.info` (nombre `h2`, datos `.muted.details`, chip de estado `.chip`) + `.actions`.
4. Pie `.summary`: "Mostrando N de M …".

Las páginas de listado deben declarar `host: { class: 'page-wide' }` en el componente: el shell amplía entonces el contenedor de 768px a 1200px (regla `main:has(.page-wide)` en `styles.scss`). Los formularios y páginas de detalle NO lo llevan y se quedan angostos.

- Estado: `.chip` (verde, punto + texto "Activo"); `.chip--off` para Suspendido/Inactivo, `.chip--info` (azul) y `.chip--neutral` (gris) para estados no binarios, como Personalizada/General. No uses "Estado: …" en texto plano.
- Acciones de tarjeta: `matButton="outlined"` con ícono (`matButtonIcon`, 18px) y color semántico: `.btn-edit` (azul, Modificar y similares), `.btn-danger` (rojo, Suspender), `.btn-success` (verde, Reactivar). `app-suspend-button` ya lo resuelve.

## Checklist para una pantalla nueva

1. `back-link` + `h1` arriba; contenido dentro de `mat-card`.
2. `styleUrl: '../users/users.scss'` (o `create-user.scss` si es solo formulario de creación).
3. Campos outline, un botón `filled` y, si aplica, uno `outlined`.
4. Éxito y error con `.banner`.
5. Sin hex nuevos ni tamaños de botón/campo propios.
6. Probar a 360px de ancho: nada debe desbordarse.

## Guía de diseño UI (móvil, Ionic)

La app `apps/mobile` usa el mismo lenguaje visual (paleta, radios, pill, banners) traducido a Ionic. Las reglas de arriba aplican; estas son las diferencias:

- **Estilos globales** en `apps/mobile/src/styles.scss`: barra superior blanca con título navy y línea sutil, `ion-card` blanca de 16px con sombra, `ion-button` pill semibold de 44px (36px con `size="small"`), campos `fill="outline"` de 56px (alto que Ionic necesita para la etiqueta flotante) con radio 10px y foco azul, buscador blanco redondeado. `ion-input` e `ion-searchbar` son componentes *scoped*: sus estilos por defecto llevan una clase y ganan a un selector de elemento, por eso las reglas globales usan `.md.md` para subir la especificidad. Variables de marca `--inv-*` en `libs/ui/src/styles/_ionic.scss`.
- **Estilos de página** en `apps/mobile/src/app/page.scss` (`styleUrl: '../page.scss'`): `h1`, `.item > .info + .actions`, `.state`, `.empty`, `.hint`.
- **Banners**: clases `message` (éxito) y `message message--error` (error), con ícono incluido. Mismo significado que `.banner--success` / `.banner--error` de la web.
- **Menú lateral**: blanco; la opción activa lleva `menu-active` (fondo azul suave, texto azul, barra de acento).
- **Barra de estado nativa**: iconos oscuros en todas las pantallas excepto el Login (fondo azul), cambia en `app.ts`.
- El Login es la referencia visual: no lo rediseñes sin cambiar también la web.
- **Listados**: misma estructura que la web (avatar, chip de estado `.chip`, contador `.count`, pie `.summary`, botones outline con ícono y color `.btn-edit` / `.btn-danger` / `.btn-success`), dentro de `<div class="grid">`: una columna en teléfono y varias en tablet. Las acciones van en una fila bajo los datos.
- **Selectores con muchas opciones** (comercios, puntos de venta): usa `<app-searchable-select>` (`apps/mobile/src/app/shared/searchable-select.ts`) en vez de `ion-select`. Funciona con `formControlName`, abre una hoja con buscador y admite `[multiple]="true"`. `ion-select` queda para listas cortas y fijas (p. ej. el rol).
