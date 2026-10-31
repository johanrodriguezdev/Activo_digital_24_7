# Especificación — Mejoras del módulo de Productos

Fecha: 2026-10-24 · Carpeta: `docs/specs/2026-10-24-productos/`

## Requerimiento original

> «Listo quiero que mejoremos cada modulo o opciones, en el modulo de productos, quiero que podamos seguir mejorandolo es decir poder agregar una imagen de referencia, o url del producto por si un usuario esta realizando dropshiping para poder tener la relación del enlace directo del producto, dime que más cosas podemos mejorar para ese modulo»

Tras recibir la propuesta de mejoras, el usuario eligió **todas** para esta iteración:

1. Imágenes del producto: galería con imagen principal; subir archivo (JPG/PNG/WebP, ≤ 5 MB, tipo validado por contenido, sin SVG) o pegar una URL https de imagen. Reutilizar `ProductAsset` y la interfaz `FileStorage`.
2. Dropshipping y enlaces: origen del producto (propio / dropshipping / bajo pedido / digital); varios enlaces al producto del proveedor; SKU del proveedor; plazo de entrega mín.–máx. en días; país de envío; fecha de comprobación del coste del proveedor con aviso a los 30 días. Sin scraping ni lectura automática de precios.
3. Proveedores como sección propia (`/proveedores`) y selector de proveedor en el formulario de producto.
4. Rentabilidad: comisión de pasarela (%) y coste de publicidad por venta; precio mínimo de equilibrio y margen tras anuncios, por producto y por variante. Solo con datos del usuario.
5. Listado: vista en cuadrícula con miniaturas, filtros (categoría, proveedor, origen, disponibilidad), orden por margen o precio, duplicar producto, exportar CSV y aviso de stock bajo.
6. Ficha por pestañas (Resumen, Precio y costes, Proveedor y enlaces, Imágenes, Variantes, Ventas) e historial de cambios de precio y coste a partir de la auditoría.

**Autorización recibida:** una migración de base de datos **aditiva y reversible** (solo columnas y tablas nuevas, sin tocar ni transformar datos existentes). Todo lo que vaya más allá está marcado como «Requiere nueva autorización».

## Interpretación

El módulo de Productos tiene que servir como ficha de trabajo para quien vende productos propios y también para quien hace dropshipping o vende bajo pedido. Ese usuario necesita:

- **ver** el producto (imágenes),
- **saber de dónde sale** (proveedor, enlaces directos, SKU del proveedor, plazos y país),
- **saber si gana dinero** tras la comisión de la pasarela y la publicidad,
- **encontrarlo y operarlo** rápido en catálogos grandes (filtros, cuadrícula, duplicar, exportar).

Los usuarios son el emprendedor y su equipo pequeño (OWNER, ADMIN y MEMBER editan; VIEWER solo consulta).

Supuestos (interpretación más razonable donde había ambigüedad):

- **S-1 Imagen principal.** Es la imagen con menor `position`. «Marcar como principal» la pasa a la posición 0 y desplaza las demás. Así no hace falta una columna booleana con una restricción de unicidad.
- **S-2 Imágenes por URL en `ProductAsset`.** Las columnas actuales `storageKey`, `fileName`, `mimeType` y `sizeBytes` son NOT NULL. Para no alterarlas (fuera de lo autorizado), una imagen externa se guarda con `kind = "IMAGE"`, la nueva columna `externalUrl` rellena, `storageKey = ""`, `mimeType = ""`, `sizeBytes = 0` y `fileName` = nombre de host de la URL. El servicio trata `externalUrl != null` como la marca de imagen externa. La alternativa más limpia (hacer esas columnas opcionales) **requiere nueva autorización**.
- **S-3 Origen nulo.** El origen (`sourcing`) es opcional y vale `null` en los productos existentes («Sin indicar»). No se infiere a partir del tipo, para no transformar datos.
- **S-4 Margen tras anuncios y precio de equilibrio.** Solo se calculan si el usuario indicó **ambos** valores: comisión de pasarela (%) y coste de publicidad por venta. Un 0 explícito es válido. Si falta alguno se muestra «desconocido» y se dice qué falta.
- **S-5 Stock bajo.** Cada producto tiene un umbral opcional (`lowStockThreshold`). El aviso «Stock bajo» aparece si el umbral está definido y el stock (del producto o de una variante) es ≤ umbral. Con stock 0 siempre se muestra «Sin stock», haya umbral o no. No se inventa un umbral por defecto.
- **S-6 Edición.** La ficha por pestañas es de consulta y contiene formularios propios para objetos hijos: imágenes, enlaces, variantes y la acción «coste comprobado hoy». La edición de los campos del producto pasa a `/productos/[id]/editar`, con el formulario reorganizado en las mismas secciones que las pestañas. Así se evita tener varios formularios parciales que actualicen el mismo registro.
- **S-7 Duplicar.** Se copian datos, características, variantes, enlaces del proveedor e imágenes por URL. **No** se copian las imágenes subidas: la copia avisa de que hay que volver a subirlas. Esto evita archivos compartidos entre dos productos y borrados cruzados.
- **S-8 CSV.** Separador `;` (Excel en configuración regional española) y BOM UTF-8. Decimales con punto, sin formato de moneda.
- **S-9 Historial de precio y coste.** Lo ve cualquier usuario con `data:read`, porque ya ve precio y coste en la ficha. Solo se muestran los campos de una lista blanca extraídos de `metadata`, nunca el JSON completo. La auditoría completa sigue reservada a `audit:read`.
- **S-10 Almacenamiento local.** Esta iteración implementa un adaptador `FileStorage` en disco local. La raíz es la variable de entorno `FILE_STORAGE_DIR`; por defecto, `.local/uploads`, que ya ignora Git (`/.local/`). Un almacenamiento en la nube queda para otra iteración.
- **S-11 Subida por Server Action.** La subida se hace con una Server Action, que es el patrón del proyecto. Esto obliga a subir `experimental.serverActions.bodySizeLimit` a `"6mb"` en `next.config.ts` (5 MB más el margen de multipart, según `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/serverActions.md`). El límite real de 5 MB se valida en el servicio.

