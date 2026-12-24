# Especificación: order bump, upsell y downsell (fase 4 del embudo PAS)

Fecha: 2026-11-09 · Paso 1 (análisis) · Entrada: `00-requerimiento.md`. Fuente del método: `.claude/skills/embudo-de-ventas/SKILL.md` (etapas 4 y 5) y `references/variantes-producto.md`.

## Requerimiento original

Texto literal en `docs/specs/2026-11-09-order-bump-upsell/00-requerimiento.md`, resumido aquí sin cambiar su contenido:

> Fase 4 y última de la integración del embudo PAS. Etapas 4 (checkout + order bump) y 5 (upsell y downsell) de `SKILL.md`, con diferencias por tipo de producto. La app no procesa pagos: los botones de compra llevan al enlace externo (`checkoutUrl`) que indica una persona.
>
> 1. Ofertas complementarias (ORDER_BUMP, UPSELL, DOWNSELL) asociadas a la oferta principal, migración solo aditiva, con nombre, qué incluye, por qué complementa, precio, moneda, enlace de pago opcional y estado (borrador, aprobada, archivada), dinero en `Decimal`. Reglas: bump entre el 10 % y el 30 % del precio principal y usado *con* el producto; upsell de mayor valor y «siguiente paso lógico»; downsell solo si se rechaza el upsell, distinto, más barato y más simple, nunca el mismo producto rebajado.
> 2. Agente que propone las ofertas complementarias según el tipo de producto (digital: plantillas/audio/minicurso; mentoría/comunidad/versión avanzada; versión básica o cuotas. Físico: accesorio/repuesto/segunda unidad/envío prioritario; pack de 2–3 o kit; unidad sin accesorios). Precio marcado como «precio propuesto», no usado en ninguna página hasta aprobar. Aprobación por el módulo de aprobaciones (el modo dueño único la resuelve según su interruptor de ofertas). Nada de descuentos, bonos, garantías ni urgencia inventados.
> 3. Textos y páginas: texto de la casilla del order bump (titular corto y línea de valor) para pegar en el checkout externo y, opcionalmente, como sección junto al precio. Upsell y downsell: una página corta cada una (titular, por qué ahora, qué incluye, precio, «Sí, lo quiero» y un rechazo neutro «No, gracias»), integradas con `SalesPageKind`, plantillas y el orden venta → upsell → downsell si se rechaza → gracias. Cada sección con `imageBrief` e `imagePrompt`.
> 4. Integración en «Crear embudo con IA» dentro del presupuesto de tiempo (la prueba no se relaja); si no cabe, paso o tarea aparte.
> 5. Pantalla «Ofertas complementarias» en la ficha de la oferta o del producto: las tres, estado, precio propuesto o aprobado, texto del bump con «Copiar» y enlaces a las páginas.
> 6. Corrección de D-1, D-2, D-3 y O-1 de la fase 3.
> 7. Pruebas (precio del bump, downsell distinto, precio propuesto sin aprobación, aprobación automática y manual, páginas y orden, nada inventado, multi-tenant, presupuesto, defectos).
>
> Fuera de alcance: procesar pagos o checkout real, pedidos en Dropi, enviar mensajes y gastar. Restricciones: migración solo aditiva, no se lee `.env`, textos en español.

## Interpretación

Quien vende un producto ya tiene, tras las fases 1 a 3, una oferta aprobada, una página de venta PAS, un anuncio y una secuencia de seguimiento. Le falta subir el valor medio del pedido: una oferta pequeña en el checkout (order bump) y una oferta posterior a la compra (upsell) con su alternativa más simple si la rechaza (downsell). Esta fase añade esas tres ofertas como entidades propias, ligadas a la oferta principal, las propone un agente con reglas deterministas de precio y honestidad, y las convierte en textos y páginas en borrador. Las usa el dueño o el equipo de marketing de la organización (OWNER/ADMIN deciden; MEMBER edita borradores).

Supuestos (la interpretación más razonable donde el requerimiento no concreta):

