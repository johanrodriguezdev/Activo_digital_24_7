# Arquitectura: flujo de agentes de producto a página de venta

Fecha: 2026-10-25 · Entrada: `01-especificacion.md` · Carpeta: `docs/specs/2026-10-25-flujo-pagina-venta/`

**Autorización recibida (usuario, vía coordinador):** se autoriza la migración aditiva y reversible que crea el modelo `SalesPageFlow` y el enum `SalesPageFlowStatus`, incluido un `down.sql` de referencia. Solo crea la tabla y el tipo y no toca datos existentes. Cualquier otro cambio de esquema aparece abajo como **PENDIENTE DE AUTORIZACIÓN** y no forma parte del plan.

---

## 1. Decisión

**Enfoque elegido.** Un módulo de servicio nuevo, `src/server/modules/sales-page-flow/`, gestiona una **máquina de estados persistida** en la tabla `SalesPageFlow`. Cada tramo de trabajo lo ejecuta el job `sales-page.flow` del catálogo cerrado.

- **Ejecución por tramos.**
  - El job reclama el flujo con una actualización condicional `QUEUED → RUNNING`.
  - Ejecuta en orden los pasos pendientes, cada uno con `runAgent` (a través de los servicios existentes).
  - Se detiene en uno de estos puntos:
    - la aprobación humana (`WAITING_APPROVAL`, y el job termina con éxito);
    - un fallo (`FAILED`);
    - el final (`SUCCEEDED`).
- **Reanudación.** Siempre la desencadena una persona:
  - Aprobando, desde la pantalla del flujo o desde `/aprobaciones`. En ambos casos se encola un job nuevo después de confirmar la transacción de la decisión.
  - Con el botón «Reanudar».
- **Por qué este enfoque.**
  - Respeta las capas: `src/app` no usa Prisma, cada servicio recibe un `TenantContext` y usa `assertCan` y `audit`.
  - Reutiliza sin atajos `decideApproval`, `draftOfferVersionWithAgent`, `submitOfferForApproval`, `generateWithCopywriter` y la validación de diseño.
  - No cambia `JobStatus`.
  - Cada paso es idempotente, porque se reanuda leyendo `steps` y `salesPageId`.
  - El progreso visible es una simple lectura por clave primaria, con refresco periódico en el cliente.

**Alternativas descartadas:**

- **`runFlow` de `coordinator.ts`:** no puede pausarse a la espera de una aprobación humana (S-8).
- **Estado en un `AgentRun` padre (`task-coordinator`):** es menos legible y obliga a consultar dentro de JSON. Solo tendría sentido si no se hubiera autorizado la migración.
- **Nuevo estado «en espera» en `JobStatus`:** es un cambio de esquema no autorizado y afectaría a la cola de todos los jobs.
- **Un job por paso, encadenados:** multiplica las claves de idempotencia y las carreras sin ganar visibilidad, porque `steps` ya da el detalle.
- **SSE o WebSockets para el progreso:** están fuera de alcance (S-5). `router.refresh()` cada 3 s es suficiente y no necesita infraestructura.
- **Engancharse dentro de la transacción de `decideApproval`:** encolaría trabajo aunque la decisión se revirtiera. Se engancha después de confirmar.

---

## 2. Mapa de cambios

