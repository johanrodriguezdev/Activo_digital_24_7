# Implementación: anuncio con 3 hooks y secuencia de 5 mensajes (fase 3 del embudo PAS)

Fecha: 2026-11-09 · Paso 4 (implementación) · Entradas: `01-especificacion.md` (CA-1 a CA-30), `02-arquitectura.md` y `03-diseno-ux.md`. No hay `05-qa.md` previo.

## Estado de la migración (leer primero)

- **SQL generado, NO aplicado en desarrollo**: `prisma/migrations/20261109140000_ad_kit_followup_sequence/migration.sql`.
- Se generó con `prisma migrate diff --from-schema <copia del esquema anterior> --to-schema prisma/schema.prisma --script`, sin tocar la base de datos.
- **Drift comprobado antes de cambiar el esquema**: `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` devolvió «This is an empty migration» y `prisma migrate status` dijo «Database schema is up to date!» (puerto 5433). Después del cambio, `migrate status` lista solo `20261109140000_ad_kit_followup_sequence` como pendiente.
- **Contenido (solo aditivo, CA-6)**:
  - 2 `ALTER TABLE … ADD COLUMN`: `Product.cashOnDelivery BOOLEAN NOT NULL DEFAULT false` y `Campaign.adKit JSONB`;
  - 1 `CREATE TABLE "FollowUpSequence"`;
  - 2 `CREATE INDEX`;
  - 4 `ADD CONSTRAINT … FOREIGN KEY`, todas desde la tabla nueva.
  - No hay `DROP`, `RENAME`, `ALTER COLUMN … TYPE`, `UPDATE`, `CREATE TYPE` ni `ADD VALUE`.
- `prisma format` pasó `schema.prisma` de CRLF a LF (igual que en `HEAD`). Sin contar los saltos de línea, el diff del esquema solo añade líneas.
- **Aviso para el coordinador**: ya ejecuté `prisma generate` (lo necesitan el typecheck y las pruebas). El servidor de desarrollo del puerto 3001 usa el cliente nuevo, que selecciona `Product.cashOnDelivery` y `Campaign.adKit`. **Hasta aplicar la migración, las pantallas que leen productos o campañas fallarán en desarrollo** («column does not exist»). Las pruebas no se ven afectadas, porque recrean su base de datos con todas las migraciones.

## Archivos cambiados

### Datos

| Archivo | Por qué |
|---|---|
| `prisma/schema.prisma` | `Product.cashOnDelivery`, `Campaign.adKit Json?`, el modelo `FollowUpSequence` y sus relaciones inversas (solo en Prisma). |
| `prisma/migrations/20261109140000_ad_kit_followup_sequence/migration.sql` | Nuevo. SQL aditivo (ver arriba). |

### Servidor

