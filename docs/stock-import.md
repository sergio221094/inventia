# Importación masiva de existencias (Excel / CSV)

Sirve para dar entrada a muchos productos de una sola vez, por ejemplo al registrar una factura de compra o el inventario inicial de una tienda. **Cada fila del archivo es una entrada de mercancía**: equivale a un ingreso manual (`POST /stock/receipts`) y sigue las mismas reglas de lotes.

## Flujo

1. **Descarga la plantilla**: `GET /stock/imports/template` (`.xlsx`, o `?format=csv`; con `?examples=true` trae filas de muestra).
2. **Llénala** con una fila por entrada de mercancía.
3. **Valida** el archivo, sin guardar nada: `POST /stock/imports/preview`. Devuelve fila por fila qué es válido y qué no, con número de fila, columna y motivo.
4. **Corrige** lo que indique el reporte y vuelve a validar.
5. **Importa**: `POST /stock/imports`. Se aplica todo en una sola transacción.

## Archivos de ejemplo

| Archivo                                                                                     | Para qué                                                                                                                  |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [importacion-existencias-ejemplo.xlsx](examples/importacion-existencias-ejemplo.xlsx)       | Libro de Excel listo para llenar: hoja **Existencias** (la que se importa) con filas de muestra y hoja **Instrucciones**. |
| [importacion-existencias-ejemplo.csv](examples/importacion-existencias-ejemplo.csv)         | El mismo ejemplo en CSV.                                                                                                  |
| [importacion-existencias-con-errores.csv](examples/importacion-existencias-con-errores.csv) | Un archivo con errores a propósito, para ver cómo los reporta la vista previa.                                            |

Los ejemplos usan los productos `IMP-LECHE-1L`, `IMP-YOGUR-200G` (maneja lote y vencimiento) e `IMP-ARROZ-1KG`. La carpeta «8. Importación masiva» de la [colección de Postman](postman/inventia.postman_collection.json) los crea y recorre todo el flujo.

## Columnas

Los encabezados no distinguen mayúsculas ni tildes, y pueden ir en cualquier orden. También se reconocen nombres en español (`cantidad`, `costo`, `lote`, `vencimiento`, `código de barras`, `referencia`…). Las columnas que no sean de la plantilla se ignoran y se informan en `ignoredColumns`.

| Columna             | ¿Obligatoria?                     | Formato                                              | Ejemplo                                               |
| ------------------- | --------------------------------- | ---------------------------------------------------- | ----------------------------------------------------- |
| `sku`               | `sku` **o** `barcode`             | Texto, hasta 64 caracteres                           | `IMP-LECHE-1L`                                        |
| `barcode`           | `sku` **o** `barcode`             | Texto, hasta 64 caracteres                           | `7709990000011`                                       |
| `lot_code`          | Si el producto maneja lotes       | Texto, hasta 64 caracteres                           | `L-2026-045`                                          |
| `quantity`          | **Sí**                            | Entero de 1 a 1.000.000                              | `24`                                                  |
| `unit_cost`         | **Sí**                            | Número ≥ 0, hasta 4 decimales (punto o coma decimal) | `2500.50`                                             |
| `expiration_date`   | Si el producto maneja vencimiento | `AAAA-MM-DD` o `DD/MM/AAAA`                          | `2030-06-30`                                          |
| `manufactured_date` | No                                | `AAAA-MM-DD` o `DD/MM/AAAA`                          | `2026-11-20`                                          |
| `extra_attributes`  | No                                | JSON, o `clave=valor\|clave=valor`                   | `{"proveedor":"ACME"}` · `marca=Diana\|origen=Tolima` |
| `reference`         | No                                | Texto, hasta 120 caracteres                          | `FAC-1024`                                            |

Reglas de lectura:

- **Producto**: si das `sku` y `barcode` en la misma fila, deben ser del mismo producto.
- **Fechas**: con barras o guiones se lee **día primero** (`05/01/2031` es el 5 de enero). En Excel puedes usar celdas de fecha normales.
- **Números**: sin separador de miles (`2500,50` sí; `2.500,50` no).
- **Atributos**: se guardan en el lote, solo cuando la fila lo **crea**. No pueden pasar de 4.000 caracteres.
- **Filas vacías** se saltan; el número de fila que se informa es el de la fila en el archivo (el encabezado es la fila 1).

