# Especificación: Dropi, descubrir e importar productos ganadores

Fecha: 2026-11-07 · Paso 1 (análisis de requisitos) · Estado: borrador para diseño · Actualizada el 2026-11-08 con el cambio de requisitos «modo dueño único» (§10)

## 1. Requerimiento original

El texto literal está en [`00-requerimiento.md`](./00-requerimiento.md) y forma parte de esta especificación. Resumen fiel de lo que pide:

> Integración con Dropi Colombia para descubrir, investigar, clasificar e importar productos ganadores. El proceso es automatizado, pero importar un producto exige aprobación humana.

Esta fase incluye siete bloques: (1) conexión por organización con el token de integración cifrado (AES-256-GCM, `APP_ENCRYPTION_KEY`); (2) un adaptador de catálogo con una implementación simulada y otra de Dropi; (3) un script de sondeo de solo lectura en `.local/`; (4) la tarea `dropi.catalog-sync`, que guarda candidatos; (5) el agente `product-scout`; (6) la pantalla «Productos › Descubrir»; y (7) las reglas comunes de multi-tenant, auditoría y pruebas. Fuera de alcance quedan los pedidos, la sincronización de stock de los productos importados, los anuncios y cualquier gasto. Las migraciones deben ser solo aditivas.

> **Nota (2026-11-08).** El usuario ha pedido después un «modo dueño único»: mientras la organización tenga un único miembro, los candidatos GANADOR pueden importarse sin aprobación manual. Ese cambio está en §10 y matiza RN-4.

## 2. Interpretación

**Problema.** El emprendedor que vende por dropshipping con Dropi Colombia hoy busca a mano en el catálogo y copia los datos a la app (`/productos/nuevo`). Quiere que la app traiga los candidatos, calcule su margen real con el pago contra entrega y lo ayude a decidir cuáles merecen una ficha de producto. Después, esa ficha entra al flujo que ya existe: investigación → oferta → «Crear embudo con IA».

**Para quién.** Para el OWNER o ADMIN, que conecta la cuenta y fija los supuestos, y para el MEMBER, que revisa candidatos, los analiza y los importa. El VIEWER solo puede consultar.

**Supuestos**

- **S-1. Endpoints sin verificar.** Los endpoints, la cabecera de autenticación y el mapeo de campos de Dropi no están verificados. El cliente Dropi se construye contra un contrato provisional, aislado en un solo archivo, y se corrige tras ejecutar el script de sondeo. Hasta entonces, todas las pruebas automáticas usan el simulado o un `fetch` falso. Ninguna prueba llama a Dropi.
- **S-2. URL base y cabecera.** La URL base de Colombia se configura con la variable de entorno `DROPI_API_BASE_URL`, nunca desde la interfaz, para evitar SSRF. Debe ser https y su host debe terminar en `dropi.co`. El modo de cabecera (`dropi-integration-key` o `Authorization: Bearer`) se elige por conexión. Su valor por defecto sale de `DROPI_AUTH_HEADER` y, si no está definida, es `dropi-integration-key`.
- **S-3. Supuestos de margen sin valor por defecto.** El envío, la tasa de devolución y el costo por devolución no tienen valores por defecto, porque inventarlos violaría la regla de no inventar tarifas. Mientras la organización no los configure, el margen es «desconocido», ese criterio aporta 0 puntos y aparece en «datos que faltan».
- **S-4. Fórmula de margen simplificada.** La fórmula es la del requerimiento: `margen = precio sugerido − costo − envío − tasaDevolución × costoPorDevolución`. Es una simplificación de planificación y se muestra como «estimación con supuestos». No es un dato.
- **S-5. Demanda siempre «desconocido».** En esta fase no se integra ninguna fuente de demanda. Las «señales de demanda» serán siempre «desconocido», salvo que los datos de Dropi traigan un campo verificable de ventas o pedidos. Ese campo solo se usa si el sondeo confirma que existe, y se muestra citando «Dropi» como fuente.
- **S-6. Elección de fuente.** La fuente de cada sincronización va en el payload (`source: "simulado" | "dropi"`, por defecto `"dropi"`). Si se pide `dropi` sin una conexión activa, la tarea falla con un mensaje claro. El simulado solo se usa cuando se pide de forma explícita.
- **S-7. «Analizar con IA».** Encola una segunda tarea, `dropi.scout-candidates`, que ejecuta `product-scout` sobre uno o varios candidatos.
- **S-8. Productos importados desde datos TEST.** `Product` no tiene `dataOrigin`. Si el candidato es TEST, el producto importado lleva el sufijo « (simulado)» en el nombre y `dataOrigin: "TEST"` en los metadatos de auditoría, para que nunca se confunda con un producto real.
- **S-9. Envío del producto importado.** `Product.shippingCost` no admite null. Al importar se usa el supuesto de envío si existe y, si no, 0. En el segundo caso, la confirmación muestra el aviso «Envío sin indicar: revísalo en la ficha».

## 3. Estado actual (comprobado en el código)

