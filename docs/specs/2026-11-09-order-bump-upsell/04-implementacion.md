# Implementación: order bump, upsell y downsell (fase 4 del embudo PAS)

Fecha: 2026-11-09 · Paso 4 (implementación) · Entradas: `01-especificacion.md` (CA-1 a CA-42), `02-arquitectura.md` (con A-1 a A-4) y `03-diseno-ux.md` (con la decisión aceptada de quitar la barra fija en upsell y downsell). Incluye D-1, D-2, D-3 y O-1 de la fase 3.

## Estado de la migración (leer primero)

- **SQL:** `prisma/migrations/20261109160000_complementary_offers/migration.sql`. **No está aplicada en desarrollo**: la aplica el coordinador.
- **Antes de tocar el esquema**, comprobé que no había drift:
  - `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` devolvió «This is an empty migration»;
  - `prisma migrate status` devolvió «Database schema is up to date!» (8 migraciones, puerto 5433).
  Las dos órdenes son de solo lectura.
- **Cómo se generó:** con `prisma migrate diff --from-schema <copia previa del esquema> --to-schema prisma/schema.prisma --script`, sin conectarse a ninguna base. Después moví a mano los tres `ALTER TYPE … ADD VALUE` al final, como pide la arquitectura.
- **Contenido, solo aditivo:**
  - 2 `CREATE TYPE`;
  - 1 `CREATE TABLE "ComplementaryOffer"`;
  - 4 `CREATE INDEX` (uno `UNIQUE` sobre `salesPageId`);
  - 5 `ADD CONSTRAINT … FOREIGN KEY` desde la tabla nueva;
  - `ALTER TYPE "SalesPageKind" ADD VALUE 'UPSELL'` y `'DOWNSELL'`, y `ALTER TYPE "SectionType" ADD VALUE 'DECLINE'`.
  No hay `DROP`, `RENAME`, `ALTER COLUMN`, `UPDATE`, `DELETE` ni `INSERT`. Los valores nuevos no se usan en la migración (lo comprueba la prueba de CA-1).
- **`prisma generate` ya está ejecutado.** Hasta que se aplique la migración, el servidor de desarrollo del 3001 fallará en todo lo que lea la tabla nueva o su relación:
  - editor, vista previa y **páginas públicas `/p/…`**, porque `pageInclude` incluye `complementaryOffer`;
  - `/ofertas/[id]`;
  - `/productos/[id]` y el resultado del flujo;
  - el paso 9 del flujo.
  Las pruebas no se ven afectadas: usan su propia base y aplican todas las migraciones en cada ejecución.

## Comprobaciones (salida real)

`npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` → código de salida 0.

- `typecheck`: «✓ Types generated successfully» y `tsc --noEmit` sin errores.
- `eslint`: sin salida (0 problemas).
- `vitest`: **Test Files 45 passed (45) · Tests 557 passed (557)** · Duration 44,28 s.
  - `tests/complementary-offers.test.ts` (nuevo): 52 pruebas, todas en verde.
- No ejecuté `npm run build` (instrucción del coordinador; CA-41 queda pendiente de ese paso).
- **Capturas:** no las hice.
  - `.local/capturas/capturar.mjs` no existe.
  - Además, las pantallas nuevas no cargan en el 3001 hasta aplicar la migración.
  - La tarjeta y la vista se comprobaron con `renderToStaticMarkup` en las pruebas (CA-13 y CA-24).

## Archivos

### Datos

| Archivo | Cambio |
|---|---|
| `prisma/schema.prisma` | Enums `ComplementaryOfferKind` y `ComplementaryOfferStatus`; `SalesPageKind` + `UPSELL`, `DOWNSELL`; `SectionType` + `DECLINE`; modelo `ComplementaryOffer` (contrato de la arquitectura, con `@@index([organizationId, flowId])`); relaciones inversas en `Organization`, `Offer`, `Product`, `SalesPage` y `SalesPageFlow`. |
| `prisma/migrations/20261109160000_complementary_offers/migration.sql` | Nuevo (ver arriba). |

