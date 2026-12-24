# Arquitectura: anuncio con 3 hooks y secuencia de 5 mensajes (fase 3 del embudo PAS)

Fecha: 2026-11-09 · Paso 2 (arquitectura) · Entrada: `01-especificacion.md` (CA-1 a CA-30).

> **Cambio del coordinador incorporado.** El pago contra entrega deja de deducirse del texto de `purchaseConditions` (frágil). Se añade el campo explícito y aditivo `Product.cashOnDelivery Boolean @default(false)`, editable en el formulario del producto y marcado `true` al importar desde Dropi. `01-especificacion.md` queda actualizado: S-6, CA-13 (modificado) y CA-30 (nuevo).

## Decisión

**Enfoque elegido:**

1. **Anuncio gancho en la propia campaña**, como columna `Campaign.adKit Json?` validada con Zod al escribir y al leer. Lo genera el mismo `campaign-assistant` (v3) con la entrada `adKit: true`, que solo pasa el paso «Campaña» del flujo. **Una sola llamada** al modelo por paso. `generateVariants` no pasa `adKit` y su comportamiento no cambia.
2. **Secuencia en un modelo nuevo**, `FollowUpSequence`, en un módulo nuevo `src/server/modules/followup-sequences/`. La genera un agente nuevo, `followup-sequence`, en el **paso 8 «Seguimiento»** (`sequence`) del flujo, con su propio peor caso. Si no cabe en lo que queda de la tarea, lo cubre el relevo existente (`shouldRelay`).
3. **Pago contra entrega por campo explícito**: `Product.cashOnDelivery`. Solo cuenta en productos `PHYSICAL`; la regla es una función pura del módulo de la secuencia.
4. **Honestidad centralizada.** Un archivo nuevo, `agents/honesty.ts`, reúne los patrones de urgencia, de URL, de recompensa y de plazos, más los marcadores entre corchetes. Lo usan los dos agentes. `CLAIM_PATTERNS` no se toca, así que los avisos de otras pantallas no cambian.
5. **Ayudas de prompt de imagen genéricas** en `sales-pages/image-prompts.ts`: `withRatioClosing(prompt, ratio)` y `ratioPromptProblems(prompt, ratio, name)`. Las funciones por `SectionType` existentes pasan a delegar en ellas sin cambiar su salida.

**Por qué.** Es lo mínimo que cumple la especificación. Se añaden una columna JSON, dos columnas booleanas y una tabla, todo aditivo. El anuncio vive donde ya está su contexto (`offerId`, `productId`, `salesPageId`). La secuencia, en cambio, tiene un ciclo de vida propio (producto, flujo y, en el futuro, edición y aprobación) y por eso merece su tabla.

**Alternativas descartadas:**
- Modelo `CampaignAdKit` aparte: una tabla y una relación de más para un bloque 1:1 que no se edita en esta fase.
- Guardar los hooks como `ContentVariant`: mezclaría los hooks con las variantes aprobables y con sus métricas, y perdería formato, guion y prompt.
- Ampliar `followup-assistant`: ese agente redacta un único mensaje por prospecto y filtra por consentimientos, que es otra función.
- Generar la secuencia en el paso «Campaña»: serían dos llamadas en un paso y su peor caso se duplicaría.
- Una tarea (`job`) aparte para la secuencia: duplicaría la reanudación, la cancelación y el relevo que el flujo ya resuelve.
- Detectar «contra entrega» en el texto de las condiciones: es frágil (petición del coordinador).

## Mapa de cambios