| Área | Qué hay hoy | Archivo |
|---|---|---|
| Productos | Hay CRUD con `createProduct(ctx, input)`, que valida con Zod, crea el producto, resuelve la categoría y el proveedor y audita `product.create` en la misma transacción. Los campos útiles son `type`, `status` (DRAFT por defecto), `unitCost`, `price`, `shippingCost`, `sourcing` (`DROPSHIPPING`), `supplierSku`, `stockQuantity`, `supplierCostCheckedAt` y `currency`. **`Product` no tiene `dataOrigin`.** | `src/server/modules/products/service.ts`, `prisma/schema.prisma` (model Product, línea ~542) |
| Cálculo de margen | `unitEconomics()` usa `Decimal` y devuelve `unitMargin`, `marginRatio` y `sellsAtLoss`. `profitability()` trata null como «desconocido». | `src/server/modules/products/calculations.ts`, `src/lib/money.ts` |
| Imágenes | Se pueden añadir imágenes externas por URL https (`safeUrl({ httpsOnly: true })`), guardadas como `ProductAsset.externalUrl`. | `src/server/modules/products/images.ts` |
| Proveedores | `Supplier` es único por `(organizationId, name)`. `resolveSupplierForProduct(ctx, tx, {supplierId, newSupplierName})` reutiliza el proveedor por nombre o lo crea, y audita. Los enlaces a la tienda del proveedor están en `ProductSupplierLink`. | `src/server/modules/suppliers/service.ts` |
| Investigación | `analyzeSourcesWithAgent` ejecuta `market-researcher` y sirve de patrón para un servicio que llama a `runAgent`. | `src/server/modules/research/service.ts` |
| Agentes | `defineAgent({ key, name, purpose, inputSchema, outputSchema, promptVersion, systemPrompt, allowedActions, limits, requiresApproval, mock, normalize?, check? })`. Se registran en `AGENTS` (`registry.ts`) y la clave se añade a la unión `AgentKey` (`types.ts`). Un buen ejemplo de puntuación determinista con `mock` es `lead-qualifier.ts`. | `src/server/modules/agents/{types,registry,runner}.ts`, `definitions/*` |
| Permisos | Los permisos son `data:read`, `data:write`, `ai:run`, `settings:manage`, `jobs:manage`, etc. Los agentes solo tienen `data:read` y `data:write`, y `assertAgentMayPerform` impide que ejecuten acciones de riesgo mayor que 1. | `src/server/permissions.ts` |
| Tareas | El catálogo es cerrado (`JOB_TYPES`), con `defineOrgJob({ label, description, payload, permission, schedulable, defaults, run })`. El ejecutor recibe un `TenantContext` con `actorType: "SYSTEM"` y el rol de quien encoló la tarea. | `src/server/modules/jobs/registry.ts`, `service.ts` |
| **Programación recurrente** | **Sí existe.** El modelo `ScheduledTask` (`intervalMinutes`, `nextRunAt`, `enabled`), `createScheduledTask` (solo una persona con `jobs:manage`) y `enqueueDueScheduledTasks`, que el worker llama en cada ciclo de mantenimiento. La pantalla `/tareas` ofrece «Cada semana» (10080 min). Solo se pueden programar los tipos con `schedulable: true`, y la carga se toma de los demás campos del formulario; si faltan, se aplican los valores por defecto de Zod. | `src/server/modules/jobs/service.ts` (l. 340–430), `src/server/modules/jobs/worker.ts`, `src/app/(app)/tareas/page.tsx` |
| Integraciones | El modelo `Integration` (`kind` incluye `ECOMMERCE`) tiene `settings` **no secretos**, y su comentario dice: «Los secretos van en variables de entorno». El catálogo de `/admin/integraciones` marca ECOMMERCE como no implementado. **No existe ninguna utilidad de cifrado** (no aparecen `createCipheriv` ni `aes-256`). | `prisma/schema.prisma` (model Integration), `src/server/integrations/catalog.ts` |
| HTTP saliente | El único patrón es `fetch` en el proveedor de IA compatible con OpenAI. | `src/server/ai/providers/openai-compatible.ts` |
| `DataOrigin` | El enum `REAL | TEST | DEMO` existe. | `prisma/schema.prisma` l. 25 |
| Pantalla Productos | Es una lista con filtros en la URL y vista de tabla o cuadrícula (`SegmentedNav`). No hay subsección «Descubrir». | `src/app/(app)/productos/page.tsx` |
| `.local/` | Está en `.gitignore` y hoy solo contiene `pgdata`. | `.gitignore` l. 44 |

No se tomaron capturas porque la pantalla es nueva y no se modifica ninguna existente, salvo un enlace en la cabecera de Productos.

## 4. Historias de usuario

- **HU-1.** Como OWNER o ADMIN, quiero conectar mi tienda de Dropi pegando el token de integración, para que la app lea el catálogo sin que yo entregue mi usuario ni mi contraseña.
- **HU-2.** Como OWNER o ADMIN, quiero ver si hay un token conectado (solo sus últimos 4 caracteres), probar la conexión y desconectarla, para controlar el acceso.
- **HU-3.** Como OWNER o ADMIN, quiero fijar mis supuestos de envío y de devoluciones contra entrega, para que el margen refleje mi operación y se vea claramente que son supuestos.
- **HU-4.** Como MEMBER, quiero traer productos del catálogo filtrando por categoría, texto, precio y cantidad, para tener candidatos sin buscarlos a mano.
- **HU-5.** Como MEMBER, quiero pedir a la IA que puntúe y clasifique los candidatos (GANADOR, PROMETEDOR o DESCARTAR) con un desglose explicado, para decidir rápido sin recibir datos inventados.
- **HU-6.** Como MEMBER, quiero filtrar los candidatos por clasificación, puntuación, margen y categoría, y ver el detalle de cada uno.
- **HU-7.** Como MEMBER, quiero descartar un candidato o importarlo como producto en borrador con un clic explícito, para continuar con investigación → oferta → embudo.
- **HU-8.** Como desarrollador, quiero un script de sondeo de solo lectura que me muestre la forma de la respuesta de Dropi, para confirmar el mapeo de campos sin exponer datos.
- **HU-9.** Como OWNER, quiero poder programar la sincronización cada semana desde `/tareas`.

## 5. Alcance

### 5.1 Datos (migración solo aditiva)

1. Enums nuevos:
   - `CatalogCandidateStatus`: `NEW`, `ANALYZED`, `DISCARDED`, `IMPORTED`.
   - `CandidateVerdict`: `GANADOR`, `PROMETEDOR`, `DESCARTAR`.
   - `CatalogAuthHeader`: `INTEGRATION_KEY`, `BEARER`.
2. Modelo nuevo `CatalogConnection`, con `id`, `organizationId`, `provider` ("dropi"), `encryptedToken` (texto `v1:iv:tag:ciphertext` en base64), `tokenLast4`, `authHeader`, `status` (reutiliza `IntegrationStatus`), `lastCheckedAt`, `lastError`, `createdById` y fechas. Es único por `(organizationId, provider)`. Al desconectar se borra la fila; un borrado lógico conservaría el secreto.
3. Modelo nuevo `ProductScoutSettings`, uno por organización, con `shippingCostAssumption` (`Decimal(14,2)?`, COP), `returnRatePct` (`Decimal(5,2)?`, entre 0 y 100), `returnCostAssumption` (`Decimal(14,2)?`, costo por devolución en COP), `updatedById` y fechas. Si un valor es null, se considera desconocido. Desde el 2026-11-08 incluye además los cuatro campos del modo dueño único (§10.2).
4. Modelo nuevo `CatalogCandidate`, con `id`, `organizationId`, `source` ("simulado" o "dropi"), `externalId`, `dataOrigin` (`DataOrigin`), `name`, `description?`, `imageUrls` (lista de URL https; se descartan las que no lo sean), `supplierCost` (`Decimal?`), `suggestedPrice` (`Decimal?`), `currency` ("COP"), `stock` (`Int?`), `category?`, `supplierName?` (proveedor o bodega), `raw` (Json validado y saneado, sin datos personales), `syncedAt`, `status`, `score` (`Int?`), `verdict?`, `scoreBreakdown` (Json?), `missingData` (Json?), `assumptionsSnapshot` (Json?, los supuestos usados en el análisis), `lastAgentRunId?`, `analyzedAt?`, `discardedAt?`, `importedProductId?` (relación con `Product`, única y `onDelete: SetNull`) y fechas. Es único por `(organizationId, source, externalId)` e indexado por `(organizationId, status)` y `(organizationId, verdict)`.
5. Las relaciones inversas se añaden en `Organization` y `Product`. Son campos virtuales de Prisma, sin columnas nuevas en esas tablas. No se modifica ni se elimina ninguna columna existente.

### 5.2 Cifrado

