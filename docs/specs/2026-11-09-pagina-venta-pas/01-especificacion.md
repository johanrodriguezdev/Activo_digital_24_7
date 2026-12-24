# Especificación: página de venta PAS en la app

Fecha: 2026-11-09 · Paso 1 (análisis de requisitos) · Entrada: [`00-requerimiento.md`](./00-requerimiento.md). Método de referencia: `.claude/skills/embudo-de-ventas/SKILL.md`, `references/variantes-producto.md` y `references/prompts-imagen.md`.

## Requerimiento original

El texto literal está en [`00-requerimiento.md`](./00-requerimiento.md). Se resume aquí sin cambiar su contenido.

> El usuario creó la skill de Claude Code `.claude/skills/embudo-de-ventas`. Construye embudos con el ángulo PAS: Problema → Agitación → Solución con mecanismo único. Para cada sección da un texto final y un prompt de imagen en inglés, y no inventa pruebas ni urgencia.
>
> Quiere que la app genere lo mismo al usar «Crear embudo con IA» (`src/server/modules/sales-page-flow`) con los datos del producto. […]
>
> El alcance decidido por el usuario es «PAS completo», con migración solo aditiva. Esta fase cubre **solo la página de venta**. Hooks, secuencia, order bump y upsell van en fases posteriores.
>
> Alcance:
> 1. Cuatro tipos de sección nuevos (`AGITATION`, `MECHANISM`, `SOCIAL_PROOF`, `URGENCY`).
> 2. Plantilla «Venta PAS» (`venta-pas`) de 12 secciones, con variante digital y física.
> 3. Copywriter v8 con el método PAS y sus reglas de honestidad.
> 4. Prompts de imagen por sección (`imageBrief` e `imagePrompt`).
> 5. El diseñador de páginas puede elegir `venta-pas`.
> 6. Corrección de los 4 defectos bajos de `2026-11-08-modo-dueno-unico/05-qa.md`.
> 7. Pruebas.
>
> Fuera de alcance: generar imágenes reales, anuncios, secuencias, order bump y upsell. Restricciones: migración solo aditiva, no se lee `.env`, textos en español.

## Interpretación

**Problema.** Hoy, «Crear embudo con IA» produce una página de venta genérica: problema, beneficios, pasos y precio. No tiene agitación, mecanismo único, prueba social ni urgencia, y no ayuda con las imágenes. El dueño de una pequeña empresa que vende un producto digital o físico tiene que rehacer el argumento a mano y buscar las imágenes por su cuenta.

**Para quién.** Para quien lanza el flujo desde la ficha de producto (o desde Descubrir, en modo dueño único) y para quien después edita la página en `/paginas/[id]`.

**Resultado esperado.** Al terminar el flujo, la página principal de venta de un producto digital o físico usa la estructura PAS de 12 bloques. El texto se redacta a partir de un brief (avatar, problema, agitación, mecanismo y promesa), y cada sección trae una imagen sugerida y un prompt en inglés que se puede copiar. Todo sin inventar testimonios, cifras ni urgencia.

**Supuestos** (decisiones tomadas ante ambigüedades o falta de datos):

- **S-1. Urgencia.** La app no tiene ningún campo donde registrar una urgencia real. `OfferVersion` no guarda fecha de cierre, cupos ni bonos limitados; `Product.stockQuantity` existe, pero cambia con el tiempo y una página estática lo dejaría desfasado. Por tanto, en esta iteración ninguna oferta registra una condición de urgencia, y la sección URGENCY **siempre** nace desactivada con la nota. Registrar la urgencia en la oferta queda para una iteración siguiente. La entrada del copywriter no recibe un campo de urgencia: añadirlo sin una fuente real invitaría a inventarlo.
- **S-2. Prueba social.** Tampoco existe un registro de testimonios. Por tanto, SOCIAL_PROOF siempre lleva marcadores entre corchetes. El diseñador **no** la activa (activarla dejaría la página sin poder publicarse por los marcadores). La sección queda creada y desactivada, con los marcadores y las instrucciones para conseguir testimonios. Una persona la activa cuando tiene testimonios reales y los escribe.
- **S-3. «12 secciones».** Son los 12 bloques del método. Como el bloque 8 (oferta) son dos filas, PRICING y BONUSES, y la plantilla añade IMAGE (foto real) y TERMS (envío y devoluciones), ambas desactivadas por defecto, la plantilla tiene **15 filas de sección**. El orden y los tipos son los mismos en las dos variantes, para que el diseñador vea una sola lista de secciones por plantilla. La variante (digital o física) solo cambia el texto guía, la sugerencia de imagen y la activación por defecto de algunas filas.
- **S-4. Variante.** Se mantiene una sola clave, `venta-pas`, y la variante se elige por el `ProductType` del producto al crear las secciones. `SERVICE` usa la variante digital.
- **S-5. Embudos que cambian.** Pasan a usar `venta-pas` las plantillas de embudo por defecto de cada tipo: `captacion-venta-gracias` (DIGITAL) y `producto-fisico-gracias` (PHYSICAL). `venta-gracias` mantiene `venta-corta`, porque su propósito es una venta directa y breve. Las plantillas de página antiguas (`venta-completa`, `venta-corta` y `producto-fisico`) se conservan sin cambios.
- **S-6. Quién genera los prompts de imagen.** Los genera el **copywriter**, en el mismo paso que el texto: es el único agente que tiene el texto final de cada sección. El diseñador no ve el texto. Los colores de marca son el `accent` del diseño de la página, porque el producto no tiene campo de colores. Si no hay acento, el prompt usa una paleta neutra.
- **S-7. Brief.** El brief forma parte de la salida del copywriter y queda guardado en la ejecución del agente (`/agentes/ejecuciones/[id]`, enlazada desde «Redactado por IA»). No tiene una pantalla nueva en esta iteración.
- **S-8. Edición de los campos de imagen.** `imageBrief` e `imagePrompt` se muestran en el editor en solo lectura, con «Copiar prompt». Se conservan cuando una persona guarda la sección y se borran si el copywriter vuelve a redactarla sin proponerlos.
- **S-9. Capturas.** No hay capturas del estado actual: `.local/capturas/capturar.mjs` no existe en el repositorio. El diseño UX (paso 3) debe hacerlas si añade el script.