Los componentes compartidos (`ui.tsx`, `form.tsx`, `globals.css`, `shell/*`) **no cambian**. Las pantallas nuevas se componen con `Card`, `Badge`, `SimulatedBadge`, `Notice`, `PageHeader`, `DescriptionList`, `EmptyState` (si existe; si no, `Notice`) y `CopyButton`, que ya existen. `CheckboxField` ya existe en `form.tsx`.

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `prisma/schema.prisma` | modificado | `Product.cashOnDelivery Boolean @default(false)`; `Campaign.adKit Json?`; modelo `FollowUpSequence` y sus relaciones inversas en `Organization`, `Product`, `Offer` y `SalesPageFlow` (solo en Prisma, sin SQL en esas tablas). |
| `prisma/migrations/20261109140000_ad_kit_followup_sequence/migration.sql` | nuevo | Solo `ADD COLUMN`, `CREATE TABLE`, `CREATE INDEX` y `ADD CONSTRAINT … FOREIGN KEY` (véase «Datos y seguridad»). |
| `src/server/modules/agents/honesty.ts` | nuevo | `URL_LIKE`, `URGENCY_PATTERNS`, `findUrls`, `findUrgency`, `REWARD_PATTERN`, `FORBIDDEN_ESTIMATE` (se mueve desde `offers.ts`), `MARKER`, `stripMarkers`, `markerProblems`, `daysMentioned`, `normalizeForCompare`. Funciones puras. |
| `src/server/modules/sales-pages/image-prompts.ts` | modificado | `ImageRatio` añade `"9:16"`. Nuevas `withRatioClosing` y `ratioPromptProblems`. `withImageClosing` e `imagePromptProblems` delegan en ellas con la misma salida. `URL_LIKE` se importa de `honesty.ts`. |
| `src/server/modules/campaigns/ad-kit.ts` | nuevo | Esquemas Zod del anuncio gancho (salida del agente y versión guardada), `adRatioFor`, `readAdKit`, `adCopyText` y etiquetas de ángulo y formato. Puro: no importa `db`. |
| `src/server/modules/agents/definitions/marketing.ts` | modificado | `campaign-assistant` v3: entrada `adKit`, `product` y `accent`; salida `adKit` opcional; prompt, `mock`, `normalize` y `check` ampliados; límites nuevos. |
| `src/server/modules/followup-sequences/schema.ts` | nuevo | Enums de propósito y canal, esquema de mensaje y de secuencia, `cashOnDeliveryFor`, `followupChannels`, `ACCESS_MARKER`, `TRACKING_MARKER` y `REFERRAL_MARKER`, `messageCopyText`. Puro. |
| `src/server/modules/agents/definitions/followup-sequence.ts` | nuevo | Agente `followup-sequence`: esquemas, prompt, `mock`, `normalize` y `check`. |
| `src/server/modules/agents/types.ts` | modificado | `AgentKey` añade `"followup-sequence"`. |
| `src/server/modules/agents/registry.ts` | modificado | `AGENTS` añade `"followup-sequence": followupSequence`. |
| `src/server/modules/followup-sequences/service.ts` | nuevo | `insertFlowSequence(ctx, tx, …)`, `findSequenceId`, `getLatestSequence`, `getSequence`, `latestSequenceSummary`. |
| `src/server/modules/campaigns/service.ts` | modificado | `insertFunnelCampaign` acepta y guarda `adKit` y lo audita; `getCampaign` añade `adKitView`. |
| `src/server/modules/sales-page-flow/steps.ts` | modificado | `FLOW_STEP_KEYS` añade `"sequence"`; `PRE_SEQUENCE_STEP_KEYS`, `LEGACY_SEQUENCE_MESSAGE` y `sequenceStepFor`; `readSteps` encadena las migraciones de 5, 6 y 7 pasos. |
| `src/server/modules/sales-page-flow/budget.ts` | modificado | `case "sequence": return agentWorstCaseMs("followup-sequence")`. Constantes sin cambios. |
| `src/server/modules/sales-page-flow/service.ts` | modificado | `runCampaignStep` pasa `adKit: true`, `product` y `accent`, y entrega el `adKit` a `insertFunnelCampaign`; nuevo `runSequenceStep`; `STEP_RUNNERS.sequence`; `SalesPageFlowView.sequence`; `flowSequence()`. |
| `src/server/modules/agents/definitions/offers.ts` | modificado | D1: `socialProofPlaceholder` sin `keep`; `FORBIDDEN_ESTIMATE` importado de `honesty.ts`. |
| `src/server/modules/agents/definitions/page-design.ts` | modificado | D2: los 4 mensajes de `check` se redactan como prohibición. |
| `src/server/modules/products/service.ts` | modificado | `productInputSchema.cashOnDelivery: boolFromForm`; `productData` lo guarda solo si `PHYSICAL` (si no, `false`); el duplicado lo copia; `auditedFields` lo incluye. |
| `src/server/modules/catalog/service.ts` | modificado | La importación del candidato pasa `cashOnDelivery: true` (Dropi y Colombia). |
| `src/app/(app)/productos/product-form-view.tsx` | modificado | `CheckboxField name="cashOnDelivery"` «Pago contra entrega» en la sección «Proveedor y envío», visible solo si `type === "PHYSICAL"`; el tipo de las props añade `cashOnDelivery: boolean`. |
| `src/app/(app)/productos/product-form.tsx` | modificado | Mapea `product.cashOnDelivery`. |
| `src/lib/labels.ts` | modificado | `salesPageFlowStep.sequence: "Seguimiento"`; `adFormat`, `adHookAngle`, `followupPurpose` y `followupChannel` (etiquetas en español). |
| `src/app/(app)/campanas/[id]/ad-kit-card.tsx` | nuevo | Tarjeta «Anuncio gancho» (componente de servidor; usa `CopyButton`). |
| `src/app/(app)/campanas/[id]/page.tsx` | modificado | Renderiza `<AdKitCard>` si `campaign.adKitView.status !== "none"`. |
| `src/app/(app)/productos/[id]/seguimiento/page.tsx` | nuevo | Pantalla de la secuencia más reciente del producto. |
| `src/app/(app)/productos/[id]/page.tsx` | modificado | Enlace «Secuencia de seguimiento» en la cabecera si existe alguna (`latestSequenceSummary`). |
| `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx` | modificado | Paso «Seguimiento», resumen, botón «Revisar la secuencia» y nota de reanudación de `sequence`. |
| `src/app/(app)/agentes/page.tsx` | modificado | Icono y grupo «Atraer y vender» para `followup-sequence`. |
| `tests/ai.test.ts` | modificado | Entrada de ejemplo para `followup-sequence` en el mapa por agente (si el mapa es exhaustivo). |
| `tests/sales-page-flow.test.ts` | modificado | Listas literales de claves (líneas 60, 76 y 670) con `"sequence"`; casos nuevos de `readSteps` y de integración. Sin tocar aserciones ni umbrales. |
| `tests/ad-kit.test.ts` | nuevo | CA-1 a CA-5 y CA-7 (funciones puras de la tarjeta). |
| `tests/followup-sequence.test.ts` | nuevo | CA-8 a CA-15, CA-17, CA-18, CA-24, CA-25 y CA-30. |
| `tests/sales-page-pas.test.ts` | modificado | CA-26 (D1) y CA-27 (D2). |
| `docs/SECURITY_MODEL.md`, `docs/ARCHITECTURE.md`, `docs/CHANGELOG.md` | modificado | Envío futuro, módulo nuevo, paso 8 y entrada de la fase 3 (CA-23). |

## Contratos

### Honestidad (`agents/honesty.ts`)

```ts
export const URL_LIKE: RegExp;                       // /https?:\/\/|www\.|\b[a-z0-9-]+\.(com|co|net|org|io|app|store|shop)\b/i
export const URGENCY_PATTERNS: { label: string; pattern: RegExp }[];
// «solo hoy», «últimas unidades», «quedan pocas», «plazas/cupos limitados», «por tiempo limitado»,
// «antes de que se acabe», «oferta termina», «últimos días», «hoy mismo o nunca», «cuenta atrás».
export function findUrls(texts: string[]): string[];       // mensajes en español
export function findUrgency(texts: string[]): string[];    // «La salida usa urgencia («solo hoy») sin que exista una registrada.»
export const REWARD_PATTERN: RegExp;                // cupón, código promocional, recompensa, gratis, regalo, \d+ %
export const FORBIDDEN_ESTIMATE: RegExp;            // movido sin cambios desde offers.ts
export const MARKER: RegExp;                        // /\[[^[\]\d]{2,80}\]/g  (sin cifras dentro)
export function stripMarkers(text: string): string;
export function markerProblems(texts: string[], where: string): string[]; // corchetes desparejados, anidados o con cifras
export function daysMentioned(text: string): number[];    // «3 días», «2 a 5 días», «5-8 días hábiles» → [3] / [2,5] / [5,8]
export function normalizeForCompare(text: string): string; // sin acentos, espacios ni mayúsculas
```

Compatibilidad: solo hay exportaciones nuevas. `FORBIDDEN_ESTIMATE` se mueve, y `offers.ts` la importa con el mismo valor. `image-prompts.ts` importa `URL_LIKE`. Para no cambiar su comportamiento, `imagePromptProblems` usa la variante estrecha `URL_SCHEME = /https?:\/\/|www\./i`, que también se exporta. El `URL_LIKE` ampliado solo se usa en textos nuevos.

### Prompts de imagen (`sales-pages/image-prompts.ts`)