6. `src/server/crypto/secrets.ts` (server-only) ofrece `encryptSecret(plain)` y `decryptSecret(blob)` con AES-256-GCM, un IV aleatorio de 12 bytes y la etiqueta de autenticación. La clave se toma de `APP_ENCRYPTION_KEY`: 32 bytes en base64 o en hexadecimal, validados por su longitud y nunca impresos. Si falta o no es válida, lanza un error con el mensaje «Falta configurar APP_ENCRYPTION_KEY» y nunca cifra con una clave vacía. El blob lleva un prefijo de versión (`v1:`) para poder rotar la clave en el futuro.

### 5.3 Conexión con Dropi

7. Servicio `src/server/modules/catalog/connection.ts`:
   - `connectDropi(ctx, {token, authHeader})`: exige `settings:manage` y `actorType USER`; valida el token (texto sin espacios, de 16 a 512 caracteres), lo cifra, hace upsert de la conexión y audita `catalog.connect` con `{provider, tokenLast4}`. El token nunca va en la auditoría ni en los logs.
   - `testDropiConnection(ctx)`: hace una lectura mínima del catálogo (1 ítem), actualiza `status`, `lastCheckedAt` y `lastError` (mensaje genérico, sin la respuesta en bruto) y audita `catalog.test`.
   - `disconnectDropi(ctx)`: borra la fila y audita `catalog.disconnect`.
   - `getConnectionStatus(ctx)`: exige `data:read` y devuelve solo `{connected, tokenLast4, authHeader, status, lastCheckedAt, lastError}`. Nunca devuelve el token, ni cifrado ni en claro.

### 5.4 Adaptador de catálogo

8. La interfaz `CatalogProvider` está en `src/server/modules/catalog/provider.ts`, con `listProducts(filters, signal): Promise<CatalogItem[]>` y el tipo `CatalogItem` normalizado: `externalId`, `name`, `description`, `imageUrls`, `supplierCost`, `suggestedPrice`, `stock`, `category`, `supplierName` y `raw`. Cualquier campo puede ser null si la fuente no lo trae.
9. El proveedor simulado está en `src/server/modules/catalog/mock-provider.ts`. Ofrece al menos 8 ítems deterministas, sin aleatoriedad y con nombres genéricos sin marcas reales, que cubren estos casos:
   - margen alto;
   - margen negativo;
   - stock 0;
   - stock desconocido;
   - un producto con afirmación de salud;
   - un producto de talla;
   - un producto frágil;
   - un ítem sin precio sugerido.

   Aplica los filtros y devuelve los ítems para guardarlos con `dataOrigin: TEST`.
10. El cliente Dropi está en `src/server/modules/catalog/dropi-client.ts`, **el único archivo** que conoce las rutas, las cabeceras y los nombres de campo de Dropi. Debe:
    - usar `DROPI_API_BASE_URL` (S-2) y el modo de cabecera de la conexión;
    - enviar `User-Agent: AIRevenueOS/<versión> (+catalog-read)`;
    - aplicar un timeout de 15 s por petición con `AbortSignal`;
    - hacer como máximo 2 reintentos, solo ante errores de red, 429 o 5xx, con espera exponencial;
    - usar solo GET o la lectura de catálogo que confirme el sondeo, sin escrituras;
    - paginar hasta `maxItems`;
    - validar la respuesta con Zod y mapearla a `CatalogItem`.

    El archivo empieza con el comentario «CONTRATO NO VERIFICADO: confirmar con .local/dropi-sondeo.mts». Para las pruebas, se le inyecta `fetch`.

### 5.5 Script de sondeo

11. `.local/dropi-sondeo.mts`, de solo lectura:
    - Lee `DROPI_INTEGRATION_KEY`, `DROPI_API_BASE_URL` y `DROPI_AUTH_HEADER` de `process.env`. Si falta la clave, imprime solo «DROPI_INTEGRATION_KEY no definida».
    - Hace una sola consulta de catálogo, limitada a 2 o 3 ítems.
    - Imprime el estado HTTP, el árbol de **nombres y tipos** de los campos y 1 o 2 ejemplos con estas reglas de redacción: se ocultan los campos cuyo nombre sugiera datos personales o de contacto (email, phone, telefono, document, address, direccion, nit, cedula, user, owner, token, key) y las cadenas de más de 120 caracteres se recortan.
    - No escribe en la base de datos ni en archivos, y no imprime ni la clave ni las cabeceras de la petición.
    - Si recibe 401 o 403, sugiere probar el otro modo de cabecera.

### 5.6 Tareas en segundo plano

12. **`dropi.catalog-sync`** en `JOB_TYPES`:
    - Payload Zod: `source` (`"simulado" | "dropi"`, por defecto `"dropi"`), `category?` (≤ 100), `q?` (≤ 100), `minPrice?` y `maxPrice?` (enteros en COP ≥ 0, con `minPrice ≤ maxPrice`) y `maxItems` (1–200, por defecto 50).
    - Configuración: permiso `data:write`, `schedulable: true` y valores por defecto `{priority: 0, maxAttempts: 2, timeoutMs: 300_000}`.
    - Hace upsert idempotente por `(organizationId, source, externalId)`: actualiza los datos y `syncedAt` sin tocar `status`, `verdict`, `score` ni `importedProductId`. Si un candidato DISCARDED o IMPORTED cambia de precio, conserva su estado.
    - Devuelve `{fetched, created, updated, skippedInvalid}` y audita `catalog.sync` con ese resumen.
    - Respeta `signal.aborted`.
13. **`dropi.scout-candidates`** en `JOB_TYPES`:
    - Payload: `candidateIds` (de 1 a 20 ids) o `{ onlyNew: true, max: 1–20 }`.
    - Configuración: permiso `ai:run`, `schedulable: false` y valores por defecto `{priority: 5, maxAttempts: 1, timeoutMs: 600_000}`.
    - Ejecuta `scoutCandidate(ctx, id)` uno a uno. Si un candidato falla, sigue con los demás.
    - Devuelve `{analyzed, failed, simulated}`.
    - Desde el 2026-11-08, al terminar de puntuar ejecuta la importación automática del modo dueño único (§10.3).
14. Programación: no hace falta código nuevo. Como `dropi.catalog-sync` es programable, aparece en «Nueva programación» de `/tareas` con «Cada semana» y usa los valores por defecto del payload. Añadir campos de filtro en ese formulario queda para la siguiente iteración.

### 5.7 Agente `product-scout`