| Archivo | Por qué |
|---|---|
| `src/server/modules/agents/honesty.ts` | Nuevo. Reúne `URL_LIKE`, `URL_SCHEME`, `URGENCY_PATTERNS`, `findUrls`, `findUrgency`, `REWARD_PATTERN`, `FORBIDDEN_ESTIMATE` (movido sin cambios desde `offers.ts`), `MARKER`, `stripMarkers`, `markerProblems`, `daysMentioned` y `normalizeForCompare`. |
| `src/server/modules/sales-pages/image-prompts.ts` | `ImageRatio` añade `9:16`. Nuevas `withRatioClosing` y `ratioPromptProblems`. `withImageClosing` delega en un núcleo común sin cambiar su salida, e `imagePromptProblems` sigue con `URL_SCHEME` (la expresión de siempre). |
| `src/server/modules/campaigns/ad-kit.ts` | Nuevo. Esquemas Zod (`adKitOutputSchema`, `storedAdKitSchema`), `adRatioFor`, `readAdKit`, `adCopyText` y etiquetas. Puro. |
| `src/server/modules/agents/definitions/marketing.ts` | `campaign-assistant` v3: entrada `adKit`, `product` y `accent`; salida `adKit` opcional; sección del prompt «Anuncio gancho»; `mock`, `normalize` y `check` nuevos; límites 4500 tokens, 120 000 ms y 2 intentos. |
| `src/server/modules/followup-sequences/schema.ts` | Nuevo. Enums, esquemas, marcadores, `cashOnDeliveryFor`, `followupChannels` y `messageCopyText`. Puro. |
| `src/server/modules/agents/definitions/followup-sequence.ts` | Nuevo. Agente `followup-sequence` (prompt, `mock`, `normalize` y `check`). |
| `src/server/modules/agents/types.ts` y `registry.ts` | Registran `followup-sequence`. |
| `src/server/modules/followup-sequences/service.ts` | Nuevo. `insertFlowSequence`, `findSequenceId`, `getSequence`, `getLatestSequence`, `latestSequenceSummary` y `flowSequenceSummary`. |
| `src/server/modules/campaigns/service.ts` | `insertFunnelCampaign` valida y guarda `adKit` y lo audita en `campaign.create`. `getCampaign` añade `adKitView`. |
| `src/server/modules/sales-page-flow/steps.ts` | Paso `sequence`, `PRE_SEQUENCE_STEP_KEYS`, `LEGACY_SEQUENCE_MESSAGE`, `sequenceStepFor` y la cadena 7 → 6 → 5 en `readSteps`. |
| `src/server/modules/sales-page-flow/budget.ts` | `case "sequence"`. Constantes sin cambios. |
| `src/server/modules/sales-page-flow/service.ts` | `runCampaignStep` pasa `adKit: true`, `product` y `accent` (una sola llamada). Nuevo `runSequenceStep`, `STEP_RUNNERS.sequence` y `SalesPageFlowView.sequence`. |
| `src/server/modules/agents/definitions/offers.ts` | D1: `socialProofPlaceholder` usa siempre los marcadores fijos. `FORBIDDEN_ESTIMATE` se importa de `honesty.ts`. |
| `src/server/modules/agents/definitions/page-design.ts` | D2: los 4 mensajes se redactan como prohibición. |
| `src/server/modules/products/service.ts` | `cashOnDelivery` en el esquema (`boolFromForm`), se guarda solo en PHYSICAL, el duplicado lo copia y se incluye en la auditoría de `product.create` y `product.update`. |
| `src/server/modules/catalog/service.ts` | La importación de un candidato pasa `cashOnDelivery: true`. |
| `src/lib/labels.ts` | `salesPageFlowStep.sequence`, `adFormat`, `adHookAngle`, `followupPurpose` y `followupChannel`. |

### Interfaz

| Archivo | Por qué |
|---|---|
| `src/app/(app)/campanas/[id]/ad-kit-card.tsx` | Nuevo. Tarjeta «Anuncio gancho» (C-1). |
| `src/app/(app)/campanas/[id]/page.tsx` | Muestra `<AdKitCard>` como primera tarjeta de la columna izquierda. |
| `src/app/(app)/paginas/[id]/suggested-image.tsx` | Props opcionales `title` y `note` (aceptadas por el coordinador), más `copiedMessage`. Sin ellas, la salida es la de siempre. |
| `src/app/(app)/productos/[id]/seguimiento/page.tsx` | Nuevo. Pantalla de la secuencia (C-2). |
| `src/app/(app)/productos/[id]/page.tsx` | Enlace «Secuencia de seguimiento», visible también para quien solo lee, e insignia «Pago contra entrega». |
| `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx` | Nota de reanudación de `sequence`, `ExtrasNote` (texto de campaña y secuencia), «Revisar la secuencia», botones apilados en móvil y fila «Seguimiento» en «Detalles». |
| `src/app/(app)/productos/product-form-view.tsx` y `product-form.tsx` | Casilla «Pago contra entrega» en «Proveedor y envío», oculta (sin desmontar) si el producto no es físico. |
| `src/app/(app)/agentes/page.tsx` | Icono (`ListOrdered`) y grupo «Atraer y vender» para el agente nuevo. |

### Pruebas

| Archivo | Cambio |
|---|---|
| `tests/ad-kit.test.ts` | Nuevo (CA-1 a CA-4, CA-7, CA-21 y las ayudas de `honesty` e `image-prompts`). |
| `tests/followup-sequence.test.ts` | Nuevo (CA-8 a CA-15, CA-22, CA-24, CA-25 y CA-30). |
| `tests/sales-page-flow.test.ts` | Bloque nuevo con CA-5 y CA-16 a CA-21. |
| `tests/sales-page-pas.test.ts` | Bloque nuevo con CA-26 y CA-27. |
| `tests/ai.test.ts` | Entrada de ejemplo para `followup-sequence` en el mapa exhaustivo. |