- **S-1 Estados.** Además de borrador, aprobada y archivada, hace falta un estado intermedio «pendiente de aprobación» para que la solicitud pase por el módulo de aprobaciones (igual que `OfferStatus.PENDING_APPROVAL`). Estados: `DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `ARCHIVED`.
- **S-2 Precio propuesto y aprobado.** Se guardan por separado: `price` (el precio vigente del borrador, propuesto por la IA o editado por una persona), `priceProposed` (verdadero mientras sea el de la IA sin editar) y `approvedPrice` (se fija solo al aprobar). Páginas, textos copiables y reglas de publicación usan únicamente `approvedPrice`.
- **S-3 Acción de aprobación.** Se reutiliza la acción `offer.approve` (riesgo 3) con `entityType: "ComplementaryOffer"`. Así el interruptor «ofertas» (`autoApproveOffers`) del modo dueño único la cubre sin tocar `sole-owner-policy.ts`.
- **S-4 Rangos de precio.** El 10–30 % del bump es una regla dura para el agente (su `check` rechaza la propuesta). Para una persona es una recomendación: puede guardar otro precio, pero la pantalla muestra el aviso «fuera del rango recomendado (10–30 % del precio principal)». Upsell > precio principal y downsell < upsell son reglas duras para ambos (también al editar).
- **S-5 Cuotas, segunda unidad y garantía extendida.** Son condiciones comerciales que solo decide una persona. El agente propone «pago en cuotas» solo si `purchaseConditions` de la oferta aprobada ya las menciona; nunca propone «segunda unidad con descuento» (sería un descuento inventado) ni «garantía extendida».
- **S-6 Productos SERVICE y embudos sin venta.** La skill solo describe variantes digital y física. Con `product.type === "SERVICE"`, o si la plantilla de embudo del flujo no tiene página `SALES` (`captacion-gracias`, `evento-gracias`, `servicio-solicitud-gracias`), el paso nuevo queda `SKIPPED` con un mensaje claro.
- **S-7 Rechazo neutro.** El texto del rechazo no lo redacta el modelo: es fijo («No, gracias») y una persona puede cambiarlo; la publicación rechaza textos que avergüencen (lista determinista de patrones).
- **S-8 Ubicación de la pantalla.** La sección va en la ficha de la oferta (`/ofertas/[id]`), que es donde vive el precio principal; la ficha del producto y el resultado del flujo enlazan a ella.
- **S-9 Sección del bump en la página de venta.** Es «opcional» en el requerimiento; se deja para la siguiente iteración (ver «Fuera de alcance»). En esta iteración el texto del bump se copia para el checkout externo.

## Estado actual

Comprobado en el código (árbol de trabajo con las fases 1 a 3 sin confirmar).

### Datos (`prisma/schema.prisma`)

- `Offer` (l. 811): `name`, `status: OfferStatus` (`DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `PUBLISHED`, `ARCHIVED`), `currentVersionId`. Sin `dataOrigin`.
- `OfferVersion` (l. 841): `price Decimal(14,2)`, `currency VarChar(3)`, `addOns String?` (texto libre, no estructurado), `purchaseConditions`, `guarantee` (solo persona), `createdByType`, `agentRunId`, `simulated`. No existe ninguna entidad de ofertas complementarias.
- `SalesPage` (l. 1014): `kind SalesPageKind @default(SALES)`, `offerId?`, `funnelId?`, `funnelStep Int?` (orden en el embudo), `simulated`. `SalesPageKind` = `SALES`, `OPTIN`, `THANK_YOU` (l. 193).
- `SectionType` (l. 159): 19 valores, incluidos los PAS de la fase 2 (`AGITATION`, `MECHANISM`, `SOCIAL_PROOF`, `URGENCY`). No hay sección de rechazo.
- `Funnel` (l. 1081): páginas ordenadas por `funnelStep`. `SalesPageFlow` (l. 1051): `steps Json`.
- `Approval` (l. 888): `entityType`, `entityId`, `action`, `autoApproved`, `autoApprovalRule`, `amount`, `currency`.
- Última migración: `20261109140000_ad_kit_followup_sequence`.

### Ofertas (`src/server/modules/offers/service.ts`)

- `submitOfferForApproval` → `requestApproval(ctx, { entityType: "OfferVersion", action: "offer.approve" }, tx, { handler: applyOfferVersionDecision })`.
- `offerFacts` construye los datos de la oferta para los agentes.

### Aprobaciones y dueño único

- `approvals/requests.ts`: `requestApproval` toma `FOR UPDATE` sobre la organización si el modo está activo y exige llamarse **antes** de insertar filas de la organización en la misma `tx` (contrato documentado en el propio archivo).
- `approvals/service.ts`: `HANDLERS` solo tiene `OfferVersion:offer.approve` y `SalesPage:content.publish`; `cancelApproval` y `approvalTargets` solo conocen `OfferVersion` y `SalesPage`.
- `organizations/sole-owner-policy.ts`: `offer.approve`, `price.changePublished` y `content.draft` → interruptor `offers`; con más de un miembro → `NOT_SOLE_OWNER` (pendiente).
- `permissions.ts`: `offer.approve` = 3, `content.draft` = 1, `content.publish` = 2.

### Páginas y embudos (`src/server/modules/sales-pages/*`, `funnels/service.ts`)

- `templates.ts`: `PAGE_TEMPLATES` (venta, captación, evento, `gracias`, `producto-fisico`…), `FUNNEL_TEMPLATES` (6 plantillas, ninguna con upsell o downsell), `MAX_FUNNEL_STEPS = 3`, `templateSections(template, { inFunnel, isLastStep, checkoutUrl, productType })`: en `SALES`, los botones de HERO, PRICING y CTA llevan `checkoutUrl`; en `THANK_YOU` no final, CTA → `NEXT_STEP_LINK`.
- `content.ts`: `NEXT_STEP_LINK = "#siguiente"` (l. 65); `publishProblems` (l. 249) exige oferta aprobada en `SALES`, CTA con enlace en `SALES`, bloquea corchetes (`hasPlaceholder`), `PRICING` se rellena con el precio de la oferta (`autoFilled`).
- Ruta pública `src/app/p/[orgSlug]/[pageSlug]/ir/[sectionId]/route.ts`: `NEXT_STEP_LINK` → `nextStepPath` (siguiente `funnelStep` publicado).
- `funnels/service.ts`: `checkoutUrl` solo `https://` (l. 30, 157) y `updateFunnelCheckout` lo propaga a los botones de compra; `renumber` reordena `funnelStep` (l. 408).
- `image-prompts.ts`: `QUOTES = /["“”«»]/` (l. 30) en `imagePromptProblems` y `ratioPromptProblems` (l. 79-86).

### Flujo «Crear embudo con IA» (`src/server/modules/sales-page-flow/*`)

- `steps.ts`: `FLOW_STEP_KEYS = ["offer", "approval", "funnel", "design", "copy", "review", "campaign", "sequence"]`; `readSteps` convierte flujos antiguos (5, 6 y 7 pasos) con mensajes `LEGACY_*`.
- `budget.ts`: `SALES_PAGE_FLOW_TIMEOUT_MS = 900_000`, `RELAY_MARGIN_MS = 60_000`; `stepWorstCaseMs` por paso. El paso `copy` ya consume 3 × (2 × 135 s + 0,5 s) = 811,5 s de 840 s: **no cabe ninguna página más** en `design`, `copy` ni `review`.
- `service.ts`: `runSequenceStep` (l. 928) es idempotente con `findSequenceId`; relevo con `shouldRelay` (l. 1071).