## Estado actual

Capturas en `capturas-antes/`:

| Archivo | Ruta capturada |
|---|---|
| `escritorio_productos.png`, `movil_productos.png` | `/productos` |
| `escritorio_productos_nuevo.png`, `movil_productos_nuevo.png` | `/productos/nuevo` |
| `escritorio_productos_cmvg3dnuu009jlwhx73z2sgq7.png`, `movil_productos_cmvg3dnuu009jlwhx73z2sgq7.png` | `/productos/cmvg3dnuu009jlwhx73z2sgq7` |

Ninguna captura registró errores de JavaScript ni respuestas HTTP incorrectas.

**Datos** (`prisma/schema.prisma`):

- `Product` tiene, entre otros, `name`, `type` (DIGITAL/PHYSICAL/SERVICE), `status`, `currency`, `unitCost`, `price`, `shippingCost`, `otherUnitCosts`, `availability`, `sku`, `stockQuantity`, `version`, `licenseTerms`, `categoryId` y `supplierId`.
  - No tiene imágenes en uso, ni origen, ni enlaces, ni comisión, ni coste de publicidad, ni umbral de stock.
  - Tampoco tiene `dataOrigin`: los productos no se separan por REAL/TEST/DEMO.
- `Supplier` solo tiene `name`, `contactInfo`, `notes` y `createdAt`, con unicidad `(organizationId, name)`.
- `ProductVariant` tiene `name`, `sku`, `price?`, `unitCost?` y `stock?`.
- `ProductAsset` existe (`kind`, `storageKey`, `fileName`, `mimeType`, `sizeBytes`, `version`), pero **no se usa en ningún sitio** del código.
- `OrderItem` enlaza con `productId`, no con la variante. Copia `unitCost` en el momento del pedido. `Order` tiene `dataOrigin` y `paymentProcessingFee` por pedido.
- Migraciones existentes: `20261018210413_init` y `20261019020355_funnels_and_page_design`.

**Servicio** (`src/server/modules/products/service.ts`):

- `listProducts` filtra por `q`, `status` y `type`, con un tope de 200 y orden `updatedAt desc`.
- Las funciones `getProduct`, `createProduct`, `updateProduct`, `setProductStatus`, `addVariant`, `deleteVariant` y `listCategories` aplican `TenantContext`, `assertCan`, `parseInput` y `audit` dentro de la transacción.
- El proveedor se resuelve **por nombre** (`resolveSupplier` hace un upsert a partir de `supplierName`), igual que la categoría.
- `updateProduct` audita `product.update` con `before`/`after` de `price`, `unitCost` y `status` (riesgo 2). No incluye envío ni otros costes. Esa es la única fuente del historial.
- `calculations.ts` → `unitEconomics` calcula el coste variable, el margen unitario, `marginRatio`, `markup` y `sellsAtLoss`. No considera comisiones ni publicidad.

**Interfaz** (`src/app/(app)/productos/`):

- `page.tsx`: una tabla con nombre/categoría, tipo, estado, precio y margen unitario, y filtros de búsqueda, tipo y estado. No hay miniaturas, cuadrícula, orden, exportación ni duplicado.
- `nuevo/page.tsx` y `product-form.tsx`: un formulario largo con las secciones «Datos básicos», «Precio y costes por unidad», «Según el tipo» y «Características y beneficios».
  - El proveedor es un campo de texto libre.
  - La pista de «Otros costes por unidad» menciona «plataforma», lo que se solaparía con la nueva comisión de pasarela.
- `[id]/page.tsx`: cuatro indicadores (precio, coste variable, margen, disponibilidad), avisos de pérdida y de coste 0, el formulario de edición completo en línea, y en la columna lateral: embudos, cambio de estado y variantes (tabla con nombre y precio, sin coste, stock ni margen).
  - En móvil todo se apila en una página muy larga (unos 4200 px).
  - La barra «Guardar cambios», fija, tapa el inicio del formulario en móvil.
- `actions.ts`: Server Actions con `requireTenant` → `runAction` → `revalidatePath`.

**Infraestructura relevante:**

- `src/server/integrations/types.ts` define `FileStorage` (`put`, `signedUrl`, `delete`) sin ninguna implementación. `catalog.ts` marca STORAGE como `implemented: false` y `docs/INTEGRATIONS.md` lo describe como «Solo contrato».
- `next.config.ts` tiene una CSP con `img-src 'self' blob: data: https:`, `X-Content-Type-Options: nosniff` global y `frame-ancestors 'none'`. No hay `bodySizeLimit` (por defecto, 1 MB).
- `src/proxy.ts` exige una cookie de sesión en todo lo que no sea `/login`, `/registro`, `/api/auth` o `/p/`.
- `src/server/validation.ts` incluye `optionalUrl` (http/https por expresión regular), `optionalInt`, `optionalMoney` y `optionalDate`.
- No hay dependencias de imagen (sharp, file-type) en `package.json`.
- Los agentes de IA no leen hoy datos de proveedor (no hay referencias a `supplier` fuera del módulo de productos).
- Navegación: `src/components/shell/nav.ts`, grupo «Mercado y oferta».
- Pruebas: `tests/products.test.ts` (9 casos: cálculos, validación, permisos, aislamiento, auditoría y archivados).

## Alcance

Las fases van en el orden recomendado de implementación. Todas forman parte de esta iteración.

### Fase A — Modelo de datos, migración y cálculos

