# 04 · Implementación: productos, proveedores, imágenes, listado y exportación

Fecha: 2026-10-24. Se implementaron las fases 0 a 7 de `02-arquitectura.md` en orden, con las clases de `03-diseno-ux.md` y los ajustes A1–A7 de su §9 (ninguno rebaja la seguridad).

> **Importante para probar**: el usuario debe reiniciar `npm run dev` y `npm run worker`. Hay un cliente de Prisma regenerado (columnas y tabla nuevas) y el servidor de desarrollo sirvió en algún momento un `globals.css` antiguo (ver §5). `npm run build` **no** se ejecutó, por indicación expresa.

## 1. Archivos cambiados, por fase

### Fase 0 · Modelo y base
- `prisma/schema.prisma`, `prisma/migrations/20261024223431_products_sourcing_media/migration.sql`: migración aditiva autorizada y ya aplicada. Añade el tipo `ProductSourcing`, columnas nulas en Product (`sourcing`, `supplierSku`, `leadTimeMinDays`, `leadTimeMaxDays`, `shipsFromCountry`, `lowStockThreshold`, `paymentFeePct`, `adCostPerSale`, `supplierCostCheckedAt`) y Supplier (`country`, `website`, `defaultLeadTimeMinDays`, `defaultLeadTimeMaxDays`), `altText`, `externalUrl` y `position` en ProductAsset, la tabla ProductSupplierLink y dos índices. No modifica datos existentes.
- `prisma/migrations/.../down.sql`: SQL de reversión solo como referencia (Prisma no lo ejecuta; ejecutarlo requiere autorización).
- `src/server/validation.ts`: validadores de URL segura, país ISO de 2 letras, porcentaje y días.
- `src/lib/labels.ts`, `src/lib/format.ts`: etiquetas de origen, `formatCountry`, `formatLeadTime` y `formatDateNumeric`.
- `src/server/modules/products/calculations.ts`: funciones puras con `Decimal` (`unitEconomics`, `profitability` con comisión de pago, publicidad por venta y precio de equilibrio, `variantEconomics`, `stockAlert`, `productStockAlert`, `supplierCostStatus` y `compareByMargin`).

### Fase 1 · Proveedores
- `src/server/modules/suppliers/service.ts` (nuevo): listar, ver, crear, editar y eliminar (solo sin productos), con nombre único sin distinguir mayúsculas, auditoría y aislamiento.
- `src/app/(app)/proveedores/` (nuevo): `page.tsx`, `nuevo/page.tsx`, `[id]/page.tsx`, `actions.ts` y `supplier-form.tsx`.
- `src/components/shell/nav.ts`: entrada «Proveedores».

### Fase 2 · Abastecimiento y rentabilidad del producto
- `src/server/modules/products/service.ts`: crear y actualizar con los campos nuevos y «o crea uno nuevo» (el proveedor se crea en la misma transacción), enlaces al proveedor (hasta 10, la auditoría guarda solo el dominio), `markSupplierCostChecked` (la hora sale del servicio), edición de variantes y `getProductOverview`.
- `src/app/(app)/productos/product-form.tsx`, `nuevo/page.tsx`, `[id]/editar/page.tsx`, `actions.ts`: secciones «Precio y costes», «Proveedor y abastecimiento» e «Inventario».

### Fase 3 · Imágenes y archivos
- `src/server/integrations/types.ts`, `storage/index.ts`, `storage/local.ts`, `catalog.ts`: el contrato `FileStorage` y un adaptador en disco local (`FILE_STORAGE_DIR`, por defecto `.local/uploads`).
- `src/lib/product-images.ts`: límites (5 MB, 10 por producto) y `productImageSrc`.
- `src/server/modules/products/images.ts` (nuevo): detección del tipo por la firma del archivo, subida, URL externa `https` sin descargarla, imagen principal, texto alternativo, borrado y entrega con cabeceras seguras.
- `src/server/http.ts` (nuevo): guardas de mismo origen, tamaño y tipo del cuerpo, y `errorResponse`.
- `src/app/api/productos/[id]/imagenes/route.ts` y `src/app/api/archivos/[assetId]/route.ts` (nuevos): la subida y la entrega de archivos.
- `src/app/(app)/productos/[id]/image-upload.tsx`, `src/components/media.tsx` (Thumbnail, con `ImageOff` si la imagen falla) y `src/components/form.tsx` (campo de archivo).
- `next.config.ts`: cabeceras propias para `/api/archivos/*`.
- `src/server/tenancy.ts`: `getTenantOrNull`, para los Route Handlers.
- `src/app/(app)/admin/integraciones/page.tsx`: estado del almacenamiento local.

