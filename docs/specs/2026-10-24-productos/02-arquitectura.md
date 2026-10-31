# Arquitectura — Mejoras del módulo de Productos

Fecha: 2026-10-24 · Entrada: `01-especificacion.md` · Carpeta: `docs/specs/2026-10-24-productos/`

Documentación de Next.js consultada (versión instalada):
`01-app/03-api-reference/05-config/01-next-config-js/serverActions.md`, `.../proxyClientMaxBodySize.md`, `.../headers.md`, `01-app/02-guides/server-actions.md`, `01-app/02-guides/data-security.md` y `01-app/03-api-reference/03-file-conventions/route.md`.

---

## 1. Decisión

### 1.1 Enfoque general

Se amplía el módulo `products` y se crea el módulo `suppliers`, siguiendo las capas actuales: páginas y Server Actions en `src/app/**`, lógica en `src/server/modules/*` y cálculos puros en `calculations.ts`. Hay una sola migración aditiva (la autorizada). Las piezas de interfaz reutilizables van a los componentes compartidos (`ui.tsx`, `form.tsx` y un nuevo `media.tsx`), no a componentes locales del módulo.

### 1.2 Subida de imágenes: Route Handler dedicado (se aparta del supuesto S-11)

**Decisión:** la subida se hace con un **Route Handler** `POST /api/productos/[id]/imagenes`, con límite, sesión, permiso, comprobación de origen y limitación de frecuencia propios. **No** se sube `serverActions.bodySizeLimit`, que se queda en 1 MB por defecto. El resto de operaciones con imágenes (URL externa, texto alternativo, principal, eliminar) siguen siendo Server Actions, porque sus cuerpos son pequeños.

**Justificación de seguridad:**

1. `bodySizeLimit` es **global** (`serverActions.md`): se aplica a todas las Server Actions. Entre ellas hay acciones **públicas y sin sesión**: `src/app/p/actions.ts` (formularios de las páginas de venta) y `src/app/(auth)/actions.ts` (inicio de sesión y registro). Ninguna de esas rutas pasa por la redirección de `src/proxy.ts` (`/p/`, `/login` y `/registro` son públicas), y Next lee el cuerpo completo **antes** de que el código de la acción pueda rechazarlo. Con 6 MB, cualquier anónimo podría hacer que el servidor almacene en memoria 6 veces más datos por petición en esos puntos. El Route Handler limita el aumento a **una** ruta autenticada.
2. En el Route Handler, el límite se comprueba con `Content-Length` **antes** de leer el cuerpo (411 si falta, 413 si lo supera). Node impone la longitud declarada, así que un cliente no puede enviar más bytes de los que declara.
3. La protección CSRF de Next (comparar `Origin` con `Host`) **no** se aplica a los Route Handlers, así que se implementa de forma explícita y **más estricta** que la de las acciones: la documentación indica que una Server Action sin cabecera `Origin` se acepta con un aviso, y aquí se rechaza. Además se exige `Sec-Fetch-Site: same-origin` (si el navegador la envía) y una cabecera propia (`X-Aros-Upload: 1`). Esa cabecera obliga a un *preflight* CORS en cualquier petición desde otro origen, y la app no responde a esos *preflight*. Las cookies de Better Auth (SameSite=Lax) son una barrera adicional.
4. Nota sobre `src/proxy.ts`: con proxy, Next guarda en memoria hasta `proxyClientMaxBodySize` (10 MB por defecto) de cualquier cuerpo. Eso ya ocurre hoy en todas las rutas y no cambia con esta decisión. Si el cuerpo supera ese tope, se trunca **sin error** (`proxyClientMaxBodySize.md`). Por eso el límite propio de 5 MB + 64 KiB, comprobado antes de leer, queda claramente por debajo.

**Coste:** se necesita un formulario cliente que envíe con `fetch` (el componente compartido `FetchForm`). La subida no funciona sin JavaScript, lo que es aceptable en el área privada. Hay que actualizar S-11 y D5 de la especificación; ningún criterio de aceptación cambia.

**Alternativas descartadas:**
- Server Action con `bodySizeLimit: "6mb"`: aumenta la exposición de las acciones públicas sin sesión (punto 1).
- Server Action que recibe la imagen en base64 troceada: añade complejidad y no reduce el riesgo.
- Subida directa a un almacenamiento en la nube con URL firmada: está fuera de alcance (S-10).

### 1.3 Almacenamiento local y entrega de archivos

- `LocalFileStorage` implementa `FileStorage` en disco.
  - Raíz: `FILE_STORAGE_DIR`, o `<cwd>/.local/uploads` si no está definida. Ya está excluida por `/.local/` en `.gitignore`.
  - Las pruebas inyectan una raíz temporal (`mkdtemp`).
- **El usuario nunca aporta la clave.** El servidor la genera: `org/<organizationId>/products/<productId>/<randomUUID>.<jpg|png|webp>`. El adaptador aplica dos defensas:
  - valida la clave con una expresión regular cerrada (segmentos `[a-z0-9]`, UUID y extensión de la lista blanca);
  - comprueba que `path.relative(root, resolved)` no empieza por `..` ni es absoluta (Windows y POSIX).
- `put` escribe con `flag: "wx"` (nunca sobrescribe) tras `mkdir({ recursive: true })`.
- Las imágenes se sirven por `GET /api/archivos/[assetId]`:
  - sesión (vía `getTenantOrNull`), `data:read` y pertenencia del recurso a la organización activa; si algo falla, **404**;
  - `Content-Type` tomado del `mimeType` guardado y **revalidado** contra la lista blanca;
  - `X-Content-Type-Options: nosniff`;
  - `Content-Disposition: inline; filename="<uuid>.<ext>"` (nunca el nombre original);
  - `Content-Security-Policy: default-src 'none'; img-src 'self'; sandbox`;
  - `Cache-Control: private, max-age=300`;
  - `Cross-Origin-Resource-Policy: same-origin`.
- **CSP:** la política global de `next.config.ts` se aplica también a `/api/*`. Según `headers.md`, si dos reglas fijan la misma cabecera, gana la última. Se añade una regla `source: "/api/archivos/:path*"` **después** de la global con la CSP restrictiva, para que el resultado sea el mismo con independencia de cómo combine Next la cabecera de la ruta y la de la configuración. No hay que ampliar `img-src`: `'self'` cubre `/api/archivos` y `https:` cubre las imágenes externas.
- **Imágenes externas:** se pintan con `<img referrerPolicy="no-referrer" loading="lazy">`, nunca con `next/image`, y el servidor nunca hace `fetch` a esas URLs.