15. `src/server/modules/agents/definitions/product-scout.ts` define el agente con `defineAgent`. Se añade `"product-scout"` a `AgentKey` y a `AGENTS`, con `allowedActions: ["content.draft"]` y `requiresApproval: false`.
16. Cálculos deterministas en código, en `src/server/modules/catalog/scoring.ts` y con `Decimal`. El modelo nunca calcula márgenes ni el total:
    - `candidateMargin(candidate, settings)` devuelve `{ unitMargin, marginRatio, expectedReturnCost, missing[] }`. Si falta el precio, el costo o alguno de los tres supuestos, `unitMargin` es null («desconocido») y el dato que falta se añade a `missing`.
    - Puntuación (total 100):

      | Criterio | Máx. | Quién lo calcula |
      |---|---|---|
      | Margen unitario | 30 | Código: `marginRatio` ≥ 40 % da 30; de 30 a 40 % da 22; de 20 a 30 % da 14; de 10 a 20 % da 6; menos de 10 %, desconocido o negativo da 0 |
      | Stock | 10 | Código: ≥ 100 da 10; de 20 a 99 da 6; de 1 a 19 da 2; 0 o desconocido da 0 |
      | Encaje PAS | 20 | Modelo, con el problema demostrable descrito en texto |
      | Demostración visual | 15 | Modelo, con la justificación |
      | Riesgos | 15 | 15 menos las penalizaciones por cada riesgo que detecte el modelo; el código las suma y fija el mínimo en 0 |
      | Demanda | 10 | Código: 0 y «desconocido» si no hay fuente (S-5) |

    - Tipos de riesgo (enum): `SALUD_INVIMA`, `FRAGIL`, `TALLAS`, `MARCA_REPLICA`, `PROHIBIDO_ANUNCIOS` y `OTRO`. Cada uno lleva una severidad `BAJA`, `MEDIA` o `ALTA`, que resta 3, 6 o 10 puntos.
    - Clasificación, calculada en código:
      - **DESCARTAR** si el margen es negativo, si el stock es 0, si hay un riesgo `PROHIBIDO_ANUNCIOS` o `MARCA_REPLICA` de severidad ALTA, o si el total es menor que 45.
      - **GANADOR** si el total es ≥ 70 y además el margen es conocido y positivo.
      - **PROMETEDOR** en los demás casos.
17. Comportamiento del agente:
    - **Entrada:** los datos del candidato (sin `raw`), el margen ya calculado, la etiqueta «supuesto» de cada supuesto y la moneda.
    - **Salida Zod:** `pas {points 0–20, problem, justification}`, `demo {points 0–15, justification}`, `risks[] {kind, severity, evidence}` (≤ 6), `summary` y `missingData[]`.
    - **`mock`:** heurística determinista por palabras clave.
    - **`normalize`:** sobrescribe con los valores del código el margen, el stock, la demanda, el total y la clasificación; recorta los puntos a sus rangos; y añade a `missingData` lo que falte según el código.
    - **`check`:** marca un problema si `summary` o las justificaciones mencionan cifras de ventas, tendencias, «más vendido», «viral» o porcentajes de conversión que no estén en la entrada, o si afirman beneficios de salud como hecho.
    - **Prompt:** prohíbe inventar ventas, tendencias o métricas, y exige escribir «desconocido» cuando falte un dato.
18. Servicio `scoutCandidate(ctx, candidateId)` en `src/server/modules/catalog/service.ts`:
    - Exige `ai:run`, filtra por `organizationId` y ejecuta `runAgent`.
    - En una transacción, guarda `score`, `verdict`, `scoreBreakdown`, `missingData`, `assumptionsSnapshot`, `lastAgentRunId`, `analyzedAt` y `status: ANALYZED`, y audita `candidate.analyze` con riesgo 1.
    - No cambia los candidatos que ya están DISCARDED o IMPORTED.

### 5.8 Servicio de candidatos

19. `listCandidates(ctx, filters)` filtra por `verdict`, `minScore`, `minMargin` (calculado en código; los candidatos con margen desconocido se excluyen si se usa este filtro), `category`, `status` y `dataOrigin`. Por defecto excluye los DISCARDED e IMPORTED.
20. `getCandidate(ctx, id)` devuelve el detalle con el desglose.
21. `discardCandidate(ctx, id)` exige `data:write`, marca DISCARDED y audita `candidate.discard`.
22. `importCandidate(ctx, id, {price?})`:
    - Exige `data:write` y **`actorType === "USER"`**: si lo intenta un agente o el sistema, lanza `ForbiddenError`. (La importación automática del modo dueño único es una vía aparte, descrita en §10.3; esta función no cambia.)
    - Solo importa candidatos que no estén IMPORTED.
    - En una sola transacción:
      1. resuelve o crea el `Supplier` «Dropi», con `country: "CO"`, mediante `resolveSupplierForProduct`;
      2. crea el `Product` con `type: PHYSICAL`, `status: DRAFT`, `sourcing: DROPSHIPPING`, `currency: COP`, `unitCost` (el costo del proveedor), `price` (el precio sugerido o el `price` indicado, obligatorio si el sugerido es desconocido), `shippingCost` (S-9), `supplierSku` (el id externo), `stockQuantity`, `supplierCostCheckedAt` (igual a `syncedAt`) y `description`;
      3. crea hasta 10 `ProductAsset` con `externalUrl` https;
      4. aplica la regla S-8 si el candidato es TEST;
      5. vincula el candidato con `importedProductId` y `status: IMPORTED`;
      6. audita `candidate.import` con riesgo 2 y `{candidateId, productId, dataOrigin, source}`, además de `product.create`.

### 5.9 Interfaz

23. Pantalla `/productos/descubrir`:
    - Se llega desde un enlace «Descubrir» en la cabecera de `/productos`.
    - Si no hay conexión, muestra un aviso con un enlace a los ajustes.
    - El formulario «Traer candidatos» encola `dropi.catalog-sync` y permite elegir «Catálogo simulado (TEST)» o «Dropi», además de los filtros.
    - Los filtros van en la URL: clasificación, puntuación mínima, margen mínimo, categoría y estado.
    - Las columnas de la lista son: imagen, nombre, categoría, costo, precio sugerido, margen (o «desconocido»), stock (o «desconocido»), puntuación, clasificación, una insignia «Simulado» si es TEST y la fecha de sincronización.
    - Cada fila y la cabecera tienen la acción «Analizar con IA», que encola `dropi.scout-candidates`. Hay un estado vacío.
24. Pantalla `/productos/descubrir/[id]`, con el detalle:
    - Muestra los datos y las imágenes, el desglose de la puntuación por criterio (puntos, máximo y justificación), los riesgos y la lista de datos que faltan.
    - Muestra el margen con su fórmula y los supuestos usados, rotulados «Supuesto».
    - Ofrece las acciones «Analizar con IA», «Descartar» e «Importar como producto». Importar pide confirmación y el precio si es desconocido, y después redirige a `/productos/<id>`.
    - Si el candidato ya se importó, enlaza al producto.
25. Pantalla `/productos/descubrir/ajustes`:
    - **Conexión con Dropi** (requiere `settings:manage`): un campo de token de tipo `password`, con `autoComplete="off"` y sin valor inicial, el selector de cabecera y los botones «Probar conexión» y «Desconectar». Muestra «Conectado · ····1234» o «Sin conectar».
    - **Supuestos de margen:** envío, tasa de devolución (%) y costo por devolución, con un texto que deja claro que son supuestos de la organización y no datos de Dropi.
    - Si falta `APP_ENCRYPTION_KEY`, muestra «Falta configurar la clave de cifrado del servidor» y desactiva la conexión.
    - Desde el 2026-11-08, incluye la sección «Importación automática» (§10.4).