Los componentes compartidos van primero, para que la mejora llegue a toda la app.

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/components/ui.tsx` | modificado | Nuevo componente de servidor `StepList` (lista vertical de pasos con estado, insignia, mensaje y enlace), reutilizable en cualquier proceso por pasos. Nuevo `JobResultSummary` (recuentos y notas legibles de un resultado ya interpretado). Sin cambios en los componentes existentes. |
| `src/components/auto-refresh.tsx` | nuevo | Componente cliente `AutoRefresh` que llama a `router.refresh()` (de `next/navigation`) cada `intervalMs` mientras `active` sea `true`. Limpia el intervalo al desmontarse y no hace nada con la pestaña oculta (`document.visibilityState`). Es reutilizable en `/tareas` en el futuro. |
| `src/components/form.tsx` | sin cambios | `ActionForm` y `SubmitButton` se usan tal cual en los botones nuevos. |
| `src/app/globals.css` | sin cambios previstos | `StepList` usa utilidades de Tailwind y los tonos de `Badge`. Solo si hiciera falta, se añade una clase `.step-list` para la línea vertical entre pasos (sin tocar las existentes). |
| `src/components/shell/*` | sin cambios | La pantalla del flujo cuelga de `/productos`, así que la navegación lateral no cambia. |
| `src/lib/labels.ts` | modificado | Nuevas claves `salesPageFlowStatus` (En cola, En ejecución, Esperando aprobación, Completado, Fallido, Cancelado), `salesPageFlowStep` (Oferta, Aprobación, Diseño, Redacción, Revisión) y `salesPageFlowStepStatus` (Pendiente, En ejecución, Esperando aprobación, Completado, Fallido, Omitido). |
| `prisma/schema.prisma` | modificado | Modelo `SalesPageFlow` y enum `SalesPageFlowStatus` (detalle en §4). Campos de relación inversa `salesPageFlows SalesPageFlow[]` en `Organization`, `Product`, `Offer` y `SalesPage`: solo existen en Prisma y no generan columnas SQL. |
| `prisma/migrations/<timestamp>_sales_page_flow/migration.sql` | nuevo | `CREATE TYPE`, `CREATE TABLE`, dos índices y las claves foráneas desde la tabla nueva. Lo genera `npm run db:*` (clúster del puerto 5433). |
| `prisma/migrations/<timestamp>_sales_page_flow/down.sql` | nuevo | Archivo de referencia (Prisma no lo ejecuta): `DROP TABLE "SalesPageFlow"; DROP TYPE "SalesPageFlowStatus";`. Sigue el mismo formato que `20261024223431_products_sourcing_media/down.sql`. |
| `src/server/modules/agents/types.ts` | modificado | `AgentKey` incluye `"page-designer"` y `"claims-reviewer"`. |
| `src/server/modules/agents/definitions/page-design.ts` | nuevo | `defineAgent` del diseñador: esquemas, `systemPrompt` con `SAFETY_RULES`, `mock` determinista y `check` (§3.2). |
| `src/server/modules/agents/definitions/claims-review.ts` | nuevo | `defineAgent` del revisor: esquemas, `mock` basado en `findUnsupportedClaims` y `mismatchedAmounts`, y `check` de longitudes (§3.3). |
| `src/server/modules/agents/definitions/shared.ts` | modificado | Nuevo `productDesignFactsSchema` = `productFactsSchema` más `sourcing`, `leadTimeMinDays`, `leadTimeMaxDays` y `shipsFromCountry`. Es aditivo. |
| `src/server/modules/agents/registry.ts` | modificado | Registra los dos agentes en `AGENTS`. Así aparecen en `/agentes` vía `listAgentSummaries` (CA-13). |
| `src/server/modules/sales-pages/content.ts` | modificado | `storedContentSchema.reviewWarnings: z.array(z.string().max(300)).max(10).default([])`. Se añade `reviewWarnings: []` a `EMPTY_CONTENT`. Nueva función pura `salesPageCopyBlocker(page)` que devuelve `"missing_approved_offer" \| null`, para que el job del embudo clasifique la nota sin interpretar texto. `publishProblems` no cambia. |
| `src/server/modules/sales-pages/templates.ts` | modificado | Nuevas `SALES_TEMPLATE_KEYS` (las plantillas de venta, sin `en-blanco`) y `templateSectionTypes(key)` para el `check` del diseñador. Son aditivas. |
| `src/server/modules/sales-pages/service.ts` | modificado | 1) Se extrae `insertSalesPage(ctx, input, tx, layout?)` de `createSalesPage`, que pasa a delegar en ella con la misma firma y comportamiento. 2) `updateSection`: `reviewWarnings: humanEdit ? [] : previous.reviewWarnings`. 3) `generateWithCopywriter`: `reviewWarnings: []` en cada sección redactada. 4) Nueva `applyReviewWarnings(ctx, pageId, bySection, tx?)`, con auditoría `sales_page.review`. 5) `readSalesPageForReview(ctx, pageId)` (texto de las secciones activas para el revisor). |
| `src/server/modules/offers/service.ts` | modificado | Nueva función de lectura `findFlowOfferState(ctx, productId)`, que devuelve la oferta aprobada más reciente no archivada, si no la oferta abierta más reciente, si no `null`, junto con la última versión y su aprobación. Se exporta `createOfferInTx` si hace falta crear la oferta y actualizar el flujo en la misma transacción. Las firmas existentes no cambian. |
| `src/server/modules/approvals/service.ts` | modificado | `decideApproval` devuelve `ApprovalDecisionResult` en lugar de `void` (compatible, §3.6). No importa el módulo del flujo, para evitar el ciclo. |
| `src/server/modules/sales-page-flow/steps.ts` | nuevo | Esquema Zod de `steps` (`flowStepsSchema`), `initialSteps()`, `readSteps(json)`, `setStep(steps, key, patch)` y `nextPendingStep(steps)`. Todo puro y probado con pruebas unitarias. |
| `src/server/modules/sales-page-flow/messages.ts` | nuevo | `agentFailureMessage(status, error)`: convierte `BUDGET_EXCEEDED`, `TIMED_OUT`, `FAILED` y `REJECTED_POLICY` en un texto en español, sin trazas (CA-20). |
| `src/server/modules/sales-page-flow/service.ts` | nuevo | API pública del flujo (§3.4). |
| `src/server/modules/jobs/registry.ts` | modificado | Nuevo tipo `sales-page.flow` (§3.5). En `funnel.copywrite`, cada nota pasa a ser `{ pageId, title, reason, code }`. |
| `src/server/modules/jobs/results.ts` | nuevo | Función pura `describeJobResult(type, result)`, que convierte el resultado en `{ counts, lines }` legibles. Admite las notas antiguas `string[]` (CA-25). Sin Prisma. |
| `src/server/modules/jobs/service.ts` | modificado | Nueva `latestJobFor(ctx, type, match: { funnelId } \| { flowId })`: filtra por `organizationId`, `type` y `payload` (`path`), ordena por `createdAt desc` y usa `take: 1`. Nueva `hasActiveJobFor(ctx, "sales-page.flow", flowId)`. |
| `src/app/(app)/productos/[id]/page.tsx` | modificado | Acción «Crear página de venta con IA» o «Ver el flujo en curso», según `findActiveSalesPageFlow`. Solo se muestra con `data:write`, `ai:run` y el producto no archivado. |
| `src/app/(app)/productos/[id]/pagina-ia/actions.ts` | nuevo | Acciones `startSalesPageFlowAction`, `approveFlowOfferAction`, `resumeSalesPageFlowAction` y `cancelSalesPageFlowAction`. |
| `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx` | nuevo | Pantalla del flujo: `PageHeader`, `StepList`, bloque de espera de aprobación, enlaces finales y `AutoRefresh`. |
| `src/app/(app)/productos/[id]/pagina-ia/start-button.tsx` | nuevo (opcional) | Botón con `ActionForm` y `SubmitButton`, reutilizado en la ficha del producto y en la del embudo. |
| `src/app/(app)/paginas/[id]/page.tsx` | modificado | En `SectionEditor`: un `Notice tone="yellow" title="Revisa estas afirmaciones"` con la lista de `reviewWarnings`, más una insignia «Avisos (N)» en el resumen de la sección. |
| `src/app/(app)/embudos/[id]/page.tsx` | modificado | Bloque «Redacción con IA» con `JobResultSummary` y enlaces «Crear página de venta con IA» y «Crear oferta» cuando aparece la nota `missing_approved_offer`. |
| `src/app/(app)/aprobaciones/actions.ts` | modificado | Tras `decideApproval`, llama a `afterApprovalDecision(tenant, result)`. Si esa llamada falla, no revierte la decisión y añade un aviso al estado. |
| `src/app/(app)/tareas/page.tsx` | modificado | Para `funnel.copywrite` y `sales-page.flow` usa `describeJobResult`. El resto de tipos sigue con el JSON truncado. |
| `tests/jobs.test.ts` | modificado | Casos del flujo de extremo a extremo y aserción de notas estructuradas (§6). |
| `tests/agents.test.ts` | modificado | Esquemas, `check` y mock de los dos agentes nuevos (CA-14, CA-15). |
| `tests/sales-pages.test.ts` | modificado | Se borran los `reviewWarnings` al editar una persona (CA-16). Solo se añaden casos: no se modifica ninguno existente. |
| `tests/sales-page-flow.test.ts` | nuevo | Aislamiento entre organizaciones (CA-22), un fallo forzado de un agente (CA-20), la cancelación, el caso de oferta ya aprobada (CA-5) y el de rechazo y reaprobación (CA-8). |

---

## 3. Contratos

### 3.1 Componentes compartidos

```ts
// src/components/ui.tsx (servidor, sin "use client")
export type StepState = "PENDING" | "RUNNING" | "WAITING" | "SUCCEEDED" | "FAILED" | "SKIPPED";
export function StepList(props: {
  label: string;                                  // aria-label de la <ol>
  steps: {
    key: string;
    title: string;
    state: StepState;
    stateLabel: string;                           // texto ya traducido (labels.ts)
    simulated?: boolean;                          // muestra <SimulatedBadge>
    message?: ReactNode;
    error?: string | null;                        // texto rojo, ya saneado en el servicio
    href?: { href: string; label: string } | null; // p. ej. «Ver ejecución» → /agentes/ejecuciones/<id>
  }[];
}): JSX.Element;

export function JobResultSummary(props: {
  counts: { label: string; value: number }[];
  lines: { text: string; tone?: "gray" | "yellow" | "red"; action?: ReactNode }[];
  empty?: string;
}): JSX.Element;
```

```ts
// src/components/auto-refresh.tsx
"use client";
export function AutoRefresh(props: { active: boolean; intervalMs?: number /* 3000 */ }): null;
```

- **Tonos de `StepList`.** Reutiliza `Badge` con estos tonos:
  - RUNNING: azul.
  - WAITING: amarillo.
  - SUCCEEDED: verde.
  - FAILED: rojo.
  - PENDING y SKIPPED: gris.
- **Marcado.** Es una `<ol>` con `aria-current="step"` en el paso activo y se apila en una columna a 390 px (CA-28).
- **Compatibilidad.** Todo es aditivo y no cambia ningún componente existente.

### 3.2 Agente `page-designer`

```ts
input:  { product: productDesignFactsSchema, offer: offerFactsSchema }
output: {
  template: SalesTemplateKey,                                   // z.enum(SALES_TEMPLATE_KEYS)
  sections: { type: SectionType; enabled: boolean }[],          // máx. 20
  design: { theme: ThemeKey; font: "sans" | "serif"; width: "estrecho" | "normal" | "ancho"; accent: string /* #rrggbb */ },
  rationale: string                                             // máx. 500
}
promptVersion: "page-designer@1", requiresApproval: true, allowedActions: [] (no escribe nada por sí mismo)
```

- **`check(input, output)`** devuelve violaciones en estos casos:
  - una plantilla que no está en `SALES_TEMPLATE_KEYS`;
  - un tipo de sección que no está en `templateSectionTypes(template)` o que aparece repetido;
  - `GUARANTEE` activa sin `offer.guarantee`;
  - `BONUSES` activa sin complementos en la oferta;
  - `IMAGE` o `VIDEO` activas;
  - un `design` que `designInputSchema.safeParse` rechaza.
- **Secciones omitidas.** Las secciones de la plantilla que no aparezcan en `sections` se añaden al final, desactivadas. Así ninguna sección se pierde.
- **Mock (CA-14):**
  - Plantilla según el tipo de producto: PHYSICAL → `producto-fisico`; DIGITAL → `venta-completa`; SERVICE → `venta-corta`.
  - Si `sourcing` es DROPSHIPPING o MADE_TO_ORDER, se activa `TERMS`.
  - Diseño `claro`, `sans`, `normal` con el acento por defecto.

### 3.3 Agente `claims-reviewer`

```ts
input:  { product: productFactsSchema, offer: offerFactsSchema,
          sections: { type: SectionType; title: string | null; body: string | null; items: string[]; ctaLabel: string | null }[] }