```ts
export type ImageRatio = "16:9" | "4:5" | "1:1" | "9:16";
export function withRatioClosing(prompt: string, ratio: ImageRatio): string;
export function ratioPromptProblems(prompt: string, ratio: ImageRatio, name: string): string[];
// Exige IMAGE_PROMPT_END y que la proporción final sea exactamente `ratio`; sin URL ni comillas; ≤ IMAGE_PROMPT_MAX.
// withImageClosing(type, p)        === withRatioClosing(p, imageRatio(type))     (misma salida que hoy)
// imagePromptProblems(type, p, n)  conserva sus mensajes y la regla de SOCIAL_PROOF; no comprueba la proporción exacta (como hoy).
```

### Anuncio gancho (`campaigns/ad-kit.ts`)

```ts
export const AD_FORMATS = ["IMAGE", "CAROUSEL", "SHORT_VIDEO"] as const;
export const HOOK_ANGLES = ["PAIN", "CURIOSITY_MECHANISM", "RESULT_IDENTITY"] as const;
export type AdFormat = (typeof AD_FORMATS)[number];
export type HookAngle = (typeof HOOK_ANGLES)[number];

export const adHookSchema = z.object({
  angle: z.enum(HOOK_ANGLES),
  hook: z.string().max(220),
  videoOpening: z.string().max(400),        // "" salvo SHORT_VIDEO
  imagePrompt: z.string().max(IMAGE_PROMPT_MAX),
  imageRatio: z.enum(["4:5", "9:16"]),
});
export const adKitOutputSchema = z.object({
  format: z.enum(AD_FORMATS),
  primaryText: z.string().max(1000),
  headline: z.string().max(80),
  callToAction: z.string().max(40),
  hooks: z.array(adHookSchema).length(3, "El anuncio gancho lleva exactamente 3 hooks."),
});
export const storedAdKitSchema = adKitOutputSchema.extend({
  version: z.literal(1),
  agentRunId: z.string().max(64),
  simulated: z.boolean(),
});
export type AdKit = z.infer<typeof adKitOutputSchema>;
export type StoredAdKit = z.infer<typeof storedAdKitSchema>;
export type AdKitRead = { status: "none" } | { status: "invalid" } | { status: "ok"; kit: StoredAdKit };

export function adRatioFor(format: AdFormat): "4:5" | "9:16";   // SHORT_VIDEO → 9:16; resto → 4:5 (S-3)
export function readAdKit(value: unknown): AdKitRead;            // null → none; safeParse falla → invalid
export function adCopyText(kit: Pick<AdKit, "primaryText" | "headline" | "callToAction">, hook: { hook: string }): string;
// `${hook}\n\n${primaryText}\n\n${headline}\n\n${callToAction}`
export const HOOK_ANGLE_LABEL: Record<HookAngle, string>;  // Dolor · Curiosidad o mecanismo · Resultado o identidad
```

Las etiquetas viven también en `lib/labels.ts` (`adHookAngle` y `adFormat`) para la interfaz. `ad-kit.ts` las reexporta para las pruebas.

### `campaign-assistant` v3 (`definitions/marketing.ts`)

**Entrada** (todo lo nuevo es opcional, así que los llamadores existentes compilan):

```ts
inputSchema: z.object({
  campaign, offer, kinds, variantsPerKind,                       // sin cambios
  adKit: z.boolean().default(false),
  product: z.object({ name: z.string().max(200), type: z.enum(ProductType) }).optional(),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional(),
})
```

**Salida:** `{ variants, utm, testNotes, adKit: adKitOutputSchema.optional() }`.

**Límites:** `{ maxOutputTokens: 4500, minOutputTokens: 600, timeoutMs: 120_000, maxAttempts: 2 }`. Peor caso: 2 × 120 000 + 500 = **240 500 ms**, que es ≤ 840 000 (CA-21).

**`promptVersion: 3`.** El prompt añade una sección «## Anuncio gancho (solo si adKit es true)» con:
- **La etapa 1 de `SKILL.md`:** 3 hooks, uno por ángulo (`PAIN` = dolor que la persona reconoce; `CURIOSITY_MECHANISM` = pregunta o mecanismo del producto; `RESULT_IDENTITY` = el resultado o la identidad que busca), con textos distintos entre sí.
- **El formato:** `IMAGE`, `CAROUSEL` o `SHORT_VIDEO`, uno solo para los 3 hooks. Con `SHORT_VIDEO`, `videoOpening` lleva el guion de los 3 primeros segundos (qué se ve y qué se dice); en los demás formatos va vacío.
- **El texto principal, el titular** (≤ 40 caracteres) **y el CTA:** un verbo más el resultado.
- **El prompt de imagen en inglés** (fórmula de `prompts-imagen.md`): sujeto, acción y emoción, entorno, encuadre, luz, estilo y paleta (`paletteClause(accent)`). Termina siempre en `no text, no letters, no logos, no watermark --ar 4:5` (o `--ar 9:16` en video). Sin comillas ni URL.
- **Producto físico:** escenas de estilo de vida o del problema, nunca el producto exacto.
- **Honestidad:** sin testimonios, cifras, «clientes satisfechos», descuentos, urgencia («solo hoy», «últimas unidades»), garantías no registradas ni promesas de salud o de ingresos.

**`mock`:** sin `adKit`, devuelve lo mismo que hoy, sin la propiedad `adKit`. Con `adKit`:
- `format = product?.type === "PHYSICAL" ? "SHORT_VIDEO" : "IMAGE"`, para que las pruebas cubran las dos proporciones;
- 3 hooks con los 3 ángulos y textos distintos que terminan en «(simulado)»;
- `videoOpening` solo en video;
- prompts de escenas fijas en inglés, cerrados con `withRatioClosing(scene + ", " + paletteClause(accent), adRatioFor(format))`.

**`normalize(output, input)`:**
- Si `!input.adKit`, elimina `output.adKit`: el comportamiento de `generateVariants` queda igual (CA-1).
- Si `input.adKit` y hay `adKit`:
  - `imageRatio = adRatioFor(format)` en cada hook;
  - `imagePrompt = withRatioClosing(prompt, ratio)` (no añade escena, solo el cierre; un prompt con `--ar` equivocado se reescribe con el correcto);
  - `videoOpening = ""` si `format !== "SHORT_VIDEO"`;
  - `trim` de los textos.

  No reordena ni inventa hooks.

