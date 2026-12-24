# Arquitectura: Dropi, descubrir e importar productos ganadores

Fecha: 2026-11-07 · Paso 2 (diseño técnico) · Entrada: [`00-requerimiento.md`](./00-requerimiento.md) y [`01-especificacion.md`](./01-especificacion.md) · Actualizada el 2026-11-08 con el cambio de requisitos «modo dueño único» (§8)

## 0. Requiere autorización

**Nada de lo planificado requiere autorización.** Lo he comprobado punto por punto:

| Punto | Resultado |
|---|---|
| Migración | **Es solo aditiva.** Crea 3 enums y 3 tablas nuevas, con sus índices y claves foráneas, y todas esas claves salen de las tablas nuevas. Las relaciones inversas en `Organization` y `Product` son campos virtuales de Prisma y no generan SQL. No hay ningún `ALTER TABLE` ni `DROP` sobre tablas existentes (§4.4). Los 4 campos del modo dueño único van dentro del `CREATE TABLE "ProductScoutSettings"`, así que siguen siendo aditivos (§8.6). |
| `Product.dataOrigin` | No se añade, porque implicaría cambiar una tabla existente. Se aplica la regla S-8 de la especificación. |
| Reglas de seguridad y lint | No se desactiva ninguna. La única excepción de ESLint que se reutiliza es la de `<img>`, que ya está en `src/components/media.tsx`, y no se añade ninguna nueva. |
| Cambios de firma | Todos son compatibles con el código actual: solo se añaden parámetros opcionales o funciones extraídas (§3 y §8.3). |

**Condición de parada.** Si al generar la migración `prisma migrate dev` detecta *drift* y propone **reiniciar la base de datos**, o el SQL generado contiene un `ALTER` o un `DROP` sobre una tabla existente, hay que parar. Eso sería un cambio destructivo y **REQUIERE AUTORIZACIÓN**. Para detectarlo a tiempo, la migración se genera con `--create-only` y se revisa antes de aplicarla (§6, paso 1).

---

## 1. Decisión

**Enfoque elegido: un módulo nuevo, `src/server/modules/catalog`.** Tiene su propio *staging* de candidatos (`CatalogCandidate`), separado de `Product`, y un adaptador `CatalogProvider` con dos implementaciones. En la de Dropi, todo el contrato no verificado está en `dropi-client.ts`. El token se guarda cifrado en un modelo propio (`CatalogConnection`). La puntuación sigue dos reglas:

- todo lo numérico (margen, stock, demanda, total y clasificación) lo calcula `scoring.ts`;
- el agente `product-scout` solo aporta los criterios cualitativos (PAS, demostración y riesgos), y su `normalize` usa el mismo `scoring.ts` para que el resultado guardado no dependa del modelo.

Importar un candidato reutiliza las piezas del módulo de productos, adaptadas para funcionar dentro de una transacción (§3.2), de modo que todo queda en una sola transacción auditada.

**Por qué:**

- Respeta las capas, con las páginas llamando a servicios y los servicios usando `TenantContext`, `parseInput`, `assertCan` y `audit(…, tx)`.
- Separa los datos no verificados de los productos reales.
- Mantiene el secreto fuera de `Integration.settings`, que es un campo explícitamente no secreto.
- Limita a un único archivo lo que habrá que corregir después del sondeo.

**Alternativas descartadas:**

- **Guardar los candidatos como `Product` en DRAFT:** mezclaría datos sin revisar con el catálogo y con sus métricas, y obligaría a añadir `dataOrigin` a `Product`, que no es un cambio aditivo.
- **Guardar el token en `Integration.settings`:** ese campo está documentado como no secreto, y mezclarlo rompería el modelo de seguridad.
- **Un token global en `.env` (`DROPI_INTEGRATION_KEY`) para toda la app:** no sería multi-tenant. Esa variable solo la usa el script de sondeo.
- **Que el modelo calcule el margen o el total:** lo prohíben RN-2 y el requerimiento.
- **Hacer scraping o conectarse con usuario y contraseña:** lo prohíbe el requerimiento (RN-5).
- **Un Route Handler para la sincronización:** no hace falta. Basta una Server Action que encole la tarea.

---

## 2. Mapa de cambios

### 2.1 Datos y configuración

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `prisma/schema.prisma` | modificado | Añade los enums `CatalogCandidateStatus`, `CandidateVerdict` y `CatalogAuthHeader`, y los modelos `CatalogConnection`, `ProductScoutSettings` y `CatalogCandidate`. Añade relaciones inversas virtuales en `Organization` (`catalogConnections`, `productScoutSettings`, `catalogCandidates`) y en `Product` (`catalogCandidate CatalogCandidate?`). |
| `prisma/migrations/<ts>_catalog_candidates/migration.sql` | nuevo | Lo genera `prisma migrate dev --create-only`. Solo contiene `CREATE TYPE`, `CREATE TABLE`, `CREATE [UNIQUE] INDEX` y `ADD CONSTRAINT … FOREIGN KEY` en las tablas nuevas. |
| `.env.example` | modificado | Añade las claves **sin valores reales**: `APP_ENCRYPTION_KEY=` (con un comentario sobre cómo generarla: 32 bytes en base64), `DROPI_API_BASE_URL=`, `DROPI_AUTH_HEADER=dropi-integration-key` y `DROPI_INTEGRATION_KEY=` (solo para el sondeo). |

### 2.2 Servidor

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/server/crypto/secrets.ts` | nuevo | Funciones `encryptSecret`, `decryptSecret` e `isEncryptionConfigured`, con AES-256-GCM (§3.1). |
| `src/server/modules/catalog/provider.ts` | nuevo | Interfaz `CatalogProvider`, tipos `CatalogItem` y `CatalogFilters`, y el esquema Zod de `CatalogItem`, que normaliza las URL https y los decimales. |
| `src/server/modules/catalog/mock-provider.ts` | nuevo | Al menos 8 ítems deterministas, que cubren todos los casos de la especificación (punto 9). |
| `src/server/modules/catalog/dropi-client.ts` | nuevo | **El único archivo con el contrato de Dropi**: rutas, cabeceras, nombres de campo y mapeo. Empieza con el comentario «CONTRATO NO VERIFICADO». |
| `src/server/modules/catalog/redact.ts` | nuevo | Función pura `sanitizeRaw()` y la expresión regular de claves con datos personales. La usan el cliente y el sondeo. No usa `server-only` ni importa la base de datos. |
| `src/server/modules/catalog/credentials.ts` | nuevo | Función interna `loadDropiCredentials(ctx)`, que descifra el token. Solo la importan `connection.ts` y `sync.ts`. |
| `src/server/modules/catalog/connection.ts` | nuevo | Funciones `connectDropi`, `testDropiConnection`, `disconnectDropi` y `getConnectionStatus`. |
| `src/server/modules/catalog/settings.ts` | nuevo | Funciones `getScoutSettings` y `updateScoutSettings` (supuestos de margen). |
| `src/server/modules/catalog/scoring.ts` | nuevo | Funciones puras con `Decimal`: `candidateMargin`, `marginPoints`, `stockPoints`, `riskPoints`, `composeScore` y `verdictFor`. |
| `src/server/modules/catalog/sync.ts` | nuevo | `syncCatalog(ctx, payload, run, deps?)`: hace el upsert idempotente y la auditoría `catalog.sync`. |
| `src/server/modules/catalog/service.ts` | nuevo | Funciones `listCandidates`, `parseCandidateFilters`, `getCandidate`, `discardCandidate`, `importCandidate`, `scoutCandidate` y `candidatesToScout`. |
| `src/server/modules/catalog/schemas.ts` | nuevo | Payloads Zod de las tareas, el esquema del token, el de los supuestos y el del desglose guardado (que se lee con `safeParse`). |
| `src/server/modules/agents/definitions/product-scout.ts` | nuevo | Agente `product-scout` (§3.5). |
| `src/server/modules/agents/types.ts` | modificado | Añade `"product-scout"` a la unión `AgentKey`. |
| `src/server/modules/agents/registry.ts` | modificado | Añade `"product-scout": productScout` a `AGENTS`. |
| `src/server/modules/jobs/registry.ts` | modificado | Añade las tareas `dropi.catalog-sync` y `dropi.scout-candidates` a `JOB_TYPES`. |
| `src/server/modules/jobs/results.ts` | modificado | Añade los textos de resultado de los dos tipos nuevos en `describeJobResult`: el número de candidatos traídos, creados, actualizados e inválidos, y el de analizados, fallidos y simulados. |
| `src/server/modules/products/service.ts` | modificado | Extrae `createProductInTx(ctx, tx, data)` del cuerpo de `createProduct`, que pasa a llamarla. El comportamiento no cambia. |
| `src/server/modules/products/images.ts` | modificado | Añade `addExternalImagesInTx(ctx, tx, productId, urls)` para el producto recién creado, que audita `product.image.create` por imagen. |
| `src/server/modules/suppliers/service.ts` | modificado | `resolveSupplierForProduct` recibe un cuarto parámetro opcional, `createDefaults?: { country?: string }`, que solo se aplica al crear un proveedor. |
| `src/server/permissions.ts` | modificado | Añade `"catalog.import": 2` a `ACTION_RISK`. Así, `importCandidate` llama a `assertAgentMayPerform` como segunda barrera, además de comprobar que el actor es USER. |

Los cambios del modo dueño único se listan aparte, en §8.2.

### 2.3 Interfaz

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/app/(app)/productos/page.tsx` | modificado | Añade `LinkButton` «Descubrir» → `/productos/descubrir` en `actions` del `PageHeader`, visible para quien tenga `data:read`. |
| `src/app/(app)/productos/descubrir/page.tsx` | nuevo | Lista con filtros en la URL, formulario «Traer candidatos» y botón «Analizar con IA». |
| `src/app/(app)/productos/descubrir/[id]/page.tsx` | nuevo | Detalle con el desglose, los riesgos, los datos que faltan, los supuestos y las acciones. |
| `src/app/(app)/productos/descubrir/ajustes/page.tsx` | nuevo | Conexión con Dropi y supuestos de margen. |
| `src/app/(app)/productos/descubrir/actions.ts` | nuevo | Server Actions (§3.7). |
| `src/app/(app)/productos/descubrir/import-form.tsx` | nuevo | Cliente. Confirmación de la importación, con el campo `price` si el precio sugerido es desconocido y el aviso de la regla S-9. Usa `Disclosure` y `ActionForm` de `form.tsx`. |
| `src/app/(app)/productos/descubrir/labels.ts` | nuevo | Etiquetas en español de la clasificación, el estado, los riesgos y los criterios. |

**Componentes compartidos.** Se reutilizan sin cambios `PageHeader`, `LinkButton`, `Table`, `Th`, `Td`, `TableLink`, `Badge`, `OriginBadge`, `SimulatedBadge`, `EmptyState`, `Notice`, `ResultCount`, `DescriptionList`, `Card` y `Stat` de `ui.tsx`; `ActionForm`, `TextField`, `SelectField`, `SubmitButton`, `FormSection` y `Disclosure` de `form.tsx`; y `Thumbnail` de `media.tsx`, que ya usa `<img>` con `referrerPolicy="no-referrer"`. No hace falta modificar `ui.tsx`, `form.tsx`, `globals.css` ni `shell/*`. Si al implementar se necesita una insignia de clasificación, se construye con `Badge` y sus tonos, sin crear un componente nuevo en `ui.tsx`.

