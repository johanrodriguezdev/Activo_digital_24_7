# Implementación: Dropi, descubrir e importar productos ganadores

Fecha: 2026-11-08 · Paso 4 (implementación) · Entrada: `01-especificacion.md` (CA-1 a CA-52, §10), `02-arquitectura.md` (§6 y §8.8) y `03-diseno-ux.md`.

## 0. Bloqueos y decisiones que requieren a una persona

| Punto | Estado | Qué falta |
|---|---|---|
| **Migración en la BD de desarrollo (5433)** | **No aplicada.** El SQL está generado y revisado (`prisma/migrations/20261108120000_catalog_candidates/migration.sql`). Mis reglas de trabajo exigen autorización humana antes de aplicar migraciones, y una instrucción de otro agente no cuenta como autorización. | Una persona debe ejecutar `npm run db:migrate` (usa el clúster del puerto 5433). Hasta entonces, `/productos/descubrir` falla en desarrollo porque las tablas no existen. La BD de pruebas sí la aplica (la recrea `tests/global-setup.ts` con `prisma migrate deploy`). |
| **`npm run build`** | **No ejecutado.** Mis reglas lo prohíben porque bloquearía el servidor de desarrollo (que está en marcha en el puerto 3000). | Ejecutarlo con el servidor de desarrollo detenido. CA-33 queda pendiente solo en esa parte. |
| **Capturas** | **No tomadas.** `.local/capturas/capturar.mjs` no existe (ya lo señaló UX) y, sin la migración, las pantallas nuevas no cargan. | Revisar a 390, 768 y 1440 px tras migrar. |
| **`APP_ENCRYPTION_KEY`** | No se ha leído ni tocado `.env`. Sin la clave, la app no se rompe: los ajustes muestran «Falta configurar la clave de cifrado del servidor» y desactivan la conexión. | El usuario la genera y la añade él mismo a `.env`: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` → `APP_ENCRYPTION_KEY="<salida>"`, y reinicia el servidor. Si la pierde o la cambia, debe volver a conectar Dropi. |
| **`DROPI_API_BASE_URL`** | Sin valor por defecto (la URL no está verificada). | Definirla en `.env` (https, host `dropi.co` o `*.dropi.co`) y ejecutar el sondeo antes de usar datos REAL. |

### Comprobación de drift y SQL (CA-1, CA-35)

- Antes de editar el esquema: `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` → «This is an empty migration» (sin drift). `prisma migrate status` → «Database schema is up to date!» (4 migraciones).
- No usé `migrate dev --create-only` porque conecta y puede proponer un reset; generé el SQL con el mismo `migrate diff` de solo lectura (BD → esquema nuevo), que es equivalente y no escribe nada.
- El SQL contiene solo: 3 `CREATE TYPE`, 3 `CREATE TABLE`, 6 `CREATE [UNIQUE] INDEX` y 4 `ALTER TABLE "CatalogConnection" | "ProductScoutSettings" | "CatalogCandidate" ADD CONSTRAINT … FOREIGN KEY`. Ningún `ALTER` ni `DROP` sobre tablas existentes. Los 4 campos del modo dueño único van dentro del `CREATE TABLE "ProductScoutSettings"` con sus `DEFAULT`.
- `prisma format` realineó espacios en `Organization` y `Product` (solo blancos: `git diff -w` muestra 105 líneas añadidas y 0 cambiadas). Las relaciones inversas son virtuales y no generan SQL.

## 1. Archivos creados

| Archivo | Por qué |
|---|---|
| `prisma/migrations/20261108120000_catalog_candidates/migration.sql` | Migración aditiva (§0). |
| `src/server/crypto/secrets.ts` | `encryptSecret`, `decryptSecret`, `isEncryptionConfigured`, `EncryptionKeyMissingError`. AES-256-GCM, IV 12 B, etiqueta 16 B, AAD `airos:v1`, prefijo `v1:`. Clave hex de 64 caracteres o base64 de 32 bytes. Errores genéricos, nunca la clave. |
| `src/server/modules/catalog/provider.ts` | Interfaz `CatalogProvider`, `CatalogItem`, `CatalogFilters` y normalizadores puros (`httpsImageUrls`, `moneyOrNull`, `stockOrNull`). |
| `src/server/modules/catalog/redact.ts` | `sanitizeRaw` puro (claves personales fuera, profundidad 6, cadenas 500, 16 KB). Lo usan el cliente y el sondeo. |
| `src/server/modules/catalog/mock-provider.ts` | 8 ítems TEST deterministas: margen alto, margen negativo, stock 0, stock desconocido, salud, talla, frágil y sin precio sugerido (más una URL `http:` que se descarta). |
| `src/server/modules/catalog/dropi-client.ts` | **Único archivo con el contrato de Dropi**, con la cabecera «CONTRATO NO VERIFICADO». GET, `redirect: "error"`, User-Agent propio, timeout de 15 s por intento, 2 reintentos (red, 429, 5xx, con `Retry-After` < 10 s), cuerpo ≤ 5 MB, paginación hasta `maxItems` (≤ 20 páginas), Zod `loose` y mensajes de una lista cerrada. |
| `src/server/modules/catalog/credentials.ts` | `loadDropiCredentials` (descifra el token; solo lo usan `connection.ts` y `sync.ts`). |
| `src/server/modules/catalog/connection.ts` | `connectDropi`, `testDropiConnection`, `disconnectDropi` (exigen `settings:manage` y actor USER) y `getConnectionStatus` (con `select` sin `encryptedToken`). |
| `src/server/modules/catalog/settings.ts` | `getScoutSettings` (valores efectivos sin fila, S-14), `getScoutAssumptions` y `updateScoutSettings` (USER para los 4 campos del modo; auditoría antes y después). |
| `src/server/modules/catalog/scoring.ts` | Funciones puras con `Decimal`: `candidateMargin`, `marginPoints`, `stockPoints`, `riskPoints`, `computeScoutData`, `composeScore`, `verdictFor`, `verdictRule`, `autoImportEligibility`, `hasBlockingRisk` y `HIGH_RISK_KINDS`. |
| `src/server/modules/catalog/schemas.ts` | Cargas Zod de las tareas, token, ajustes (un formulario) y desglose guardado (`storedBreakdownSchema`). |
| `src/server/modules/catalog/sync.ts` | `syncCatalog`: red fuera de la transacción, upsert idempotente que nunca toca estado, clasificación, puntuación ni producto importado; audita `catalog.sync`. |
| `src/server/modules/catalog/service.ts` | `parseCandidateFilters`, `listCandidates`, `getCandidate` (con `importInfo`), `candidatesToScout`, `discardCandidate`, `importCandidateInTx`, `importCandidate`, `scoutCandidate` y `discoverJobsOverview`. |
| `src/server/modules/catalog/auto-import.ts` | `autoImportWinners`: solo SYSTEM, ajustes efectivos, modo dueño único comprobado al empezar y dentro de cada transacción, elegibilidad pura, orden y tope, auditorías `catalog.auto_import.run` y `.blocked`, encadenado con el flujo. |
| `src/server/modules/organizations/sole-owner.ts` | `getSoleOwnerStatus`, `SOLE_OWNER_RULE` y el texto del aviso de pausa. |
| `src/server/modules/agents/definitions/product-scout.ts` | Agente `product-scout` (`mock`, `normalize`, `check` y prompt). |
| `src/app/(app)/productos/descubrir/page.tsx` | Lista con avisos, franja de trabajo en curso, «Traer candidatos», pestañas, filtros en la URL, tabla, acciones por fila y estados vacíos. |
| `src/app/(app)/productos/descubrir/[id]/page.tsx` | Detalle: cifras, desglose, margen con fórmula y supuestos, riesgos, resumen, descripción, importar, datos que faltan, imágenes y datos del catálogo. |
| `src/app/(app)/productos/descubrir/ajustes/page.tsx` | Conexión, «Análisis e importación» (un solo formulario, D-6), vista de solo lectura para MEMBER y VIEWER, y «Programar». |
| `src/app/(app)/productos/descubrir/actions.ts` | Server Actions sin Prisma. `connectDropiAction` usa `runAction(null, …)`. |
| `src/app/(app)/productos/descubrir/import-form.tsx` | Confirmación de importación (hueco UX (a) y §8.9). |
| `src/app/(app)/productos/descubrir/parts.tsx` | Piezas de presentación (hueco UX (b)): `VerdictBadge`, `UnknownValue`, `MoneyValue`, `MarginValue`, `CandidateOriginBadge`, `SourceTag`, `AssumptionTag`, `ScoreMeter` y `ConnectionChip`. |
| `src/app/(app)/productos/descubrir/labels.ts` | Textos en español. |
| `.local/dropi-sondeo.mts` | Sondeo de solo lectura (ignorado por Git). |
| `tests/crypto.test.ts`, `tests/catalog-scoring.test.ts`, `tests/dropi-client.test.ts`, `tests/catalog.test.ts`, `tests/format.test.ts` | Pruebas nuevas. |

## 2. Archivos modificados

| Archivo | Cambio |
|---|---|
| `prisma/schema.prisma` | 3 enums, 3 modelos y relaciones inversas virtuales en `Organization` y `Product`. |
| `.env.example` | `APP_ENCRYPTION_KEY`, `DROPI_API_BASE_URL`, `DROPI_AUTH_HEADER` y `DROPI_INTEGRATION_KEY`, sin valores reales y con instrucciones. |
| `vitest.config.mts` | Clave de cifrado fija **solo de pruebas** en `test.env`: las pruebas no dependen de `.env`. |
| `src/lib/format.ts` | `formatMoney(null | undefined)` devuelve «desconocido» (`UNKNOWN_TEXT`), nunca «$ 0». He revisado sus 97 usos: todos los existentes ya comprobaban el null antes de llamar, así que ninguna pantalla cambia. |
| `src/components/form.tsx` | `ActionForm` acepta `id` (5 líneas): es lo imprescindible para el hueco UX (c). `ui.tsx` no se toca. |
| `src/server/permissions.ts` | `ACTION_RISK["catalog.import"] = 2`. |
| `src/server/modules/products/service.ts` | Se extrae `createProductInTx(ctx, tx, data, supplierDefaults?, extra?)`. `createProduct` la llama sin cambiar su comportamiento. |
| `src/server/modules/products/images.ts` | `addExternalImagesInTx` (≤ 10, https, auditada por imagen). |
| `src/server/modules/suppliers/service.ts` | 4.º parámetro opcional `createDefaults` (país al crear el proveedor). |
| `src/server/modules/agents/{types,registry}.ts` | Clave `product-scout`. |
| `src/server/modules/jobs/registry.ts` | `dropi.catalog-sync` y `dropi.scout-candidates`, este último con la importación automática al final. |
| `src/server/modules/jobs/results.ts` | Resultados legibles de las dos tareas, motivos de exclusión y aviso de pausa (`AUTO_IMPORT_SKIP_LABELS`). |
| `src/server/modules/sales-page-flow/service.ts` | `startSalesPageFlow(ctx, raw, opts?)` con `opts.autoLaunch` (solo SYSTEM, `approvals:decide` y dueño único). `runApprovalStep` vuelve a comprobar el modo cuando el paso tiene `autoApproveRule`. Sin `opts`, el comportamiento no cambia. |
| `src/server/modules/sales-page-flow/steps.ts` | `autoApproveRule` opcional en el esquema del paso y en `initialSteps`. |
| `src/app/(app)/productos/page.tsx` | `LinkButton` «Descubrir» antes de «Nuevo producto», visible con `data:read`. |
| `src/app/(app)/agentes/page.tsx` | Icono y grupo del nuevo agente. |
| `tests/ai.test.ts` | Añade la entrada de `product-scout` al mapa tipado `Record<keyof AGENTS, …>` (sin él no compila). No se quita ni se debilita nada. |
| `tests/agents.test.ts`, `tests/jobs.test.ts`, `tests/sales-page-flow.test.ts` | Casos nuevos añadidos al final; los existentes no cambian. |
| `docs/SECURITY_MODEL.md` (§5), `docs/ARCHITECTURE.md` (módulos, §5 y ADR-010), `docs/CHANGELOG.md` | Documentación. |

## 3. Huecos de UX resueltos

- **(a) `importInfo`**: `getCandidate` devuelve `importInfo: { at, auto, rule, minScore, score } | null`. Se lee de la última auditoría `candidate.import` del candidato (`metadata.autoImport`), así que no hace falta una columna nueva. El detalle pinta «Importado automáticamente» (azul) o «Importado como producto» (verde), y enlaza al flujo si `findActiveSalesPageFlow` encuentra uno.
- **(b) `parts.tsx`**: creado. No se toca `ui.tsx`, y de `form.tsx` solo cambia la prop `id` de `ActionForm`.
- **(c) Descartar desde la fila**: la tabla está dentro del formulario de lote («Analizar»). Cada fila tiene un `<button type="submit" form="descartar-{id}">` que envía **su propio** `ActionForm` (`discardCandidateAction.bind(null, id)`), pintado **fuera** de la tabla. No se anidan formularios. La confirmación modal la da `ActionForm`, porque el evento `submit` llega con ese botón como `submitter`.
- **`formatMoney(null)`**: devuelve «desconocido». Además, la interfaz nueva nunca llama a `formatMoney` con null: usa `MoneyValue`, `MarginValue` o `UnknownValue` (con icono y motivo).

## 4. Desviaciones del diseño y decisiones

1. **`import-form.tsx` es un componente de servidor** que usa `ActionForm` (cliente). No necesita estado propio, así que no lleva `"use client"`.
2. **Costo del proveedor desconocido al importar**: `Product.unitCost` no admite null, así que se guarda 0, igual que el envío en S-9. La tarjeta de importación lo avisa («Costo del proveedor desconocido: se guardará en 0. Revísalo en la ficha.»). La especificación no lo cubría.
3. **Proveedor de candidatos TEST**: se importan con el proveedor «Catálogo simulado» (como dice la arquitectura) y los REAL con «Dropi»; los dos con `country: "CO"`.
4. **Timeout de Dropi**: un timeout del intento **no** se reintenta. Solo se reintentan errores de red, 429 y 5xx, así que el peor caso es de 15 s por página y no de 45 s.
5. **Contrato provisional** (`DROPI_CONTRACT`): `GET /integrations/products` con `page`, `pageSize`, `keywords`, `category`, `price_from` y `price_to`, y lista en `objects`, `data`, `products` o `items`. Campos: `id`, `name`, `description`, `sale_price` (costo), `suggested_price`, `stock`, `categories[0].name`, `gallery[].url|urlS3`, `warehouse.name` o `user.store_name`. **Nada de esto está verificado**: hay que confirmarlo con el sondeo.
6. **`check` de `product-scout`**: además de la regla de la arquitectura (ignorar coincidencias que ya estaban en la entrada), no marca las frases precedidas de negación o atribución («sin datos de tendencia», «el proveedor promete que cura», «se trata de»), ni las cifras de unidades que son un valor numérico de la entrada (p. ej. el stock, `"stock":120`). Así se evitan rechazos por frases honestas.
7. **`jobId`** no está en `JobRunContext`, así que las auditorías automáticas guardan `jobId: null`. La trazabilidad queda en `correlationId`, que es el de la tarea.
8. **Pausa a mitad de ejecución (CA-48)**: si entra un segundo miembro, se detiene el bucle y no se encadena ningún flujo, aunque ya se hubieran importado candidatos antes.
9. **`loading.tsx`**: no se añade (es opcional en el diseño §6.7). La franja «Trabajo en curso» cubre el estado asíncrono.
10. **Ajustes, «Conectar» sin clave de cifrado**: se pinta un `<button disabled>` en lugar de `SubmitButton`, que no admite `disabled`.
11. **Ajustes, formulario único (D-6)**: los 4 campos del modo dueño único son opcionales en el esquema. Si no llegan, no cambian; `CheckboxField` siempre envía `false`/`true`. Los supuestos vacíos se guardan como null.

## 5. Cobertura de los criterios de aceptación

| CA | Cómo se cubre | Prueba |
|---|---|---|
| 1, 35 | SQL revisado (§0) | revisión manual del SQL |
| 2 | `secrets.ts` | `crypto.test.ts` (4 casos: hex y base64, IV distinto, manipulación de texto, etiqueta, versión y clave, y clave ausente, de 31 o 33 bytes o no válida) |
| 3, 4, 5 | `connection.ts` | `catalog.test.ts` › conexión |
| 6, 7 | `dropi-client.ts` | `dropi-client.test.ts` (cabeceras, UA, GET, reintentos 503/429/red, sin reintento ante 400/401/403, timeout, Zod, https, `sanitizeRaw` y URL base) |
| 8 | Contrato solo en `dropi-client.ts` | `grep -rn "integrations/products" src` → solo `dropi-client.ts` (comprobado) |
| 9 | `.local/dropi-sondeo.mts` | Ejecutado sin la clave: imprime «DROPI_INTEGRATION_KEY no definida» y sale con código 1 sin hacer peticiones. No importa la BD ni escribe archivos (comprobado con `grep`) |
| 10, 32 | registro | `jobs.test.ts` › tareas de Descubrir (incluye una programación semanal de 10080 min) |
| 11, 12, 13, 14 | `sync.ts` | `catalog.test.ts` › sincronización y `jobs.test.ts` |
| 15, 16, 17, 21 | `scoring.ts` | `catalog-scoring.test.ts` |
| 18, 19, 20 | `product-scout.ts` | `agents.test.ts` › buscador de productos y `ai.test.ts` (mock válido y sin infracciones) |
| 22 | `scoutCandidate` y la tarea | `catalog.test.ts` (CA-22) y `jobs.test.ts` (id inexistente más uno válido → `{analyzed: 1, failed: 1}`) |
| 23 a 26 | `importCandidate` e `importCandidateInTx` | `catalog.test.ts` (DRAFT, PHYSICAL, DROPSHIPPING, proveedor, sufijo, doble importación, `price` y REAL con «Dropi») |
| 27, 28 | `organizationId` y `assertCan` en cada servicio; la interfaz oculta las acciones según `can()` | `catalog.test.ts` (aislamiento y VIEWER). La parte visual del VIEWER no se ha verificado (sin capturas) |
| 29, 30, 31 | Pantallas | Sin verificación visual (§0). El token no se rellena (`TextField` sin `defaultValue`, y `runAction(null)` no devuelve valores) |
| 33 | — | typecheck, eslint y vitest en verde (§6). `npm run build` **no ejecutado** (§0) |
| 34 | `fetch` inyectado | Ninguna prueba llama a la red |
| 36, 37, 38 | `settings.ts` | `catalog.test.ts` › ajustes |
| 39 a 48 | `auto-import.ts` | `catalog.test.ts` › importación automática (7 casos) y `jobs.test.ts` de punta a punta |
| 49, 50, 51 | `sales-page-flow` | `sales-page-flow.test.ts` › lanzamiento automático (3 casos). Las 32 pruebas anteriores del flujo pasan sin cambios |
| 52 | Ajustes (formulario o solo lectura más aviso de miembros) | Sin verificación visual |

## 6. Resultado real de las comprobaciones (2026-11-08)

```
npm run typecheck            → next typegen ✓ y tsc --noEmit sin errores
npx eslint src tests scripts prisma → sin salida (0 errores, 0 avisos)
npx vitest run               → Test Files 39 passed (39) · Tests 380 passed (380) · 57,18 s
npm run build                → NO EJECUTADO (prohibido en mi rol: bloquea el servidor de desarrollo)
```

- Avisos que ya existían en la salida de vitest: `DeprecationWarning` de `pg` («client.query() when the client is already executing a query»), documentado en `ARCHITECTURE.md` §8.
- Primera ejecución parcial de las pruebas nuevas: 5 archivos y 41 pruebas (cripto, scoring, cliente Dropi, formato y `ai`). `catalog.test.ts`: 26 pruebas. `jobs.test.ts`: 17. `agents.test.ts`: 25. `sales-page-flow.test.ts`: 35.

## 7. Qué debe revisar QA con más cuidado

1. **Tras autorizar y aplicar la migración**, recorrer la ruta completa: `/productos`, después «Descubrir», «Probar con el catálogo simulado», `npm run worker -- --once`, «Analizar nuevos con IA», el worker otra vez, el detalle e «Importar». Debe redirigir a la ficha del producto « (simulado)».
2. **Descartar desde la fila** (`<button form=…>` fuera del formulario de lote): la confirmación roja, que el resto de casillas no se envíen y dónde aparece el mensaje de error (bajo la tabla).
3. **Ajustes**: sin `APP_ENCRYPTION_KEY`, el aviso y los controles desactivados. Con la clave, conectar con un token TEST inventado, comprobar que el HTML no contiene el token (CA-31), que tras un error el campo vuelve vacío y probar «Probar conexión» sin `DROPI_API_BASE_URL` (el mensaje debe decir que falta configurarla).
4. **Modo dueño único**: con 1 miembro, activar las dos casillas y analizar; con 2, el aviso de pausa en la lista, en los ajustes y en el resultado de `/tareas`.
5. **Responsive a 390 px**: la tabla sin desplazamiento horizontal, los botones de icono de 40 px y la cabecera del detalle con los botones a todo el ancho.
6. **`formatMoney`**: confirmar que ninguna pantalla existente mostraba a propósito «$ 0» para un null (según la revisión de los 97 usos, no).
7. **Contrato de Dropi**: ejecutar el sondeo con un token real antes de cualquier dato REAL y corregir solo `dropi-client.ts`.

## Vuelta 1 de corrección (2026-11-08)

Corrige D-2 a D-6 de `05-qa.md`. D-1 es de entorno (reiniciar `next dev`) y lo gestiona el coordinador; no he reiniciado ningún servidor ni ejecutado `npm run build`.

### Cambios

| Defecto | Archivos | Cambio |
|---|---|---|
| D-2 (media) | `descubrir/labels.ts`, `descubrir/page.tsx`, `descubrir/[id]/page.tsx`, `catalog/service.ts` | Nueva función pura `marginUnknownReason(missing)`: «Falta el precio sugerido», «Falta el costo del proveedor», «Falta el supuesto de envío», «Faltan los supuestos de…» o combinaciones. La lista (celda y línea móvil) y la cifra «Margen estimado» del detalle la usan en lugar de `UNKNOWN_REASON.assumptions`. `listCandidates` añade `margin.missing` a cada fila (ya se calculaba). |
| D-3 (baja) | `descubrir/labels.ts`, `descubrir/[id]/page.tsx` | `importCardDescription(source)`: con `source = "simulado"` dice «Crea un producto de prueba en borrador con «Catálogo simulado» como proveedor…»; con Dropi conserva el texto del diseño §8.9. |
| D-4 (baja) | `catalog/dropi-client.ts`, `.local/dropi-sondeo.mts` | `dropiCatalogUrl(baseUrl)` concatena la ruta de la base (sin barras finales) con `/integrations/products` y limpia query y hash. `dropiRawRequest` y el mensaje «Ruta consultada» del sondeo la usan. El host sigue validado por `dropiConfigFromEnv`. |
| D-5 (baja) | `catalog/connection.ts`, `descubrir/actions.ts` | `testDropiConnection` carga las credenciales dentro de un `try`. Si falla la configuración (falta `DROPI_API_BASE_URL`, falta o no vale `APP_ENCRYPTION_KEY`, o el token no se puede descifrar) guarda `status ERROR`, `lastCheckedAt`, `lastError` con el mensaje del código y audita `catalog.test` con `httpClass: "config"`, sin llamar a Dropi. Devuelve `config: true` y la acción muestra ese mensaje sin añadir «Comprueba el token o cambia la cabecera». Sin conexión (no hay fila) sigue lanzando «Conecta Dropi…» sin auditar, porque no hay estado que actualizar. |
| D-6 (baja) | `catalog/redact.ts` | `isSensitiveKey(key)` compara la clave en minúsculas y sin tildes con fragmentos en inglés y español (correo, e-mail, celular, móvil, teléfono, whatsapp, dirección, domicilio, cédula, documento, identificación, cliente/customer, comprador/buyer, destinatario, contacto, contraseña, clave…) y, por palabras sueltas (separando camelCase y signos), `nit`, `dni`, `rut`, `ruc`, `cc`, `tel`, `cel`, `apellido(s)`, para no borrar `unit_price` ni `hotel`. Lo usan `raw` y el script de sondeo (ambos llaman a `sanitizeRaw`). |

### Pruebas nuevas

- `tests/discover-labels.test.ts` (4): motivo del margen para cada dato que falta y combinaciones; sin culpar a otro dato; texto de importación simulado frente a Dropi.
- `tests/dropi-client.test.ts` (+2): D-6 (claves en español, mayúsculas, tildes, camelCase, anidadas; conserva `unit_price` y `hotel`) y D-4 (`/api` y `/api/` → `/api/integrations/products`, y la URL real que recibe `fetch`).
- `tests/catalog.test.ts` (+1): D-5 sin URL base y sin clave de cifrado → `ERROR`, `lastError`, `lastCheckedAt`, 2 auditorías `httpClass: "config"` sin el token, `fetch` nunca llamado; sin conexión sigue fallando sin auditar.

### Comprobaciones (salida real)

```
npm run typecheck                    → next typegen ✓ · tsc --noEmit sin errores
npx eslint src tests scripts prisma  → sin salida (0 errores, 0 avisos)
npx vitest run                       → Test Files 40 passed (40) · Tests 387 passed (387) · 127,48 s
```

Solo aparece el aviso ya conocido `DeprecationWarning` de `pg`. No se ha quitado ni debilitado ninguna prueba.

### Sin verificación visual

`.local/capturas/capturar.mjs` no existe (lo confirmó QA), así que no hay capturas. Para QA:

1. Fila «Cepillo eléctrico limpiador multiusos» (sim-008): el `title` y el `sr-only` del margen deben decir «Falta el precio sugerido», en la lista y en el detalle.
2. Detalle de un candidato TEST: la descripción de «Importar como producto» ya no menciona Dropi.
3. Ajustes con Dropi conectado y sin `DROPI_API_BASE_URL`: «Probar conexión» muestra «Falta configurar DROPI_API_BASE_URL en el servidor.», el chip pasa a error y aparece la auditoría `catalog.test`.