A1. Crear una sola migración aditiva (`prisma/migrations/<timestamp>_products_sourcing_media/`) que añada:

- **Enum nuevo** `ProductSourcing { OWN, DROPSHIPPING, MADE_TO_ORDER, DIGITAL }`.
- **`Product`** (todas las columnas son opcionales y sin valor por defecto que reescriba filas):
  - `sourcing ProductSourcing?`
  - `supplierSku String?` (máx. 64)
  - `leadTimeMinDays Int?`, `leadTimeMaxDays Int?`
  - `shipsFromCountry String? @db.VarChar(2)` (ISO 3166-1 alfa-2)
  - `supplierCostCheckedAt DateTime?`
  - `paymentFeePct Decimal? @db.Decimal(5,2)` (0–99,99)
  - `adCostPerSale Decimal? @db.Decimal(14,2)`
  - `lowStockThreshold Int?`
  - Relación `supplierLinks ProductSupplierLink[]`
- **`Supplier`**:
  - `website String?`
  - `country String? @db.VarChar(2)`
  - `defaultLeadTimeMinDays Int?`, `defaultLeadTimeMaxDays Int?`
- **`ProductAsset`**:
  - `externalUrl String?`
  - `altText String?` (máx. 200)
  - `position Int @default(0)` (columna nueva; no hay filas que transformar porque la tabla no se usa)
  - Índice `@@index([productId, position])`
- **Tabla nueva `ProductSupplierLink`**: `id`, `productId` (FK con cascada), `url String`, `label String?`, `position Int @default(0)`, `createdAt` e `@@index([productId])`.

A2. Dejar documentado, dentro de la carpeta de la migración (`down.sql`, solo como referencia) y en `docs/DATA_MODEL.md`, el SQL de reversión: `DROP TABLE "ProductSupplierLink"`, los `ALTER TABLE … DROP COLUMN` de cada columna nueva y `DROP TYPE "ProductSourcing"`.

A3. Ampliar `calculations.ts` sin romper `unitEconomics`. Añadir `profitability({ price, unitCost, shippingCost, otherUnitCosts, paymentFeePct, adCostPerSale })`, que devuelve:

- `paymentFee = price × pct / 100`
- `marginAfterAds = price − variable − paymentFee − adCostPerSale`
- `marginAfterAdsRatio`
- `breakEvenPrice = (variable + adCostPerSale) / (1 − pct/100)`, redondeado a 2 decimales
- `missing: ("paymentFeePct" | "adCostPerSale")[]`

Si falta algún dato, los importes valen `null`. Todo se calcula con `Decimal` (`@/lib/money`), nunca con flotantes.

A4. Añadir `variantEconomics(product, variant)`. Usa `variant.price ?? product.price` y `variant.unitCost ?? product.unitCost`, y comparte con el producto los costes de envío, otros, comisión y publicidad.

A5. Añadir pruebas unitarias de A3 y A4 en `tests/products.test.ts`.

### Fase B — Proveedores (`/proveedores`)

B1. Crear el servicio `src/server/modules/suppliers/service.ts` con `listSuppliers` (con número de productos), `listSupplierOptions`, `getSupplier` (con sus productos no archivados), `createSupplier`, `updateSupplier` y `deleteSupplier`.

- Cada función usa `TenantContext`, `assertCan("data:read" | "data:write")`, Zod y auditoría `supplier.create|update|delete`.
- `deleteSupplier` **rechaza** borrar un proveedor con productos asociados («Reasigna o quita el proveedor de sus N productos antes de eliminarlo»).
- Si se repite un nombre en la misma organización, se devuelve un error de campo en español.

B2. Crear las páginas `src/app/(app)/proveedores/page.tsx` (listado con búsqueda), `nuevo/page.tsx` y `[id]/page.tsx`.

- La ficha muestra: web (enlace externo seguro), contacto, país, plazos habituales, notas y la tabla de sus productos con enlace a cada uno.
- La edición se hace en la misma ficha, con el formulario visible solo con `data:write`.

B3. Añadir la entrada «Proveedores» en `nav.ts`, en «Mercado y oferta», justo después de «Productos».

B4. En el formulario de producto, sustituir `supplierName` por un selector `supplierId` con las opciones de la organización y «Sin proveedor», más un campo opcional «o crea uno nuevo» (`newSupplierName`).

- El servicio comprueba que `supplierId` pertenece a la organización (si no, error de validación).
- Si llega `newSupplierName`, crea o reutiliza ese proveedor dentro de la misma transacción.
- Se elimina el alta implícita por texto libre del campo antiguo.

B5. Al elegir un proveedor con plazos habituales, si el producto no tiene plazo propio, la ficha muestra «Plazo habitual del proveedor: X–Y días». No se copia al producto.

### Fase C — Origen, dropshipping, enlaces y rentabilidad

C1. Ampliar `productInputSchema` con:

- `sourcing` (enum opcional)
- `supplierSku`
- `leadTimeMinDays` / `leadTimeMaxDays` (enteros de 0 a 365; mín. ≤ máx.)
- `shipsFromCountry` (2 letras, en mayúsculas)
- `paymentFeePct` (decimal de 0 a 99,99, admite coma)
- `adCostPerSale` (dinero opcional)
- `lowStockThreshold` (entero ≥ 0 opcional)

Etiquetas en `src/lib/labels.ts`: `productSourcing` → Propio, Dropshipping, Bajo pedido, Digital.

C2. Reorganizar el formulario de producto, que se usa en `nuevo` y en `[id]/editar`, en estas secciones:

1. Datos básicos.
2. Precio y costes, que incluye comisión de pasarela (%) y coste de publicidad por venta, con pistas que aclaren que son datos del usuario y no estimaciones.
3. Proveedor y abastecimiento: origen, selector de proveedor, SKU del proveedor, plazo mín./máx., país de envío.
4. Inventario: disponibilidad, stock, umbral de stock bajo.
5. Digital: versión, licencia.
6. Características y beneficios.

Cambiar la pista de «Otros costes por unidad» para que no mencione «plataforma» (evita contar dos veces la comisión).

C3. Enlaces del proveedor, en la pestaña «Proveedor y enlaces»:

- Acciones `addSupplierLink` y `deleteSupplierLink`, con un máximo de 10 por producto.
- Etiqueta opcional de hasta 80 caracteres.
- URL validada según la sección de seguridad (SEG-URL).
- Auditoría `product.link.create|delete`.

C4. Acción «Marcar coste del proveedor como comprobado hoy». Fija `supplierCostCheckedAt` con la hora calculada en el servicio, no en el render, y audita `product.supplierCost.checked`.

- Aviso amarillo «El coste del proveedor no se comprueba desde hace N días» si han pasado más de 30 días.
- «Coste del proveedor sin comprobar» si `sourcing = DROPSHIPPING` y la fecha es nula.

C5. Ampliar la auditoría de `product.update`: `before`/`after` incluyen además `shippingCost`, `otherUnitCosts`, `paymentFeePct`, `adCostPerSale` y `supplierId`. El formato es compatible con los registros antiguos, que solo tienen `price`, `unitCost` y `status`.

C6. Las variantes admiten editar `stock` (hoy solo se guardaba al crear) y muestran coste, stock, margen unitario, margen tras anuncios y precio de equilibrio. Se añade la acción `updateVariant` con auditoría `product.variant.update`.

### Fase D — Almacenamiento de archivos e imágenes

D1. Crear `src/server/integrations/storage/local.ts`, que implementa `FileStorage` en disco:

- Raíz: `FILE_STORAGE_DIR` o, por defecto, `<proyecto>/.local/uploads`.
- `put` y `delete` resuelven la ruta y comprueban que queda dentro de la raíz (protección contra recorrido de rutas).
- `signedUrl` devuelve la ruta interna `/api/archivos/<assetId>`: el acceso lo controla la sesión, no un token.
- Se crea un selector `getFileStorage()`.
- En `catalog.ts` se marca STORAGE como `implemented: true` («almacenamiento local»).

D2. Crear `src/server/modules/products/images.ts` con:

- `addProductImageUpload(ctx, productId, file: File)`
- `addProductImageUrl(ctx, productId, input)`
- `setPrimaryImage`
- `updateImageAlt`
- `deleteProductImage`
- `listProductImages`

Todas usan `assertCan("data:write")` (las de escritura) y verifican que el producto pertenece a `ctx.organizationId`. Máximo 10 imágenes por producto. Auditoría `product.image.create|delete|primary` con nombre, tipo y tamaño, nunca el contenido.

D3. Validación de la subida (SEG-ARCH):

- Tamaño ≤ 5 242 880 bytes, comprobado sobre los bytes leídos y no solo sobre `file.size`.
- Archivo vacío: rechazado.
- Tipo detectado por *magic bytes*, sin dependencias nuevas:

  | Formato | Firma |
  |---|---|
  | JPEG | `FF D8 FF` |
  | PNG | `89 50 4E 47 0D 0A 1A 0A` |
  | WebP | `RIFF` + 4 bytes + `WEBP` |

- Cualquier otro contenido se rechaza aunque la extensión o el `Content-Type` del navegador digan lo contrario. Esto incluye SVG, GIF, HTML y PDF.
- `mimeType` guardado = el detectado.
- Nombre de almacenamiento generado en el servidor: `org/<organizationId>/products/<productId>/<randomUUID>.<jpg|png|webp>`. El nombre original solo se guarda en `fileName`, saneado (máx. 120 caracteres, sin separadores de ruta ni caracteres de control) y únicamente para mostrarlo.
- Orden de escritura: primero el archivo y después la fila. Si la transacción falla, se borra el archivo. Al borrar la imagen se borra la fila y luego el archivo; si falla el borrado del archivo, se registra en el log del servidor sin romper la acción.

D4. Crear la ruta `src/app/api/archivos/[assetId]/route.ts` (GET):

- Obtiene la sesión y la organización activa con el mismo mecanismo que `requireTenant` y comprueba `data:read`.
- Busca el `ProductAsset` con `product.organizationId = organización activa` y `externalUrl = null`. Si no existe o es de otra organización, responde **404**.
- Respuesta con:
  - `Content-Type` = `mimeType` guardado
  - `X-Content-Type-Options: nosniff`
  - `Content-Disposition: inline; filename="<uuid>.<ext>"`
  - `Content-Security-Policy: default-src 'none'; img-src 'self'; sandbox`
  - `Cache-Control: private, max-age=300`
  - `Cross-Origin-Resource-Policy: same-origin`
- La ruta no es pública: `src/proxy.ts` ya exige sesión.

D5. Ajustar `next.config.ts`: `experimental.serverActions.bodySizeLimit = "6mb"` (supuesto S-11).

D6. Pestaña «Imágenes»:

- Galería de miniaturas con la principal destacada.
- Formulario de subida (`<input type="file" accept="image/jpeg,image/png,image/webp">`) y formulario «Pegar URL de imagen».
- Por imagen: texto alternativo, «Marcar como principal» y «Eliminar» con confirmación.
- Las imágenes externas se pintan con `<img src referrerPolicy="no-referrer" loading="lazy">`, **nunca** con `next/image`, porque el optimizador las descargaría en el servidor.
- Las subidas se sirven desde `/api/archivos/<id>`.

D7. La imagen principal aparece en la cabecera de la ficha y en la cuadrícula del listado. Sin imagen se muestra un marcador con el icono `Package`, no una imagen inventada.