### Reglas, agente y servicios

| Archivo | Cambio |
|---|---|
| `src/server/modules/offers/complementary-rules.ts` (nuevo) | Funciones puras con `Decimal`: `orderBumpRange`, `bumpPriceProblems`, `upsellPriceProblems`, `downsellPriceProblems`, `downsellDistinctProblems`, `roundProposedPrice`, `DEFAULT_DECLINE_LABEL`, `SHAMING_DECLINE`, `declineLabelProblems`, `orderBumpCopyText`, `complementPriceFacts`, `complementHardProblems` (nueva: reglas duras compartidas por solicitud, manejador y publicación) y `complementWarnings`. |
| `src/server/modules/offers/complementary.ts` (nuevo) | Servicio. Funciones de la arquitectura: `insertFlowComplements` (`FOR UPDATE` sobre `Offer` con filtro de organización), `hasActiveComplements`, `findFlowComplements`, `listComplementaryOffers`, `updateComplementaryOffer`, `submitComplementaryOffer`, `applyComplementaryOfferDecision`, `revertPendingComplement` y `archiveComplementaryOffer`. Funciones nuevas: `attachComplementPage`, `flowComplementsSummary`, `complementApprovalTargets` y `productComplementsOfferId`. |
| `src/server/modules/agents/definitions/offer-complements.ts` (nuevo) | Agente `offer-complements` v1 (120 s × 2): esquemas de entrada y salida (A-1: `proposedPrice` como cadena), prompt en español, simulado DIGITAL y PHYSICAL, `normalize` y `check`. |
| `src/server/modules/agents/{types,registry}.ts` | `AgentKey` y registro. |
| `src/server/modules/agents/honesty.ts` | `DISCOUNT_PATTERN` y `stripKnownNames` (O-1). |
| `src/server/modules/agents/definitions/offers.ts` | Copywriter v9. El `check` quita los nombres conocidos (producto, oferta, embudo y `nextTitle`) antes de buscar corchetes (O-1). El prompt explica cómo pedir espacio libre sin pedir texto (D-3). |
| `src/server/modules/sales-pages/image-prompts.ts` | `TEXT_REQUEST` y `textRequestProblems`, con la excepción del espacio libre, aplicados en `imagePromptProblems` y `ratioPromptProblems` (D-3). |
| `src/server/modules/sales-pages/content.ts` | `COMPLEMENT_PAGE_KINDS` e `isComplementPage`. `PublishCheckInput.complement`. `publishProblems` con las reglas de UPSELL y DOWNSELL. `DECLINE` cuenta como sección rellenada automáticamente. `salesPageCopyBlocker` devuelve `"complement_page"`. |
| `src/server/modules/sales-pages/templates.ts` | Plantillas `upsell` y `downsell`, y `templateSections({ complementCheckoutUrl })`. |
| `src/server/modules/sales-pages/service.ts` | Cambios en las funciones existentes: `pageInclude.complementaryOffer` (con la principal vigente y el upsell activo); `nextFunnelStep` salta el downsell salvo desde el upsell; `FUNNEL_STEP_LABEL`; `funnelStepsOf` oculta el downsell; `pagePublishProblems` y `getPublishedPage` usan el precio aprobado de la complementaria. Funciones nuevas: `complementPageFacts` y `pageViewOffer`, `writeComplementCopy` y `setComplementCheckout`. Guardas: `createSalesPage` rechaza esas plantillas; `updateSalesPage` impide cambiar a o desde UPSELL o DOWNSELL y fuerza `offerId: null`; `updateSection` fija `#siguiente` en `DECLINE`; `generateWithCopywriter` no redacta esas páginas. |
| `src/server/modules/funnels/service.ts` | `insertComplementSteps`, que inserta tras la venta y renumera con `renumberSteps`, que ahora recibe `ctx` y filtra por organización. `cloneFunnel` pone `offerId: null` en las páginas UPSELL y DOWNSELL. |
| `src/server/modules/approvals/service.ts` | `HANDLERS["ComplementaryOffer:offer.approve"]`. `cancelApproval` llama a `revertPendingComplement`. `approvalTargets` enlaza a `/ofertas/{offerId}#complementarias`. |
| `src/server/modules/followup-sequences/{schema,service}.ts` | `timingLabel` (D-1). `getLatestSequence(ctx, productId, { sequenceId })` (D-2). |