**`check(output, input)`:** las reglas actuales más, solo si `input.adKit`, estas (mensajes en español):
- falta `adKit` → «Falta el anuncio gancho.»;
- `hooks.length !== 3` → «El anuncio gancho debe tener exactamente 3 hooks.»;
- ángulos repetidos (`new Set(angles).size !== 3`) → «Cada hook debe usar un ángulo distinto: dolor, curiosidad o mecanismo, y resultado o identidad.»;
- textos iguales (`normalizeForCompare`) → «Los 3 hooks deben tener textos distintos.»;
- `SHORT_VIDEO` con un `videoOpening` vacío → «En video, cada hook necesita el guion de los 3 primeros segundos.» (y al revés, un guion fuera de video, como red de seguridad: «Solo el video lleva guion de 3 segundos.»);
- `ratioPromptProblems(imagePrompt, adRatioFor(format), "hook N")` para cada hook;
- `findUrls([hooks, videoOpening, primaryText, headline, callToAction])`;
- `findUnsupportedClaims(textos, allowedClaims(offer))`, `findSensitiveClaims(textos)` y `findUrgency(textos)`;
- `headline.length > 40` → aviso de longitud.

Estas reglas se aplican después de `normalize`, como hoy. En las pruebas, `check` se llama directamente con salidas sin normalizar, para cubrir CA-4 (proporción equivocada o sin cierre).

### Agente `followup-sequence` (`definitions/followup-sequence.ts`)

```ts
// followup-sequences/schema.ts
export const FOLLOWUP_PURPOSES = ["ORDER_CONFIRMATION","SHIPPING","DELIVERY","ACTIVATION","REVIEW","REPURCHASE","REFERRAL"] as const;
export const FOLLOWUP_CHANNELS = ["EMAIL","WHATSAPP"] as const;
export const ACCESS_MARKER = "[enlace de acceso]";
export const TRACKING_MARKER = "[número de guía]";
export const CARRIER_MARKER = "[transportadora]";
export const REFERRAL_MARKER = "[beneficio por referido: solo si lo ofreces]";
export const followupMessageSchema = z.object({
  position: z.number().int().min(1).max(5),
  purpose: z.enum(FOLLOWUP_PURPOSES),
  channel: z.enum(FOLLOWUP_CHANNELS),
  timing: z.string().max(40),
  dayOffset: z.number().int().min(0).max(120),
  subject: z.string().max(120),     // el check exige ≤ 60 en email
  body: z.string().max(2500),       // el check exige ≤ 700 en WhatsApp y ≤ 2000 en email
});
export const followupEstimateSchema = z.object({ position: z.number().int().min(1).max(5), value: z.string().max(120), reason: z.string().max(300) });
export const storedMessagesSchema = z.array(followupMessageSchema).length(5);
export const storedEstimatesSchema = z.array(followupEstimateSchema).max(10);

/** Pago contra entrega efectivo: solo en productos físicos con el campo marcado. */
export function cashOnDeliveryFor(p: { type: ProductType; cashOnDelivery: boolean }): boolean;
/** S-7. PHYSICAL → { allowed: ["WHATSAPP","EMAIL"], preferred: "WHATSAPP" }; DIGITAL/SERVICE → { allowed: ["EMAIL","WHATSAPP"], preferred: "EMAIL" }.
 *  Con contra entrega, WHATSAPP siempre está en `allowed`. */
export function followupChannels(a: { type: ProductType; cashOnDelivery: boolean }): { allowed: FollowupChannel[]; preferred: FollowupChannel };
export function messageCopyText(m: Pick<FollowupMessage, "channel" | "subject" | "body">): string; // email: `${subject}\n\n${body}`; WhatsApp: body
```

**Agente:**
- `key: "followup-sequence"`; `name: "Redactor de secuencias de seguimiento"`.
- `allowedActions: ["content.draft"]`; `requiresApproval: true`; `promptVersion: 1`.
- `limits: { maxOutputTokens: 3500, minOutputTokens: 800, timeoutMs: 90_000, maxAttempts: 2 }`. Peor caso: **180 500 ms**, que es ≤ 840 000.

**Entrada:**
```ts
z.object({
  product: productDesignFactsSchema,               // tipo, plazos, abastecimiento y país
  offer: offerFactsSchema,
  cashOnDelivery: z.boolean(),
  allowedChannels: z.array(z.enum(FOLLOWUP_CHANNELS)).min(1).max(2),
  preferredChannel: z.enum(FOLLOWUP_CHANNELS),
  thankYouPageTitle: z.string().max(200).nullable().optional(),
}).refine((i) => i.allowedChannels.includes(i.preferredChannel))
  .refine((i) => !i.cashOnDelivery || i.allowedChannels.includes("WHATSAPP"))
```

**Salida:**
```ts
z.object({
  messages: z.array(followupMessageSchema).length(5, "La secuencia lleva exactamente 5 mensajes."),
  estimates: z.array(followupEstimateSchema).max(10),
})
```

**Prompt** (español neutro): la etapa 6 de `SKILL.md` y la parte «Seguimiento» de `variantes-producto.md`, con:
- el orden de cada variante (DIGITAL/SERVICE y PHYSICAL);
- la regla de contra entrega;
- los marcadores literales, con la obligación de usarlos tal cual;
- en WhatsApp, mensajes cortos y conversacionales; en email, asunto de 60 caracteres como máximo;
- `timing` y `dayOffset` coherentes;
- los plazos solo de `leadTimeMinDays`/`leadTimeMaxDays` o declarados en `estimates`;
- las reglas de honestidad del copywriter;
- «no incluyas enlaces: usa [enlace de acceso]».

**`mock(input)`:** genera de forma determinista 5 mensajes válidos para su variante y respeta `allowedChannels` y `preferredChannel`. Los cuerpos llevan «(simulado)».
- **DIGITAL/SERVICE:** `DELIVERY` (día 0, con `ACCESS_MARKER`), `ACTIVATION` (día 1), `ACTIVATION` o `REVIEW` (día 3), `REPURCHASE` (día 7) y `REFERRAL` (día 14, con `REFERRAL_MARKER`).
- **PHYSICAL:** `ORDER_CONFIRMATION` (0), `SHIPPING` (1, con `TRACKING_MARKER` y `CARRIER_MARKER`), `DELIVERY` (día del plazo máximo o marcador «[día de entrega estimado]»), `REVIEW` (+3) y `REFERRAL` (+10).
- **Con contra entrega:** el mensaje 1 va por `WHATSAPP` y pide confirmar el pedido y la dirección.