### Fases 4 y 5 · Ficha con pestañas, historial y ventas
- `src/app/(app)/productos/[id]/page.tsx` (reescrita) y `tabs/{shared,summary,pricing,supplier,images,variants,sales}.tsx` (nuevos).
- `src/components/active-tab-scroller.tsx` (nuevo) y `src/components/ui.tsx`: TabNav con difuminado y contador, StockBadge, ExternalLink, `EmptyState bare` y SegmentedNav.
- `src/server/modules/products/history.ts` (nuevo): historial de precio y coste sacado de la auditoría, con una lista blanca de campos.
- `src/server/modules/products/sales.ts` (nuevo): ventas del producto por origen; los totales usan `$queryRaw` parametrizado y excluyen los cancelados.

### Fase 6 · Listado, duplicado y CSV
- `src/server/modules/products/service.ts`: `parseProductFilters`, `queryProductRows`, `listProducts`, `countStockAlerts` y `duplicateProduct`.
- `src/server/modules/products/export.ts` (nuevo), `src/lib/csv.ts` y `src/app/(app)/productos/exportar/route.ts` (nuevo, GET).
- `src/app/(app)/productos/page.tsx` (reescrita), `product-grid.tsx` y `duplicate-button.tsx` (nuevos).
- `src/app/globals.css`: `.filter-panel` y los ajustes del sistema visual.

### Fase 7 · Cierre
- Documentación: `docs/CHANGELOG.md`, `DATA_MODEL.md` (modelos, migración y SQL de reversión; corregí los recuentos de relaciones, que estaban desfasados, a 63 Cascade y 38 SetNull), `TESTING.md`, `SECURITY_MODEL.md` (nueva §4 quater), `INTEGRATIONS.md` y `ARCHITECTURE.md`.
- `.env.example`: `FILE_STORAGE_DIR` comentada y sin valor secreto.

### Pruebas
- Nuevas:
  - `tests/suppliers.test.ts`;
  - `product-images.test.ts`;
  - `product-images-service.test.ts`;
  - `http-guards.test.ts`;
  - `product-history-sales.test.ts`;
  - `product-listing.test.ts`.
- Ampliadas: `tests/products.test.ts` (cálculos, alertas, validación, abastecimiento, enlaces y variantes) y `tests/csv.test.ts`.

## 2. Desviaciones

### Decisiones del coordinador que mandan sobre 02 y 01
- **CSV (sustituye a 02 §1.6 y a CA-41)**:
  - Solo se neutralizan las celdas de **texto** que empiezan por `=`, `+`, `-`, `@`, tabulador o retorno de carro: se les antepone `'`.
  - Los números, también los negativos (−500), se exportan como números.
  - Las pruebas `csv.test.ts` y `product-listing.test.ts` comprueban esta regla.
- **Migración**: aditiva, autorizada y ya aplicada. No se implementó nada marcado «REQUIERE AUTORIZACIÓN» en 02.

### Técnicas
- La expresión de las claves de almacenamiento admite también `A-Z`. Las claves siguen siendo generadas por el servidor y sin `/` ni `..`.
- `PolicyError` se traduce a 409 en los Route Handlers.
- Se añadió la acción de auditoría `product.image.update` (texto alternativo e imagen principal).
- `getSupplier` devuelve además `totalProductCount` y `primaryImage`. El recuento del listado de proveedores excluye los productos archivados, pero el bloqueo de borrado cuenta todos.
- `markSupplierCostChecked`, `getProductOverview` y `listProducts` reciben `now` inyectable (`Date.now()` nunca se llama durante el renderizado).
- Los errores de subida se devuelven en el campo `file` y los de URL en `url`.
- **Filtros por URL**: se llaman `categoria`, `proveedor`, `origen`, `disponibilidad` y `orden`. `type` y `status` conservan los nombres actuales y también se aceptan los nombres en inglés. Los valores no válidos se ignoran.
- La búsqueda encuentra el texto en el nombre **o en el SKU**.
- **Orden por margen**: se hace en memoria, con `Decimal`, sobre los 200 productos más recientes que cumplen el filtro (límite del listado). El filtro `stock_bajo` revisa hasta 5000 candidatos.
- **CSV**:
  - las fechas y el nombre del archivo usan la zona horaria de la organización;
  - se exportan como máximo 5000 filas, con una línea final que avisa si se cortó;
  - la ruta responde los errores en texto plano (401 sin sesión).
- **Duplicar**:
  - el nombre «Copia de X» se corta a 160 caracteres;
  - el coste comprobado se reinicia;
  - solo se copian las imágenes externas, y la auditoría guarda `skippedUploads`.

### Visuales (frente a 03)
- TabNav: difuminado en los bordes y contador en Imágenes y Variantes.
- El campo de archivo marca los errores con `data-invalid`.
- No se hicieron las tarjetas provisionales de la fase 3.
- El historial muestra la fecha con `formatDateTime` (formato corto), no con DD/MM/AAAA HH:MM exacto.
- «Coste del proveedor» muestra «(hoy)» cuando han pasado 0 días; la cabecera muestra «Coste por revisar» si está caducado.
- El enlace al proveedor ocupa todo el ancho (con 3 columnas el campo quedaba demasiado estrecho).
- El texto alternativo se edita con un botón de ancho completo «Texto alternativo», no con un resumen de solo icono.
- **Ventas**:
  - en el móvil, el selector de origen pasa al cuerpo de la tarjeta;
  - las cifras de TEST llevan el sufijo «(prueba)» en lugar de OriginBadge, porque la etiqueta de `Stat` es texto;
  - OrderStatusBadge no lleva punto.