### Flujo

| Archivo | Cambio |
|---|---|
| `sales-page-flow/steps.ts` | `FLOW_STEP_KEYS` + `extras`, `LEGACY_EXTRAS_MESSAGE` y `readSteps`, que encadena 5, 6, 7 y 8 pasos hasta 9. |
| `sales-page-flow/budget.ts` | `case "extras": agentWorstCaseMs("offer-complements")`. Las constantes no cambian. |
| `sales-page-flow/service.ts` | `runExtrasStep`, `STEP_RUNNERS.extras` y `SalesPageFlowView.complements`. |
| `sales-page-flow/messages.ts` | `EXTRAS_MESSAGES`. |

### Interfaz

| Archivo | Cambio |
|---|---|
| `src/app/(app)/ofertas/[id]/complementary-offers.tsx` (nuevo) | Tarjeta C-1 completa (precio, checkout, imagen, página, formularios, archivadas y estado vacío). |
| `src/app/(app)/ofertas/[id]/page.tsx` | Tarjeta tras «Versión vigente». `autoApprove = effective && switches.autoApproveOffers`. |
| `src/app/(app)/ofertas/actions.ts` | `updateComplementAction`, `submitComplementAction` y `archiveComplementAction`. |
| `src/components/sales-page-view.tsx` | `case "DECLINE"` (enlace de texto, `min-h-11`, `theme.muted`, `outline-current`). Antesala fija. Sin `StickyBuyBar`, sin saltos y sin precio en la portada en UPSELL y DOWNSELL. Precio compacto y «Precio pendiente de aprobación». El rechazo comparte la franja del precio. |
| `src/app/(app)/paginas/[id]/page.tsx` | `FIELDS.DECLINE` («Texto del enlace»), ayuda y enlace a `#complementarias` en el precio. En upsell y downsell no se ofrece el selector de oferta y el tipo de página no se puede cambiar. Vista previa con `pageViewOffer`. |
| `src/app/vista-previa/paginas/[id]/page.tsx` | `pageViewOffer`. |
| `src/app/(app)/paginas/nueva/page.tsx` | Oculta las plantillas de upsell y downsell. |
| `src/app/(app)/productos/[id]/page.tsx` | Botón «Ofertas complementarias». |
| `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx` | `ExtrasNote`, botón «Revisar las ofertas complementarias», fila «Ofertas complementarias», «Solo si rechazan el upsell» en el downsell, `FAILED_RESUME_NOTE.extras` y `?secuencia=` en los 3 enlaces (D-2). |
| `src/app/(app)/productos/[id]/seguimiento/page.tsx` | Lee `searchParams` (Promise) y usa `timingLabel` (D-1 y D-2). |
| `src/app/(app)/agentes/page.tsx` | Icono `Layers` y grupo «Atraer y vender». |
| `src/lib/labels.ts` | Etiquetas de la tabla de tokens del diseño. |

### Documentación y pruebas

