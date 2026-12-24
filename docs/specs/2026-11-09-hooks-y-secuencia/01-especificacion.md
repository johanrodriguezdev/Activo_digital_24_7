# Especificación: anuncio con 3 hooks y secuencia de 5 mensajes (fase 3 del embudo PAS)

Fecha: 2026-11-09 · Paso 1 (análisis) · Entrada: `00-requerimiento.md`. Actualizada en el paso 2 (arquitectura) con el cambio del coordinador sobre el pago contra entrega: S-6, CA-13 y CA-30.

## Requerimiento original

El texto literal está en `docs/specs/2026-11-09-hooks-y-secuencia/00-requerimiento.md` y se resume en:

> Fase 3 de la integración del método de la skill `.claude/skills/embudo-de-ventas` (embudo PAS).
> 1. **Anuncio gancho (etapa 1).** Ampliar el paso «Campaña» o el agente `campaign-assistant` para que genere, como borrador: 3 variaciones de hook con ángulos distintos (dolor, curiosidad o mecanismo, resultado o identidad); el texto principal, el titular y el CTA; el formato recomendado (imagen, carrusel o video corto); para video, el guion de los primeros 3 segundos; un prompt de imagen en inglés por variación, sin texto y con la proporción del anuncio (4:5 feed, 9:16 historias). Se guardan con la campaña o el embudo y se muestran en la pantalla de la campaña con «Copiar texto» y «Copiar prompt».
> 2. **Secuencia de seguimiento (etapa 6).** Un agente nuevo o una extensión redacta 5 mensajes (entrega, activación, recompra y referidos), cada uno con canal (email o WhatsApp), momento de envío, asunto si es email y texto completo. Digital: foco en la activación. Físico: confirmación del pedido, guía de envío, entrega con instrucciones de uso, petición de reseña o foto real, y recompra o referido. Con pago contra entrega, confirmación del pedido por WhatsApp. Borrador asociado al producto o al embudo, en una pantalla con «Copiar».
> 3. **Envío.** No se envía nada. Si algún día se envía, solo a contactos con consentimiento y pasando por el interruptor «enviar» del modo dueño único. Documentarlo.
> 4. **Honestidad**, con las mismas reglas que el copywriter.
> 5. **Flujo.** Integrar en «Crear embudo con IA» sin pasarse del presupuesto de tiempo (la prueba no se relaja). Si hace falta, la secuencia se genera en un paso o una tarea aparte.
> 6. **Pruebas**: `mock` y `check` (3 hooks distintos, 5 mensajes, prompts sin texto), nada inventado, aislamiento multi-tenant, integración en el flujo y presupuesto de tiempo.
>
> Fuera de alcance: enviar mensajes reales, publicar anuncios en Meta o TikTok, gastar presupuesto, order bump, upsell y downsell (fase 4). Restricciones: migración solo aditiva, no se lee `.env`, textos en español.

**Añadido por el coordinador:**

- Corregir los 2 defectos bajos de `docs/specs/2026-11-09-pagina-venta-pas/05-qa.md`:
  - (D1) en SOCIAL_PROOF, `normalize` del copywriter conserva un `title` o `body` del modelo que vaya entero entre corchetes;
  - (D2) el mensaje ambiguo del `check` del diseñador sobre la prueba social.
- **Pago contra entrega (paso 2).** No se detecta por el texto de las condiciones de la oferta, porque es frágil. Se añade un campo explícito y aditivo, `Product.cashOnDelivery Boolean @default(false)`:
  - es editable en el formulario del producto (sección de venta o envío);
  - los productos importados desde Dropi (catálogo, origen Dropi, Colombia) lo marcan como `true` al importarse.

## Interpretación

**Para quién.** Es para el dueño de una pequeña tienda, a menudo un dueño único que vende por dropshipping en Colombia con pago contra entrega, o que vende un producto digital. Hoy, al terminar «Crear embudo con IA», tiene páginas y una campaña con variantes genéricas. Le faltan dos piezas del método PAS:

- **El anuncio que lleva tráfico al embudo**, con 3 hooks para probar en A/B, el formato y el prompt de imagen listos para copiar en Meta y en su generador de imágenes.
- **Los mensajes posventa** que evitan pedidos no entregados (físico) o compras que nunca se usan (digital).

**Qué no cambia.** Todo es **borrador para copiar**. La app no publica, no envía y no gasta.

**Supuestos:**

- **S-1. Dónde viven los hooks.** Se guardan **con la campaña** que crea el paso «Campaña», que ya tiene `offerId`, `productId` y `salesPageId`. No hay ningún modelo «embudo» que agrupe la campaña: `Funnel` agrupa páginas. El arquitecto decide la forma concreta. Puede ser un bloque JSON validado con Zod en `Campaign`, columnas en `ContentVariant` o un modelo nuevo, siempre con una migración aditiva.
- **S-2. Quién genera los hooks.** Los genera el mismo `campaign-assistant`, con un indicador de entrada (por ejemplo `adKit: true`) que solo activa el paso «Campaña» del flujo. Así el paso sigue haciendo **una sola** llamada al modelo. La generación de variantes desde `/campanas/[id]` (`generateVariants`) no cambia: no pide el anuncio gancho.
- **S-3. Proporción de cada prompt.**
  - El formato «video corto» se usa en Reels, historias o TikTok y lleva `--ar 9:16`.
  - «Imagen» y «carrusel» se usan en el feed y llevan `--ar 4:5`.
  - Fuente: `references/prompts-imagen.md`, tabla de proporciones.
  - El formato se recomienda **una vez para el anuncio** y se aplica a sus 3 variaciones. Así las 3 se comparan en igualdad de condiciones, que es el sentido de un A/B de hooks.
