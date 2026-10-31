# Arquitectura: «Lanzar embudo» automático con agentes

Carpeta: `docs/specs/2026-10-25-embudo-automatico/` · Fecha: 2026-10-25 · Entrada: `01-especificacion.md`

## 1. Decisión

**Enfoque elegido: conectar «Lanzar embudo» con el flujo `sales-page-flow` que ya existe, sin migración.**

- **Entrada.** El formulario `/embudos/nuevo?producto=<id>` tiene dos caminos, elegidos con `?modo=` y la `TabNav` actual:
  - «Crear con agentes de IA (recomendado)», el camino por defecto si la persona tiene `data:write` y `ai:run`;
  - «Crear páginas para completar a mano», el formulario actual sin cambios.

  El camino automático envía `funnelTemplate` a `startSalesPageFlow`. Se reutiliza `startSalesPageFlowAction`, ampliada.
- **Tipo elegido.** Se guarda en el JSON `SalesPageFlow.steps`:
  - en el paso `funnel`, con `value = <clave>` (campo que ya existe);
  - con un campo nuevo, opcional y solo en el JSON, `requestedBy: "user"`. Sirve para mostrar «elegido por ti» sin deducirlo del texto del mensaje.

  Ni columnas nuevas ni migración.
- **Recomendador (`funnel-planner`, v2).** Recibe `requestedTemplate`. En ese caso `normalize` fuerza la plantilla y `check` rechaza cualquier otra. La regla vive en código y no depende de la versión de instrucciones activa (R-7).
- **Diseñador (`page-designer`, v5).** Se ejecuta **una vez por página**, en serie, con `allowedTemplates: [plantilla del paso]` y el contexto `funnelStep`. Admite `gracias`, y las reglas de THANK_YOU están en `normalize` y `check`. El embudo completo se crea en **una sola transacción**, solo cuando terminan bien todas las ejecuciones. Cada página recibe su disposición, y el estilo es el de la página principal (S-4).
- **Tiempo del job.** Se añade un **relevo entre pasos**: antes de empezar un paso, si el tiempo consumido más el peor caso del paso supera el límite del job menos un margen, el flujo vuelve a QUEUED y se encola una tarea de continuación con clave idempotente. Así ningún job se acerca a los 900 s, y no se sube el límite (ver §5, R-6).
- **Progreso.** Se escribe «Página N de M: «…»…» en el `message` del paso en curso con un `updateMany` condicionado a `RUNNING`. Esa escritura sustituye a `assertStillRunning`: comprueba y escribe a la vez.

**Alternativas descartadas**
- *Columna `SalesPageFlow.funnelTemplate` u `options Json?`*: exige migración y autorización; el JSON de pasos ya cubre el caso (R-9).
- *Encolar jobs nuevos por agente (`funnel.design`, `funnel.copy`…)*: duplica la máquina de estados y la idempotencia que ya resuelve `sales-page-flow`.
- *Usar el coordinador (`runFlow`) para diseño y redacción*: sus flujos son fijos, de 4 pasos como máximo, y no tienen pausa de aprobación ni reanudación.
- *Que la casilla «Redactar con IA» del camino manual lance el flujo completo*: mezcla dos comportamientos en un formulario que pide datos que el flujo no usa (S-7).
- *Server Action nueva `launchFunnelWithAgentsAction`*: sería una copia de `startSalesPageFlowAction`. Se amplía esta (la especificación lo permitía: «por ejemplo»).
- *Subir `timeoutMs` del job a 1.800.000*: retrasa la recuperación de un worker caído hasta 31 min y no evita que un handler siga escribiendo después del timeout (`Promise.race` no lo detiene).
- *Diseñar todas las páginas en una sola ejecución del diseñador*: obliga a cambiar el esquema de salida, y un fallo de validación de una página invalidaría las demás.
- *Selector de camino con JavaScript de cliente*: `?modo=` con `TabNav` funciona sin JS, con teclado, y conserva el modo con el botón «Atrás».

## 2. Mapa de cambios

