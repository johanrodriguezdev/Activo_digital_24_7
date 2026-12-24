# Arquitectura: order bump, upsell y downsell (fase 4 del embudo PAS)

Fecha: 2026-11-09 · Paso 2 (arquitectura) · Entrada: `01-especificacion.md` (CA-1 a CA-42). Revisado contra el código del árbol de trabajo (fases 1 a 3 sin confirmar) y contra `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/page.md` (`searchParams` es `Promise<…>` en páginas de servidor; se usa en D-2).

## Decisión

**Enfoque elegido.** Una entidad propia `ComplementaryOffer`, ligada a la oferta principal. La propone un agente nuevo, `offer-complements`, en un paso nuevo del flujo, `extras`. Ese paso hace una sola ejecución de IA y redacta a la vez:

- las 3 ofertas;
- el texto de la casilla del bump;
- el contenido de las 2 páginas cortas, upsell y downsell.

Las páginas se crean a partir de dos plantillas nuevas, `upsell` y `downsell`. El precio de la página no se escribe en su texto: se rellena al pintarla con el `approvedPrice` de la oferta complementaria, igual que hoy `PRICING` toma el precio de la oferta aprobada. Para conseguirlo, el servicio construye un `OfferFacts` «de precio» a partir de la oferta complementaria aprobada y lo pasa como `offer` a la vista y a `publishProblems`. Así se reutilizan la vista, la regla de importes de `mismatchedAmounts` y la regla «precio sin oferta» sin bifurcar el renderizado.

Las aprobaciones usan `requestApproval` con la acción `offer.approve` y el tipo de entidad `ComplementaryOffer` (S-3). El modo dueño único las resuelve con su interruptor de ofertas sin tocar `sole-owner-policy.ts`.

Por qué:

- **Presupuesto de tiempo.** El paso `copy` ya consume 811,5 s de 840 s, así que las páginas nuevas no caben en `design`, `copy` ni `review`. Un único agente de 2 × 120 s + 0,5 s = 240,5 s sí cabe en un paso propio.
- **Precio declarado.** El precio de la IA nunca toca el texto. No llega a la página, al texto copiable ni a las reglas de publicación sin `approvedPrice`.

**Ajustes respecto a la especificación** (mismo comportamiento observable, menos riesgo):

| # | Especificación | Arquitectura | Motivo |
|---|---|---|---|
| A-1 | `proposedPrice` numérico en la salida del agente | Cadena decimal (`/^\d{1,12}(\.\d{1,2})?$/`), que se convierte a `Decimal` con `dec()` | CA-2: ningún cálculo con `number`; se evita la coma flotante del JSON del modelo. |
| A-2 | `PRICING` de la página con el marcador «[Precio: se completa al aprobar…]», que el manejador sustituye al aprobar | `PRICING` sin importe ni marcador: el precio se rellena al pintar desde `approvedPrice`. Mientras no haya aprobación, `publishProblems` bloquea y la vista muestra «Precio pendiente de aprobación». | El manejador de la aprobación no edita el contenido de páginas, que pueden estar publicadas o editadas por una persona y tienen su propio `content.publish`. Cubre CA-13 igual. |
| A-3 | Páginas con `offerId` | Páginas `UPSELL` y `DOWNSELL` con `offerId: null`. El vínculo es `ComplementaryOffer.salesPageId` (único). | Evita que cualquier ruta existente que lee `page.offer` (CTA fija, `stickyCta`, vista pública, `mismatchedAmounts`) muestre el precio de la oferta principal (CA-13). |
| A-4 | `value` del paso con el id de los complementos | `value` = id de la oferta principal; la idempotencia se busca por `ComplementaryOffer.flowId` | `flowStepSchema.value` admite 60 caracteres como máximo: no caben 3 cuids. |

**Alternativas descartadas:**

- *Extender `offer-strategist`:* su salida y su `promptVersion` cambiarían para todas las ofertas, y su peor caso (180,5 s) sumado al de este paso tampoco cabría en el paso `offer`.
- *Redactar upsell y downsell con `copywriter` en el paso `copy`:* 5 páginas × 270,5 s superan los 840 s y obligarían a relajar la prueba de presupuesto.
- *Guardar los complementos como JSON en `OfferVersion.addOns`:* sin `Decimal`, sin estado ni aprobación por oferta y sin integridad referencial.
- *Tarea en segundo plano aparte:* el paso cabe en el presupuesto, así que no hace falta otra cola (queda para la siguiente iteración, fuera del flujo).
- *Índice único parcial `(offerId, kind) WHERE status <> 'ARCHIVED'` en SQL:* Prisma no lo representa en el esquema y `migrate dev` lo vería como deriva. La regla se impone en el servicio con un bloqueo de la fila de `Offer`.

## Mapa de cambios

### Datos

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `prisma/schema.prisma` | modificado | Enums `ComplementaryOfferKind` y `ComplementaryOfferStatus`; `SalesPageKind` + `UPSELL`, `DOWNSELL`; `SectionType` + `DECLINE`; modelo `ComplementaryOffer`; relaciones inversas en `Organization`, `Offer`, `Product`, `SalesPage` (`complementaryOffer ComplementaryOffer?`) y `SalesPageFlow`. |
| `prisma/migrations/20261109160000_complementary_offers/migration.sql` | nuevo | SQL solo aditivo (ver «Datos y seguridad»). |