- **S-4. Secuencia en un paso nuevo.** La secuencia se genera en un **paso nuevo del flujo, «Seguimiento»** (`sequence`), que va después de «Campaña» y llama a un **agente nuevo**, `followup-sequence`. No se amplía `followup-assistant`: ese agente propone un único mensaje para un prospecto concreto y filtra por sus consentimientos, que es otra función. El paso nuevo tiene su propio peor caso en `stepWorstCaseMs`. Si no cabe en lo que queda de la tarea, el relevo existente (`shouldRelay`) lo pasa a otra tarea.
- **S-5. Dónde vive la secuencia.** Se guarda **asociada al producto** y, si viene del flujo, también al flujo (`SalesPageFlow.id`) y a la oferta. Se ve en una pantalla del producto, por ejemplo `/productos/[id]/seguimiento`, enlazada desde la pantalla del flujo.
- **S-6. Pago contra entrega (modificado por el coordinador).**
  - Se añade el campo explícito `Product.cashOnDelivery Boolean @default(false)`, con una migración aditiva.
  - Se edita con una casilla «Pago contra entrega» en la sección «Proveedor y envío» del formulario del producto, visible solo en productos físicos.
  - La importación de un candidato de Descubrir (Dropi, Colombia) lo guarda como `true`.
  - **Pago contra entrega efectivo:** el servicio lo calcula con una función pura y determinista, que da `true` solo si el producto es `PHYSICAL` y el campo vale `true`. No se analiza ningún texto (ni `purchaseConditions` ni `terms`) y no lo decide el modelo.
  - Los productos que ya se importaron no se rellenan automáticamente (sería un `UPDATE` de datos): la persona los marca en el formulario.
- **S-7. Canal de cada mensaje.**
  - El servicio calcula y pasa al agente los canales permitidos y el preferido. El agente nunca elige un canal fuera de esa lista.
  - Producto **físico**: WhatsApp es el preferido y el email está permitido.
  - Producto **digital**: el email es el preferido para la entrega del acceso y WhatsApp está permitido.
  - Para el «mercado» se toma la moneda de la organización (`Organization.currency`, COP por defecto) como indicador de Latinoamérica. Ningún país cambia la regla en esta iteración: queda documentado como supuesto.
- **S-8. Productos de tipo SERVICE.** Usan la variante digital (foco en la activación), igual que en la fase 2 (CA-6 de `2026-11-09-pagina-venta-pas`).
- **S-9. Datos que no existen en la app.** El enlace de acceso, el número de guía y la transportadora siempre quedan como marcadores entre corchetes. El plazo de envío usa `leadTimeMinDays` y `leadTimeMaxDays` si están registrados. Si no, queda como marcador o como valor estimado declarado, con el mismo patrón `estimates` del copywriter.

## Estado actual

**Flujo «Crear embudo con IA»** (`src/server/modules/sales-page-flow/`):

- **`steps.ts`.**
  - `FLOW_STEP_KEYS = ["offer","approval","funnel","design","copy","review","campaign"]`.
  - `flowStepsSchema` exige exactamente esas claves y en ese orden.
  - `readSteps` migra los flujos antiguos (`LEGACY_STEP_KEYS` y `PRE_CAMPAIGN_STEP_KEYS`): si la revisión ya terminó, el paso «Campaña» queda SKIPPED, y si no, PENDING.
- **`service.ts:862-904` `runCampaignStep`.**
  - Llama una vez a `campaign-assistant` con `kinds = FUNNEL_CAMPAIGN_KINDS` (`AD`, `SOCIAL_POST`, `EMAIL`), `variantsPerKind: 2` y `channel: "META"`.
  - Guarda la campaña en BORRADOR con `insertFunnelCampaign`, en la misma transacción que marca el paso. Si el flujo ya no está RUNNING, la transacción se revierte.
  - Es idempotente con `value`, que guarda el id de la campaña.
- **`budget.ts`.**
  - `SALES_PAGE_FLOW_TIMEOUT_MS = 900_000` y `RELAY_MARGIN_MS = 60_000`.
  - `agentWorstCaseMs` se calcula como maxAttempts × timeoutMs más las esperas.
  - El paso `campaign` tiene un peor caso de 2 × 90 000 + 500 = 180 500 ms.
  - El `switch` de `stepWorstCaseMs` es exhaustivo sobre `FlowStepKey`.
- **Prueba de presupuesto.** `tests/sales-page-flow.test.ts:667-674`, «cada paso de cada plantilla de embudo cabe solo en una tarea». Recorre una lista **literal** de claves que termina en `"campaign"`.
- **Pantalla del flujo.** `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx` muestra la campaña creada y el botón «Revisar la campaña» (líneas 92-111 y 319-322).

**Agentes** (`src/server/modules/agents/`):

- **`definitions/marketing.ts` `campaignAssistant`.**
  - `promptVersion: 2`, con límites de 3000 tokens, 90 000 ms y 2 intentos.
  - Su salida tiene `variants[]` (kind, title, body, callToAction, angle), `utm` y `testNotes`.
  - No genera hooks, formato, guion de video ni prompts de imagen.
  - Su `check` solo comprueba `findUnsupportedClaims` y el formato de los UTM.
