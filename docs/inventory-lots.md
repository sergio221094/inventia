# Inventario por lotes (Fase 1: modelo y reglas)

Código: `libs/db/src/schema.ts`, migraciones `0011`/`0012`, reglas en `libs/db/src/lib/inventory/`.
Pruebas: `pnpm nx run db:test-integration` (Jest contra PostgreSQL; requiere `docker compose up -d db` y migraciones aplicadas).

## Modelo

- **products**: catálogo. `sku` único por comercio, `barcode` único por comercio (parcial, admite nulos), banderas `tracks_lots` y `tracks_expiration`, `attributes` jsonb. **No tiene columna de stock.**
- **inventory_lots**: una tanda **de una sede** (`point_of_sale_id`). `lot_code` único por producto _y sede_ (el mismo código puede existir en dos sedes), `initial_quantity` (total recibido), `current_quantity`, `unit_cost` propio, `manufactured_at`/`expires_at`, `status` (`active | depleted | blocked`), `attributes` jsonb.
- **stock_movements**: bitácora inmutable. `type` (`entry | exit | adjustment`), `quantity_delta` con signo, `quantity_after`, costo del lote al momento, `reason`, `reference`, `created_by`, `point_of_sale_id` (el del lote; una llave compuesta lo garantiza). La API solo tiene SELECT e INSERT.
- Todas llevan `tenant_id`, RLS y llaves foráneas compuestas (lote ↔ producto ↔ sede ↔ comercio).

## Inventario por punto de venta (migración `0015`)

- **El producto es del comercio** (catálogo general); **las existencias son de cada sede**. Cada punto de venta tiene su inventario independiente: lotes, stock, movimientos y salidas FEFO no se mezclan entre sedes.
- Toda **entrada** (`receiveStock`, ingreso por lote de ítems, importación) y toda **salida** exige `pointOfSaleId`: sin él → `POINT_OF_SALE_REQUIRED`; de otro comercio → `POINT_OF_SALE_NOT_FOUND`; las entradas a una sede inactiva → `POINT_OF_SALE_INACTIVE`.
- Las **consultas** aceptan `pointOfSaleId` opcional: con él, stock y lotes de esa sede; sin él, el total del comercio (suma de sedes).
- El código de lote automático (`LOT-AAAAMMDD-NNN`) se numera por producto y sede.
- Migración de datos previos: las existencias existentes pasan al punto de venta más antiguo del comercio; si no tenía ninguno se crea «Sede principal».

## Fecha de ingreso y códigos por unidad (migración `0016`)

- **`stock_movements.entry_date`**: día en que entró la mercancía (por defecto hoy; admite fechas pasadas, nunca futuras → `INVALID_INPUT`). Los movimientos previos conservan el día en que se registraron.
- **`inventory_lot_units`** (opcional): una fila por unidad física etiquetada (`tenant_id`, `product_id`, `point_of_sale_id`, `lot_id`, `unit_barcode`, `status` = `in_stock | sold | damaged`, `movement_id` del ingreso). Solo se llena si el ingreso trae `unitBarcodes`; **un ingreso solo por cantidad no crea filas y es completamente válido**. Una llave compuesta amarra la unidad a su lote, producto, sede y comercio; el código es único por comercio; la API no borra unidades (RLS por comercio).
- **Reglas de `unitBarcodes`** (en `POST /stock/receipts` y en cada ítem del lote de ítems): sin vacíos ni repetidos (`DUPLICATE_UNIT_BARCODE`), no más que `quantity` (`UNITS_EXCEED_QUANTITY`, 400), y ninguno puede existir ya en el comercio (409). Pueden ser menos que la cantidad: el resto queda solo como cantidad.
- **Transacción**: lote (creado o sumado), movimiento de entrada y unidades se guardan juntos; si falla cualquier paso, no queda nada.
- La respuesta del ingreso incluye `units` (vacío si fue solo por cantidad) y el movimiento trae `entryDate`; el lote de ítems suma `unitsCreated`.
- **Pantallas** (web y móvil): Comercio → Punto de venta → Producto → Lote e ingreso. Los campos de producto y de códigos por unidad aceptan la pistola lectora (el lector escribe y envía Enter). La cantidad puede seguir a los códigos escaneados.