## Estado actual

| Pieza | Archivo | Qué hay hoy |
|---|---|---|
| Enum de secciones | `prisma/schema.prisma:159` | 15 valores, de `HERO` a `BONUSES`. No hay AGITATION, MECHANISM, SOCIAL_PROOF ni URGENCY. |
| Contenido de sección | `src/server/modules/sales-pages/content.ts` | `storedContentSchema`: title, body, items, ctaLabel, ctaUrl, mediaUrl, askPhone, marketingOptIn, simulated, needsReview, agentRunId y reviewWarnings. Hay además `COPY_SECTION_TYPES`, `OFFER_SECTION_TYPES`, `DEFAULT_SECTIONS` y `publishProblems`. Los marcadores entre corchetes (`PLACEHOLDER_RE`, de 2 a 160 caracteres) bloquean la publicación de las secciones activas. |
| Plantillas | `src/server/modules/sales-pages/templates.ts` | 8 plantillas de página. `SALES_TEMPLATE_KEYS` contiene `venta-completa`, `venta-corta` y `producto-fisico`. Hay 6 plantillas de embudo y `MAX_FUNNEL_STEPS = 3`. `templateSections(template, opts)` no recibe el tipo de producto. |
| Creación de páginas | `sales-pages/service.ts:251` (`insertSalesPage`), `funnels/service.ts:80` y `:132` | Llaman a `templateSections` sin el tipo de producto. |
| Copywriter | `agents/definitions/offers.ts:66` | `promptVersion: 7`, con límites de 5000 tokens, 120 s y 2 intentos. Prohíbe los corchetes. `LIST_SECTIONS` y `BUTTON_SECTIONS` son listas fijas. `check` comprueba afirmaciones, enlaces, el formato de las FAQ y las estimaciones. |
| Diseñador | `agents/definitions/page-design.ts` | `promptVersion: 6`. `TEMPLATE_BY_PRODUCT_TYPE` asigna PHYSICAL a `producto-fisico`, DIGITAL a `venta-completa` y SERVICE a `venta-corta`. Nunca activa IMAGE ni VIDEO, ni GUARANTEE o BONUSES sin datos. |
| Revisor de afirmaciones | `agents/definitions/claims-review.ts` | Admite hasta 20 secciones de cualquier `SectionType`. Sus avisos deterministas salen de `findUnsupportedClaims` y `mismatchedAmounts`. Su prompt ya menciona la urgencia y la salud o las finanzas. |
| Guardas | `agents/guards.ts` | `CLAIM_PATTERNS`: garantía, testimonio, certificación, descuento y resultado prometido. La palabra «testimonio» en cualquier texto activo bloquea la publicación. |
| Recomendador de embudo | `agents/definitions/funnel-plan.ts` | Por defecto, DIGITAL usa `captacion-venta-gracias` y PHYSICAL usa `producto-fisico-gracias`. |
| Flujo | `sales-page-flow/service.ts` (pasos design, copy y review) y `budget.ts` | El presupuesto exige que cada paso quepa en `900 s − 60 s`, y lo comprueba `tests/sales-page-flow.test.ts:670`. El paso de copia vale «páginas × peor caso del copywriter». |
| Redacción | `sales-pages/service.ts:500` (`generateWithCopywriter`) | Solo redacta las secciones **activas** de `COPY_SECTION_TYPES`. Guarda las estimaciones como `reviewWarnings`. |
| Edición humana | `sales-pages/service.ts:343` (`updateSection`) | Reconstruye `content` campo a campo. Cualquier campo nuevo que no se copie expresamente se pierde. |
| Render público | `src/components/sales-page-view.tsx:452` (`switch`) | Es un componente de servidor. Lo usan la página pública `src/app/p/[orgSlug]/[pageSlug]/page.tsx` y el editor. `JUMP_AFTER` y `ACTION_TYPES` son listas fijas. |
| Editor | `src/app/(app)/paginas/[id]/page.tsx` | `SECTION_HINTS`, `FIELDS: Record<SectionType, Fields>` y `SectionEditor`. El componente cliente `src/components/copy-button.tsx` ya existe. |
| Etiquetas | `src/lib/labels.ts:52` | `sectionType` tiene 15 etiquetas. |
| Defecto (a) | `docs/CHANGELOG.md:13` y `:21` | Dicen «pendiente de aplicar en la base de datos de desarrollo». |
| Defecto (b) | `approvals/requests.ts:60` y `organizations/sole-owner.ts:48` | Con manejador, `requestApproval` siempre llama a `getSoleOwnerMode(..., { lock: true })`. |
| Defecto (c) | `src/app/(app)/admin/sole-owner-card.tsx:48` | La línea de estado estática lleva `role="status"`. |
| Defecto (d) | `catalog/auto-import.ts:63` | Usa `getSoleOwnerStatus` (número de miembros) y no el ajuste `soleOwnerMode`. |