- **`definitions/sales.ts:107` `followupAssistant`.** Genera un único mensaje para un prospecto, a partir de `allowedChannels`, que son los canales con consentimiento.
- **`definitions/offers.ts:83-95` `socialProofPlaceholder`.** La función `keep` conserva el `title` o el `body` del modelo si `isPlaceholderOnly` y no hay `CLAIM_PATTERNS` (**defecto D1**).
- **`definitions/page-design.ts:201-202`.**
  - Mensajes de `check` que se leen como órdenes: «Activa una imagen o un video: …» y «Activa la prueba social o la urgencia: … » (**defecto D2**).
  - Los mensajes de garantía y bonos siguen el mismo patrón («Activa la garantía sin que…»).
- **`registry.ts` y `types.ts`.** Contienen el catálogo cerrado de agentes. `AgentKey` es una unión literal.
- **Ayudas de imagen.** `src/server/modules/sales-pages/image-prompts.ts` contiene `IMAGE_PROMPT_CLOSING`, `IMAGE_PROMPT_END` (exige el cierre y `--ar N:M`), `withImageClosing`, `imagePromptProblems` y `paletteClause`. Están tipadas por `SectionType`: no sirven tal cual para un anuncio.
- **Guardas.** `guards.ts` tiene `CLAIM_PATTERNS` (garantía, testimonio, certificación, descuento y resultado prometido). `sensitive-claims.ts` tiene `findSensitiveClaims` (salud y finanzas). La urgencia («solo hoy», «últimas unidades») no está en `CLAIM_PATTERNS`.

**Campañas:**

- **Servicio.** `src/server/modules/campaigns/service.ts` tiene `insertFunnelCampaign` (491-539), `generateVariants` (541-565), `getCampaign` y `campaignResults`.
- **Pantalla `src/app/(app)/campanas/[id]/page.tsx`.**
  - Muestra la ruta «Escribir variantes → Aprobar → Enlace con UTM → Ejecutarla → Resultados» y la lista de variantes.
  - No tiene ningún bloque de anuncio gancho.
- **`CopyButton`** (`src/components/copy-button.tsx`) ya existe y es accesible: tiene `label` y `copiedMessage`, y anuncia la copia en una región `role="status"`.

**Productos y contactos** (`prisma/schema.prisma`):

- **`Product`.**
  - Tiene `type`, que es DIGITAL, PHYSICAL o SERVICE, más `sourcing`, `leadTimeMinDays`, `leadTimeMaxDays` y `shipsFromCountry`.
  - No tiene ningún campo de pago contra entrega (se añade en esta fase, S-6) ni de enlace de acceso.
  - La importación desde Descubrir (`catalog/service.ts`, alrededor de la línea 353) crea productos `PHYSICAL` con `sourcing: "DROPSHIPPING"` y moneda COP.
- **`OfferVersion`.** Incluye `purchaseConditions`, que se pasa al agente como `terms`.
- **`Contact` y `Consent`.** Un consentimiento tiene `purpose`, que puede ser DATA_PROCESSING, SALES_CONTACT, MARKETING_EMAIL o MARKETING_WHATSAPP, además de `granted` y `revokedAt`.
- **Modo dueño único.** `organizations/sole-owner-policy.ts` asocia la acción `followup.send` al interruptor `send` (`soleOwnerAutoSend`, apagado por defecto). Si no hay `consentRecorded === true`, la omite con `NO_CONSENT`.
- **Integración de envío.** No existe.

**Capturas.** No hay capturas del estado actual. `.local/capturas/capturar.mjs` no existe en el repositorio (comprobado) y las pantallas afectadas exigen sesión. Lo mismo indicó QA en la fase 2.

## Alcance

### A. Anuncio gancho (etapa 1)

1. **Salida ampliada de `campaign-assistant`** (`marketing.ts`).
   - Entrada nueva, opcional y apagada por defecto: `adKit: boolean`, más el tipo de producto y el acento de la página, si existen, para la paleta.
   - Con `adKit: true`, la salida añade un bloque `adKit` con:
     - `format`: `IMAGE`, `CAROUSEL` o `SHORT_VIDEO`;
     - `primaryText`: el texto principal del anuncio;
     - `headline`: el titular;
     - `callToAction`: verbo más resultado;
     - `hooks`: exactamente 3, cada uno con `angle` (`PAIN`, `CURIOSITY_MECHANISM` o `RESULT_IDENTITY`, uno de cada), `hook` (el texto del gancho), `videoOpening` (el guion de los primeros 3 s, obligatorio si el formato es `SHORT_VIDEO` y vacío en los demás casos), `imagePrompt` (en inglés) e `imageRatio` (`4:5` o `9:16`, según S-3).
   - El campo `angle` usa un enum: así se puede comprobar que los 3 ángulos son distintos.
   - Se sube `promptVersion` (de 2 a 3). El prompt añade la etapa 1 de `SKILL.md`, la fórmula de `prompts-imagen.md` y las reglas de honestidad del copywriter: sin testimonios, cifras ni urgencia inventados y sin promesas de salud ni de ingresos.
   - Si el producto es físico, el prompt pide escenas de estilo de vida, no el producto exacto (`SKILL.md`, sección «Imágenes»).
2. **`mock` del asistente.**
   - Con `adKit`, devuelve 3 hooks con los 3 ángulos distintos y textos distintos.
   - Los prompts terminan en `no text, no letters, no logos, no watermark --ar 4:5`, o `--ar 9:16` para video.
   - El texto lleva la marca «(simulado)».