### 1.4 `ProductAsset` por URL externa (S-2)

**Bastan columnas nuevas.** Se aplica S-2 tal cual: `externalUrl` rellena, `storageKey = ""`, `mimeType = ""`, `sizeBytes = 0` y `fileName` = nombre de host. No hace falta volver opcional ninguna columna existente, así que la migración sigue siendo aditiva.

Los valores centinela quedan contenidos así:
- una sola función pura, `isExternalAsset(asset)` (`externalUrl !== null`), decide en todos los sitios;
- la ruta de archivos filtra `externalUrl: null` y además exige `storageKey !== ""`;
- borrar el archivo solo ocurre si el recurso no es externo;
- hay pruebas para estos casos.

*Una restricción `CHECK` en la base de datos que garantizara la coherencia sería un `ALTER TABLE … ADD CONSTRAINT` sobre una tabla existente. Queda fuera del CA-1 y **no** se incluye; si se quiere, «REQUIERE AUTORIZACIÓN».*

### 1.5 Rentabilidad: solo por producto

**Decisión:** `paymentFeePct` y `adCostPerSale` viven **solo en `Product`**; las variantes los heredan del producto (A4).

**Motivo:**
- S-4 exige que el usuario indique **ambos** valores de forma explícita. Un valor por defecto de la organización se presentaría como dato del producto sin que el usuario lo hubiera decidido para ese producto, lo que va en contra de CA-19 («nunca sugerido ni estimado»).
- El coste de publicidad por venta varía mucho entre productos.

**Descartada:** valor por defecto de la organización con sobreescritura por producto. Se podría añadir más adelante con otra migración aditiva (`Organization.defaultPaymentFeePct`), que necesitaría autorización.

Los cálculos se hacen con `Decimal` en `src/server/modules/products/calculations.ts`. Ver contratos en §3.4.

### 1.6 Duplicar y exportar CSV

- **Duplicar:**
  - Requiere `data:write`. Todo ocurre en una transacción: crear la copia (DRAFT, «Copia de …»), copiar características, variantes, enlaces e imágenes **externas**, y auditar `product.duplicate` con `{ sourceId }` (entidad = la copia).
  - Las imágenes subidas no se copian (S-7).
  - `supplierCostCheckedAt = null`.
- **CSV:**
  - Route Handler `GET /productos/exportar` con `data:read` y los **mismos filtros** que el listado. Los filtros los procesa el mismo `parseProductFilters`.
  - Tope de 5 000 filas. Si se alcanza, se indica en la última línea (`# Exportación truncada a 5000 filas`) y en la auditoría.
  - Auditoría `product.export` con `{ rows, filters, truncated }`.
  - Celdas con el helper puro `src/lib/csv.ts`: separador `;`, BOM, comillas dobles si hay `;`, `"`, `\r` o `\n`, y comillas duplicadas.
  - Protección contra fórmulas: prefijo `'` si la celda empieza por `= + - @ \t \r`. Se aplica **literalmente** según CA-41, también a importes negativos (un margen negativo se exporta como texto `'-1500.00`). Es una consecuencia conocida; eximir los números que cumplan `^-\d+(\.\d+)?$` sería seguro, pero cambia CA-41 y solo se haría si la especificación lo ajusta.
  - **`dataOrigin`:** los productos no tienen origen (fuera de alcance), así que el CSV de productos no mezcla orígenes. Tampoco incluye datos de pedidos. La separación REAL/TEST/DEMO solo aplica a la pestaña Ventas (§1.7).
  - Es una petición GET con efecto de auditoría. Un sitio ajeno podría provocar una descarga en el navegador de la víctima, pero no leerla (no hay CORS). El único efecto es un registro de auditoría de más. Se acepta y se documenta. Cabeceras: `Cache-Control: no-store` y `X-Content-Type-Options: nosniff`.

### 1.7 Historial y ventas

- **Historial:** `getProductPriceHistory(ctx, productId)` en el módulo nuevo `products/history.ts`.
  - Requiere `data:read` y comprueba que el producto pertenece a la organización.
  - Consulta: `db.auditLog.findMany({ where: { organizationId, entityType: "Product", entityId: productId, action: "product.update" }, orderBy: { createdAt: "desc" }, take: 50 })`. El índice existente `[organizationId, entityType, entityId]` cubre la consulta.
  - El `metadata` se valida con Zod (`before`/`after` como registros de `string | null`). Solo se extraen los campos de la lista blanca **que cambian**, y los registros sin cambios se descartan.
  - Los nombres de los actores salen de `Membership` de la **misma organización**: así no se filtran nombres de usuarios ajenos. Si el actor ya no es miembro, se muestra «Usuario (ya no es miembro)»; los demás casos se muestran como «Agente» o «Sistema».
  - La transformación es una función pura exportada (`priceChangesFromAudit`) que se prueba aparte.
- **Ventas:** `listProductSales(ctx, productId, origin)` en `products/sales.ts`.
  - Requiere `data:read`. `origin` se valida con `z.enum(DataOrigin)` y vale `REAL` por defecto.
  - Líneas: `orderItem.findMany({ where: { productId, order: { organizationId, dataOrigin: origin } }, take: 50, orderBy: { order: { orderedAt: "desc" } } })`.
  - Totales del origen seleccionado, sin `CANCELLED` (como en `finance/summary.ts`), **agrupados por moneda**, con `$queryRaw` parametrizado (`SUM(quantity * "unitPrice")`). Se permite por ADR-002, filtra por `organizationId` y no mezcla monedas ni orígenes.

---

## 2. Mapa de cambios