output: { warnings: { sectionType: SectionType; excerpt: string /* ≤120 */; reason: string /* ≤160 */ }[] /* ≤60 */ }
promptVersion: "claims-reviewer@1", requiresApproval: false, allowedActions: []
```

- **Mock.** Por cada sección aplica `findUnsupportedClaims(texto, allowedClaims(offer))` y `mismatchedAmounts(texto, offer.price)`. Si el texto no contiene ninguna afirmación, la lista queda vacía (CA-15).
- **Combinación.** La hace el servicio del flujo, no el agente: `mergeWarnings(modelo, deterministas)`. Agrupa por sección, elimina duplicados y recorta a 10 avisos de 300 caracteres como máximo, con el formato `«excerpt»: reason`.
- **Garantía de cobertura.** Los avisos deterministas se calculan siempre, también con proveedor real. Si el revisor falla, el paso queda FAILED (no se omite en silencio).

### 3.4 Servicio `sales-page-flow`

```ts
export type FlowStepKey = "offer" | "approval" | "design" | "copy" | "review";
export type FlowStep = { key: FlowStepKey; status: StepState; simulated: boolean;
  agentRunId?: string; message?: string; error?: string; startedAt?: string; finishedAt?: string };

export type SalesPageFlowView = {
  id: string; productId: string; productName: string;
  offerId: string | null; salesPageId: string | null;
  status: SalesPageFlowStatus; steps: FlowStep[]; simulated: boolean; error: string | null;
  interrupted: boolean;          // QUEUED/RUNNING sin job PENDING/RUNNING: se ofrece «Reanudar»
  pendingVersion: { versionId: string; valueProposition: string; customerSegment: string; price: string /* Decimal serializado */; currency: string } | null;
  pendingApprovalId: string | null;
  lastRejectionNote: string | null;
  canApprove: boolean;           // can(ctx, "approvals:decide") && ctx.actorType === "USER"
  canResume: boolean; canCancel: boolean;
  createdAt: Date; updatedAt: Date; finishedAt: Date | null;
};