3. **`check` del asistente**, solo con `adKit`.
   - Hay exactamente 3 hooks, con los 3 ángulos y textos distintos (comparados sin espacios ni mayúsculas).
   - `videoOpening` está presente si y solo si el formato es `SHORT_VIDEO`.
   - Cada `imagePrompt` termina en el cierre sin texto, con la proporción que le toca al formato.
   - Ningún prompt tiene URL ni comillas.
   - Ningún texto (hook, texto principal, titular, CTA ni guion) tiene URL.
   - `findUnsupportedClaims`, con `allowedClaims(offer)`, y `findSensitiveClaims` pasan sobre todos los textos.
   - No hay patrones de urgencia (los define el arquitecto en un único sitio y los reutiliza en B).
   - Se añade una ayuda genérica de cierre y comprobación de prompts **para anuncios**, que reutiliza `IMAGE_PROMPT_CLOSING` y no está atada a `SectionType`.
   - `normalize` completa el cierre si falta (como `withImageClosing`) y vacía `videoOpening` cuando el formato no es video.
4. **Paso «Campaña» del flujo** (`runCampaignStep`). Pasa `adKit: true` y guarda el bloque del anuncio gancho con la campaña, en la **misma transacción** que crea la campaña y marca el paso. Se guarda con `agentRunId` y `simulated`, y la auditoría (`campaign.create` o el evento que defina el arquitecto) registra su creación. Sigue siendo **una sola llamada** al modelo.
5. **Persistencia.** Migración aditiva según S-1. El contenido se valida con Zod al escribirlo y al leerlo. Si la lectura falla, la pantalla no se rompe: muestra «Anuncio gancho no disponible».
6. **Pantalla `/campanas/[id]`.** Tarjeta «Anuncio gancho», visible solo si la campaña tiene uno:
   - Muestra el formato recomendado, el texto principal, el titular y el CTA.
   - Muestra las 3 variaciones, cada una con su ángulo en español («Dolor», «Curiosidad o mecanismo» y «Resultado o identidad»), el hook, el guion de 3 s si es video, la proporción y el prompt.
   - Cada variación tiene «Copiar texto», que copia el hook, el texto principal, el titular y el CTA, en ese orden y separados por líneas en blanco, y «Copiar prompt», que copia exactamente `imagePrompt`.
   - Lleva la marca «Simulado» si `simulated`, y un aviso fijo: «Borrador: la aplicación no publica anuncios. Cópialo en tu plataforma de anuncios.»

### B. Secuencia de seguimiento (etapa 6)

7. **Agente nuevo `followup-sequence`**, «Redactor de secuencias de seguimiento», en `definitions/` y en el registro. `allowedActions: ["content.draft"]` y `requiresApproval: true`.
   - **Entrada:**
     - los hechos del producto (`productDesignFactsSchema`, con tipo y plazos);
     - la oferta aprobada (`offerFactsSchema`);
     - `cashOnDelivery: boolean` (el pago contra entrega efectivo que calcula el servicio a partir de `Product.cashOnDelivery`, S-6);
     - `allowedChannels` (subconjunto no vacío de `EMAIL` y `WHATSAPP`) y `preferredChannel` (S-7);
     - opcionalmente, el nombre de la página de gracias.
   - **Salida:** `messages` con exactamente 5 elementos. Cada uno tiene:
     - `position` (de 1 a 5);
     - `purpose` (enum: `ORDER_CONFIRMATION`, `SHIPPING`, `DELIVERY`, `ACTIVATION`, `REVIEW`, `REPURCHASE` o `REFERRAL`);
     - `channel` (`EMAIL` o `WHATSAPP`);
     - `timing`, que es un texto corto como «inmediato», «día 2» o «día 7», y `dayOffset` entero ≥ 0;
     - `subject`, obligatorio en email y vacío en WhatsApp;
     - `body`.
   - **Salida (continuación):** `estimates[]`, con el mismo patrón que el copywriter: solo datos operativos, como plazos.
   - **Prompt.** Sigue la etapa 6 de `SKILL.md` y la parte «Seguimiento» de `variantes-producto.md`, en español neutro latinoamericano. En WhatsApp, los mensajes son cortos y conversacionales.
8. **Reglas de contenido** del `check` y el `normalize` del agente:
   - **Número y orden.** Hay 5 mensajes, con `position` 1 a 5 y `dayOffset` no decreciente. El primero tiene `dayOffset = 0`.
   - **Canal.** Siempre está dentro de `allowedChannels`. El email lleva un asunto no vacío de hasta 60 caracteres. WhatsApp va sin asunto (`normalize` lo vacía) y con un cuerpo de hasta 700 caracteres. El cuerpo del email tiene hasta 2000 caracteres.
   - **DIGITAL y SERVICE.**
     - Los mensajes 1 y 2 incluyen `DELIVERY` y `ACTIVATION`.
     - El mensaje 1 contiene el marcador del acceso (por ejemplo `[enlace de acceso]`).
     - La secuencia incluye `REPURCHASE` y `REFERRAL`.
   - **PHYSICAL.** Los propósitos son, en orden, `ORDER_CONFIRMATION`, `SHIPPING`, `DELIVERY`, `REVIEW`, y el último es `REPURCHASE` o `REFERRAL`. El mensaje de `SHIPPING` lleva el marcador del número de guía. El de `REVIEW` pide una foto o reseña **real** y no redacta ninguna.
   - **`cashOnDelivery`.** El mensaje 1 es `ORDER_CONFIRMATION` por `WHATSAPP` (en ese caso el servicio siempre incluye WhatsApp en `allowedChannels`) y pide confirmar el pedido y la dirección.
   - **Honestidad.**
     - Pasan `findUnsupportedClaims` (con `allowedClaims(offer)`), `findSensitiveClaims` y los patrones de urgencia de A.3.
     - Ningún texto tiene URL.
     - Ningún mensaje tiene un plazo en días que no coincida con `leadTimeMinDays`/`leadTimeMaxDays` cuando no están registrados. En ese caso el plazo va como marcador o como estimación declarada.
     - No hay descuento ni recompensa por referido si no están en la oferta: van como marcador «[beneficio por referido: solo si lo ofreces]».
     - Los corchetes solo se admiten como marcadores.
   - Todos los mensajes de `check` están en español y se redactan como prohibición o requisito, no como orden ambigua (véase D2).