### Reglas, agente y servicios

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/server/modules/offers/complementary-rules.ts` | nuevo | Funciones puras (sin BD ni `server-only`): rangos y reglas de precio, `downsellDistinctProblems`, `roundProposedPrice`, `SHAMING_DECLINE`, `declineLabelProblems`, `DEFAULT_DECLINE_LABEL`, `orderBumpCopyText`, `complementPriceFacts`, `complementWarnings`. |
| `src/server/modules/offers/complementary.ts` | nuevo | Servicio: `insertFlowComplements`, `findFlowComplements`, `hasActiveComplements`, `listComplementaryOffers`, `updateComplementaryOffer`, `submitComplementaryOffer`, `applyComplementaryOfferDecision`, `revertPendingComplement`, `archiveComplementaryOffer`. |
| `src/server/modules/agents/definitions/offer-complements.ts` | nuevo | Agente `offer-complements`: esquemas, prompt, simulado, `normalize` y `check`. |
| `src/server/modules/agents/types.ts` | modificado | `AgentKey` + `"offer-complements"`. |
| `src/server/modules/agents/registry.ts` | modificado | Registro en `AGENTS`. |
| `src/server/modules/agents/honesty.ts` | modificado | `stripKnownNames(text, names)` (O-1) y `DISCOUNT_PATTERN` (rebajado, descuento, más barato, precio especial, 2x1, segunda unidad con descuento), reutilizados por el agente y por `downsellDistinctProblems`. |
| `src/server/modules/agents/definitions/offers.ts` | modificado | `check` del copywriter: aplica `stripKnownNames` con el producto, el titular de la oferta, el embudo y `nextTitle` antes de buscar corchetes (O-1). `BUTTON_SECTIONS` y `LIST_SECTIONS` no incluyen `DECLINE`. El `systemPrompt` aclara cómo pedir espacio libre sin pedir texto (D-3), con `promptVersion` +1. |
| `src/server/modules/sales-pages/image-prompts.ts` | modificado | `TEXT_REQUEST` y `textRequestProblems` (D-3) en `imagePromptProblems` y `ratioPromptProblems`. `imageRatio("DECLINE")` no se usa: `DECLINE` va en `NO_IMAGE_SECTION_TYPES`. |
| `src/server/modules/sales-pages/content.ts` | modificado | `DECLINE` fuera de `COPY_SECTION_TYPES` y de `DEFAULT_SECTIONS`. `PublishCheckInput` gana `complement?`. `publishProblems` añade reglas para `UPSELL` y `DOWNSELL`. `salesPageCopyBlocker` devuelve `"complement_page"` para esos tipos, porque el copywriter no los redacta. |
| `src/server/modules/sales-pages/templates.ts` | modificado | Plantillas `upsell` y `downsell`. `templateSections` acepta `complementCheckoutUrl?`: «Sí, lo quiero» en `PRICING` y `DECLINE` → `NEXT_STEP_LINK`. `FUNNEL_TEMPLATES` y `MAX_FUNNEL_STEPS` no cambian. |
| `src/server/modules/sales-pages/service.ts` | modificado | `pageInclude` + `complementaryOffer`. `FUNNEL_STEP_LABEL` con `UPSELL`/`DOWNSELL` («Oferta adicional»). `funnelStepsOf` oculta el downsell salvo en la propia página. `nextFunnelStep` salta las páginas `DOWNSELL` salvo desde un `UPSELL` (CA-22). `getPublishedPage` y `pagePublishProblems` usan `complementPriceFacts` en `UPSELL`/`DOWNSELL`. Helpers en `tx`: `writeComplementCopy(ctx, pageId, copy, tx)` y `setComplementCheckout(ctx, pageId, url, tx)`. `updateSection` fuerza `ctaUrl = NEXT_STEP_LINK` en `DECLINE`. |
| `src/server/modules/funnels/service.ts` | modificado | Exporta `insertComplementSteps(ctx, tx, input)`, que inserta upsell y downsell tras la página `SALES` y renumera con `renumberSteps`. Esta función pasa a comprobar `organizationId` (hoy no lo recibe). |
| `src/server/modules/approvals/service.ts` | modificado | `HANDLERS["ComplementaryOffer:offer.approve"]`; `cancelApproval` → `revertPendingComplement`; `approvalTargets` → `/ofertas/{offerId}#complementarias`. |

### Flujo «Crear embudo con IA»

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/server/modules/sales-page-flow/steps.ts` | modificado | `FLOW_STEP_KEYS` + `"extras"`; `PRE_EXTRAS_STEP_KEYS`; `LEGACY_EXTRAS_MESSAGE`; `extrasStepFor`; `readSteps` encadena 8 → 9 pasos. |
| `src/server/modules/sales-page-flow/budget.ts` | modificado | `case "extras": return agentWorstCaseMs("offer-complements")`. Las constantes no cambian. |
| `src/server/modules/sales-page-flow/service.ts` | modificado | `runExtrasStep` y `STEP_RUNNERS.extras`. `SalesPageFlowView.complements` (resumen: cuántas hay, estados y `offerId`). |
| `src/server/modules/sales-page-flow/messages.ts` | modificado | Texto de reanudación y etiqueta del paso «Ofertas complementarias». |

### Seguimiento (D-1 y D-2)

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/server/modules/followup-sequences/schema.ts` | modificado | `timingLabel(timing, dayOffset)` (D-1, pura). |
| `src/server/modules/followup-sequences/service.ts` | modificado | `getLatestSequence(ctx, productId, opts?: { sequenceId?: string })` (D-2, compatible hacia atrás). |

### Interfaz y textos

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/lib/labels.ts` | modificado | `salesPageKind.UPSELL/DOWNSELL`, `sectionType.DECLINE` («Rechazo»), `complementaryOfferKind` («Order bump», «Upsell», «Downsell») y `complementaryOfferStatus` («Borrador», «Pendiente de aprobación», «Aprobada», «Archivada»), y la etiqueta del agente. |
| `src/components/sales-page-view.tsx` | modificado | `case "DECLINE"`: enlace de texto discreto (`text-sm underline`, color atenuado del tema; sin estilos de botón ni de alerta). `PRICING` sin oferta en `UPSELL`/`DOWNSELL` → «Precio pendiente de aprobación» (solo en la vista previa, porque la pública exige aprobación). |
| `src/components/ui.tsx` | sin cambio | Se reutilizan `Card`, `StatusBadge`, `LinkButton` y `Notice` existentes. No hace falta un componente compartido nuevo. |
| `src/app/(app)/paginas/[id]/page.tsx` | modificado | `FIELDS.DECLINE = { ctaLabelOnly: true }`; `SECTION_HINTS.DECLINE` («Lleva al siguiente paso del embudo. Usa un texto neutro, como «No, gracias»»). El editor no ofrece el campo de enlace en `DECLINE`. |
| `src/app/(app)/ofertas/[id]/page.tsx` | modificado | Tarjeta `<ComplementaryOffersCard>` con `id="complementarias"`. |
| `src/app/(app)/ofertas/[id]/complementary-offers.tsx` | nuevo | Componente de servidor de la tarjeta, con formularios (`form.tsx`) y `CopyButton`. |
| `src/app/(app)/ofertas/actions.ts` | modificado | `updateComplementAction`, `submitComplementAction`, `archiveComplementAction` (`requireTenant` → `runAction` → servicio → `revalidatePath`). |
| `src/app/(app)/productos/[id]/page.tsx` | modificado | Enlace «Ofertas complementarias» → `/ofertas/{currentOfferId}#complementarias`, si existe. |
| `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx` | modificado | Fila «Ofertas complementarias» y botón «Revisar las ofertas complementarias». «Revisar la secuencia» → `?secuencia={flow.sequence.id}` (D-2, en las líneas 113, 127 y 345). |
| `src/app/(app)/productos/[id]/seguimiento/page.tsx` | modificado | Lee `searchParams` (Promise) y usa `timingLabel` (D-1). |
| `src/app/(app)/agentes/page.tsx` | modificado | Icono y grupo del agente nuevo («Atraer y vender»). |