### Fase E — Ficha por pestañas, ventas e historial

E1. Rehacer `src/app/(app)/productos/[id]/page.tsx` con pestañas por enlace (`?pestana=resumen|precio|proveedor|imagenes|variantes|ventas`; si el valor no es válido, se muestra `resumen`).

- Navegación accesible (`nav` con `aria-current="page"` en la activa) y desplazamiento horizontal en móvil.
- Cabecera común: imagen principal, nombre, tipo, estado, origen, el botón «Editar» (solo con `data:write`) y la acción existente «Lanzar embudo».

E2. Contenido de las pestañas:

- **Resumen:** indicadores actuales (precio, coste variable, margen unitario, disponibilidad) más el margen tras anuncios. Muestra los avisos: pérdida, costes en 0, stock bajo o sin stock, coste del proveedor sin comprobar o caducado. También descripción, público, características y beneficios, el cambio de estado y los embudos.
- **Precio y costes:** desglose (coste, envío, otros, comisión, publicidad), margen unitario, margen tras anuncios, precio de equilibrio («desconocido» y qué falta, según S-4), y el **historial de cambios de precio y coste** (E4).
- **Proveedor y enlaces:**
  - Proveedor, enlazado a `/proveedores/[id]`.
  - Origen, SKU del proveedor, plazo, país.
  - Fecha de comprobación del coste y su acción (C4).
  - Lista de enlaces con sus formularios (C3).
- **Imágenes:** D6.
- **Variantes:** tabla con nombre, SKU, precio, coste, stock (con aviso de bajo stock según el umbral del producto), margen, margen tras anuncios y precio de equilibrio, además de añadir, editar y eliminar.
- **Ventas:** líneas de pedido (`OrderItem`) del producto, con número de pedido (enlace a `/pedidos/[id]`), fecha, estado, cantidad, precio unitario y total.
  - Selector de origen con REAL por defecto. TEST y DEMO solo se ven si se eligen explícitamente y llevan una marca visible.
  - Totales (unidades e ingresos) solo del origen seleccionado; nunca se mezclan orígenes.
  - Las 50 líneas más recientes, con la indicación «Mostrando las 50 más recientes».

E3. Crear `src/app/(app)/productos/[id]/editar/page.tsx` con el formulario de C2 (solo con `data:write`; si no hay permiso, redirige o muestra «Tu rol solo permite consultar»). Al guardar, vuelve a la ficha.

E4. Añadir el servicio `getProductPriceHistory(ctx, productId)`:

- `assertCan("data:read")`.
- Lee `AuditLog` con `organizationId`, `entityType: "Product"`, `entityId` y `action: "product.update"`, en orden descendente y con un máximo de 50.
- Devuelve fecha, actor (nombre del usuario, «Agente» o «Sistema») y solo los campos de la lista blanca (`price`, `unitCost`, `shippingCost`, `otherUnitCosts`, `paymentFeePct`, `adCostPerSale`) **que cambiaron**.
- Se omiten los registros sin cambios en esos campos.
- Los registros antiguos se muestran con los campos que tengan.

E5. Añadir el servicio `listProductSales(ctx, productId, origin)`, filtrado por `order.organizationId` y `order.dataOrigin`.

### Fase F — Listado

F1. Ampliar `listProducts` con:

- Filtros `categoryId`, `supplierId`, `sourcing` y `availability`, validados con Zod; los valores inválidos se ignoran.
- Orden `orden=reciente|precio_asc|precio_desc|margen_asc|margen_desc`. Precio se ordena en la base de datos; margen, en memoria con `Decimal` sobre el resultado (tope de 200).
- La consulta incluye la imagen principal, el proveedor y el número de variantes con stock bajo.

F2. Selector de vista con `vista=tabla|cuadricula`, que se conserva al filtrar:

- **Cuadrícula:** tarjetas con miniatura (o marcador), nombre, categoría, precio, margen y distintivos (estado, origen, «Stock bajo» o «Sin stock», «Coste sin comprobar»). Dos columnas a 390 px y de 3 a 4 en escritorio.
- **Tabla:** añade una miniatura pequeña junto al nombre y el distintivo de stock bajo.

F3. Duplicar producto (`duplicateProduct`), con el botón «Duplicar» en la ficha y en el listado (`data:write`):

- Crea «Copia de <nombre>» (recortado a 160 caracteres) en estado DRAFT.
- Copia lo indicado en S-7 y deja `supplierCostCheckedAt` en nulo.
- Audita `product.duplicate` con `sourceId`.
- Redirige a la ficha de la copia.

F4. Exportar CSV con la ruta `src/app/(app)/productos/exportar/route.ts` (GET), con el enlace «Exportar CSV» en el listado:

- `data:read` y los **mismos filtros** que el listado.
- Columnas: id, nombre, tipo, estado, origen, categoría, proveedor, SKU, SKU proveedor, moneda, precio, coste, envío, otros, comisión %, publicidad por venta, margen unitario, margen tras anuncios, precio de equilibrio, disponibilidad, stock, umbral, plazo mín., plazo máx., país, coste comprobado el, enlaces del proveedor (separados por espacio).
- `Content-Type: text/csv; charset=utf-8` y `Content-Disposition: attachment; filename="productos-AAAA-MM-DD.csv"`.
- Protección contra inyección de fórmulas (SEG-CSV).
- Auditoría `product.export` con el número de filas.

F5. Aviso de stock bajo en el listado: un contador sobre la lista («N productos con stock bajo o agotado») que enlaza al filtro correspondiente (`disponibilidad=stock_bajo`), calculado según S-5.

### Fase G — Cierre