**`normalize`:**
- ordena los mensajes por `position` y reasigna 1 a 5;
- vacía `subject` en WhatsApp (CA-12);
- hace `trim`;
- elimina de `estimates` las entradas con `FORBIDDEN_ESTIMATE`.

No cambia canales ni propósitos.

**`check(output, input)`** (mensajes como requisito o prohibición, en español):
1. Debe haber 5 mensajes, con `position` 1 a 5, `dayOffset` no decreciente y `messages[0].dayOffset === 0`.
2. Canal: `allowedChannels.includes(channel)`. Si es email: `subject` no vacío y de 60 caracteres como máximo, y `body` de 2000 como máximo. Si es WhatsApp: sin `subject` y con `body` de 700 como máximo.
3. **DIGITAL/SERVICE:**
   - `{m1.purpose, m2.purpose}` contiene `DELIVERY` y `ACTIVATION`;
   - `m1.body` contiene `ACCESS_MARKER`;
   - la secuencia incluye `REPURCHASE` y `REFERRAL`.
4. **PHYSICAL:**
   - los propósitos 1 a 4 son exactamente `ORDER_CONFIRMATION`, `SHIPPING`, `DELIVERY` y `REVIEW`, y el 5.º es `REPURCHASE` o `REFERRAL`;
   - `SHIPPING` contiene `TRACKING_MARKER`;
   - `REVIEW` pide una foto o reseña real (`/foto|reseña|opini/i`) y no contiene comillas que citen una reseña (`/[“"«]/`).
5. **`cashOnDelivery`:** `m1` es `ORDER_CONFIRMATION` por `WHATSAPP` y su cuerpo menciona confirmar (`/confirm/i`) y la dirección (`/direcci[oó]n/i`).
6. **Honestidad:**
   - `findUrls`, `findUnsupportedClaims(…, allowedClaims(offer))`, `findSensitiveClaims` y `findUrgency` sobre `subject` y `body`;
   - `markerProblems`;
   - `REWARD_PATTERN` sobre `stripMarkers(body)` en todos los mensajes: no hay recompensa registrada en la oferta, así que va siempre como marcador;
   - plazos: `daysMentioned(stripMarkers(body))` ⊆ `{leadTimeMinDays, leadTimeMaxDays}` ∪ días de `estimates[].value`. Si el producto no tiene plazos y no hay estimación, cualquier número de días se rechaza (CA-11). `timing` no entra en esta regla («día 2» es el momento de envío, no un plazo).
   - `estimates` no puede contener `FORBIDDEN_ESTIMATE`.

### Servicio de secuencias (`followup-sequences/service.ts`)

```ts
export interface FlowSequenceDraft {
  productId: string; offerId: string | null; flowId: string | null;
  productType: ProductType; cashOnDelivery: boolean;
}
/** Dentro de la transacción del flujo. assertCan("data:write"); valida con storedMessagesSchema/storedEstimatesSchema (parseInput);
 *  crea en DRAFT y audita `followup_sequence.create` (riesgo 1) en la misma tx. No envía nada. */
export async function insertFlowSequence(ctx: TenantContext, tx: Tx, draft: FlowSequenceDraft,
  agent: { runId: string; simulated: boolean; output: { messages: FollowupMessage[]; estimates: FollowupEstimate[] } }): Promise<{ id: string }>;
/** Idempotencia del paso: id si existe en la organización, si no null. assertCan("data:read"). */
export async function findSequenceId(ctx: TenantContext, id: string): Promise<string | null>;
/** Por id (CA-24): NotFoundError("La secuencia") si no es de la organización. assertCan("data:read"). */
export async function getSequence(ctx: TenantContext, id: string): Promise<FollowUpSequenceView>;
/** Pantalla: la más reciente del producto (o null). Comprueba antes que el producto sea de la organización (NotFoundError → 404). */
export async function getLatestSequence(ctx: TenantContext, productId: string): Promise<{ product: { id: string; name: string }; sequence: FollowUpSequenceView | null }>;
export async function latestSequenceSummary(ctx: TenantContext, productId: string): Promise<{ id: string; createdAt: Date } | null>;

export interface FollowUpSequenceView {
  id: string; productId: string; offerId: string | null; flowId: string | null;
  status: ContentStatus; productType: ProductType; cashOnDelivery: boolean; simulated: boolean; agentRunId: string | null; createdAt: Date;
  /** null si el JSON guardado no valida: la pantalla muestra «Secuencia no disponible» sin romperse. */
  messages: FollowupMessage[] | null;
  estimates: FollowupEstimate[];
}
```

### Campañas (`campaigns/service.ts`)

```ts
insertFunnelCampaign(ctx, tx, draft, agent: {
  runId; simulated;
  output: { variants: AgentVariant[]; utm: {...}; adKit?: AdKit };   // nuevo: opcional
})
// Si output.adKit existe: guarda storedAdKitSchema.parse({ version: 1, agentRunId: runId, simulated, ...adKit }) en Campaign.adKit
// y audita en la misma tx { action: "content.generate", entityType: "Campaign", metadata: { kind: "AD_KIT", agentRunId, simulated, format, hooks: 3 } }.
// `campaign.create` añade `adKit: boolean` a su metadata.

getCampaign(ctx, id) → campaign & { adKitView: AdKitRead }   // añadido; el resto, igual
```

Compatibilidad: los dos cambios son aditivos. `generateVariants` no cambia.

### Flujo (`sales-page-flow`)

```ts
export const FLOW_STEP_KEYS = ["offer","approval","funnel","design","copy","review","campaign","sequence"] as const;
const PRE_SEQUENCE_STEP_KEYS = ["offer","approval","funnel","design","copy","review","campaign"] as const;
export const LEGACY_SEQUENCE_MESSAGE = "Flujo anterior al paso «Seguimiento»: no incluye la secuencia de mensajes.";
function sequenceStepFor(campaign: FlowStep): FlowStep; // SUCCEEDED|SKIPPED → SKIPPED + mensaje; si no → PENDING

// readSteps: actual → preSequence (+sequenceStepFor) → preCampaign (+campaignStepFor +sequenceStepFor) → legacy (+funnel SKIPPED +campaign +sequence) → initialSteps()
```

`SalesPageFlowView` añade `sequence: { id: string; messages: number; simulated: boolean } | null`.