### Agentes (`src/server/modules/agents/*`)

- `definitions/offers.ts`: `offerStrategist` (`promptVersion: 2`, 90 s × 2) y `copywriter` (135 s × 2). El `check` del copywriter (l. ~290) rechaza cualquier `BRACKET = /[[\]]/` fuera de `SOCIAL_PROOF`, **incluido el nombre del producto** que el propio simulado pone en el titular de HERO (causa de O-1).
- `honesty.ts`: `URL_LIKE`, `URGENCY_PATTERNS`/`findUrgency`, `REWARD_PATTERN`, `FORBIDDEN_ESTIMATE`, `MARKER`/`markerProblems`, `normalizeForCompare`. `guards.ts`: `findUnsupportedClaims`; `sensitive-claims.ts`: `findSensitiveClaims`.
- `definitions/followup-sequence.ts`: patrón de agente de la fase 3 (`allowedActions: ["content.draft"]`, `requiresApproval: true`, 90 s × 2, `estimates` declarados).

### Pantallas

- `src/app/(app)/ofertas/[id]/page.tsx`: tarjetas «Versión vigente», «Cambios pendientes», «Historial de versiones», «Experimentos», «Acciones», «Nombre interno», «Coste del producto». No hay ofertas complementarias.
- `src/app/(app)/productos/[id]/page.tsx`: enlace «Secuencia de seguimiento» (l. 81).
- `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx`: resultado del flujo, «Revisar la secuencia» (l. 113, 127, 343).
- Capturas: no se tomaron. `.local/capturas/capturar.mjs` no existe (lo confirmó QA de la fase 3); la pantalla es nueva y no hay estado previo que comparar.

### Defectos de la fase 3 (`docs/specs/2026-11-09-hooks-y-secuencia/05-qa.md`) — estado: **los cuatro siguen abiertos**

| Id | Estado en el código | Dónde |
|---|---|---|
| D-1 | Abierto. Se pinta `{m.timing} · día {m.dayOffset}` sin comprobar si `timing` ya dice «día N». | `src/app/(app)/productos/[id]/seguimiento/page.tsx:131` |
| D-2 | Abierto. «Revisar la secuencia» enlaza a `/productos/${flow.productId}/seguimiento`, que carga `getLatestSequence(tenant, id)`; la página no lee `searchParams`. | `pagina-ia/[flowId]/page.tsx:113,127`; `seguimiento/page.tsx:41-44`; `followup-sequences/service.ts:140` |
| D-3 | Abierto. Solo `QUOTES` detecta texto pedido; «with the words SALE NOW» pasa. | `sales-pages/image-prompts.ts:30,40,86` |
| O-1 | Abierto. `BRACKET` se aplica a todo el texto, incluido el nombre real del producto. | `agents/definitions/offers.ts` (`check` del `copywriter`) |

## Alcance

### A. Datos (migración solo aditiva)

1. Nueva migración `prisma/migrations/<timestamp>_complementary_offers/migration.sql` con:
   - `CREATE TYPE "ComplementaryOfferKind" AS ENUM ('ORDER_BUMP', 'UPSELL', 'DOWNSELL')`;
   - `CREATE TYPE "ComplementaryOfferStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ARCHIVED')`;
   - `ALTER TYPE "SalesPageKind" ADD VALUE 'UPSELL'` y `ADD VALUE 'DOWNSELL'`;
   - `ALTER TYPE "SectionType" ADD VALUE 'DECLINE'` (botón de rechazo neutro);
   - `CREATE TABLE "ComplementaryOffer"` con índices y claves foráneas.
   Sin `DROP`, `RENAME`, `ALTER COLUMN`, cambio de tipo ni `UPDATE` de datos existentes.
2. Modelo `ComplementaryOffer`:
   - `id`, `organizationId` (FK `Organization`, `Cascade`), `offerId` (FK `Offer`, `Cascade`), `productId` (FK `Product`, `Cascade`), `kind ComplementaryOfferKind`, `status ComplementaryOfferStatus @default(DRAFT)`;
   - `name String`, `includes String` (qué incluye), `rationale String` (por qué complementa la principal; en el downsell, también en qué se diferencia del upsell);
   - `price Decimal(14,2)`, `priceProposed Boolean @default(false)`, `approvedPrice Decimal(14,2)?`, `currency VarChar(3)` (siempre la de la versión aprobada de la oferta principal), `priceNote String?` (por qué ese precio y su relación con el principal, redactado por la IA);
   - `checkoutUrl String?` (solo `https://`, solo lo escribe una persona);
   - Texto del bump: `bumpHeadline String?`, `bumpValueLine String?`, `imageBrief String?`, `imagePrompt String?`;
   - `salesPageId String? @unique` (FK `SalesPage`, `SetNull`): página del upsell o del downsell;
   - `flowId String?` (FK `SalesPageFlow`, `SetNull`), `agentRunId String?`, `simulated Boolean @default(false)`, `createdByType ActorType`, `createdById String?`, `approvedAt DateTime?`, `createdAt`, `updatedAt`;
   - Índices `@@index([organizationId, offerId])` y `@@index([organizationId, status])`.
   - Regla de servicio: como máximo una oferta complementaria no archivada por `(offerId, kind)`.

### B. Reglas de negocio (funciones puras, `src/server/modules/offers/complementary-rules.ts`, sin BD)

