# Arquitectura: eliminar, archivar y restaurar campañas

Fecha: 2026-10-25 · Entrada: `01-especificacion.md` · Sin migraciones.

## Decisión

**Copiar el patrón de borrado y acciones en bloque que ya usan Páginas y Embudos**, sin abstracciones nuevas en el servidor. Todo vive en el módulo de campañas:

- Un **calculador de motivos** `campaignDeletionBlockers`, equivalente a `pageDeletionBlockers` (`src/server/modules/sales-pages/service.ts:747`). Usa conteos `_count` con `where` y no carga filas.
- Un **borrado transaccional** `deleteCampaign`, equivalente a `deleteSalesPage` (`sales-pages/service.ts:783`) y a `deleteFunnel` (`src/server/modules/funnels/service.ts:338`). Dentro de la misma `db.$transaction` vuelve a calcular los motivos, borra los eventos que no son REAL, borra la campaña y audita.
- Una **acción en bloque** `bulkCampaigns`, equivalente a `bulkSalesPages` (`sales-pages/service.ts:816`) y a `bulkFunnels` (`funnels/service.ts:368`):
  - `idList` admite como máximo 100 ids;
  - elimina los ids duplicados;
  - aplica las acciones una a una, cada campaña en su propia transacción;
  - captura solo `PolicyError` y `NotFoundError` como omisiones.

  Del patrón de páginas se copia también el prefijo condicional `error.message.startsWith("«")`, porque los motivos de borrado ya empiezan por «Nombre». `bulkFunnels` no lo tiene y los motivos saldrían con el nombre repetido.
- **Restaurar** no necesita función nueva: basta con la transición `ARCHIVED → DRAFT` en `TRANSITIONS` y la ruta existente `changeCampaignStatus`. Esa ruta ya comprueba `assertHuman`, usa `updateMany` con el estado previo para controlar la concurrencia y audita `campaign.status` con riesgo 2.
- **Interfaz**: reproduce `src/app/(app)/paginas/page.tsx`:
  - `ActionForm` envolviendo la tabla;
  - casillas `ids` y `SelectAllCheckbox`;
  - barra «Con las marcadas:»;
  - botones `SubmitButton name="intent" value="accion:id"` con `confirm` y `{n}`.

  En la ficha se reproduce el botón «Eliminar» de `src/app/(app)/paginas/[id]/page.tsx:325-329`.
- **Mejora compartida**: la casilla de fila ya está copiada en `paginas/page.tsx` y `embudos/page.tsx`, y con campañas serían tres copias. Se extrae a `RowCheckbox` en `src/components/form.tsx`. El cambio es aditivo.

**Alternativas descartadas:**

- Servicio genérico de «borrado en bloque» para todos los módulos: cada módulo tiene reglas y auditoría distintas, y abstraerlo ahora añade riesgo sin beneficio.
- Borrado lógico (`deletedAt`): exige una migración y duplica lo que ya hace el archivado.
- Guardar el estado anterior al archivar para restaurarlo: exige una migración (S-4). Queda fuera de alcance.
- Una sola transacción para todo el bloque: un fallo revertiría también las campañas válidas, y `bulkFunnels` y `bulkSalesPages` ya aplican una a una.
- Borrar en cascada los pedidos y gastos TEST/DEMO: oculta datos financieros de prueba que otras pantallas usan. Se dejan sin campaña (`SetNull`), como fija S-3.