**Datos esperados adaptados (sin relajar aserciones ni umbrales):**

- `tests/sales-page-flow.test.ts`:
  - listas literales de claves (líneas 60, 76 y 86) con `"sequence"`;
  - listas de estados (líneas 176, 203 y 643) con un 8.º estado;
  - la prueba de presupuesto (línea 670) recorre también `"sequence"`, con la misma aserción y el mismo umbral (`SALES_PAGE_FLOW_TIMEOUT_MS - RELAY_MARGIN_MS`).
- `tests/jobs.test.ts`, líneas 302 y 318: 8 estados en lugar de 7.
- `tests/products.test.ts`, línea 330: `before` y `after` de `product.update` incluyen `cashOnDelivery: false`. Se amplía el `toEqual`, no se relaja.
- Mensajes de D2, que cambian por petición del coordinador:
  - `tests/agents.test.ts:284`: «imagen o un video» pasa a «No actives la imagen ni el video»;
  - `tests/sales-page-pas.test.ts:300`: la expresión pasa a `/No actives la prueba social ni la urgencia/`.

### Documentación

- `docs/SECURITY_MODEL.md`, secciones 6 y 7: no se publica ni se envía nada, y el contrato de un envío futuro (consentimiento por propósito, `followup.send` de riesgo 3, interruptor «enviar»).
- `docs/ARCHITECTURE.md`, secciones 5 y 6: agente nuevo, campaign-assistant v3 y flujo de 8 pasos.
- `docs/CHANGELOG.md`: entradas «Añadido» y «Corregido» del 2026-11-09.

## Cobertura de cada CA