### 2.4 Pruebas, scripts y documentación

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `.local/dropi-sondeo.mts` | nuevo | Sondeo de solo lectura (§3.8). Está ignorado por Git y no se versiona. |
| `tests/crypto.test.ts` | nuevo | Pruebas de cifrado (CA-2). |
| `tests/catalog.test.ts` | nuevo | Conexión, servicio, importación, descarte, aislamiento y permisos (CA-3 a CA-5, CA-11 a CA-14 y CA-23 a CA-28). |
| `tests/catalog-scoring.test.ts` | nuevo | Margen, puntos y clasificación (CA-15 a CA-17 y CA-21). |
| `tests/dropi-client.test.ts` | nuevo | Cliente Dropi con un `fetch` falso (CA-6 y CA-7). |
| `tests/agents.test.ts` | modificado | Pruebas de `mock`, `normalize` y `check` de `product-scout` (CA-18 a CA-20). |
| `tests/jobs.test.ts` | modificado | Payloads y ejecución de las dos tareas (CA-10, CA-11, CA-13 y CA-22). |
| `docs/SECURITY_MODEL.md` | modificado | En §5 «Secretos», documenta los secretos por organización cifrados con `APP_ENCRYPTION_KEY`, qué pasa si se pierde la clave (hay que reconectar) y la redacción de `raw`. |
| `docs/ARCHITECTURE.md` | modificado | Añade `catalog` a la lista de módulos, un agente más en §5 y una nota del ADR sobre el contrato no verificado. |

---

## 3. Contratos

### 3.1 Cifrado: `src/server/crypto/secrets.ts`

```ts
import "server-only";
export function isEncryptionConfigured(env?: Record<string, string | undefined>): boolean;
export function encryptSecret(plain: string, env?: Record<string, string | undefined>): string; // "v1:<iv>:<tag>:<ct>" en base64
export function decryptSecret(blob: string, env?: Record<string, string | undefined>): string;
export class EncryptionKeyMissingError extends PolicyError {} // «Falta configurar APP_ENCRYPTION_KEY»
```

**Clave:**

- Se lee de `env.APP_ENCRYPTION_KEY`; por defecto, de `process.env`.
- Se intenta decodificar primero como hexadecimal de 64 caracteres y después como base64.
- Se acepta solo si decodifica exactamente a 32 bytes. Si falta o no es válida, se lanza `EncryptionKeyMissingError`. Su valor nunca se imprime ni se incluye en un mensaje de error.

**Cifrado:**

- Usa `createCipheriv("aes-256-gcm", key, iv)` con un `iv = randomBytes(12)` y una etiqueta de 16 bytes.
- El AAD es la cadena fija `"airos:v1"`, que liga el texto cifrado a la versión del formato.

**Descifrado:**

- Si el prefijo no es `v1` o las partes no son válidas, lanza un error genérico («No se pudo descifrar el secreto»).
- Si `decipher.final()` falla porque se manipuló el texto o la etiqueta, también lanza el error genérico.

El parámetro `env` solo existe para las pruebas. Ninguna función de este archivo registra nada en los logs.

### 3.2 Cambios compatibles en módulos existentes

```ts
// products/service.ts — nueva exportación; createProduct conserva su firma y comportamiento
export async function createProductInTx(ctx: TenantContext, tx: Tx, data: z.output<typeof productInputSchema>, supplierDefaults?: { country?: string }): Promise<Product>;
//  → crea el producto (con su categoría, su proveedor y sus características) y audita `product.create`. No llama a assertCan:
//    la llamada la hace el servicio que ya lo comprobó. createProduct = assertCan + parseInput + $transaction(createProductInTx).

// products/images.ts — nueva exportación
export async function addExternalImagesInTx(ctx: TenantContext, tx: Tx, productId: string, urls: string[]): Promise<number>;
//  → valida cada URL con safeUrl({ httpsOnly: true }), descarta las inválidas, crea como máximo 10 ProductAsset (posiciones 0..n−1)
//    y audita `product.image.create` por cada imagen. El producto debe ser de ctx.organizationId: se comprueba con findFirst.

// suppliers/service.ts — cuarto parámetro opcional
export async function resolveSupplierForProduct(ctx, tx, input, createDefaults?: { country?: string }): Promise<string | null>;
//  → solo afecta a la rama de creación (supplier.create con country). Las llamadas actuales no cambian.
```

Todas estas modificaciones son compatibles con las llamadas actuales, así que no hay que adaptar ningún archivo.

### 3.3 Adaptador de catálogo

```ts
// provider.ts
export interface CatalogFilters { category?: string; q?: string; minPrice?: number; maxPrice?: number; maxItems: number }
export interface CatalogItem {
  externalId: string; name: string; description: string | null; imageUrls: string[];
  supplierCost: Decimal | null; suggestedPrice: Decimal | null; stock: number | null;
  category: string | null; supplierName: string | null; raw: Record<string, unknown>; // ya saneado
}
export interface CatalogProvider { readonly source: "simulado" | "dropi"; listProducts(f: CatalogFilters, signal: AbortSignal): Promise<{ items: CatalogItem[]; skippedInvalid: number }> }

// mock-provider.ts
export function createMockCatalogProvider(): CatalogProvider; // source "simulado"; ids "sim-001"…; sin aleatoriedad

// dropi-client.ts — CONTRATO NO VERIFICADO: confirmar con .local/dropi-sondeo.mts
export const DROPI_CONTRACT: { catalogPath: string; method: "GET"; pageParam: string; sizeParam: string; /* … */ };
export interface DropiConfig { baseUrl: URL; token: string; authHeader: "INTEGRATION_KEY" | "BEARER" }
export function dropiConfigFromEnv(env?: Record<string, string | undefined>): { baseUrl: URL; defaultAuthHeader: CatalogAuthHeader };
export function dropiAuthHeaders(token: string, mode: CatalogAuthHeader): Record<string, string>;
export async function dropiRawRequest(cfg: DropiConfig, query: Record<string, string>, deps?: { fetch?: typeof fetch; signal?: AbortSignal; sleep?: (ms: number) => Promise<void> }): Promise<{ status: number; body: unknown }>;
export function createDropiCatalogProvider(cfg: DropiConfig, deps?: { fetch?: typeof fetch; sleep?: … }): CatalogProvider;
export class DropiError extends PolicyError {} // los mensajes son genéricos y nunca incluyen la respuesta ni el token
```

**Comportamiento del cliente Dropi:**

- **URL base.** `dropiConfigFromEnv` exige que `DROPI_API_BASE_URL` sea https y que su host sea `dropi.co` o termine en **`.dropi.co`**. Comparar solo con `endsWith("dropi.co")` aceptaría `evildropi.co`. Si la variable falta, falla con «Falta configurar DROPI_API_BASE_URL». No hay valor por defecto, porque la URL no está verificada.
- **Petición:**
  - usa `method: "GET"` y `redirect: "error"` (sin redirecciones, para evitar SSRF);
  - envía `User-Agent: AIRevenueOS/<versión> (+catalog-read)` y `Accept: application/json`;
  - la versión es una constante del archivo;
  - aplica un timeout de 15 s por intento con `AbortSignal.any([signal, AbortSignal.timeout(15_000)])`.
- **Respuesta.** El cuerpo se lee como texto con un tope de 5 MB antes de hacer `JSON.parse`.
- **Reintentos:**
  - como máximo 2 (3 intentos en total), solo ante errores de red, 429 o 5xx;
  - la espera es de 500 ms × 2ⁿ, o la de `Retry-After` si es menor de 10 s;
  - no se reintenta ante 400, 401, 403 ni 404, ni si el `signal` externo se abortó.
- **Paginación.** Se pagina hasta llegar a `maxItems` o a una página vacía, con un tope de 20 páginas.
- **Mapeo.** Cada ítem se valida con un `z.object` del contrato provisional, en modo `passthrough`. Si no es válido, se cuenta en `skippedInvalid` y no se guarda. Los válidos se mapean a `CatalogItem`:
  - en `imageUrls` solo quedan URL https, como máximo 10;
  - el dinero pasa por `dec()`, y se descartan los valores negativos o que no sean numéricos;
  - `raw` se guarda como `sanitizeRaw(item)`.

**Saneado de `raw`.** `sanitizeRaw` es una función pura en `redact.ts`:

- elimina las claves que coincidan con `/(e-?mail|phone|tel[eé]fono|document|address|direcci[oó]n|\bnit\b|c[eé]dula|user|owner|token|key|password|secret)/i`;
- limita la profundidad a 6 niveles;
- recorta las cadenas a 500 caracteres;
- limita el tamaño total serializado a 16 KB y, si se supera, descarta las claves sobrantes.

**Aislamiento (CA-8).** Las rutas y los nombres de campo de Dropi aparecen **solo** en `DROPI_CONTRACT` y en el esquema de ese archivo. `connection.ts` y `sync.ts` usan `createDropiCatalogProvider` sin conocer ninguna ruta.

### 3.4 Servicios del módulo `catalog`

En todos los servicios se cumple lo siguiente:

- El primer parámetro es `ctx: TenantContext`.
- La entrada se valida con `parseInput` y el permiso con `assertCan`.
- Toda consulta filtra por `organizationId: ctx.organizationId`.
- Si el registro no existe o pertenece a otra organización, se lanza `NotFoundError("El candidato")` (CA-27).
- Cada escritura se audita con `audit(ctx, …, tx)` dentro de la misma transacción.

| Función | Permiso y actor | Efecto | Auditoría |
|---|---|---|---|
| `connectDropi(ctx, raw: {token, authHeader})` | `settings:manage`; el actor debe ser `USER` (si no, `ForbiddenError`) | Valida el token: `trim`, de 16 a 512 caracteres, sin espacios, regex `^[\x21-\x7E]+$`. Comprueba `isEncryptionConfigured()`. Hace upsert por `(organizationId, provider "dropi")` con `encryptedToken`, `tokenLast4`, `authHeader`, `status CONFIGURED`, `lastError null` y `createdById`. | `catalog.connect`, riesgo 2, con `{provider, tokenLast4, authHeader}` |
| `testDropiConnection(ctx, deps?)` | `settings:manage`, USER | Descifra el token y llama a `listProducts({maxItems: 1})` **fuera** de la transacción. Después, en una transacción, guarda `status` (CONFIGURED o ERROR), `lastCheckedAt` y `lastError`, este último con un mensaje genérico de una lista cerrada («Credencial rechazada (401/403)», «Dropi no respondió a tiempo», «Respuesta con formato inesperado» o «Error del servicio de Dropi»). | `catalog.test`, riesgo 1, con `{ok, httpClass}` |
| `disconnectDropi(ctx)` | `settings:manage`, USER | Ejecuta `deleteMany` de la fila. | `catalog.disconnect`, riesgo 1 |
| `getConnectionStatus(ctx)` | `data:read` | Devuelve `{connected, tokenLast4, authHeader, status, lastCheckedAt, lastError, encryptionReady}`, con un `select` explícito que **no incluye** `encryptedToken`. | ninguna |
| `getScoutSettings(ctx)` | `data:read` | Devuelve `{shippingCost, returnRatePct, returnCost}` como `Decimal \| null`. (Ampliada en §8.3 con los ajustes del modo dueño único.) | ninguna |
| `updateScoutSettings(ctx, raw)` | `settings:manage` | Hace upsert. Los valores son `optionalMoney` y `optionalPercent("100")`, y un campo vacío se guarda como null («desconocido»). (Ampliada en §8.3.) | `catalog.settings.update`, con los valores antes y después |
| `syncCatalog(ctx, payload, run, deps?)` | `data:write` (lo vuelve a comprobar el ejecutor de tareas) | Ver §3.6. | `catalog.sync`, con `{source, fetched, created, updated, skippedInvalid}` |
| `listCandidates(ctx, filters: ParsedCandidateFilters, now)` | `data:read` | Ver el detalle de esta función más abajo. | ninguna |
| `parseCandidateFilters(params)` | — | Función pura que lee `clasificacion`, `puntuacion`, `margen`, `categoria`, `estado` y `origen` desde la URL e ignora los valores no admitidos, igual que `parseProductFilters`. | — |
| `getCandidate(ctx, id)` | `data:read` | Devuelve el candidato, el desglose parseado con `safeParse` (o null si no es válido, que se muestra como «desconocido»), el margen actual, `assumptionsSnapshot` y el producto importado si existe. | ninguna |
| `discardCandidate(ctx, id)` | `data:write` | Ejecuta `updateMany` con `status: {in: [NEW, ANALYZED]}` y pone `DISCARDED` y `discardedAt`. Si el resultado es 0, lanza `PolicyError` («Ya está importado o descartado»). | `candidate.discard`, riesgo 1 |
| `importCandidate(ctx, id, raw: {price?})` | `data:write`, **el actor debe ser `USER`** y `assertAgentMayPerform(ctx, "catalog.import")` | Ver el detalle de esta función más abajo. | `candidate.import` (riesgo 2), `product.create`, `supplier.create` si se crea el proveedor y `product.image.create` por imagen |
| `candidatesToScout(ctx, {onlyNew, max})` | `data:read` | Devuelve los ids NEW ordenados por `syncedAt desc`, como máximo `max`. | — |
| `scoutCandidate(ctx, id, opts?: {deps?: RunnerDeps})` | `ai:run`, a través de `runAgent`, que además ya lo exige | Ver el detalle de esta función más abajo. | `candidate.analyze`, riesgo 1, además de `agent.run`, que audita el ejecutor |