- Se omitió la barra de composición del precio, que era opcional.
- Quien solo tiene permiso de lectura no ve los enlaces de edición, que llevan a la pestaña Precio.
- **Filtros del listado**: «Más filtros» usa 3 columnas desde `sm` y 6 solo desde `2xl`, porque con 6 a `lg` se cortaba el texto de las opciones. La columna de orden mide 16rem, no 14rem.
- El botón de duplicar solo con icono lleva además `title="Duplicar"`.

## 3. Comprobaciones (salida real, resumida)

```
npm run typecheck                      → ✓ Types generated successfully; tsc sin errores (exit 0)
npx eslint src tests scripts prisma    → sin avisos ni errores (exit 0)
npx vitest run                         → Test Files 25 passed (25) · Tests 219 passed (219) · 21.08s
```

- Las tres comprobaciones quedaron en verde al final de cada fase: fase 4, 204 pruebas; fase 5, 211; fase 6, 219.
- `npm run build` no se ejecutó.
- No hay ningún `fetch(` en `src/server/modules/products` ni en `src/server/modules/suppliers`: el servidor nunca descarga URLs externas.
- **Capturas** (`docs/specs/2026-10-24-productos/capturas-dev/`):
  - escritorio y móvil de `/productos` (tabla, cuadrícula, `stock_bajo` con orden por margen y `origen=DIGITAL`), la ficha con todas sus pestañas y la edición, `/productos/nuevo`, `/proveedores` y `/proveedores/nuevo`;
  - todas sin errores de consola;
  - las capturas `*_cmvhkcfhm0002qshxdakby8pf*` son un 404 válido: ese producto es de otra organización. Sirven como comprobación del aislamiento, no del diseño.
  - En la captura de página completa de `/productos/nuevo`, la barra fija de acciones aparece a media altura. Es un efecto de la captura (`sticky` dentro del área visible), no del diseño.

## 4. Qué debe revisar QA con más cuidado

1. **Subida de imágenes** (`POST /api/productos/<id>/imagenes`):
   - desde otro origen, sin `X-Aros-Upload`, sin `Content-Length`, con más de 5 MB, un SVG o HTML renombrado a `.jpg`, una 11.ª imagen y subidas simultáneas;
   - con un rol lector y con un producto de otra organización.
2. **Entrega** (`GET /api/archivos/<id>`): un id de otra organización debe dar 404. Revisar las cabeceras (`nosniff`, CSP `sandbox`, `CORP same-origin`) y que una imagen externa nunca se sirva por esa ruta.
3. **Exportación CSV** con filtros:
   - abrirla en Excel o LibreOffice con un producto llamado `=HYPERLINK(...)`, `-abc` y `@SUM`;
   - comprobar que un margen negativo llega como número y que no aparecen datos de otra organización;
   - comprobar que la auditoría registra `product.export`;
   - la descarga **no se probó en el navegador**, solo con pruebas de servicio.
4. **Duplicar**: el original no cambia, la copia queda en borrador, las imágenes subidas no se copian y el aviso de confirmación lo indica.
5. **Datos con contenido**: la organización de demostración tiene un solo producto, sin variantes, imágenes ni ventas, y no se crearon datos TEST. Falta ver con datos reales:
   - la tabla y la cuadrícula con muchos productos;
   - el orden por margen con productos desconocidos;
   - las pestañas Variantes, Imágenes y Ventas con datos;
   - el historial con varios cambios.
6. **CSS**: tras reiniciar `npm run dev`, comprobar que `.filter-panel` se aplica (columna de orden de 16rem y «Más filtros» en 3 columnas). Turbopack sirvió durante un rato un `globals.css` antiguo. Compilado aparte con `@tailwindcss/node`, el CSS es correcto.
7. **Rentabilidad**: si falta la comisión o la publicidad, debe aparecer «Falta: …» y nunca un 0 inventado. Comprobar también el precio de equilibrio con una comisión del 99,99 %.
8. **Condición de carrera no probada**: dos «o crea uno nuevo» con el mismo nombre a la vez.
   - Crear y editar proveedores traduce el P2002 a un error de campo.
   - `resolveSupplierForProduct` no lo traduce: el segundo guardado fallaría con el mensaje genérico de error, sin datos a medias, porque va en una transacción.
   - La restricción `@@unique([organizationId, name])` distingue mayúsculas, así que dos nombres que solo difieren en mayúsculas, creados a la vez, podrían convivir.
   - Es un riesgo bajo; queda como mejora.
9. **Migración**: comprobar que `prisma migrate status` no muestra diferencias en la base de datos del puerto 5433.
10. **Reinicio**: el usuario debe reiniciar `npm run dev` y `npm run worker` antes de probar.