26. Las Server Actions de `src/app/(app)/productos/descubrir/actions.ts` siguen el patrón `requireTenant()` → `runAction` → `formToObject` → `revalidatePath` y nunca usan Prisma.
27. Todos los textos están en español y la interfaz se adapta a 390 px.

### 5.10 Pruebas

28. Las pruebas nuevas son:
    - `tests/crypto.test.ts`: ida y vuelta, IV distinto en cada cifrado, error si se manipula el texto o la etiqueta, y error si falta la clave o tiene una longitud incorrecta.
    - `tests/catalog.test.ts`: servicio y conexión, con aislamiento entre organizaciones, permisos, idempotencia del upsert, import y discard, rechazo de un import iniciado por un agente o el sistema, y ausencia del token en la salida y en la auditoría.
    - `tests/catalog-scoring.test.ts`: margen determinista, casos desconocidos y clasificación.
    - El cliente Dropi se prueba con un `fetch` falso: modos de cabecera, User-Agent, reintentos limitados, timeout y validación Zod.
    - `tests/agents.test.ts`: `mock`, `normalize` y `check` de `product-scout`.
    - `tests/jobs.test.ts`: el payload y la ejecución de `dropi.catalog-sync` con el simulado, y `dropi.scout-candidates`.
    - Las pruebas del modo dueño único se listan en §10.6.

## 6. Reglas de negocio

- **RN-1. Honestidad de datos.** Cualquier valor que la fuente no traiga o que no se pueda calcular se muestra como «desconocido» en la interfaz, se guarda como null y se añade a «datos que faltan». Nunca se sustituye por 0, por una media ni por una estimación del modelo.
- **RN-2. Margen determinista.** El margen, su ratio, el costo esperado de devolución, los puntos de margen, stock y demanda, el total y la clasificación se calculan en código con `Decimal`. Si el modelo devuelve estos valores, se ignoran (`normalize`).
- **RN-3. Supuestos explícitos.** Los supuestos de envío, de tasa de devolución y de costo por devolución son configurables por organización y no tienen valor por defecto. En la interfaz se rotulan «Supuesto», y cada análisis guarda una copia de los supuestos que usó.
- **RN-4. Sin acciones de riesgo por agentes (actualizada el 2026-11-08).** `product-scout` solo produce borradores de puntuación (riesgo 1). Ningún agente importa, publica, crea pedidos ni gasta. Importar queda auditado con riesgo 2 y tiene dos vías:
  - **Manual:** la hace una persona (`actorType USER`) desde la interfaz con `importCandidate`.
  - **Automática:** solo la hace la tarea `dropi.scout-candidates` (`actorType SYSTEM`, nunca `AGENT`), solo en modo dueño único y solo con las reglas de §10.3 (RN-10 a RN-14).
- **RN-5. Solo lectura en Dropi.** La aplicación nunca hace peticiones de escritura a Dropi (pedidos, pagos, cambios). Tampoco hay scraping, ni conexión con usuario y contraseña.
- **RN-6. Secreto protegido.** El token solo existe en claro en memoria durante una petición. No aparece en la interfaz (salvo sus últimos 4 caracteres), ni en logs, auditoría, `lastError`, resultados de tareas o respuestas de Server Actions.
- **RN-7. Separación de orígenes.** Los candidatos del simulado son TEST y los de Dropi, REAL. La lista muestra la insignia «Simulado» en los TEST, y un producto importado desde TEST queda identificado (S-8).
- **RN-8. Demanda sin fuente.** Sin una fuente verificable, la demanda es «desconocido» y aporta 0 puntos.
- **RN-9. Multi-tenant.** Cada consulta filtra por `ctx.organizationId`, valida con `parseInput` y comprueba con `assertCan`, y cada escritura se audita en la misma transacción.
- **RN-10 a RN-14.** Reglas del modo dueño único: ver §10.3.

## 7. Fuera de alcance

- Crear pedidos en Dropi, hacer pagos o escribir en Dropi de cualquier otra forma.
- Sincronizar el stock o el precio de los productos ya importados.
- Integraciones de anuncios (incluida la Ad Library de Meta), fuentes externas de demanda o tendencias, compras y cualquier gasto.
- Variantes de Dropi (tallas o colores) como `ProductVariant`: se importa el producto base y las variantes quedan en `raw`.
- Marcar Dropi como implementado en el catálogo de `/admin/integraciones`.
- Rotar `APP_ENCRYPTION_KEY` (solo se deja el prefijo de versión).
- Añadir `dataOrigin` a `Product`, porque no sería un cambio aditivo sobre un modelo existente y requeriría autorización.
- El modo dueño único para el resto de la app (aprobaciones de ofertas, publicaciones y demás): irá en una fase aparte. Aquí solo se aplica a Dropi y a su encadenado con «Crear embudo con IA».

**Siguientes iteraciones:** campos de filtro de la sincronización en el formulario de programación de `/tareas`; aviso de que el costo del proveedor cambió en los productos importados; fuentes de demanda con cita; importación de variantes.

## 8. Criterios de aceptación

Cada criterio se verifica con un sí o un no.

- **CA-1.** La migración nueva solo contiene `CREATE TYPE`, `CREATE TABLE`, `CREATE INDEX` y claves foráneas de tablas nuevas, sin `ALTER` ni `DROP` sobre tablas o columnas existentes. (Si la migración de esta funcionalidad ya se hubiera aplicado antes de añadir los campos de §10.2, se admite una segunda migración con `ALTER TABLE "ProductScoutSettings" ADD COLUMN … DEFAULT …`, porque esa tabla es nueva de esta funcionalidad; ver CA-35.)
- **CA-2.** `encryptSecret` y `decryptSecret` recuperan el texto original. Dos cifrados del mismo texto dan resultados distintos. Si se altera un byte del texto cifrado o de la etiqueta, `decryptSecret` lanza un error. Si `APP_ENCRYPTION_KEY` falta o no mide 32 bytes, lanza el error «Falta configurar APP_ENCRYPTION_KEY» (o uno equivalente) y no cifra.
- **CA-3.** Tras `connectDropi`, la columna `encryptedToken` no contiene el token en claro y `getConnectionStatus` solo devuelve `tokenLast4`, nunca el token. La auditoría `catalog.connect` no contiene el token.
- **CA-4.** `connectDropi`, `testDropiConnection` y `disconnectDropi` lanzan `ForbiddenError` para un MEMBER, un VIEWER o un contexto AGENT o SYSTEM.
- **CA-5.** `disconnectDropi` elimina la fila de conexión y crea la auditoría `catalog.disconnect`.
- **CA-6.** El cliente Dropi, probado con un `fetch` falso:
  - envía la cabecera `dropi-integration-key` o `Authorization: Bearer` según `authHeader`, junto con un `User-Agent` propio;
  - solo usa el método GET, o el de lectura documentado en el archivo;
  - reintenta como máximo 2 veces ante 5xx o 429, y no reintenta ante 401, 403 o 400;
  - aborta al llegar al timeout.