3. `orderBumpRange(mainPrice)` → `{ min: main × 0,10, max: main × 0,30 }` con `Decimal`; `bumpPriceProblems(main, bump)`, `upsellPriceProblems(main, upsell)` (upsell > principal), `downsellPriceProblems(upsell, downsell)` (downsell < upsell y > 0). Misma moneda que la principal; si no coincide, problema.
4. `downsellDistinctProblems(upsell, downsell)`: rechaza si `normalizeForCompare(name)` o `normalizeForCompare(includes)` coinciden, si el nombre del downsell contiene el del upsell, o si el texto contiene «rebajado», «más barato», «descuento», «precio especial», «% de descuento» o equivalentes (el mismo producto rebajado).
5. `roundProposedPrice(value, currency)`: COP sin decimales; el resto a 2 decimales.
6. `SHAMING_DECLINE` y `declineLabelProblems(label)`: rechaza textos de rechazo que culpen o avergüencen (p. ej. «prefiero seguir…», «no quiero mejorar», «seguir perdiendo», «me conformo», «no me importa», «renuncio»). Por defecto «No, gracias».
7. `orderBumpCopyText(c)`: texto para pegar en el checkout. Solo devuelve texto con precio si `status === "APPROVED"` y `approvedPrice` existe (formato «Sí, añade {name} por {approvedPrice} {currency}» + titular + línea de valor); si no, devuelve `null`.

### C. Agente «Estratega de ofertas complementarias»

8. Nuevo agente `offer-complements` en `src/server/modules/agents/definitions/offer-complements.ts`, registrado en `AGENTS` (`registry.ts`) y en el mapa exhaustivo de `tests/ai.test.ts`:
   - `allowedActions: ["content.draft"]`, `requiresApproval: true`, `promptVersion: 1`, límites `timeoutMs: 120_000`, `maxAttempts: 2` (peor caso 240,5 s).
   - Entrada: `productDesignFactsSchema` (tipo, nombre, beneficios, características, plazos), `offerFactsSchema` de la versión **aprobada** (precio, moneda, `purchaseConditions`, `addOns`), color de acento.
   - Salida: `orderBump`, `upsell`, `downsell`, cada uno con `name`, `includes`, `rationale`, `proposedPrice` (número), `priceNote`; además `orderBump.headline` y `orderBump.valueLine`, `orderBump.imageBrief`/`imagePrompt`, y para upsell y downsell `page: { headline, whyNow, includesItems[], imageBrief, imagePrompt }` por sección (HERO, VALUE_PROPOSITION «por qué ahora», FEATURES «qué incluye»).
   - `systemPrompt` en español con el método de la skill: bump usado *con* el producto y 10–30 %; upsell como siguiente paso lógico de mayor valor; downsell más simple y más barato, nunca el mismo producto rebajado; catálogos por tipo (digital: plantillas/audio/minicurso/taller grabado; mentoría/comunidad/versión avanzada; versión básica o cuotas solo si ya están registradas. Físico: accesorio/repuesto/envío prioritario; pack de 2 o 3 o kit; unidad sin accesorios). Prohibido: descuentos, bonos, garantías, urgencia, testimonios, cifras de resultados, enlaces y la «segunda unidad con descuento».
   - `mock` determinista por tipo (DIGITAL y PHYSICAL), con precios dentro de las reglas, marcado `(simulado)`.
   - `normalize`: recorta textos, redondea precios con `roundProposedPrice`, cierra los prompts con `withImageClosing`.
   - `check` (rechazo y reintento): reglas B-3 y B-4 sobre `proposedPrice` frente al precio aprobado; `findUnsupportedClaims`, `findUrgency`, `findUrls`, `REWARD_PATTERN`, `findSensitiveClaims`, `markerProblems`; ningún importe ni porcentaje en `headline`, `valueLine`, textos de página ni `includes` (el precio solo va en `proposedPrice`); prompts con `imagePromptProblems` (incluida la corrección D-3); cuotas solo si `purchaseConditions` las menciona. Mensajes en español.
9. Servicio `src/server/modules/offers/complementary.ts`:
   - `insertFlowComplements(ctx, draft, tx)`: crea las 3 filas `DRAFT` con `priceProposed: true`, `createdByType: "AGENT"`, `agentRunId`, `simulated`, `flowId`, y `audit(ctx, { action: "complementary_offer.create" … }, tx)` en la misma transacción.
   - `submitComplementaryOffer(ctx, id)`: `DRAFT` → `PENDING_APPROVAL` y `requestApproval(ctx, { entityType: "ComplementaryOffer", entityId, action: "offer.approve", summary }, tx, { handler: applyComplementaryOfferDecision })`, llamado **antes** de cualquier inserción en esa `tx` (contrato de `requests.ts`). Exige oferta principal con versión aprobada y que pasen las reglas duras (B-3 upsell/downsell, B-4).
   - `applyComplementaryOfferDecision`: `APPROVED` → `status: APPROVED`, `approvedPrice = price`, `approvedAt`; si la página asociada conserva el marcador de precio, lo sustituye por el precio aprobado. `REJECTED` → `DRAFT`. Registrado en `HANDLERS` de `approvals/service.ts` como `ComplementaryOffer:offer.approve`.
   - `updateComplementaryOffer(ctx, id, raw)` (Zod): `name`, `includes`, `rationale`, `price`, `checkoutUrl` (`https://` como en `funnels/service.ts`). Si cambia algo y estaba `PENDING_APPROVAL` o `APPROVED`, cancela solicitudes pendientes (`cancelPendingApprovals`), vuelve a `DRAFT`, pone `approvedPrice = null` y `priceProposed = false` si cambió el precio. Si cambia `checkoutUrl`, lo propaga al botón «Sí, lo quiero» de su página (solo si la página no está publicada; si lo está, la página vuelve a requerir aprobación según las reglas existentes de edición).
   - `archiveComplementaryOffer(ctx, id)`; `listComplementaryOffers(ctx, offerId)`.
   - `cancelApproval` y `approvalTargets` (`approvals/service.ts`) conocen `ComplementaryOffer`: al retirar, vuelve a `DRAFT`; el enlace es `/ofertas/{offerId}#complementarias`.
   - Todo con `assertCan` (`data:read` / `data:write`), `parseInput` y filtro `organizationId`. Las escrituras se auditan en la misma transacción.