## Qué pasa con cada fila (lotes)

Es exactamente la regla del ingreso manual:

- **Con `lot_code`**: si el lote existe y el costo y las fechas coinciden, **suma** unidades; si no existe, **lo crea**. Si existe con otro costo o vencimiento → error `LOT_CONFLICT` (usa otro código de lote).
- **Sin `lot_code`**: se reutiliza un lote activo de la misma tanda (mismo costo y mismas fechas); si no hay, se crea uno con código automático `LOT-AAAAMMDD-NNN`.
- Dentro del mismo archivo, la primera fila que menciona un lote lo define; las siguientes con el mismo código deben coincidir.
- Un producto que **maneja lotes** exige `lot_code`; uno que **maneja vencimiento** exige `expiration_date`, que no puede ser anterior a hoy.
- Un producto inactivo o un lote bloqueado no reciben entradas.

Aplicado al archivo de ejemplo:

| Fila | Qué ocurre                                                                          |
| ---- | ----------------------------------------------------------------------------------- |
| 2    | `IMP-LECHE-1L`, 24 u. a 2500,50: **crea** un lote automático.                       |
| 3    | Mismo producto (por código de barras), mismo costo: **suma 12** al lote anterior.   |
| 4    | `IMP-LECHE-1L` a 2700: otro costo → **lote nuevo**.                                 |
| 5    | `IMP-YOGUR-200G`, lote `L-2026-045`, con vencimiento y atributos: **crea** el lote. |
| 6    | Mismo lote `L-2026-045` (fechas con `DD/MM/AAAA`): **suma 10**.                     |
| 7    | `IMP-ARROZ-1KG`: **crea** un lote; atributos como `clave=valor`.                    |

## Consejos para Excel

- Da formato **Texto** a `sku`, `barcode`, `lot_code`, `reference` y `extra_attributes` **antes** de escribir (la plantilla ya lo trae): Excel quita los ceros a la izquierda de los códigos numéricos y los convierte a notación científica.
- Guarda como **Libro de Excel (.xlsx)**. El formato `.xls` antiguo no se admite.
- Se lee la hoja llamada **Existencias**; si no existe, la primera hoja visible.
- Para CSV: UTF-8 (recomendado) o Windows-1252; separador coma, punto y coma o tabulador (se detecta solo); comillas dobles para campos con separadores o saltos de línea.

## Validación previa

`POST /stock/imports/preview` (multipart, campos `file` y `pointOfSaleId`, este último obligatorio). Aplica el archivo dentro de una transacción y la **descarta**, así que usa la misma lógica que la importación: lo que informa es lo que ocurriría, incluidos los códigos de lote que se generarían. No guarda nada.

```bash
curl -X POST "$BASE/stock/imports/preview" \
  -H "Authorization: Bearer $TOKEN" \
  -F "pointOfSaleId=$POS_ID" \
  -F "file=@docs/examples/importacion-existencias-con-errores.csv"
```

```jsonc
{
  "dryRun": true,
  "committed": false,
  "fileHash": "9f2c…", // SHA-256: pásalo como expectedFileHash al importar
  "alreadyImported": null, // o { importId, importedAt } si este mismo archivo ya se importó
  "ignoredColumns": [],
  "summary": {
    "totalRows": 11,
    "validRows": 2,
    "invalidRows": 9,
    "totalQuantity": 14,
    "lotsCreated": 2,
    "lotsUpdated": 0,
    "productsAffected": 2,
  },
  "rows": [
    {
      "row": 2,
      "status": "valid",
      "action": "lot_created",
      "lotCode": "LOT-20261209-001",
      "product": { "id": "…", "sku": "IMP-LECHE-1L", "name": "…" },
      "errors": [],
    },
    {
      "row": 3,
      "status": "error",
      "sku": "NO-EXISTE-999",
      "errors": [
        {
          "field": "sku",
          "code": "PRODUCT_NOT_FOUND",
          "message": "No existe un producto con el SKU NO-EXISTE-999.",
        },
      ],
    },
  ],
}
```