### Documentación y pruebas

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `docs/SECURITY_MODEL.md`, `docs/ARCHITECTURE.md`, `docs/CHANGELOG.md` | modificado | CA-42. |
| `tests/complementary-offers.test.ts` | nuevo | Reglas, agente, servicio, aprobación, páginas, multi-tenant y migración. |
| `tests/sales-page-flow.test.ts`, `tests/ai.test.ts`, `tests/agents.test.ts`, `tests/followup-sequence.test.ts`, `tests/sales-pages*.test.ts` | modificado | Ver «Plan de pruebas». |

Los componentes compartidos `globals.css`, `form.tsx` y `shell/*` no necesitan cambios. La tarjeta usa los patrones existentes: `Card`, `StatusBadge` de ofertas, `CopyButton` y los campos de `form.tsx`. Si se ve desbordamiento a 390 px (CA-32), se corrige con `min-w-0` y `break-words` en el propio componente, no en `ui.tsx`.

## Contratos

### Modelo (Prisma)

```prisma
enum ComplementaryOfferKind { ORDER_BUMP UPSELL DOWNSELL }
enum ComplementaryOfferStatus { DRAFT PENDING_APPROVAL APPROVED ARCHIVED }

model ComplementaryOffer {
  id             String                   @id @default(cuid())
  organizationId String
  offerId        String
  productId      String
  kind           ComplementaryOfferKind
  status         ComplementaryOfferStatus @default(DRAFT)
  name           String
  includes       String
  rationale      String
  price          Decimal                  @db.Decimal(14, 2)
  priceProposed  Boolean                  @default(false)
  approvedPrice  Decimal?                 @db.Decimal(14, 2)
  currency       String                   @db.VarChar(3)
  priceNote      String?
  checkoutUrl    String?
  bumpHeadline   String?
  bumpValueLine  String?
  imageBrief     String?
  imagePrompt    String?
  salesPageId    String?                  @unique
  flowId         String?
  agentRunId     String?
  simulated      Boolean                  @default(false)
  createdByType  ActorType
  createdById    String?
  approvedAt     DateTime?
  createdAt      DateTime                 @default(now())
  updatedAt      DateTime                 @updatedAt

  organization Organization   @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  offer        Offer          @relation(fields: [offerId], references: [id], onDelete: Cascade)
  product      Product        @relation(fields: [productId], references: [id], onDelete: Cascade)
  salesPage    SalesPage?     @relation(fields: [salesPageId], references: [id], onDelete: SetNull)
  flow         SalesPageFlow? @relation(fields: [flowId], references: [id], onDelete: SetNull)

  @@index([organizationId, offerId])
  @@index([organizationId, status])
  @@index([organizationId, flowId])
}
```

`createdById` no lleva FK, como en `SalesPageFlow`.

### Reglas puras (`offers/complementary-rules.ts`)

```ts
type Money = { amount: DecimalInput; currency: string };
export function orderBumpRange(main: DecimalInput): { min: Decimal; max: Decimal };           // ×0,10 y ×0,30, extremos incluidos
export function bumpPriceProblems(main: Money, bump: Money): string[];                       // CA-3
export function upsellPriceProblems(main: Money, upsell: Money): string[];                   // upsell > principal, misma moneda
export function downsellPriceProblems(upsell: Money, downsell: Money): string[];             // 0 < downsell < upsell
export function downsellDistinctProblems(up: { name: string; includes: string }, down: { name: string; includes: string; rationale?: string }): string[];
export function roundProposedPrice(value: DecimalInput, currency: string): Decimal;           // COP: 0 decimales; resto: 2
export const DEFAULT_DECLINE_LABEL = "No, gracias";
export const SHAMING_DECLINE: RegExp[];
export function declineLabelProblems(label: string | null): string[];
export function orderBumpCopyText(c: { status: ComplementaryOfferStatus; name: string; approvedPrice: DecimalInput; currency: string; bumpHeadline: string | null; bumpValueLine: string | null }): string | null;
/** OfferFacts mínimo para la vista y publishProblems; null si no está APPROVED con approvedPrice. */
export function complementPriceFacts(c: { status; name; approvedPrice; currency }): OfferFacts | null;
/** Avisos para la pantalla: el bump fuera del 10–30 % (recomendación) y las reglas duras incumplidas frente al precio actual de la principal. */
export function complementWarnings(main: Money | null, all: { kind; price; currency; name; includes }[]): Record<ComplementaryOfferKind, string[]>;
```

Todas las comparaciones usan `dec()`, `.mul()`, `.lt()` y `.gt()` de `@/lib/money`. Ninguna usa `Number(...)`.

### Servicio (`offers/complementary.ts`, `import "server-only"`)