### D. Páginas de upsell y downsell

10. `SalesPageKind` gana `UPSELL` y `DOWNSELL`; `labels.ts` sus etiquetas («Upsell», «Downsell») y la de `DECLINE` («Rechazo»).
11. Dos plantillas nuevas en `PAGE_TEMPLATES` (`upsell` y `downsell`), con texto guía entre corchetes y estas secciones en orden: `HERO` (titular), `VALUE_PROPOSITION` (por qué ahora), `FEATURES` (qué incluye), `PRICING` (precio + botón «Sí, lo quiero» → `checkoutUrl` de la oferta complementaria) y `DECLINE` (texto «No, gracias», `ctaUrl = NEXT_STEP_LINK`). Ninguna plantilla de `FUNNEL_TEMPLATES` cambia; `MAX_FUNNEL_STEPS` no cambia.
12. Vista pública (`sales-page-view.tsx`): `DECLINE` se pinta como enlace de texto discreto, sin color de alerta ni tamaño de botón principal; `PRICING` en `UPSELL`/`DOWNSELL` muestra `approvedPrice` de la oferta complementaria (nunca `price` sin aprobar ni el precio de la principal).
13. `publishProblems` para `UPSELL`/`DOWNSELL`: exige oferta complementaria `APPROVED` con `approvedPrice`; botón «Sí, lo quiero» con `checkoutUrl` `https://`; sección `DECLINE` activa con `NEXT_STEP_LINK` y paso posterior en el embudo; `declineLabelProblems` vacío; sin corchetes. Las reglas existentes de `SALES`, `OPTIN` y `THANK_YOU` no cambian.
14. Orden del embudo: al crear las páginas en un embudo con página `SALES`, quedan `venta (n) → upsell (n+1) → downsell (n+2) → gracias (n+3)`, renumerando con la función existente (`funnels/service.ts:408`). El «No, gracias» del upsell lleva al downsell; el del downsell, a gracias. El downsell solo es alcanzable desde el rechazo del upsell (ningún otro botón del embudo apunta a él).

### E. Integración en «Crear embudo con IA»

15. Nuevo paso `extras` («Ofertas complementarias») al final de `FLOW_STEP_KEYS` (9 pasos). En `readSteps`, los flujos de 8 pasos reciben `extras` como `SKIPPED` con `LEGACY_EXTRAS_MESSAGE` si `sequence` está en `SUCCEEDED` o `SKIPPED`, y `PENDING` en otro caso.
16. `runExtrasStep`: una sola ejecución de `offer-complements`. Es idempotente (si `value` apunta a complementos existentes de la organización, no repite). Se omite (`SKIPPED`, con mensaje) si el producto es `SERVICE` o el embudo no tiene página `SALES` (S-6). Pasos internos:
    1. transacción 1: `insertFlowComplements` + páginas `UPSELL` y `DOWNSELL` en `DRAFT` (con las secciones redactadas, `simulated` si aplica, el `PRICING` con el marcador «[Precio: se completa al aprobar la oferta complementaria]» y sin `ctaUrl` en «Sí» hasta que una persona ponga el enlace) + renumeración del embudo + auditoría;
    2. transacciones siguientes (una por oferta): `submitComplementaryOffer`. En modo dueño único con el interruptor de ofertas activo, quedan `APPROVED` por la regla `sole-owner:v1`; con 2 o más miembros, `PENDING_APPROVAL`.
17. `budget.ts`: `case "extras": return agentWorstCaseMs("offer-complements")` (240,5 s ≤ 840 s). No cambian `SALES_PAGE_FLOW_TIMEOUT_MS`, `RELAY_MARGIN_MS` ni la aserción de la prueba de presupuesto; solo su lista literal gana `"extras"`.
18. Resultado del flujo (`pagina-ia/[flowId]/page.tsx`): fila «Ofertas complementarias» y botón «Revisar las ofertas complementarias» → `/ofertas/{offerId}#complementarias`; `messages.ts` gana el texto de reanudación del paso.

### F. Pantalla

19. En `/ofertas/[id]`, tarjeta «Ofertas complementarias» (`id="complementarias"`) con las tres (bump, upsell, downsell):
    - tipo, nombre, qué incluye, por qué complementa, estado (`StatusBadge`), marca «IA simulada» si aplica;
    - precio: «Precio propuesto (IA): X» con insignia mientras `priceProposed` y no aprobada; «Precio: X (sin aprobar)» si lo editó una persona; «Precio aprobado: X» si `APPROVED`; aviso de rango del bump (S-4);
    - bump: titular, línea de valor, `imageBrief` y prompt con «Copiar prompt», y «Copiar texto del checkout» solo si está aprobada (si no, nota «Disponible al aprobar»);
    - upsell y downsell: enlace a su página (`/paginas/{id}`) y su estado;
    - acciones según permiso: «Editar» (formulario de C-9), «Pedir aprobación», «Archivar», y campo «Enlace de pago o de pedido (https)»;
    - aviso fijo: «La aplicación no cobra: los botones llevan a tu enlace de pago. Configura tu checkout para que, tras la compra, lleve a la página de upsell».
    - Estado vacío: «Esta oferta aún no tiene ofertas complementarias. Se generan con «Crear embudo con IA» en el producto».
20. En `/productos/[id]`, junto a «Secuencia de seguimiento», enlace «Ofertas complementarias» a la oferta vigente del producto (si existe).

### G. Defectos de la fase 3