- **CA-7.** El cliente rechaza una `DROPI_API_BASE_URL` que no sea https o cuyo host no termine en `dropi.co`.
- **CA-8.** Solo `dropi-client.ts` contiene las rutas y los nombres de campo de Dropi. Una búsqueda de la ruta del endpoint en `src/` solo encuentra ese archivo.
- **CA-9.** `.local/dropi-sondeo.mts` existe, no importa `@/server/db` ni Prisma, no escribe archivos y redacta los campos sensibles. Sin `DROPI_INTEGRATION_KEY`, termina con el mensaje «no definida» sin hacer ninguna petición.
- **CA-10.** `dropi.catalog-sync` está en `JOB_TYPES` con payload Zod, permiso `data:write` y `schedulable: true`. Un payload con `maxItems: 500` o con `minPrice > maxPrice` es rechazado.
- **CA-11.** Si `dropi.catalog-sync` se ejecuta dos veces seguidas con `source: "simulado"`, la segunda crea 0 candidatos y actualiza los existentes. Todos los candidatos son TEST y tienen `syncedAt`.
- **CA-12.** Una sincronización posterior no cambia el `status`, el `verdict`, el `score` ni el `importedProductId` de un candidato DISCARDED o IMPORTED.
- **CA-13.** Si `dropi.catalog-sync` se ejecuta con `source: "dropi"` sin conexión, falla con un mensaje en español que indica que hay que conectar Dropi, y no crea candidatos.
- **CA-14.** Las imágenes que no son https no se guardan en `imageUrls`. El dinero se guarda en columnas `Decimal`.
- **CA-15.** `candidateMargin` devuelve exactamente `precio − costo − envío − tasa/100 × costoPorDevolución` con `Decimal`, en un caso de prueba con valores fijos.
- **CA-16.** Si falta cualquier supuesto, el precio o el costo, `unitMargin` es null, los puntos de margen son 0 y el dato aparece en `missing`.
- **CA-17.** La clasificación es determinista:
  - Un margen negativo da DESCARTAR, aunque el modelo puntúe alto.
  - Un total ≥ 70 con margen positivo conocido da GANADOR.
  - Un total ≥ 70 con margen desconocido da PROMETEDOR.
  - Un riesgo `PROHIBIDO_ANUNCIOS` de severidad ALTA da DESCARTAR.
- **CA-18.** `product-scout` está registrado en `AGENTS` y en `AgentKey`. Su `mock` devuelve una salida válida según su `outputSchema`, y un riesgo `SALUD_INVIMA` para el ítem simulado con afirmación de salud.
- **CA-19.** `normalize` reemplaza con los valores del código el margen, el total y la clasificación que proponga el modelo, y recorta los puntos fuera de rango.
- **CA-20.** `check` devuelve al menos un problema si el resumen afirma ventas o tendencias (por ejemplo «se vendieron 5.000 unidades» o «es viral») que no están en la entrada.
- **CA-21.** Con `demand` sin fuente, el desglose muestra demanda «desconocido» con 0 de 10 puntos.
- **CA-22.** `dropi.scout-candidates` está en `JOB_TYPES` con permiso `ai:run`. Con el proveedor simulado, deja los candidatos en `ANALYZED` con `score`, `verdict`, `scoreBreakdown`, `assumptionsSnapshot` y `lastAgentRunId`. Si un candidato falla, los demás se procesan igualmente.
- **CA-23.** `importCandidate` crea un `Product` con `status DRAFT`, `type PHYSICAL`, `sourcing DROPSHIPPING` y el proveedor «Dropi». Vincula `importedProductId`, pone el candidato en `IMPORTED` y genera las auditorías `candidate.import` y `product.create` en la misma transacción.
- **CA-24.** `importCandidate` con un contexto de `actorType` AGENT o SYSTEM lanza `ForbiddenError` y no crea ningún producto. (Sigue vigente: la importación automática usa otra función, con sus propias reglas; ver CA-46.)
- **CA-25.** Al importar un candidato TEST, el nombre del producto termina en « (simulado)» y la auditoría lleva `dataOrigin: "TEST"`. Importar dos veces el mismo candidato falla la segunda vez.
- **CA-26.** Si el precio sugerido es desconocido y no se indica `price`, `importCandidate` devuelve un error de validación en el campo `price`.
- **CA-27.** Una organización B no puede listar, ver, analizar, descartar ni importar candidatos de la organización A, ni ver su conexión: obtiene un error de no encontrado o de permiso.
- **CA-28.** Un VIEWER puede ver `/productos/descubrir` pero no ve las acciones de escritura, y las acciones del servidor rechazan sus intentos.
- **CA-29.** `/productos/descubrir`:
  - se abre desde un enlace en `/productos`;
  - lista candidatos con la insignia «Simulado» en los TEST;
  - muestra «desconocido» donde falta el margen o el stock;
  - aplica los filtros de clasificación, puntuación, margen y categoría, que se reflejan en la URL.
- **CA-30.** El detalle del candidato muestra los 6 criterios con puntos y máximo, los riesgos, los datos que faltan y los supuestos rotulados «Supuesto».
- **CA-31.** Los ajustes muestran «Conectado · ····XXXX» o «Sin conectar». El campo del token no se rellena con ningún valor, y el HTML de la página no contiene el token.
- **CA-32.** `dropi.catalog-sync` aparece en la lista de tareas programables de `/tareas` y se puede programar «Cada semana».
- **CA-33.** `npm run typecheck`, `npx eslint src tests scripts prisma`, `npx vitest run` y `npm run build` terminan sin errores, y no se ha eliminado ni desactivado ninguna prueba.
- **CA-34.** Ninguna prueba ni ningún código de `src/` hace peticiones de red reales a Dropi.

Los criterios CA-35 a CA-52 del modo dueño único están en §10.7.

## 9. Riesgos y restricciones