startSalesPageFlow(ctx: TenantContext, raw: unknown /* { productId } */): Promise<{ flowId: string; existing: boolean }>;
findActiveSalesPageFlow(ctx, productId: string): Promise<{ id: string; status: SalesPageFlowStatus } | null>;
getSalesPageFlow(ctx, flowId: string): Promise<SalesPageFlowView>;            // NotFoundError si es de otra organización
listSalesPageFlows(ctx, raw: unknown /* { productId } */): Promise<SalesPageFlowView[]>;  // take 20
approveFlowOffer(ctx, flowId: string): Promise<void>;
resumeSalesPageFlow(ctx, flowId: string): Promise<{ jobId: string }>;
cancelSalesPageFlow(ctx, flowId: string): Promise<void>;
resumeFlowsForOffer(ctx, offerId: string): Promise<number>;                   // flujos reencolados
afterApprovalDecision(ctx, result: ApprovalDecisionResult): Promise<number>;  // filtra OfferVersion + APPROVED
runSalesPageFlowStep(ctx, flowId: string, signal: AbortSignal): Promise<FlowJobResult>;
export type FlowJobResult = { flowId: string; status: SalesPageFlowStatus; steps: { key: FlowStepKey; status: StepState; simulated: boolean }[]; notes: string[] };
```

**Permisos y auditoría por función:**

- **`startSalesPageFlow`**
  - Permisos: `assertCan(ctx, "data:write")` y `assertCan(ctx, "ai:run")`. Un producto ARCHIVED lanza `ValidationError`.
  - Dentro de la transacción:
    - Toma un bloqueo consultivo `pg_advisory_xact_lock(hashtext('sales-page-flow:' || orgId || ':' || productId))`.
    - Busca un flujo no terminal (`QUEUED`, `RUNNING` o `WAITING_APPROVAL`) y, si existe, lo devuelve con `existing: true` (CA-3).
    - Si no existe, crea el flujo y audita `sales_page_flow.start` (riesgo 1).
  - Después de confirmar: `enqueueJob(ctx, "sales-page.flow", { flowId }, { idempotencyKey: `sales-page-flow:${flowId}:start` })`.
- **`approveFlowOffer`**
  - Carga el flujo (de la organización) en `WAITING_APPROVAL` y localiza la `Approval` PENDING de `OfferVersion:offer.approve` sobre la última versión de `flow.offerId`.
  - Llama a `decideApproval(ctx, approvalId, { decision: "APPROVED" })`, que valida `approvals:decide` y `actorType === "USER"` y audita `approval.approve` (CA-6, CA-9).
  - Después llama a `resumeFlowsForOffer`.
  - No hay atajos: si `decideApproval` lanza un error, el flujo no cambia.
- **`resumeSalesPageFlow`**
  - Permisos `data:write` y `ai:run`.
  - Procede si el flujo está en `WAITING_APPROVAL` o `FAILED`, o si está interrumpido (QUEUED/RUNNING sin job activo).
  - Exige que `offerId` tenga `currentVersionId`, salvo que el paso que falló sea `offer`.
  - Hace una actualización condicional a `QUEUED`. En `steps`, el paso FAILED vuelve a PENDING y el paso `approval` pasa a SUCCEEDED si la oferta está aprobada.
  - Audita `sales_page_flow.resume` y encola con `idempotencyKey: sales-page-flow:${flowId}:resume:${flow.updatedAt.getTime()}`. La hora se obtiene en el servicio, no en el render.
- **`resumeFlowsForOffer`**
  - Busca los flujos de la organización en `WAITING_APPROVAL` con ese `offerId` y los reanuda como arriba.
  - Clave de idempotencia: `…:approval:${approvalId}` si se conoce el `approvalId`.
- **`cancelSalesPageFlow`**
  - Permiso `data:write`.
  - Pasa a `CANCELLED` desde cualquier estado no terminal o desde `FAILED`.
  - Audita `sales_page_flow.cancel` y cancela el job PENDING del flujo si existe (`cancelJob`).
  - No toca la `Approval` de la oferta (spec §7). La interfaz lo indica.
- **`runSalesPageFlowStep`** (solo desde el job; contexto SYSTEM con el rol de quien lo creó)
  1. **Reclamo.** `updateMany({ where: { id, organizationId, status: "QUEUED" }, data: { status: "RUNNING" } })`. Si no actualiza ninguna fila, devuelve el estado actual con la nota «El flujo ya estaba en curso o terminado» y no hace nada más (CA-12).
  2. **Bucle.** Recorre `nextPendingStep(steps)`. Antes de cada paso relee el estado (si es `CANCELLED`, sale) y comprueba `signal.aborted` (si lo está, el flujo pasa a `FAILED` con «Tiempo agotado»).
  3. **Paso `offer`** (S-1), con `findFlowOfferState`:
     - Hay una oferta aprobada: `offer` y `approval` se marcan SKIPPED con el mensaje «Se usa la oferta aprobada «X»» (CA-5).
     - Hay una oferta abierta con versión PENDING de aprobación: `offer` se marca SKIPPED («Ya hay una versión pendiente»).
     - Hay una oferta abierta cuya última versión tiene garantía: `offer` se marca SKIPPED («Se usa la versión registrada por una persona»). Si el estratega se ejecutara, copiaría esa garantía con un contexto SYSTEM y `assertGuaranteeByHuman` lo rechazaría.
     - Hay una oferta abierta sin garantía: se llama a `draftOfferVersionWithAgent`.
     - No hay oferta: en una transacción se crea la oferta (precio, moneda y nombre del producto; `valueProposition` = descripción del producto o «Propuesta de valor por definir»; `customerSegment` = `targetAudience` o «Público por definir»; `guarantee: null`) y se fija `flow.offerId`. Después se llama a `draftOfferVersionWithAgent`.
     - En todos los casos se guardan `agentRunId` y `simulated`.
  4. **Paso `approval`.** Llama a `submitOfferForApproval(ctx, offerId)`. Si ya hay una pendiente, `requestApproval` devuelve la existente. El paso queda WAITING, el flujo pasa a `WAITING_APPROVAL` y el job termina con éxito. **Nunca** llama a `decideApproval` (CA-9).
  5. **Paso `design`.**
     - Si `salesPageId` ya existe, el paso se marca SUCCEEDED sin crear nada.
     - Si no, ejecuta `runAgent(ctx, "page-designer", …)` y, en **una única transacción**:
       - `insertSalesPage(ctx, { kind: "SALES", title: "<producto> — venta", template, offerId, productId }, tx, { order, enabled, design })`;
       - actualiza el flujo (`salesPageId` y el paso);
       - audita.
     - Así, una caída a mitad nunca deja una página huérfana sin `salesPageId` (CA-12).
  6. **Paso `copy`.** Llama a `generateWithCopywriter(ctx, salesPageId, {})`. Un `PolicyError` (por ejemplo, la oferta se desaprobó entre medias) deja el paso en FAILED con su mensaje.
  7. **Paso `review`.** Ejecuta `readSalesPageForReview`, luego `runAgent("claims-reviewer")`, después `mergeWarnings` y por último `applyReviewWarnings`, todo en una transacción con auditoría `sales_page.review`.
  8. **Cierre.** Un agente que no termina en `SUCCEEDED` deja el paso en `FAILED` (con el texto de `agentFailureMessage`) y el flujo en `FAILED` con `error`. Los pasos siguientes quedan PENDING (CA-20). Al terminar todos los pasos, el flujo pasa a `SUCCEEDED` con `finishedAt`, y `simulated` es el OR de los pasos.
  9. **Persistencia de cada transición.** Cada cambio de `steps` se valida con `flowStepsSchema` y se guarda con `where: { id, organizationId }`.

### 3.5 Job `sales-page.flow`

```ts
"sales-page.flow": defineOrgJob({
  payload: z.object({ flowId: z.string().trim().min(1).max(64) }),   // vacío → ValidationError al encolar (CA-21)
  permission: "ai:run", schedulable: false, maxAttempts: 1, timeoutMs: 900_000,
  run: (ctx, payload, { signal }) => runSalesPageFlowStep(ctx, payload.flowId, signal),  // → FlowJobResult
})
```

- **Tiempo límite.** Es de 900 000 ms y no de 600 000, porque la suma de los tiempos máximos del estratega, el diseñador, el copywriter y el revisor puede pasar de 600 s. Si el implementador ajusta los límites de los agentes, se puede bajar.
- **`funnel.copywrite`.** Las notas pasan a ser `{ pageId: string; title: string; reason: string /* ≤300 */; code: "missing_approved_offer" | "policy" }[]`. El código lo decide `salesPageCopyBlocker(page)` antes de llamar al copywriter: con `"missing_approved_offer"` no se llama al agente; el resto de `PolicyError` se registra como `"policy"`. El recuento y la forma de `result` no cambian, así que la prueba existente (`notes` de longitud 1) sigue pasando.

### 3.6 Cambios en servicios existentes y compatibilidad

| Firma | Antes | Después | Compatibilidad |
|---|---|---|---|
| `decideApproval(ctx, id, raw)` | `Promise<void>` | `Promise<ApprovalDecisionResult>` con `{ approvalId, entityType, entityId, action, decision }` | Compatible. Los llamadores que ignoran el retorno (`aprobaciones/actions.ts` y las pruebas `sales-pages`, `offers`, `funnels`, `finance`, `conversations` y `campaigns`) no necesitan cambios. |
| `createSalesPage(ctx, raw)` | transacción propia | delega en `insertSalesPage` | Compatible: misma firma, salida y auditoría. |
| `insertSalesPage(ctx, input, tx, layout?)` | — | nueva | `layout = { order: SectionType[]; enabled: Partial<Record<SectionType, boolean>>; design: DesignInput }`. El diseño se valida con `designInputSchema` dentro de la función. |
| `SectionContent` | sin `reviewWarnings` | `reviewWarnings: string[]` (con valor por defecto `[]` al leer) | Las lecturas de JSON antiguo siguen funcionando gracias al `default`. Hay que adaptar los literales tipados `SectionContent`: `sales-pages/service.ts` (~l. 284 `updateSection` y ~l. 490 `generateWithCopywriter`) y `content.ts` (`EMPTY_CONTENT`). `templates.ts` (~l. 228) ya hace spread de `EMPTY_CONTENT`. Las pruebas `funnels`, `sales-pages` y `sales-page-view` hacen spread de `EMPTY_CONTENT` y no se tocan. |
| Notas de `funnel.copywrite` | `string[]` | `{pageId,title,reason,code}[]` | Los jobs antiguos guardados siguen con `string[]`. `describeJobResult` acepta ambos formatos (CA-25). |
| `AgentKey` | 8 claves | 10 claves | Si hay un `switch` o un `Record<AgentKey, …>` exhaustivo, `typecheck` lo detectará: se completa en el paso 2 del orden de implementación. |

### 3.7 Server Actions (`src/app/(app)/productos/[id]/pagina-ia/actions.ts`)

Todas siguen el patrón `requireTenant()` → `runAction(formData, fn)` → `formToObject` → servicio → `revalidatePath`. Para redirigir: `let target; const state = await runAction(...); if (state?.ok && target) redirect(target);`.

- **`startSalesPageFlowAction`** (campo `productId`). Redirige a `/productos/<id>/pagina-ia/<flowId>`. La usan la ficha del producto y la del embudo.
- **`approveFlowOfferAction`**, **`resumeSalesPageFlowAction`** y **`cancelSalesPageFlowAction`** (campos `flowId` y `productId`). Llaman a `revalidatePath` de la pantalla del flujo y de `/aprobaciones`.

En `aprobaciones/actions.ts`:

```ts
const result = await decideApproval(tenant, id, raw);
await afterApprovalDecision(tenant, result).catch(() => /* aviso en el estado, sin revertir */);
```

---

## 4. Datos y seguridad

### Esquema (AUTORIZADO: aditivo y reversible)

```prisma
enum SalesPageFlowStatus { QUEUED RUNNING WAITING_APPROVAL SUCCEEDED FAILED CANCELLED }