9. **`mock`.** Genera 5 mensajes válidos según el tipo de producto y `cashOnDelivery`, con la marca «(simulado)», y pasa su propio `check`.
10. **Persistencia.** Migración aditiva: un modelo nuevo, por ejemplo `FollowUpSequence`, con:
    - `organizationId`, `productId`, `offerId?` y `flowId?`;
    - `status` en borrador;
    - `messages` (JSON validado con Zod al escribir y al leer);
    - `estimates`, `agentRunId`, `simulated`, `createdById` y las fechas.

    El servicio vive en un módulo de `src/server/modules/*`, con `TenantContext`, el filtro `organizationId`, `assertCan`, `parseInput` y `audit(ctx, …, tx)` en la misma transacción. El arquitecto decide el nombre del modelo y del módulo.
11. **Paso de flujo «Seguimiento»** (`sequence`), el 8.º, después de «Campaña».
    - Se añade a `FLOW_STEP_KEYS`.
    - `readSteps` sigue leyendo los flujos de 7 pasos, que serán los anteriores a la secuencia. Si «Campaña» terminó (SUCCEEDED o SKIPPED), «Seguimiento» se añade como SKIPPED, con un mensaje del tipo «Flujo anterior al paso «Seguimiento»». Si no, se añade como PENDING. Los flujos legados de 5 y 6 pasos se encadenan igual que hoy.
    - El runner es idempotente con `value`, que guarda el id de la secuencia. Comprueba `assertStillRunning`, guarda la secuencia y marca el paso en la misma transacción, que se revierte si el flujo ya no está RUNNING.
    - `stepWorstCaseMs("sequence", n)` devuelve `agentWorstCaseMs("followup-sequence")`.
    - La pantalla del flujo muestra el paso (etiqueta «Seguimiento»), un resumen («Secuencia en borrador de 5 mensajes…») y un botón «Revisar la secuencia». El mensaje de reanudación de `pagina-ia/[flowId]/page.tsx` cubre también el paso nuevo.
12. **Pantalla de la secuencia**, por ejemplo `/productos/[id]/seguimiento`.
    - Muestra la secuencia más reciente del producto: los 5 mensajes en orden, con el propósito en español, el canal, el momento, el asunto (email) y el cuerpo.
    - Cada mensaje tiene un botón «Copiar», que copia el asunto y el cuerpo en email, o solo el cuerpo en WhatsApp.
    - Si hay estimaciones, una lista «Datos por confirmar».
    - Marca «Simulado» si corresponde.
    - Aviso fijo: «Borrador: la aplicación no envía estos mensajes. Envíalos solo a contactos que hayan dado su consentimiento.»
    - Desde la ficha del producto hay un enlace si existe alguna secuencia.
    - Si no hay ninguna, un estado vacío explica que se genera con «Crear embudo con IA».

### C. Envío (documentación)

13. Documentar en `docs/SECURITY_MODEL.md` y en `docs/ARCHITECTURE.md`, en la sección que corresponda, que **esta fase no envía nada**. Un envío futuro:
    - solo irá a contactos con un `Consent` concedido y no revocado del propósito del canal (`MARKETING_EMAIL` o `MARKETING_WHATSAPP`; el arquitecto valora si los mensajes de pedido usan `SALES_CONTACT`);
    - se registrará como acción `followup.send`, de riesgo 3 con aprobación humana;
    - en el modo dueño único, pasará por el interruptor `send`, que ya exige `consentRecorded === true`.

    Además, entrada en `docs/CHANGELOG.md`.

### D. Defectos de la fase 2

14. **D1, prueba social.** `socialProofPlaceholder` (`offers.ts:84-95`) usa **siempre** los marcadores fijos de `SOCIAL_PROOF_PLACEHOLDER` (`title`, `body`, `items` e `imageBrief`), con `ctaLabel` e `imagePrompt` vacíos. Se elimina `keep`. Nada del modelo sobrevive en esa sección.
15. **D2, mensajes del diseñador.** En `page-design.ts` (`check`), los mensajes pasan a redactarse como prohibición:
    - «No actives la prueba social ni la urgencia: solo las activa una persona con testimonios o una urgencia reales.»
    - Por coherencia, también «No actives la imagen ni el video: necesitan una URL que pone una persona.»
    - Por coherencia, también «No actives la garantía: la oferta no registra ninguna.» y «No actives los bonos: la oferta no registra complementos.»

### E. Pruebas