- **Documentación:** `docs/CHANGELOG.md` (Añadido y Corregido del 2026-11-09), `docs/SECURITY_MODEL.md` (agentes, ofertas complementarias) y `docs/ARCHITECTURE.md` (agente, paso 9 y ADR-011).
- **Pruebas nuevas:** `tests/complementary-offers.test.ts`.
- **Pruebas existentes ajustadas.** Solo se ampliaron listas o se cambiaron valores exactos por el nuevo valor exacto; nada se aflojó, no hay `.skip`, `.only` ni `.todo`, y la aserción del presupuesto `toBeLessThanOrEqual(SALES_PAGE_FLOW_TIMEOUT_MS - RELAY_MARGIN_MS)` y sus constantes no cambian.
  - `tests/sales-page-flow.test.ts`:
    - las listas de pasos ganan `"extras"`;
    - los estados ganan un 9.º;
    - los recuentos de páginas pasan de 3 a 5, de 2 a 4 o de 3 a 5, con el orden exacto de los tipos;
    - en las páginas UPSELL y DOWNSELL se espera `offerId: null` (A-3);
    - en esas páginas, el precio fijo «Sí, lo quiero» lleva `agentRunId: null`;
    - en modo dueño único se esperan 4 aprobaciones automáticas (antes 1);
    - `slice(-2)` pasa a `slice(-3)`.
  - `tests/jobs.test.ts`: 9 estados; 4 páginas (antes 2).
  - `tests/ai.test.ts`: entrada de `offer-complements` en el mapa exhaustivo.
  - `tests/sales-page-pas.test.ts`: la versión del copywriter pasa de 8 a 9 (subida que pide la arquitectura).

## Desviaciones respecto al diseño y la arquitectura

1. **`listComplementaryOffers` devuelve `{ items, archived, main, bumpRange }`**, no un array. El diseño pedía que la vista recibiera `bumpRange` desde el servicio.
2. **`updateComplementaryOffer` usa `intent`** (`link`, `price` o `texts`) en lugar de campos ocultos con los valores actuales.
   - Cada formulario envía solo lo suyo.
   - No hay `declineLabel`: el texto del rechazo se edita en la sección «Rechazo» del editor de la página, y la publicación lo valida.
3. **Enlace de la ficha del producto:** apunta a la oferta que tiene ofertas complementarias activas (`productComplementsOfferId`), no a «la oferta vigente». Así solo aparece cuando hay algo que ver.
4. **`check` del agente.**
   - Rechaza cualquier corchete que quede tras quitar los nombres conocidos (más estricto que `markerProblems`): estas ofertas no tienen textos por completar.
   - `DISCOUNT_PATTERN` incluye «más barato»; por eso el prompt pide no usarlo. La ayuda fija de la interfaz sí dice «más simple y más barato»: es un texto del diseño, no de la IA.
5. **Las páginas nuevas se crean con `insertSalesPage`** y la disposición de la plantilla, con el diseño de la página de venta. Por eso se auditan `sales_page.create` y `funnel.step.add`.
6. **Guardas añadidas:**
   - crear páginas UPSELL o DOWNSELL a mano;
   - cambiarles el tipo;
   - redactarlas con el copywriter;
   - copiarlas con la oferta principal al clonar un embudo.
7. **Paso omitido:** un flujo antiguo de una sola página (sin embudo) también queda `SKIPPED`, con «Este tipo de embudo no tiene página de venta.».
8. **D-1:** la fecha se pinta con `timingLabel` en un solo `span`. Se pierde el gris más claro de «· día N».
9. **D-2:** la página llama a `orNotFound(getLatestSequence(tenant, id))` sin parámetro y a la variante con `{ sequenceId }` solo si llega `?secuencia`. Así la comprobación estática de `followup-sequence.test.ts` queda intacta.
10. **Mensaje en curso:** el paso usa `reportProgress` («Proponiendo el order bump, el upsell y el downsell…»), que además aborta si el flujo se canceló.
11. **Portada sin precio:** en UPSELL y DOWNSELL tampoco se muestra el precio en la portada, solo en el bloque de decisión.

## Cobertura de los criterios de aceptación