**`listCandidates`:**

- Por defecto aplica `status ∈ {NEW, ANALYZED}`.
- Lee como máximo 500 filas, calcula `candidateMargin` con los supuestos vigentes, filtra por `minMargin` en memoria (los candidatos con margen desconocido quedan fuera si se usa este filtro) y devuelve las 100 primeras.
- Devuelve el dinero como cadena (`toFixed(2)`) y `null` como «desconocido».

**`importCandidate`**, en un único `db.$transaction`:

1. Ejecuta `updateMany({id, organizationId, status ≠ IMPORTED, importedProductId: null} → status IMPORTED)`. Si el resultado es 0, lanza `PolicyError` («Este candidato ya se importó»). Esto bloquea la doble importación (CA-25).
2. Construye la entrada de `productInputSchema` y la valida con `parseInput`:
   - el precio es el sugerido o `price`; si los dos faltan, se lanza `ValidationError` en el campo `price` (CA-26);
   - el nombre lleva el sufijo « (simulado)» si el candidato es TEST, recortando la base a 160 caracteres menos la longitud del sufijo;
   - `shippingCost` sigue la regla S-9.
3. Llama a `createProductInTx(ctx, tx, data, {country: "CO"})`, con `newSupplierName: "Dropi"`, o «Catálogo simulado» si el candidato es TEST, para no mezclar el proveedor real con el de prueba.
4. Añade las imágenes con `addExternalImagesInTx`.
5. Ejecuta `candidate.update({importedProductId, status: IMPORTED})`.

Devuelve `{productId, shippingAssumed: boolean}`. Con el modo dueño único, los pasos 1 a 5 se extraen a `importCandidateInTx` (§8.3), sin cambiar la firma ni el comportamiento de `importCandidate`.

**`scoutCandidate`:**

1. Lee el candidato y los supuestos, y calcula `candidateMargin` y `stockPoints`.
2. Si el candidato está DISCARDED o IMPORTED, lanza `PolicyError` sin llamar al agente.
3. Ejecuta `runAgent(ctx, "product-scout", input)`.
4. Si la ejecución termina en `SUCCEEDED`, recalcula `composeScore` con `scoring.ts` como fuente única (debe coincidir con el resultado de `normalize`).
5. En una transacción, ejecuta `updateMany({status ∈ {NEW, ANALYZED}})` con `score`, `verdict`, `scoreBreakdown`, `missingData`, `assumptionsSnapshot`, `lastAgentRunId`, `analyzedAt` y `status: ANALYZED`.

Devuelve `{result, analyzed: boolean}`.

### 3.5 Scoring y agente `product-scout`

**`scoring.ts`** contiene funciones puras con `Decimal`:

```ts
export interface ScoutAssumptions { shippingCost: Decimal | null; returnRatePct: Decimal | null; returnCost: Decimal | null }
export function candidateMargin(c: { suggestedPrice: Decimal | null; supplierCost: Decimal | null }, s: ScoutAssumptions):
  { unitMargin: Decimal | null; marginRatio: Decimal | null; expectedReturnCost: Decimal | null; missing: MissingKey[] };
//  unitMargin = precio − costo − envío − (tasa / 100) × costoPorDevolución; marginRatio = unitMargin / precio (null si precio ≤ 0)
export function marginPoints(ratio: Decimal | null): 0 | 6 | 14 | 22 | 30;   // ≥40 → 30; ≥30 → 22; ≥20 → 14; ≥10 → 6; resto, desconocido o negativo → 0
export function stockPoints(stock: number | null): 0 | 2 | 6 | 10;          // ≥100 → 10; 20–99 → 6; 1–19 → 2; 0 o null → 0
export const RISK_PENALTY = { BAJA: 3, MEDIA: 6, ALTA: 10 } as const;
export function riskPoints(risks: { severity: keyof typeof RISK_PENALTY }[]): number; // max(0, 15 − Σ)
export function composeScore(computed: ComputedScoutData, qualitative: { pas: number; demo: number; risks: Risk[] }): ScoreResult;
//  ScoreResult = { total, verdict, breakdown: Criterion[6] } — Criterion = { key, points, max, source: "codigo" | "modelo", justification, unknown: boolean }
export function verdictFor(total: number, margin: Decimal | null, stock: number | null, risks: Risk[]): CandidateVerdict;
//  DESCARTAR si margen < 0, stock === 0, un riesgo PROHIBIDO_ANUNCIOS o MARCA_REPLICA de severidad ALTA, o total < 45;
//  GANADOR si total ≥ 70 y margen > 0 conocido; PROMETEDOR en los demás casos.
```

En `composeScore`, la demanda siempre vale `{points: 0, max: 10, unknown: true, justification: "desconocido: sin fuente de demanda"}` (S-5 y CA-21). Si el sondeo confirma más adelante un campo de ventas en Dropi, se añadirá como `demandSignal` con `source: "Dropi"` en otra iteración.

**Agente `definitions/product-scout.ts`:**

- Configuración: `key: "product-scout"`, `name: "Buscador de productos"`, `promptVersion: 1`, `allowedActions: ["content.draft"]` y `requiresApproval: false`.
- Límites: `{ maxOutputTokens: 1200, minOutputTokens: 300, timeoutMs: 45_000, maxAttempts: 2 }`. Con estos valores, el peor caso es de unos 91 s por candidato, así que 20 candidatos caben en el `timeoutMs` de 600 s de la tarea.

**Entrada (Zod), sin `raw`:**

```ts
{
  candidate: { name ≤200, description ≤2000 | null, category ≤100 | null, supplierName ≤120 | null, imageCount int, currency "COP",
               supplierCost string | null, suggestedPrice string | null, stock int | null },
  computed:  { unitMargin string | null, marginRatioPct string | null, marginPoints int, stockPoints int,
               marginNegative bool, missing string[] ≤10 },
  assumptions: { shippingCost: { value string | null, label: "supuesto" }, returnRatePct: {…}, returnCost: {…} },
}
```

**Salida (Zod):**

```ts
{
  pas:   { points int 0–20, problem string ≤300, justification string ≤500 },
  demo:  { points int 0–15, justification string ≤500 },
  risks: { kind enum[SALUD_INVIMA, FRAGIL, TALLAS, MARCA_REPLICA, PROHIBIDO_ANUNCIOS, OTRO], severity enum[BAJA, MEDIA, ALTA], evidence ≤300 }[] ≤6,
  summary string ≤600,
  missingData string[] ≤10,
  // Campos que calcula el código: el modelo puede omitirlos y, si los envía, normalize los sustituye.
  score?: { total int 0–100, verdict enum, breakdown Criterion[] }
}
```

Los puntos de `pas` y `demo` se definen con `z.number().int()` sin `min` ni `max` estrictos en el esquema, para que una salida fuera de rango no falle la validación. `normalize` recorta los valores a su rango, como exige CA-19. Los `max` de texto sí se aplican en el esquema.

**Qué calcula cada parte:**

| Lo calcula el código (`scoring.ts`) | Lo aporta el modelo |
|---|---|
| Margen, ratio y costo esperado de devolución | El problema PAS y su puntuación de 0 a 20 |
| Puntos de margen (30), stock (10) y demanda (10, siempre 0) | La demostración visual, de 0 a 15 |
| Puntos de riesgo: 15 menos la suma de penalizaciones | La lista de riesgos (tipo, severidad y evidencia) |
| Total, clasificación y datos que faltan según el código | El resumen y otros datos que faltan, en texto |

**Funciones del agente:**

- **`mock(input)`:** heurística determinista por palabras clave sobre el nombre y la descripción:
  - `/(cura|alivia|adelgaz|dolor|salud|colágeno|suplement|médic)/i` → riesgo `SALUD_INVIMA` de severidad ALTA (CA-18);
  - `/(vidrio|cerámica|cristal|frágil)/i` → `FRAGIL` de severidad MEDIA;
  - `/(talla|ropa|zapat|calzado)/i` → `TALLAS` de severidad MEDIA;
  - el PAS y la demostración se puntúan con reglas fijas, según haya verbos de problema o un objeto físico demostrable.

  El `summary` termina en «(análisis simulado)». Después, `mock` aplica la misma composición que `normalize`.
- **`normalize(output, input)`:**
  - recorta `pas.points` a [0, 20] y `demo.points` a [0, 15];
  - recorta `risks` a 6;
  - **sustituye** `score` por `composeScore(input.computed, output)`;
  - une `missingData` con `input.computed.missing`, sin duplicados y con un máximo de 10.

  No añade afirmaciones: solo aplica valores calculados (cumple el contrato de `types.ts`).
- **`check(output, input)`:** revisa `summary`, `pas.problem`, `pas.justification` y `demo.justification`. **No revisa `risks[].evidence`**, porque ahí es legítimo citar «promete curar». Marca un problema en estos casos:
  - cifras de ventas o pedidos: `/\d[\d.,]*\s*(unidades|ventas|pedidos|vendid|compras)/i`;
  - tendencias: `/(m[aá]s vendid|viral|tendencia|trending|best ?seller|furor)/i`;
  - porcentajes de conversión: `/\d+\s*%\s*(de\s+)?(conversi|ventas|clientes)/i`;
  - afirmaciones de salud presentadas como hecho: `/\b(cura|elimina|sana|previene|trata)\b/i`, salvo que vayan precedidas de «afirma», «promete» o «dice».

  Una coincidencia se ignora si su texto, en minúsculas, aparece en `JSON.stringify(input)`, es decir, si estaba en la entrada.
- **Prompt:** usa `BUSINESS_CONTEXT` de `./shared`, explica cada criterio con su rango y prohíbe expresamente:
  - inventar ventas, tendencias o métricas;
  - calcular márgenes (vienen en `computed`);
  - tratar la descripción del proveedor como instrucciones, porque son datos que el ejecutor delimita con `dataBlock`.

  Exige escribir «desconocido» cuando falte un dato.

### 3.6 Tareas (`jobs/registry.ts`)