16. Pruebas en `tests/`, sin `skip` ni `only`:
    - **Asistente de campañas:** `mock` y `check` con `adKit`. Se rechazan:
      - 2 hooks con el mismo ángulo, 2 iguales o un número distinto de 3;
      - un prompt sin cierre o con la proporción equivocada;
      - un video sin guion;
      - una URL;
      - un «testimonio», un «descuento», «cura» o «solo hoy».
    - **Secuencia:** `mock` y `check` para DIGITAL, PHYSICAL y PHYSICAL con contra entrega. Se rechazan:
      - 4 o 6 mensajes;
      - un canal fuera de `allowedChannels`;
      - un email sin asunto;
      - un orden físico incorrecto;
      - una digital sin activación en los mensajes 1 y 2;
      - una contra entrega sin confirmación por WhatsApp en el mensaje 1;
      - un plazo inventado;
      - un descuento o una urgencia.
    - **Integración en el flujo** (proveedor simulado), para un producto DIGITAL y otro PHYSICAL:
      - la campaña tiene el anuncio gancho guardado;
      - existe la secuencia con 5 mensajes, `flowId` y `productId`;
      - el paso `sequence` está SUCCEEDED;
      - reanudar no duplica nada.
    - **Compatibilidad:** `readSteps` con un flujo de 7 pasos terminado (sequence SKIPPED) y con otro sin terminar (PENDING).
    - **Multi-tenant:** otra organización no puede leer la secuencia ni el anuncio gancho por id. El servicio devuelve «no encontrado» y la pantalla responde 404.
    - **Presupuesto:** la lista literal de la prueba existente se amplía con `"sequence"`. No cambian ni las constantes ni la aserción.
    - **D1:** un `body` de SOCIAL_PROOF igual a `"[Más de 500 alumnos felices con el método]"` sale igual a `SOCIAL_PROOF_PLACEHOLDER.body`, y lo mismo pasa con el `title`.
    - **D2:** el texto del mensaje.
    - **Pago contra entrega:** el campo del formulario, la importación desde Dropi y la función de pago contra entrega efectivo (CA-13 y CA-30).

### F. Pago contra entrega en el producto (cambio del coordinador)

17. **Campo `Product.cashOnDelivery`** (`Boolean @default(false)`), con una migración aditiva.
    - `productInputSchema` lo acepta como casilla (`boolFromForm`). Si el tipo no es `PHYSICAL`, se guarda como `false`.
    - El formulario lo muestra como «Pago contra entrega» en la sección «Proveedor y envío», solo en productos físicos, con una ayuda: «Marca esta casilla si cobras al entregar. La secuencia de seguimiento empezará con una confirmación del pedido por WhatsApp.»
    - Duplicar un producto copia el valor. Los cambios del campo quedan en la auditoría de `product.update`.
    - La importación de un candidato de Descubrir (Dropi, Colombia) lo guarda como `true`.
    - No se rellenan los productos existentes.

## Fuera de alcance

- Enviar mensajes reales (email o WhatsApp) e integrarse con proveedores de envío.
- Publicar anuncios en Meta o TikTok y gastar presupuesto.
- Order bump, upsell y downsell (fase 4).
- Generar imágenes: solo se entregan prompts.
- Un campo nuevo para el enlace de acceso o la transportadora: se dejan marcadores. El pago contra entrega sí tiene campo (S-6).
- Rellenar `cashOnDelivery` en los productos que ya existen.
- Editar la secuencia o el anuncio gancho en la interfaz, aprobarlos o archivarlos.
- Generar el anuncio gancho desde `/campanas/[id]`, o la secuencia desde la ficha del producto, fuera del flujo. Así, las campañas y los productos anteriores no los tienen.
- Las etapas 2 (pre-venta) y 4 (checkout) del método.
- Variantes por país más allá de S-7.

**Siguientes iteraciones:**

- Botones «Generar anuncio gancho» y «Generar secuencia» fuera del flujo.
- Editar y aprobar la secuencia.
- Envío real con consentimiento y el interruptor `send`.
- La fase 4: order bump, upsell y downsell.

## Criterios de aceptación

**Anuncio gancho:**

- **CA-1.** El esquema de salida de `campaign-assistant` con `adKit: true` exige exactamente 3 hooks, con `angle` en {`PAIN`, `CURIOSITY_MECHANISM`, `RESULT_IDENTITY`}, más `format`, `primaryText`, `headline` y `callToAction`. Sin `adKit`, la salida y el comportamiento de `generateVariants` no cambian (las pruebas existentes de campañas siguen en verde sin tocar sus expectativas).
- **CA-2.** `promptVersion` de `campaign-assistant` es mayor que 2. El prompt contiene las instrucciones de los 3 ángulos, del formato, del guion de 3 s, del prompt en inglés sin texto y de la proporción 4:5 o 9:16, y las reglas de no inventar testimonios, cifras ni urgencia, ni hacer promesas de salud o ingresos.
- **CA-3.** El `mock` con `adKit` devuelve 3 hooks con 3 ángulos distintos y 3 textos distintos, y pasa su propio `check`. Cada prompt termina en `no text, no letters, no logos, no watermark --ar 4:5`, o `--ar 9:16` si el formato es `SHORT_VIDEO`.
- **CA-4.** `check` rechaza con un mensaje en español cada uno de estos casos (una prueba por caso):
  - 2 o 4 hooks;
  - un ángulo repetido;
  - 2 hooks con el mismo texto;
  - `SHORT_VIDEO` sin `videoOpening`;
  - un prompt sin el cierre sin texto;
  - un prompt `--ar 4:5` en video o `--ar 9:16` en imagen;
  - un prompt con URL o comillas;
  - un texto con «testimonio», «descuento» (sin oferta que lo respalde), «cura» o «solo hoy».