```ts
export async function insertFlowComplements(ctx: TenantContext, tx: Tx, input: {
  offerId: string; productId: string; flowId: string; currency: string;
  runId: string; simulated: boolean; output: OfferComplementsOutput;
}): Promise<{ bump: ComplementaryOffer; upsell: ComplementaryOffer; downsell: ComplementaryOffer }>;
export async function findFlowComplements(ctx: TenantContext, flowId: string): Promise<ComplementaryOffer[]>;
export async function hasActiveComplements(ctx: TenantContext, offerId: string, tx?: Tx): Promise<boolean>;
export async function listComplementaryOffers(ctx: TenantContext, offerId: string): Promise<ComplementaryOfferView[]>; // incluye copyText, warnings y la página (id, title, status)
export async function updateComplementaryOffer(ctx: TenantContext, id: string, raw: unknown): Promise<void>;
export async function submitComplementaryOffer(ctx: TenantContext, id: string): Promise<Approval>;
export const applyComplementaryOfferDecision: DecisionHandler;
export async function revertPendingComplement(ctx: TenantContext, id: string, tx: Tx): Promise<void>;
export async function archiveComplementaryOffer(ctx: TenantContext, id: string): Promise<void>;
```

Contratos clave:

- **`insertFlowComplements`** no lleva `assertCan` propio: lo llama el flujo, que ya pasó `ai:run`, y además comprueba `data:write`.
  - Toma `SELECT … FOR UPDATE` sobre la fila de `Offer` (`tx.$queryRaw` filtrando por `organizationId`).
  - Si ya hay complementos no archivados de esa oferta, lanza `PolicyError`.
  - `price = roundProposedPrice(dec(proposedPrice))`, `priceProposed: true`, `approvedPrice: null`, `createdByType: "AGENT"`, `checkoutUrl: null`.
  - Audita `complementary_offer.create` por fila, en la misma `tx`.
- **`submitComplementaryOffer`** sigue el orden de `submitOfferForApproval`:
  1. `assertCan("data:write")`.
  2. Carga la oferta complementaria y la principal filtrando por `organizationId` (`NotFoundError` si no existen).
  3. Exige `status = DRAFT`, que la oferta principal tenga `currentVersionId` y que pasen las reglas duras: upsell > principal, downsell < upsell y distinto. El rango del bump es solo un aviso para una persona (S-4).
  4. `update status → PENDING_APPROVAL` (es un UPDATE, no un INSERT).
  5. `requestApproval(ctx, { entityType: "ComplementaryOffer", entityId, action: "offer.approve", summary }, tx, { handler: applyComplementaryOfferDecision })`.

  No envía `amount`: no es gasto y no debe consumir el tope mensual en COP de `spentThisMonthCop`. El `summary` dice: «Aprobar el {tipo} «{name}» de la oferta «{offer}» por {price} {currency} (precio propuesto por la IA | fijado por una persona). Contiene texto generado por la IA simulada.» La última frase solo aparece si la oferta es simulada.
- **`applyComplementaryOfferDecision(ctx, approval, decision, tx)`**:
  - Si `APPROVED`: vuelve a comprobar las reglas duras con el precio vigente de la principal (si fallan, `PolicyError`) y luego `update where { id, organizationId, status: PENDING_APPROVAL }` → `APPROVED`, `approvedPrice = price` y `approvedAt = new Date()`.
  - Si `REJECTED`: → `DRAFT`, `approvedPrice: null`.
  - No toca páginas (A-2).
- **`updateComplementaryOffer`** valida con Zod: `name` y `includes` (`requiredText`), `rationale`, `price` (`money`), `checkoutUrl` (`https://` sin espacios, como `funnels/service.ts:30`) y `declineLabel?`. En una sola `tx`:
  - Si cambian los datos comerciales y la oferta estaba `PENDING_APPROVAL` o `APPROVED`: `cancelPendingApprovals`, `status: DRAFT`, `approvedPrice: null`.
  - Si cambió el precio: `priceProposed: false`.
  - Si cambió el enlace, y la página asociada no está publicada: `setComplementCheckout`. Si está publicada, se aplica la regla existente de edición de páginas publicadas.
  - Audita `complementary_offer.update`.

  Cambiar solo `checkoutUrl` no reabre la aprobación del precio.
- **`archiveComplementaryOffer`** cancela solicitudes pendientes, pasa a `ARCHIVED` y audita. La página no se borra.

Compatibilidad: todo es nuevo salvo `getLatestSequence` (parámetro opcional) y `templateSections`/`publishProblems` (campos opcionales). No rompe ningún uso existente.

### Agente (`agents/definitions/offer-complements.ts`)

- `key: "offer-complements"`, `name: "Estratega de ofertas complementarias"`, `allowedActions: ["content.draft"]`, `requiresApproval: true`, `promptVersion: 1`, `limits: { maxOutputTokens: 6000, minOutputTokens: 1200, timeoutMs: 120_000, maxAttempts: 2 }`.
- **`inputSchema`:** `product: productDesignFactsSchema` (sin `SERVICE`: `type: z.enum(["DIGITAL", "PHYSICAL"])`), `offer: offerFactsSchema.extend({ name: z.string().max(200), purchaseConditions: z.string().max(4000).nullable() })` y `accent` opcional.
- **`outputSchema`** (sin campos de enlace, garantía, bono ni descuento; CA-8):

```ts
const proposal = { name: z.string(), includes: z.string(), rationale: z.string(), proposedPrice: z.string(), priceNote: z.string() };
const pageCopy = z.object({
  headline: z.string(), whyNow: z.string(), includesItems: z.array(z.string()).min(2).max(6),
  sections: z.array(z.object({ type: z.enum(["HERO", "VALUE_PROPOSITION", "FEATURES"]), imageBrief: z.string(), imagePrompt: z.string() })).length(3),
});
z.object({
  orderBump: z.object({ ...proposal, headline: z.string(), valueLine: z.string(), imageBrief: z.string(), imagePrompt: z.string() }),
  upsell: z.object({ ...proposal, page: pageCopy }),
  downsell: z.object({ ...proposal, differsFromUpsell: z.string(), page: pageCopy }),
})
```

- **`systemPrompt`** (`BUSINESS_CONTEXT` + rol), con las reglas que pide CA-11:
  - bump «se usa con el producto», 10–30 % del precio principal;
  - upsell de mayor valor, «siguiente paso lógico»;
  - downsell solo tras rechazar el upsell, más simple y más barato, «nunca el mismo producto rebajado»;
  - catálogos DIGITAL y PHYSICAL de `variantes-producto.md`;
  - cuotas solo si `offer.purchaseConditions` las menciona.

  Prohíbe descuentos, bonos, garantías, urgencia, testimonios, cifras de resultados, enlaces y la «segunda unidad con descuento». El precio va solo en `proposedPrice`; los prompts de imagen, en inglés y sin pedir texto.