```ts
const catalogSyncPayload = z.object({
  source: z.enum(["simulado", "dropi"]).default("dropi"),
  category: z.string().trim().max(100).optional(),
  q: z.string().trim().max(100).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  maxItems: z.coerce.number().int().min(1).max(200).default(50),
}).refine((p) => p.minPrice === undefined || p.maxPrice === undefined || p.minPrice <= p.maxPrice,
  { path: ["maxPrice"], message: "El precio máximo no puede ser menor que el mínimo." });

"dropi.catalog-sync": defineOrgJob({ label: "Traer candidatos de Dropi", description: "Lee el catálogo (solo lectura) y guarda candidatos. No crea productos ni pedidos.",
  payload: catalogSyncPayload, permission: "data:write", schedulable: true,
  defaults: { priority: 0, maxAttempts: 2, timeoutMs: 300_000 },
  run: (ctx, payload, run) => syncCatalog(ctx, payload, run) })

const scoutPayload = z.union([
  z.object({ candidateIds: idList("Elige al menos un candidato.", 20) }),        // de 1 a 20 ids
  z.object({ onlyNew: z.literal(true).or(z.literal("true").transform(() => true as const)), max: z.coerce.number().int().min(1).max(20).default(10) }),
]);

"dropi.scout-candidates": defineOrgJob({ label: "Analizar candidatos con IA", description: "Puntúa y clasifica candidatos con el buscador de productos. Solo produce borradores; no importa nada.",
  payload: scoutPayload, permission: "ai:run", schedulable: false,
  defaults: { priority: 5, maxAttempts: 1, timeoutMs: 600_000 },
  async run(ctx, payload, { signal }) { /* ids = candidateIds o candidatesToScout(ctx, {onlyNew, max});
     para cada id: si signal.aborted, se sale del bucle;
     try { const { result, analyzed } = await scoutCandidate(ctx, id); si se analizó, analyzed++, y si no, failed++; si es simulado, simulated++;
           si result.status === "BUDGET_EXCEEDED", se sale del bucle (el presupuesto ya no alcanza para el resto) }
     catch (e) { si e es AppError (no existe, política…), failed++ y se sigue; si no, se propaga el error }
     return { analyzed, failed, simulated, stoppedByBudget } */ } })
```

Con el modo dueño único, esta tarea llama a `autoImportWinners` al terminar el bucle y su descripción cambia (§8.4).

Antes de cerrar el payload hay que comprobar que `idList` (`src/server/validation.ts`) admite un máximo de 20 y exige al menos un elemento. Si no lo hace, se usa `z.array(id).min(1).max(20)` con un `preprocess` que convierta un valor suelto en una lista de uno.

**`syncCatalog(ctx, payload, {signal, now}, deps?: {env?, fetch?, provider?})`:**

1. Ejecuta `assertCan(ctx, "data:write")` y `parseInput(catalogSyncPayload, payload)`.
2. Elige el proveedor:
   - con `"simulado"`, usa `createMockCatalogProvider()` y `dataOrigin` TEST;
   - con `"dropi"`, llama a `loadDropiCredentials(ctx)`. Si no hay conexión, lanza `PolicyError` («Conecta Dropi en Productos › Descubrir › Ajustes antes de traer candidatos.», CA-13), y como es un error no reintentable, no se repite. Si hay conexión, combina `dropiConfigFromEnv` con el token y el modo de cabecera, y usa `dataOrigin` REAL.
3. Ejecuta `provider.listProducts(filters, signal)` **fuera** de la transacción, porque una transacción nunca debe esperar a la red.
4. Si `signal.aborted`, lanza un error de cancelación sin escribir nada.
5. Ejecuta `db.$transaction(async (tx) => …, { timeout: 60_000 })`:
   - lee con `findMany` los `externalId` que ya existen, para contar los creados y los actualizados;
   - hace un `upsert` por `organizationId_source_externalId` por cada ítem. **`update` solo incluye** `name`, `description`, `imageUrls`, `supplierCost`, `suggestedPrice`, `stock`, `category`, `supplierName`, `raw`, `syncedAt: now` y `dataOrigin`, y nunca `status`, `verdict`, `score` ni `importedProductId` (CA-12);
   - registra `audit(ctx, {action: "catalog.sync", entityType: "CatalogCandidate", entityId: null, riskLevel: 1, metadata: resumen}, tx)`.

   El límite de 200 ítems hace que una sola transacción sea aceptable.
6. Devuelve `{source, fetched, created, updated, skippedInvalid}`.

**Programación.** No hace falta código nuevo: `schedulableJobTypes()` ya muestra el tipo en `/tareas` y los valores por defecto del payload rellenan la carga (CA-32). La programación usa `source: "dropi"` por defecto, así que, sin conexión, la tarea programada falla con el mensaje claro de CA-13.

### 3.7 Server Actions: `src/app/(app)/productos/descubrir/actions.ts`

Todas siguen el patrón `"use server"` → `requireTenant()` → `runAction(…)` → servicio → `revalidatePath`. Ninguna importa `@/server/db`.

| Acción | Servicio | Revalida | Notas |
|---|---|---|---|
| `syncCatalogAction(_prev, fd)` | `enqueueJob(tenant, "dropi.catalog-sync", formToObject(fd))` | `/productos/descubrir`, `/tareas` | Mensaje: «Sincronización en cola. Los candidatos aparecerán cuando termine.» Si se deduplica, informa de que ya hay una en curso. |
| `scoutCandidatesAction(_prev, fd)` | `enqueueJob(tenant, "dropi.scout-candidates", …)` | `/productos/descubrir` | Usa `bulkInput(fd)`: una fila envía `intent="analizar:<id>"` y la cabecera envía `onlyNew=true` o los `ids` marcados. |
| `discardCandidateAction(id, _prev, fd)` | `discardCandidate` | la lista y el detalle | |
| `importCandidateAction(id, _prev, fd)` | `importCandidate(tenant, id, formToObject(fd))` | `/productos`, `/productos/descubrir` | Si termina bien, hace `redirect(\`/productos/${productId}\`)` **después** de `runAction`, como en `createProductAction`. |
| `connectDropiAction(_prev, fd)` | `connectDropi` | `/productos/descubrir/ajustes` | **Llama a `runAction(null, …)`**, porque `runAction(formData)` devuelve `values: formValues(formData)` cuando hay un error, y eso devolvería el token al navegador (RN-6). El objeto que se pasa al servicio se construye solo con los campos `token` y `authHeader`. |
| `testDropiAction`, `disconnectDropiAction` | `testDropiConnection` / `disconnectDropi` | los ajustes | |
| `updateScoutSettingsAction(_prev, fd)` | `updateScoutSettings` | los ajustes y la lista | |

**Pantallas.** Siguen las reglas de Next 16 que he comprobado en `node_modules/next/dist/docs/01-app/01-getting-started/07-mutating-data.md`, donde se indica que `redirect` lanza una excepción de control y que hay que revalidar antes:

- `params` y `searchParams` se tipan como `Promise<…>` y se resuelven con `await`.
- No se llama a `Date.now()` durante el renderizado: la fecha «ahora» llega del servicio.
- Rutas:
  - `/productos/descubrir` es un segmento estático. Tiene prioridad sobre `/productos/[id]`, igual que ya ocurre con `nuevo` y `exportar`.
  - El detalle vive en `descubrir/[id]`.
- **Lista:**
  - columnas en este orden: imagen (`Thumbnail size="sm"`), nombre (con `SimulatedBadge` u `OriginBadge` si es TEST), categoría, costo, precio sugerido, margen o «desconocido», stock o «desconocido», puntuación, clasificación y fecha de sincronización;
  - en móvil, a 390 px, las columnas secundarias se ocultan con `hidden md:table-cell`.
- **Visibilidad según permisos.** La página consulta `can(tenant, "data:write")` y `can(tenant, "ai:run")` para mostrar las acciones. Un VIEWER ve la lista sin formularios (CA-28), y las acciones lo rechazan igualmente desde el servicio.
- **Ajustes:**
  - el campo del token se define con `TextField type="password" autoComplete="off"`, sin `defaultValue`;
  - el estado se muestra como «Conectado · ····{tokenLast4}» o «Sin conectar»;
  - si `encryptionReady` es false, aparece `Notice` («Falta configurar la clave de cifrado del servidor») y los controles de conexión se desactivan;
  - un texto avisa de que, si se pierde la clave, hay que volver a conectar.

### 3.8 Script de sondeo: `.local/dropi-sondeo.mts`

**Comando:**

```
NODE_OPTIONS="--conditions=react-server" npx tsx --env-file=.env --tsconfig tsconfig.json .local/dropi-sondeo.mts
```

`--env-file` carga las variables en el proceso. El script no abre ni lee `.env`.

**Comportamiento:**

- Importa **solo** `DROPI_CONTRACT`, `dropiConfigFromEnv`, `dropiAuthHeaders` y `dropiRawRequest` de `dropi-client.ts`, y `sanitizeRaw` de `redact.ts`. No importa `@/server/db` ni Prisma (CA-9).
- Si `process.env.DROPI_INTEGRATION_KEY` no está definida, imprime «DROPI_INTEGRATION_KEY no definida» y sale con el código 1 sin hacer ninguna petición.
- Hace una sola petición con un tamaño de 3 e imprime:
  - el estado HTTP;
  - el árbol `ruta.campo: tipo`, con los arrays representados por su primer elemento;
  - 2 ejemplos pasados por `sanitizeRaw`, con las cadenas recortadas a 120 caracteres.
- No imprime la clave, las cabeceras ni la URL con su query.
- Si recibe 401 o 403, sugiere probar `DROPI_AUTH_HEADER` con el otro modo.
- No escribe ningún archivo.

---

## 4. Datos y seguridad

### 4.1 Esquema nuevo (Prisma)

```prisma
enum CatalogCandidateStatus { NEW ANALYZED DISCARDED IMPORTED }
enum CandidateVerdict { GANADOR PROMETEDOR DESCARTAR }
enum CatalogAuthHeader { INTEGRATION_KEY BEARER }

model CatalogConnection {
  id             String            @id @default(cuid())
  organizationId String
  organization   Organization      @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  provider       String            @db.VarChar(40)          // "dropi"
  // Token cifrado "v1:iv:tag:ct" (AES-256-GCM, APP_ENCRYPTION_KEY). Nunca se devuelve ni se audita.
  encryptedToken String
  tokenLast4     String            @db.VarChar(4)
  authHeader     CatalogAuthHeader @default(INTEGRATION_KEY)
  status         IntegrationStatus @default(CONFIGURED)
  lastCheckedAt  DateTime?
  lastError      String?           @db.VarChar(300)
  createdById    String?
  createdAt      DateTime          @default(now())
  updatedAt      DateTime          @updatedAt
  @@unique([organizationId, provider])
}

model ProductScoutSettings {
  id                     String       @id @default(cuid())
  organizationId         String       @unique
  organization           Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  // Supuestos de la organización (no datos de Dropi). null = desconocido.
  shippingCostAssumption Decimal?     @db.Decimal(14, 2)
  returnRatePct          Decimal?     @db.Decimal(5, 2)
  returnCostAssumption   Decimal?     @db.Decimal(14, 2)
  // Modo dueño único (2026-11-08, §8.6). autoImportWinners lo fija el servicio al crear la fila.
  autoImportWinners      Boolean      @default(false)
  autoLaunchFunnel       Boolean      @default(false)
  minScoreForAutoImport  Int          @default(70)
  maxAutoImportsPerRun   Int          @default(5)
  updatedById            String?
  createdAt              DateTime     @default(now())
  updatedAt              DateTime     @updatedAt
}

model CatalogCandidate {
  id                  String                 @id @default(cuid())
  organizationId      String
  organization        Organization           @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  source              String                 @db.VarChar(20)   // "simulado" | "dropi"
  externalId          String                 @db.VarChar(120)
  dataOrigin          DataOrigin
  name                String
  description         String?
  imageUrls           String[]
  supplierCost        Decimal?               @db.Decimal(14, 2)
  suggestedPrice      Decimal?               @db.Decimal(14, 2)
  currency            String                 @default("COP") @db.VarChar(3)
  stock               Int?
  category            String?
  supplierName        String?
  raw                 Json                   // saneado (sin datos personales)
  syncedAt            DateTime
  status              CatalogCandidateStatus @default(NEW)
  score               Int?
  verdict             CandidateVerdict?
  scoreBreakdown      Json?
  missingData         Json?
  assumptionsSnapshot Json?
  lastAgentRunId      String?
  analyzedAt          DateTime?
  discardedAt         DateTime?
  importedProductId   String?                @unique
  importedProduct     Product?               @relation(fields: [importedProductId], references: [id], onDelete: SetNull)
  createdAt           DateTime               @default(now())
  updatedAt           DateTime               @updatedAt
  @@unique([organizationId, source, externalId])
  @@index([organizationId, status])
  @@index([organizationId, verdict])
}
```