| CA | Dónde | Estado |
|---|---|---|
| CA-1 | `ad-kit.test.ts` (esquema de 3 hooks y enum; sin `adKit`, el simulado es igual y `normalize` quita el bloque). `campaigns.test.ts` sin tocar, en verde. | Cumplido |
| CA-2 | `ad-kit.test.ts`: `promptVersion` 3 y 17 textos del prompt. | Cumplido |
| CA-3 | `ad-kit.test.ts`: DIGITAL y SERVICE (IMAGE, 4:5) y PHYSICAL (SHORT_VIDEO, 9:16) pasan su `check`. | Cumplido |
| CA-4 | `ad-kit.test.ts`: una prueba por rechazo (2 o 4 hooks, ángulo repetido, texto repetido, video sin guion, sin cierre, proporción cruzada, URL o comillas en el prompt, URL en el texto, testimonio, descuento, cura y «solo hoy»). | Cumplido |
| CA-5 | `sales-page-flow.test.ts`: `adKitView.status === "ok"`, `simulated` y `agentRunId` del paso, y 1 solo `AgentRun` de `campaign-assistant`. | Cumplido |
| CA-6 | Lectura del SQL (arriba). | Cumplido; falta aplicarla |
| CA-7 | `ad-kit-card.tsx`; `ad-kit.test.ts` comprueba `adCopyText`, `readAdKit` y el código de la tarjeta (prompt exacto, aviso, sin tarjeta con `none`, guion solo en video). | En código; sin verificación visual |
| CA-8 | `followup-sequence.test.ts` (registro, acciones, esquema de 5 mensajes y campos). | Cumplido |
| CA-9 | `followup-sequence.test.ts`: DIGITAL, SERVICE, PHYSICAL y PHYSICAL con contra entrega. | Cumplido |
| CA-10 | `followup-sequence.test.ts`: una prueba por rechazo, más el envío sin guía y la reseña citada. | Cumplido |
| CA-11 | `followup-sequence.test.ts`: URL, dominio, testimonio, clientes satisfechos, descuento, salud, ingresos, «solo hoy», «últimas unidades», cupón, corchete con cifras y plazo inventado. Los plazos registrados y los declarados en `estimates` se aceptan. | Cumplido |
| CA-12 | `followup-sequence.test.ts`: `normalize` vacía el asunto en WhatsApp, ordena y filtra las estimaciones. | Cumplido |
| CA-13 | `followup-sequence.test.ts`: los 4 casos de `cashOnDeliveryFor`, las condiciones con «Pago contra entrega» y los canales de S-7. | Cumplido |
| CA-14 | `followup-sequence.test.ts`: campos guardados, auditoría con el mismo `correlationId` y reversión sin secuencia ni auditoría. | Cumplido |
| CA-15 | `productos/[id]/seguimiento/page.tsx`. | En código; sin verificación visual |
| CA-16 | `sales-page-flow.test.ts`: DIGITAL y PHYSICAL con los 8 pasos terminados, el anuncio gancho y 5 mensajes. | Cumplido |
| CA-17 | `sales-page-flow.test.ts`: el paso vuelve a PENDING con su `value` y se reanuda; sigue habiendo 1 secuencia y 1 `AgentRun`. | Cumplido |
| CA-18 | `sales-page-flow.test.ts`: se cancela durante la llamada al redactor y quedan 0 secuencias y 0 auditorías. | Cumplido |
| CA-19 | `sales-page-flow.test.ts`: 7 pasos (SUCCEEDED, SKIPPED o PENDING), 6 y 5. | Cumplido |
| CA-20 | `sales-page-flow.test.ts`: `stepWorstCaseMs("sequence", n)` es igual al peor caso del agente, y las constantes siguen en 900 000 y 60 000. | Cumplido |
| CA-21 | La prueba de presupuesto incluye `"sequence"`. Peores casos: `campaign-assistant` 240 500 ms y `followup-sequence` 180 500 ms, los dos ≤ 840 000. | Cumplido |
| CA-22 | `followup-sequence.test.ts` busca en los archivos nuevos `requestApproval`, `followup.send` y `ads.spend`, y no los encuentra. | Cumplido |
| CA-23 | `SECURITY_MODEL.md`, `ARCHITECTURE.md` y `CHANGELOG.md`. | Cumplido |
| CA-24 | `followup-sequence.test.ts`: otra organización obtiene `NotFoundError` con `getSequence`, `getLatestSequence` y `getCampaign`. La página usa `orNotFound` y no importa `db`. | Cumplido |
| CA-25 | Todos los lectores hacen `assertCan("data:read")` y las escrituras, `"data:write"`. Un VIEWER lee pero obtiene `ForbiddenError` al guardar. Nota: todos los roles de persona tienen `data:read`, así que no existe un rol que no pueda leer. | Cumplido |
| CA-26 | `sales-page-pas.test.ts` (D1). | Cumplido |
| CA-27 | `sales-page-pas.test.ts` (D2). | Cumplido |
| CA-28 | typecheck, ESLint y vitest en verde; ninguna prueba en `skip`, `only` ni `todo`. **`npm run build` no se ejecutó** (lo prohíben las instrucciones). | Parcial: falta el build |
| CA-29 | Textos, prompts y mensajes de `check` en español; solo están en inglés los `imagePrompt` y los cierres. | Cumplido |
| CA-30 | `followup-sequence.test.ts`: PHYSICAL guarda `true`; DIGITAL y SERVICE guardan `false` aunque llegue `true`; al cambiar a DIGITAL se borra la marca; el duplicado la conserva; la importación del candidato simulado `sim-001` lo crea con `true`; auditoría; código de la casilla. | Cumplido |

## Desviaciones del diseño y de la arquitectura