No hace falta tocar los componentes compartidos (`src/components/ui.tsx`, `src/components/form.tsx`, `src/app/globals.css`, `src/components/shell/*`). Se reutilizan `TabNav`, `RadioCardsField`, `Notice`, `StepList`, `SimulatedBadge`, `Badge`, `LinkButton`, `FormSection`, `FormActions` y `SubmitButton`, que ya cubren lo que se necesita, también en móvil: `TabNav` desplaza en horizontal y `RadioCardsField` tiene una columna en móvil.

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/server/modules/sales-pages/templates.ts` | modificado | Exporta `funnelTemplateKeySchema` (Zod; mensaje «Elige un tipo de embudo de la lista.») y `MAX_FUNNEL_STEPS = 3`. Sin cambios en las plantillas. |
| `src/server/modules/agents/definitions/funnel-plan.ts` | modificado | Entrada `requestedTemplate`. `mock`, `normalize` y `check` respetan el tipo elegido. Instrucciones nuevas; `promptVersion` 1 → **2**. |
| `src/server/modules/agents/definitions/page-design.ts` | modificado | `allowedTemplates` admite `gracias`. Entrada `funnelStep`. Reglas de THANK_YOU en `mock`, `normalize` y `check`. Instrucciones nuevas; `promptVersion` 4 → **5**. |
| `src/server/modules/sales-page-flow/steps.ts` | modificado | `flowStepSchema` añade `requestedBy?: "user"`. `initialSteps(options?)` acepta `{ funnelTemplate, funnelTemplateName }`. |
| `src/server/modules/sales-page-flow/budget.ts` | **nuevo** | `SALES_PAGE_FLOW_TIMEOUT_MS`, `RELAY_MARGIN_MS`, `agentWorstCaseMs`, `stepWorstCaseMs` y `shouldRelay`. Funciones puras. |
| `src/server/modules/sales-page-flow/service.ts` | modificado | `startSalesPageFlow` con `funnelTemplate`. `runFunnelStep` con tipo elegido. `runDesignStep` por página. Progreso en `design`, `copy` y `review`. No se borra `value`. Relevo entre pasos. La vista añade `pages`, `funnelTemplateName` y `funnelTemplateSource`. |
| `src/server/modules/funnels/service.ts` | modificado | `insertFunnelFromTemplate` recibe una disposición por paso (`FunnelLayouts`) en lugar de una sola `PageLayout`. |
| `src/server/modules/jobs/registry.ts` | modificado | `sales-page.flow` usa `SALES_PAGE_FLOW_TIMEOUT_MS` y pasa `{ startedAt: now, timeoutMs }` al servicio. Descripción actualizada (diseño por página y relevo). |
| `src/app/(app)/productos/[id]/pagina-ia/actions.ts` | modificado | `startSalesPageFlowAction` redirige con el `productId` que devuelve el servicio (no con el del formulario) y añade `?existente=1` si ya había un flujo. Revalida también `/embudos`. |
| `src/app/(app)/embudos/nuevo/page.tsx` | modificado | Lee `modo` de `searchParams`. Muestra `TabNav` con los dos caminos si `canAgents`. Consulta `findActiveSalesPageFlow`. El camino manual queda como está, con textos ajustados. |
| `src/app/(app)/embudos/nuevo/agents-launch.tsx` | **nuevo** | Server Component del camino automático: aviso de flujo activo, tarjetas de tipo, opción «Que la IA recomiende el tipo», explicación de pasos y coste, y botón «Lanzar con IA». |
| `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx` | modificado | «Tipo de embudo: … · elegido por ti / recomendado por la IA». Lista de páginas con tipo, «Simulado» y «Editar». Aviso `?existente=1`. |
| `tests/sales-page-flow.test.ts` | modificado | Casos de §7. |
| `tests/ai.test.ts` | modificado | Entradas de `mock` actualizadas. Pruebas de `requestedTemplate`, `gracias` y THANK_YOU. |
| `tests/agents.test.ts` | modificado | `check` sin `allowedTemplates` sigue rechazando `gracias` (regresión), y con `["gracias"]` lo acepta. |
| `docs/ARCHITECTURE.md` | modificado | §5: versiones de instrucciones (recomendador 2, diseñador 5) y relevo del job `sales-page.flow`. |

## 3. Contratos

### 3.1 Plantillas (`sales-pages/templates.ts`)

```ts
export const MAX_FUNNEL_STEPS = 3; // lo comprueba una prueba sobre FUNNEL_TEMPLATES (ver budget.ts)
export const funnelTemplateKeySchema: z.ZodType<string>; // trim, max 40, refine: existe en FUNNEL_TEMPLATES
```

Compatible: son exportaciones nuevas.

### 3.2 Pasos del flujo (`sales-page-flow/steps.ts`)

```ts
flowStepSchema = z.object({ …igual…, requestedBy: z.literal("user").optional() });
export function initialSteps(options?: { funnelTemplate: string; funnelTemplateName: string }): FlowStep[];
// Con options, el paso funnel nace como:
// { key: "funnel", status: "PENDING", simulated: false, value, requestedBy: "user",
//   message: "Tipo elegido por una persona: «<nombre>»." }
```

- **Compatibilidad.** `z.object` descarta claves desconocidas, así que los flujos guardados siguen siendo válidos y los antiguos se leen como «recomendado por la IA». Si se revierte el código, `requestedBy` se ignora.
- **Llamadas existentes.** `initialSteps()` sin argumentos (pruebas y `readSteps`) no cambia.

### 3.3 Recomendador de embudo (`funnel-planner`, v2)

**Entrada**

```ts
inputSchema = z.object({
  product: …igual…,
  offer: offerFactsSchema,
  requestedTemplate: funnelTemplateKeySchema.nullable().optional(),
});
```

**Comportamiento con `requestedTemplate`**
- `mock`: devuelve `requestedTemplate` y la justificación «Embudo «<clave>» elegido por una persona (simulado).».
- `normalize`: si `output.funnelTemplate !== requestedTemplate`, lo sustituye por `requestedTemplate` y añade a `rationale` «(Ajustado al embudo elegido por una persona.)».
- `check`: devuelve `["El embudo no coincide con el elegido por una persona."]` si no coincide. **No** aplica `allowedFunnelTemplates`, porque se admite un tipo no recomendado (CA-11).

Sin `requestedTemplate`, el comportamiento es el actual.

**Instrucciones v2.** Se añade al final:

> «Si recibes requestedTemplate, una persona ya eligió ese embudo: devuelve exactamente esa clave en funnelTemplate, aunque no sea de su tipo de producto, y no propongas otro. En rationale explica en dos o tres frases para qué sirve cada paso con este producto, usando solo los datos recibidos. Si el embudo no es de su tipo de producto, dilo sin inventar consecuencias.»

**Compatibilidad.** El campo nuevo es opcional. Las organizaciones con la v1 activa la conservan (`ensurePromptVersion`). El modelo no recibirá la instrucción, pero `normalize` y `check` imponen la regla igualmente.

### 3.4 Diseñador de página (`page-designer`, v5)

**Entrada**

```ts
const DESIGNABLE_TEMPLATE_KEYS = [...SALES_TEMPLATE_KEYS, ...OPTIN_TEMPLATE_KEYS, "gracias"] as const;
inputSchema = z.object({
  product, offer,
  allowedTemplates: z.array(z.enum(DESIGNABLE_TEMPLATE_KEYS)).min(1).max(6).nullable().optional(),
  funnelStep: z.object({
    kind: z.enum(SalesPageKind),
    step: z.number().int().min(1).max(10),
    totalSteps: z.number().int().min(1).max(10),
    nextKind: z.enum(SalesPageKind).nullable(),
  }).nullable().optional(),
});
```

**Reglas en código** (`pageTemplate(template).kind === "THANK_YOU"`; `hasNext = Boolean(input.funnelStep?.nextKind)`)
- `normalize`:
  - `LEAD_FORM` y `PRICING`: desactivadas;
  - `CTA`: activa solo si `hasNext`;
  - `HERO`: siempre activa (garantiza al menos una sección con texto para el copywriter).
- `check`:
  - «Una página de agradecimiento no lleva formulario ni precio.»
  - «El botón final de la página de agradecimiento solo se activa si hay un paso siguiente.»
  - «La página de agradecimiento necesita la portada (HERO) activa.»
- `mock`: aplica las mismas reglas.
- `TEMPLATE_SECTIONS_TEXT` incluye `gracias`.

**Instrucciones v5.** Se añaden:
- «Si recibes funnelStep, diseñas el paso step de totalSteps de un embudo; el siguiente es nextKind.»
- «gracias (THANK_YOU): confirma un registro o una compra y explica los próximos pasos; nunca actives LEAD_FORM ni PRICING; activa CTA solo si nextKind no es null.»
- «En un embudo, el estilo visual (design) que se aplica a todas las páginas es el de la página principal.»

**Compatibilidad.** Sin `allowedTemplates`, el conjunto permitido sigue siendo `SALES_TEMPLATE_KEYS`: `check` sigue rechazando `gracias` y `captacion` (la prueba existente `agents.test.ts:192` sigue valiendo). Una organización con la v4 activa no ve el texto nuevo, pero las reglas en código se aplican.

### 3.5 Embudos (`funnels/service.ts`)

```ts
export interface FunnelLayouts {
  /** Estilo común (tema, tipografía, ancho y acento): el de la página principal. Se valida con designInputSchema. */
  design: unknown;
  /** Una disposición por paso de la plantilla, en orden. `null` = secciones de la plantilla sin cambios. */
  pages: (Pick<PageLayout, "order" | "enabled"> | null)[];
}
export async function insertFunnelFromTemplate(ctx, input /* igual */, tx: Tx, layouts: FunnelLayouts)
```

- Si `layouts.pages.length !== template.steps.length`, lanza `ValidationError("El diseño no corresponde a los pasos del embudo.")`.
- Cada página aplica `applyLayout(sections, layouts.pages[index])` si no es `null`.
- La auditoría `funnel.create` añade `metadata.designedPages`.
- **Rompe la firma anterior.** Solo hay un llamador: `src/server/modules/sales-page-flow/service.ts` (`runDesignStep`), que se adapta en el mismo paso.

### 3.6 Presupuesto de tiempo (`sales-page-flow/budget.ts`, nuevo)

```ts
export const SALES_PAGE_FLOW_TIMEOUT_MS = 900_000;
export const RELAY_MARGIN_MS = 60_000;
/** Peor caso de una ejecución: maxAttempts × timeoutMs + esperas entre intentos (500 ms × 2^(n-1)). */
export function agentWorstCaseMs(key: ModelAgentKey): number;
/** offer → estratega; approval → 0; funnel → recomendador; design/copy/review → páginas × agente. */
export function stepWorstCaseMs(key: FlowStepKey, pages: number): number;
export function shouldRelay(a: { elapsedMs: number; stepWorstMs: number; stepsDoneInJob: number; timeoutMs: number }): boolean;
// true si stepsDoneInJob > 0 && elapsedMs + stepWorstMs > timeoutMs - RELAY_MARGIN_MS
```

Con los límites actuales:

| Paso | Peor caso | Cálculo |
|---|---|---|
| copy | 721,5 s | 3 × (2 × 120 s + 0,5 s) |
| design | 361,5 s | 3 × (2 × 60 s + 0,5 s) |
| review | 361,5 s | 3 × (2 × 60 s + 0,5 s) |

Todos caben en 840 s (900 s menos el margen de 60 s), y una prueba lo comprueba para cada plantilla de `FUNNEL_TEMPLATES`.

### 3.7 Servicio del flujo (`sales-page-flow/service.ts`)

```ts
const flowStartSchema = z.object({ productId: id, funnelTemplate: funnelTemplateKeySchema.optional() });