21. **D-1:** función pura `timingLabel(timing, dayOffset)` que omite «· día N» si `timing` ya contiene «día N» (sin distinguir mayúsculas ni acentos); usada en `seguimiento/page.tsx`.
22. **D-2:** «Revisar la secuencia» enlaza a `/productos/{productId}/seguimiento?secuencia={steps.sequence.value}`. La página lee `searchParams` (Promise) y, si viene `secuencia`, carga esa secuencia con `getSequence` filtrando por organización **y** producto (otra organización o producto → 404). Sin parámetro, sigue mostrando la más reciente.
23. **D-3:** en `image-prompts.ts`, `TEXT_REQUEST` detecta, en el prompt sin el cierre obligatorio, peticiones de texto sin comillas: «with the words», «text saying», «that says», «reading», «headline», «caption», «logo of», «lettering», «title text», «typography». Se aplica en `imagePromptProblems` y `ratioPromptProblems` (y por tanto al copywriter, al anuncio gancho y al agente nuevo). El cierre «no text, no letters, no logos, no watermark» no dispara la regla.
24. **O-1:** el `check` del copywriter elimina del texto, antes de buscar corchetes, las apariciones literales del nombre del producto y del nombre de la oferta (y del embudo y `nextTitle`, que también llegan en la entrada). Los marcadores de plantilla escritos por el modelo siguen rechazándose. La misma regla se aplica al agente nuevo.

### H. Documentación y pruebas

25. `docs/SECURITY_MODEL.md` (ofertas complementarias: precio solo aprobado, enlace solo humano, rechazo neutro), `docs/CHANGELOG.md` (entradas «Añadido» y «Corregido» del 2026-11-09) y `docs/ARCHITECTURE.md` (paso `extras`, modelo nuevo).
26. Pruebas nuevas en `tests/complementary-offers.test.ts` (y ampliaciones de `sales-page-flow.test.ts`, `jobs.test.ts`, `agents.test.ts`, `ai.test.ts`) que cubren los CA de abajo.

## Fuera de alcance

- Procesar pagos, integrar un checkout real o detectar si el cliente compró el bump o el upsell; crear pedidos en Dropi; enviar mensajes; gastar en anuncios.
- **Sección del order bump dentro de la página de venta** (S-9): siguiente iteración.
- Botón «Proponer ofertas complementarias con IA» fuera del flujo (tarea en segundo plano propia) y creación manual desde cero de una oferta complementaria: siguiente iteración. En esta, una persona edita las que propone el flujo.
- Métricas de tasa de bump, upsell y downsell en los paneles (`references/metricas.md`): no hay datos de checkout para medirlas.
- Variante para productos `SERVICE`.
- Publicar automáticamente las páginas de upsell y downsell: siguen el flujo de `content.publish` existente.
- Permitir publicar páginas cuyo nombre de producto lleve corchetes (`[DEMO]`, `[TEST]`): `publishProblems` sigue bloqueándolas; O-1 solo corrige el `check` del agente.
- Plantillas nuevas de `FUNNEL_TEMPLATES` con upsell y downsell para el asistente manual «Nuevo embudo».

## Criterios de aceptación

### Datos y reglas

- **CA-1** La migración nueva solo contiene `CREATE TYPE`, `ALTER TYPE … ADD VALUE`, `CREATE TABLE`, `CREATE INDEX` y `ADD CONSTRAINT … FOREIGN KEY` desde la tabla nueva; no contiene `DROP`, `RENAME`, `ALTER COLUMN`, `ALTER TYPE … RENAME` ni `UPDATE`. Se aplica sin errores sobre la base de pruebas.
- **CA-2** `ComplementaryOffer` guarda `price` y `approvedPrice` como `Decimal(14,2)`; ninguna función nueva de precio usa `number` para calcular (solo `Decimal` de `@/lib/money`).
- **CA-3** `bumpPriceProblems` acepta exactamente los extremos 10 % y 30 % y rechaza 9,99 % y 30,01 % (prueba con precio principal 100 000 COP: 10 000 y 30 000 aceptados; 9 999 y 30 001 rechazados). Rechaza moneda distinta de la principal.
- **CA-4** `upsellPriceProblems` rechaza un upsell con precio menor o igual al principal; `downsellPriceProblems` rechaza un downsell con precio mayor o igual al del upsell o ≤ 0.
- **CA-5** `downsellDistinctProblems` rechaza: mismo nombre normalizado que el upsell, mismo «qué incluye» normalizado, nombre del downsell que contiene el del upsell, y textos con «rebajado», «descuento» o «más barato». Acepta un downsell con nombre y contenido distintos.
- **CA-6** `declineLabelProblems("No, gracias")` está vacío y rechaza al menos «No, prefiero seguir perdiendo dinero» y «No quiero mejorar».
- **CA-7** `orderBumpCopyText` devuelve `null` con estado `DRAFT` o `PENDING_APPROVAL` aunque `price` tenga valor, y devuelve un texto con `approvedPrice` y la moneda con estado `APPROVED`.

### Agente

- **CA-8** `offer-complements` está en `AGENTS`, con `allowedActions: ["content.draft"]`, `requiresApproval: true`, `timeoutMs: 120000` y `maxAttempts: 2`; su salida no tiene ningún campo de enlace ni de garantía.
- **CA-9** El `mock` produce, para DIGITAL y para PHYSICAL, tres propuestas que pasan su propio `check` y las reglas CA-3 a CA-5 con el precio de la oferta aprobada.
- **CA-10** El `check` rechaza (una prueba por caso): bump fuera de rango, upsell ≤ principal, downsell ≥ upsell, downsell igual al upsell, un enlace, «solo hoy», «30 % de descuento», «bono», «garantía», un testimonio, un importe en `headline`/`valueLine`/textos de página, «pago en cuotas» sin cuotas en `purchaseConditions`, y un prompt con «with the words». Todos los mensajes están en español.
- **CA-11** El `systemPrompt` menciona las reglas de la skill (10–30 %, «se usa con el producto», «siguiente paso lógico», downsell solo tras rechazo y nunca el mismo producto rebajado) y los catálogos digital y físico, y prohíbe descuentos, bonos, garantías, urgencia, testimonios y la segunda unidad con descuento.