## Mapa de cambios

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/components/form.tsx` | modificado | Nuevo `RowCheckbox({ value, label })`: casilla `name="ids"` con la clase que hoy se repite. Es aditivo. |
| `src/server/modules/campaigns/service.ts` | modificado | `ARCHIVED: ["DRAFT"]` en `TRANSITIONS`. Mensaje específico al archivar desde ACTIVE/PAUSED en `changeCampaignStatus`. Funciones nuevas: `campaignDeletionBlockers`, `campaignDeletionState`, `deleteCampaign`, `campaignBulkSchema` y `bulkCampaigns`. `setVariantStatus` rechaza las campañas archivadas. Nuevos imports: `Tx` de `@/server/db`, `idList` y `BulkResult` de `@/server/validation`, `parseListInput` de `@/server/errors`. |
| `src/app/(app)/campanas/actions.ts` | modificado | Nuevas `deleteCampaignAction` y `bulkCampaignsAction`. `changeCampaignStatusAction` devuelve un mensaje según el destino. |
| `src/app/(app)/campanas/page.tsx` | modificado | Casillas, `SelectAllCheckbox`, `ActionForm` y barra «Con las marcadas:». Acciones por fila. `hideBelow` en las columnas secundarias. Filtro «Sin archivar». Fuera el ternario muerto del `EmptyState`. |
| `src/app/(app)/campanas/[id]/page.tsx` | modificado | Entrada `DRAFT` en `STATUS_ACTION`, que pasa a tener el tipo `Record<CampaignStatus, …>` para quitar `!`. Tarjeta «Eliminar campaña», o lista de motivos si no se puede borrar. Las variantes de una campaña archivada ocultan Aprobar, Archivar y Editar. |
| `src/app/(app)/paginas/page.tsx` | modificado (opcional, paso 7) | Usa `RowCheckbox` y quita la constante `CHECKBOX`. El resultado visual es el mismo. |
| `src/app/(app)/embudos/page.tsx` | modificado (opcional, paso 7) | Usa `RowCheckbox`. El resultado visual es el mismo. |
| `tests/campaigns.test.ts` | modificado | Casos del punto 16 de la especificación. |

No se tocan `prisma/schema.prisma`, `src/app/globals.css`, `src/components/ui.tsx` (`Th` y `Td` ya aceptan `hideBelow`), `src/components/shell/*`, `agents/registry.ts` ni `jobs/registry.ts`.

## Contratos

### Servicio `src/server/modules/campaigns/service.ts`

```ts
// Transiciones: ARCHIVED → DRAFT (restaurar).
const TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = { …, ARCHIVED: ["DRAFT"] };

// Sin cambio de firma. Nuevo: si target === "ARCHIVED" y current.status es ACTIVE o PAUSED →
// PolicyError("Está en marcha: márcala como terminada antes de archivarla.")
export async function changeCampaignStatus(ctx: TenantContext, campaignId: string, status: string): Promise<void>;

/** Motivos en español (vacío si se puede borrar). Filtra por organizationId. Sin assertCan: es interna. */
export async function campaignDeletionBlockers(ctx: TenantContext, campaignIds: string[], client: Tx = db): Promise<string[]>;

/** Para la ficha. assertCan(ctx, "data:read"); NotFoundError si la campaña no es de la organización. */
export async function campaignDeletionState(ctx: TenantContext, campaignId: string): Promise<{ deletable: boolean; reasons: string[] }>;

/** assertCan "data:write" + assertHuman(ctx, "eliminar una campaña"). Todo en una transacción. */
export async function deleteCampaign(ctx: TenantContext, campaignId: string): Promise<{ name: string }>;

export const campaignBulkSchema: z.ZodObject<{
  intent: z.ZodEnum<["archive", "restore", "delete"]>; // { error: "Acción no válida." }
  ids: ReturnType<typeof idList>;                     // idList("Marca al menos una campaña.")
}>;