- **`mock`:** determinista por tipo, con precios calculados con `Decimal` desde `offer.price`: bump = 20 %, upsell = 250 % y downsell = 60 % del upsell, redondeados con `roundProposedPrice`. Textos con «(simulado)». Prompts con `mockImageScene` + `paletteClause` + `withImageClosing`.
- **`normalize`:** recorta los textos (bump: titular de 80 caracteres y línea de valor de 160). `proposedPrice` → `roundProposedPrice(...).toFixed()`. `imageBrief` ≤ `IMAGE_BRIEF_MAX`. `withImageClosing` en los prompts (`withRatioClosing(…, "1:1")` en el bump). Quita las secciones repetidas.
- **`check(output, input)`**, con mensajes en español:
  - `bumpPriceProblems`, `upsellPriceProblems`, `downsellPriceProblems` y `downsellDistinctProblems` sobre `dec(proposedPrice)` frente a `input.offer.price`/`currency`; un `proposedPrice` que no es decimal → problema.
  - `findUnsupportedClaims(texts, [])`: garantía y testimonio.
  - `findUrgency(texts)`; `findUrls(texts)`.
  - `REWARD_PATTERN` (bono, regalo, gratis, %) y `DISCOUNT_PATTERN`.
  - `findSensitiveClaims(texts)`; `markerProblems(texts.map(t => stripKnownNames(t, names)), …)` con `names = [product.name, offer.name, offer.headline]` (O-1).
  - Importes: `/\d[\d.,]*\s*(cop|usd|\$|€|mxn)|[$€]\s*\d/i` en `headline`, `valueLine`, `whyNow`, `includes` e `includesItems`.
  - `/cuotas?|a plazos/i` sin cuotas en `purchaseConditions`.
  - `imagePromptProblems(type, prompt)` para cada sección y `ratioPromptProblems(bump.imagePrompt, "1:1", "order bump")` (con D-3); `imageBrief` vacío → problema (CA-23).

### Plantillas, contenido y vista

- `PAGE_TEMPLATES` gana `{ key: "upsell", kind: "UPSELL" }` y `{ key: "downsell", kind: "DOWNSELL" }`, con las secciones `HERO`, `VALUE_PROPOSITION` («Por qué ahora»), `FEATURES` («Qué incluye»), `PRICING` (`ctaLabel: "Sí, lo quiero"`) y `DECLINE` (`ctaLabel: DEFAULT_DECLINE_LABEL`, `ctaUrl: NEXT_STEP_LINK`). El texto guía va entre corchetes, que `publishProblems` bloquea.
- `templateSections(template, { …, complementCheckoutUrl?: string | null })`: en `UPSELL`/`DOWNSELL`, `PRICING.ctaUrl = complementCheckoutUrl ?? null` y `DECLINE.ctaUrl = NEXT_STEP_LINK` siempre.
- `PublishCheckInput.complement?: { kind: "UPSELL" | "DOWNSELL"; approved: boolean; checkoutUrl: string | null; hardProblems: string[] } | null`. En `UPSELL`/`DOWNSELL`:
  - sin `complement` o sin `approved` → «Aprueba la oferta complementaria: el precio solo se publica cuando una persona lo aprueba.»;
  - `PRICING.ctaUrl` debe ser `https://` y coincidir con `complement.checkoutUrl`;
  - `DECLINE` activa con `NEXT_STEP_LINK` y `hasNextStep`;
  - `declineLabelProblems(DECLINE.ctaLabel)`;
  - se añaden los `hardProblems`.

  Con `offer = complementPriceFacts(c)` funcionan también la regla de importes de `PRICING` (línea 297) y la de «precio sin oferta» (línea 262). Las ramas `SALES`, `OPTIN` y `THANK_YOU` no cambian (CA-25).
- `SalesPageView` no cambia de props: recibe `offer = complementPriceFacts(...)` en `UPSELL`/`DOWNSELL`. `DECLINE` se pinta como `<a>` de texto, usando el mismo `resolveLink` que los botones (en la vista pública, la ruta `/ir/[sectionId]`).

### Flujo

- `FLOW_STEP_KEYS = [..., "sequence", "extras"]`. Los flujos de 8 pasos se leen como `[...8, extrasStepFor(sequence)]`: `SKIPPED` con `LEGACY_EXTRAS_MESSAGE` si `sequence` está en `SUCCEEDED` o `SKIPPED`, y `PENDING` en otro caso. Las cadenas de 7, 6 y 5 pasos se extienden hasta 9.
- `runExtrasStep({ ctx, flow, steps, deps })`:
  1. **Idempotencia.** `findFlowComplements(ctx, flow.id)` no vacío → `SUCCEEDED` («Las ofertas complementarias ya estaban creadas.») y `value = flow.offerId`.
  2. **Omisiones (S-6).** Producto `SERVICE` → `SKIPPED` («La variante para servicios aún no está disponible.»). Embudo sin página `SALES` → `SKIPPED` («Este tipo de embudo no tiene página de venta.»). `hasActiveComplements(offer)` → `SKIPPED` («La oferta ya tiene ofertas complementarias: revísalas en la ficha de la oferta.»).
  3. `approvedOffer(ctx, flow)`; si no hay → `FAILED`.
  4. `assertStillRunning`, y después `runAgent(ctx, "offer-complements", …)`.
  5. **Transacción 1:** `insertFlowComplements`; `funnels.insertComplementSteps` (2 × `insertSalesPage` con las plantillas `upsell`/`downsell`, `offerId: null`, `simulated`, el diseño copiado de la página `SALES` del embudo, `writeComplementCopy`, que marca `agentRunId` y `simulated` en el contenido, `salesPageId` en cada complemento, y la renumeración `… SALES, UPSELL, DOWNSELL, resto`). Por último, el paso `extras` → `SUCCEEDED` con `updateMany` condicionado a `RUNNING`. Si `count = 0`, `PolicyError(NOT_RUNNING)` revierte todo (CA-31).
  6. **Transacciones 2 a 4,** después del commit: `submitComplementaryOffer` por bump, upsell y downsell, cada una en un `try/catch` de `AppError`. Un fallo deja la oferta en `DRAFT` y se añade a `message` («Pídela desde la ficha de la oferta»). No se aplica la «aprobación anticipada» del paso `approval`: esa solo cubre la oferta principal.
  7. Devuelve `{ status: "SUCCEEDED", value: offerId, message, agentRunId, simulated }`. El bucle principal vuelve a guardar el paso, igual que hace hoy con `sequence`.