## Historias de usuario

- **H-1.** Como dueño de un producto digital o físico, quiero que «Crear embudo con IA» me entregue una página de venta con problema, agitación, mecanismo único, presentación, beneficios, oferta, garantía y preguntas, para no tener que construir el argumento desde cero.
- **H-2.** Como editor de la página, quiero ver en cada sección qué imagen usar y un prompt en inglés que pueda copiar con un clic, para generarla en Midjourney, Ideogram o DALL·E sin texto deformado.
- **H-3.** Como dueño responsable, quiero que la app nunca invente testimonios ni urgencia y me diga qué necesito para activarlos, para no publicar nada falso.
- **H-4.** Como dueño con el modo dueño único apagado, quiero que Descubrir no importe productos por su cuenta y me avise de ello.

## Reglas de negocio

- **RN-1.** Los cuatro tipos nuevos se añaden **al final** del enum, con `ALTER TYPE "SectionType" ADD VALUE`. No se renombra, se borra ni se reordena nada.
- **RN-2.** **SOCIAL_PROOF**: nunca contiene testimonios redactados por la IA.
  - La plantilla y el copywriter dejan como `items` solo marcadores entre corchetes, de 160 caracteres como máximo y sin las palabras que detecta `CLAIM_PATTERNS`. Por ejemplo: «[Cita real de un cliente, con su permiso | Nombre y resultado concreto]».
  - El `body` explica cómo conseguir testimonios, también entre corchetes: prueba gratuita a cambio de opinión, reseña tras la entrega o encuesta postventa.
  - Se publica solo si está activa, sin marcadores y con `agentRunId = null`, es decir, si la escribió una persona.
  - El diseñador nunca la activa.
- **RN-3.** **URGENCY**: no hay ninguna condición de urgencia registrable (S-1).
  - El diseñador nunca la activa.
  - Si una persona la activa y pide redactar con IA, `generateWithCopywriter` no la manda al modelo. La deja **desactivada**, con el `body` «[Activa esta sección solo si tienes una urgencia real: fecha de cierre, cupos, stock o bono limitado]», y el resultado lo indica.
  - Se publica solo si está activa, sin marcadores y con `agentRunId = null`.
  - Nunca se muestran cuentas atrás ni contadores.
- **RN-4.** **AGITATION** y **MECHANISM** son secciones de texto, de `COPY_SECTION_TYPES`.
  - AGITATION es empática, no humillante. Expone el costo de no resolver el problema y lo que el lector ya probó sin éxito. No usa cifras ni datos de mercado que no estén registrados.
  - MECHANISM tiene un nombre memorable (`title`), explica por qué funciona cuando otras cosas fallan (`body`) y enumera de 2 a 4 pilares (`items`). No usa «científicamente probado», estudios ni avales.