### Aprobación y precio propuesto

- **CA-12** Tras el flujo, las tres ofertas tienen `priceProposed: true`, `approvedPrice: null` (salvo aprobación automática) y `createdByType: "AGENT"`; la pantalla las muestra con «Precio propuesto (IA)».
- **CA-13** Con `approvedPrice: null`, la sección de precio de la página de upsell o downsell no muestra `price` (ni el precio de la oferta principal), y `publishProblems` devuelve un problema por oferta complementaria sin aprobar.
- **CA-14** Organización de un miembro, modo dueño único activo e interruptor de ofertas activo: `submitComplementaryOffer` deja la oferta `APPROVED`, `approvedPrice = price`, y la `Approval` con `autoApproved: true` y `autoApprovalRule: "sole-owner:v1"`, con auditoría `approval.approve`.
- **CA-15** La misma organización con el interruptor de ofertas apagado, o una organización con 2 miembros: la oferta queda `PENDING_APPROVAL` y la `Approval` en `PENDING`; al aprobarla una persona OWNER/ADMIN desde `/aprobaciones`, pasa a `APPROVED`; al rechazarla, vuelve a `DRAFT` con `approvedPrice: null`.
- **CA-16** Ningún agente aprueba: `decideApproval` con `actorType` distinto de `USER` lanza error también para `ComplementaryOffer`; el agente nuevo no llama a `requestApproval` ni escribe `approvedPrice`.
- **CA-17** Editar el precio de una oferta `APPROVED` o `PENDING_APPROVAL` la devuelve a `DRAFT`, cancela la solicitud pendiente, pone `approvedPrice: null` y `priceProposed: false`; queda auditado en la misma transacción.
- **CA-18** `checkoutUrl` solo acepta `https://` sin espacios; un agente no puede escribirlo (no está en la salida ni en `insertFlowComplements`). Al guardarlo, el botón «Sí, lo quiero» de la página no publicada lo usa.
- **CA-19** Retirar una solicitud pendiente desde `/aprobaciones` devuelve la oferta complementaria a `DRAFT`; el enlace de la aprobación lleva a `/ofertas/{offerId}#complementarias`.

### Páginas y embudo

- **CA-20** `SalesPageKind` incluye `UPSELL` y `DOWNSELL`; existen las plantillas `upsell` y `downsell` con `HERO`, `VALUE_PROPOSITION`, `FEATURES`, `PRICING` y `DECLINE`, y las etiquetas en español en `labels.ts`.
- **CA-21** Tras el flujo con la plantilla `captacion-venta-gracias` (DIGITAL) y con `producto-fisico-gracias` (PHYSICAL), el embudo queda ordenado por `funnelStep` como `… venta → upsell → downsell → gracias`, sin huecos ni duplicados en `funnelStep`.
- **CA-22** En la página de upsell, la sección `DECLINE` lleva `NEXT_STEP_LINK` y su siguiente paso es el downsell; en la de downsell, el siguiente paso es gracias. Ninguna otra sección de ninguna página del embudo enlaza al downsell.
- **CA-23** Cada sección con imagen de las páginas nuevas y el bump tienen `imageBrief` no vacío e `imagePrompt` que pasa `imagePromptProblems` (con la regla D-3).
- **CA-24** En la vista pública, `DECLINE` se pinta como enlace de texto (no con el estilo de botón principal) con el texto «No, gracias» por defecto.
- **CA-25** `publishProblems` de una página `UPSELL` con todo correcto (oferta aprobada, `https`, paso siguiente, sin corchetes) devuelve `[]`; las pruebas existentes de `SALES`, `OPTIN` y `THANK_YOU` siguen en verde sin cambiar sus expectativas.

### Flujo y presupuesto

- **CA-26** `FLOW_STEP_KEYS` termina en `"sequence", "extras"`; un flujo DIGITAL y uno PHYSICAL simulados terminan con los 9 pasos en `SUCCEEDED` y con 3 ofertas complementarias y 2 páginas nuevas.
- **CA-27** El paso `extras` hace una sola ejecución de agente (1 `AgentRun` de `offer-complements`) y es idempotente: reanudarlo no crea ofertas ni páginas duplicadas.
- **CA-28** Con un producto `SERVICE` o una plantilla sin página `SALES`, el paso queda `SKIPPED` con mensaje en español y no crea ofertas ni páginas.
- **CA-29** `readSteps` sobre un flujo de 8 pasos terminado devuelve 9 pasos con `extras` `SKIPPED` y `LEGACY_EXTRAS_MESSAGE`; sobre uno sin terminar, `extras` `PENDING`.
- **CA-30** `stepWorstCaseMs("extras", n) = agentWorstCaseMs("offer-complements") = 240 500` ms. La prueba de presupuesto solo cambia su lista literal (`+ "extras"`); su aserción `toBeLessThanOrEqual(SALES_PAGE_FLOW_TIMEOUT_MS - RELAY_MARGIN_MS)` y las constantes 900 000 y 60 000 no cambian (verificable con `git diff`).
- **CA-31** Si la transacción de `insertFlowComplements` falla a mitad, no queda ninguna oferta complementaria, página ni auditoría de ese intento (prueba de reversión).

### Pantalla

- **CA-32** `/ofertas/[id]` muestra la tarjeta «Ofertas complementarias» con las tres, su estado, el precio con la etiqueta correcta (propuesto, sin aprobar o aprobado), «Copiar texto del checkout» solo en el bump aprobado, y enlaces a las páginas de upsell y downsell. Sin ofertas, muestra el estado vacío. A 390 px no hay desbordamiento horizontal.
- **CA-33** Un MEMBER ve la tarjeta y puede editar y pedir aprobación, pero no ve acciones de decidir; las acciones respetan `assertCan` en el servicio aunque se llamen directamente.
- **CA-34** El resultado del flujo (`/productos/[id]/pagina-ia/[flowId]`) muestra la fila «Ofertas complementarias» y el botón que lleva a `/ofertas/{offerId}#complementarias`.