- `SalesPageFlowView.complements: { offerId: string; count: number; approved: number; pending: number } | null`.

### Defectos

- **D-1:** `timingLabel(timing: string | null, dayOffset: number): string`. Normaliza con `normalizeForCompare`; si contiene `día ${dayOffset}` (límite de palabra), devuelve `timing`; si no, `${timing || "—"} · día ${dayOffset}`.
- **D-2:** `getLatestSequence(ctx, productId, { sequenceId })`. Si llega `sequenceId`, lo valida con `id` de Zod (si no es válido → `NotFoundError`) y busca `{ id, organizationId, productId }`; si no existe → `NotFoundError`. La página: `{ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ secuencia?: string | string[] }> }`; solo usa el valor si es una cadena.
- **D-3:** `TEXT_REQUEST = /\bwith (the )?words?\b|\btext (saying|that says|reading)\b|\bthat says\b|\bsaying\b|\bheadline\b|\bcaption\b|\blogo of\b|\blettering\b|\btitle text\b|\btypography\b|\b(sign|label|banner) reading\b/i`, aplicado al prompt después de quitar:
  - el cierre obligatorio (`IMAGE_PROMPT_END`);
  - la frase de espacio libre que recomienda la propia skill: `/(negative|empty|free|copy)\s+space\b[^,]*?\bfor (the |a )?(headline|title|copy|text)\b/gi`.

  Por eso `MOCK_SCENES.HERO` («negative space on the right third for headline») sigue siendo válido y no hay que tocar las escenas. «reading» suelto no se detecta, para no rechazar «woman reading a book».
- **O-1:** `stripKnownNames(text: string, names: (string | null | undefined)[]): string` quita las apariciones literales, de la más larga a la más corta, con al menos 2 caracteres. El copywriter lo aplica antes de `BRACKET.test`.

## Datos y seguridad

**Migración** `20261109160000_complementary_offers`: solo aditiva, no requiere autorización. Orden de las sentencias:

```sql
CREATE TYPE "ComplementaryOfferKind" AS ENUM ('ORDER_BUMP', 'UPSELL', 'DOWNSELL');
CREATE TYPE "ComplementaryOfferStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ARCHIVED');
CREATE TABLE "ComplementaryOffer" (… "status" "ComplementaryOfferStatus" NOT NULL DEFAULT 'DRAFT', …);
CREATE UNIQUE INDEX "ComplementaryOffer_salesPageId_key" …;
CREATE INDEX … (organizationId, offerId) / (organizationId, status) / (organizationId, flowId);
ALTER TABLE "ComplementaryOffer" ADD CONSTRAINT … FOREIGN KEY …;   -- 5 FK, solo desde la tabla nueva
ALTER TYPE "SalesPageKind" ADD VALUE 'UPSELL';
ALTER TYPE "SalesPageKind" ADD VALUE 'DOWNSELL';
ALTER TYPE "SectionType" ADD VALUE 'DECLINE';
```

- **Confirmado: los valores nuevos no se usan en la misma transacción.** En PostgreSQL 12 o posterior, `ALTER TYPE … ADD VALUE` se puede ejecutar dentro de una transacción, pero el valor nuevo no se puede usar hasta el commit (error «unsafe use of new value»). Por eso la migración no usa `UPSELL`, `DOWNSELL` ni `DECLINE` en ningún sitio: ni en DEFAULT, ni en CHECK, ni en índices parciales, ni en INSERT o UPDATE. Las tres sentencias van al final.
- **El `'DRAFT'` del DEFAULT es seguro.** Pertenece a un tipo creado con `CREATE TYPE` en la misma migración; eso está permitido, porque la restricción solo afecta a los valores añadidos con `ADD VALUE`.
- **Hay precedente.** `20261109120000_section_types_pas` ya añadió 4 valores en un solo archivo sobre el clúster del puerto 5433.
- **Procedimiento.** Se genera con `prisma migrate dev --create-only`, se revisa a mano y se pasa el SQL por la prueba de CA-1.
- **Reversibilidad.** `DROP TABLE "ComplementaryOffer"; DROP TYPE` ×2 deshace la tabla y los tipos nuevos. Los valores añadidos a `SalesPageKind` y `SectionType` no se pueden quitar sin recrear el tipo. Si hubiera que revertir, se dejan sin uso: son inocuos. No hay `DROP`, `RENAME`, `ALTER COLUMN` ni `UPDATE` de datos existentes.

**Permisos:**

| Operación | Permiso |
|---|---|
| Lecturas | `data:read` |
| Editar, pedir aprobación, archivar | `data:write` (MEMBER, ADMIN y OWNER; CA-33) |
| Decidir | `approvals:decide` (OWNER y ADMIN), y `decideApproval` exige `actorType === "USER"` (CA-16) |
| Flujo | `ai:run` |

La acción de aprobación es `offer.approve`, de riesgo 3. `sole-owner-policy.ts` la asigna al interruptor `offers`; con 2 o más miembros devuelve `NOT_SOLE_OWNER` y la solicitud queda pendiente (CA-14 y CA-15). El agente solo tiene `content.draft`: no llama a `requestApproval`, no escribe `approvedPrice` ni `checkoutUrl` (ninguno de los dos está en su salida ni en `insertFlowComplements`).

**Auditoría.** Todas en la misma `tx` que la escritura:

- `complementary_offer.create`, `.update`, `.submit` (lo cubre `requestApproval`) y `.archive`;
- `approval.approve` y `approval.reject` (desde `resolvePendingApproval`, con `autoApprovalRule: "sole-owner:v1"` en el modo dueño único);
- `approval.cancel`;
- `sales_page.create` (desde `insertSalesPage`);
- `funnel.step.add` por cada página añadida.