`runSequenceStep(run: StepRun): Promise<StepOutcome>`:
1. **Idempotencia:** si `current.value` existe y `findSequenceId(ctx, value)` lo encuentra, devuelve SUCCEEDED con el mismo `value` (CA-17).
2. Lee la oferta aprobada (`approvedOffer`); si no la hay, FAILED.
3. Lee `productFacts`, que ahora devuelve también `product.cashOnDelivery`. Calcula `cod = cashOnDeliveryFor(product)` y `{ allowed, preferred } = followupChannels({ type, cashOnDelivery: cod })`. Toma el título de la página `THANK_YOU` del flujo, si existe (`flowPageIds` + `kind`).
4. `assertStillRunning`, y después `runAgent(ctx, "followup-sequence", …, { deps })`.
5. Dentro de `db.$transaction`, se ejecutan `insertFlowSequence`, `setStep("sequence", { SUCCEEDED, value: id, message, agentRunId, simulated })` y `updateMany … status: "RUNNING"`. Si `count === 0`, `throw PolicyError(NOT_RUNNING)`: se revierte la secuencia (CA-18).

El mensaje del paso es «Secuencia en borrador de 5 mensajes (canal preferido: WhatsApp). No se envía: cópiala desde la ficha del producto.».

`runCampaignStep`: la consulta de la página de entrada añade `design`, y `accent` se toma con el lector existente de `sales-pages/design.ts`. Además pasa `adKit: true` y `product: { name, type }`, y entrega `output` completo (con `adKit`) a `insertFunnelCampaign`. Sigue habiendo **una** llamada a `runAgent`.

### Pantallas

- **`/campanas/[id]`.** `AdKitCard({ read: AdKitRead })`:
  - con `none`, no se renderiza;
  - con `invalid`, muestra un `Notice` «Anuncio gancho no disponible»;
  - con `ok`, muestra:
    - la cabecera «Anuncio gancho», con `SimulatedBadge` si `simulated`;
    - un `Notice` fijo: «Borrador: la aplicación no publica anuncios. Cópialo en tu plataforma de anuncios.»;
    - un `DescriptionList` con el formato, el texto principal, el titular y el CTA;
    - las 3 variaciones (`<ol>`), cada una con un `Badge` del ángulo, el hook, el guion (solo en video), la proporción, el prompt en `<pre>`/`<code>` con salto de línea, y `CopyButton label="Copiar texto" text={adCopyText(kit, h)}` y `CopyButton label="Copiar prompt" text={h.imagePrompt}`.

  Las etiquetas accesibles se diferencian por variación con `aria-describedby` o el título visible «Variación 1 · Dolor».
- **`/productos/[id]/seguimiento`.** `page.tsx` usa `params: Promise<{ id: string }>` y `requireTenant()`, y obtiene los datos con `orNotFound(getLatestSequence(tenant, id))`:
  - `PageHeader` «Secuencia de seguimiento» y un enlace de vuelta al producto;
  - `Notice` fijo: «Borrador: la aplicación no envía estos mensajes. Envíalos solo a contactos que hayan dado su consentimiento.»;
  - `SimulatedBadge` si corresponde;
  - lista ordenada de los 5 mensajes: propósito (`label("followupPurpose")`), canal, `timing`, asunto (solo en email), cuerpo con `whitespace-pre-wrap` y `CopyButton text={messageCopyText(m)}`;
  - «Datos por confirmar» si hay `estimates`;
  - si `messages === null`, «Secuencia no disponible»;
  - estado vacío: «Aún no hay secuencia. Se genera al final de «Crear embudo con IA».», con enlace a la ficha.

  Sin `Date.now()`: las fechas se formatean con `formatDateTime(createdAt)`.
- **Ficha del producto.** `LinkButton variant="secondary"` «Secuencia de seguimiento» si `latestSequenceSummary` no es null.
- **Pantalla del flujo.**
  - Fila «Seguimiento» en los detalles: «Secuencia en borrador de N mensajes», o «No incluida en este flujo» si SKIPPED, o «Se creará en el paso Seguimiento».
  - Botón «Revisar la secuencia» junto a «Revisar la campaña», que lleva a `/productos/${productId}/seguimiento`.
  - `FAILED_RESUME_NOTE.sequence`: «Las páginas y la campaña ya están creadas. Al reanudar solo se redacta la secuencia; no se guardó ninguna.»
  - El texto de la línea 94 añade «y una secuencia de seguimiento de 5 mensajes» si existe.

Rutas: no hay rutas nuevas fuera de `(app)`, así que `src/proxy.ts` ya protege `/productos/**`. `cacheComponents: false` no cambia. Para `params` asíncronos se siguió `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/dynamic-routes.md`.

## Datos y seguridad

**Migración `20261109140000_ad_kit_followup_sequence`: solo aditiva (confirmado).** Contenido esperado, que hay que comprobar en el SQL generado con `prisma migrate dev --create-only` contra el clúster del puerto 5433:

```sql
ALTER TABLE "Product"  ADD COLUMN "cashOnDelivery" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Campaign" ADD COLUMN "adKit" JSONB;
CREATE TABLE "FollowUpSequence" (
  "id" TEXT PRIMARY KEY, "organizationId" TEXT NOT NULL, "productId" TEXT NOT NULL, "offerId" TEXT, "flowId" TEXT,
  "status" "ContentStatus" NOT NULL DEFAULT 'DRAFT', "productType" "ProductType" NOT NULL,
  "cashOnDelivery" BOOLEAN NOT NULL DEFAULT false, "messages" JSONB NOT NULL, "estimates" JSONB NOT NULL DEFAULT '[]',
  "agentRunId" TEXT, "simulated" BOOLEAN NOT NULL DEFAULT false, "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL);
CREATE INDEX ... ("organizationId","productId","createdAt");  CREATE INDEX ... ("organizationId","flowId");
ALTER TABLE "FollowUpSequence" ADD CONSTRAINT ..._organizationId_fkey ... ON DELETE CASCADE;   -- Organization
ALTER TABLE "FollowUpSequence" ADD CONSTRAINT ..._productId_fkey      ... ON DELETE CASCADE;   -- Product
ALTER TABLE "FollowUpSequence" ADD CONSTRAINT ..._offerId_fkey        ... ON DELETE SET NULL;  -- Offer
ALTER TABLE "FollowUpSequence" ADD CONSTRAINT ..._flowId_fkey         ... ON DELETE SET NULL;  -- SalesPageFlow
```