### 2.1 Compartidos (llevan la mejora a toda la app)

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/components/ui.tsx` | modificado | `PageHeader` admite `media?: ReactNode`, que sustituye al icono (imagen principal en la cabecera). Nuevo `SegmentedNav` (alternador de vista accesible por enlaces, `aria-current`). Nuevo `ExternalLink` (`target="_blank"`, `rel="noopener noreferrer nofollow"`; solo pinta enlace si el protocolo es http/https, comprobado con `new URL`). Nuevo `StockBadge` («Stock bajo» / «Sin stock»). |
| `src/components/form.tsx` | modificado | Nuevo `FileField` (input `file` con `FieldShell`, errores y pista). Nuevo `FetchForm`: formulario cliente que envía `FormData` con `fetch` a un Route Handler, expone el resultado a través del mismo `FormContext` (los campos muestran sus errores como en `ActionForm`) y llama a `router.refresh()` si todo va bien. Envía la cabecera `X-Aros-Upload: 1`. |
| `src/components/media.tsx` | nuevo | Componente cliente `Thumbnail` (`<img>` con `referrerPolicy="no-referrer"`, `loading="lazy"`, `decoding="async"`; si falla la carga muestra un marcador con `Package`) y `ImagePlaceholder`. Incluye un único `eslint-disable-next-line @next/next/no-img-element` justificado (regla de rendimiento, no de seguridad: `next/image` descargaría las URLs externas en el servidor). |
| `src/app/globals.css` | modificado (mínimo) | `.filter-bar > select` con anchura mínima coherente para 7 controles en escritorio. No hacen falta más cambios: la cuadrícula usa utilidades de Tailwind. |
| `src/components/shell/nav.ts` | modificado | Entrada «Proveedores» (`/proveedores`, icono `Truck`) tras «Productos». |
| `src/lib/labels.ts` | modificado | Grupos `productSourcing`, `productSort` (reciente, precio ↑/↓, margen ↑/↓), `productView` (tabla, cuadrícula), `stockFilter` (`stock_bajo`). |
| `src/lib/csv.ts` | nuevo | `csvCell(value)`, `toCsv(header, rows, { separator: ";", bom: true })`. Puro, sin dependencias. |
| `src/lib/product-images.ts` | nuevo | `isExternalAsset(asset)` y `productImageSrc(asset)` (externa → `externalUrl`; subida → `/api/archivos/<id>`). Pura y válida en cliente. |
| `src/server/validation.ts` | modificado (aditivo) | `safeUrl({ httpsOnly?, max = 2000 })`: valida con `new URL`; solo `http:`/`https:` (o solo `https:`); rechaza usuario o contraseña; guarda el texto tal cual. También `optionalCountry` (ISO 3166-1 alfa-2 en mayúsculas), `optionalPercent(max = "99.99")` (admite coma, hasta 2 decimales) y `optionalDays` (entero 0–365). `optionalUrl` **no cambia**. |
| `src/server/tenancy.ts` | modificado | Nuevo `getTenantOrNull()` con la misma lógica que `requireTenant`, pero devuelve `null` sin sesión. `requireTenant` pasa a ser `(await getTenantOrNull()) ?? redirect("/login")`, con el mismo comportamiento. |
| `src/server/http.ts` | nuevo | Guardas para Route Handlers: `assertSameOriginMutation(request)` (Origin obligatorio, igual a `x-forwarded-host ?? host`; `Sec-Fetch-Site` = `same-origin` si existe; cabecera `X-Aros-Upload: 1`), `assertBodyLimit(request, maxBytes)` (411/413) y `jsonFromState(state)` (`ActionState` → `Response` con 200, 400, 403, 404 o 429). |
| `src/server/integrations/types.ts` | modificado | `FileStorage` añade `read(key): Promise<Uint8Array \| null>` y `signedUrl` pasa a ser opcional (§3.6). |
| `src/server/integrations/storage/local.ts` | nuevo | `LocalFileStorage` (`put`, `read`, `delete`, validación de clave y raíz). |
| `src/server/integrations/storage/index.ts` | nuevo | `getFileStorage()`: hoy solo `local`. Lee `FILE_STORAGE_DIR` en cada llamada (las pruebas pueden cambiarlo). |
| `src/server/integrations/catalog.ts` | modificado | STORAGE `implemented: true`, «Almacenamiento local en disco». |
| `next.config.ts` | modificado | Regla de cabeceras extra para `/api/archivos/:path*` (CSP restrictiva), después de la global. **No** se añade `serverActions.bodySizeLimit`. |
| `.env.example` | modificado | Línea comentada `# FILE_STORAGE_DIR=.local/uploads` con su explicación. `.env` no se toca. |

### 2.2 Datos

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `prisma/schema.prisma` | modificado | Enum `ProductSourcing`; columnas nuevas en `Product`, `Supplier` y `ProductAsset`; modelo `ProductSupplierLink`; relación `Product.supplierLinks`; `@@index([productId, position])` en `ProductAsset`. Se corrige el comentario de `shippingCost`/`otherUnitCosts` (sin «comisiones de plataforma»), que es solo un comentario de Prisma y no genera SQL. |
| `prisma/migrations/<ts>_products_sourcing_media/migration.sql` | nuevo | Generado por Prisma y revisado a mano (§4.2). |
| `prisma/migrations/<ts>_products_sourcing_media/down.sql` | nuevo | SQL de reversión, solo como referencia; Prisma no lo ejecuta. |
| `docs/DATA_MODEL.md` | modificado | Columnas nuevas, tabla nueva, SQL de reversión y lista de migraciones. |