**Multi-tenant.** Toda consulta filtra por `organizationId`. Antes de escribir se comprueba que `offerId`, `productId`, `flowId`, `salesPageId` y `funnelId` pertenecen a la organización. `renumberSteps` pasa a recibir `ctx` y filtra por organización.

**REAL/TEST/DEMO.** No hay `dataOrigin` en `Offer`, `Product` ni `SalesPage`, y los complementos no alimentan paneles: no aplica. Las páginas y complementos del simulado llevan `simulated: true`. Las páginas simuladas no se pueden publicar (regla existente `c.simulated`). Los scripts manuales solo tocan datos TEST.

**Dinero.** `Decimal(14,2)`. La moneda se copia siempre de la versión aprobada de la oferta principal. Si cambia la moneda de la principal, las reglas duras dan problema.

**Prohibiciones.** Nada de pagos, envíos ni gasto. El modelo nunca redacta el texto de rechazo (S-7).

## Orden de implementación

Después de cada paso: `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run`.

1. **D-1, D-3 y O-1** (sin esquema): `timingLabel` y su uso; `TEXT_REQUEST` con la excepción del espacio libre; `stripKnownNames` en `honesty.ts` y en el `check` del copywriter (`promptVersion` +1 si se toca el prompt). Pruebas CA-37, CA-39 y CA-40.
2. **D-2:** el parámetro opcional de `getLatestSequence`, `searchParams` en `seguimiento/page.tsx` y los tres enlaces del resultado del flujo. Prueba CA-38.
3. **Esquema y migración:** modelo, enums y `prisma generate`. Para que compile, hay que cubrir los `switch` y `Record` exhaustivos: `labels.ts`, `FUNNEL_STEP_LABEL`, `FIELDS` del editor y `case "DECLINE"` en la vista (al principio, un enlace neutro). Pruebas CA-1 y CA-20 (enums).
4. **Reglas puras** (`complementary-rules.ts`). Pruebas CA-2 a CA-7.
5. **Plantillas, contenido y vista:** las plantillas `upsell`/`downsell`, `templateSections`, `publishProblems` con `complement`, `DECLINE` fuera de `COPY_SECTION_TYPES`, `nextFunnelStep`/`funnelStepsOf`, `complementPriceFacts` en `getPublishedPage` y `pagePublishProblems`, y `updateSection` con el enlace fijo de `DECLINE`. Pruebas CA-13, CA-20, CA-22, CA-24 y CA-25.
6. **Servicio de complementos y aprobaciones:** `complementary.ts`, `HANDLERS`, `cancelApproval` y `approvalTargets`. Pruebas CA-12 y CA-14 a CA-19 (con filas creadas en la prueba mediante `insertFlowComplements`).
7. **Agente:** definición, registro, `AgentKey`, `tests/ai.test.ts` (mapa exhaustivo) y la página de agentes. Pruebas CA-8 a CA-11.
8. **Flujo:** `steps.ts`, `budget.ts`, `runExtrasStep`, `funnels.insertComplementSteps`, `messages.ts` y la vista del flujo. También se adaptan las pruebas que listan 8 pasos (ver «Riesgos»). Pruebas CA-21, CA-23 y CA-26 a CA-31.
9. **Pantallas:** la tarjeta en `/ofertas/[id]`, las acciones, el enlace en `/productos/[id]` y la fila y el botón en el resultado del flujo. Pruebas CA-32 a CA-36 y comprobación HTTP.
10. **Documentación** (CA-42), `npm run build` y el cierre (CA-41).

## Plan de pruebas

| Área | Prueba | CA |
|---|---|---|
| Migración | Lee el `migration.sql`: solo están permitidas las sentencias de CA-1; `'UPSELL'`, `'DOWNSELL'` y `'DECLINE'` solo aparecen en líneas `ALTER TYPE … ADD VALUE`, que van después de `CREATE TABLE`. La base de pruebas se recrea con la migración. | 1 |
| Reglas | 100 000 COP: 10 000 y 30 000 aceptados, 9 999 y 30 001 rechazados, USD rechazado. Upsell ≤ principal, downsell ≥ upsell o ≤ 0, downsell distinto, rechazo que avergüenza, `orderBumpCopyText` por estado. Comprobación estática de que el módulo no contiene `Number(` ni `parseFloat`. | 2–7 |
| Agente | Registro y límites; el simulado DIGITAL y PHYSICAL pasa su `check` y las reglas; una prueba por cada rechazo de CA-10; textos del prompt; el esquema de salida no contiene `url`, `link`, `guarantee` ni `bonus`. | 8–11 |
| Aprobación | Un miembro + modo dueño único + interruptor activo → `APPROVED`, `autoApproved`, `sole-owner:v1` y auditoría `approval.approve`, sin `amount`. Interruptor apagado o 2 miembros → `PENDING`; decisión de un OWNER → `APPROVED`; rechazo → `DRAFT` con `approvedPrice: null`. `decideApproval` con `actorType: "AGENT"` lanza error. | 12, 14–16 |
| Edición | Cambiar el precio de una oferta `APPROVED` → `DRAFT`, solicitud cancelada, `approvedPrice: null`, `priceProposed: false` y auditoría. `checkoutUrl` con `http://` o con espacios rechazado; un `https` válido se propaga al «Sí, lo quiero» de la página en borrador. Retirar la solicitud → `DRAFT`, y el enlace apunta a `#complementarias`. | 17–19 |
| Precio sin aprobar | Página de upsell con `approvedPrice: null`: la vista (renderizada a cadena) no contiene ni `price` ni el precio de la principal, y `publishProblems` incluye el problema. | 13 |
| Páginas y orden | Flujo simulado con `captacion-venta-gracias` (DIGITAL) y `producto-fisico-gracias` (PHYSICAL): `funnelStep` 0..n sin huecos; venta → upsell → downsell → gracias. `nextFunnelStep(upsell) = downsell`, `nextFunnelStep(downsell) = gracias`, y ninguna otra sección lleva al downsell. `publishProblems` de un upsell completo = `[]`. Las pruebas existentes de `SALES`, `OPTIN` y `THANK_YOU` sin cambios. | 20–25 |
| Flujo | Nueve pasos `SUCCEEDED`, 3 complementos y 2 páginas. 1 `AgentRun` de `offer-complements`. Reanudar no duplica. `SERVICE` y `captacion-gracias` → `SKIPPED`. `readSteps` con 8 pasos terminados o pendientes. `stepWorstCaseMs("extras", n) = 240 500`. Reversión forzada (flujo cancelado entre el agente y la `tx`) → 0 filas y 0 auditorías del intento. | 26–31 |
| Pantalla y multi-tenant | Servicio desde otra organización → `NotFoundError` en `list`, `update` y `submit`. HTTP: `/ofertas/{id}` de otra organización → 404. Un MEMBER puede editar y pedir aprobación; `decideApproval` con MEMBER → `ForbiddenError`. Comprobación manual a 390 px. | 32–35 |
| Honestidad | Sobre las filas guardadas por el flujo simulado: `findUrgency`, `findUrls`, `REWARD_PATTERN`, `DISCOUNT_PATTERN`, `findUnsupportedClaims` y `findSensitiveClaims` vacíos. | 36 |
| Defectos | `timingLabel` (3 casos); D-2 con 2 flujos, `?secuencia` de otra organización o de otro producto → 404, y sin parámetro la más reciente; D-3 con los 5 patrones, y el cierre solo y los `MOCK_SCENES` aceptados; O-1 con «[TEST] Curso de café QA» → `copy` `SUCCEEDED` y «[Beneficio 1]» sigue rechazado. | 37–40 |
| Cierre | `typecheck`, `eslint`, `vitest` y `build`; `git diff tests/` sin `.skip`, `.only` ni `.todo` y sin aserciones relajadas. | 41–42 |