- **RN-5.** Se mantienen las reglas de honestidad del copywriter v7: precio exacto, garantía y bonos solo si están registrados, sin enlaces, y estimaciones solo de datos operativos.
  - Se añade una regla para el **corchete**: solo se permite en SOCIAL_PROOF y URGENCY; en el resto de secciones sigue prohibido.
  - Se añade una regla sobre **salud**: no se dice que el producto cura, trata ni sustituye a un profesional.
  - Se añade una regla sobre **finanzas**: no se prometen ingresos ni rentabilidades.
  - El `check` del copywriter y los avisos deterministas del revisor detectan un conjunto acotado de expresiones: `cura`, `curar`, `tratamiento`, `sustituye a(l) médico`, `ingresos garantizados`, `rentabilidad garantizada` y `gana(rás) X al mes/día`. Estos patrones **no** se añaden a `CLAIM_PATTERNS` de `guards.ts`, para no bloquear la publicación de páginas que ya existen.
- **RN-6.** Copy:
  - Español neutro latinoamericano: tuteo, sin voseo, «celular», «computadora» y «dinero».
  - CTA con verbo más resultado.
  - Beneficio antes que característica.
  - Un único texto final por sección.
- **RN-7.** **Prompts de imagen.**
  - `imagePrompt` va en inglés, en un solo párrafo. Sigue la fórmula de `references/prompts-imagen.md`: sujeto, acción, entorno, encuadre, iluminación, estilo, paleta con hexadecimal y ánimo.
  - Termina en `no text, no letters, no logos, no watermark` seguido de la proporción: `--ar 16:9` en HERO y `--ar 4:5` o `--ar 1:1` en las secciones internas.
  - No contiene URL. No contiene comillas que pidan texto dentro de la imagen.
  - Tiene 1500 caracteres como máximo. `imageBrief` va en español y tiene 500 como máximo.
  - SOCIAL_PROOF **nunca** lleva `imagePrompt`. Su `imageBrief` recomienda fotos o videos reales de clientes, con permiso.
  - Las secciones que no necesitan imagen (URGENCY, FAQ, CTA y PRICING si procede) pueden llevar un `imageBrief` del tipo «Sin imagen: fondo liso con el color X» y el `imagePrompt` vacío.
  - En los productos físicos, el `imageBrief` de HERO e IMAGE recomienda una foto real del producto y avisa de que el generador no reproduce el producto exacto.
- **RN-8.** `imageBrief` e `imagePrompt` nunca se renderizan en la página pública ni se pasan a componentes cliente de la página pública. Son material de trabajo interno.
- **RN-9.** La migración es solo aditiva. `imageBrief` e `imagePrompt` viven en el JSON `content` con valor por defecto `null`, así que el contenido antiguo sigue validando.
- **RN-10.** Los límites del copywriter deben seguir cumpliendo el presupuesto del flujo:
  - `MAX_FUNNEL_STEPS × (maxAttempts × timeoutMs + esperas) ≤ 840 000 ms`.
  - Con 2 intentos, eso exige `timeoutMs ≤ 139 000`.
  - Se propone subir `maxOutputTokens` a unos 8000, con `timeoutMs` como máximo de 135 000.
  - No se relaja la prueba del presupuesto.

## Alcance

1. **Migración aditiva** `prisma/migrations/<ts>_section_types_pas/migration.sql`, con cuatro `ALTER TYPE "SectionType" ADD VALUE` (AGITATION, MECHANISM, SOCIAL_PROOF y URGENCY), y el enum actualizado en `schema.prisma`. Después se regenera el cliente.
2. **Etiquetas** en `src/lib/labels.ts`: «Agitación», «Mecanismo único», «Prueba social» y «Urgencia».
3. **Contenido** (`content.ts`):
   - `storedContentSchema` gana `imageBrief` (string de 500 como máximo, nullable, por defecto null) e `imagePrompt` (string de 1500 como máximo, nullable, por defecto null). También se actualiza `EMPTY_CONTENT`.
   - `COPY_SECTION_TYPES` incluye AGITATION, MECHANISM, SOCIAL_PROOF y URGENCY.
   - `publishProblems` añade las reglas de RN-2 y RN-3: con `agentRunId`, SOCIAL_PROOF y URGENCY no se publican. AGITATION, MECHANISM, SOCIAL_PROOF y URGENCY activas y vacías ya caen en la regla «activa pero vacía».
4. **Plantilla `venta-pas`** en `templates.ts`:
   - Lleva 15 filas: HERO, VALUE_PROPOSITION, AGITATION, MECHANISM, FEATURES, IMAGE (desactivada), BENEFITS, SOCIAL_PROOF (desactivada), PRICING, BONUSES (desactivada), GUARANTEE (desactivada), TERMS (desactivada), URGENCY (desactivada), FAQ y CTA. Su texto guía va entre corchetes, y su `imageBrief` es estático donde aplica (SOCIAL_PROOF, URGENCY y FAQ).
   - Variante física: textos de envío y pago contra entrega «si aplica» en FAQ, «foto real» en IMAGE y HERO, y «Envío y devoluciones» en TERMS.
   - `templateSections` acepta `productType` opcional. `insertSalesPage`, `insertFunnelFromTemplate` y `createFunnel` le pasan el tipo del producto.
   - `SALES_TEMPLATE_KEYS` incluye `venta-pas`.
   - Los embudos `captacion-venta-gracias` y `producto-fisico-gracias` usan `venta-pas` (S-5).