### 2.3 Servicios

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/server/modules/products/calculations.ts` | modificado (aditivo) | `profitability`, `variantEconomics`, `stockAlert`, `productStockAlert`, `supplierCostStatus`, `compareByMargin`. `unitEconomics` no cambia. |
| `src/server/modules/products/service.ts` | modificado | `productInputSchema` (campos C1, `supplierId`, `newSupplierName`; se elimina `supplierName`). `resolveSupplier` pasa a `resolveSupplierForProduct` (comprueba la organización y crea o reutiliza por nombre). Auditoría `product.update` ampliada (C5). `ProductFilters` y `parseProductFilters` ampliados. `listProducts` con filtros, orden, imagen principal, proveedor y alerta de stock. Nuevos: `countStockAlerts`, `getProductOverview`, `updateVariant`, `markSupplierCostChecked`, `addSupplierLink`, `deleteSupplierLink`, `duplicateProduct`. |
| `src/server/modules/products/images.ts` | nuevo | `validateImageUpload`, `detectImageType`, `sanitizeDisplayFileName`, `addProductImageUpload`, `addProductImageUrl`, `setPrimaryImage`, `updateImageAlt`, `deleteProductImage`, `listProductImages`, `getStoredProductImage`, `imageResponseHeaders`. |
| `src/server/modules/products/history.ts` | nuevo | `priceChangesFromAudit` (pura) y `getProductPriceHistory`. |
| `src/server/modules/products/sales.ts` | nuevo | `listProductSales`. |
| `src/server/modules/products/export.ts` | nuevo | `exportProductsCsv(ctx, filters, now?)`. |
| `src/server/modules/suppliers/service.ts` | nuevo | `supplierInputSchema`, `listSuppliers`, `listSupplierOptions`, `getSupplier`, `createSupplier`, `updateSupplier`, `deleteSupplier`. |

### 2.4 Interfaz y rutas

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/app/(app)/productos/page.tsx` | modificado | Filtros nuevos, orden, `SegmentedNav` tabla/cuadrícula (conserva los parámetros), cuadrícula con `Thumbnail`, aviso de stock bajo con enlace a `disponibilidad=stock_bajo`, «Exportar CSV» y «Duplicar». |
| `src/app/(app)/productos/product-grid.tsx` | nuevo | Tarjetas de la cuadrícula (componente de servidor; la miniatura es `Thumbnail`). |
| `src/app/(app)/productos/product-form.tsx` | modificado | Seis secciones (C2), selector de proveedor y «o crea uno nuevo». Prop nueva obligatoria `suppliers`. |
| `src/app/(app)/productos/nuevo/page.tsx` | modificado | Carga `listSupplierOptions` y la pasa al formulario. |
| `src/app/(app)/productos/[id]/page.tsx` | modificado (reescrito) | Cabecera común con `media`, `TabNav` con `?pestana=` y una pestaña por componente. Se quita el formulario en línea. |
| `src/app/(app)/productos/[id]/tabs/*.tsx` | nuevos | `summary.tsx`, `pricing.tsx`, `supplier.tsx`, `images.tsx`, `variants.tsx`, `sales.tsx` (componentes de servidor que reciben datos ya calculados). |
| `src/app/(app)/productos/[id]/image-upload.tsx` | nuevo | Usa `FetchForm` + `FileField` contra `/api/productos/[id]/imagenes`, con aviso EXIF. |
| `src/app/(app)/productos/[id]/editar/page.tsx` | nuevo | Formulario completo; sin `data:write` muestra «Tu rol solo permite consultar». |
| `src/app/(app)/productos/actions.ts` | modificado | Acciones nuevas: `duplicateProductAction`, `markSupplierCostCheckedAction`, `addSupplierLinkAction`, `deleteSupplierLinkAction`, `updateVariantAction`, `addProductImageUrlAction`, `setPrimaryImageAction`, `updateImageAltAction`, `deleteProductImageAction`. `updateProductAction` redirige a la ficha. |
| `src/app/(app)/productos/exportar/route.ts` | nuevo | GET CSV (§1.6). |
| `src/app/api/productos/[id]/imagenes/route.ts` | nuevo | POST de subida (§1.2). |
| `src/app/api/archivos/[assetId]/route.ts` | nuevo | GET de archivo (§1.3). |
| `src/app/(app)/proveedores/page.tsx`, `nuevo/page.tsx`, `[id]/page.tsx`, `actions.ts`, `supplier-form.tsx` | nuevos | Sección Proveedores (B2). |

### 2.5 Pruebas y documentación

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `tests/products.test.ts` | modificado | Cálculos (CA-4/5/6/42 y CA-16 con `now` fijo), validación (CA-14), auditoría ampliada (CA-17), proveedor de otra organización y alta implícita (CA-12/13), enlaces (CA-15), coste comprobado, `updateVariant` (CA-18), filtros y orden (CA-37/38), duplicado (CA-39), historial (CA-32/33), ventas por origen y aislamiento (CA-34/35). |
| `tests/suppliers.test.ts` | nuevo | CA-7, CA-9, CA-10, CA-11 y nombre duplicado. |
| `tests/product-images.test.ts` | nuevo | Firmas (JPEG, PNG, WebP, SVG renombrado, HTML renombrado, GIF, vacío) y 5 MB + 1 (CA-21); clave y recorrido de rutas (CA-22); `getStoredProductImage` entre organizaciones y `imageResponseHeaders` (CA-23); URL externa (CA-24); principal y borrado con archivo (CA-26); máximo 10 y lector (CA-27); otra organización (CA-28). Raíz en `os.tmpdir()`. |
| `tests/csv.test.ts` | nuevo | CA-41, BOM, separador y comillas. |
| `tests/http-guards.test.ts` | nuevo | `assertSameOriginMutation` y `assertBodyLimit` con combinaciones de cabeceras. |
| `docs/SECURITY_MODEL.md`, `docs/INTEGRATIONS.md`, `docs/CHANGELOG.md`, `docs/ARCHITECTURE.md` | modificados | Subida por Route Handler y motivo, entrega de archivos, URLs externas, CSV, almacenamiento local, módulo `suppliers` en la lista de módulos. |
| `docs/specs/2026-10-24-productos/01-especificacion.md` | a actualizar por quien lleve la especificación | S-11 y D5 sustituidos por §1.2 de este documento. |

---

## 3. Contratos

### 3.1 Componentes compartidos

```ts
// ui.tsx (aditivo; compatible hacia atrás)
PageHeader(props & { media?: ReactNode })          // si media existe, sustituye al icono
SegmentedNav({ label, items }: { label: string; items: { href: string; label: string; current: boolean; icon?: LucideIcon }[] })
ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) // texto plano si el protocolo no es http/https
StockBadge({ alert }: { alert: "LOW" | "OUT" | null })

// form.tsx (aditivo)
FileField(BaseFieldProps & { accept: string; required?: boolean })
FetchForm({ endpoint, children, className, headers? }: {
  endpoint: string; children: ReactNode; className?: string;
}) // POST multipart; espera JSON con forma ActionState; usa FormContext; router.refresh() si ok

// media.tsx (nuevo, "use client")
Thumbnail({ src, alt, size = "md", className }: { src: string | null; alt: string; size?: "sm" | "md" | "lg" | "fill"; className?: string })
```

### 3.2 Tenencia y guardas HTTP

```ts
// tenancy.ts
export const getTenantOrNull: () => Promise<TenantSession | null>;  // nuevo
export const requireTenant: () => Promise<TenantSession>;           // misma firma y comportamiento

// http.ts
export const MAX_IMAGE_BYTES = 5_242_880;
export const MAX_UPLOAD_REQUEST_BYTES = MAX_IMAGE_BYTES + 65_536;
export function assertSameOriginMutation(request: Request): void;       // lanza HttpError(403)
export function assertBodyLimit(request: Request, maxBytes: number): void; // HttpError(411 | 413 | 415)
export function jsonFromState(state: ActionState, status?: number): Response;
```

### 3.3 Productos (servicio)