Un archivo que no se puede leer (formato no admitido, dañado, sin las columnas obligatorias, vacío o con más de 2.000 filas) responde **400** con `code` y un mensaje; no hay reporte por fila.

## Importación

`POST /stock/imports` (multipart: `file` más campos opcionales).

| Campo              | Descripción                                                                                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`             | `strict` (por defecto): si **alguna** fila tiene error no se importa nada (**422** con el reporte). `skip_invalid`: se importan las filas válidas y se informan las omitidas. |
| `reference`        | Referencia por defecto de los movimientos (una fila puede traer la suya).                                                                                                     |
| `expectedFileHash` | El `fileHash` de la vista previa. Si el archivo cambió desde entonces → **409**.                                                                                              |
| `allowDuplicate`   | `true` para volver a importar un archivo idéntico a uno ya importado (por defecto → **409** con el `importId` anterior).                                                      |
| `pointOfSaleId`    | **Obligatorio.** Sede que recibe toda la mercancía del archivo (activa y del comercio). Cada sede tiene su inventario independiente.                                          |
| `tenantId`         | Obligatorio solo para el administrador global.                                                                                                                                |

- **Transaccional**: lotes y movimientos se confirman juntos o ninguno. Cada fila corre en su propio punto de guardado, por eso el reporte siempre trae todos los errores y no solo el primero.
- **Sin filas válidas** → 422 aunque sea `skip_invalid`.
- **Trazabilidad**: cada fila crea un movimiento de entrada con origen `import`, el archivo (`import_id`) y el número de fila (`import_row`). `GET /stock/imports` lista el historial (archivo, huella, totales, quién y cuándo).
- Dos envíos simultáneos del mismo archivo se atienden uno tras otro: solo uno se aplica.
- Mientras se procesa (validación o importación) los productos del archivo quedan bloqueados para otros ingresos, unos segundos como máximo.

## Límites y permisos

- Hasta **2.000 filas** y **5 MB** por archivo (413 si lo supera).
- Solo administradores (global o de comercio); un vendedor recibe 403. El administrador de comercio solo importa en su comercio.

## Códigos de error por fila

| Código                                     | Columna            | Significado                                                                  |
| ------------------------------------------ | ------------------ | ---------------------------------------------------------------------------- |
| `PRODUCT_REQUIRED`                         | `sku`              | Faltan `sku` y `barcode`.                                                    |
| `PRODUCT_NOT_FOUND`                        | `sku`/`barcode`    | No existe ese producto en el comercio.                                       |
| `PRODUCT_MISMATCH`                         | `barcode`          | `sku` y `barcode` son de productos distintos.                                |
| `PRODUCT_INACTIVE`                         | `sku`              | El producto está desactivado.                                                |
| `QUANTITY_REQUIRED` / `INVALID_QUANTITY`   | `quantity`         | Falta, o no es un entero entre 1 y 1.000.000.                                |
| `UNIT_COST_REQUIRED` / `INVALID_UNIT_COST` | `unit_cost`        | Falta, o no es un número ≥ 0 con máximo 4 decimales.                         |
| `INVALID_DATE`                             | fechas             | Formato inválido, fecha inexistente o vencimiento anterior a la fabricación. |
| `INVALID_ATTRIBUTES`                       | `extra_attributes` | JSON inválido o pares mal formados.                                          |
| `VALUE_TOO_LONG` / `INVALID_VALUE`         | varias             | Texto demasiado largo, o un valor que no es texto.                           |
| `LOT_CODE_REQUIRED`                        | `lot_code`         | El producto maneja lotes y la fila no trae código.                           |
| `EXPIRATION_REQUIRED`                      | `expiration_date`  | El producto maneja vencimiento y la fila no trae fecha.                      |
| `LOT_EXPIRED`                              | `expiration_date`  | La mercancía ya está vencida.                                                |
| `LOT_CONFLICT`                             | `lot_code`         | El lote ya existe con otro costo o fecha.                                    |
| `LOT_BLOCKED`                              | `lot_code`         | El lote está bloqueado.                                                      |