5. **Render público** (`sales-page-view.tsx`), con estilos coherentes con `Problem` y las demás tarjetas, y con los temas existentes:
   - AGITATION: titular, texto y lista con un icono neutro.
   - MECHANISM: el nombre del mecanismo como titular, el porqué y sus pilares numerados.
   - SOCIAL_PROOF: tarjetas de cita con el formato «Cita | Autor», sin estrellas ni contadores.
   - URGENCY: una franja destacada con titular, texto y botón opcional, sin cuenta atrás.
   - Se revisan `JUMP_AFTER` y `ACTION_TYPES`.
6. **Editor** (`paginas/[id]/page.tsx`):
   - `FIELDS` y `SECTION_HINTS` para los cuatro tipos. SOCIAL_PROOF muestra «Testimonios (uno por línea: Cita | Nombre)» y avisa de que solo se usan testimonios reales y con permiso. URGENCY explica que solo se activa con una urgencia real.
   - Un bloque «Imagen sugerida» muestra `imageBrief` y `imagePrompt` (este último en monoespaciado y en solo lectura) con `CopyButton` «Copiar prompt», solo si existen.
   - `updateSection` conserva `imageBrief` e `imagePrompt`. `duplicateSection` los copia.
   - «Añadir sección» ofrece los tipos nuevos.
7. **Copywriter v8** (`offers.ts`, `promptVersion: 8`):
   - Integra el método PAS de la skill en el prompt y las reglas de RN-4 a RN-7.
   - `outputSchema` gana `brief`, con avatar, problem, agitation, mechanism (name y why) y bigPromise, que se genera antes de `sections`. Cada sección gana `imageBrief` e `imagePrompt` (string, por defecto «»). La entrada gana `accent` (hexadecimal, nullable) para la paleta.
   - `LIST_SECTIONS` incluye AGITATION, MECHANISM y SOCIAL_PROOF.
   - El `mock` es determinista: escribe marcadores en SOCIAL_PROOF, no produce URGENCY con texto, genera prompts que terminan en el cierre sin texto con `--ar`, y un brief simulado.
   - `normalize` fuerza los marcadores de SOCIAL_PROOF, quita su `imagePrompt` y recorta los campos de imagen.
   - `check` rechaza: testimonios no marcados en SOCIAL_PROOF; corchetes fuera de SOCIAL_PROOF y URGENCY; `imagePrompt` sin el cierre `no text, no letters, no logos, no watermark` o sin proporción; prompts con URL; prompts en SOCIAL_PROOF; y las expresiones de salud y finanzas de RN-5.
   - Los límites cumplen RN-10.
8. **`generateWithCopywriter`** (`sales-pages/service.ts`):
   - Pasa `accent` y aplica RN-3 a URGENCY: no la envía al modelo, la desactiva y le escribe la nota.
   - Guarda `imageBrief` e `imagePrompt`: vacío se guarda como `null`.
   - El paso «copy» del flujo informa en su mensaje de que la urgencia y la prueba social quedaron pendientes cuando corresponda.
9. **Diseñador** (`page-design.ts`, `promptVersion: 7`):
   - `venta-pas` en la lista y en el prompt, recomendada por defecto para la venta.
   - `TEMPLATE_BY_PRODUCT_TYPE` asigna PHYSICAL y DIGITAL a `venta-pas`. SERVICE sigue con `venta-corta`.
   - `MEDIA_SECTIONS`, o una lista hermana, impide activar SOCIAL_PROOF y URGENCY en `mock`, `normalize` y `check`.
10. **Revisor de afirmaciones** (`claims-review.ts`, `promptVersion: 3`):
    - Su prompt cubre los cuatro tipos: agitación sin cifras inventadas, mecanismo sin avales, prueba social solo real y urgencia solo registrada.
    - `deterministicReviewWarnings` añade los patrones de salud y finanzas de RN-5, como avisos que no bloquean la publicación.
    - Los marcadores de SOCIAL_PROOF no generan avisos.