- No hay traslados entre sedes todavía (salida en una + entrada en otra, a mano).

## Valor de venta e historial (migración `0017`)

- **`products.sale_price`** `numeric(14,2)`: valor de venta vigente, **del comercio** (el mismo en todas las sedes). Debe ser > 0. Es nulo solo en productos creados antes del campo; la API lo exige al crear (`salePrice`). La web marca esos productos con «Sin valor de venta».
- **`product_price_history`**: bitácora inmutable, una fila por cada valor que ha tenido el producto (incluido el inicial): `sale_price`, `previous_price` (nulo en el primero), `reason` opcional, `changed_by` y `created_at`. Llave compuesta `(tenant_id, product_id)` hacia `products`; RLS por comercio; la API solo puede leer e insertar (sin UPDATE/DELETE), igual que `stock_movements`.
- **Aislado de «modificar producto»**: `PATCH /products/:id` no acepta `salePrice` (400). El único camino es `changeProductPrice`, que bloquea el producto (`FOR UPDATE`), actualiza el vigente e inserta el historial en la misma transacción; un valor igual al actual → `PRICE_UNCHANGED` (409).
- Los lotes conservan su `unit_cost`: costo (por lote) y valor de venta (por producto) son independientes.

## Costo por tanda y margen de ganancia (migración `0018`)

- **Entrada por tanda**: además de `unitCost`, un ingreso puede traer `lotCost` (lo pagado por toda la tanda) y `additionalCosts` (envío, fletes…; por defecto 0). El costo por unidad del lote se calcula como `(lotCost + additionalCosts) / quantity` (4 decimales). Ejemplo: caja de 20 a $360.000 + $10.000 de envío → $18.500 por unidad. No se combinan `unitCost` y `lotCost` (400).
- **`stock_movements.lot_cost` / `additional_costs`** `numeric(14,2)`: el desglose exacto que digitó el usuario (el costo por unidad redondeado no siempre permite reconstruirlo). Nulos si la entrada usó `unitCost` (importaciones, móvil, clientes anteriores). El lote sigue guardando un solo `unit_cost`, con el que se agrupan las tandas y se valoriza el inventario.
- **Margen obligatorio** (`NO_PROFIT_MARGIN`, 409): en toda entrada —web, móvil, lote de ítems e importación (error de la fila, columna `unit_cost`)— el costo por unidad debe ser **menor** que el valor de venta del producto. Sumar a un lote existente también se valida, contra el valor de venta vigente. Los productos sin valor de venta (anteriores al campo) no se pueden verificar y se admiten; la web exige asignarlo antes de ingresar.
- **La ganancia no se guarda**: depende del valor de venta, que cambia con el tiempo; la web la calcula (por unidad y por lote) mientras se digita.

## Reglas

1. **Stock derivado**: `onHand` = suma de `current_quantity` de lotes `active`. `expired` = parte de `onHand` con `expires_at < hoy`; `available = onHand − expired`; `blocked` se informa aparte.
2. **Identidad de un lote** = producto + sede + código. Costo y vencimiento forman parte de esa identidad.
3. **Entrada con código de lote**: si existe y costo/fechas coinciden, suma (`initial` y `current`); si existe con otro costo o fecha → `LOT_CONFLICT` (usa otro código); si no existe, lo crea.
4. **Entrada sin código**: reutiliza un lote _activo_ del mismo producto con igual costo, vencimiento y fabricación; si no hay, crea uno con código `LOT-AAAAMMDD-NNN`. Un lote agotado no se reutiliza sin código.
5. **`current_quantity` llega a 0** → `depleted` (el lote se conserva). Sube de nuevo con una entrada al mismo código o un ajuste positivo → `active`. Un lote bloqueado que llega a 0 pasa a `depleted`. Un lote agotado no se bloquea.
6. **Producto con `tracks_expiration`** sin `expiresAt` → `EXPIRATION_REQUIRED` (también al editar el lote). **Con `tracks_lots`** sin código → `LOT_CODE_REQUIRED`.
7. **Fechas**: formato AAAA-MM-DD válido; vencimiento ≥ fabricación; no se recibe mercancía ya vencida (el día de vencimiento aún es válido).
8. **Salidas**: FEFO (vence antes, sale antes; sin vencimiento al final; luego por antigüedad), pueden repartirse entre lotes, nunca de lotes vencidos o bloqueados, todo o nada (`INSUFFICIENT_STOCK`). Se puede indicar un lote concreto.
9. **Ajustes**: cantidad con signo ≠ 0, motivo obligatorio, nunca dejan el lote en negativo. Se permiten sobre lotes bloqueados (p. ej. retiro del proveedor).
10. **Edición de lote**: solo vencimiento, fabricación y atributos. Costo y cantidades no se editan; las cantidades cambian solo por movimientos.
11. **Atomicidad**: cada operación actualiza el lote y escribe su movimiento en la misma transacción; las entradas y salidas de un producto se serializan con `SELECT … FOR UPDATE` sobre el producto/lotes, y el descuento es un `UPDATE` condicional (`current + delta >= 0`).
12. **Producto con existencias** (activas o bloqueadas) no se desactiva; un producto inactivo no recibe entradas.