## Riesgos

| Riesgo | Mitigación | Cómo probarlo |
|---|---|---|
| Las pruebas que listan 8 pasos (`sales-page-flow.test.ts` l. 63, 79, 89, 673, 811, 824 y 847) fallan al añadir `extras`. | Se adaptan añadiendo `"extras"` a las listas literales y cambiando `toHaveLength(8)` por 9. Es un cambio de forma, no de exigencia: la aserción `toBeLessThanOrEqual(SALES_PAGE_FLOW_TIMEOUT_MS - RELAY_MARGIN_MS)` y las constantes 900 000 y 60 000 no se tocan. | `git diff tests/sales-page-flow.test.ts` solo muestra listas ampliadas (CA-30). |
| Un flujo simulado completo dura más con un paso más; el relevo puede dispararse en las pruebas con reloj. | 240,5 s ≤ 840 s; `shouldRelay` sigue igual. | La prueba de presupuesto por plantilla con `extras` añadido; flujo con `budget.clock`. |
| D-3 rechaza prompts legítimos («negative space … for headline», que recomienda la skill), y el copywriter o el anuncio gancho agotan intentos. | Excepción explícita para la frase de espacio libre; «reading» solo en «sign/label/banner reading»; el prompt del copywriter explica cómo pedir espacio. | Las `MOCK_SCENES` pasan `imagePromptProblems`; los flujos simulados de las fases 2 y 3 siguen en verde. |
| Ciclo de importación `approvals/service` → `offers/complementary` → `sales-pages/service` → … | `complementary.ts` importa `approvals/requests` (no `service`), y `sales-pages/service` solo importa `complementary-rules.ts` (puro). | `typecheck` y `build`; una prueba que importa `approvals/service`. |
| Bloqueos: `requestApproval` toma `FOR UPDATE` sobre `Organization`. | Las inserciones van en la transacción 1; cada `submit` va en su propia `tx` y solo hace un UPDATE antes de `requestApproval`, igual que `submitOfferForApproval`. | Prueba en modo dueño único con 3 envíos seguidos; ninguna espera. |
| Las aprobaciones automáticas consumen el tope de gasto COP si se envía `amount`. | `submitComplementaryOffer` no envía `amount` ni `currency` como gasto. | `spentThisMonthCop` no cambia tras la aprobación automática. |
| El precio de la principal cambia tras aprobar los complementos: el upsell deja de ser mayor o el bump sale del rango. | `complementWarnings` en la pantalla; `publishProblems` de upsell y downsell añade `hardProblems` calculados con el precio vigente; el manejador vuelve a validar. | Aprobar, crear una versión con un precio mayor que el upsell y comprobar que la publicación queda bloqueada. |
| Una persona enlaza un botón de la venta a «#siguiente» y el visitante cae en el upsell o en el downsell. | `nextFunnelStep` salta `DOWNSELL` salvo desde `UPSELL`, y el downsell no sale en la cabecera. | Prueba de CA-22 sobre todas las páginas del embudo. |
| La aprobación del dueño único falla a mitad del paso (p. ej., la regla cambió). | Cada `submit` se aísla en un `try/catch`: la oferta queda en `DRAFT`, el paso termina en `SUCCEEDED` con un aviso y se puede pedir desde la pantalla. | Interruptor apagado → 3 en `PENDING`; error forzado → `DRAFT` y mensaje. |
| Dos flujos del mismo producto crean complementos duplicados. | `FOR UPDATE` sobre `Offer` + `hasActiveComplements` dentro de la `tx` → `PolicyError`; el segundo paso queda `SKIPPED`. | Dos `insertFlowComplements` concurrentes; solo uno escribe. |
| `markerProblems` del redactor de secuencias y del anuncio gancho podría tropezar con «[DEMO] …», el mismo patrón que O-1. | Fuera del alcance de O-1. `stripKnownNames` queda disponible; se aplica allí solo si la prueba con «[TEST] Curso de café QA» falla en `campaign` o `sequence`. | La prueba CA-40 ejecuta el flujo completo, no solo `copy`. |
| Las 30 ejecuciones de IA por hora y organización se agotan en las pruebas manuales. | Una ejecución más por flujo; los scripts manuales usan organizaciones TEST nuevas. | No aplica a `vitest` (base recreada). |
| Valores de enum sin uso tras una reversión. | Inocuos; documentado en `ARCHITECTURE.md`. | — |