11. **Defectos de la fase anterior**:
    - (a) `docs/CHANGELOG.md:13` y `:21` dicen «aplicada en desarrollo». Antes de cambiar el texto, hay que comprobar el estado con `npm run db:*` o `prisma migrate status`, contra el puerto 5433.
    - (b) `requestApproval` lee `soleOwnerMode` sin bloquear la fila. Solo si está activo, toma el `FOR UPDATE` y vuelve a evaluar el modo. Con el modo apagado, no hay bloqueo y la solicitud queda pendiente. El contrato «llamar antes de insertar filas de la organización en la misma tx» se documenta junto a `requestApproval`.
    - (c) `sole-owner-card.tsx`: se quita `role="status"` de la línea de estado estática.
    - (d) `autoImportWinners`: con `soleOwnerMode = false`, no importa, deja `summary.mode = "paused"` y el aviso «Importación automática en pausa: el modo dueño único está desactivado.», y audita `catalog.auto_import.blocked` con `reason: "MODO_DESACTIVADO"`. Con más de un miembro mantiene el comportamiento actual.
12. **Pruebas** (Vitest). Las expectativas antiguas que cambian por diseño se **actualizan**, sin borrarlas: `tests/agents.test.ts:200-201`, `tests/sales-page-flow.test.ts:418,465`, `tests/jobs.test.ts:323` y la prueba de Descubrir con el modo apagado en `tests/catalog.test.ts`.
13. **Documentación**: entrada en `docs/CHANGELOG.md` y, si aplica, una nota en `docs/PRODUCT_REQUIREMENTS.md` sobre `venta-pas`.

## Fuera de alcance

- Generar imágenes con un proveedor de IA, subirlas o guardarlas.
- Etapas 1, 2, 4, 5 y 6 de la skill: anuncio gancho, pre-venta o advertorial, checkout con order bump, upsell y downsell, y secuencia de seguimiento. También la tabla de métricas de referencia.
- Variaciones A/B de titulares.
- Pantalla propia para ver o editar el brief (S-7).
- Edición manual de `imageBrief` e `imagePrompt` (S-8).
- Cambios en las plantillas antiguas o migración de páginas existentes a `venta-pas`.

**Siguientes iteraciones**:

- Campo «Condición de urgencia» en `OfferVersion`, decidido por una persona.
- Registro de testimonios reales con permiso, para que el copywriter los use.
- Colores de marca en el producto o la organización.
- Las etapas 3 y 4 de la skill.

## Criterios de aceptación

**Modelo y migración**

- **CA-1.** Existe una única migración nueva cuyo SQL contiene solo cuatro `ALTER TYPE "SectionType" ADD VALUE` (AGITATION, MECHANISM, SOCIAL_PROOF y URGENCY). No contiene `DROP`, `RENAME`, `ALTER COLUMN` ni `UPDATE`. `schema.prisma` lista los cuatro valores al final del enum.
- **CA-2.** `readContent` de un JSON antiguo sin `imageBrief` ni `imagePrompt` devuelve el contenido con ambos campos a `null`, sin caer en `EMPTY_CONTENT`. Un `imagePrompt` de 1501 caracteres no valida. Lo comprueba una prueba.
- **CA-3.** `label("sectionType", t)` devuelve «Agitación», «Mecanismo único», «Prueba social» y «Urgencia» para los tipos nuevos. `npm run typecheck` pasa, así que todos los `Record<SectionType, …>` están completos.

**Plantilla**

- **CA-4.** `pageTemplate("venta-pas")` es de tipo SALES. Sus tipos, en orden, son exactamente: HERO, VALUE_PROPOSITION, AGITATION, MECHANISM, FEATURES, IMAGE, BENEFITS, SOCIAL_PROOF, PRICING, BONUSES, GUARANTEE, TERMS, URGENCY, FAQ y CTA. Cubre los 12 bloques del método en el orden pedido. Lo comprueba una prueba.
- **CA-5.** En `venta-pas`, SOCIAL_PROOF, URGENCY, IMAGE, BONUSES, GUARANTEE y TERMS nacen desactivadas. SOCIAL_PROOF trae marcadores entre corchetes de 160 caracteres como máximo, sin coincidencias con `CLAIM_PATTERNS`. URGENCY trae la nota «Activa esta sección solo si tienes una urgencia real…».
- **CA-6.** `templateSections(venta-pas, { productType: "PHYSICAL" })` y `templateSections(venta-pas, { productType: "DIGITAL" })` dan los mismos tipos en el mismo orden, pero distinto texto guía. La física menciona el envío en FAQ y la foto real en IMAGE.
- **CA-7.** `funnelTemplate("captacion-venta-gracias")` y `funnelTemplate("producto-fisico-gracias")` usan `venta-pas` en su paso de venta. `venta-completa`, `venta-corta` y `producto-fisico` siguen existiendo con las mismas secciones.
- **CA-8.** La prueba del presupuesto (`tests/sales-page-flow.test.ts`, «cada paso cabe») sigue pasando sin modificar `SALES_PAGE_FLOW_TIMEOUT_MS`, `RELAY_MARGIN_MS` ni `MAX_FUNNEL_STEPS`.