model SalesPageFlow {
  id             String              @id @default(cuid())
  organizationId String
  productId      String
  offerId        String?
  salesPageId    String?
  status         SalesPageFlowStatus @default(QUEUED)
  steps          Json
  simulated      Boolean             @default(false)
  error          String?
  createdById    String?             // id del usuario, sin FK: no se toca el modelo User
  createdAt      DateTime            @default(now())
  updatedAt      DateTime            @updatedAt
  finishedAt     DateTime?

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  product      Product      @relation(fields: [productId], references: [id], onDelete: Cascade)
  offer        Offer?       @relation(fields: [offerId], references: [id], onDelete: SetNull)
  salesPage    SalesPage?   @relation(fields: [salesPageId], references: [id], onDelete: SetNull)

  @@index([organizationId, productId])
  @@index([organizationId, status])
}
```

- **Producto con `Cascade`.** Ningún servicio borra productos (solo se archivan) y un flujo sin producto no tiene sentido. El borrado en cascada solo afecta a filas de la tabla nueva.
- **Relaciones inversas.** Los campos `salesPageFlows SalesPageFlow[]` en `Organization`, `Product`, `Offer` y `SalesPage` no generan SQL en esas tablas. Las claves foráneas viven en `SalesPageFlow`.
- **`down.sql` de referencia.** `DROP TABLE IF EXISTS "SalesPageFlow"; DROP TYPE IF EXISTS "SalesPageFlowStatus";`. No afecta a ningún dato existente (CA-29).
- **Clúster.** Solo el del proyecto, en el puerto 5433 (`npm run db:*`). El 5432 no se toca.

### PENDIENTE DE AUTORIZACIÓN (no forma parte de este plan)

- **Índice único parcial** `UNIQUE (organizationId, productId) WHERE status IN ('QUEUED','RUNNING','WAITING_APPROVAL')`. Daría una garantía en la base de datos de un solo flujo activo por producto. **Sustituto en el plan:** el bloqueo consultivo dentro de la transacción de `startSalesPageFlow`.
- **Columna `jobId` en `SalesPageFlow`.** Permitiría enlazar el job directamente. **Sustituto:** buscar en `Job.payload.flowId` con filtro por organización y tipo, y `take`.
- **Índice sobre `Job.payload->>'funnelId'`.** Solo haría falta si la consulta del diagnóstico resultara lenta. **Sustituto:** filtro por `organizationId` y `type`, orden por `createdAt desc` y `take: 1`.

### Permisos

| Operación | Requisito |
|---|---|
| Ver el botón o iniciar el flujo | `data:write` y `ai:run`; producto no archivado (CA-1) |
| Consultar el flujo | Ser miembro de la organización (filtro `organizationId`; si no, `NotFoundError`, CA-22) |
| Aprobar | `decideApproval`: `approvals:decide` (OWNER/ADMIN) y `actorType === "USER"` |
| Reanudar o cancelar | `data:write` (y además `ai:run` para reanudar, porque encola) |
| Job | `ai:run` en `enqueueJob`. Se ejecuta como SYSTEM con el rol de quien lo creó |

Ningún agente aprueba, publica, envía ni gasta dinero:

- `page-designer` y `claims-reviewer` tienen `allowedActions: []`. Las escrituras las hace el servicio con validación.
- La página queda en DRAFT y nunca se crea una `content.publish` (CA-11).
- El precio y la garantía se copian como `Decimal` de lo que registró una persona, nunca de la salida de un agente.

### Auditoría (en la misma transacción que la escritura)

- `sales_page_flow.start`, `.resume`, `.cancel`, `.finish` y `.fail` (riesgo 1).
- `offer.create` (si se crea la oferta), `offer.version.*` (servicios existentes) y `approval.request` / `approval.approve` (existentes).
- `sales_page.create` (vía `insertSalesPage`), `sales_page.generate` (existente) y `sales_page.review` (nuevo).
- `agent.run` en cada ejecución (`runAgent`).

### Origen de los datos (REAL/TEST/DEMO)

Productos, ofertas, páginas y flujos no tienen `dataOrigin`, y este plan no lo añade (sería otro cambio de esquema). `simulated` se marca en `AgentRun`, en cada paso, en el flujo y en cada sección. Las pruebas usan `DATABASE_URL_TEST` y el proveedor simulado. Los scripts de `.local/` solo deben tocar una organización de prueba.

### Contenido

- El diseñador solo devuelve claves de listas cerradas, validadas con Zod y `designInputSchema`. No hay HTML, CSS ni URLs.
- Los datos del producto y de la oferta van en `dataBlock`, con las `SAFETY_RULES`.
- Los avisos se guardan como texto plano acotado y se renderizan como texto, nunca con `dangerouslySetInnerHTML`.
- `sales-page-view.tsx` (la vista pública) no muestra `reviewWarnings`.

---

## 5. Orden de implementación

Después de cada paso se ejecuta `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run`.

1. **Esquema y migración.** Modelo, enum y relaciones inversas; `migration.sql` generado en el puerto 5433 y `down.sql` de referencia. Todavía no hay código que los use.
2. **Agentes nuevos.**
   - `productDesignFactsSchema`, `SALES_TEMPLATE_KEYS` y `templateSectionTypes`.
   - `page-design.ts` y `claims-review.ts`, registrados en `AGENTS` y `AgentKey`.
   - Pruebas en `tests/agents.test.ts` (CA-14, CA-15).
3. **`reviewWarnings`.**
   - Esquema, `EMPTY_CONTENT` y los literales de `updateSection` y `generateWithCopywriter`.
   - `applyReviewWarnings` y `readSalesPageForReview`.
   - Aviso en el editor `/paginas/[id]`.
   - Prueba de borrado al editar una persona (CA-16).
4. **Refactor sin cambio de comportamiento.**
   - Extraer `insertSalesPage(..., tx, layout?)` de `createSalesPage`. Las pruebas existentes de páginas deben pasar sin tocarlas.
   - `findFlowOfferState` en ofertas.
   - Retorno de `decideApproval`.
5. **Núcleo del flujo.**
   - `steps.ts` y `messages.ts` (puros, con pruebas unitarias).
   - `service.ts` del flujo, todavía sin job: `start` deja el flujo en QUEUED.
6. **Job `sales-page.flow`** en el registro, con la prueba de extremo a extremo en `tests/jobs.test.ts` (CA-4 → CA-6 → CA-10, CA-12, CA-21).
7. **Reanudación tras aprobar.** `afterApprovalDecision` en `aprobaciones/actions.ts`, y `tests/sales-page-flow.test.ts` (CA-7, CA-8, CA-9, CA-20, CA-22, CA-5).
8. **UI compartida.** `StepList` y `JobResultSummary` en `ui.tsx`, `AutoRefresh` y las etiquetas en `labels.ts`.
9. **UI del flujo.** Acciones, pantalla `/productos/[id]/pagina-ia/[flowId]` y botón en la ficha del producto.
10. **Diagnóstico de embudos.**
    - Notas estructuradas en `funnel.copywrite` con `salesPageCopyBlocker`.
    - `results.ts` con `describeJobResult` y sus pruebas, incluido el formato antiguo.
    - `latestJobFor`.
    - Bloque «Redacción con IA» en el embudo.
    - `/tareas` legible.
11. **Cierre.** `npm run build`, revisión a 390 px y una prueba manual con `npm run worker -- --once` en una organización TEST.

---

## 6. Riesgos y cómo probarlos

| Riesgo | Mitigación | Prueba |
|---|---|---|
| Reanudar antes de confirmar la decisión, o encolar aunque se revierta | Se llama a `afterApprovalDecision` después de que `decideApproval` termine, fuera de su transacción. Si encolar falla, la decisión se mantiene y la pantalla ofrece «Reanudar». | `tests/sales-page-flow.test.ts`: con un `decideApproval` que lanza error (rol MEMBER), no hay ningún job nuevo. Al aprobar desde la acción de `/aprobaciones` sí lo hay. |
| Contexto SYSTEM o AGENT aprobando | `approveFlowOffer` delega en `decideApproval`. El job no importa `decideApproval`. | La prueba llama a `approveFlowOffer({...owner, actorType: "SYSTEM"})` y a `({...owner, actorType: "AGENT"})`, y comprueba `ForbiddenError` (CA-9). |
| Páginas u ofertas duplicadas por reanudaciones simultáneas o por repetir el job | Reclamo condicional QUEUED→RUNNING, creación de la página y fijado de `salesPageId` en una sola transacción, y bloqueo consultivo al iniciar. | `jobs.test.ts`: `executeJob` dos veces sobre el mismo flujo terminado; se cuentan `salesPage` y `offer` (CA-12). Dos `startSalesPageFlow` seguidos devuelven el mismo `flowId` (CA-3). |
| La deduplicación de la cola devuelve un job ya terminado al reanudar | Claves de idempotencia distintas para el inicio, cada aprobación y cada reanudación (`updatedAt`). | Prueba: inicio → espera → aprobación → un job nuevo con estado PENDING (no el anterior SUCCEEDED). |
| Ciclo de imports (`jobs/registry` → flujo → `jobs/service` → `registry`) | Los usos están dentro de funciones, nunca en el nivel superior. Si `vitest` o `build` fallaran, el flujo importaría `enqueueJob` de forma dinámica (`await import`). | `npx vitest run` y `npm run build`. |
| El tiempo límite del job vence y el manejador sigue en segundo plano | Se comprueba `signal.aborted` antes de cada paso y se marca `FAILED` con «Tiempo agotado». Un flujo RUNNING sin job activo aparece como «Interrumpido» con «Reanudar». | Prueba unitaria con un `AbortController` ya abortado: el flujo termina en FAILED y los pasos siguientes en PENDING. |
| Fallo de un agente (presupuesto, tiempo, política) | `agentFailureMessage` y el estado FAILED con los pasos siguientes en PENDING. «Reanudar» repite solo el paso fallido. | Se fuerza con `deps.provider` (proveedor simulado que lanza error o devuelve una salida que no supera `check`) (CA-20). |
| Límite por hora (`aiRunsPerUserPerHour`) | Cuatro ejecuciones de profundidad 0 por flujo, a nombre de quien lo creó. Si se agota, el paso falla con un mensaje legible. | Prueba con el límite bajo en la organización de prueba: el paso FAILED muestra el mensaje en español. |
| El estratega copia una garantía en un contexto SYSTEM (`assertGuaranteeByHuman`) | Si la última versión tiene garantía, se omite el estratega y se solicita la aprobación de la versión humana. | Prueba: una oferta con garantía registrada por un OWNER deja el paso `offer` en SKIPPED y el flujo en WAITING_APPROVAL. |
| El diseñador activa secciones sin respaldo o un diseño fuera de las listas | `check` y revalidación con `designInputSchema` en `insertSalesPage`. | `agents.test.ts`: un caso por regla (CA-14). |
| El revisor real da menos cobertura que la regla actual | Siempre se combina con los avisos deterministas. `publishProblems` no cambia. | Pruebas existentes de `publishProblems` sin modificar (CA-17), más un caso con un modelo simulado que devuelve `warnings: []` sobre texto con «garantía»: el aviso aparece igualmente. |
| `reviewWarnings` rompe contenido antiguo o literales | `default([])` al leer, y `typecheck` señala los literales. | `npx vitest run` (pruebas de `sales-page-view` y `funnels` con spread de `EMPTY_CONTENT`). |
| Notas antiguas `string[]` en `/tareas` y en el embudo | `describeJobResult` acepta ambos formatos. | Prueba unitaria de `results.ts` con `["Venta: …"]` y con objetos (CA-25). |
| El refresco periódico se queda activo o carga la base de datos | `active` solo en QUEUED/RUNNING. Pausa con la pestaña oculta. Consulta por clave primaria. | Manual: con el worker parado la pantalla muestra «Necesita el proceso de trabajo en marcha» y sigue refrescándose. En WAITING_APPROVAL deja de hacer peticiones (pestaña de red) (CA-18). |
| Rendimiento de la búsqueda del último `funnel.copywrite` | Filtro por `organizationId` y `type`, más `take: 1`. Un índice sobre el payload está pendiente de autorización. | Prueba de aislamiento: un embudo de otra organización no ve el job. Revisión con `EXPLAIN` en la base de pruebas si crece. |
| Fuga entre organizaciones | Todas las consultas usan `where: { id, organizationId }`. | `tests/sales-page-flow.test.ts`: `get`, `approve`, `resume` y `cancel` con una segunda organización devuelven `NotFoundError` (CA-22). |
| APIs de Next 16 | `params` y `searchParams` como Promises; `router.refresh()` de `next/navigation` en el cliente; nada de `Date.now()` en el render; `cacheComponents: false`. | `npm run typecheck`, `npx eslint` (`react-hooks/purity`) y `npm run build`. |
