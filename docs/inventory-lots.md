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
| `POST /products`                                              | Crear. SKU y código de barras únicos por comercio (409).                                                                                                      |
| `GET /products?search=&active=&pointOfSaleId=&limit=&offset=` | Busca en nombre, SKU y barcode; orden por nombre; devuelve `items` (con `onHand` de la sede, o del comercio sin `pointOfSaleId`), `total`, `limit`, `offset`. |
| `GET /products/lookup?code=&pointOfSaleId=`                   | Para el lector: `code` se busca como barcode y luego como SKU (también `sku=` o `barcode=`). Devuelve el detalle.                                             |
| `GET /products/:id?includeDepleted=&pointOfSaleId=`           | Producto + `stock` (`onHand`, `expired`, `available`, `blocked`, `activeLots`) + `lots` (FEFO).                                                               |
| `PATCH /products/:id`                                         | Parcial. `barcode: null` lo borra.                                                                                                                            |
| `PATCH /products/:id/status`                                  | `{ "active": false }`; con existencias → 409.                                                                                                                 |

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