| CA | Dónde se cubre | Estado |
|---|---|---|
| 1 | Prueba sobre `migration.sql` (sentencias permitidas y `ADD VALUE` al final) y prueba de enums y tabla en la base de pruebas | ✔ (aplicada en la base de pruebas; desarrollo pendiente) |
| 2 | Esquema `Decimal(14,2)` y prueba estática sin `Number(`, `parseFloat` ni `toNumber(` en reglas, servicio y agente | ✔ |
| 3–7 | Pruebas puras de reglas, incluido `roundProposedPrice` | ✔ |
| 8–11 | Registro, límites y esquema JSON sin campos de enlace o garantía; simulado DIGITAL y PHYSICAL; 14 rechazos con mensajes en español; cuotas aceptadas si están registradas; textos del prompt | ✔ |
| 12 | Servicio y flujo: `priceProposed`, sin `approvedPrice`, `AGENT` y sin enlace. Pantalla: etiqueta «Precio propuesto (IA)» | ✔ (pantalla sin captura) |
| 13 | `publishProblems` y render sin precio; flujo: `pageViewOffer` null y ningún precio, ni propuesto ni principal, en el HTML | ✔ |
| 14 | Servicio y flujo: `APPROVED`, `sole-owner:v1`, `amount: null` y auditoría `approval.approve` | ✔ |
| 15 | Interruptor apagado, 2 miembros, aprobar y rechazar | ✔ |
| 16 | `decideApproval` con AGENT o MEMBER lanza `ForbiddenError`; comprobación estática del agente | ✔ |
| 17 | Precio y textos sobre pendiente y aprobada: borrador, cancelación y auditoría; reglas duras al editar | ✔ |
| 18 | `http` y espacios rechazados; el enlace no reabre la aprobación; propagación al «Sí, lo quiero» en borrador | ✔ |
| 19 | `cancelApproval` y `approvalTargets` | ✔ |
| 20 | Plantillas, tipos y etiquetas | ✔ |
| 21–23 | Flujo DIGITAL y PHYSICAL: orden y `funnelStep`, `nextFunnelStep`, nadie llega al downsell, prompts válidos | ✔ |
| 24 | Render: enlace subrayado sin `bg-[var(--accent)]` y sin barra fija | ✔ (5 temas sin captura) |
| 25 | Upsell completo devuelve `[]`; casos de fallo; pruebas antiguas sin cambios | ✔ |
| 26–27 | 9 pasos, 3 ofertas y 2 páginas; 1 `AgentRun`; reanudar no duplica | ✔ |
| 28 | `SERVICE` y `captacion-gracias` dan `SKIPPED` y no crean nada | ✔ |
| 29 | `readSteps` sobre 8 pasos | ✔ |
| 30 | 240 500 ms y constantes | ✔ |
| 31 | Cancelación durante el agente: 0 ofertas, 0 páginas y 0 auditorías; doble inserción da `PolicyError` | ✔ |
| 32 | Tarjeta implementada | ⚠ sin captura a 390, 768 ni 1440 px (pendiente para QA) |
| 33 | Un MEMBER pide la aprobación pero no decide; un VIEWER da `ForbiddenError` en el servicio; la tarjeta oculta los formularios sin `data:write` | ✔ (pantalla sin captura) |
| 34 | `flow.complements`; fila y botón en la vista del flujo | ✔ (pantalla sin captura) |
| 35 | Servicio: `NotFoundError` desde otra organización en `list`, `update`, `submit` y `archive` | ⚠ falta la comprobación HTTP de `/ofertas/{id}` de otra organización (servidor bloqueado hasta la migración) |
| 36 | Funciones de honestidad sobre las filas y páginas guardadas | ✔ |
| 37–40 | D-1, D-2 (2 flujos, otra organización, otro producto, id inválido), D-3 (5 patrones, «reading a book», escenas simuladas) y O-1 (flujo con «[TEST] Curso de café QA» y «[Beneficio 1]» rechazado) | ✔ |
| 41 | typecheck, eslint y vitest en verde; sin `.skip`, `.only` ni `.todo` | ⚠ `npm run build` no ejecutado |
| 42 | Textos en español; documentación actualizada | ✔ |

## Qué debe revisar QA con más cuidado