- **CA-5.** Tras el paso «Campaña» de un flujo con proveedor simulado, la campaña creada tiene guardado el anuncio gancho, con `agentRunId` y `simulated: true`. El paso hizo **una** ejecución de `campaign-assistant`, así que hay un solo `AgentRun` de ese agente en el paso.
- **CA-6.** La migración nueva solo contiene `CREATE TABLE`, `ADD COLUMN` nullable o con valor por defecto, `ADD VALUE` o índices y FK nuevos. No tiene DROP, RENAME, ALTER COLUMN de tipo ni UPDATE.
- **CA-7.** `/campanas/[id]` de una campaña con anuncio gancho muestra la tarjeta «Anuncio gancho», con:
  - el formato;
  - el texto principal, el titular y el CTA;
  - las 3 variaciones, con su ángulo en español;
  - el guion de 3 s solo si es video;
  - un «Copiar texto» y un «Copiar prompt» por variación, este último con `text` igual a `imagePrompt`;
  - el aviso de que no se publica nada.

  Una campaña sin anuncio gancho no muestra la tarjeta. Se verifica en el código y, si hay sesión, visualmente.

**Secuencia:**

- **CA-8.** Existe el agente `followup-sequence` en `AGENTS`, con `allowedActions: ["content.draft"]` y `requiresApproval: true`. Su salida tiene exactamente 5 mensajes, cada uno con `purpose`, `channel` (EMAIL o WHATSAPP), `timing`, `dayOffset`, `subject` y `body`.
- **CA-9.** El `mock` pasa su propio `check` en 3 casos: DIGITAL; PHYSICAL sin contra entrega; PHYSICAL con `cashOnDelivery: true`. En el último, el mensaje 1 es `ORDER_CONFIRMATION` por `WHATSAPP`.
- **CA-10.** `check` rechaza, con una prueba por caso:
  - 4 o 6 mensajes;
  - un canal fuera de `allowedChannels`;
  - un email con `subject` vacío;
  - un `dayOffset` decreciente;
  - en PHYSICAL, un orden de propósitos distinto de confirmación, envío, entrega y reseña seguidos de recompra o referido;
  - en DIGITAL, la ausencia de `ACTIVATION` en los mensajes 1 y 2 o del marcador de acceso en el mensaje 1;
  - con `cashOnDelivery`, un mensaje 1 que no sea una confirmación por WhatsApp.
- **CA-11.** `check` rechaza:
  - una URL;
  - «testimonio» o «clientes satisfechos»;
  - «descuento» sin respaldo;
  - una promesa de salud o ingresos (`findSensitiveClaims`);
  - urgencia («solo hoy», «últimas unidades»);
  - un plazo en días («llega en 3 días») cuando el producto no tiene `leadTimeMinDays` ni `leadTimeMaxDays`.

  Con los plazos registrados, un texto que los cita tal cual se acepta.
- **CA-12.** `normalize` vacía `subject` en los mensajes de WhatsApp.
- **CA-13 (modificado).** El pago contra entrega efectivo lo calcula una función pura del servicio (`cashOnDeliveryFor`) a partir del **campo** `Product.cashOnDelivery`, sin analizar ningún texto. Se prueba con estos casos:
  - `PHYSICAL` con `cashOnDelivery: true` → sí;
  - `PHYSICAL` con `false` → no;
  - `DIGITAL` con `true` → no;
  - `SERVICE` con `true` → no.

  Unas condiciones de oferta que digan «Pago contra entrega» en un producto con el campo en `false` dan «no». Los canales permitidos son los de S-7, con WhatsApp siempre presente si hay contra entrega, y se prueban.
- **CA-14.** La secuencia se guarda con `organizationId`, `productId`, `flowId` (si viene del flujo), `agentRunId`, `simulated` y estado de borrador, y su creación queda auditada en la misma transacción.
- **CA-15.** `/productos/[id]/seguimiento`, o la ruta que fije el arquitecto:
  - muestra los 5 mensajes en orden, con el propósito, el canal, el momento, el asunto (solo en email) y el cuerpo;
  - tiene un «Copiar» por mensaje;
  - muestra el aviso «la aplicación no envía estos mensajes…», con mención al consentimiento, y la marca «Simulado» si corresponde;
  - muestra un estado vacío si no hay secuencia.

**Flujo y presupuesto:**

- **CA-16.** `FLOW_STEP_KEYS` termina en `"campaign", "sequence"`. Un flujo completo con proveedor simulado, DIGITAL y PHYSICAL, acaba con los 8 pasos en SUCCEEDED, la campaña con anuncio gancho y una secuencia de 5 mensajes.
- **CA-17.** Reanudar o volver a ejecutar el paso `sequence` cuando su `value` apunta a una secuencia existente de la organización no crea otra. El número de secuencias del flujo sigue siendo 1.
- **CA-18.** Si el flujo se cancela durante el paso `sequence`, no queda ninguna secuencia guardada, porque la transacción se revierte, igual que en «Campaña».
- **CA-19.** `readSteps` con 7 pasos guardados:
  - si `campaign` está SUCCEEDED o SKIPPED, devuelve 8 pasos con `sequence` SKIPPED y su mensaje;
  - si `campaign` está PENDING, devuelve `sequence` PENDING.

  Los casos legados de 5 y 6 pasos siguen dando 8 pasos válidos.
- **CA-20.** `stepWorstCaseMs("sequence", n)` es igual a `agentWorstCaseMs("followup-sequence")`. Las constantes de `budget.ts` (900 000 y 60 000) no cambian.
- **CA-21.** La prueba «cada paso de cada plantilla de embudo cabe solo en una tarea» incluye `"sequence"` en su lista y está en verde, sin cambiar su aserción ni su umbral. El peor caso del nuevo `campaign-assistant` y el de `followup-sequence` son cada uno ≤ 840 000 ms.