## Decisiones a revisar

- Cantidades **enteras** y costos `numeric(14,4)`. Si habrá productos por peso/volumen, hay que pasar cantidades a `numeric(14,3)`.
- Cambiar las banderas de un producto que ya tiene lotes no revalida los lotes existentes.
- El invariante «saldo del lote = suma de sus movimientos» lo garantiza el servicio y lo verifican las pruebas; un trigger en `stock_movements` lo haría imposible de romper desde SQL directo.

# Fase 2: API de catálogo e ingreso de existencias

Swagger: `/api/docs`. Postman: carpeta «7. Catálogo e ingreso de existencias». Pruebas: `apps/api-e2e/src/api/inventory.spec.ts` (`pnpm nx e2e api-e2e`) y `libs/db/tests/inventory/` (`pnpm nx run db:test-integration`).

Los campos JSON van en camelCase: `unitCost`, `lotCode`, `expirationDate`, `manufacturedDate`, `extraAttributes`.

## Permisos

| Operación                                      | Administrador global            | Administrador de comercio | Vendedor |
| ---------------------------------------------- | ------------------------------- | ------------------------- | -------- |
| Listar, detalle, `lookup`                      | sí (indica `tenantId`)          | sí                        | sí       |
| Crear, modificar, activar/desactivar productos | sí (indica `tenantId` al crear) | sí                        | 403      |
| Ingresar existencias (a una sede)              | sí (indica `tenantId`)          | sí                        | 403      |

El administrador de comercio solo opera en su comercio (`tenantId` de otro → 403; productos ajenos → 404).

## Productos