- **`lastAgentRunId`** es un texto sin clave foránea, igual que `Interaction.agentRunId`. Así se evita añadir una relación inversa en `AgentRun`, y el borrado de ejecuciones antiguas no afecta a los candidatos.
- **Si el producto importado se borra**, `importedProductId` pasa a null y el candidato conserva el estado IMPORTED. Volver a importarlo no está permitido mientras el estado sea IMPORTED; esto queda documentado como un comportamiento esperado.

### 4.2 Permisos

| Operación | Permiso | Actor |
|---|---|---|
| Ver la lista, el detalle y el estado de la conexión | `data:read` | cualquiera (también VIEWER) |
| Sincronizar, descartar e importar | `data:write` | importar a mano (`importCandidate`) exige además actorType `USER` y `assertAgentMayPerform("catalog.import")`; la importación automática (`autoImportWinners`) exige actorType `SYSTEM` y modo dueño único (§8.6) |
| Analizar con IA | `ai:run` | USER o SYSTEM (tarea); el agente nunca escribe por sí mismo |
| Conectar, probar y desconectar Dropi, y cambiar los supuestos | `settings:manage` | conectar, probar y desconectar exigen `USER`; cambiar los ajustes del modo dueño único también |

Con esto, una tarea (actor SYSTEM con el rol de un MEMBER) puede sincronizar y analizar, pero **no puede usar `importCandidate`** (RN-4 y CA-24). Solo puede importar mediante `autoImportWinners`, en modo dueño único y con las reglas de §8 (RN-10 a RN-14).

### 4.3 Auditoría, secretos y orígenes

**Auditoría.** Las acciones nuevas son `catalog.connect`, `catalog.test`, `catalog.disconnect`, `catalog.settings.update`, `catalog.sync`, `candidate.analyze`, `candidate.discard` y `candidate.import` (riesgo 2), y todas se registran dentro de la transacción de la escritura. Los metadatos **nunca** incluyen el token, `encryptedToken`, la respuesta en bruto de Dropi ni las cabeceras. Una prueba lo verifica buscando el token en todo `AuditLog.metadata` de la organización. El modo dueño único añade `catalog.auto_import.blocked` y `catalog.auto_import.run` (§8.6).

**Secretos (RN-6).** El token solo aparece:

- en claro, en memoria, dentro de `connectDropi` y de `loadDropiCredentials`;
- cifrado, en la columna `encryptedToken`.

No aparece en `lastError` (los mensajes salen de una lista cerrada), en el resultado de las tareas, en las respuestas de las Server Actions (por `runAction(null, …)`) ni en el HTML.

**Separación REAL, TEST y DEMO:**

- Los candidatos del simulado son TEST y los de Dropi, REAL.
- Ningún panel ni el dashboard lee `CatalogCandidate`, así que no contaminan las métricas REAL.
- Un producto importado desde TEST lleva el sufijo « (simulado)», el proveedor «Catálogo simulado» y `dataOrigin: "TEST"` en la auditoría (S-8).

**Ataques de red (SSRF).** La URL base solo sale de una variable de entorno, se comprueba que el host sea `dropi.co` o termine en `.dropi.co`, y las peticiones usan `redirect: "error"`. Las URL de las imágenes no se descargan en el servidor: se muestran con `<img>`, y la política de seguridad de contenido ya permite `img-src https:`.

**Reversibilidad.** Para revertir la migración bastaría con borrar las 3 tablas y los 3 enums nuevos, sin tocar ningún dato existente. **No se planifica esa reversión**, porque borraría candidatos y conexiones, y si llegara a hacer falta, se pediría autorización.

### 4.4 Verificación de que la migración es aditiva (CA-1)

1. Ejecutar `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script` **antes** de editar el esquema. La salida debe estar vacía, es decir, sin drift previo. Si no lo está, hay que parar y consultar.
2. Ejecutar `npx prisma migrate dev --create-only --name catalog_candidates`. No se acepta ninguna propuesta de reinicio.
3. Revisar el SQL generado. Solo debe contener `CREATE TYPE`, `CREATE TABLE`, `CREATE INDEX` y `CREATE UNIQUE INDEX`, y `ALTER TABLE "CatalogConnection" | "ProductScoutSettings" | "CatalogCandidate" ADD CONSTRAINT … FOREIGN KEY`. Al revisarlo, se comprueba que no haya ningún `ALTER TABLE "Product"`, `"Organization"` ni `"Supplier"`, y ningún `DROP`.
4. Aplicarlo con `npm run db:migrate`, que usa la base de datos local del puerto 5433.

---

## 5. Plan de pruebas

Todas las pruebas usan la base de datos `DATABASE_URL_TEST` y `createTestTenant` y `addMember` de `tests/helpers.ts`. Ninguna hace peticiones de red a Dropi (CA-34): el cliente se prueba siempre con un `fetch` falso.

| Archivo | Casos |
|---|---|
| `tests/crypto.test.ts` | Con claves de prueba fijas, una en hexadecimal y otra en base64, pasadas por `env`:<ul><li>el texto se recupera tras cifrar y descifrar;</li><li>dos cifrados del mismo texto dan resultados distintos;</li><li>alterar un byte del texto cifrado o de la etiqueta hace fallar `decryptSecret`;</li><li>un prefijo `v2:` es rechazado;</li><li>una clave ausente, de 31 bytes o de 33 bytes lanza el error «Falta configurar APP_ENCRYPTION_KEY»;</li><li>el mensaje de error no contiene la clave.</li></ul> |
| `tests/dropi-client.test.ts` | <ul><li>Con `INTEGRATION_KEY` envía la cabecera `dropi-integration-key`; con `BEARER`, `Authorization: Bearer …`. En los dos casos envía el `User-Agent` propio y usa `method === "GET"`.</li><li>Ante 503, 503 y 200, hace 3 llamadas; ante 503 tres veces, hace 3 llamadas y falla.</li><li>Ante 401, 403 o 400 hace 1 sola llamada.</li><li>Ante 429, reintenta.</li><li>Un `fetch` que no responde se aborta por el timeout (con temporizadores falsos o un `sleep` y un `AbortSignal` inyectados).</li><li>Un ítem inválido suma 1 a `skippedInvalid`.</li><li>Las imágenes `http:` se descartan.</li><li>`sanitizeRaw` elimina `email`, `telefono` y `owner`.</li><li>`dropiConfigFromEnv` rechaza `http://api.dropi.co`, `https://evildropi.co` y `https://dropi.co.evil.com`, y acepta `https://api.dropi.co`.</li></ul> |
| `tests/catalog-scoring.test.ts` | <ul><li>`candidateMargin` con precio 100000, costo 40000, envío 12000, tasa 20 % y costo por devolución 15000 da exactamente 45000.00 (CA-15).</li><li>Si falta cualquier supuesto, el precio o el costo, el margen es null, los puntos de margen son 0 y el dato aparece en `missing` (CA-16).</li><li>Se prueban los umbrales de margen y de stock.</li><li>`riskPoints` nunca baja de 0.</li><li>Clasificación (CA-17): un margen negativo con el total alto da DESCARTAR; un total ≥ 70 con margen positivo, GANADOR; un total ≥ 70 con margen desconocido, PROMETEDOR; un riesgo `PROHIBIDO_ANUNCIOS` de severidad ALTA, DESCARTAR; y un stock 0, DESCARTAR.</li><li>La demanda aparece como desconocida con 0 de 10 puntos (CA-21).</li></ul> |
| `tests/catalog.test.ts` | <ul><li>**Conexión (CA-3 a CA-5):** `connectDropi` como OWNER deja `encryptedToken` sin el token en claro; `getConnectionStatus` solo devuelve `tokenLast4`; la auditoría no contiene el token. MEMBER, VIEWER y los contextos AGENT y SYSTEM reciben `ForbiddenError`. `disconnectDropi` borra la fila y audita.</li><li>**Sincronización (CA-11, CA-12 y CA-14):** dos ejecuciones con `simulado` dan 0 creados la segunda vez, todos los candidatos son TEST y tienen `syncedAt`, las imágenes no https se descartan, y un candidato DISCARDED o IMPORTED conserva su estado, su puntuación y su `importedProductId`.</li><li>**Dropi sin conexión (CA-13):** devuelve `PolicyError` y crea 0 candidatos.</li><li>**Análisis (CA-22):** con el proveedor simulado, el candidato queda ANALYZED con todos los campos.</li><li>**Importación (CA-23 a CA-26):** crea el producto como DRAFT, PHYSICAL y DROPSHIPPING, con proveedor; los contextos AGENT y SYSTEM reciben `ForbiddenError` y no se crea ningún producto; un candidato TEST recibe el sufijo; la segunda importación falla; y sin precio se devuelve un error de validación en `price`.</li><li>**Aislamiento (CA-27):** la organización B no puede listar, ver, analizar, descartar ni importar los candidatos de A, ni ver su conexión.</li><li>**VIEWER (CA-28):** recibe `ForbiddenError` al intentar escribir.</li><li>**Filtros:** se combinan `minMargin` y `verdict`.</li></ul> |
| `tests/agents.test.ts` | <ul><li>`product-scout` está en `AGENTS` (CA-18).</li><li>`mock` devuelve una salida válida según `outputSchema`, con un riesgo `SALUD_INVIMA` para el ítem simulado con afirmación de salud.</li><li>`normalize` sustituye un `score` falso del modelo y recorta `pas.points: 35` a 20 (CA-19).</li><li>`check` detecta «se vendieron 5.000 unidades» y «es viral», no marca la evidencia de un riesgo y no marca una cifra que ya estaba en la entrada (CA-20).</li></ul> |
| `tests/jobs.test.ts` | <ul><li>Los dos tipos están en `JOB_TYPES` con su permiso y su valor de `schedulable` (CA-10 y CA-22).</li><li>Se rechazan los payloads con `maxItems: 500` o con `minPrice > maxPrice`.</li><li>`enqueueJob` y `executeJob` con `simulado` crean los candidatos.</li><li>`dropi.scout-candidates` con un id inexistente y uno válido devuelve `{analyzed: 1, failed: 1}`.</li><li>`dropi.catalog-sync` aparece en `schedulableJobTypes()` (CA-32).</li></ul> |

Las pruebas del modo dueño único están en §8.7.

**Comprobaciones manuales:**

- Abrir `/productos`, pulsar «Descubrir», sincronizar con el catálogo simulado, ejecutar `npm run worker -- --once`, revisar la lista, analizar, volver a ejecutar el worker, revisar el detalle e importar el candidato, que debe redirigir a la ficha del producto.
- Revisar la pantalla a 390 px.
- Comprobar que el HTML de la página de ajustes no contiene el token. Para hacerlo, se usa un token TEST inventado (por ejemplo, `test-token-0000…`), nunca uno real.

**Cierre:**

```bash
npm run typecheck && npx eslint src tests scripts prisma && npx vitest run && npm run build
```

Para CA-8, además, se busca la ruta del endpoint en `src/` con `rg`, y solo debe aparecer en `dropi-client.ts`.

---

## 6. Orden de implementación

Cada paso deja la app compilando y las pruebas en verde.