export async function bulkCampaigns(ctx: TenantContext, raw: unknown): Promise<BulkResult & { intent: "archive" | "restore" | "delete" }>;
```

**`campaignDeletionBlockers`.** Hace una sola consulta `tx.campaign.findMany`:

- `where: { id: { in: campaignIds }, organizationId }`;
- `select`: `name`, `status` y estos `_count`:
  - `orders` con `{ dataOrigin: "REAL" }`;
  - `expenses` con `{ dataOrigin: "REAL" }`;
  - `events` con `{ dataOrigin: "REAL" }`;
  - `variants` con `{ OR: [{ impressions: { not: null } }, { clicks: { not: null } }, { conversions: { not: null } }] }`.

Cada campaña puede dar como máximo dos motivos, siempre empezando por «Nombre». En la ficha se muestran los dos para que la persona sepa todo lo que le falta.

1. **Motivo de estado:**
   - ACTIVE o PAUSED: `«X» está en marcha: márcala como terminada y archívala antes de eliminarla.`;
   - COMPLETED: `«X» está terminada: archívala antes de eliminarla.`.
2. **Motivo de datos.** Une en una frase los conceptos con conteo mayor que 0, con este formato: `«X» tiene pedidos reales, gastos reales, visitas o eventos reales y resultados registrados en sus variantes: archívala para conservar el historial.`

Si `campaignIds` está vacío devuelve `[]`, como `pageDeletionBlockers`.

**`deleteCampaign`.** Hace estos pasos dentro de `db.$transaction(async (tx) => …)`:

1. `tx.campaign.findFirst({ where: { id, organizationId } })`. Si no existe, `NotFoundError("La campaña")`.
2. `campaignDeletionBlockers(ctx, [id], tx)`. Si hay motivos, `PolicyError(reasons.join(" "))`.
3. Cuenta `variants`, los pedidos con `dataOrigin: { not: "REAL" }` (`unlinkedTestOrders`) y los gastos con `dataOrigin: { not: "REAL" }` (`unlinkedTestExpenses`), todo con `organizationId` y `campaignId`.
4. `tx.analyticsEvent.deleteMany({ where: { campaignId: id, organizationId, dataOrigin: { not: "REAL" } } })`.
5. `tx.campaign.deleteMany({ where: { id, organizationId } })`. Si `count === 0`, `PolicyError("La campaña cambió mientras tanto. Recarga la página.")`. Las variantes caen en cascada y la base de datos pone a null el campo de los pedidos y gastos.
6. `audit(ctx, { action: "campaign.delete", entityType: "Campaign", entityId: id, riskLevel: 2, metadata: { name, status, channel, budget: budget?.toFixed(2) ?? null, currency, variants, unlinkedTestOrders, unlinkedTestExpenses } }, tx)`.

**`bulkCampaigns`.** Es una copia literal de `bulkSalesPages`, con estas diferencias:

- `ForbiddenError("Solo una persona puede cambiar varias campañas a la vez.")`;
- carga `{ id, name, status }` filtrando por `organizationId`;
- un id ausente se omite con «Una campaña ya no existe.»;
- `delete` llama a `deleteCampaign`;
- `archive` llama a `changeCampaignStatus(…, "ARCHIVED")`;
- `restore`: si `status !== "ARCHIVED"`, lanza `PolicyError("Solo se restauran campañas archivadas.")`; si no, llama a `changeCampaignStatus(…, "DRAFT")`;
- omisión: `error.message.startsWith("«") ? error.message : «${name}»: ${error.message}`.

**`setVariantStatus`.** No cambia de firma. Antes de `findVariant` llama a `findCampaign(ctx, campaignId)`. Si la campaña está ARCHIVED, lanza `PolicyError("La campaña está archivada.")`.

### Acciones `src/app/(app)/campanas/actions.ts`

```ts
export async function deleteCampaignAction(campaignId: string, _prev: ActionState, formData: FormData): Promise<ActionState>;
// requireTenant → runAction(formData, deleteCampaign + revalidatePath /campanas, /pedidos, /gastos, /paginas)
// → si state.ok, redirect("/campanas") FUERA de runAction (como deleteSalesPageAction; la guía de redirect
//   de Next 16 exige llamarlo fuera del try).