G1. Actualizar `docs/DATA_MODEL.md` (nuevas columnas y tabla, y el SQL de reversión), `docs/SECURITY_MODEL.md` (subida y servicio de archivos, URLs externas, CSV), `docs/INTEGRATIONS.md` (almacenamiento local implementado) y `docs/CHANGELOG.md`.

G2. Pruebas nuevas, ampliando `tests/products.test.ts` o en `tests/suppliers.test.ts` y `tests/product-images.test.ts`: cálculos, proveedores (aislamiento, permisos, borrado bloqueado), validación de URL, *magic bytes* y tamaño, aislamiento al servir archivos, historial, ventas por origen, duplicado y CSV. Las pruebas de almacenamiento usan un directorio temporal, nunca `.local/uploads`.

G3. Hacer pasar `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` y `npm run build`. Repetir las capturas (`capturas-despues/`) de `/productos` (tabla y cuadrícula), `/productos/nuevo`, la ficha en cada pestaña y `/proveedores`, en escritorio y móvil.

## Fuera de alcance

- Scraping, lectura automática de precios o stock de marketplaces (AliExpress, Amazon, Dropi…), importación desde enlaces, y descarga en el servidor de imágenes externas o comprobación de que la URL es una imagen.
- Sugerencias de precio, comisión o coste de publicidad generadas por el sistema o por IA, y estimaciones de costes ausentes.
- Redimensionar, recomprimir o eliminar metadatos EXIF (incluida la ubicación GPS) de las imágenes, porque no hay librería de imágenes. Se avisa al usuario en la pestaña de Imágenes: «Las imágenes se guardan tal cual, incluidos sus metadatos».
- Almacenamiento en la nube (S3, R2…), URLs firmadas con caducidad y CDN.
- Mostrar las imágenes del producto en páginas de venta públicas (`/p/…`) o pasarlas a los agentes de IA.
- Exponer datos del proveedor (enlaces, SKU, coste, contacto) a los agentes de IA o a las páginas públicas.
- Importar productos por CSV.
- Variantes en las líneas de pedido (`OrderItem.variantId`) y ventas por variante.
- Inventario multibodega, movimientos de stock y reservas.
- `dataOrigin` en `Product`.
- Cambios en el cálculo de rentabilidad de pedidos y analítica (`/analitica`), que siguen usando los costes del pedido.
- **Requieren nueva autorización:**
  - hacer opcionales las columnas existentes de `ProductAsset` (alternativa a S-2);
  - fusionar o renombrar proveedores existentes;
  - rellenar `sourcing` en los productos existentes;
  - borrar proveedores en cascada.

## Criterios de aceptación

Cada criterio se verifica con sí o no. «Usuario lector» = rol VIEWER; «miembro» = MEMBER.

### Fase A

- **CA-1** Existe exactamente una migración nueva. Su SQL solo contiene `CREATE TYPE`, `CREATE TABLE`, `ALTER TABLE … ADD COLUMN`, `CREATE INDEX` y `ADD CONSTRAINT` de claves foráneas de la tabla nueva. No contiene `DROP`, `ALTER COLUMN`, `UPDATE`, `DELETE` ni `RENAME`.
- **CA-2** Tras aplicar la migración, los productos, variantes y proveedores existentes conservan todos sus valores. Las columnas nuevas valen `NULL`, salvo `ProductAsset.position`, cuyo valor por defecto es 0.
- **CA-3** El SQL de reversión está documentado en la carpeta de la migración y en `docs/DATA_MODEL.md`.
- **CA-4** Con precio 100 000, coste 40 000, envío 10 000, otros 0, comisión 3,5 % y publicidad 20 000, `profitability` devuelve:
  - comisión 3 500,00
  - margen tras anuncios 26 500,00
  - precio de equilibrio `(50 000 + 20 000) / 0,965` = 72 538,86

  Hay una prueba automatizada con estos valores.
- **CA-5** Si falta la comisión o la publicidad, `profitability` devuelve `null` en margen tras anuncios y precio de equilibrio, y `missing` lista el campo que falta. Con comisión 0 y publicidad 0 explícitas, sí devuelve valores.
- **CA-6** `variantEconomics` usa el precio y el coste de la variante cuando existen, y los del producto cuando son nulos (prueba automatizada).

### Fase B

- **CA-7** `/proveedores` aparece en la navegación lateral y lista solo los proveedores de la organización activa, con su número de productos.
- **CA-8** Se puede crear, editar y ver un proveedor con web, contacto, país, plazos habituales y notas. Su ficha lista sus productos con enlace.
- **CA-9** Un usuario lector ve `/proveedores` y las fichas, pero no ve formularios de edición, y el servicio rechaza sus escrituras con `ForbiddenError` (prueba).
- **CA-10** Un proveedor de la organización A no es accesible desde la organización B: la ficha da 404 y el servicio lanza `NotFoundError` (prueba).
- **CA-11** No se puede eliminar un proveedor con productos asociados; se muestra un mensaje en español. Sin productos, se elimina y queda auditado.
- **CA-12** El formulario de producto muestra un selector de proveedor en lugar del campo de texto. Enviar un `supplierId` de otra organización produce un error de validación y no asocia nada (prueba).
- **CA-13** Rellenar «o crea uno nuevo» crea el proveedor y lo asocia al producto en la misma operación.

### Fase C

- **CA-14** El formulario guarda y muestra origen, SKU del proveedor, plazo mín./máx., país, comisión (%), publicidad por venta y umbral de stock.
  - Un plazo mín. > máx. da error de campo.
  - Un país con más de 2 letras da error.
  - Una comisión ≥ 100 o negativa da error.