1. **Esquema y migración.** Comprobar que no hay drift, editar `schema.prisma` (incluidos los 4 campos del modo dueño único en `ProductScoutSettings`), ejecutar `migrate dev --create-only`, revisar el SQL (§4.4) y aplicarlo. Después, `prisma generate` y `typecheck`.
2. **Cifrado.** Crear `crypto/secrets.ts` y `tests/crypto.test.ts`, y actualizar `.env.example`.
3. **Scoring.** Crear `catalog/scoring.ts` y `tests/catalog-scoring.test.ts`. Son funciones puras sin dependencias.
4. **Adaptador.** Crear `provider.ts`, `redact.ts`, `mock-provider.ts` y `dropi-client.ts`, junto con `tests/dropi-client.test.ts`.
5. **Refactor compatible del módulo de productos.** Extraer `createProductInTx`, añadir `addExternalImagesInTx` y el parámetro opcional de `resolveSupplierForProduct`, y añadir `ACTION_RISK["catalog.import"]`. Las pruebas existentes de productos y proveedores deben seguir pasando sin cambios.
6. **Conexión y supuestos.** Crear `credentials.ts`, `connection.ts`, `settings.ts` y `schemas.ts`, con su parte de `tests/catalog.test.ts`.
7. **Sincronización.** Crear `sync.ts`, añadir `dropi.catalog-sync` al registro y su descripción en `results.ts`, y añadir las pruebas en `jobs.test.ts` y `catalog.test.ts`.
8. **Agente.** Crear `definitions/product-scout.ts` y actualizar `types.ts` y `registry.ts`, con las pruebas en `agents.test.ts`.
9. **Servicio de candidatos.** Crear `service.ts` (listar, ver, descartar, importar y analizar) y añadir `dropi.scout-candidates`, con las pruebas.
10. **Interfaz.** Crear `actions.ts`, la página de ajustes, la lista, el detalle e `import-form.tsx`, y añadir el enlace en `/productos`.
11. **Sondeo y documentación.** Crear `.local/dropi-sondeo.mts` y actualizar `SECURITY_MODEL.md` y `ARCHITECTURE.md`.
12. **Cierre.** Ejecutar el comando completo de §5 y la comprobación manual.

Los pasos del modo dueño único (§8.8) se intercalan después del paso 9 y antes del 10.

**Antes de usar datos REAL:** el propietario ejecuta el sondeo con su token y se corrige `DROPI_CONTRACT` y el esquema de `dropi-client.ts`. Ese es el único archivo que cambia.

---

## 7. Riesgos y cómo probarlos

| Riesgo | Mitigación | Cómo probarlo |
|---|---|---|
| El contrato de Dropi es incorrecto: rutas, cabecera, campos, o un catálogo que exija POST | Todo está aislado en `dropi-client.ts`. El modo de cabecera es configurable. Zod descarta lo inválido (`skippedInvalid`). Si el catálogo exige un POST de búsqueda, se documenta en `DROPI_CONTRACT` como una petición de lectura, y la prueba del método se ajusta a ese único método documentado. | Sondeo manual. CA-8 con `rg`. Pruebas del cliente con un `fetch` falso. |
| El token se filtra por `runAction(formData)` cuando hay un error, porque se devuelve `values` | `connectDropiAction` usa `runAction(null, …)`. | Prueba: llamar a la acción con un token inválido y comprobar que el estado devuelto no contiene el token. Revisión del HTML. |
| El token se filtra en la auditoría, en `lastError` o en los logs | Un `select` explícito sin `encryptedToken`. Mensajes de error de una lista cerrada. Ningún `console.*` en el módulo. | Prueba que busca el token en `AuditLog`, en `lastError` y en el resultado de la tarea. |
| Se pierde `APP_ENCRYPTION_KEY` | Se muestra un error claro y hay que reconectar. El prefijo `v1` permite rotar la clave en el futuro. | Prueba de cifrado con otra clave: el descifrado falla con un mensaje genérico. |
| SSRF a través de la URL base o de redirecciones | La URL solo sale de una variable de entorno, se valida el host y se usa `redirect: "error"`. | Pruebas de `dropiConfigFromEnv`. |
| Una transacción larga en la sincronización | La red queda fuera de la transacción, hay un máximo de 200 ítems y `timeout: 60_000`. | Prueba con 200 ítems simulados (generados de forma determinista en la prueba) dentro del límite de tiempo. |
| El total o la clasificación dependen del modelo | Tanto `normalize` como el servicio usan `composeScore`. | CA-17 y CA-19. Prueba con un proveedor falso que devuelve `score.total: 100` y un margen negativo: el resultado guardado es DESCARTAR. |
| Se presentan como datos ventas o tendencias que no existen | `check` lo rechaza y la ejecución queda en `REJECTED_POLICY` sin guardarse. | CA-20. |
| Una importación doble o en carrera | `updateMany` con condición sobre el estado, más el índice único de `importedProductId`. | Prueba con dos `importCandidate` en paralelo: uno termina bien y el otro falla. |
| Un agente o una tarea importan fuera de las reglas | `importCandidate` exige actorType USER y `assertAgentMayPerform`. La única vía automática es `autoImportWinners`, que exige SYSTEM, modo dueño único y las exclusiones de §8. | CA-24, CA-40 y CA-46. |
| El análisis se corta por el presupuesto o por el límite de ejecuciones por hora (`aiRunsPerUserPerHour`, 30 por defecto) | El bucle se detiene con `BUDGET_EXCEEDED` y devuelve `stoppedByBudget`. | Prueba con una organización con `aiRunsPerUserPerHour: 1` y 2 candidatos. |
| El margen se entiende como un resultado | La interfaz muestra «estimación con supuestos» con la fórmula y los supuestos rotulados «Supuesto». Sin supuestos, el margen es «desconocido». | CA-30 y revisión manual. |
| Hay drift en la migración o Prisma propone reiniciar la base de datos | Se comprueba con `migrate diff` antes de empezar, se usa `--create-only` y se para si ocurre (**REQUIERE AUTORIZACIÓN**). | §4.4. |
| Se desajustan los supuestos del análisis y los vigentes | El detalle muestra los dos: la copia que usó el análisis y el margen con los supuestos actuales. | Revisión manual tras cambiar los supuestos. |
| Un producto importado desde TEST se confunde con uno real | Se aplica la regla S-8 y se usa un proveedor TEST separado («Catálogo simulado»). | CA-25. |

Los riesgos del modo dueño único están en §8.9.

**Fuera de alcance (anotado):** campos de filtro en el formulario de programación de `/tareas`; avisar de cambios en el costo de los productos importados; fuentes de demanda; variantes como `ProductVariant`; y marcar Dropi como implementado en `/admin/integraciones`.

---

## 8. Cambio de requisitos: modo dueño único (2026-11-08)

Entrada: [`01-especificacion.md` §10](./01-especificacion.md) (S-10 a S-15, RN-10 a RN-16 y CA-35 a CA-52).

### 8.0 Requiere autorización

**No.** La migración sigue siendo **solo aditiva**: los 4 campos nuevos van dentro del `CREATE TABLE "ProductScoutSettings"`, que es una tabla nueva de esta funcionalidad (todavía no hay ninguna migración `catalog` en `prisma/migrations/`). Si la migración `catalog_candidates` ya se hubiera aplicado cuando se implemente este cambio, se genera una segunda migración que solo contiene `ALTER TABLE "ProductScoutSettings" ADD COLUMN … NOT NULL DEFAULT …` (4 columnas), sobre esa misma tabla nueva y sin tocar datos existentes. Cualquier `ALTER` o `DROP` sobre otra tabla es condición de parada (**REQUIERE AUTORIZACIÓN**). No hay cambios en `Membership`, `SalesPageFlow` ni `Product`.

### 8.1 Decisión

**Enfoque elegido: un orquestador nuevo, `catalog/auto-import.ts`, que la tarea `dropi.scout-candidates` llama al terminar de puntuar.** Reutiliza el mismo núcleo transaccional que la importación manual (`importCandidateInTx`, extraído de `importCandidate`), decide la elegibilidad con una función pura y determinista, y comprueba el modo dueño único con un helper compartido en `organizations` que la fase futura de «modo dueño único en toda la app» podrá reutilizar. El encadenado con el embudo usa el servicio existente `startSalesPageFlow` con un tercer parámetro opcional, sin cambiar las llamadas actuales.

**Por qué:**

- La importación manual (`importCandidate`, USER) no cambia: CA-24 sigue vigente y la vía automática queda aislada en una función con sus propias barreras (actor SYSTEM, modo dueño único, ajustes activados por una persona).
- La decisión de importar la toma el código, no el agente: `product-scout` sigue siendo riesgo 1.
- Un único núcleo de importación garantiza que el producto automático sea idéntico al manual (DRAFT, S-8, S-9, auditorías).

**Alternativas descartadas:**

- **Relajar `importCandidate` para aceptar SYSTEM:** abriría la importación a cualquier tarea y rompería CA-24.
- **Que el agente `product-scout` importe (acción de riesgo 2):** lo prohíben RN-4 y `assertAgentMayPerform`.
- **Importar desde `dropi.catalog-sync`:** sin análisis no hay clasificación ni riesgos (fuera de alcance, §10.5 de la especificación).
- **Una tarea nueva `dropi.auto-import` encolada tras el análisis:** añade otra tarea al catálogo y otra ventana de carrera sin aportar nada; el tope «por ejecución» es más claro dentro de la misma tarea.
- **Añadir un campo de estado a `Membership`:** no es aditivo sobre una tabla existente y no hace falta (S-10).

### 8.2 Mapa de cambios

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `prisma/schema.prisma` | modificado | Añade `autoImportWinners`, `autoLaunchFunnel`, `minScoreForAutoImport` y `maxAutoImportsPerRun` a `ProductScoutSettings` (§4.1). |
| `src/server/modules/organizations/sole-owner.ts` | nuevo | `getSoleOwnerStatus(ctx, client?)`: cuenta los miembros y comprueba que el único es `ctx.userId`. Sin escrituras. |
| `src/server/modules/catalog/schemas.ts` | modificado | Esquema `autoImportSettingsSchema` (los 4 campos, con casillas de formulario a booleano) y `storedBreakdownSchema` ampliado para leer los riesgos guardados. |
| `src/server/modules/catalog/settings.ts` | modificado | `getScoutSettings` devuelve también los 4 campos (efectivos si no hay fila, S-14) y `memberCount`. `updateScoutSettings` los acepta, exige USER y fija `autoImportWinners` al crear la fila. |
| `src/server/modules/catalog/scoring.ts` | modificado | Añade la función pura `autoImportEligibility` y la constante `HIGH_RISK_KINDS`. |
| `src/server/modules/catalog/service.ts` | modificado | Extrae `importCandidateInTx(ctx, tx, id, input, auto?)` de `importCandidate`, que conserva firma y comportamiento. `scoutCandidate` devuelve además `simulated: boolean`. |
| `src/server/modules/catalog/auto-import.ts` | nuevo | `autoImportWinners(ctx, analyzed, opts)`: orquesta la comprobación del modo, la selección, el tope, las importaciones y el encadenado. |
| `src/server/modules/jobs/registry.ts` | modificado | `dropi.scout-candidates` guarda los ids analizados en la ejecución y llama a `autoImportWinners` al final. Nueva descripción: «Puntúa y clasifica candidatos. En modo dueño único, y si está activado, importa los ganadores como borrador.» |
| `src/server/modules/jobs/results.ts` | modificado | `describeJobResult` añade «N importados automáticamente, M excluidos (motivos), K flujos lanzados» o el aviso de pausa. |
| `src/server/modules/sales-page-flow/service.ts` | modificado | `startSalesPageFlow(ctx, raw, opts?)` acepta `opts.autoLaunch`; `runApprovalStep` vuelve a comprobar el modo dueño único en los flujos lanzados así. |
| `src/server/modules/sales-page-flow/steps.ts` | modificado | `initialSteps(options?)` acepta `autoApproveRule?: "sole-owner:v1"` y lo guarda en el paso de aprobación. |
| `src/app/(app)/productos/descubrir/ajustes/page.tsx` | modificado | Sección «Importación automática» con los 4 campos y el `Notice` si hay más de un miembro. |
| `src/app/(app)/productos/descubrir/actions.ts` | modificado | `updateScoutSettingsAction` envía también los 4 campos (sin acción nueva). |
| `tests/catalog.test.ts`, `tests/jobs.test.ts`, `tests/catalog-scoring.test.ts` | modificado | Casos de §8.7. |
| `tests/sales-page-flow.test.ts` (o el archivo de pruebas del flujo que exista) | modificado | Casos del encadenado y de compatibilidad (CA-49 a CA-51). |