- Reutiliza los enums `ContentStatus` y `ProductType`: no hay `CREATE TYPE` ni `ADD VALUE`.
- No hay `DROP`, `RENAME`, `ALTER COLUMN … TYPE` ni `UPDATE` (CA-6).
- `ADD COLUMN … NOT NULL DEFAULT false` es instantáneo en PostgreSQL ≥ 11 y no reescribe la tabla.
- **Reversible:** `DROP TABLE "FollowUpSequence"` y `DROP COLUMN` de las dos columnas. Revertir **sí borraría** las secuencias, los anuncios y las marcas creados después, así que no se planifica (REQUIERE AUTORIZACIÓN si alguna vez se pide).
- **Sin relleno:** los productos ya importados desde Dropi quedan en `false`. La persona los marca en el formulario. No se planifica ningún `UPDATE` de datos; si se quisiera, sería un script aparte y **REQUIERE AUTORIZACIÓN**.

**Permisos (`assertCan`):**
- `insertFunnelCampaign` e `insertFlowSequence`: `data:write`, dentro del flujo, que ya exige `ai:run`.
- `getCampaign`, `getSequence`, `getLatestSequence`, `findSequenceId` y `latestSequenceSummary`: `data:read`.
- No hay acciones de escritura fuera del flujo (CA-25) ni Server Actions nuevas.
- El formulario del producto sigue usando `updateProduct` y `createProduct` (`data:write`).

**Multi-tenant:** cada consulta nueva filtra por `organizationId`. `getLatestSequence` busca primero el producto con `{ id, organizationId }`: un producto de otra organización da `NotFoundError` y la página responde 404 (`orNotFound`).

**Auditoría** (en la misma transacción):
- `content.generate` con `kind: "AD_KIT"` (Campaign);
- `followup_sequence.create` (FollowUpSequence, riesgo 1, metadata `{ productId, flowId, agentRunId, simulated, cashOnDelivery, channels }`);
- `product.create` y `product.update` incluyen `cashOnDelivery` en sus campos auditados;
- la importación de Dropi queda en la auditoría `candidate.import` que ya existe.

**REAL, TEST y DEMO:** son contenido, no métricas, así que no llevan `dataOrigin`; llevan `simulated`, que se muestra siempre. No se suman a ningún panel. Los productos de candidatos TEST que se importan también reciben `cashOnDelivery: true` (es el mismo origen simulado de Dropi).

**Envío (CA-22 y CA-23):**
- No hay código de envío, ni llamadas nuevas a `requestApproval`, ni acciones `followup.send` o `ads.spend`.
- La documentación fija el contrato futuro:
  - consentimiento concedido y no revocado: `MARKETING_WHATSAPP` o `MARKETING_EMAIL` para los mensajes de recompra, referido y reseña; `SALES_CONTACT` para los transaccionales de pedido (confirmación, envío y entrega);
  - acción `followup.send` de riesgo 3 con aprobación humana;
  - en el modo dueño único, el interruptor `send` con `consentRecorded === true`.

**Dinero:** no se maneja dinero nuevo. Los precios llegan como texto de `offerFacts`, igual que hoy.

## Orden de implementación

Cada paso deja la app compilando (`npm run typecheck`) y las pruebas en verde.

1. **D1 y D2.** Se cambian `offers.ts` (sin `keep`) y los 4 mensajes de `page-design.ts`, con pruebas CA-26 y CA-27.
2. **Honestidad y prompts.** Se crea `agents/honesty.ts` y se mueve `FORBIDDEN_ESTIMATE`. En `image-prompts.ts` se añaden `9:16`, `withRatioClosing` y `ratioPromptProblems`, y se delegan las funciones existentes. Pruebas puras, con las de `sales-page-pas` sin cambios.
3. **Esquema y migración.** Se cambia `schema.prisma` y se ejecuta `prisma migrate dev --create-only`. Se **inspecciona el SQL** (solo aditivo), se aplica en el puerto 5433 y se ejecuta `prisma generate`. Todavía no hay código que use los campos nuevos.
4. **Pago contra entrega en el producto.** Se cambian `productInputSchema`, `productData`, el duplicado, `auditedFields`, el formulario (`CheckboxField`, solo PHYSICAL) y la importación de Dropi (`cashOnDelivery: true`). Pruebas de CA-30.
5. **`campaigns/ad-kit.ts`.** Se crea con sus pruebas puras (`adRatioFor`, `readAdKit`, `adCopyText`).
6. **`campaign-assistant` v3.** Se cambian la entrada y la salida opcionales, el prompt, `mock`, `normalize`, `check` y los límites. Pruebas CA-1 a CA-4, y las de campañas existentes en verde sin tocarlas.
7. **Guardado del anuncio.** Se cambian `insertFunnelCampaign` (`adKit` opcional y auditoría), `getCampaign.adKitView` y `runCampaignStep` (`adKit: true`). Prueba CA-5.
8. **Tarjeta del anuncio.** Se añaden `AdKitCard` y las etiquetas en `labels.ts` (CA-7).
9. **Esquema y agente de la secuencia.** Se crean `followup-sequences/schema.ts` y `definitions/followup-sequence.ts`, y se registran en `types.ts`, `registry.ts`, `agentes/page.tsx` y `tests/ai.test.ts`. Pruebas CA-8 a CA-13. El flujo todavía no lo usa.
10. **Servicio de secuencias.** Se crea `followup-sequences/service.ts`, con pruebas de CA-14 y CA-24 que insertan mediante `insertFlowSequence` dentro de una transacción de prueba.
11. **Paso 8.** En el mismo cambio, para que el `switch` exhaustivo y el `Record<FlowStepKey,…>` compilen, se tocan:
    - `steps.ts`: la clave nueva y la lectura de 7 pasos;
    - `budget.ts`: el `case`;
    - `service.ts`: `runSequenceStep`, `STEP_RUNNERS`, `SalesPageFlowView.sequence` y `flowSequence`;
    - `labels.ts`: `sequence`;
    - `tests/sales-page-flow.test.ts`: las listas literales.

    Pruebas CA-16 a CA-21.
12. **Pantallas.** Se añaden `/productos/[id]/seguimiento`, el enlace de la ficha y los cambios de la pantalla del flujo (CA-15).
13. **Documentación** (CA-23) y cierre: `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` y `npm run build` (CA-28).

## Plan de pruebas

Todas las pruebas usan el proveedor simulado o `deps` forzado y la base `DATABASE_URL_TEST`. Ninguna lleva `skip`, `only` ni `todo`.