- **CA-15** Se pueden añadir hasta 10 enlaces de proveedor y eliminarlos. El undécimo se rechaza con un mensaje.
- **CA-16** «Marcar coste comprobado hoy» guarda la fecha y queda auditado. Con una fecha de hace 31 días, la ficha muestra el aviso de más de 30 días. Con dropshipping y sin fecha, muestra «sin comprobar». Con una fecha de hace 10 días, no muestra aviso.
- **CA-17** Tras editar el precio, el registro `product.update` contiene `before` y `after` de precio, coste, envío, otros, comisión, publicidad y proveedor (prueba).
- **CA-18** El stock de una variante se puede editar y la variante muestra margen, margen tras anuncios y precio de equilibrio (o «desconocido»).
- **CA-19** Ningún texto de la interfaz presenta la comisión o la publicidad como sugeridas o estimadas por el sistema.

### Fase D

- **CA-20** Se sube un JPG, un PNG y un WebP de menos de 5 MB, y se ven en la galería y como miniatura.
- **CA-21** Se rechazan, con un mensaje en español y sin crear fila ni archivo (prueba):
  - un archivo de 5 MB + 1 byte;
  - un SVG, aunque se renombre a `.png`;
  - un HTML renombrado a `.jpg`;
  - un GIF;
  - un archivo vacío.
- **CA-22** El archivo guardado en disco tiene un nombre `<uuid>.<ext>` bajo `org/<organizationId>/products/<productId>/`. El nombre original no aparece en la ruta de disco. Un `fileName` con `../` no permite escribir fuera de la raíz (prueba del adaptador).
- **CA-23** `GET /api/archivos/<id>`:
  - sin sesión, no devuelve el archivo (redirección a `/login` o 401/404);
  - con un usuario de otra organización, responde 404;
  - con un miembro de la organización, responde 200 con `Content-Type` igual al tipo detectado, `X-Content-Type-Options: nosniff`, una CSP con `sandbox` y `Cache-Control: private`.
- **CA-24** Se puede añadir una imagen por URL `https://…`. Se rechazan:
  - `http://…` (para imágenes solo se admite https);
  - `javascript:…`, `data:…` y `file:…`;
  - URLs con usuario o contraseña (`https://u:p@host/…`);
  - URLs de más de 2000 caracteres.
- **CA-25** Al guardar una imagen por URL no se hace ninguna petición desde el servidor a esa URL (revisión de código: no hay `fetch` hacia ella ni uso de `next/image` con fuentes externas). En el HTML aparece como `<img … referrerpolicy="no-referrer">`.
- **CA-26** «Marcar como principal» hace que esa imagen aparezca en la cabecera de la ficha y en la cuadrícula. Eliminar una imagen subida borra la fila y el archivo del disco.
- **CA-27** No se pueden añadir más de 10 imágenes por producto. Un lector no ve los controles de imágenes y el servicio rechaza sus escrituras (prueba).
- **CA-28** Un `productId` de otra organización en las acciones de imagen produce `NotFoundError` (prueba).

### Fase E

- **CA-29** La ficha muestra las pestañas Resumen, Precio y costes, Proveedor y enlaces, Imágenes, Variantes y Ventas. Cada una se abre con `?pestana=…`, la activa lleva `aria-current="page"`, y un valor desconocido muestra Resumen.
- **CA-30** A 390 px de ancho las pestañas son accesibles (desplazamiento horizontal, sin cortar texto) y la página no tiene desbordamiento horizontal general.
- **CA-31** El formulario completo de edición está en `/productos/[id]/editar` y guarda correctamente. La ficha ya no incluye el formulario largo en línea.
- **CA-32** La pestaña Precio y costes muestra el historial: tras cambiar el precio dos veces, aparecen dos entradas con fecha, actor y valor anterior y nuevo. Un cambio que solo afecta al estado no aparece en el historial. Un lector ve el historial.
- **CA-33** El historial no muestra campos fuera de la lista blanca ni el JSON de `metadata`.
- **CA-34** La pestaña Ventas muestra por defecto solo los pedidos REAL del producto. Al elegir TEST o DEMO aparece una marca visible y los totales cambian. Nunca se suman orígenes distintos (prueba del servicio con pedidos REAL y TEST).
- **CA-35** Los pedidos de otra organización nunca aparecen en Ventas (prueba).

### Fase F

- **CA-36** El listado permite alternar entre tabla y cuadrícula. La cuadrícula muestra miniatura o marcador, nombre, precio, margen y distintivos, y la vista elegida se conserva al aplicar filtros.
- **CA-37** Los filtros por categoría, proveedor, origen y disponibilidad (incluido «stock bajo») funcionan y pueden combinarse con la búsqueda, el tipo y el estado.
- **CA-38** Los órdenes por precio ascendente y descendente y por margen ascendente y descendente devuelven el orden correcto (prueba del servicio con al menos 3 productos).
- **CA-39** «Duplicar» crea un producto en borrador «Copia de …» con los mismos datos, características, variantes, enlaces e imágenes por URL, sin las imágenes subidas, y abre su ficha. El original no cambia y la acción queda auditada.
- **CA-40** «Exportar CSV» descarga un archivo con BOM UTF-8, separador `;`, las columnas indicadas y solo los productos de la organización que cumplen los filtros activos.
- **CA-41** Una celda cuyo valor empieza por `=`, `+`, `-`, `@`, tabulador o retorno de carro se exporta precedida de un apóstrofo `'`. Los valores con `;`, comillas o saltos de línea van entre comillas dobles, con las comillas duplicadas (prueba).
- **CA-42** Un producto con stock 3 y umbral 5 muestra «Stock bajo»; con stock 0, «Sin stock»; sin umbral y con stock 3, no muestra aviso. El contador del listado coincide con esos casos.

### Fase G y transversales