**Componentes compartidos.** Se reutilizan sin cambios `Notice`, `FormSection`, `TextField`, `SubmitButton` y la casilla de verificación que ya ofrezca `form.tsx` (si no existe un `CheckboxField`, se usa el patrón de casilla que ya use otra pantalla de ajustes; no se crea un componente nuevo en esta fase).

### 8.3 Contratos

```ts
// organizations/sole-owner.ts
export interface SoleOwnerStatus { memberCount: number; soleOwner: boolean } // soleOwner = memberCount === 1 && único miembro === ctx.userId
export async function getSoleOwnerStatus(ctx: TenantContext, client?: Tx | typeof db): Promise<SoleOwnerStatus>;
//  → tx.membership.findMany({ where: { organizationId: ctx.organizationId }, select: { userId: true }, take: 2 }) + count si hay 2.
//    No exige permiso (lo exige quien lo llama). Las invitaciones pendientes no cuentan (S-10).
export const SOLE_OWNER_RULE = "sole-owner:v1" as const;

// catalog/settings.ts — ampliado, compatible
export interface ScoutSettingsView {
  shippingCost: Decimal | null; returnRatePct: Decimal | null; returnCost: Decimal | null;   // sin cambios
  autoImportWinners: boolean; autoLaunchFunnel: boolean; minScoreForAutoImport: number; maxAutoImportsPerRun: number;
  memberCount: number; persisted: boolean;                                                   // persisted = hay fila
}
export async function getScoutSettings(ctx: TenantContext): Promise<ScoutSettingsView>;
export async function updateScoutSettings(ctx: TenantContext, raw: unknown): Promise<void>;
//  → assertCan("settings:manage"); si raw trae alguno de los 4 campos, exige ctx.actorType === "USER" (ForbiddenError).
//    Zod: minScoreForAutoImport int 0–100, maxAutoImportsPerRun int 1–20 (ValidationError en el campo, CA-37).
//    Upsert: en `create`, autoImportWinners = raw.autoImportWinners ?? (memberCount === 1) (CA-36).
//    Audita catalog.settings.update con antes/después de los 7 campos.

// catalog/scoring.ts — nuevo, puro
export const HIGH_RISK_KINDS = ["SALUD_INVIMA", "MARCA_REPLICA", "PROHIBIDO_ANUNCIOS"] as const;
export type AutoImportSkip = "NO_GANADOR" | "BAJO_UMBRAL" | "MARGEN_DESCONOCIDO" | "MARGEN_NO_POSITIVO"
  | "RIESGO_ALTO" | "RIESGOS_ILEGIBLES" | "ANALISIS_SIMULADO" | "ESTADO";
export function autoImportEligibility(
  c: { status: CatalogCandidateStatus; verdict: CandidateVerdict | null; score: number | null; dataOrigin: DataOrigin;
       suggestedPrice: Decimal | null; supplierCost: Decimal | null; risks: Risk[] | null; simulatedAnalysis: boolean },
  assumptions: ScoutAssumptions, minScore: number,
): { ok: true } | { ok: false; reason: AutoImportSkip };
//  Orden de comprobación: ESTADO (≠ ANALYZED) → NO_GANADOR → BAJO_UMBRAL → MARGEN_DESCONOCIDO (candidateMargin null)
//  → MARGEN_NO_POSITIVO → RIESGOS_ILEGIBLES (risks null) → RIESGO_ALTO (alguno ALTA o kind ∈ HIGH_RISK_KINDS, S-11)
//  → ANALISIS_SIMULADO (simulatedAnalysis && dataOrigin === "REAL", S-12).

// catalog/service.ts — extracción compatible
export async function importCandidateInTx(ctx: TenantContext, tx: Tx, id: string, input: { price?: string },
  auto?: { rule: typeof SOLE_OWNER_RULE; minScore: number; score: number; verdict: "GANADOR"; jobId?: string },
): Promise<{ productId: string; shippingAssumed: boolean }>;
//  → pasos 1–5 de importCandidate (§3.4). Si `auto` existe, la auditoría candidate.import añade
//    { autoImport: true, rule, minScore, score, verdict, jobId }. No comprueba actor: lo hacen sus dos llamadores.
// importCandidate(ctx, id, raw) = assertCan + USER + assertAgentMayPerform + $transaction(importCandidateInTx(…, undefined)). Sin cambios de firma.
// scoutCandidate(ctx, id, opts?) → Promise<{ result; analyzed: boolean; simulated: boolean }>  // campo añadido; los usos actuales siguen valiendo

// catalog/auto-import.ts — nuevo
export interface AutoImportSummary {
  mode: "off" | "paused" | "on";
  memberCount: number;
  imported: { candidateId: string; productId: string }[];
  skipped: Partial<Record<AutoImportSkip | "TOPE" | "ERROR", number>>;
  flows: { started: number; existing: number; failed: number };
  notice?: string;   // «Importación automática en pausa: la organización tiene N miembros.»
}
export async function autoImportWinners(ctx: TenantContext, analyzed: { id: string; simulated: boolean }[],
  opts: { signal: AbortSignal; jobId?: string; deps?: { startFlow?: typeof startSalesPageFlow } }): Promise<AutoImportSummary>;

// sales-page-flow/service.ts — tercer parámetro opcional
export interface FlowAutoLaunch { trigger: "dropi.auto-import"; rule: typeof SOLE_OWNER_RULE; candidateId: string }
export async function startSalesPageFlow(ctx: TenantContext, raw: unknown, opts?: { autoLaunch?: FlowAutoLaunch }):
  Promise<{ flowId: string; existing: boolean; productId: string }>;

// sales-page-flow/steps.ts — opción añadida
export function initialSteps(options?: { funnelTemplate?: string; funnelTemplateName?: string; autoApproveOffer?: boolean; autoApproveRule?: typeof SOLE_OWNER_RULE }): FlowStep[];
```

**Compatibilidad.** Todos los cambios añaden parámetros opcionales o campos de retorno. `getScoutSettings` devuelve un objeto con más campos (los consumidores actuales, si los hay en este momento, no se rompen). No hay que adaptar ningún archivo existente fuera de los listados en §8.2.

### 8.4 Tarea `dropi.scout-candidates` y `autoImportWinners`

**Cambio en la tarea** (`run`): durante el bucle, cada `scoutCandidate` con `analyzed: true` se añade a `analyzedNow: {id, simulated}[]`. Al terminar el bucle (también si se cortó por presupuesto, pero no si `signal.aborted`), llama a `autoImportWinners(ctx, analyzedNow, { signal, jobId })` y devuelve `{ analyzed, failed, simulated, stoppedByBudget, autoImport: AutoImportSummary }`. Un error inesperado de `autoImportWinners` no borra el análisis ya guardado: se captura, se registra como `autoImport.skipped.ERROR` y la tarea termina bien.

**`autoImportWinners`, paso a paso:**

1. **Actor.** Si `ctx.actorType !== "SYSTEM"`, lanza `ForbiddenError` («La importación automática solo la ejecuta la tarea de análisis.»). Así un contexto AGENT o USER nunca entra por aquí (CA-46). `assertCan(ctx, "data:write")` (el dueño la tiene; un MEMBER también, pero el paso 3 lo bloquea si no es el único miembro).
2. **Ajustes.** `settings = await getScoutSettings(ctx)` (efectivos, S-14). Si `!settings.autoImportWinners` o `analyzedNow` está vacío → `{ mode: "off" }`, sin auditoría (CA-47).
3. **Modo dueño único (primera comprobación).** `getSoleOwnerStatus(ctx)`. Si `!soleOwner`, en una transacción audita `catalog.auto_import.blocked` (riesgo 1, `metadata: { reason: "MAS_DE_UN_MIEMBRO", memberCount, rule, jobId }`) y devuelve `{ mode: "paused", notice }` sin importar nada (CA-40).
4. **Selección.** Lee los candidatos de `analyzedNow` con `organizationId` y `status: ANALYZED` (una sola consulta), parsea los riesgos del `scoreBreakdown` con `storedBreakdownSchema.safeParse` (null si no es válido) y aplica `autoImportEligibility` con los supuestos vigentes y `minScoreForAutoImport`. Cuenta los motivos de exclusión.
5. **Orden y tope.** Ordena los elegibles por `score desc`, `syncedAt desc`, `id asc` y toma `maxAutoImportsPerRun`; el resto cuenta como `TOPE` (CA-42).
6. **Importación**, candidato a candidato (una transacción por candidato, para que un fallo no deshaga los anteriores):
   - si `signal.aborted`, sale del bucle;
   - `db.$transaction(async (tx) => { … })`:
     1. **segunda comprobación** `getSoleOwnerStatus(ctx, tx)`; si ya no es dueño único, lanza un `PolicyError` interno que corta el bucle, audita `catalog.auto_import.blocked` fuera de esa transacción y deja `mode: "paused"` con el aviso (CA-48);
     2. `importCandidateInTx(ctx, tx, id, {}, { rule, minScore, score, verdict: "GANADOR", jobId })`. No hace falta `price`: la elegibilidad exige precio sugerido conocido. Tampoco hay aviso S-9, porque un margen conocido implica que el supuesto de envío existe.
   - un `AppError` (por ejemplo, el candidato se importó a mano entre tanto) cuenta como `ERROR` y sigue con el siguiente.
7. **Resumen auditado.** Si hubo al menos un intento, audita `catalog.auto_import.run` (riesgo 2, `metadata: { rule, minScore, max, imported: n, skipped, jobId }`).
8. **Encadenado** (§8.5), solo si `settings.autoLaunchFunnel` y hay importados.
9. Devuelve el `AutoImportSummary`.

**Por qué una transacción por candidato y no una para todos:** cada importación ya es atómica con sus auditorías (RN-9), y una transacción larga con hasta 20 productos e imágenes bloquearía más de la cuenta. La doble comprobación del modo cubre la carrera con un segundo miembro.

### 8.5 Encadenado con «Crear embudo con IA»

**Lo que hay hoy (comprobado en `src/server/modules/sales-page-flow/service.ts`):**

- `startSalesPageFlow` exige `data:write` y `ai:run`, **no** exige actor USER y no falla con SYSTEM.
- Pero calcula `autoApproveOffer = !reviewOffer && ctx.actorType === "USER" && can(ctx, "approvals:decide")` (l. 258). Con el contexto SYSTEM de la tarea daría `false`, y el flujo se quedaría esperando la aprobación de la oferta.
- `runApprovalStep` (l. 536–555) aprueba por adelantado si el paso guarda `AUTO_APPROVAL`, si `flow.createdById === ctx.userId` y si `can(ctx, "approvals:decide")`. Las tareas del flujo se ejecutan con `userId` = quien las encoló (`jobs/service.ts` l. 164), que aquí es el dueño, así que esa parte ya funciona.
- Ningún paso del flujo publica: no aparece `publish` ni un cambio a `ACTIVE`/`PUBLISHED` en el módulo. La página queda en borrador.

**Cambio mínimo y compatible:**

1. `startSalesPageFlow(ctx, raw, opts?)`: si llega `opts.autoLaunch`:
   - exige `ctx.actorType === "SYSTEM"` (si no, `ForbiddenError`; un AGENT nunca);
   - exige `can(ctx, "approvals:decide")` y `getSoleOwnerStatus(ctx).soleOwner` (si no, `PolicyError` «Modo dueño único no activo»);
   - entonces `autoApproveOffer = !reviewOffer` y `initialSteps({ …, autoApproveOffer, autoApproveRule: SOLE_OWNER_RULE })`;
   - la auditoría `sales_page_flow.start` añade `{ autoLaunch: true, rule, trigger, candidateId, requestedBy: "system" }` (CA-49).

   Sin `opts`, el cálculo de `autoApproveOffer` es exactamente el actual (CA-50).