```ts
productInputSchema // añade: sourcing?, supplierId?, newSupplierName?, supplierSku?, leadTimeMinDays?, leadTimeMaxDays?
                   // (refine mín ≤ máx → error en leadTimeMaxDays), shipsFromCountry?, paymentFeePct?, adCostPerSale?,
                   // lowStockThreshold?. Elimina supplierName.

export interface ProductFilters {
  q?: string; status?: string; type?: string;
  categoryId?: string; supplierId?: string; sourcing?: string;
  availability?: string;   // valor de Availability o "stock_bajo"
  orden?: string;          // reciente | precio_asc | precio_desc | margen_asc | margen_desc
}
export function parseProductFilters(params: Record<string, string | undefined>): ProductFilters; // ignora lo inválido

listProducts(ctx, filters?): Promise<ProductListItem[]>
  // ProductListItem = fila de Product + category{name} + supplier{id,name} + primaryImage (asset | null)
  //   + economics: UnitEconomics + profit: Profitability + stockAlert: "LOW" | "OUT" | null + supplierCost
countStockAlerts(ctx): Promise<number>   // productos no archivados con alerta (S-5)
getProduct(ctx, id): Promise<ProductDetail>   // include ampliado: supplierLinks, assets (position asc)
getProductOverview(ctx, id): Promise<{
  product: ProductDetail; economics: UnitEconomics; profit: Profitability;
  variants: (ProductVariant & { economics: UnitEconomics; profit: Profitability; stockAlert: StockAlert })[];
  stockAlert: StockAlert; supplierCost: SupplierCostStatus; primaryImage: ProductAsset | null;
  supplierDefaultLeadTime: { min: number | null; max: number | null } | null;
}>  // calcula `now` en el servicio, no en el render
updateVariant(ctx, input: unknown)                 // data:write, auditoría product.variant.update
markSupplierCostChecked(ctx, productId)            // data:write, now en el servicio, auditoría product.supplierCost.checked
addSupplierLink(ctx, input: unknown)               // { productId, url, label? }; máx. 10; auditoría product.link.create
deleteSupplierLink(ctx, linkId)                    // auditoría product.link.delete
duplicateProduct(ctx, productId): Promise<Product> // auditoría product.duplicate { sourceId, skippedUploads }
```

**Compatibilidad:**
- `createProduct`, `updateProduct`, `getProduct` y `listProducts` mantienen sus firmas. Los tipos devueltos solo **añaden** propiedades, así que siguen funcionando sin cambios `investigaciones/[id]/page.tsx`, `investigaciones/nuevo/page.tsx`, `prisma/seed.mts` y las pruebas que llaman a `createProduct`.
- **Rotura:** desaparece `supplierName`. Zod descarta las claves desconocidas, así que quien lo envíe no recibe error pero el proveedor **no** se asocia. Solo hay que adaptar `product-form.tsx` (único emisor). Ninguna prueba ni el seed lo usan (comprobado con búsqueda).
- `ProductForm` añade la prop obligatoria `suppliers: { id: string; name: string }[]`. Hay que adaptar `productos/nuevo/page.tsx` y el nuevo `editar/page.tsx`; la ficha deja de usarlo.

### 3.4 Cálculos (puros, `Decimal`)

```ts
export interface ProfitabilityInput extends UnitEconomicsInput {
  paymentFeePct: DecimalInput | null;  // null = no indicado; 0 explícito = válido
  adCostPerSale: DecimalInput | null;
}
export interface Profitability {
  paymentFee: string | null;            // round2(price × pct / 100)
  marginAfterAds: string | null;        // price − variable − paymentFee − ads
  marginAfterAdsRatio: number | null;   // ratio(marginAfterAds, price)
  breakEvenPrice: string | null;        // round2((variable + ads) / (1 − pct/100))
  missing: ("paymentFeePct" | "adCostPerSale")[];
}
export function profitability(input: ProfitabilityInput): Profitability;
export function variantEconomics(product: ProfitabilityInput, variant: { price: DecimalInput | null; unitCost: DecimalInput | null }):
  { economics: UnitEconomics; profit: Profitability };
export type StockAlert = "LOW" | "OUT" | null;
export function stockAlert(stock: number | null, threshold: number | null): StockAlert;
export function productStockAlert(p: { stockQuantity: number | null; lowStockThreshold: number | null }, variants: { stock: number | null }[]): StockAlert; // la peor
export type SupplierCostStatus = { kind: "UNCHECKED" | "STALE" | "OK" | "NOT_APPLICABLE"; days: number | null };
export function supplierCostStatus(sourcing: ProductSourcing | null, checkedAt: Date | null, now: Date): SupplierCostStatus; // STALE si > 30 días
export function compareByMargin(a, b, dir: "asc" | "desc"): number; // Decimal, sin flotantes
```

Detalles:
- `dec(null)` devuelve 0. Por eso `profitability` comprueba **antes** si el valor es `null` o `undefined`, para no tratar un dato ausente como 0.
- El divisor `1 − pct/100` nunca llega a 0, porque la validación limita `pct` a 99,99 o menos.

### 3.5 Imágenes

```ts
export const MAX_IMAGES_PER_PRODUCT = 10;
export type ImageType = { mime: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp" };
export function detectImageType(bytes: Uint8Array): ImageType | null;
export function validateImageUpload(bytes: Uint8Array): ImageType;  // ValidationError: vacío, > 5 MB, tipo no admitido
export function sanitizeDisplayFileName(name: string): string;       // ≤ 120, sin / \ ni controles
export interface UploadedImage { bytes: Uint8Array; fileName: string; altText?: string | null }
addProductImageUpload(ctx, productId, file: UploadedImage, deps?: { storage?: FileStorage }): Promise<ProductAsset>
addProductImageUrl(ctx, input: unknown /* { productId, url (https), altText? } */): Promise<ProductAsset>
setPrimaryImage(ctx, assetId): Promise<void>
updateImageAlt(ctx, input: unknown /* { assetId, altText } */): Promise<void>
deleteProductImage(ctx, assetId, deps?): Promise<void>
listProductImages(ctx, productId): Promise<ProductAsset[]>
getStoredProductImage(ctx, assetId, deps?): Promise<{ body: Uint8Array; mime: ImageType["mime"]; downloadName: string }> // NotFoundError
export function imageResponseHeaders(mime: string, downloadName: string, size: number): Headers;
```

Detalles de la implementación:
- `addProductImageUpload`:
  1. `assertCan("data:write")`.
  2. `validateImageUpload` (comprueba `bytes.byteLength`, no `file.size`).
  3. Comprueba que el producto pertenece a la organización.
  4. Genera la clave.
  5. `storage.put`.
  6. Transacción: `SELECT … FOR UPDATE` sobre la fila de `Product` (evita superar 10 con subidas concurrentes), recuento, `position = max + 1`, `create` y `audit("product.image.create", { fileName, mimeType, sizeBytes })`.
  7. Si la transacción falla, `storage.delete(key)` y se relanza el error.
- `setPrimaryImage`: en la transacción, renumera `[elegida, …resto por posición]` como 0..n−1 y audita `product.image.primary`.
- `deleteProductImage`: transacción (borra la fila y audita `product.image.delete`). Después, si no es externa, `storage.delete`; un fallo solo se registra con `console.error` y un identificador.