- **Contrato de Dropi sin verificar.** Las rutas, la cabecera y los campos pueden no coincidir. Para mitigarlo, todo está aislado en un archivo, el modo de cabecera es configurable, el sondeo se ejecuta antes de usar datos REAL y la validación Zod descarta los ítems inválidos (se cuentan en `skippedInvalid`). Si el sondeo muestra que el catálogo requiere POST, se documenta en el archivo y sigue siendo una operación de lectura.
- **Términos de uso de Dropi.** Solo se usa la API oficial con el token de la tienda. No hay scraping.
- **Seguridad del secreto.** Si `APP_ENCRYPTION_KEY` se pierde, los tokens no se pueden descifrar y hay que volver a conectar; así debe indicarse en la interfaz. La clave no se lee ni se imprime, y solo se comprueba que exista y tenga la longitud correcta. El modelo `Integration` dice que los secretos van en variables de entorno; esta funcionalidad introduce de forma deliberada secretos cifrados por organización en un modelo nuevo, y debe documentarse en `docs/SECURITY_MODEL.md` si ese archivo existe.
- **SSRF.** La URL base nunca procede del usuario (S-2).
- **Datos personales.** `raw` se sanea antes de guardarse (sin datos de contacto del proveedor ni del usuario de Dropi), y el sondeo redacta esos campos.
- **Datos REAL, TEST y DEMO.** Los candidatos TEST no deben contarse en los paneles REAL. `Product` no tiene `dataOrigin`, de ahí la regla S-8, y cualquier cambio en esto exige autorización.
- **Costo de IA.** Analizar 20 candidatos son 20 ejecuciones. Se respetan los límites existentes (`aiMaxCostPerRunUsd`, el presupuesto mensual y `aiRunsPerUserPerHour`), y la tarea se detiene si el ejecutor lo rechaza por presupuesto.
- **Rendimiento.** La lista se pagina o se limita (por ejemplo, a 100 filas). La sincronización hace upserts por lotes dentro del timeout de la tarea, y `maxItems` está acotado a 200.
- **Márgenes engañosos.** La fórmula es una simplificación (S-4). La interfaz debe decir «estimación con supuestos», y el margen nunca se presenta como resultado.
- **Permisos de la tarea (actualizado el 2026-11-08).** Las tareas se ejecutan con `actorType SYSTEM` y el rol de quien las encoló. `importCandidate` sigue exigiendo USER. La única vía por la que una tarea importa es la importación automática de §10.3, que solo actúa en modo dueño único, con los ajustes activados por una persona y con las exclusiones de RN-12.
- **Migración.** Debe ser solo aditiva (CA-1). Cualquier otra cosa requiere autorización antes de aplicarse.

## 10. Cambio de requisitos: modo dueño único (2026-11-08)

### 10.1 Motivo y alcance

El usuario opera la app en solitario y no quiere aprobar a mano mientras sea el único miembro de su organización. El modo dueño único para toda la app irá en una fase aparte; este cambio solo afecta a Dropi:

1. cuatro ajustes nuevos en `ProductScoutSettings`;
2. la importación automática de candidatos GANADOR al terminar `dropi.scout-candidates`;
3. el lanzamiento opcional de «Crear embudo con IA» (sales-page-flow) sobre los productos importados automáticamente;
4. la sección de ajustes correspondiente.

**Supuestos del cambio**

- **S-10. Miembro activo.** `Membership` no tiene campo de estado: cada fila de `Membership` de la organización es un miembro activo. Las invitaciones pendientes no son miembros y no cuentan. «Modo dueño único» significa que la organización tiene **exactamente 1** fila en `Membership` **y** que ese miembro es quien encoló la tarea (`ctx.userId`).
- **S-11. Riesgo alto.** Para no importar nada dudoso, se excluye un candidato si tiene **cualquier** riesgo de severidad ALTA, o un riesgo `SALUD_INVIMA`, `MARCA_REPLICA` o `PROHIBIDO_ANUNCIOS` de **cualquier** severidad. Es la lectura más prudente de «riesgos de nivel alto (salud/INVIMA, réplica de marca, prohibido en anuncios)».
- **S-12. Análisis simulado.** Si el análisis de un candidato REAL se hizo con el proveedor de IA simulado (sin clave de IA), no se auto-importa: la heurística por palabras clave no basta para crear un producto real sin revisión. Los candidatos TEST sí se pueden auto-importar con un análisis simulado (siguen la regla S-8).
- **S-13. Solo lo analizado en la ejecución.** La importación automática solo considera los candidatos que esa misma ejecución de `dropi.scout-candidates` ha dejado en ANALYZED. No recorre candidatos analizados antes.
- **S-14. Valor por defecto efectivo.** Mientras la organización no tenga fila en `ProductScoutSettings`, los ajustes efectivos son los que se crearían en ese momento (`autoImportWinners` = 1 miembro). La fila se crea la primera vez que se guardan los ajustes, con la misma regla.
- **S-15. Costo de IA del encadenado.** Lanzar «Crear embudo con IA» consume ejecuciones de IA dentro de los límites existentes (presupuesto mensual, costo por ejecución y ejecuciones por hora). No hay gasto en anuncios, compras ni envíos.

### 10.2 Datos (aditivo)

`ProductScoutSettings` añade:

| Campo | Tipo | Defecto | Rango |
|---|---|---|---|
| `autoImportWinners` | `Boolean` | `true` si la organización tiene exactamente 1 miembro al crearse los ajustes; `false` en caso contrario (lo fija el servicio; la columna tiene `DEFAULT false`) | — |
| `autoLaunchFunnel` | `Boolean` | `false` | — |
| `minScoreForAutoImport` | `Int` | `70` | 0–100 |
| `maxAutoImportsPerRun` | `Int` | `5` | 1–20 |

No se modifica ninguna tabla existente. La migración sigue siendo solo aditiva (CA-1 y CA-35).

### 10.3 Reglas de negocio nuevas

- **RN-10. Vías de importación.** Manual = persona (`importCandidate`, `actorType USER`, sin cambios). Automática = solo la tarea `dropi.scout-candidates` (`actorType SYSTEM`; un contexto AGENT se rechaza), solo en modo dueño único y solo con las reglas RN-11 a RN-14. Ningún agente importa: el agente puntúa y el código decide con reglas deterministas.
- **RN-11. Comprobación en cada ejecución.** En cada ejecución, y otra vez dentro de la transacción de cada importación, se comprueba que hay exactamente 1 miembro y que es quien encoló la tarea (S-10). Si no se cumple, no se importa nada, el resultado de la tarea lleva el aviso «Importación automática en pausa: la organización tiene N miembros» y se audita `catalog.auto_import.blocked` (riesgo 1).
- **RN-12. Elegibilidad.** Un candidato solo se importa automáticamente si se cumplen todas estas condiciones:
  - `autoImportWinners` está activo;
  - lo analizó esta ejecución y está en ANALYZED (S-13);
  - su clasificación es GANADOR y su puntuación es ≥ `minScoreForAutoImport`;
  - el margen, recalculado con los supuestos vigentes, es conocido y positivo (nunca margen «desconocido»), y el precio sugerido es conocido;
  - no tiene riesgos altos (S-11) y sus riesgos se pueden leer del desglose guardado (si no, se excluye);
  - no se analizó con el proveedor simulado si es REAL (S-12).
- **RN-13. Tope y orden.** Se importan como máximo `maxAutoImportsPerRun` candidatos por ejecución, de mayor a menor puntuación (empates: `syncedAt` más reciente y después `id`).
- **RN-14. Mismo resultado que la manual.** La importación automática usa el mismo servicio interno que la manual: crea el `Product` en DRAFT, con las mismas reglas S-8 y S-9, y marca el candidato IMPORTED. Se audita `candidate.import` con riesgo 2, actor SYSTEM (`actorUserId` = el dueño que encoló la tarea) y `metadata.autoImport = true`, `metadata.rule = "sole-owner:v1"`, `minScore`, `score` y `verdict`.
- **RN-15. Encadenado con el embudo.** Si `autoLaunchFunnel` está activo, tras importar se lanza «Crear embudo con IA» por cada producto importado, con `autoApproveOffer: true` (la oferta se aprueba por adelantado, como cuando lo lanza una persona que puede aprobar). Antes de aprobar la oferta, el flujo vuelve a comprobar el modo dueño único; si ya no se cumple, espera la aprobación de una persona. Todo queda en DRAFT: no se publica, no se envía nada y no se gasta dinero (S-15).
- **RN-16. Quién cambia los ajustes.** Los cuatro campos solo los cambia una persona (`actorType USER`) con `settings:manage`, y el cambio se audita con los valores antes y después.