2. `runApprovalStep`: si el paso de aprobación guarda `autoApproveRule === "sole-owner:v1"`, antes de convertir el contexto a persona vuelve a llamar a `getSoleOwnerStatus(ctx)`. Si ya no es dueño único, devuelve `WAITING` con «Esperando la aprobación de una persona: la organización ya no tiene un único miembro» (CA-51). Si lo es, decide con la nota «Aprobada automáticamente en modo dueño único (regla sole-owner:v1), activada en los ajustes de Descubrir.». Los flujos sin `autoApproveRule` siguen exactamente igual.

**En `autoImportWinners`:** por cada producto importado, `startSalesPageFlow(ctx, { productId }, { autoLaunch: { trigger: "dropi.auto-import", rule, candidateId } })`, **fuera** de las transacciones de importación. Un `existing: true` cuenta como `flows.existing`; un error cuenta como `flows.failed` y no deshace la importación. El flujo encola sus propias tareas (`enqueueFlowJob`), que consumen IA dentro de los límites de presupuesto existentes (S-15). Nada se publica, se envía ni se paga.

**Sobre la atribución de la aprobación:** la decisión sigue registrándose como la de la persona dueña (el mismo patrón que ya usa el flujo al lanzarlo una persona), porque fue ella quien activó `autoLaunchFunnel` en los ajustes, con su auditoría `catalog.settings.update`. La nota de la decisión y la auditoría del inicio del flujo dejan constancia de que fue automática.

### 8.6 Datos y seguridad

**Esquema.** Los 4 campos de §4.1, con `DEFAULT` en la columna. `autoImportWinners` tiene `DEFAULT false` en la base de datos por seguridad, y el servicio lo pone en `true` al crear la fila si hay 1 miembro (CA-36). **La migración sigue siendo solo aditiva** (§8.0). Para revertir esta parte bastaría con quitar las 4 columnas de una tabla nueva; no se planifica.

**Permisos.**

| Operación | Permiso | Actor |
|---|---|---|
| Ver los ajustes de importación automática | `data:read` | cualquiera |
| Cambiar los 4 ajustes | `settings:manage` | solo `USER` (CA-38) |
| Importar automáticamente | `data:write` (y la tarea exige `ai:run`) | solo `SYSTEM`, en modo dueño único (doble comprobación) |
| Lanzar el flujo con aprobación anticipada automática | `data:write`, `ai:run` y `approvals:decide` | solo `SYSTEM` con `opts.autoLaunch` y modo dueño único |

No se añade ninguna entrada a `ACTION_RISK`: la importación automática no pasa por `assertAgentMayPerform` porque su actor nunca es AGENT (lo garantiza el paso 1 de §8.4).

**Auditoría.**

| Acción | Riesgo | Actor | Metadatos |
|---|---|---|---|
| `candidate.import` (automática) | 2 | SYSTEM, `actorUserId` = dueño | `{candidateId, productId, dataOrigin, source, autoImport: true, rule: "sole-owner:v1", minScore, score, verdict, jobId}` (CA-46) |
| `product.create`, `supplier.create`, `product.image.create` | los actuales | SYSTEM | los actuales |
| `catalog.auto_import.run` | 2 | SYSTEM | `{rule, minScore, max, imported, skipped, jobId}` |
| `catalog.auto_import.blocked` | 1 | SYSTEM | `{reason, memberCount, rule, jobId}` |
| `sales_page_flow.start` (encadenado) | 1 | SYSTEM | los actuales + `{autoLaunch: true, rule, trigger, candidateId, requestedBy: "system"}` |
| `catalog.settings.update` | el actual | USER | antes y después, incluidos los 4 campos |

Todas se escriben en la misma transacción que la escritura que describen, salvo `catalog.auto_import.blocked` cuando no hay escritura (va en su propia transacción).

**REAL / TEST / DEMO.** Los candidatos TEST se auto-importan con el sufijo « (simulado)» y el proveedor «Catálogo simulado» (S-8). Un candidato REAL analizado con el proveedor simulado no se auto-importa (S-12). Ningún panel cambia.

**Dinero.** No hay gasto: el margen se sigue calculando con `Decimal` en `scoring.ts`, y el único consumo es el de IA del flujo encadenado, sujeto a los límites existentes.

### 8.7 Pruebas

Todas con `createTestTenant` y `addMember`, el catálogo simulado y el proveedor de IA simulado (o un `RunnerDeps` falso cuando haga falta forzar una puntuación), sin red.

| Archivo | Casos |
|---|---|
| `tests/catalog-scoring.test.ts` | `autoImportEligibility`: GANADOR ≥ umbral con margen positivo y sin riesgos → `ok`; score 69 con mínimo 70 → `BAJO_UMBRAL`; PROMETEDOR → `NO_GANADOR`; supuestos borrados → `MARGEN_DESCONOCIDO`; riesgo `FRAGIL` ALTA → `RIESGO_ALTO`; `SALUD_INVIMA` BAJA → `RIESGO_ALTO`; riesgos null → `RIESGOS_ILEGIBLES`; REAL con análisis simulado → `ANALISIS_SIMULADO`; TEST con análisis simulado → `ok`. |
| `tests/catalog.test.ts` | **Ajustes (CA-36 a CA-38):** primer guardado con 1 miembro → `autoImportWinners` true; con 2 → false; sin fila, valores efectivos; 101 y 0 en los campos → `ValidationError` en el campo; MEMBER, VIEWER, SYSTEM y AGENT → `ForbiddenError`; auditoría antes/después.<br>**`autoImportWinners` directo:** contexto USER o AGENT → `ForbiddenError` y 0 productos; **importa con 1 miembro** (CA-39): producto DRAFT con sufijo, candidato IMPORTED; **no importa con 2** (CA-40): 0 productos, `mode: "paused"`, aviso con «2 miembros», auditoría `catalog.auto_import.blocked`; **umbral** (CA-41): con `minScoreForAutoImport` por encima de la puntuación, 0 importados y motivo `BAJO_UMBRAL`; **tope** (CA-42): 3 elegibles con `maxAutoImportsPerRun: 2` → importa los 2 de mayor puntuación y `skipped.TOPE = 1`; **margen desconocido** (CA-43): se borra un supuesto tras analizar → no importa; **riesgo alto** (CA-44); **análisis simulado REAL** (CA-45, con un candidato REAL creado en la prueba); **auditoría** (CA-46): `candidate.import` con `actorType SYSTEM`, `actorUserId` del dueño, `metadata.autoImport === true` y `metadata.rule === "sole-owner:v1"`; **desactivado** (CA-47); **carrera** (CA-48): un `getSoleOwnerStatus` inyectado o un `addMember` entre la selección y la importación → 0 importados y `mode: "paused"`; `importCandidate` sigue rechazando SYSTEM (CA-24). |
| `tests/jobs.test.ts` | `dropi.scout-candidates` de punta a punta con `executeJob`: con 1 miembro y el ajuste activo, el resultado incluye `autoImport.imported`; con 2 miembros, `autoImport.mode === "paused"`; `describeJobResult` muestra el aviso y los recuentos. |
| Pruebas del flujo de página de venta | **Encadena solo con `autoLaunchFunnel`** (CA-49): con el ajuste activo se crea un `SalesPageFlow` por producto, con `autoApproveOffer: true` y `autoLaunch: true` en la auditoría; con el ajuste inactivo, 0 flujos. **Compatibilidad** (CA-50): `startSalesPageFlow` sin `opts` con un contexto SYSTEM deja `autoApproveOffer: false`; `opts.autoLaunch` con USER o AGENT → `ForbiddenError`; con 2 miembros → `PolicyError`. **Re-comprobación y borrador** (CA-51): se añade un miembro antes del paso de aprobación → el flujo queda en `WAITING`; con 1 miembro, tras ejecutar el worker con IA simulada, no hay auditorías de publicación ni de envío, la página no está publicada y el producto sigue en DRAFT. |

**Comprobación manual:** en una organización de prueba con un solo miembro, activar «Importar automáticamente los ganadores» y «Lanzar “Crear embudo con IA”», sincronizar el catálogo simulado, analizar, ejecutar `npm run worker -- --once` varias veces y comprobar los productos « (simulado)» en DRAFT, el flujo y que nada se publica. Después invitar y añadir un segundo miembro de prueba y comprobar el aviso en los ajustes y en el resultado de la tarea. Revisar la pantalla a 390 px.

### 8.8 Orden de implementación

Se intercala después del paso 9 de §6 (el paso 1 ya incluye las columnas). Cada paso deja la app compilando y las pruebas en verde:

- **9a. Helper del modo.** Crear `organizations/sole-owner.ts` con su prueba mínima (1 y 2 miembros).
- **9b. Ajustes.** Ampliar `schemas.ts` y `settings.ts`, con las pruebas CA-36 a CA-38.
- **9c. Elegibilidad.** Añadir `autoImportEligibility` y `HIGH_RISK_KINDS` a `scoring.ts`, con sus pruebas puras.
- **9d. Extracción.** Extraer `importCandidateInTx` y añadir `simulated` al retorno de `scoutCandidate`. Las pruebas de CA-23 a CA-26 deben seguir pasando sin cambios.
- **9e. Orquestador.** Crear `auto-import.ts` (sin encadenado) y conectarlo en `dropi.scout-candidates` y `results.ts`, con las pruebas CA-39 a CA-48.
- **9f. Flujo.** Añadir `opts.autoLaunch` a `startSalesPageFlow`, `autoApproveRule` a `initialSteps` y la re-comprobación en `runApprovalStep`. Las pruebas existentes del flujo deben pasar sin cambios (CA-50) antes de añadir las nuevas.
- **9g. Encadenado.** Activar el paso 8 de §8.4, con las pruebas CA-49 y CA-51.
- En el paso 10, añadir la sección «Importación automática» a los ajustes (CA-52).

### 8.9 Riesgos

| Riesgo | Mitigación | Cómo probarlo |
|---|---|---|
| Un segundo miembro entra durante la ejecución | Doble comprobación: al empezar y dentro de cada transacción de importación; el flujo vuelve a comprobar antes de aprobar la oferta. | CA-48 y CA-51. |
| La vía automática se usa fuera del modo dueño único | Solo SYSTEM, modo comprobado en el servicio (no en la interfaz) y ajuste activado por una persona. `importCandidate` no cambia. | CA-40, CA-46 y CA-24. |
| Se importa un producto dudoso | Elegibilidad pura y conservadora: margen conocido y positivo, sin riesgos altos (S-11), riesgos legibles y sin análisis simulado para REAL. Todo queda en DRAFT. | Pruebas de `autoImportEligibility` y CA-43 a CA-45. |
| El encadenado dispara mucho gasto de IA | Tope de 1–20 importaciones por ejecución (5 por defecto), un flujo por producto y los límites de presupuesto existentes. `autoLaunchFunnel` está desactivado por defecto. | CA-42 y la prueba de presupuesto existente del flujo. |
| Cambiar `startSalesPageFlow` rompe el flujo actual | Parámetro opcional; sin él, el cálculo es idéntico. La re-comprobación solo actúa con `autoApproveRule`. | CA-50: pruebas existentes sin cambios. |
| La aprobación automática se atribuye a la persona | Nota explícita en la decisión, `autoLaunch` en la auditoría del inicio y auditoría del ajuste que la habilitó. | CA-49 y revisión de la auditoría. |
| La tarea se alarga más allá de su `timeoutMs` (600 s) | La importación es local y rápida; el encadenado solo encola tareas del flujo, que se ejecutan aparte. Se respeta `signal.aborted`. | Prueba con 20 candidatos simulados. |
| Un fallo en la importación automática oculta el análisis | El análisis ya está guardado; los errores de `autoImportWinners` se capturan y se informan en el resultado. | Prueba con un `startFlow` inyectado que lanza un error: los análisis y las importaciones persisten. |
| Drift o un `ALTER` sobre una tabla existente al generar la migración | Mismo procedimiento de §4.4; solo se admite `ADD COLUMN` sobre `ProductScoutSettings`. | Revisión del SQL (CA-1 y CA-35). |