**Render y editor**

- **CA-9.** Una prueba renderiza `SalesPageView` (por ejemplo, con `renderToStaticMarkup`) con una sección de cada tipo nuevo con texto. El HTML contiene sus títulos e items, no contiene el `imagePrompt` ni el `imageBrief` de ninguna sección y no contiene `<script>` derivado del contenido.
- **CA-10.** La página pública `/p/<org>/<slug>` de una página publicada con `imagePrompt` en sus secciones no incluye ese texto en la respuesta HTML ni en la carga útil RSC. Se verifica con una prueba o, de forma manual, buscando el texto en el código fuente de la página.
- **CA-11.** En `/paginas/[id]`, una sección con `imagePrompt` muestra el bloque «Imagen sugerida» con el brief, el prompt y un botón «Copiar prompt» que copia exactamente `imagePrompt`. Una sección sin estos campos no muestra el bloque.
- **CA-12.** Guardar una sección como persona (`updateSection`) conserva `imageBrief` e `imagePrompt`. Duplicarla los copia. Lo comprueba una prueba.
- **CA-13.** «Añadir sección» permite añadir los cuatro tipos nuevos, y cada uno muestra en el editor los campos de `FIELDS` y su indicación de `SECTION_HINTS`.

**Copywriter v8**

- **CA-14.** `copywriter.promptVersion === 8`. El `systemPrompt` incluye las instrucciones del brief (avatar, problema, agitación, mecanismo con nombre y por qué funciona, y gran promesa), el español neutro latinoamericano, el CTA con verbo más resultado y las reglas de salud y finanzas.
- **CA-15.** Con `venta-pas` en el `mock`, la salida trae `brief` y una entrada por sección pedida. SOCIAL_PROOF solo tiene items entre corchetes y no tiene `imagePrompt`. Cada `imagePrompt` no vacío termina en `no text, no letters, no logos, no watermark` seguido de `--ar N:M`, y `check` devuelve `[]`.
- **CA-16.** `check` rechaza, con un mensaje en español, cada uno de estos casos en una prueba:
  - un testimonio sin corchetes en SOCIAL_PROOF;
  - un `imagePrompt` en SOCIAL_PROOF;
  - un `imagePrompt` sin el cierre sin texto;
  - un `imagePrompt` con `https://`;
  - un corchete en HERO;
  - «cura el dolor» en BENEFITS;
  - «ingresos garantizados» en HERO.
- **CA-17.** `normalize` convierte en marcadores un SOCIAL_PROOF con citas inventadas y quita su `imagePrompt`, de modo que `check` pasa sobre la salida normalizada.
- **CA-18.** `generateWithCopywriter` sobre una página `venta-pas` con URGENCY activada a mano termina con URGENCY desactivada, con la nota entre corchetes en `body` y sin `agentRunId`. La entrada enviada al agente no incluye URGENCY. Lo comprueba una prueba con el `mock`.
- **CA-19.** Tras `generateWithCopywriter`, las secciones redactadas guardan el `imageBrief` y el `imagePrompt` de la salida, con `null` si llegan vacíos. La entrada del agente incluye `accent` del diseño de la página.
- **CA-20.** `copywriter.limits` cumple `2 × timeoutMs + 500 ≤ 280 000` y `maxOutputTokens ≥ 7000`.

**Diseñador y revisor**

- **CA-21.** `page-designer.promptVersion === 7`. `SALES_TEMPLATE_KEYS` incluye `venta-pas`. El `mock` elige `venta-pas` para DIGITAL y PHYSICAL y `venta-corta` para SERVICE. `check` rechaza una salida que active SOCIAL_PROOF o URGENCY, y `normalize` las desactiva.
- **CA-22.** El flujo completo con el `mock` para un producto DIGITAL y para uno PHYSICAL crea la página de venta con la plantilla `venta-pas`. Sus 15 secciones están en el orden de CA-4, y SOCIAL_PROOF y URGENCY quedan desactivadas. Lo comprueba una prueba del flujo, actualizando las expectativas antiguas.
- **CA-23.** `claimsReviewer.promptVersion === 3` y su prompt menciona los cuatro tipos nuevos. `deterministicReviewWarnings` señala «cura» en una sección y no señala los marcadores de SOCIAL_PROOF de la plantilla.

**Publicación**

- **CA-24.** `publishProblems` impide publicar si:
  - SOCIAL_PROOF está activa con marcadores;
  - SOCIAL_PROOF está activa con `agentRunId`;
  - URGENCY está activa con `agentRunId`;
  - AGITATION o MECHANISM están activas y vacías.

  En cambio, permite publicar si SOCIAL_PROOF y URGENCY están desactivadas, o activas con texto de una persona sin marcadores ni palabras de `CLAIM_PATTERNS`.