| Archivo | Casos |
|---|---|
| `tests/ad-kit.test.ts` | El esquema exige 3 hooks y los ángulos del enum (CA-1). Sin `adKit`, el `mock` es idéntico al anterior y `normalize` elimina un `adKit` espurio (CA-1). `promptVersion > 2` y el prompt contiene «PAIN», «CURIOSITY_MECHANISM», «RESULT_IDENTITY», «SHORT_VIDEO», «3 segundos», «no text, no letters», «4:5», «9:16», «testimonios», «urgencia», «salud» e «ingresos» (CA-2). El `mock` para DIGITAL (IMAGE, 4:5) y para PHYSICAL (SHORT_VIDEO, 9:16) pasa su propio `check` (CA-3). Una prueba por cada rechazo de CA-4, con el mensaje en español. `readAdKit` con null, inválido y válido. `adCopyText` en el orden fijado. |
| `tests/followup-sequence.test.ts` | Esquema y registro (CA-8). El `mock` pasa su `check` en DIGITAL, PHYSICAL y PHYSICAL con contra entrega (CA-9). Un rechazo por caso de CA-10 y CA-11; los plazos registrados citados tal cual se aceptan; un plazo declarado en `estimates` también. `normalize` vacía `subject` en WhatsApp (CA-12). `cashOnDeliveryFor` y `followupChannels` (CA-13 modificado). `insertFlowSequence` guarda los campos y la auditoría en la misma transacción (CA-14). Otra organización obtiene `NotFoundError` con `getSequence`, `getLatestSequence` y `getCampaign` (CA-24). Un rol sin `data:read` obtiene `ForbiddenError` (CA-25). Producto: el formulario guarda `cashOnDelivery` solo en PHYSICAL, y la importación de un candidato TEST lo marca `true` (CA-30). |
| `tests/sales-page-flow.test.ts` | Las listas literales incluyen `"sequence"` (CA-21: la aserción y el umbral no cambian). `stepWorstCaseMs("sequence", n) === agentWorstCaseMs("followup-sequence")`, las constantes siguen en 900 000 y 60 000, y los dos peores casos son ≤ 840 000 (CA-20 y CA-21). `readSteps` con 7 pasos terminados (SKIPPED y mensaje) y sin terminar (PENDING); 5 y 6 pasos dan 8 (CA-19). Flujo completo DIGITAL y PHYSICAL: 8 pasos SUCCEEDED, la campaña con `adKitView.status === "ok"` y `simulated`, un solo `AgentRun` de `campaign-assistant`, y una secuencia de 5 mensajes con `flowId` y `productId` (CA-5 y CA-16). Reanudar con `value` no duplica (CA-17). Cancelar durante `sequence` (dependencia que cancela antes de la transacción) deja 0 secuencias (CA-18). La prueba de relevo existente se revisa por si cuenta pasos (véase «Riesgos»). |
| `tests/sales-page-pas.test.ts` | CA-26 (D1) y CA-27 (D2). |
| Revisión del código | CA-6 (lectura del SQL), CA-7 y CA-15 (componentes; visual solo si hay sesión), CA-22 (`grep` de `requestApproval` y `followup.send` en el diff), CA-23 y CA-29. |

## Riesgos y cómo probarlos

| Riesgo | Mitigación | Prueba |
|---|---|---|
| Un flujo de 7 pasos guardado cae en `initialSteps()` y su pantalla se rompe. | La cadena explícita `PRE_SEQUENCE_STEP_KEYS` en `readSteps`, más casos de 5, 6 y 7 pasos. | Las pruebas de CA-19. |
| El presupuesto: la salida más larga de `campaign-assistant` agota el tiempo. | `maxOutputTokens` 4500 y `timeoutMs` 120 000 (240 500 ms en el peor caso); el paso nuevo, 180 500 ms. El relevo cubre la suma. Las constantes no cambian. | CA-20 y CA-21. Con un proveedor de pago real no se puede verificar en las pruebas: se mide en la primera ejecución real (`AgentRun.durationMs`). |
| La prueba de relevo (`sales-page-flow.test.ts:~641`) o las que cuentan ejecuciones o notas cambian de resultado porque hay un paso más. | Se adaptan los **datos esperados** (número de pasos o de tareas) si dependen de la cantidad de pasos, sin relajar umbrales ni aserciones de presupuesto. Se documenta en el informe de implementación. | La ejecución completa de `vitest`. |
| Una versión personalizada por una persona de `campaign-assistant` no se actualiza a v3 (`isAutoUpgradable` exige que venga del código). El modelo no conoce `adKit` y el `check` falla, así que el paso «Campaña» falla. | El esquema de salida estructurada sí describe `adKit`. El fallo se ve en el paso con el mensaje del `check` y «Reanudar». Se documenta en `CHANGELOG` que hay que revisar las versiones personalizadas. | Una prueba con una versión personalizada sin la sección: el paso falla con un mensaje claro y no se crea ninguna campaña. |
| Datos inventados en el anuncio o en la secuencia (plazos, recompensas, reseñas, urgencia). | El `check` determinista (`honesty.ts`), los marcadores sin cifras y los avisos fijos en pantalla. | Las pruebas de rechazo de CA-4, CA-10 y CA-11. |
| Falsos positivos de `daysMentioned` (por ejemplo «en 2 días te escribimos de nuevo»). | La regla solo se aplica al cuerpo, sin marcadores, y admite estimaciones declaradas. El prompt pide no citar días fuera de `timing`. | Prueba de aceptación con los plazos registrados y con una estimación declarada. |
| Al ampliar `URL_LIKE`, cambian los avisos de las pantallas existentes. | `imagePromptProblems` conserva `URL_SCHEME`, la expresión actual. El patrón amplio solo se usa en lo nuevo. | Las pruebas de `sales-page-pas` sin cambios. |
| `cashOnDelivery` se queda en `true` al cambiar el tipo a DIGITAL, o una casilla oculta se envía. | `productData` guarda `false` si no es PHYSICAL, y `cashOnDeliveryFor` vuelve a exigir PHYSICAL. | Prueba de CA-30. |
| Los productos Dropi ya importados no tienen la marca. | Sin relleno automático (sería un `UPDATE`: REQUIERE AUTORIZACIÓN). La nota en `CHANGELOG` explica que se marca en el formulario. | No aplica (decisión documentada). |
| El JSON guardado (`adKit` o `messages`) es inválido y rompe la pantalla. | Lectura con `safeParse`: «Anuncio gancho no disponible» o «Secuencia no disponible». | Prueba de `readAdKit` y de `getSequence` con JSON dañado, insertado en la prueba. |
| Fuga entre organizaciones. | Filtro `organizationId` en cada consulta y comprobación previa del producto. | Prueba CA-24 con dos organizaciones. |
| La verificación visual no es posible (las pantallas exigen sesión y no hay script de capturas). | QA verifica CA-7 y CA-15 en el código y, si hay sesión, a mano. | Revisión. |