Route Handler `POST /api/productos/[id]/imagenes`, en este orden:
1. `assertSameOriginMutation`.
2. `assertBodyLimit(MAX_UPLOAD_REQUEST_BYTES)` y `Content-Type` multipart.
3. `getTenantOrNull()` → 401 si no hay sesión.
4. `hitRateLimit({ scope: "product.image.upload", subject: userId, limit: 60, windowSeconds: 3600, organizationId })` → 429.
5. `request.formData()`; `file` debe ser un `File`.
6. `runAction(null, () => addProductImageUpload(...))` → `revalidatePath` → `jsonFromState`.

Firma: `POST(request: NextRequest, ctx: RouteContext<"/api/productos/[id]/imagenes">)` con `await ctx.params`.

### 3.6 `FileStorage`

```ts
export interface FileStorage {
  readonly provider: string;
  put(key: string, body: Uint8Array, contentType: string): Promise<StoredFile>;
  read(key: string): Promise<Uint8Array | null>;            // nuevo
  /** URL temporal de lectura (adaptadores en la nube). El local no la ofrece: se sirve por /api/archivos/<id>. */
  signedUrl?(key: string, expiresInSeconds: number): Promise<string>;  // pasa a opcional
  delete(key: string): Promise<void>;                       // idempotente (ENOENT = ok)
}
```

Compatibilidad: no existía ningún adaptador ni ninguna llamada, así que no hay nada que adaptar.

### 3.7 Proveedores

```ts
supplierInputSchema // name (1–120), website: safeUrl(), contactInfo (≤500), country: optionalCountry,
                    // defaultLeadTimeMinDays/MaxDays: optionalDays (mín ≤ máx), notes (≤2000)
listSuppliers(ctx, { q? }): Promise<(Supplier & { productCount: number })[]>   // data:read, take 200
listSupplierOptions(ctx): Promise<{ id: string; name: string }[]>
getSupplier(ctx, id): Promise<Supplier & { products: Pick<Product, "id" | "name" | "status" | "price" | "currency">[] }> // no archivados
createSupplier(ctx, input) / updateSupplier(ctx, id, input)  // data:write; P2002 → ValidationError { name: ["Ya existe un proveedor con ese nombre."] }
deleteSupplier(ctx, id)  // data:write; si hay productos (incluidos los archivados) → PolicyError
                         // «Reasigna o quita el proveedor de sus N productos antes de eliminarlo»
```

Auditoría: `supplier.create|update|delete` con `entityType: "Supplier"`.

### 3.8 Historial, ventas y exportación

```ts
getProductPriceHistory(ctx, productId): Promise<{
  at: Date; actor: string; changes: { field: PriceField; before: string | null; after: string | null }[];
}[]>
export function priceChangesFromAudit(entries: { createdAt: Date; actorType: ActorType; actorUserId: string | null; metadata: unknown }[], names: Map<string, string>): …
listProductSales(ctx, productId, origin?: unknown): Promise<{
  origin: DataOrigin; lines: {...}[]; limited: boolean;
  totals: { currency: string; units: number; revenue: string }[];   // sin CANCELLED, nunca mezcla orígenes
}>
exportProductsCsv(ctx, filters: ProductFilters, now = new Date()): Promise<{ filename: string; body: string; rows: number; truncated: boolean }>
```

---

## 4. Datos y seguridad

### 4.1 Esquema (migración aditiva autorizada)

Se crea exactamente lo que indica A1 de la especificación:
- `CREATE TYPE "ProductSourcing"`.
- `ADD COLUMN` (todas anulables y sin valor por defecto, salvo `ProductAsset.position INT NOT NULL DEFAULT 0`):
  - en `Product`: `sourcing`, `supplierSku`, `leadTimeMinDays`, `leadTimeMaxDays`, `shipsFromCountry VARCHAR(2)`, `supplierCostCheckedAt`, `paymentFeePct DECIMAL(5,2)`, `adCostPerSale DECIMAL(14,2)`, `lowStockThreshold`;
  - en `Supplier`: `website`, `country VARCHAR(2)`, `defaultLeadTimeMinDays`, `defaultLeadTimeMaxDays`;
  - en `ProductAsset`: `externalUrl`, `altText`, `position`.
- `CREATE TABLE "ProductSupplierLink"` con su FK `ON DELETE CASCADE` hacia `Product`.
- `CREATE INDEX` en `ProductAsset(productId, position)` y `ProductSupplierLink(productId)`.

`position` con `DEFAULT 0` en Postgres 17 no reescribe la tabla (valor por defecto constante), y `ProductAsset` está vacía.

**Reversible** (`down.sql`, solo como referencia):

```sql
DROP TABLE IF EXISTS "ProductSupplierLink";
DROP INDEX IF EXISTS "ProductAsset_productId_position_idx";
ALTER TABLE "ProductAsset" DROP COLUMN "position", DROP COLUMN "altText", DROP COLUMN "externalUrl";
ALTER TABLE "Supplier" DROP COLUMN "defaultLeadTimeMaxDays", DROP COLUMN "defaultLeadTimeMinDays", DROP COLUMN "country", DROP COLUMN "website";
ALTER TABLE "Product" DROP COLUMN "lowStockThreshold", DROP COLUMN "adCostPerSale", DROP COLUMN "paymentFeePct",
  DROP COLUMN "supplierCostCheckedAt", DROP COLUMN "shipsFromCountry", DROP COLUMN "leadTimeMaxDays",
  DROP COLUMN "leadTimeMinDays", DROP COLUMN "supplierSku", DROP COLUMN "sourcing";
DROP TYPE IF EXISTS "ProductSourcing";
```

*Ejecutar la reversión borra los datos introducidos después: «REQUIERE AUTORIZACIÓN» en el momento de hacerlo. Además, borrar las imágenes subidas del disco no forma parte del SQL.*

**No se incluye** (cada punto «REQUIERE AUTORIZACIÓN» si se quisiera):
- volver opcionales las columnas de `ProductAsset`;
- `CHECK` de coherencia en `ProductAsset`;
- índice `OrderItem(productId)`, que podría convenir para Ventas cuando crezca el volumen;
- rellenar `sourcing`;
- fusionar proveedores;
- borrado en cascada de proveedores.

### 4.2 Procedimiento de migración (clúster del puerto 5433)