export async function bulkCampaignsAction(_prev: ActionState, formData: FormData): Promise<ActionState>;
// bulkCampaigns(tenant, bulkInput(formData)); revalidatePath("/campanas") y, si intent === "delete",
// también /pedidos, /gastos y /paginas; bulkMessage(result, ["campaña", "campañas"], verb[result.intent]).
```

`changeCampaignStatusAction` mantiene su firma. Su mensaje pasa a depender del destino:

- `DRAFT`: «Campaña restaurada como borrador.»;
- `ARCHIVED`: «Campaña archivada.»;
- resto: «Estado actualizado.».

### Componentes

```ts
// src/components/form.tsx (nuevo, aditivo)
export function RowCheckbox({ value, label }: { value: string; label: string }): JSX.Element;
// <input type="checkbox" name="ids" value={value} aria-label={label} className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-brand-600" />
```

No se modifica ninguna prop existente de `ActionForm`, `SubmitButton`, `SelectAllCheckbox`, `Th` ni `Td`.

**Compatibilidad hacia atrás:** total. Los únicos cambios de comportamiento son estos:

- `ARCHIVED` deja de ser un estado final. La prueba `tests/campaigns.test.ts:60-82` sigue pasando, porque no prueba transiciones desde ARCHIVED.
- `setVariantStatus` rechaza las campañas archivadas. Ninguna llamada actual lo hace con éxito desde la interfaz una vez aplicado el paso 5.

No hay archivos que adaptar por fuerza.

## Datos y seguridad

- **Esquema:** sin cambios ni migración. Lo que hace falta ya está:
  - `ContentVariant.campaign`: `onDelete: Cascade`;
  - `Order`, `Expense` y `AnalyticsEvent`: `onDelete: SetNull`;
  - nada referencia a `ContentVariant`;
  - no hay aprobaciones con `entityType: "Campaign"`, así que no hay nada que cancelar, a diferencia de `deletePagesTx`.
- **Permisos:**
  - `deleteCampaign` y `bulkCampaigns`: `assertCan(ctx, "data:write")` y `actorType === "USER"` (`ForbiddenError`);
  - `changeCampaignStatus` ya los tiene;
  - `campaignDeletionState`: `assertCan(ctx, "data:read")`;
  - la interfaz solo dibuja los controles con `can(tenant, "data:write")`.

  Los agentes tienen `data:write` (`src/server/permissions.ts:29`), así que la comprobación de persona es la barrera real. No se registra nada en `agents/registry.ts` ni en `jobs/registry.ts`.
- **Auditoría** en la misma transacción:
  - `campaign.delete`, riesgo 2, con los metadatos de arriba;
  - restaurar y archivar usan `campaign.status`, riesgo 2, con `from` y `to`;
  - el bloque audita cada elemento por separado, igual que las páginas.
- **REAL/TEST/DEMO:**
  - los motivos solo cuentan datos `REAL`;
  - el borrado solo elimina los eventos con `dataOrigin: { not: "REAL" }`;
  - nunca se borran pedidos ni gastos;
  - las variantes con resultados manuales cuentan como reales (S-2).
- **Multiorganización:** todas las consultas nuevas llevan `organizationId`. El borrado usa `deleteMany` con `organizationId` en lugar de `delete({ where: { id } })`, como defensa adicional.
- **Dinero:** `budget` va a la auditoría como `Decimal.toFixed(2)`, nunca como `number`.
- **Render:** sin `Date.now()`. La ficha recibe `{ deletable, reasons }` del servicio.

## Orden de implementación

La app debe compilar después de cada paso. Antes de cerrar cada uno hay que ejecutar `npm run typecheck`.

1. **Servicio: restaurar y mensaje de en marcha.**
   - `ARCHIVED: ["DRAFT"]` en `TRANSITIONS`;
   - mensaje específico en `changeCampaignStatus`;
   - en la ficha, `STATUS_ACTION` pasa a `Record<CampaignStatus, …>` con `DRAFT: { label: "Restaurar como borrador" }`, en el mismo paso, para no abrir la ventana en que la ficha falla;
   - mensaje de `changeCampaignStatusAction` según el destino;
   - pruebas: restaurar y archivar desde ACTIVE.
2. **Servicio: bloqueo de variantes.** `setVariantStatus` rechaza las campañas archivadas. En la ficha se ocultan Aprobar, Archivar y Editar si `campaign.status === "ARCHIVED"`. Prueba asociada.
3. **Servicio: motivos y borrado.** `campaignDeletionBlockers`, `campaignDeletionState` y `deleteCampaign`, con las pruebas de borrado correcto y de cada bloqueo, agente, VIEWER y otra organización.
4. **Servicio: bloque.** `campaignBulkSchema` y `bulkCampaigns`, con las pruebas de bloque mixto, más de 100 ids, cero ids, agente y otra organización.
5. **Acciones y ficha.**
   - `deleteCampaignAction`;
   - tarjeta «Eliminar campaña», o motivos y recomendación de archivar, solo con `canWrite`, usando `campaignDeletionState` dentro del `Promise.all` existente.
6. **Componente y lista.**
   - `RowCheckbox` en `form.tsx`;
   - `bulkCampaignsAction`;
   - lista con casillas, barra, acciones por fila, `hideBelow`, «Sin archivar» y el `EmptyState` limpio.
7. **(Opcional)** Usar `RowCheckbox` en `paginas/page.tsx` y `embudos/page.tsx`.
8. **Cierre:**
   - `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run`;
   - `npm run build`;
   - capturas a 390 px y en escritorio de `/campanas`, `/campanas?status=ARCHIVED` y la ficha.

## Riesgos y cómo probarlos

| Riesgo | Mitigación | Prueba |
|---|---|---|
| Borrar historial real | Motivos recalculados con `tx` dentro de la transacción del borrado. Solo se borran eventos que no son REAL. | Vitest: un caso por bloqueo (pedido, gasto y evento REAL, y variante con `impressions`). Tras el `PolicyError`, la campaña y sus filas siguen existiendo. |
| Carrera: llega un pedido REAL entre la comprobación y el borrado | Mismo nivel de garantía que `deleteFunnel` y `deleteSalesPage` (READ COMMITTED, ventana mínima dentro de la transacción). Se acepta y queda documentado. | Revisión de código: los motivos se calculan con `tx`, no con `db`. |
| Un agente borra o restaura | `assertHuman` en `deleteCampaign`, `bulkCampaigns` y `changeCampaignStatus`. | Vitest con `{ ...owner, actorType: "AGENT" }`: `ForbiddenError` en las tres. |
| VIEWER u otra organización | `assertCan(data:write)` y filtro por `organizationId`. | Vitest con `addMember(owner, "VIEWER")` y `createTestTenant()`: `ForbiddenError`, `NotFoundError` y omisión «Una campaña ya no existe.». |
| La ficha falla al añadir `ARCHIVED → DRAFT` | `STATUS_ACTION` con tipo `Record<CampaignStatus, …>`: si falta una entrada, el typecheck falla. | `npm run typecheck`. Abrir la ficha de una campaña archivada. |
| Nombre duplicado en los mensajes del bloque | Prefijo condicional `startsWith("«")` copiado de `bulkSalesPages`. | Vitest: el bloque mixto devuelve `skipped` con un solo «Nombre» por motivo. |
| Pedidos y gastos TEST que dejan de estar atribuidos | Conteo en la auditoría (`unlinkedTestOrders` y `unlinkedTestExpenses`). Se avisa en el texto de confirmación. | Vitest: tras borrar, el pedido TEST existe con `campaignId = null` y la auditoría trae los conteos. |
| A 390 px no se ven las acciones por fila (`hideBelow="sm"`, igual que en Páginas) | La barra en bloque sigue visible en móvil y la ficha tiene todas las acciones. | Captura a 390 px: sin desplazamiento horizontal, y con casilla, Campaña, Estado y la barra visibles. |
| Restaurar una campaña que no está archivada desde el bloque | Comprobación explícita en `bulkCampaigns`, y `changeCampaignStatus` lo rechaza igualmente. | Vitest: `restore` sobre un DRAFT se omite con «Solo se restauran campañas archivadas.». |
| Lentitud con 100 campañas | Una transacción y unos pocos conteos por campaña, como en `bulkFunnels`. | Prueba manual con 100 campañas TEST, con un script en `.local/` que solo toque datos TEST. |
| `redirect` dentro de `runAction` | Se llama fuera del callback, como en `deleteSalesPageAction` y como pide `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/redirect.md`. | Manual: eliminar desde la ficha lleva a `/campanas`, y un error se muestra en el formulario sin redirigir. |