1. **Tras aplicar la migración**, que todo vuelva a cargar en el 3001: páginas públicas `/p/…`, editor y vista previa (usan `pageInclude` con `complementaryOffer`). Después, ejecutar `npm run build`.
2. **Capturas del diseño** a 390, 768 y 1440 px:
   - `/ofertas/<id>` con las 3 en borrador, con alguna aprobada, sin complementarias y con alguna archivada;
   - `/vista-previa/paginas/<upsell>` en los temas `claro` y `oscuro` (contraste y foco de «No, gracias», separación de 12–16 px con el precio);
   - `/productos/<id>/pagina-ia/<flowId>` terminado, con los 4 botones apilados en móvil.
3. **CA-35 por HTTP:** `/ofertas/{id}` de otra organización debe dar 404.
4. **Modo dueño único:** el paso aprueba las 3 solas (también en los flujos lanzados desde Descubrir). Revisar que el resumen de Aprobaciones y la pestaña «Automáticas» se lean bien con `entityType` `ComplementaryOffer`.
5. **Enlace de pago con la página pendiente de publicación:** `setComplementCheckout` usa `ensureEditable`, que retira la solicitud de publicación y devuelve la página a borrador. Con la página publicada no la toca, y el mensaje de la acción lo explica.
6. **Falsos positivos del `check` con un modelo real:**
   - `DISCOUNT_PATTERN` («rebaja», «más barato»);
   - `TEXT_REQUEST` («saying», «headline» fuera del espacio libre);
   - el corchete estricto.
   Con el simulado no fallan, pero un modelo real podría agotar los 2 intentos.
7. **Precio de la principal cambiado después de aprobar las complementarias:**
   - la tarjeta muestra avisos (`complementWarnings`);
   - la publicación del upsell o el downsell se bloquea (`hardProblems`);
   - el manejador vuelve a validar al aprobar.
8. **Editor de la sección «Rechazo»:** solo se ve el campo «Texto del enlace»; al guardar se fija `#siguiente`, y un texto que avergüenza bloquea la publicación.

## Vuelta 1 de corrección (2026-11-09)

Corrige D-1, D-2 y D-3 de `05-qa.md`. Sin migraciones ni cambios en el esquema.

### D-1 (media). «No, gracias» del upsell volvía a la misma página

- `src/server/modules/sales-pages/service.ts`: nueva función pura `publishedNextFunnelStep(page)`, que usa `getPublishedPage` para calcular `nextStepPath`.
  - Solo devuelve páginas **posteriores** a la actual y **publicadas**, nunca la misma ni una anterior. Por eso no puede haber bucles.
  - Desde el upsell: devuelve el downsell si está publicado. Si está en borrador o archivado, lo salta y devuelve el siguiente paso que no sea downsell (gracias), siempre que esté publicado.
  - Desde el resto de páginas: devuelve el siguiente paso que no sea downsell, si está publicado. Ningún otro tipo de paso se salta: una venta no lleva a gracias si el paso intermedio no está publicado.
  - Embudo archivado o última página: `null`.
  - `nextFunnelStep` (en cualquier estado) no cambia. Lo siguen usando la regla de publicación (`hasNextStep`) y el editor.
- `src/app/p/[orgSlug]/[pageSlug]/page.tsx`: si una sección lleva a `#siguiente` y no hay `nextStepPath`, `resolveLink` devuelve `null` y la vista no pinta el botón ni el «No, gracias». Es lo que ya decía el comentario de `getPublishedPage` («el botón "siguiente" desaparece si no hay un paso posterior publicado»), pero no estaba implementado. Ninguna página muestra un enlace de paso siguiente que vuelva a ella misma.
- `ir/[sectionId]/route.ts`: solo se añade un comentario y el comportamiento no cambia. Sin `nextStepPath`, la ruta sigue redirigiendo a la propia página, como antes para `#siguiente`. Ahora solo se llega ahí con un enlace antiguo (cacheado o copiado). No redirige fuera ni a un destino que venga de la URL.
- El «Sí, lo quiero» no se ve afectado, porque su destino es el `checkoutUrl` guardado en la sección.

### D-2 (baja). Texto sin comillas colado en el espacio libre