1. `npm run db:status`: el clúster del proyecto debe estar activo. Nunca se usa el PostgreSQL del sistema (5432).
2. `npx prisma migrate dev --create-only --name products_sourcing_media`.
   - Revisar `migration.sql`: solo `CREATE TYPE`, `CREATE TABLE`, `ALTER TABLE … ADD COLUMN`, `CREATE INDEX` y `ADD CONSTRAINT … FOREIGN KEY` de la tabla nueva (CA-1).
   - **Si Prisma detecta deriva (*drift*) y propone reiniciar la base de datos, se detiene todo:** un *reset* borra datos y «REQUIERE AUTORIZACIÓN».
3. Añadir `down.sql` en la carpeta y comprobar con `npx prisma migrate status` que Prisma no protesta por el archivo extra. Si protestara, moverlo a `README.md` dentro de la misma carpeta.
4. `npm run db:migrate:dev` (aplica la migración) y `npx prisma generate`. En Prisma 7, `migrate dev` ya no genera el cliente automáticamente; ejecutarlo dos veces no tiene efectos.
5. **Aviso al usuario:** tras regenerar el cliente de Prisma hay que **reiniciar a mano `npm run dev` y `npm run worker`**. Los procesos en marcha conservan el cliente antiguo en memoria y fallarían con las columnas nuevas. El agente no los detiene ni los reinicia.
6. `npx vitest run`: la base de datos de pruebas aplica la migración con `prisma migrate deploy` en `tests/global-setup.ts`.

### 4.3 Permisos (`assertCan`)

| Operación | Permiso |
|---|---|
| Listar o ver productos, proveedores, imágenes, historial, ventas y archivos; exportar CSV | `data:read` |
| Crear, editar, duplicar, gestionar variantes, enlaces, imágenes y coste comprobado; CRUD de proveedores | `data:write` |

- VIEWER no ve los formularios (la página usa `can()`) y el servicio rechaza sus escrituras con `ForbiddenError`.
- Los agentes (`actorType: "AGENT"`) tienen `data:write`, pero ningún agente invoca estos servicios en esta iteración.
- Los contextos de los agentes construyen objetos explícitos (revisados `offers/service.ts:317` y `sales-pages/service.ts`), así que los campos nuevos de proveedor no les llegan.

### 4.4 Auditoría (en la misma transacción)

| Acción | Metadatos |
|---|---|
| `product.update` | `before`/`after` con `price`, `unitCost`, `shippingCost`, `otherUnitCosts`, `paymentFeePct`, `adCostPerSale`, `supplierId`, `status`; riesgo 2 |
| `product.variant.update` | variante y campos cambiados |
| `product.supplierCost.checked` | `{ at }` |
| `product.link.create` / `product.link.delete` | `{ host }`, sin la ruta completa |
| `product.image.create` / `product.image.delete` / `product.image.primary` | `{ fileName, mimeType, sizeBytes, external }`, nunca el contenido |
| `product.duplicate` | `{ sourceId, skippedUploads }` |
| `product.export` | `{ rows, truncated, filters }`; es una lectura, se audita con `audit(ctx, …)` sin transacción porque es la única escritura |
| `supplier.create` / `supplier.update` / `supplier.delete` | `{ name }` |

### 4.5 REAL / TEST / DEMO

- `Product` y `Supplier` no tienen `dataOrigin` (fuera de alcance). El listado, el CSV y los cálculos de la ficha no leen pedidos, así que no mezclan orígenes.
- La pestaña Ventas usa `?origen=REAL|TEST|DEMO`, con REAL por defecto; un valor inválido vale REAL.
  - Con TEST o DEMO se muestran `OriginBadge` y un `Notice` amarillo: «no son ventas reales».
  - Los totales salen solo del origen elegido y se agrupan por moneda.
- Texto obligatorio junto a la rentabilidad: «Estimación de planificación con tus datos; la rentabilidad real está en Rentabilidad».

### 4.6 Otros controles

- **URLs:** `safeUrl` con `new URL`; imágenes solo `https:`; sin credenciales; máximo 2000 caracteres. Se muestran solo con `ExternalLink`. No hay `fetch` de servidor hacia URLs del usuario: se revisa con una búsqueda de `fetch(` en `products/` y `suppliers/` antes de cerrar.
- **Archivos:** guardados fuera de `public/`; tipo por *magic bytes*; nombre generado; rutas confinadas a la raíz; sin SVG ni GIF.
- **Multiempresa:** todas las consultas filtran por `organizationId`, directamente o a través de `product`/`order`. Antes de usar un `supplierId`, se comprueba que es de la organización.

---

## 5. Orden de implementación

Cada paso termina con `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` en verde. Al cerrar las fases 3, 5 y 6 se ejecuta además `npm run build`.

**Fase 0. Base sin esquema (no requiere migración)**
1. `src/lib/csv.ts` + `tests/csv.test.ts`.
2. `validation.ts` (`safeUrl`, `optionalCountry`, `optionalPercent`, `optionalDays`) con sus pruebas.
3. `calculations.ts`: `profitability`, `variantEconomics`, `stockAlert`, `productStockAlert`, `supplierCostStatus` y `compareByMargin`, con pruebas. Usan tipos locales (`"OWN" | …` como literal) hasta que exista el enum generado.
4. `integrations/types.ts` (`read` y `signedUrl?`), `storage/local.ts`, `storage/index.ts`, y en `images.ts` solo las funciones puras (`detectImageType`, `validateImageUpload`, `sanitizeDisplayFileName`, `imageResponseHeaders`). Pruebas del adaptador en un directorio temporal (CA-21 parcial y CA-22).
5. `tenancy.ts` (`getTenantOrNull`), `src/server/http.ts` + `tests/http-guards.test.ts`.
6. `ui.tsx`, `form.tsx` y `media.tsx`: componentes nuevos todavía sin usar (compilan y pasan el linter).

**Fase 1. Migración (A1–A2)**
7. Editar `schema.prisma` y seguir **§4.2** al pie de la letra. Escribir `down.sql` y actualizar `docs/DATA_MODEL.md`.
8. Cambiar los literales de la fase 0 por los enums generados.
9. **Pedir al usuario que reinicie `npm run dev` y `npm run worker`.**

**Fase 2. Proveedores y formulario de producto (B, C1–C2, C5)**
10. `suppliers/service.ts` + `tests/suppliers.test.ts`.
11. `productInputSchema`, `resolveSupplierForProduct` y la auditoría ampliada, junto con el cambio de `product-form.tsx` (selector y secciones) y de `nuevo/page.tsx` **en el mismo paso** (por la rotura de `supplierName`). Pruebas CA-12/13/14/17.
12. Páginas `/proveedores` y la entrada en `nav.ts`.