### Multi-tenant y honestidad

- **CA-35** Todos los lectores y escritores nuevos filtran por `organizationId`: desde otra organización, `listComplementaryOffers`, `updateComplementaryOffer`, `submitComplementaryOffer` y la ficha `/ofertas/{id}` de otra organización dan `NotFoundError`/404 (prueba de servicio y comprobación HTTP).
- **CA-36** Los textos guardados por el flujo simulado no contienen urgencia, descuentos, bonos, garantías, testimonios, cifras de resultados ni enlaces (se comprueba con las funciones de `honesty.ts`, `guards.ts` y `sensitive-claims.ts` sobre las filas guardadas).

### Defectos de la fase 3

- **CA-37 (D-1)** `timingLabel("día 1", 1)` = «día 1»; `timingLabel("Al día siguiente", 1)` = «Al día siguiente · día 1»; `timingLabel("Día 3", 3)` = «Día 3». La página de seguimiento lo usa.
- **CA-38 (D-2)** Con un producto con 2 flujos terminados, «Revisar la secuencia» del primero abre su propia secuencia (`?secuencia=<id del paso>`); un `?secuencia=` de otra organización o de otro producto da 404; sin parámetro, se muestra la más reciente.
- **CA-39 (D-3)** `imagePromptProblems` y `ratioPromptProblems` rechazan «poster with the words SALE NOW, … no text, no letters, no logos, no watermark --ar 4:5», y también con «text saying», «headline», «caption» y «logo of»; aceptan un prompt válido que solo contiene el cierre obligatorio.
- **CA-40 (O-1)** Un flujo simulado con un producto llamado «[TEST] Curso de café QA» termina el paso «Redacción» en `SUCCEEDED`; el `check` del copywriter sigue rechazando un marcador como «[Beneficio 1]» escrito por el modelo fuera de `SOCIAL_PROOF`.

### Cierre

- **CA-41** `npm run typecheck`, `npx eslint src tests scripts prisma`, `npx vitest run` y `npm run build` terminan sin errores; no hay `.skip`, `.only` ni `.todo` nuevos y ninguna aserción existente se relaja.
- **CA-42** Los textos de interfaz, prompts de sistema y mensajes de `check` nuevos están en español (salvo las escenas de `imagePrompt` y su cierre, en inglés). `SECURITY_MODEL.md`, `ARCHITECTURE.md` y `CHANGELOG.md` están actualizados.

## Riesgos y restricciones

- **Presupuesto de tiempo.** El paso `copy` ya consume 811,5 s de 840 s; por eso las páginas de upsell y downsell no pasan por `design`/`copy`/`review` sino que las redacta el agente nuevo en su propio paso (240,5 s). No se pueden subir los límites ni relajar la prueba.
- **Bloqueos en aprobaciones.** `requestApproval` con manejador toma `FOR UPDATE` sobre la organización y debe llamarse antes de insertar filas en la misma `tx`. Por eso las ofertas se insertan en una transacción y las solicitudes se piden en transacciones posteriores (una por oferta). Si una de estas falla, la oferta queda en `DRAFT` y se puede pedir desde la pantalla.
- **Enum en PostgreSQL.** `ALTER TYPE … ADD VALUE` no puede usarse en la misma transacción que lo crea; la migración no debe insertar filas con los valores nuevos (como en `20261109120000_section_types_pas`). Los `switch` exhaustivos sobre `SalesPageKind` y `SectionType` (etiquetas, vista, plantillas, `copywriter`) deben cubrir los valores nuevos; `typecheck` lo detecta.
- **Precio inventado.** El precio de la IA es una propuesta declarada; nunca llega a una página, al texto copiable ni a una regla de publicación sin `approvedPrice`. Descuentos, bonos, garantías, cuotas no registradas y urgencia están prohibidos por `check`, no solo por el prompt.
- **Aprobación.** Riesgo 3 (`offer.approve`). Con más de un miembro siempre decide una persona; el modo dueño único solo aprueba con su interruptor de ofertas, por código determinista (`sole-owner:v1`), auditado. El agente nunca aprueba ni escribe el enlace de pago.
- **Rechazo que avergüenza.** El texto lo fija el código y la publicación valida cualquier edición humana.
- **Datos REAL/TEST/DEMO.** `Offer`, `Product` y `SalesPage` no tienen `dataOrigin`; las ofertas complementarias tampoco lo necesitan porque no alimentan paneles. Las páginas generadas por el simulado llevan `simulated: true` y no se pueden publicar. Los scripts de verificación manual solo tocan datos TEST.
- **Multi-tenant.** Toda consulta nueva filtra por `organizationId`; las FK a `Offer`, `Product`, `SalesPage` y `SalesPageFlow` se comprueban en la misma organización antes de escribir.
- **Límite de ejecuciones.** El flujo añade una ejecución de IA más (30 por hora y organización); en pruebas manuales puede agotarse, como vio QA en la fase 3.
- **Pagos.** La app no cobra ni confirma compras: depende de que la persona configure su checkout externo para redirigir a la página de upsell. La pantalla lo indica.

## Siguientes iteraciones

1. Sección opcional del order bump en la página de venta, junto al precio.
2. Tarea en segundo plano para proponer ofertas complementarias fuera del flujo y creación manual desde cero.
3. Plantillas de embudo con upsell y downsell en «Nuevo embudo».
4. Métricas de bump, upsell y downsell cuando exista un origen de datos real del checkout.