- `src/server/modules/sales-pages/image-prompts.ts`: `FREE_SPACE` solo descuenta la frase si la cláusula termina justo después de «for (the) headline/title/copy/text». Acepta un «text/copy/overlay/placement» opcional, seguido de una coma o del final del texto.
  - «negative space for the headline SALE NOW 50 OFF» y «empty space for headline: BUY TODAY»: ya no se descuentan, y `TEXT_REQUEST` las rechaza por «headline».
  - «negative space on the right third for headline, …» (la frase de la skill y de los simulados) y «copy space for text overlay»: siguen aceptadas.

### D-3 (baja). Downsell físico más caro que la oferta principal

- `src/server/modules/agents/definitions/offer-complements.ts`:
  - el simulado PHYSICAL propone el downsell al 80 % del precio principal: 144 000 con una oferta de 180 000, y sigue por debajo del upsell (450 000). La nota de precio dice «por debajo del upsell y del precio principal». El simulado DIGITAL no cambia (270 000);
  - el catálogo físico del `systemPrompt` dice ahora «unidad sin accesorios, con un precio que no supera el principal».
- **No he añadido una regla dura nueva.** La especificación (S-4 y CA-4) fija como reglas duras solo «upsell > principal» y «downsell < upsell». Además, `ComplementaryOffer` no guarda qué elemento del catálogo es (unidad sin accesorios o pago en cuotas), así que una regla «downsell ≤ principal» por tipo de producto no tiene respaldo en la especificación y bloquearía casos válidos. Si se quiere esa regla, hay que decidirlo y añadirla a la especificación primero.

### Pruebas añadidas (`tests/complementary-offers.test.ts`, bloque «vuelta 1 de corrección de la fase 4»)

- D-1:
  - todo publicado: el upsell lleva al downsell, el downsell a gracias y la venta nunca al downsell;
  - downsell en `DRAFT` y en `ARCHIVED` (2 casos): el upsell lleva a gracias y nunca a sí mismo, y `nextFunnelStep` sigue viendo el downsell;
  - gracias sin publicar o archivada: `null` desde el upsell y desde el downsell. También `null` con el embudo archivado y en la última página;
  - las 27 combinaciones de estados de upsell, downsell y gracias: el paso siguiente siempre está publicado, es posterior y solo se llega al downsell desde el upsell;
  - vista renderizada: sin paso siguiente no hay «No, gracias», y el «Sí, lo quiero» se pinta igual en los dos casos;
  - prueba estática: `getPublishedPage` usa `publishedNextFunnelStep` y la página pública oculta el enlace.
- D-2: 3 prompts con texto colado se rechazan en `imagePromptProblems` y `ratioPromptProblems`, y 3 de espacio libre se aceptan.
- D-3: el simulado PHYSICAL pasa `check`, el downsell vale 144 000, es ≤ 180 000 y es < upsell.
- No se ha modificado ni relajado ninguna prueba existente.

### Comprobaciones (salida real)

```
npm run typecheck                    → «✓ Types generated successfully», tsc sin errores
npx eslint src tests scripts prisma  → sin salida, exit 0
npx vitest run                       → Test Files 45 passed (45) · Tests 566 passed (566) · exit 0 (antes 557; +9)
```

### Qué debe revisar QA

1. **Por HTTP en el 3001**, con datos TEST:
   - upsell publicado con el downsell en borrador o archivado: «No, gracias» → 303 a gracias;
   - además con gracias sin publicar: el upsell no muestra «No, gracias» y el «Sí, lo quiero» sigue igual.
   No he podido comprobarlo visualmente: `.local/capturas/capturar.mjs` no existe (lo mismo que anotó QA). La vista sin enlace está cubierta por una prueba de renderizado.
2. **Página publicada sin paso siguiente publicado:** ahora oculta el botón `#siguiente` en todas las páginas de embudo, no solo en el upsell. Antes el botón aparecía y su ruta volvía a la misma página. Conviene revisar una venta o un registro con el paso siguiente sin publicar.
3. **Decisión de producto pendiente (D-3):** si «downsell ≤ precio principal» debe ser una regla dura. Ahora es solo una indicación al modelo.