1. **Auditoría del anuncio gancho.** No se añade un evento `content.generate` con `kind: "AD_KIT"`. Los datos van en la metadata de `campaign.create`: `adKit: { format, hooks, simulated }`, o `null` si no hay anuncio. La especificación lo admite («`campaign.create` o el evento que defina el arquitecto»). Así no cambia el recuento de auditorías de una prueba existente (`sales-page-flow.test.ts:494`, que espera 2).
2. **`SuggestedImage`.** Además de `title` y `note`, añadí la prop opcional `copiedMessage`, para el «Prompt de la variación N copiado al portapapeles» del diseño. Su valor por defecto deja el mensaje de siempre.
3. **Encabezados.** `SuggestedImage` sigue usando `h3`. Dentro de la variación (`h4`), el bloque «Imagen sugerida · 4:5» queda como `h3`, no como el `h5` del diseño. En la secuencia, los títulos de los mensajes son `h3` (la variante estricta que el diseño permite).
4. **`getLatestSequence`** devuelve también `preferredChannel`, calculado con `followupChannels`, para la tarjeta «Cómo usarla». Así la página no importa lógica de canales.
5. **`flowSequenceSummary`** vive en el servicio de secuencias, no en el del flujo, para no consultar `followUpSequence` desde otro módulo.
6. **`withRatioClosing`** también elimina un `--ar N:M` suelto con otra proporción. `withImageClosing` no lo hace, para conservar su salida.
7. **`daysMentioned`** ignora el nombre del producto (por ejemplo, «Reto 21 días»). También reconoce los números escritos con letra («dos días»).
8. **Icono del agente.** Uso `ListOrdered` en lugar de repetir `MessagesSquare`, que ya usa el asistente de ventas.
9. El texto de `ExtrasNote` (campaña o secuencia) aparece también en la rama de página única. Antes esa rama no mostraba el texto de la campaña; el diseño lo pide «en las dos ramas».

## Comprobaciones (salida real resumida)

```
npm run typecheck                        → next typegen && tsc --noEmit · ✓ Types generated successfully (sin errores)
npx eslint src tests scripts prisma      → exit 0, sin avisos
npx vitest run                           → Test Files 44 passed (44) · Tests 505 passed (505) · Duration 64.70s
grep skip/only/todo en tests/            → 0
prisma migrate diff (5433 → esquema previo) → «This is an empty migration» (sin drift)
prisma migrate status (después)          → pendiente: 20261109140000_ad_kit_followup_sequence
```

Antes de esta fase había 432 pruebas. Se añaden 73.

**Verificación visual: no realizada.**

- `.local/capturas/capturar.mjs` no existe: `.local/` solo tiene `dropi-sondeo.mts`, `pgdata` y `postgres.log`.
- Las pantallas exigen sesión.
- Hasta aplicar la migración, el servidor del puerto 3001 no puede leer productos ni campañas.

## Qué debe revisar QA con más cuidado

1. **Aplicar la migración y verificarlo en pantalla**, a 390, 768 y 1440 px:
   - `/campanas/<id con adKit>`, con imagen y con video;
   - `/productos/<físico con contra entrega>/seguimiento`, `/productos/<digital>/seguimiento` y `/productos/<sin secuencia>/seguimiento`;
   - `/productos/<id>/editar`: la casilla solo en Físico;
   - el flujo terminado.

   Hay que comprobar especialmente que no haya scroll horizontal en el `<pre>` del prompt y en la línea de tiempo a 390 px, y que los botones de la cabecera de la ficha del producto se coloquen bien en móvil (el enlace nuevo va delante de «Editar»).
2. **Falsos positivos del `check` de la secuencia con un modelo real**:
   - `URL_LIKE` marca cualquier palabra seguida de `.co`, `.com`, etc.;
   - `daysMentioned` marca «en 2 días te escribimos»;
   - `REWARD_PATTERN` rechaza «gratis», «regalo» y porcentajes aunque la oferta tenga bonos registrados (por diseño, van como marcador).

   Con el proveedor simulado no se ven. Con Anthropic, el paso fallaría y ofrecería «Reanudar».
3. **Una versión personalizada de las instrucciones de `campaign-assistant`** (que no se actualiza sola a v3) hace fallar el paso «Campaña» con «Falta el anuncio gancho.». Está documentado en el CHANGELOG, pero no hay prueba: el simulado devuelve el anuncio aunque las instrucciones sean antiguas.
4. **Salida estructurada de Anthropic**: `adKit` es opcional y `hooks` tiene `.length(3)`. Si el modelo devuelve 2 hooks, falla `safeParse` en el proveedor (`INVALID_OUTPUT`), no el `check`. Hay que comprobarlo en la primera ejecución real (`AgentRun`).
5. **Rendimiento del paso «Campaña»**: el peor caso pasa de 180 500 a 240 500 ms. Hay que medir `durationMs` en la primera ejecución real.
6. **D2**: los 4 mensajes cambiaron de texto. Conviene confirmar que ninguna pantalla los muestra con otra expectativa (no encontré ninguna).
7. **`npm run build`** (CA-28) queda pendiente para quien pueda detener el servidor de desarrollo.