| Método y ruta                                                 | Descripción                                                                                                                                                   |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /products`                                              | Crear. `salePrice` obligatorio (> 0, máx. 2 decimales). SKU y código de barras únicos por comercio (409).                                                    |
| `GET /products?search=&active=&pointOfSaleId=&limit=&offset=` | Busca en nombre, SKU y barcode; orden por nombre; devuelve `items` (con `onHand` de la sede, o del comercio sin `pointOfSaleId`), `total`, `limit`, `offset`. |
| `GET /products/lookup?code=&pointOfSaleId=`                   | Para el lector: `code` se busca como barcode y luego como SKU (también `sku=` o `barcode=`). Devuelve el detalle.                                             |
| `GET /products/:id?includeDepleted=&pointOfSaleId=`           | Producto + `stock` (`onHand`, `expired`, `available`, `blocked`, `activeLots`) + `lots` (FEFO).                                                               |
| `PATCH /products/:id`                                         | Parcial. `barcode: null` lo borra.                                                                                                                            |
| `PATCH /products/:id/status`                                  | `{ "active": false }`; con existencias → 409.                                                                                                                 |
| `PUT /products/:id/price`                                     | `{ "salePrice": 4900, "reason": "…" }`. Cambia el valor de venta y agrega una fila al historial; igual al actual → 409. Solo administradores.                  |
| `GET /products/:id/prices`                                    | Historial de valores, del más reciente al más antiguo: `salePrice`, `previousPrice`, `reason`, `changedByName`, `createdAt`.                                 |
| `PUT /products/:id/image`                                     | multipart: `image` (512×512) y `thumb` (128×128), WebP o JPEG del mismo formato, máx. 120 KB y 24 KB. La API verifica formato, medidas y peso leyendo el archivo, lo guarda en el almacenamiento de archivos y en el producto deja solo la referencia (`imagePath`). Solo administradores. |
| `DELETE /products/:id/image`                                  | Quita la referencia y borra los archivos. Solo administradores.                                                                                                 |
| `GET /media/products/…`                                       | Solo en desarrollo (sin `MEDIA_BASE_URL`): la API sirve la carpeta `MEDIA_DIR` (`uploads/`). Usa la dirección que viene en `image.url` / `image.thumbUrl`. |

## Ingreso de existencias

- `POST /stock/receipts`: un ingreso. `POST /stock/receipts/batch`: de 1 a 200 ítems, **todo o nada**; ambos llevan `pointOfSaleId` (obligatorio: la sede que recibe; en el lote es uno solo para todos los ítems); un fallo responde `Ítem N: …` y no guarda nada.
- Producto: exactamente uno de `productId`, `sku`, `barcode`.
- Lote: `lotId` (suma a ese lote, usa su costo), `lotCode` (suma si existe con el mismo costo/vencimiento, lo crea si no; otro costo/fecha → 409) o ninguno (reutiliza la misma tanda o genera `LOT-AAAAMMDD-NNN`).
- Respuesta por ítem: `{ product, lot, movement, lotCreated }`; el lote de ítems añade `count`, `totalQuantity` y `lotsCreated`.
- Lotes simultáneos: los productos se bloquean en orden de id antes de procesar, así que dos ráfagas con los mismos productos no se interbloquean.

## Errores

`INVALID_INPUT`, `LOT_CODE_REQUIRED`, `EXPIRATION_REQUIRED`, `LOT_EXPIRED` → 400; `PRODUCT_NOT_FOUND`, `LOT_NOT_FOUND` → 404; el resto (`DUPLICATE_*`, `LOT_CONFLICT`, `LOT_BLOCKED`, `PRODUCT_INACTIVE`, `PRODUCT_HAS_STOCK`, `INSUFFICIENT_STOCK`) → 409.

## Pendiente / a revisar

- Sin clave de idempotencia: reenviar un ingreso por un reintento de red suma dos veces.
- Salidas, ajustes y consulta de movimientos todavía no tienen endpoint (existen en la librería de la Fase 1).
- Un vendedor no puede ingresar existencias; si el escaneo en tienda lo harán vendedores, basta con cambiar `NO_SELLERS` en `stock.controller.ts`.

# Fase 3: importación masiva

Ver [stock-import.md](stock-import.md): plantilla de columnas, vista previa (`POST /stock/imports/preview`), importación transaccional (`POST /stock/imports`), historial y archivos de ejemplo en `docs/examples/`. Los movimientos importados llevan `source = 'import'`, `import_id` e `import_row`.

## Imágenes de productos

- En la base solo queda la referencia: `products.image_path` = `products/<comercio>/<producto>/<nombre aleatorio>.webp` (o `.jpg`). La miniatura es la misma ruta con `-thumb` antes de la extensión.
- El nombre es aleatorio (128 bits) y cambia con cada imagen: no se adivina y se guarda en caché sin caducidad. Al reemplazar o quitar la imagen se borran los archivos anteriores.
- Los archivos los maneja `MediaStorage` (`apps/api/src/app/media/media-storage.ts`). Hoy, `LocalMediaStorage` los escribe en `MEDIA_DIR` (por defecto `uploads/`, ignorada por git) y la API los sirve en `/api/media/…`.
- Producción: definir `MEDIA_BASE_URL` (URL pública del bucket o CDN) hace que la API devuelva URL absolutas y deje de servir la carpeta. Para escribir en el bucket se registra otra implementación de `MediaStorage` (S3, R2…) en `app.module.ts`.