- **CA-25.** Una página existente creada con `venta-completa` sigue dando los mismos `publishProblems` que antes del cambio. Lo comprueban las pruebas actuales sin cambios.

**Defectos anteriores**

- **CA-26.** (a) `docs/CHANGELOG.md` ya no dice «pendiente de aplicar» para `20261108130000_sole_owner_mode` ni para `20261108120000_catalog_candidates`, después de comprobar que están aplicadas.
- **CA-27.** (b) Con `soleOwnerMode = false`, `requestApproval` con manejador no ejecuta `SELECT … FOR UPDATE` sobre `Organization` y deja la solicitud en PENDING. Con el modo activo, sigue bloqueando la fila y la prueba de concurrencia del tope de gasto sigue dando un APPROVED y un PENDING. Hay un comentario con el contrato junto a `requestApproval`.
- **CA-28.** (c) `src/app/(app)/admin/sole-owner-card.tsx` no contiene `role="status"` en la línea de estado estática.
- **CA-29.** (d) Con un solo miembro y `soleOwnerMode = false`, `autoImportWinners` no crea productos ni flujos, devuelve `mode: "paused"` con el aviso de modo desactivado y audita `reason: "MODO_DESACTIVADO"`. Con el modo activo y un miembro, importa como antes.

**Calidad**

- **CA-30.** `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` y `npm run build` terminan sin errores. No se borra ni se marca `skip` ninguna prueba.
- **CA-31.** Todos los textos nuevos de la interfaz, los prompts de sistema y los mensajes de error están en español, salvo `imagePrompt`, que va en inglés por diseño.

## Riesgos y restricciones

- **Honestidad (riesgo principal).** El mayor riesgo es que el modelo invente testimonios, cifras o urgencia. Lo mitigan:
  - la `normalize` determinista de SOCIAL_PROOF;
  - URGENCY excluida del modelo;
  - el `check` y las reglas de `publishProblems` basadas en `agentRunId`;
  - los avisos del revisor.

  Nada de esto depende de que el modelo obedezca.
- **Falsos positivos.** Los patrones de salud y finanzas pueden marcar textos legítimos («se trata de…» no debe coincidir: usar límites de palabra y expresiones concretas). Por eso solo actúan en el `check` del copywriter (que reintenta) y como avisos del revisor, no en `CLAIM_PATTERNS`.
- **La palabra «testimonio»** bloquea la publicación (`CLAIM_PATTERNS`). Los marcadores y las etiquetas públicas de SOCIAL_PROOF deben evitarla. El titular público de la sección debe ser, por ejemplo, «Lo que dicen quienes ya lo usan», escrito por una persona. Hay que documentarlo en la indicación del editor.
- **Tiempo y tokens.** Con 13 secciones de texto más los prompts, la salida del copywriter crece. El límite de RN-10 es estricto. Si el proveedor real se queda sin tiempo, el paso falla y se reintenta. Hay que vigilar que los prompts sean breves (unas 90 palabras).
- **Enum de PostgreSQL.** Los valores añadidos con `ADD VALUE` no se pueden usar en la misma transacción de la migración. La migración no debe insertar datos. La base de pruebas se recrea en cada ejecución. La de desarrollo (puerto 5433) se migra con `npm run db:*`; nunca se usa el puerto 5432.
- **Datos REAL/TEST/DEMO.** El cambio no crea datos ni toca `dataOrigin`. Los scripts manuales en `.local/` solo deben usar datos TEST.
- **Permisos y aprobación.** No cambian. Redactar sigue exigiendo `data:write` y una oferta aprobada en venta. Publicar sigue requiriendo aprobación (riesgo 3) o la regla del dueño único. Los agentes no publican.
- **Seguridad del render.** El contenido sigue siendo texto plano en React, nunca `dangerouslySetInnerHTML`. Los prompts no se exponen en la página pública (RN-8, CA-10). `SalesPageView` es un componente de servidor: no se deben pasar `content` completos a componentes cliente públicos.
- **Defecto (b).** Leer el ajuste sin bloquear abre una carrera inocua: si el modo se activa justo después de la lectura, la solicitud queda pendiente. Es un fallo cerrado, aceptable. Si se desactiva, el bloqueo y la relectura lo detectan.
- **Pruebas que cambian por diseño.** Las expectativas de plantilla en `agents`, `sales-page-flow`, `jobs` y `catalog` cambian porque el comportamiento cambia. Se actualizan explicando el motivo en `04-implementacion.md`. No se relajan.
- **Secretos.** No se lee `.env`. Para saber si hay proveedor de IA real, solo se comprueba si la variable está definida.