### 10.4 Interfaz

En `/productos/descubrir/ajustes`, la nueva sección «Importación automática» (requiere `settings:manage`) muestra:

- «Importar automáticamente los ganadores» (`autoImportWinners`);
- «Lanzar “Crear embudo con IA” tras importar» (`autoLaunchFunnel`), con el texto «Todo queda en borrador: no se publica ni se envía nada»;
- «Puntuación mínima» (`minScoreForAutoImport`, 0–100);
- «Máximo por ejecución» (`maxAutoImportsPerRun`, 1–20);
- un texto que explica qué se excluye siempre (margen desconocido, riesgos altos y análisis simulados de candidatos reales);
- si la organización tiene más de un miembro, un `Notice` de aviso: «Tu organización tiene N miembros. La importación automática solo funciona con un único miembro y está en pausa; importa los candidatos a mano.»

El resultado de la tarea (`/tareas`) indica cuántos candidatos se importaron automáticamente, cuántos se excluyeron y por qué, cuántos flujos se lanzaron y, si procede, el aviso de pausa.

### 10.5 Fuera de alcance del cambio

- El modo dueño único en el resto de la app.
- La importación automática desde `dropi.catalog-sync` (solo se hace tras puntuar).
- Publicar páginas, enviar mensajes o gastar dinero, también en modo dueño único.

### 10.6 Pruebas

Se añaden casos en `tests/catalog.test.ts`, `tests/jobs.test.ts`, `tests/catalog-scoring.test.ts` (elegibilidad, función pura) y en las pruebas del flujo de página de venta, que cubren: importa con 1 miembro; no importa con 2; respeta el umbral y el tope; excluye margen desconocido y riesgo alto; audita con `autoImport`; y encadena el flujo solo con `autoLaunchFunnel`.

### 10.7 Criterios de aceptación nuevos

- **CA-35.** `ProductScoutSettings` tiene `autoImportWinners` y `autoLaunchFunnel` (Boolean, columna con `DEFAULT false`), `minScoreForAutoImport` (Int, `DEFAULT 70`) y `maxAutoImportsPerRun` (Int, `DEFAULT 5`). El SQL de la migración no contiene `ALTER` ni `DROP` sobre ninguna tabla anterior a esta funcionalidad.
- **CA-36.** Al guardar los ajustes por primera vez en una organización con 1 miembro, `autoImportWinners` queda en true; con 2 miembros, en false. Sin fila, `getScoutSettings` devuelve esos mismos valores efectivos y los demás valores por defecto (false, 70, 5).
- **CA-37.** `updateScoutSettings` rechaza con un error de validación en el campo `minScoreForAutoImport` un valor fuera de 0–100, y en `maxAutoImportsPerRun` uno fuera de 1–20.
- **CA-38.** Cambiar los cuatro campos exige `settings:manage` y `actorType USER`: un MEMBER, un VIEWER o un contexto SYSTEM o AGENT reciben `ForbiddenError`. La auditoría `catalog.settings.update` registra los valores antes y después.
- **CA-39.** Con 1 miembro y `autoImportWinners` activo, `dropi.scout-candidates` con el catálogo simulado importa los candidatos GANADOR con puntuación ≥ mínimo como `Product` DRAFT (con el sufijo « (simulado)»), deja los candidatos en IMPORTED con `importedProductId`, y el resultado de la tarea cuenta los importados.
- **CA-40.** Con 2 miembros, la misma ejecución analiza los candidatos pero no importa ninguno: no se crea ningún `Product`, el resultado lleva el aviso de pausa con el número de miembros y existe la auditoría `catalog.auto_import.blocked`.
- **CA-41.** Un candidato GANADOR con puntuación menor que `minScoreForAutoImport` no se importa y figura como excluido por umbral.
- **CA-42.** Con más candidatos elegibles que `maxAutoImportsPerRun`, se importan exactamente `maxAutoImportsPerRun`, los de mayor puntuación.
- **CA-43.** Un candidato cuyo margen, recalculado con los supuestos vigentes, es desconocido no se importa automáticamente, aunque su clasificación guardada sea GANADOR.
- **CA-44.** Un candidato con un riesgo de severidad ALTA, o con un riesgo `SALUD_INVIMA`, `MARCA_REPLICA` o `PROHIBIDO_ANUNCIOS` de cualquier severidad, no se importa automáticamente. Tampoco uno cuyos riesgos no se puedan leer del desglose.
- **CA-45.** Un candidato REAL analizado con el proveedor de IA simulado no se importa automáticamente.
- **CA-46.** La auditoría `candidate.import` de una importación automática tiene `actorType SYSTEM`, `actorUserId` del dueño y `metadata` con `autoImport: true`, `rule: "sole-owner:v1"`, `minScore`, `score` y `verdict`. `importCandidate` sigue rechazando SYSTEM y AGENT (CA-24), y la función de importación automática rechaza un contexto USER o AGENT.
- **CA-47.** Con `autoImportWinners` desactivado no se importa nada y el comportamiento de la tarea es el anterior al cambio.
- **CA-48.** Si un segundo miembro se une entre la comprobación inicial y la importación de un candidato, la comprobación dentro de la transacción lo detecta, ese candidato no se importa y la ejecución se detiene con el aviso de pausa.
- **CA-49.** Con `autoLaunchFunnel` activo, se crea un `SalesPageFlow` por producto importado automáticamente, y su auditoría `sales_page_flow.start` lleva `autoApproveOffer: true`, `autoLaunch: true` y `rule: "sole-owner:v1"`. Con `autoLaunchFunnel` desactivado, no se crea ninguno.
- **CA-50.** `startSalesPageFlow` llamado sin la opción nueva se comporta igual que antes: las pruebas existentes del flujo pasan sin cambios y un contexto SYSTEM sigue sin aprobar por adelantado.
- **CA-51.** En un flujo lanzado automáticamente, si al llegar al paso de aprobación la organización ya tiene 2 miembros, el flujo queda en espera de aprobación y no aprueba la oferta. Al terminar el flujo con el proveedor simulado, ninguna página queda publicada, no hay auditorías de publicación ni de envío y el producto sigue en DRAFT.
- **CA-52.** La pantalla de ajustes muestra los cuatro campos con sus valores actuales y, si la organización tiene más de un miembro, el aviso de pausa con el número de miembros. Un VIEWER o un MEMBER ve los valores pero no puede guardarlos.