- **CA-43** `npm run typecheck`, `npx eslint src tests scripts prisma`, `npx vitest run` y `npm run build` terminan sin errores, y no se ha eliminado ni desactivado ninguna prueba o regla.
- **CA-44** Todos los enlaces externos (enlaces del proveedor, web del proveedor) se abren con `target="_blank"` y `rel="noopener noreferrer"`, y solo se aceptan `http:` y `https:` (validación con `new URL`, no solo con una expresión regular).
- **CA-45** Todas las escrituras nuevas (proveedor, enlace, imagen, coste comprobado, variante, duplicado, exportación) generan un registro de auditoría en la misma transacción (prueba de muestreo: al menos proveedor, imagen y duplicado).
- **CA-46** Todos los textos nuevos de la interfaz están en español, y el `.gitignore` sigue excluyendo el directorio de subidas.
- **CA-47** Las capturas posteriores no muestran errores de JavaScript ni respuestas HTTP incorrectas en las rutas revisadas.

## Riesgos y restricciones

### Seguridad de la subida de archivos (SEG-ARCH)

- El tipo se determina **por contenido** (*magic bytes*), nunca por extensión ni por el `Content-Type` del cliente. Solo se aceptan JPEG, PNG y WebP. SVG queda prohibido porque puede ejecutar scripts.
- El límite es de 5 MB por archivo, validado en el servidor sobre los bytes reales. `bodySizeLimit` de 6 MB es global para todas las Server Actions: esto aumenta ligeramente la exposición a peticiones grandes, pero sigue limitado y requiere sesión.
- El nombre de almacenamiento lo genera el servidor (UUID). El nombre original solo es un dato de presentación, saneado. El adaptador local verifica que la ruta resuelta queda dentro de la raíz.
- Los archivos se guardan **fuera de `public/`** y se sirven solo por `/api/archivos/[id]`, tras comprobar la sesión, la pertenencia a la organización y `data:read`. Las cabeceras impiden ejecutar o interpretar el contenido (`nosniff`, CSP `sandbox`, `Content-Type` fijo, `Cache-Control: private`).
- Las imágenes no se recomprimen, así que conservan sus metadatos EXIF. Se informa en la interfaz.
- Los archivos de pruebas se escriben en un directorio temporal. Nunca se leen ni se tocan `.env` ni las credenciales de `.local/capturas/cuenta.json`.

### URLs externas (SEG-URL)

- Solo se aceptan `http:` y `https:` (imágenes: solo `https:`), validadas con `new URL()`. Se rechazan las URLs con credenciales y las de más de 2000 caracteres. La URL se guarda tal como la introduce el usuario, sin normalizarla.
- **No se cargan en el servidor**: no hay `fetch`, ni vista previa del lado del servidor, ni `next/image` para fuentes externas. Así se evitan SSRF y costes.
- Los enlaces se muestran con `rel="noopener noreferrer"` (y `nofollow`) y `target="_blank"`. Las imágenes externas se cargan con `referrerPolicy="no-referrer"`. La CSP actual (`img-src https:`) ya lo permite: no hay que ampliarla.
- Una imagen externa puede desaparecer o cambiar sin aviso. La interfaz debe tolerar la imagen rota y mostrar el marcador.

### CSV (SEG-CSV)

- Para evitar la inyección de fórmulas, los valores que empiezan por `=`, `+`, `-`, `@`, `\t` o `\r` se prefijan con `'`.
- La exportación respeta `organizationId`, requiere `data:read` y queda auditada.
- El CSV incluye datos sensibles de negocio (costes y proveedor). Cualquier miembro con `data:read` puede exportar, igual que ya puede ver esos datos.

### Datos REAL, TEST y DEMO

- Los productos no tienen `dataOrigin`. La pestaña Ventas separa los pedidos por `Order.dataOrigin`, con REAL por defecto (RF-2), y nunca mezcla totales de orígenes distintos.
- Ni la comisión ni la publicidad de la ficha cambian los cálculos de pedidos y analítica, que siguen usando los costes de cada pedido. Hay que dejarlo claro en la interfaz («Estimación de planificación con tus datos; la rentabilidad real está en Rentabilidad»).

### Permisos y multiempresa

- Todas las consultas nuevas filtran por `organizationId`, directamente o a través del producto o pedido. Las páginas no usan Prisma directamente.
- VIEWER solo lee. Los agentes de IA no reciben datos de proveedor ni imágenes en esta iteración.
- El historial muestra a `data:read` una vista filtrada de la auditoría (S-9). No se amplía el acceso a `/admin/auditoria`.

### Rendimiento

- El listado sigue limitado a 200 productos. El orden por margen se hace en memoria sobre ese conjunto: si se supera el tope, el orden solo es exacto dentro de los 200 primeros según los filtros. Se indica con `ResultCount`.
- Las miniaturas se cargan con `loading="lazy"`. Las imágenes subidas se sirven sin redimensionar, lo que puede pesar en la cuadrícula. Las miniaturas generadas quedan para una iteración posterior.
- La pestaña Ventas e Historial se limitan a 50 registros.

### Migración

- La migración es aditiva y está autorizada. Cualquier `ALTER COLUMN`, rellenado de datos o borrado **requiere nueva autorización**.
- Se aplica en el clúster del proyecto (puerto 5433) con `npm run db:migrate:dev`. Nunca en el PostgreSQL del sistema (5432).
- No se debe detener ni reiniciar el servidor de desarrollo que arrancó el usuario. Si `prisma generate` obliga a reiniciarlo, hay que pedírselo al usuario.

## Siguientes iteraciones (sugeridas)

- Almacenamiento en la nube con URLs firmadas, generación de miniaturas y eliminación de EXIF.
- Imágenes del producto en páginas de venta públicas y como contexto de los agentes, con aprobación.
- `variantId` en las líneas de pedido y ventas por variante.
- Importación de productos por CSV.
- Hacer opcionales las columnas de `ProductAsset` para las imágenes externas (con autorización).