export async function startSalesPageFlow(ctx, raw): Promise<{ flowId: string; existing: boolean; productId: string }>;
//   + productId en la respuesta: compatible, porque los llamadores actuales solo leen flowId/existing.

export async function runSalesPageFlowStep(
  ctx, flowId, signal, deps?: RunnerDeps,
  budget?: { startedAt: Date; timeoutMs: number; clock?: () => Date },   // NUEVO, opcional
): Promise<FlowJobResult>;
//   Sin budget no hay relevo: las pruebas y las llamadas actuales no cambian.

export interface SalesPageFlowView {
  …igual…,
  funnelTemplateName: string | null;                // nombre legible («Captación → Venta → Gracias»)
  funnelTemplateSource: "user" | "agent" | null;    // requestedBy === "user" → "user"; value sin requestedBy → "agent"
  pages: { id: string; title: string; kind: SalesPageKind; funnelStep: number | null; status: SalesPageStatus; simulated: boolean }[];
}
```

`FlowJobResult.notes` puede incluir «El flujo continúa en otra tarea para no superar el tiempo máximo.».

**Comportamiento por función**
- **`startSalesPageFlow`**
  - Orden: `assertCan("data:write")`, `assertCan("ai:run")` (CA-2), y después `parseInput`. Un tipo inválido da `ValidationError` con `fieldErrors.funnelTemplate` (CA-5).
  - Dentro del bloqueo consultivo, si hay un flujo activo, lo devuelve **sin tocar sus pasos** (CA-4).
  - Si no hay flujo activo, crea el flujo con `initialSteps({ funnelTemplate, funnelTemplateName })`.
  - Audita `sales_page_flow.start` con `metadata: { productId, funnelTemplate?, requestedBy?: "user" }`.
- **Bucle de `runSalesPageFlowStep`**
  - Al guardar un paso terminado, `value` solo entra en el parche si `outcome.value !== undefined`. Hoy `setStep` borra los campos `undefined`, y un SKIPPED del paso `funnel` borraría el tipo elegido.
  - `requestedBy` nunca va en el parche, así que se conserva.
- **`runFunnelStep`**
  - Si `getStep(steps, "funnel").requestedBy === "user"`:
    - comprueba que `funnelTemplate(value)` existe; si no, FAILED con «El tipo de embudo elegido ya no existe. Cancela el flujo y crea otro.»;
    - pasa `requestedTemplate: value`.
  - Mensaje: `Embudo «<nombre>» (elegido por ti): Captación → Venta → Gracias.`, después `No es el tipo recomendado para un producto <tipo>.` si `!plan.productTypes.includes(product.type)`, y por último la justificación.
  - El aviso va **antes** de la justificación para que el recorte a 500 caracteres no lo elimine.
  - Devuelve siempre `value`.
- **`runDesignStep`** (flujos con plantilla; los antiguos, de una sola página, no cambian)
  1. `if (flow.salesPageId) return SUCCEEDED` (igual que hoy).
  2. `plan.steps.length > MAX_FUNNEL_STEPS` → FAILED («El embudo tiene demasiados pasos para diseñarlo de una vez.»). Es una defensa que hoy no se dispara.
  3. Para cada paso `i`, en serie:
     - `reportProgress("design", "Página i+1 de N: «<título del paso>»…")`;
     - `runAgent(ctx, "page-designer", { product, offer, allowedTemplates: [step.template], funnelStep: { kind, step: i+1, totalSteps: N, nextKind } }, { deps })`, a profundidad 0 como el resto de pasos del flujo;
     - si falla: `return { ...agentFailed(result), error: "<título del paso>: <motivo>", simulated: algunaSimulada }`. **No se crea nada.**
  4. `layouts = { design: salidas[main].design, pages: salidas.map(o => ({ order, enabled })) }`.
  5. Misma transacción que hoy: comprueba `RUNNING`, ejecuta `insertFunnelFromTemplate(…, layouts)` y `attachProductImages`, y hace el `updateMany` condicionado a `salesPageId: null, status: "RUNNING"` (si no, revierte todo).
  6. Mensaje: `3 páginas creadas en borrador: Captación («captacion»), Venta («venta-completa»), Gracias («gracias»).` más la nota de imágenes actual (máximo 500 caracteres). `agentRunId` = la última ejecución; `simulated` = alguna simulada.
- **`runCopyStep` y `runReviewStep`**
  - `assertStillRunning` se sustituye por `reportProgress(key, "Página N de M: «<título>»…")`.
  - Al terminar `copy`, si alguna sección activa con texto conserva corchetes (`hasPlaceholder`), el mensaje añade «K secciones conservan texto de guía entre corchetes: revísalas en el editor.». No falla: la publicación ya bloquea los corchetes.
- **`reportProgress(ctx, flowId, steps, key, message)`** (interna)
  - Hace `updateMany({ where: { id, organizationId, status: "RUNNING" }, data: { steps: setStep(steps, key, { message }) } })`.
  - Si `count === 0`, lanza `PolicyError(NOT_RUNNING)`. Así nunca pisa una cancelación (R-8).
- **Relevo** (en el bucle, antes de marcar un paso como RUNNING)
  - Si `budget && shouldRelay(...)`:
    1. Transacción: `updateMany RUNNING → QUEUED` y auditoría `sales_page_flow.relay` (`metadata.step`).
    2. `enqueueFlowJob(ctx, flowId, \`relay:${step.key}:${flow.updatedAt.getTime()}\`)`.
  - Si el encolado falla, el flujo queda QUEUED sin tarea, la pantalla lo muestra como «interrumpido» y ofrece «Reanudar», que ya existe.

### 3.8 Job (`jobs/registry.ts`)

```ts
defaults: { priority: 5, maxAttempts: 1, timeoutMs: SALES_PAGE_FLOW_TIMEOUT_MS },
run: (ctx, payload, { signal, now }) =>
  runSalesPageFlowStep(ctx, payload.flowId, signal, undefined, { startedAt: now, timeoutMs: SALES_PAGE_FLOW_TIMEOUT_MS }),
```

`insertJob` siempre usa `def.defaults.timeoutMs`, así que la constante coincide con el límite real del job.

### 3.9 Acción e interfaz

**`startSalesPageFlowAction(_prev, formData)`**
- Mantiene el patrón `requireTenant()` → `runAction` → `formToObject` → `revalidatePath` → `redirect` fuera del `try`, como indica `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/redirect.md`.
- Destino: `/productos/${productId}/pagina-ia/${flowId}${existing ? "?existente=1" : ""}`.
- La usan `SalesPageFlowButton` (sin `funnelTemplate`, sin cambios) y el camino automático.

**`/embudos/nuevo` (`searchParams: Promise<…>`)**
- `canAgents = can(tenant, "data:write") && can(tenant, "ai:run")`.
- `modo = canAgents && param(query, "modo") !== "manual" ? "ia" : "manual"`.
- Si `canAgents`, se muestra `<TabNav label="Cómo crear el embudo">` con dos enlaces:
  - `?producto=<id>`: «Crear con agentes de IA (recomendado)»;
  - `?producto=<id>&modo=manual`: «Crear páginas para completar a mano».
- Con `modo === "ia"`, se renderiza `<AgentsLaunch product templates activeFlow />`. Con `modo === "manual"`, el formulario actual.

**`AgentsLaunch`** (`agents-launch.tsx`, Server Component)
- Si `activeFlow`: `Notice tone="yellow"` «Ya hay un flujo en curso para este producto (<estado>). No se creará otro.» con `LinkButton` «Ver el flujo en curso». **No** muestra el formulario.
- Si no: `ActionForm action={startSalesPageFlowAction}` con:
  - `productId` oculto;
  - `RadioCardsField name="funnelTemplate"`: las tarjetas actuales (la recomendada primero, por defecto) y una última opción `{ value: "", title: "Que la IA recomiende el tipo", description: "El recomendador elige según el tipo de producto y la oferta aprobada." }`. `formToObject` convierte `""` en `undefined`, así que el servicio no necesita un valor especial;
  - texto: «Los agentes preparan la oferta, una persona la aprueba y después diseñan, redactan y revisan cada página. Consume presupuesto de IA; todo queda en borrador y nada se publica.»;
  - `SubmitButton pendingText="Lanzando…"` «Lanzar con IA».

**Camino manual.** Mismos campos y la misma `createFunnelAction`. El texto de ayuda de la casilla «Redactar todas las páginas con IA» añade: «Para que los agentes creen también la oferta y el diseño, usa «Crear con agentes de IA».». Sin `ai:run` solo existe este camino y no aparece la `TabNav`.

**Pantalla del flujo (`params` y `searchParams` como Promise)**
- `Detail` «Tipo de embudo»: `<nombre> · elegido por ti` o `· recomendado por la IA`; «—» si todavía no hay tipo.
- Con `?existente=1`: `Notice` «Ya había un flujo en curso para este producto: no se creó otro ni se cambió su tipo de embudo.».
- Con el flujo en SUCCEEDED, debajo del aviso, una lista de `flow.pages`: «Paso N · <label("salesPageKind")> · <título>», `SimulatedBadge` y `LinkButton` «Editar» → `/paginas/<id>`.
- Sin `Date.now()`: las fechas vienen del servicio.

## 4. Datos y seguridad

- **Esquema de base de datos: sin cambios ni migración.**
  - El tipo y su origen viven en `SalesPageFlow.steps` (JSON validado por `flowStepSchema`).
  - Es reversible: el código anterior ignora `requestedBy`, y `value` ya existía.
  - No se toca el PostgreSQL del sistema (5432).
  - No hay nada que marque «REQUIERE AUTORIZACIÓN». Si en el futuro se quisiera una columna (`funnelTemplate String?` u `options Json?`), sería aditiva y reversible, pero **requiere autorización** y queda fuera de esta iteración.
- **Permisos**
  - `startSalesPageFlow`: `data:write` y `ai:run` antes de validar.
  - El job comprueba `ai:run` al ejecutarse (`executionContext` y `runSalesPageFlowStep`), y `runAgent` vuelve a comprobarlo en cada ejecución.
  - Aprobar: `approvals:decide` y `actorType === "USER"` a través de `decideApproval`, sin cambios. El job (`actorType: "SYSTEM"`) nunca aprueba.
  - `generateWithCopywriter` y `applyReviewWarnings` exigen `data:write`, como hoy.
- **Multiempresa.** Todas las consultas nuevas (páginas de la vista y `reportProgress`) filtran por `organizationId`. `startSalesPageFlow` busca el producto por `{ id, organizationId }`: un producto ajeno da `NotFoundError` y no crea nada (CA-19).
- **Auditoría** (en la misma transacción que la escritura)
  - `sales_page_flow.start` con `funnelTemplate` y `requestedBy`;
  - `sales_page_flow.relay` (nuevo);
  - `funnel.create` con `designedPages`;
  - `agent.run` por cada ejecución (runner);
  - `sales_page.generate`, `sales_page_flow.finish`, `fail`, `resume` y `cancel`, sin cambios.
- **Acciones de riesgo**
  - Las páginas nacen en `DRAFT`. No se llama a `requestPublish` ni se crean campañas.
  - `ctaUrl` solo toma `#siguiente` (`templateSections`) o queda vacío: el flujo no pasa `checkoutUrl`, y el copywriter nunca escribe enlaces (`check` rechaza `https?://`).
  - Ningún agente aprueba, publica, envía ni gasta.
- **REAL/TEST/DEMO.** El flujo no crea entidades con `dataOrigin` (pedidos, prospectos ni eventos). Las pruebas usan `DATABASE_URL_TEST`.
- **Dinero.** No se calcula dinero nuevo. Los costes de IA siguen en `Decimal` dentro del runner.
- **Veracidad.** `simulated` por ejecución → paso → flujo → página (`refreshSimulatedFlag`), como hoy. Los valores estimados siguen como avisos para confirmar.

## 5. Ejecución, coste, profundidad, idempotencia y reanudación

**Coste**
- Cada ejecución del diseñador pasa por `runAgent`: tarifa obligatoria con proveedor de pago, límite por ejecución (`aiMaxCostPerRunUsd`, 0,05 USD por defecto, que limita `max_tokens`), presupuesto mensual, límite por persona y hora, tiempo y reintentos.
- Un flujo de 3 páginas pasa de 8 a **10 ejecuciones como máximo** después de la aprobación (más 1 del estratega antes):

  | Paso | Ejecuciones |
  |---|---|
  | Recomendador | 1 |
  | Diseño | 3 |
  | Redacción | 3 |
  | Revisión | 3 |

- El coste real es «desconocido» hasta ejecutarlo con una tarifa registrada. Este documento no estima importes.
- Si una ejecución devuelve `BUDGET_EXCEEDED` o `REJECTED_POLICY`, el paso falla con `agentFailureMessage` y el nombre de la página. En el diseño no se crea nada.

**Profundidad**
- Todas las ejecuciones del flujo son de **profundidad 0** (≤ `MAX_AGENT_DEPTH`). Las invoca el servicio en serie, y ningún agente llama a otro. No hay recursión ni bucles abiertos: el número de páginas está acotado por `MAX_FUNNEL_STEPS = 3`.
- Al ser de profundidad 0, cuentan en `aiRunsPerUserPerHour` (30 por defecto) de quien creó el flujo. Ver R-3.

**Idempotencia**
- Reclamo del flujo con `QUEUED → RUNNING` (`updateMany` condicionado), sin cambios.
- Claves de cola: `sales-page-flow:<flowId>:start`, `:approval:<approvalId>` (dos clics en «Aprobar» encolan una sola tarea), `:resume:<updatedAt>` y, nuevo, `:relay:<paso>:<updatedAt>`.
- Diseño: una sola transacción condicionada a `salesPageId: null` y `RUNNING`, así que nunca se crean dos embudos por flujo.
- Redacción: `isPageCopywritten` omite las páginas ya redactadas.
- Revisión: se guarda todo en una transacción.

**Reanudación tras la aprobación**
1. `approveFlowOffer` (o la aprobación desde `/aprobaciones`) → `decideApproval` → `afterApprovalDecision` → `resumeFlowsForOffer` → `requeue`.
2. `requeue` pasa `approval` de WAITING a SUCCEEDED y conserva los demás pasos tal cual (`...step`), con `value` y `requestedBy` del paso `funnel`.
3. Se encola con la clave `approval:<id>`.
4. El job ejecuta `funnel` (forzado al tipo elegido), `design` ×N, `copy` ×N y `review` ×N, con relevo entre pasos si hiciera falta.
5. Si algo falla, «Reanudar» pasa el paso FAILED a PENDING sin tocar `value` ni `requestedBy`. El diseño se repite completo (no se creó nada); la redacción continúa por la página siguiente.

## 6. Orden de implementación

Cada paso deja `npm run typecheck`, ESLint y Vitest en verde.

1. **Plantillas y pasos.** `funnelTemplateKeySchema` y `MAX_FUNNEL_STEPS` en `templates.ts`; `requestedBy` e `initialSteps(options?)` en `steps.ts`. Pruebas puras de `readSteps` y `setStep` con `requestedBy`.
2. **Recomendador v2.** `requestedTemplate`, `mock`, `normalize`, `check` e instrucciones. Ajustar `tests/ai.test.ts`.
3. **Diseñador v5.** `gracias`, `funnelStep`, reglas de THANK_YOU e instrucciones. Ajustar `tests/ai.test.ts` y `tests/agents.test.ts`.
4. **`insertFunnelFromTemplate` con `FunnelLayouts`** y adaptación **en el mismo commit** de `runDesignStep`, de momento con la disposición de la principal y `null` en las demás. El comportamiento es idéntico al actual y las pruebas existentes pasan.
5. **Servicio: tipo elegido.** `flowStartSchema`, `startSalesPageFlow` (auditoría y `productId` en la respuesta), `runFunnelStep` con `requestedTemplate`, y la corrección de `value` en el bucle. Pruebas: tipo elegido, no recomendado, inválido, flujo activo y conservación al reanudar.
6. **Servicio: diseño por página y progreso.** Bucle del diseñador, `reportProgress` en `design`, `copy` y `review`, y nota de corchetes residuales. Pruebas: 3 ejecuciones, reglas de THANK_YOU, fallo en la segunda página, progreso y ausencia de corchetes.
7. **Relevo.** `budget.ts`, el parámetro `budget` y el registro del job. Pruebas: `shouldRelay`, peor caso por plantilla y relevo forzado con `clock`.
8. **Vista.** `pages`, `funnelTemplateName` y `funnelTemplateSource` en `SalesPageFlowView`, y la pantalla del flujo (tipo, lista de páginas, `?existente=1`).
9. **Acción y formulario.** `startSalesPageFlowAction` ampliada, `agents-launch.tsx` y `TabNav` en `/embudos/nuevo`.
10. **Documentación.** `docs/ARCHITECTURE.md` §5. Después, `npm run build` y una prueba manual con el worker (`npm run worker -- --once`) y el proveedor simulado sobre datos TEST.

## 7. Plan de pruebas (Vitest, proveedor simulado)

Todas usan `createTestTenant()` y la base de pruebas. No hace falta red: sin credenciales, `selectProvider` elige `mock`. Los fallos se fuerzan con `deps.provider`, un envoltorio de `mockProvider` que inspecciona `req.messages[0].content`.

**`tests/sales-page-flow.test.ts`**

| Caso | CA |
|---|---|
| Tipo elegido: `startSalesPageFlow({ productId, funnelTemplate: "captacion-venta-gracias" })` deja `funnel` en PENDING con `value` y `requestedBy: "user"`, y la auditoría `sales_page_flow.start` lleva `metadata.funnelTemplate`. | CA-3 |
| Tipo inválido (`"upsell"`) → `ValidationError` con `fieldErrors.funnelTemplate` y 0 `SalesPageFlow`. VIEWER → `ForbiddenError` y 0 flujos. Otra organización → `NotFoundError`. | CA-2, CA-5, CA-19 |
| Flujo activo: un segundo inicio con otro tipo devuelve `existing: true`, el mismo `flowId` y el `value` sin cambios. | CA-4 |
| Producto DIGITAL sin ofertas: la primera pasada termina en WAITING_APPROVAL y no hay `Funnel` ni `SalesPage`. Tras `approveFlowOffer` (OWNER) y otra pasada: SUCCEEDED, `funnel.value` conservado, 3 páginas OPTIN/SALES/THANK_YOU en DRAFT con `offerId` de la oferta aprobada. | CA-6, CA-7, CA-8 |
| Diseño por página: 3 `AgentRun` de `page-designer` con el `correlationId` del flujo; la tercera con `input.allowedTemplates = ["gracias"]`; en la página de gracias no hay ninguna sección LEAD_FORM ni PRICING activa. | CA-9 |
| Sin corchetes: después de `copy`, ninguna sección activa de `COPY_SECTION_TYPES` cumple `hasPlaceholder` en título, cuerpo, elementos o botón, y todas tienen `content.agentRunId`. | CA-10 |
| Tipo no recomendado (`producto-fisico-gracias` con DIGITAL) → SUCCEEDED, con «No es el tipo recomendado» en el mensaje de `funnel`. | CA-11 |
| Oferta aprobada previa → `offer` y `approval` en SKIPPED y SUCCEEDED en una sola pasada. | CA-12 |
| Reanudar antes de aprobar → `PolicyError` «La oferta todavía no tiene una versión aprobada…». | CA-13 |
| Fallo del diseñador en la segunda página (el envoltorio lanza `AiProviderError("AUTH")` cuando el mensaje contiene `"venta-completa"`): `design` FAILED con «Venta:» en `error`, flujo FAILED y 0 `Funnel` y 0 `SalesPage` del producto. `resumeSalesPageFlow` y una pasada con el mock → 3 páginas, y `funnel.value` y `requestedBy` conservados. | CA-14 |
| Progreso: un envoltorio lee el flujo en la segunda llamada del diseñador y del copywriter, y `message` cumple `/^Página 2 de 3: «.+»…$/`. | CA-15 |
| Cancelación durante el diseño: un envoltorio cancela en la segunda página, el flujo queda CANCELLED, 0 páginas y ningún paso sobrescrito. | R-8 |
| Simulado: `flow.simulated`, cada paso ejecutado y cada `SalesPage.simulated` son `true`. | CA-17 |
| Seguridad de salida: todas las páginas en DRAFT, 0 `PublishRequest`, 0 campañas, y ningún `ctaUrl` que empiece por `http`. | CA-18 |
| Regresión: `startSalesPageFlow({ productId })` sin tipo sigue eligiendo con el recomendador (`requestedBy` ausente, `funnelTemplateSource: "agent"`). Un flujo de cinco pasos se sigue leyendo. | CA-20 |
| Vista: `getSalesPageFlow` devuelve `pages` (3, en orden, con `kind` y `simulated`) y `funnelTemplateSource: "user"`. | CA-16 |
| Relevo: `shouldRelay` (tabla de casos). Para cada `FUNNEL_TEMPLATES` y cada paso, `stepWorstCaseMs ≤ SALES_PAGE_FLOW_TIMEOUT_MS − RELAY_MARGIN_MS`. Con `budget.clock` que avanza 800 s tras el paso `funnel`, el flujo queda QUEUED, existe un `Job` pendiente con clave `relay:design:…` y otra llamada termina el flujo. | R-6 |

**`tests/ai.test.ts`**
- La entrada de `page-designer` y de `funnel-planner` en «las salidas simuladas cumplen su esquema»: añadir variantes con `requestedTemplate` y con `allowedTemplates: ["gracias"]` más `funnelStep`.
- Recomendador:
  - `mock` devuelve `requestedTemplate`;
  - `normalize` corrige otra clave a la elegida;
  - `check` rechaza una clave distinta de la elegida y acepta la elegida aunque no sea del tipo de producto.
- Diseñador con `gracias`:
  - `normalize` desactiva CTA sin `nextKind` y lo deja activo con `nextKind`;
  - fuerza HERO;
  - `check` señala LEAD_FORM o PRICING activas (con secciones inyectadas).

**`tests/agents.test.ts`**
- Sin `allowedTemplates`, `check` sigue rechazando `gracias` (prueba existente).
- Con `allowedTemplates: ["gracias"]`, la salida del mock pasa `check`.

**`tests/jobs.test.ts`**
- El tipo `sales-page.flow` tiene `defaults.timeoutMs === SALES_PAGE_FLOW_TIMEOUT_MS`.

## 8. Riesgos y cómo probarlos

| # | Riesgo | Mitigación | Cómo probarlo |
|---|---|---|---|
| R-1 | Se borra el tipo elegido: `setStep` elimina los campos `undefined` y un SKIPPED de `funnel` no devuelve `value`. | `value` solo entra en el parche si viene definido. `requestedBy` nunca entra en el parche. | Casos CA-14 (reanudar) y la regresión de §7; prueba pura de `setStep`. |
| R-2 | Organizaciones con instrucciones antiguas activas (recomendador v1, diseñador v4) ignoran las reglas nuevas. | Las reglas viven en `normalize` y `check` (código). Se documenta que hay que importar y activar las v2 y v5 desde Agentes. | `tests/agents.test.ts`: crear una v1 activa del recomendador y ejecutar con `requestedTemplate`: la salida coincide con la elegida. |
| R-3 | Más ejecuciones: el límite por hora (30) y el presupuesto se agotan antes. Un fallo en la página 2 desperdicia la ejecución de la página 1. | Límite de 3 páginas. Error legible con el nombre de la página. «Reanudar» cuando haya cupo. El formulario avisa del consumo. | Prueba con `aiRunsPerUserPerHour` bajo: `design` FAILED, mensaje de límite y 0 páginas. |
| R-4 | Timeout del job (900 s) con proveedores lentos; el handler sigue escribiendo tras el timeout. | Relevo entre pasos con peor caso calculado de `limits`. Una prueba garantiza que cada paso cabe solo. | Pruebas de relevo y de peor caso por plantilla (§7). |
| R-5 | Corchetes residuales con un proveedor real (el copywriter no devuelve `items` y se conservan los de la plantilla). | Nota en el mensaje de `copy`. `pagePublishProblems` ya impide publicar con corchetes. No se cambia `generateWithCopywriter` (fuera de alcance: camino manual). | CA-10 con el mock. Prueba con un proveedor que devuelve `items: []`: el mensaje incluye «conservan texto de guía». |
| R-6 | Escrituras de progreso que pisan una cancelación o una reanudación concurrente. | `updateMany` condicionado a `RUNNING`; si `count === 0` se aborta el paso sin escribir. | Caso de cancelación durante el diseño (§7). |
| R-7 | Cambio de firma de `insertFunnelFromTemplate`. | Un solo llamador, adaptado en el mismo paso (§6, paso 4). | `npm run typecheck` y las pruebas actuales de embudos del flujo (`producto físico…`, `servicio…`). |
| R-8 | Selección de camino: un usuario sin `ai:run` fuerza `?modo=ia` o envía la acción a mano. | `modo` se ignora sin `canAgents`. El servicio vuelve a comprobar los permisos. | Prueba de servicio con VIEWER y MEMBER sin `ai:run` (CA-2). Revisión manual de la página. |
| R-9 | Accesibilidad y móvil (390 px): la `TabNav` con etiquetas largas y las tarjetas. | `TabNav` ya desplaza con `fade`. `RadioCardsField` tiene una columna en móvil. Las opciones son radios nativos con etiqueta. | Revisión manual con teclado (Tab, flechas y Enter) y a 390 px: sin desbordamiento. |
| R-10 | Un flujo antiguo en curso durante el despliegue (pasos sin `requestedBy`). | Se lee como «recomendado por la IA». El diseño por página se aplica también a él al llegar a `design`, porque usa el mismo `plan`. | Prueba: flujo creado con `initialSteps()` y avanzado: 3 diseños. |