**Fase 3. Enlaces, coste comprobado y variantes (C3, C4, C6)**
13. `addSupplierLink`, `deleteSupplierLink`, `markSupplierCostChecked` y `updateVariant`, con sus acciones y pruebas. De momento se muestran en la ficha actual, en tarjetas provisionales.

**Fase 4. Imágenes (D)**
14. Servicios de `images.ts` + `tests/product-images.test.ts` (con `deps.storage` en un directorio temporal).
15. Route Handlers `/api/productos/[id]/imagenes` y `/api/archivos/[assetId]`, y regla de cabeceras en `next.config.ts`. Catálogo STORAGE y `.env.example`.
16. Interfaz de imágenes: `image-upload.tsx`, galería, acciones de URL, texto alternativo, principal y eliminar.

**Fase 5. Ficha por pestañas, edición, historial y ventas (E)**
17. `history.ts` y `sales.ts` con pruebas (CA-32–35).
18. `getProductOverview`, `editar/page.tsx` y reescritura de `[id]/page.tsx` con `TabNav` y `tabs/*`. Las tarjetas provisionales de la fase 3 pasan a sus pestañas.

**Fase 6. Listado (F)**
19. `parseProductFilters`, `listProducts` ampliado (filtros y orden) y `countStockAlerts`, con pruebas CA-37/38/42.
20. `duplicateProduct` + acción + prueba CA-39.
21. `export.ts` + `productos/exportar/route.ts` + prueba (CA-40, con filtros y aislamiento).
22. `page.tsx` (cuadrícula, `SegmentedNav`, filtros, aviso de stock, botones) y `product-grid.tsx`.

**Fase 7. Cierre (G)**
23. Documentación (`SECURITY_MODEL`, `INTEGRATIONS`, `CHANGELOG`, `ARCHITECTURE`), comprobaciones completas y `npm run build`.
24. Capturas en `capturas-despues/` con datos TEST. Nunca se leen `.env` ni `.local/capturas/cuenta.json`.

---

## 6. Riesgos y cómo probarlos

| Riesgo | Mitigación | Cómo probarlo |
|---|---|---|
| CSRF en el Route Handler de subida (Next no lo protege) | `assertSameOriginMutation` (Origin obligatorio, `Sec-Fetch-Site`, cabecera propia) + SameSite | `tests/http-guards.test.ts`: sin Origin → 403; otro host → 403; `Sec-Fetch-Site: cross-site` → 403; sin cabecera propia → 403; correcto → pasa. Prueba manual con `curl` desde otro origen. |
| Cuerpo enorme o sin `Content-Length` | 411/413 antes de leer; validación de bytes reales en el servicio | Pruebas de guardas y de servicio (5 MB + 1 → `ValidationError`, sin fila ni archivo en el directorio temporal). |
| Tipo falso (SVG o HTML renombrado) | *Magic bytes*; lista blanca revalidada al servir; `nosniff` + CSP `sandbox` | CA-21 en `product-images.test.ts`; `imageResponseHeaders` con valores exactos. |
| Recorrido de rutas o sobrescritura | Clave generada con expresión regular cerrada, `path.relative` y `flag: "wx"` | Prueba del adaptador con claves `../x`, `org/../../x`, rutas absolutas y `C:\…` → error; nada escrito fuera de la raíz. |
| La CSP de la configuración pisa la de la ruta | Regla específica tras la global, con el mismo valor | Tras `npm run build && npm start`, `curl -I` autenticado a `/api/archivos/<id>`: la CSP contiene `sandbox`. Se añade a la lista de CA-23. |
| Acceso entre organizaciones a archivos | `getStoredProductImage` filtra por `product.organizationId`; 404 uniforme | Prueba del servicio (CA-23, CA-28) y prueba manual con dos cuentas TEST. |
| Archivo huérfano si falla la transacción | `delete` en el `catch`; borrado tolerante | Prueba que fuerza el fallo (producto con 10 imágenes): el directorio queda vacío. |
| Carrera al superar 10 imágenes o 10 enlaces | `SELECT … FOR UPDATE` sobre el producto en la transacción | Prueba con `Promise.all` de 3 subidas sobre 9 existentes: queda en 10 y se producen 2 errores. |
| Valores centinela de S-2 mal interpretados | `isExternalAsset` único; la ruta exige `externalUrl: null` y `storageKey !== ""` | Prueba: el GET de un recurso externo da `NotFoundError`; al borrarlo no se llama a `storage.delete` (*spy*). |
| Rotura por `supplierName` | Cambio del formulario en el mismo paso; búsqueda de usos | `rg supplierName src tests prisma` sin resultados al cerrar la fase 2; prueba de CA-12/13. |
| `dec(null)` = 0 oculta datos ausentes | Comprobación explícita de `null` antes de `dec` | CA-5 (falta uno → `null`) frente a 0 explícito → valores. |
| Orden por margen inexacto por encima de 200 | Se documenta con `ResultCount` | Prueba CA-38 con 3 productos; el texto de `ResultCount` ya avisa del tope. |
| Contador de stock bajo distinto de la insignia | Un solo `productStockAlert` para contador, insignia, filtro y CSV | Prueba CA-42 con los tres casos; se compara `countStockAlerts` con el filtro. |
| Rendimiento: 200 miniaturas implican 200 peticiones que validan sesión | `Cache-Control: private, max-age=300`, `loading="lazy"` | Revisión manual en desarrollo (pestaña Red); las miniaturas generadas quedan para otra iteración. |
| Prisma propone *reset* por deriva | Detenerse; «REQUIERE AUTORIZACIÓN» | Paso 2 de §4.2 (`--create-only`). |
| Procesos con el cliente Prisma antiguo | Aviso explícito al usuario para reiniciar `dev` y `worker` | Tras la fase 1, abrir `/productos` y ejecutar `npm run worker -- --once` sin errores de columnas. |
| `down.sql` en la carpeta de migración | `prisma migrate status` | Paso 3 de §4.2; si falla, se usa `README.md`. |
| Inyección de fórmulas o CSV mal formado | `csvCell` puro | `tests/csv.test.ts` (CA-41) y apertura manual en Excel con configuración regional española. |
| Fuga de datos de proveedor a la IA | Los contextos de los agentes son objetos explícitos | Revisión con búsqueda de `runAgent(` en `src/server`: ningún contexto incluye `supplier*` ni `assets`. |
| Imagen externa rota o cambiada | `Thumbnail` con `onError` → marcador | Prueba manual con una URL https inexistente. |
| `react-hooks/purity` (`Date.now()` en el render) | `now` en `getProductOverview` y en `export.ts` | ESLint en verde; CA-16 con `now` inyectado en la prueba. |