**Envío, honestidad y seguridad:**

- **CA-22.** Ningún código nuevo envía email ni WhatsApp, ni crea solicitudes `followup.send` o `ads.spend`: no hay ninguna llamada nueva a `requestApproval` con esas acciones.
- **CA-23.** `docs/SECURITY_MODEL.md` (o `docs/ARCHITECTURE.md`) documenta que la secuencia y el anuncio no se envían ni se publican, y que un envío futuro exige un consentimiento concedido y no revocado del canal, la acción `followup.send` y, en el modo dueño único, el interruptor `send`. `docs/CHANGELOG.md` tiene una entrada de la fase 3.
- **CA-24.** Aislamiento multi-tenant, verificado con una prueba. Un usuario de otra organización obtiene «no encontrado» al leer la secuencia o el anuncio gancho por id, y la consulta de la pantalla filtra por `organizationId`.
- **CA-25.** Los permisos se comprueban con `assertCan`:
  - leer exige el permiso de lectura de datos;
  - crear fuera del flujo no existe;
  - en el flujo se usa `data:write`, como en `insertFunnelCampaign`.

**Defectos de la fase 2:**

- **CA-26 (D1).** Si el modelo devuelve en SOCIAL_PROOF `title: "[Lo que dicen]"` y `body: "[Más de 500 alumnos felices con el método]"`, la salida de `normalize` tiene `title === SOCIAL_PROOF_PLACEHOLDER.title`, `body === SOCIAL_PROOF_PLACEHOLDER.body`, `items` iguales a los marcadores, `ctaLabel` e `imagePrompt` vacíos e `imageBrief === SOCIAL_PROOF_PLACEHOLDER.imageBrief`. Hay una prueba en verde.
- **CA-27 (D2).** El `check` de `page-design.ts` ya no contiene ningún mensaje que empiece por «Activa la prueba social» ni por «Activa una imagen». Contiene «No actives la prueba social ni la urgencia: …». Una prueba comprueba el texto con la prueba social activada.

**Pago contra entrega:**

- **CA-30 (nuevo).** `Product.cashOnDelivery` existe como `Boolean @default(false)`, añadido con una migración aditiva (CA-6).
  - El formulario del producto muestra la casilla «Pago contra entrega» en «Proveedor y envío» solo si el tipo es `PHYSICAL`.
  - Guardar un PHYSICAL con la casilla marcada persiste `true`. Guardar un DIGITAL o SERVICE persiste `false`, aunque llegue `true`.
  - Duplicar un producto conserva el valor.
  - Importar un candidato de Descubrir (Dropi o simulado, Colombia) crea el producto con `cashOnDelivery: true`.
  - Ninguna migración ni script modifica los productos existentes.

  Se prueba con el servicio de productos y con la importación de un candidato TEST.

**Cierre:**

- **CA-28.** `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` pasa, `npm run build` compila y ninguna prueba está en `skip`, `todo` u `only`.
- **CA-29.** Todos los textos nuevos de la interfaz, los prompts de sistema y los mensajes de `check` están en español. Solo están en inglés los `imagePrompt` y sus cierres.

## Riesgos y restricciones

- **Datos inventados.** Es el riesgo principal: el anuncio y la secuencia se pegan tal cual en Meta y WhatsApp. Las defensas son el `check` determinista, el `normalize`, los marcadores y el aviso en la pantalla. La urgencia no está en `CLAIM_PATTERNS`, así que hay que definir sus patrones y reutilizarlos sin alterar los avisos existentes de otras pantallas.
- **Presupuesto de tiempo.**
  - Al ampliar la salida de `campaign-assistant`, puede hacer falta subir `maxOutputTokens` y `timeoutMs`. Hoy el peor caso es 180 500 ms y el límite por paso, 840 000 ms: hay margen, pero el paso no debe pasar a hacer 2 llamadas.
  - El paso nuevo se suma al total del flujo. Lo cubre el relevo (`shouldRelay`), no un aumento de `SALES_PAGE_FLOW_TIMEOUT_MS`.
  - Con un proveedor de pago real, la duración no se puede verificar en las pruebas.
- **Compatibilidad de los flujos guardados.** `flowStepsSchema` exige la longitud exacta. Si `readSteps` no migra los flujos de 7 pasos, caen en `initialSteps()` y se rompe su pantalla: hay que tratarlo con cuidado (CA-19).
- **Pago contra entrega.** Los productos importados antes de esta fase quedan con `cashOnDelivery: false` hasta que la persona los marque. Rellenarlos sería un `UPDATE` de datos (REQUIERE AUTORIZACIÓN) y no se planifica.
- **REAL, TEST y DEMO.** Las secuencias y los anuncios son contenido, no métricas: no necesitan `dataOrigin`. Llevan `simulated`, que se muestra siempre. No se mezclan con resultados.
- **Consentimiento.** Ninguna pantalla nueva lista ni selecciona contactos. Envío futuro: ver C.13.
- **Permisos y multi-tenant.** Cada consulta nueva filtra por `organizationId`. Las pantallas usan `requireTenant()` y servicios, nunca Prisma directo (`AGENTS.md`).
- **Migración.** Solo aditiva (CA-6). Pide autorización si el arquitecto propone algo distinto.
- **Verificación visual.** `.local/capturas/capturar.mjs` no existe y las pantallas exigen sesión. QA probablemente tendrá que verificar CA-7 y CA-15 en el código, salvo que se prepare un entorno con sesión.
- **Secretos.** No se lee `.env`.
