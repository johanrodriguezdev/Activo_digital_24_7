# Arquitectura: página de venta PAS en la app

Fecha: 2026-11-09 · Paso 2 (arquitectura) · Entrada: [`01-especificacion.md`](./01-especificacion.md) (CA-1 a CA-31) y [`00-requerimiento.md`](./00-requerimiento.md).

Lecturas de referencia: `AGENTS.md`, `docs/ARCHITECTURE.md`, `node_modules/next/dist/docs/01-app/02-guides/server-and-client-boundary.md` (las props que cruzan a un componente cliente se serializan en la carga útil RSC: base de RN-8 y CA-10) y el código citado en cada apartado. Este cambio no usa APIs nuevas de Next.js: no hay rutas, middleware ni cachés nuevas.

## Decisión

**Enfoque elegido: extender las piezas existentes (enum, `content.ts`, plantillas, copywriter, diseñador y revisor) sin crear módulos nuevos de dominio, con dos ayudantes puros nuevos (`image-prompts.ts` y `sensitive-claims.ts`) y toda la honestidad garantizada por código determinista**, no por la obediencia del modelo:

- SOCIAL_PROOF: `normalize` sustituye cualquier texto del modelo por marcadores; `check` lo rechaza; `publishProblems` bloquea cualquier sección de prueba social o urgencia con `agentRunId`.
- URGENCY: nunca llega al modelo (`generateWithCopywriter` la excluye y la desactiva).
- Prompts de imagen: los genera el copywriter en la misma llamada (S-6) y se guardan en el JSON `content` (sin migración de columnas).
- Variante digital/física: una sola clave `venta-pas` con un campo `variants` en `PageTemplate`, resuelta por `ProductType` en `templateSections`.

**Alternativas descartadas:**

- Un agente nuevo «director de arte» para los prompts: añade una ejecución por página y rompe el presupuesto de 840 s del flujo.
- Dos claves de plantilla (`venta-pas-digital` y `venta-pas-fisico`): duplica listas en el diseñador y en las pruebas, y CA-4 y CA-21 piden una sola clave.
- Columnas `imageBrief` e `imagePrompt` en `SalesPageSection`: migración innecesaria. El JSON ya es la fuente y RN-9 lo pide así.
- Añadir los patrones de salud y finanzas a `CLAIM_PATTERNS`: bloquearía páginas existentes (RN-5).
- Tabla de testimonios con autoría: está fuera de alcance (siguiente iteración). La señal de autoría ya existe (`agentRunId`, `simulated` y `needsReview`).

## Regla «testimonio»: texto humano en SOCIAL_PROOF publicable, agente nunca

**Problema.** `CLAIM_PATTERNS` (etiqueta `testimonio`: `testimonio|reseñas de clientes|clientes satisfechos`) bloquea la publicación si esas palabras aparecen en cualquier texto activo. Una persona que escriba testimonios reales en SOCIAL_PROOF («Testimonio de Ana…», «Reseñas de clientes») no podría publicar.

**Regla.** Una exención acotada en `publishProblems`, basada en la procedencia que ya se guarda:

```ts
// content.ts
/** Texto escrito por una persona: sin ejecución de agente, no simulado y no copiado de otro producto. */
export function isHumanAuthored(c: SectionContent): boolean {
  return c.agentRunId === null && !c.simulated && !c.needsReview;
}
```

- **Dónde aplica.** La etiqueta `"testimonio"`, y solo esa, se añade a `allowed` **únicamente** para los textos (title, body, items y ctaLabel) de las secciones `SOCIAL_PROOF` activas que cumplan `isHumanAuthored`.
- **Qué sigue bloqueando:**
  - el resto de etiquetas (garantía, descuento, certificación y resultado prometido) en esa misma sección;
  - la palabra «testimonio» en cualquier otra sección;
  - los marcadores entre corchetes.
- **Implementación.** Se separan los textos en dos grupos:
  - los de las secciones exentas, con `[...allowedClaims(offer), "testimonio"]`;
  - todos los demás, con `allowedClaims(offer)`, como hoy.

  Se llama a `findUnsupportedClaims` para cada grupo y se unen los resultados con el `Set` final. Sin SOCIAL_PROOF, la llamada es idéntica a la actual (CA-25).

**Por qué no se debilita la protección.** `agentRunId === null` solo significa «lo escribió una persona» si ningún camino de agente puede dejar texto sin `agentRunId`. Se cierran todos los caminos:

| Camino que escribe `content` | Qué deja en SOCIAL_PROOF | ¿Exento? |
|---|---|---|
| Plantilla `venta-pas` | Marcadores (bloqueados por `PLACEHOLDER_RE`). Sin palabras de `CLAIM_PATTERNS` (CA-5, con prueba) | Bloqueado por marcadores |
| `generateWithCopywriter` | Siempre `agentRunId = result.runId` (también con el proveedor simulado), y `normalize` fuerza marcadores | No: además la nueva regla bloquea SOCIAL_PROOF con `agentRunId` |
| `updateSection` con `actorType === "USER"` | Texto de la persona y `agentRunId = null` | **Sí** (es el caso deseado) |
| `updateSection` con `actorType` AGENT o SYSTEM | Hoy conservaría `agentRunId` anterior, que podría ser `null` | **Se cierra**: `updateSection` lanza `ForbiddenError("Solo una persona puede escribir la prueba social o la urgencia.")` si el tipo es SOCIAL_PROOF o URGENCY y `ctx.actorType !== "USER"` |
| `addSection` | `EMPTY_CONTENT` | Bloqueado por «activa pero vacía» |
| `duplicateSection` y `duplicatePage` | Copia `content` íntegro, con su `agentRunId` | Hereda la procedencia del origen |
| Copiar embudo de **otro** producto (`funnels/service.ts:244`) | `needsReview = true` | No |
| Copiar embudo del **mismo** producto | Copia íntegra | Hereda la procedencia |
| `attachProductImages` y `applyReviewWarnings` | Solo tocan `mediaUrl` o `reviewWarnings` de HERO e IMAGE, o los avisos | No cambian el texto |

URGENCY usa la misma lógica (bloqueada con `agentRunId`), pero **no** recibe exención de etiquetas: no hay ninguna etiqueta de `CLAIM_PATTERNS` legítima para la urgencia, y «oferta por tiempo limitado» sigue bloqueando como hoy.

Además, en el revisor de afirmaciones, `readSalesPageForReview` no envía al revisor las secciones SOCIAL_PROOF o URGENCY que sean `isHumanAuthored` y no tengan marcadores. Es texto humano, no lo generó la IA, y evita avisos «testimonio» en un texto legítimo.

Prueba asociada: CA-24 más tres casos nuevos (ver el plan de pruebas, P-7).

## Mapa de cambios

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `prisma/schema.prisma` | modificado | `enum SectionType`: añade `AGITATION`, `MECHANISM`, `SOCIAL_PROOF` y `URGENCY` **al final** |
| `prisma/migrations/20261109120000_section_types_pas/migration.sql` | nuevo | Cuatro `ALTER TYPE "SectionType" ADD VALUE …` y nada más |
| `src/lib/labels.ts` | modificado | `sectionType`: «Agitación», «Mecanismo único», «Prueba social» y «Urgencia» |
| `src/server/modules/sales-pages/content.ts` | modificado | `imageBrief` e `imagePrompt` en `storedContentSchema` y `EMPTY_CONTENT`. `COPY_SECTION_TYPES` más 4 tipos. Nuevos `HUMAN_ONLY_SECTION_TYPES`, `isHumanAuthored`, `isPlaceholderOnly`, `SOCIAL_PROOF_PLACEHOLDER`, `URGENCY_NOTE`, `publicContent` y `trustPendingNote`. `publishProblems`: reglas RN-2 y RN-3 y la exención «testimonio» |
| `src/server/modules/sales-pages/image-prompts.ts` | **nuevo** | Funciones puras: cierre sin texto, proporción por tipo, validación, cierre forzado, briefs estáticos y escenas del simulado |
| `src/server/modules/agents/sensitive-claims.ts` | **nuevo** | `SENSITIVE_PATTERNS` (salud y finanzas, RN-5) y `findSensitiveClaims(texts)`. No toca `CLAIM_PATTERNS` |
| `src/server/modules/sales-pages/templates.ts` | modificado | `PageTemplate.variants?`, plantilla `venta-pas` (15 filas) con su variante física, `templateSections(…, { productType })`, `SALES_TEMPLATE_KEYS` con `venta-pas` y los embudos `captacion-venta-gracias` y `producto-fisico-gracias` → `venta-pas` |
| `src/server/modules/sales-pages/service.ts` | modificado | `insertSalesPage` lee `product.type` y lo pasa. `updateSection` conserva los campos de imagen y aplica la guarda de actor humano. `generateWithCopywriter`: URGENCY, SOCIAL_PROOF humano, `accent` y campos de imagen. `isPageCopywritten` y `readSalesPageForReview` usan `copyTargets`. `getPublishedPage` usa `publicContent` |
| `src/server/modules/funnels/service.ts` | modificado | `createFunnel` e `insertFunnelFromTemplate` leen `product.type` (filtrado por `organizationId`) y lo pasan a `templateSections`. La copia de embudo a otro producto pone `imageBrief` e `imagePrompt` a `null` |
| `src/server/modules/sales-page-flow/service.ts` | modificado | `runCopyStep` añade `trustPendingNote` al mensaje |
| `src/server/modules/agents/definitions/offers.ts` | modificado | Copywriter v8: prompt PAS, `brief`, `imageBrief`/`imagePrompt`, entrada `accent`, `LIST_SECTIONS`, `mock`, `normalize`, `check` y `limits` |
| `src/server/modules/agents/definitions/page-design.ts` | modificado | v7: `venta-pas` por defecto para DIGITAL y PHYSICAL, y `HUMAN_ONLY_SECTIONS` en `mock`, `normalize`, `check` y el prompt |
| `src/server/modules/agents/definitions/claims-review.ts` | modificado | v3: prompt con los 4 tipos y `deterministicReviewWarnings` más `findSensitiveClaims` |
| `src/components/sales-page-view.tsx` | modificado | Componentes `Agitation`, `Mechanism`, `SocialProof` y `Urgency`. `case` en `Section`. Revisión de `JUMP_AFTER` y `ACTION_TYPES` |
| `src/app/(app)/paginas/[id]/page.tsx` | modificado | `FIELDS`, `SECTION_HINTS`, etiqueta de `items` por tipo y bloque «Imagen sugerida» con `CopyButton` |
| `src/app/(app)/paginas/[id]/suggested-image.tsx` | **nuevo** | Componente de servidor `SuggestedImage` (brief, prompt en `<pre>` y `CopyButton`) |
| `src/server/modules/approvals/requests.ts` | modificado | Defecto (b): lectura sin bloqueo y `FOR UPDATE` solo con el modo activo. Comentario con el contrato |
| `src/server/modules/organizations/sole-owner.ts` | modificado | `readSoleOwnerSetting(ctx, client)` (sin bloqueo) y `soleOwnerDisabledNotice()` |
| `src/server/modules/catalog/auto-import.ts` | modificado | Defecto (d): pausa con `MODO_DESACTIVADO` |
| `src/app/(app)/admin/sole-owner-card.tsx` | modificado | Defecto (c): quita `role="status"` de `statusLine` |
| `docs/CHANGELOG.md` | modificado | Defecto (a) y entrada nueva de esta fase |
| `docs/PRODUCT_REQUIREMENTS.md` | modificado (si aplica) | Nota sobre `venta-pas` |
| `tests/*` | nuevos y modificados | Ver el plan de pruebas |

**Componentes compartidos.** `ui.tsx`, `form.tsx`, `globals.css` y `shell/*` **no cambian**. Los nuevos bloques públicos reutilizan las constantes de `sales-page-view.tsx` (`CARD_SHADOW`, `ACCENT_SOFT`, `EYEBROW`, `Heading`, `Paragraphs`, `LeadText` y `theme.*`), así que heredan los temas existentes. El editor reutiliza `CopyButton`, `Notice` y `Badge`. No hace falta ningún token CSS nuevo.

## Contratos

### Migración (CA-1)

```sql
-- prisma/migrations/20261109120000_section_types_pas/migration.sql
ALTER TYPE "SectionType" ADD VALUE 'AGITATION';
ALTER TYPE "SectionType" ADD VALUE 'MECHANISM';
ALTER TYPE "SectionType" ADD VALUE 'SOCIAL_PROOF';
ALTER TYPE "SectionType" ADD VALUE 'URGENCY';
```

- **Es aditiva.** No hay `DROP`, `RENAME`, `ALTER COLUMN` ni `UPDATE`. Las filas y los valores existentes no cambian. Hay un precedente idéntico en `20261019020355_funnels_and_page_design`.
- **Transacción.** En PostgreSQL (versión 12 o posterior), `ADD VALUE` puede ejecutarse dentro de una transacción, pero el valor nuevo **no se puede usar hasta que esta confirme**. Por eso la migración no inserta ni actualiza nada que use los valores. Los datos con los tipos nuevos solo se crean en ejecución, en transacciones posteriores. Ninguna semilla ni script del mismo despliegue los usa en la misma transacción.
- **Reversibilidad.** PostgreSQL no permite `DROP VALUE`. Revertir de verdad exigiría recrear el tipo, lo que sería destructivo y **REQUIERE AUTORIZACIÓN**, y no se planifica. El plan de vuelta atrás es desplegar el código anterior: los valores quedan sin usar y son inocuos. Si hubiera filas con los tipos nuevos, el código anterior no tiene un `case` para ellos, pero `Section` devuelve `null` en `default`. Hay que confirmarlo en la implementación: si no hay `default`, añadirlo en el paso 1.
- **Aplicación.** `npm run db:*` contra el puerto 5433 (nunca el 5432) y después `prisma generate`. La base de pruebas se recrea en cada ejecución.

### `content.ts`

```ts
storedContentSchema = z.object({
  …campos actuales…,
  /** Qué imagen usar y por qué (es). Material interno: nunca se muestra en la página pública. */
  imageBrief: z.string().max(500).nullable().default(null),
  /** Prompt en inglés para el generador. Material interno: nunca se muestra en la página pública. */
  imagePrompt: z.string().max(1500).nullable().default(null),
});
EMPTY_CONTENT = { …, imageBrief: null, imagePrompt: null };

COPY_SECTION_TYPES += "AGITATION", "MECHANISM", "SOCIAL_PROOF", "URGENCY";
/** Secciones que solo una persona puede completar: el diseñador no las activa y no se publican con agentRunId. */
export const HUMAN_ONLY_SECTION_TYPES: readonly SectionType[] = ["SOCIAL_PROOF", "URGENCY"];
export function isHumanAuthored(c: SectionContent): boolean;
/** El texto completo son uno o más marcadores «[…]» (y espacios). */
export function isPlaceholderOnly(text: string): boolean;          // /^(\s*\[[^\]\n]{2,160}\]\s*)+$/
export const SOCIAL_PROOF_PLACEHOLDER: Pick<SectionContent, "title" | "body" | "items" | "imageBrief">;
export const URGENCY_NOTE = "[Activa esta sección solo si tienes una urgencia real: fecha de cierre, cupos, stock o bono limitado]";
/** Contenido apto para la página pública: sin imageBrief ni imagePrompt (RN-8). */
export function publicContent(c: SectionContent): SectionContent;  // { ...c, imageBrief: null, imagePrompt: null }
/** Nota del paso «copy» si prueba social o urgencia quedan pendientes; "" si no. */
export function trustPendingNote(sections: { type: SectionType; enabled: boolean; content: SectionContent }[]): string;
```

- **Compatibilidad.** Los campos nuevos tienen `default(null)`: un JSON antiguo valida y devuelve `null` (CA-2). Los tipos `SectionContent` crecen, y quien construya un `SectionContent` literal debe añadir los dos campos. Hay que adaptar `sales-pages/service.ts` (`updateSection` y `generateWithCopywriter`) y cualquier prueba con literales completos (`tests/helpers.ts`, si construye `SectionContent`). `npm run typecheck` los señala.
- **`SOCIAL_PROOF_PLACEHOLDER`:**
  - title: `"[Titular, p. ej. «Lo que dicen quienes ya lo usan»]"`;
  - body: `"[Consigue opiniones reales: prueba gratuita a cambio de una opinión, mensaje tras la entrega o encuesta posventa. Pide permiso para publicarlas]"`, de 160 caracteres como máximo;
  - items: `["[Cita real de un cliente, con su permiso | Nombre y resultado concreto]", "[Otra cita real | Nombre]"]`;
  - imageBrief: «Usa fotos o videos reales de clientes, con su permiso. No generes personas que se hagan pasar por clientes.».

  Ninguna cadena coincide con `CLAIM_PATTERNS`, y lo comprueba una prueba.

**Cambios en `publishProblems` (CA-24):**

- Para cada sección activa de `HUMAN_ONLY_SECTION_TYPES` con `content.agentRunId`:
  - en SOCIAL_PROOF, el problema «La sección «Prueba social» la redactó la IA: solo se publica con testimonios reales escritos por una persona.»;
  - en URGENCY, «La sección «Urgencia» la redactó la IA: solo se publica con una urgencia real escrita por una persona.».
- Exención «testimonio» (ver el apartado anterior).
- Los marcadores y «activa pero vacía» ya cubren el resto.

### `image-prompts.ts` (nuevo, puro, sin `server-only`, porque lo importan los agentes y las pruebas)

```ts
export const IMAGE_PROMPT_CLOSING = "no text, no letters, no logos, no watermark";
export type ImageRatio = "16:9" | "4:5" | "1:1";
export function imageRatio(type: SectionType): ImageRatio;           // HERO → 16:9; MECHANISM → 1:1; resto → 4:5
/** Secciones donde basta un fondo liso: imagePrompt vacío permitido. */
export const NO_IMAGE_SECTION_TYPES: readonly SectionType[];        // URGENCY, FAQ, CTA, PRICING, TERMS, LEAD_FORM
/** Termina en el cierre más --ar N:M (y opcionalmente «--no text, letters, logo»). */
export const IMAGE_PROMPT_END: RegExp; // /no text, no letters, no logos, no watermark,?\s+--ar \d{1,2}:\d{1,2}(\s+--no text, letters, logo)?\s*$/i
/** Problemas de un prompt (es): sin cierre o proporción, con URL, con comillas, demasiado largo, en SOCIAL_PROOF. */
export function imagePromptProblems(type: SectionType, prompt: string): string[];
/** Corrección de forma: recorta y, si falta, añade «, <cierre> --ar <ratio>». Nunca añade contenido. */
export function withImageClosing(type: SectionType, prompt: string): string;
/** Paleta para el prompt: «accents of #rrggbb» o «neutral palette» si no hay acento. */
export function paletteClause(accent: string | null | undefined): string;
/** Escena en inglés del simulado por tipo y variante (determinista). */
export function mockImageScene(type: SectionType, productType: ProductType): string;
/** Brief estático (es) por tipo y variante, para plantillas y simulado. */
export function staticImageBrief(type: SectionType, productType: ProductType): string | null;
```

Reglas de `imagePromptProblems` (RN-7):

- no termina en `IMAGE_PROMPT_END`;
- contiene `https?://` o `www.`;
- contiene `"`, `“`, `”`, `«` o `»` (comillas que pidan texto);
- pasa de 1500 caracteres;
- es de tipo SOCIAL_PROOF y no está vacío.

### `sensitive-claims.ts` (nuevo)

```ts
export const SENSITIVE_PATTERNS: { label: string; pattern: RegExp }[] = [
  { label: "cura", pattern: /(?<!\p{L})cur(?:a|ar|ará|an)(?!\p{L})/iu },
  { label: "tratamiento", pattern: /(?<!\p{L})tratamiento(?!\p{L})(?!\s+de\s+(?:tus\s+|los\s+|sus\s+)?datos)/iu },
  { label: "sustituye al médico", pattern: /sustituye\s+a(?:l)?\s+(?:tu\s+)?m[eé]dico/iu },
  { label: "ingresos garantizados", pattern: /ingresos\s+garantizados/iu },
  { label: "rentabilidad garantizada", pattern: /rentabilidad\s+garantizada/iu },
  { label: "ganancia prometida", pattern: /(?<!\p{L})gana(?:r[aá]s)?\s+[\d$][\d.,\s]*\S*\s+(?:al|por)\s+(?:mes|d[ií]a)/iu },
];
export function findSensitiveClaims(texts: string[]): string[];  // mensajes en español, sin duplicados
```

Solo lo usan el `check` del copywriter y `deterministicReviewWarnings`. **No** se usa en `publishProblems`.

### `templates.ts`

```ts
export interface PageTemplate {
  …,
  /** Textos por tipo de producto. Mismos tipos y orden que `sections` (lo comprueba una prueba). */
  variants?: Partial<Record<ProductType, TemplateSection[]>>;
}
export function templateSections(
  template: PageTemplate,
  options: { inFunnel: boolean; isLastStep: boolean; checkoutUrl?: string | null; productType?: ProductType | null },
);
export const SALES_TEMPLATE_KEYS = ["venta-pas", "venta-completa", "venta-corta", "producto-fisico"] as const;
```

- **Compatibilidad.** `productType` es opcional. Sin él se usa `sections` (la variante digital). Las llamadas actuales siguen compilando. `templateSectionTypes` sigue leyendo `sections`.
- **Resolución.** `template.variants?.[productType] ?? template.sections`. SERVICE y `null` usan la digital (S-4).
- **`venta-pas`** (`kind: "SALES"`). Filas en orden (CA-4):

| # | Tipo | Activa | Contenido guía (resumen) |
|---|---|---|---|
| 1 | HERO | sí | `[Gran promesa: resultado que consigue tu cliente]`, `[Para quién es y qué problema resuelve]`, ctaLabel `[Verbo + resultado, p. ej. «Quiero mi guía»]`. imageBrief estático (física: «Usa una foto real del producto: el generador no reproduce tu producto exacto.») |
| 2 | VALUE_PROPOSITION | sí | `[¿Te pasa esto?]` y 3 situaciones |
| 3 | AGITATION | sí | `[Lo que cuesta seguir así]`, body `[Qué pierde tu cliente si no lo resuelve y qué ya probó sin éxito, con empatía]`, 3 items |
| 4 | MECHANISM | sí | `[Nombre memorable de tu método o producto]`, `[Por qué funciona cuando otras cosas fallan]`, `[Pilar 1]`, `[Pilar 2]` y `[Pilar 3]` |
| 5 | FEATURES | sí | Digital: «Todo lo que recibes». Física: «Características» (material, medidas y caja) |
| 6 | IMAGE | **no** | Física: `[Descripción de la foto real del producto]` y su brief. Digital: mockup |
| 7 | BENEFITS | sí | «Lo que vas a conseguir» |
| 8 | SOCIAL_PROOF | **no** | `SOCIAL_PROOF_PLACEHOLDER` |
| 9 | PRICING | sí | Como `venta-completa` |
| 10 | BONUSES | **no** | «Además recibes» |
| 11 | GUARANTEE | **no** | «Garantía» |
| 12 | TERMS | **no** | Digital: «Condiciones». Física: «Envío y devoluciones» |
| 13 | URGENCY | **no** | title `[Motivo real para decidir hoy]`, body `URGENCY_NOTE`, imageBrief «Sin imagen: fondo liso con el color de acento.» |
| 14 | FAQ | sí | Física: `[¿Cuánto tarda el envío?]`, `[¿Hay pago contra entrega? (si aplica)]` y `[¿Cómo puedo pagar?]`. Digital: acceso, para quién y pago |
| 15 | CTA | sí | `[Invitación final a actuar]`, `[Verbo + resultado]` |

- **Embudos (CA-7).** `captacion-venta-gracias.steps[1].template = "venta-pas"` y `producto-fisico-gracias.steps[0].template = "venta-pas"`. `venta-gracias` sigue con `venta-corta` (S-5). Las páginas antiguas no se tocan.

### `sales-pages/service.ts` y `funnels/service.ts`

- **`insertSalesPage(ctx, input, tx, layout?)`.** La firma no cambia. Dentro, `tx.product.findFirst({ where: { id: input.productId, organizationId: ctx.organizationId }, select: { type: true } })`, y pasa `productType` a `templateSections`.
- **`createFunnel` e `insertFunnelFromTemplate`.** Firmas sin cambios. Las dos leen `type` del producto (con filtro de organización; `createFunnel` amplía el `select` existente).
- **`updateSection`:**
  - si `section.type` está en `HUMAN_ONLY_SECTION_TYPES` y `ctx.actorType !== "USER"`, lanza `ForbiddenError`;
  - `content` añade `imageBrief: previous.imageBrief` e `imagePrompt: previous.imagePrompt` (CA-12).

  `duplicateSection` ya copia `readContent(...)` completo, así que no necesita cambios, pero lo cubre una prueba.
- **`getPublishedPage`.** `sections: …map((s) => ({ id, type, content: publicContent(s.content) }))` (CA-10, defensa en profundidad además de no renderizarlos).
- **Nuevo ayudante interno:**

```ts
/** Secciones que se envían al copywriter: activas, con texto, con oferta si dependen de ella; sin URGENCY y sin
 *  SOCIAL_PROOF escrita por una persona (no se pisa un testimonio real). */
function copyTargets(page: SalesPageDetail, hasOffer: boolean): SalesPageDetail["sections"];
```

  Lo usan `generateWithCopywriter`, `isPageCopywritten` y `readSalesPageForReview`, que filtra además `isHumanAuthored` en `HUMAN_ONLY_SECTION_TYPES`.

- **`generateWithCopywriter(ctx, pageId, options)`.** Firma sin cambios. Retorno ampliado de forma compatible: `AgentRunResult & { urgencyDisabled: boolean }`.
  1. Calcula `urgency = page.sections.filter(s => s.type === "URGENCY" && s.enabled)`.
  2. `targets = copyTargets(...)`. Si `targets` está vacío y `urgency` no, desactiva la urgencia en una tx con auditoría y lanza `PolicyError("Activa al menos una sección con texto. La urgencia se desactivó: actívala solo si tienes una urgencia real.")`. Si ambos están vacíos, se mantiene el error actual.
  3. Entrada del agente: `accent: readDesign(page.design).accent ?? null` y `sections` sin URGENCY (CA-18 y CA-19).
  4. En la misma tx de escritura:
     - cada sección redactada guarda `imageBrief: text.imageBrief.trim() || null` e `imagePrompt: text.imagePrompt.trim() || null`, recortados a 500 y 1500;
     - cada URGENCY activa pasa a `enabled: false`, con `content = { ...content, body: URGENCY_NOTE, agentRunId: null, simulated: false }`;
     - se audita `sales_page.generate` con `metadata.urgencyDisabled`.
  5. Devuelve `{ ...result, urgencyDisabled }`.

  Callers: `sales-page-flow/service.ts` (`runCopyStep`) y la Server Action de redactar en `src/app/(app)/paginas/[id]/actions.ts`. Esta acción debe mostrar el aviso «La urgencia se desactivó…» si `urgencyDisabled`. No se rompe ningún uso.

### Copywriter v8 (`offers.ts`)

```ts
inputSchema: { …actual…, accent: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional() }
outputSchema: z.object({
  // Primero el brief: el modelo genera en el orden del esquema y redacta las secciones a partir de él.
  brief: z.object({
    avatar: z.string(), problem: z.string(), agitation: z.string(),
    mechanism: z.object({ name: z.string(), why: z.string() }),
    bigPromise: z.string(),
  }),
  sections: z.array(z.object({
    type, title, body, items, ctaLabel,            // como v7
    imageBrief: z.string().default(""),
    imagePrompt: z.string().default(""),
  })),
  estimates,                                      // como v7
}),
promptVersion: 8,
limits: { maxOutputTokens: 8000, minOutputTokens: 1200, timeoutMs: 135_000, maxAttempts: 2 },
```

- **`LIST_SECTIONS`.** Más AGITATION, MECHANISM y SOCIAL_PROOF. **`BUTTON_SECTIONS`** no cambia: URGENCY nunca llega al modelo.
- **`systemPrompt`.** Mantiene todo el bloque v7 y añade:
  - **Método PAS.** Antes de `sections`, rellena `brief`: avatar concreto; problema con sus palabras; agitación empática (costo de no resolverlo y lo que ya probó, sin humillar ni usar cifras no registradas); mecanismo con nombre memorable y por qué funciona cuando otras cosas fallan (sin «científicamente probado», estudios ni avales); y gran promesa sin garantías no registradas.
  - **Secciones nuevas:**
    - AGITATION: title, body y de 2 a 4 items;
    - MECHANISM: title con el nombre, body con el porqué y de 2 a 4 pilares;
    - SOCIAL_PROOF: solo marcadores entre corchetes, nunca citas ni nombres.
  - **Copy.** Español neutro latinoamericano (tuteo, sin voseo, «celular», «computadora» y «dinero»), CTA con verbo más resultado, beneficio antes que característica y un único texto final por sección.
  - **Salud y finanzas.** Nada de cura, tratamiento ni sustitución de un profesional; nada de ingresos ni rentabilidad prometidos.
  - **Corchetes.** «No uses corchetes salvo en SOCIAL_PROOF» (sustituye a la frase v7).
  - **Imágenes.** Para cada sección, `imageBrief` (en español, de 1 a 2 frases, 500 caracteres como máximo) e `imagePrompt` (en inglés, un párrafo de unas 90 palabras con la fórmula de `prompts-imagen.md`, paleta con `accent` en hexadecimal o «neutral palette», terminado en `no text, no letters, no logos, no watermark --ar N:M`). La proporción es 16:9 en HERO, 1:1 en MECHANISM y 4:5 en el resto. En SOCIAL_PROOF, `imagePrompt` va vacío y el brief recomienda fotos reales. En FAQ, CTA y PRICING puede ir vacío con el brief «Sin imagen: fondo liso…». En productos físicos, el brief de HERO recomienda una foto real.
- **`mock(input)`.** Es determinista:
  - `brief` simulado;
  - por sección, el texto actual de v7, y en AGITATION y MECHANISM items simulados;
  - SOCIAL_PROOF = `SOCIAL_PROOF_PLACEHOLDER` (con `imagePrompt: ""`);
  - `imageBrief = staticImageBrief(type, product.type) ?? "…(simulado)"`;
  - `imagePrompt = NO_IMAGE_SECTION_TYPES.includes(type) || type === "SOCIAL_PROOF" ? "" : withImageClosing(type, mockImageScene(type, product.type) + ", " + paletteClause(input.accent))`.

  `check(mock(x), x)` devuelve `[]` (CA-15).
- **`normalize(output, input)`.** Mantiene las reglas de v7 y añade:
  - **SOCIAL_PROOF.** `items = SOCIAL_PROOF_PLACEHOLDER.items`. Title y body se conservan solo si `isPlaceholderOnly` y no tienen claims; si no, se usa el marcador. `imagePrompt = ""` e `imageBrief = SOCIAL_PROOF_PLACEHOLDER.imageBrief` (CA-17).
  - **Resto.** `imageBrief` recortado a 500. `imagePrompt` vacío se deja vacío. Si no está vacío, `withImageClosing(type, prompt)`, que recorta a 1500 y añade el cierre y la proporción si faltan.
  - `brief`: cada campo con `trim().slice(0, 600)`.
- **`check(output, input)`.** Mantiene las reglas de v7 y añade estos mensajes en español (CA-16):
  - «La prueba social solo admite marcadores entre corchetes: nunca testimonios redactados por la IA.» (algún texto no vacío de SOCIAL_PROOF sin `isPlaceholderOnly`);
  - «La prueba social no lleva prompt de imagen: se usan fotos reales de clientes.»;
  - «Hay texto entre corchetes fuera de la prueba social.» (`hasPlaceholder` en otro tipo);
  - los mensajes de `imagePromptProblems` («El prompt de imagen de «X» debe terminar en "no text, no letters, no logos, no watermark" y la proporción --ar.», «…no puede contener enlaces.», «…no puede pedir texto entre comillas.»);
  - `findSensitiveClaims(textos)` («El texto promete curar o tratar…», «El texto promete ingresos…»);
  - «La salida incluye URGENCY: la urgencia solo la escribe una persona.».

  `findUnsupportedClaims` se mantiene sobre todos los textos. Los marcadores del placeholder no coinciden.

### Diseñador v7 (`page-design.ts`)

- `TEMPLATE_BY_PRODUCT_TYPE = { PHYSICAL: "venta-pas", DIGITAL: "venta-pas", SERVICE: "venta-corta" }`.
- `const HUMAN_ONLY_SECTIONS = HUMAN_ONLY_SECTION_TYPES` (importado de `content.ts`):
  - en `mock` y `normalize`, `enabled = false` para esos tipos (además de `MEDIA_SECTIONS`);
  - en `check`: «Activa la prueba social o la urgencia: solo las activa una persona con testimonios o una urgencia reales.» (CA-21).
- **Prompt.** Añade `venta-pas` (recomendada por defecto para venta de productos digitales y físicos: problema, agitación, mecanismo, prueba social y urgencia), su lista de secciones (generada por `TEMPLATE_SECTIONS_TEXT`) y la regla «Nunca actives SOCIAL_PROOF ni URGENCY».
- `allowedTemplates` sigue con `.max(6)`, y `DESIGNABLE_TEMPLATE_KEYS` pasa a tener 8 claves sin problema.
- `promptVersion: 7`.

### Revisor v3 (`claims-review.ts`)

- **Prompt.** Bloque «Secciones del método PAS»:
  - AGITATION sin cifras ni datos inventados;
  - MECHANISM sin estudios, avales ni «científicamente probado»;
  - SOCIAL_PROOF solo si es real (los marcadores entre corchetes no se señalan);
  - URGENCY solo si está registrada.
- **`deterministicReviewWarnings`.** Añade `findSensitiveClaims([text])` por texto, con un aviso por patrón (no bloquean). Los marcadores no coinciden con ningún patrón, así que no generan avisos (CA-23).
- `promptVersion: 3`. Los límites no cambian.

### Render público (`sales-page-view.tsx`, componente de servidor)

| Tipo | Componente | Diseño |
|---|---|---|
| AGITATION | `Agitation` | Como `Problem`: `Heading`, `Paragraphs` y lista en tarjeta (`CARD_SHADOW`, `theme.card`) con icono neutro (`CircleAlert` de lucide en `ACCENT_SOFT`, no rojo) |
| MECHANISM | `Mechanism` | `EYEBROW` «Cómo funciona», el nombre como `Heading`, `Paragraphs` y pilares numerados en cuadrícula `@xl:grid-cols-2`/`@3xl:grid-cols-3` con número en `ACCENT_SOFT` |
| SOCIAL_PROOF | `SocialProof` | `parseFaq(items)` reutilizado como «Cita \| Autor». Tarjetas `<figure><blockquote>…</blockquote><figcaption>— Autor</figcaption></figure>`, sin estrellas, contadores ni fotos generadas |
| URGENCY | `Urgency` | Franja con borde de acento, `Heading`, `Paragraphs` y `CtaButton` opcional. **Sin** cuenta atrás ni JavaScript |

- `ACTION_TYPES` añade `"URGENCY"` (puede llevar botón).
- `JUMP_AFTER` añade `"AGITATION"`, `"MECHANISM"` y `"SOCIAL_PROOF"`.
- No se lee `imageBrief` ni `imagePrompt` en ningún componente del archivo. Una prueba busca el texto en el HTML (CA-9).

### Editor (`paginas/[id]/page.tsx` y `suggested-image.tsx`)

```ts
FIELDS += { AGITATION: { items: true }, MECHANISM: { items: true }, SOCIAL_PROOF: { items: true }, URGENCY: { cta: true } };
const ITEMS_LABEL: Partial<Record<SectionType, string>> = {
  FAQ: "Preguntas (una por línea)", STEPS: "Pasos (uno por línea)",
  MECHANISM: "Pilares (uno por línea)", AGITATION: "Situaciones (una por línea)",
  SOCIAL_PROOF: "Testimonios (uno por línea: Cita | Nombre)",
};
// SuggestedImage: componente de servidor; solo pasa el string imagePrompt al cliente (CopyButton).
export function SuggestedImage({ brief, prompt }: { brief: string | null; prompt: string | null }): ReactNode; // null si ambos vacíos
```

`SECTION_HINTS`:

- **AGITATION:** «Empática, sin humillar: qué cuesta no resolverlo y qué ya probó tu cliente. Sin cifras que no puedas demostrar.»
- **MECHANISM:** «El nombre de tu método, por qué funciona cuando otras cosas fallan y de 2 a 4 pilares. Sin estudios ni avales que no tengas.»
- **SOCIAL_PROOF:** «Solo testimonios reales, con permiso de cada cliente. La IA nunca los escribe. Usa un titular como «Lo que dicen quienes ya lo usan».»
- **URGENCY:** «Actívala solo con una urgencia real: fecha de cierre, cupos, stock o bono limitado. Sin cuentas atrás.»

El bloque «Imagen sugerida» va después de los campos. Muestra:

- el brief en `text-sm`;
- el prompt en `<pre className="whitespace-pre-wrap font-mono text-xs …">`, de solo lectura;
- `CopyButton text={prompt} label="Copiar prompt"`;
- una nota: «Material de trabajo: no se muestra en la página pública.».

«Añadir sección» ya recorre `SectionType`. Basta con comprobar que lista los 4 tipos con su etiqueta (CA-13).

### Defectos de la fase anterior

- **(b) `requestApproval`:**

```ts
// Contrato: llamar ANTES de insertar filas de la organización en la misma tx (el INSERT toma FOR KEY SHARE).
const enabled = opts.handler ? await readSoleOwnerSetting(ctx, tx) : false;      // SELECT sin bloqueo
const mode = enabled ? await getSoleOwnerMode(ctx, tx, { lock: true }) : null;   // FOR UPDATE + relectura
```

  Con el modo apagado no hay bloqueo y la solicitud queda PENDING sin auditoría `auto_skipped`, como hoy, porque `mode.enabled` era `false`. Si el modo se desactiva entre las dos lecturas, `getSoleOwnerMode` relee `enabled` y `evaluateAutoApproval` lo respeta. `readSoleOwnerSetting(ctx, client): Promise<boolean>` va en `sole-owner.ts`.
- **(c)** Se quita `role="status"` de la línea estática (`sole-owner-card.tsx:48`).
- **(d) `autoImportWinners`:**
  - Tras `getSoleOwnerStatus`, si `!status.soleOwner` mantiene el comportamiento actual.
  - Si no, `if (!(await readSoleOwnerSetting(ctx)))`: `summary.mode = "paused"` y `summary.notice = soleOwnerDisabledNotice()` («Importación automática en pausa: el modo dueño único está desactivado.»), con la auditoría `catalog.auto_import.blocked` y `reason: "MODO_DESACTIVADO"`. Devuelve sin importar.
  - El ayudante `blocked` se generaliza a `blocked(reason, memberCount, notice)`.
  - Dentro de la tx de cada importación también se relee el ajuste (`readSoleOwnerSetting(ctx, tx)`) y, si se apagó, se corta con el mismo motivo.
- **(a)** Primero se comprueba con `npx prisma migrate status` contra el clúster del puerto 5433 (vía `npm run db:*`). Solo si ambas migraciones (`20261108120000_catalog_candidates` y `20261108130000_sole_owner_mode`) figuran aplicadas, se cambia «pendiente de aplicar en la base de datos de desarrollo» por «aplicada en desarrollo» (`CHANGELOG.md:13` y `:21`). Si no, se aplica primero con `npm run db:*`, que son migraciones ya revisadas en la fase anterior.

## Datos y seguridad

- **Esquema.** Hay una sola migración, aditiva (enum). La vuelta atrás consiste en dejar los valores sin usar. Eliminarlos es destructivo y **REQUIERE AUTORIZACIÓN**, y no se planifica. `imageBrief` e `imagePrompt` van en el JSON, sin migración.
- **Permisos.** No cambian:
  - redactar exige `data:write` (`assertCan`) y una oferta aprobada en venta;
  - publicar sigue con aprobación de riesgo 3 o la regla del dueño único;
  - los agentes no publican, no aprueban, no envían y no gastan.

  Se añade una guarda: solo `actorType === "USER"` puede guardar SOCIAL_PROOF o URGENCY.
- **Auditoría.** Todo en la misma transacción:
  - `sales_page.generate` con `urgencyDisabled`;
  - `sales_page.section.update` sin cambios;
  - la desactivación de urgencia sin redacción audita `sales_page.section.urgency_disabled`;
  - `catalog.auto_import.blocked` con `MODO_DESACTIVADO`.
- **Tenencia.** Las lecturas nuevas de `product.type` filtran por `organizationId`. `readSoleOwnerSetting` filtra por `ctx.organizationId`.
- **REAL/TEST/DEMO.** No se crean datos ni se toca `dataOrigin`. Los scripts manuales en `.local/` solo usan TEST.
- **Exposición.**
  - `imageBrief` e `imagePrompt` no se renderizan en público y `getPublishedPage` los anula (RN-8).
  - La página pública solo pasa escalares al formulario cliente (`p/[orgSlug]/[pageSlug]/page.tsx:72-79`).
  - El editor está autenticado y solo pasa el string del prompt a `CopyButton`.
  - No se usa `dangerouslySetInnerHTML`.
- **Honestidad.** Testimonios: plantilla, `normalize`, `check`, la regla `agentRunId` en `publishProblems` y la guarda de actor. Urgencia: excluida del modelo, desactivada y bloqueada con `agentRunId`.

## Presupuesto de tiempo del flujo (CA-8 y CA-20)

`agentWorstCaseMs = maxAttempts × timeoutMs + 500` (2 intentos). El paso «copy» vale `páginas × peor caso`, con `MAX_FUNNEL_STEPS = 3`, y debe cumplir `≤ 900 000 − 60 000 = 840 000 ms`.

| Agente | Límites v8 | Peor caso | × 3 páginas |
|---|---|---|---|
| copywriter | 8000 tokens, **135 000 ms** | 270 500 ms | **811 500 ms ≤ 840 000** (margen de 28,5 s) |
| page-designer | sin cambios (60 s) | 120 500 ms | 361 500 ms |
| claims-reviewer | sin cambios (60 s) | 120 500 ms | 361 500 ms |

El máximo teórico es `timeoutMs ≤ 139 750` (`3 × (2t + 500) ≤ 840 000`). Se elige 135 000 para dejar margen. No se tocan `SALES_PAGE_FLOW_TIMEOUT_MS`, `RELAY_MARGIN_MS` ni `MAX_FUNNEL_STEPS`. La prueba de `tests/sales-page-flow.test.ts:670` no se modifica. Se añade una prueba explícita de CA-20 en `tests/agents.test.ts`.

## Orden de implementación

Cada paso termina con `npm run typecheck`, y los pasos marcados con (T) también con `npx vitest run` de los archivos afectados.

1. **Enum y huecos tipados.**
   - Migración, `schema.prisma`, `npm run db:*` en el puerto 5433 y `prisma generate`.
   - `labels.ts`.
   - `FIELDS` y `SECTION_HINTS` mínimos del editor.
   - `case` provisional en `Section` (render con `Problem` genérico) y `default: return null`.

   Compila, porque los `Record<SectionType>` quedan completos.
2. **Contenido (T).** `storedContentSchema`, `EMPTY_CONTENT`, constantes y ayudantes de `content.ts`, `publishProblems` con las reglas nuevas, `publicContent` en `getPublishedPage`, `updateSection` (campos de imagen y guarda) y la copia de embudo a otro producto. Pruebas CA-2, CA-12 y CA-24/25.
3. **Ayudantes puros (T).** `image-prompts.ts` y `sensitive-claims.ts` con sus pruebas unitarias.
4. **Plantilla (T).**
   - `variants`, `venta-pas` y `templateSections({ productType })`;
   - callers en `insertSalesPage`, `createFunnel` e `insertFunnelFromTemplate`;
   - `SALES_TEMPLATE_KEYS`.

   Los embudos **todavía no** cambian. Pruebas CA-4, CA-5 y CA-6.
5. **Render público (T).** `Agitation`, `Mechanism`, `SocialProof`, `Urgency`, `JUMP_AFTER` y `ACTION_TYPES`. Prueba CA-9.
6. **Editor.** `ITEMS_LABEL`, sugerencias definitivas y `SuggestedImage`. Comprobación manual de CA-11 y CA-13.
7. **Copywriter v8 (T).** Prompt, esquemas, `mock`, `normalize`, `check` y `limits`. Pruebas CA-14 a CA-17 y CA-20.
8. **Servicio de redacción (T).** `copyTargets`, `generateWithCopywriter` (urgencia, `accent` e imagen), `isPageCopywritten`, `readSalesPageForReview`, `trustPendingNote` en `runCopyStep` y el aviso en la acción de redactar. Pruebas CA-18 y CA-19.
9. **Diseñador v7 y embudos (T).** `TEMPLATE_BY_PRODUCT_TYPE`, `HUMAN_ONLY_SECTIONS` y el prompt. Después, `captacion-venta-gracias` y `producto-fisico-gracias` → `venta-pas`. Se actualizan las expectativas de `tests/agents.test.ts:200-201`, `tests/sales-page-flow.test.ts:418,465` y `tests/jobs.test.ts:323`. Pruebas CA-7, CA-21 y CA-22.
10. **Revisor v3 (T).** Prompt y `findSensitiveClaims` en los avisos deterministas. Prueba CA-23.
11. **Defectos (T).** (b) `readSoleOwnerSetting` y `requestApproval`; (d) `auto-import.ts` y `tests/catalog.test.ts`; (c) la tarjeta; (a) la comprobación de migraciones y el CHANGELOG. Pruebas CA-26 a CA-29.
12. **Cierre.** `docs/CHANGELOG.md` (y, si aplica, `docs/PRODUCT_REQUIREMENTS.md`), `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` y `npm run build` (CA-30).

## Plan de pruebas

| Id | Archivo | Qué comprueba | CA |
|---|---|---|---|
| P-1 | `tests/sales-pages.test.ts` (o el que ya cubre `content.ts`) | `readContent` de un JSON antiguo da `imageBrief` e `imagePrompt` a `null`; un prompt de 1501 caracteres no valida; las etiquetas de los 4 tipos | CA-2, CA-3 |
| P-2 | `tests/templates.test.ts` (o el existente de plantillas) | Orden de los 15 tipos; desactivadas por defecto; marcadores de SOCIAL_PROOF de 160 caracteres como máximo y sin `CLAIM_PATTERNS` (vía `findUnsupportedClaims`); variante física frente a digital (mismos tipos, FAQ con envío, IMAGE con foto real); `variants` con los mismos tipos que `sections` en todas las plantillas; embudos | CA-4 a CA-7 |
| P-3 | `tests/sales-page-view.test.ts` | `renderToStaticMarkup` con una sección de cada tipo nuevo: contiene títulos e items, no contiene un `imagePrompt` ni un `imageBrief` centinela y no contiene `<script` | CA-9 |
| P-4 | `tests/sales-pages.test.ts` | `getPublishedPage` devuelve `imagePrompt === null` en todas las secciones de una página publicada con prompts (cubre CA-10 a nivel de servicio). Además, comprobación manual del código fuente de la página | CA-10 |
| P-5 | `tests/sales-pages.test.ts` | `updateSection` (USER) conserva los campos de imagen; `duplicateSection` los copia; `updateSection` con actor AGENT sobre SOCIAL_PROOF da `ForbiddenError` | CA-12 y regla «testimonio» |
| P-6 | `tests/agents.test.ts` | Copywriter: `promptVersion === 8`, contenido del prompt, `mock` más `check` igual a `[]` con `venta-pas`, cada caso de CA-16 por separado, `normalize` de citas inventadas (CA-17) y límites (CA-20). Diseñador: v7, plantilla por tipo y `check`/`normalize` de SOCIAL_PROOF y URGENCY (CA-21). Revisor: v3, «cura» señalada, marcadores no señalados y «tratamiento de datos» no señalado (CA-23) | CA-14 a CA-17, CA-20, CA-21, CA-23 |
| P-7 | `tests/sales-pages.test.ts` | `publishProblems`: SOCIAL_PROOF activa con marcadores, con `agentRunId`, URGENCY con `agentRunId` y AGITATION o MECHANISM vacías bloquean. SOCIAL_PROOF humana con «Testimonio de Ana: …» **publica**. La misma frase en BENEFITS **bloquea**. SOCIAL_PROOF humana con «garantía» sin registrar **bloquea**. SOCIAL_PROOF con `needsReview` y «testimonio» **bloquea** | CA-24 |
| P-8 | Pruebas actuales de `publishProblems` sin cambios | Mismos problemas para `venta-completa` | CA-25 |
| P-9 | `tests/sales-pages.test.ts` (con `mock`) | `generateWithCopywriter` sobre `venta-pas` con URGENCY activada: queda desactivada con `URGENCY_NOTE` y sin `agentRunId`; la entrada del agente (`deps` espía) no incluye URGENCY e incluye `accent`; los campos de imagen se guardan (vacío → `null`); un SOCIAL_PROOF humano activo no se envía ni se pisa | CA-18, CA-19 |
| P-10 | `tests/sales-page-flow.test.ts` | Flujo con `mock` para DIGITAL y PHYSICAL: plantilla `venta-pas`, 15 secciones en orden y SOCIAL_PROOF y URGENCY desactivadas. La prueba del presupuesto sigue sin cambios | CA-8, CA-22 |
| P-11 | `tests/approvals.test.ts` o la prueba del modo dueño único | Con el modo apagado, sin `FOR UPDATE` (espía de `$queryRaw` o un contador en `tx`) y PENDING. Con el modo activo, la concurrencia del tope sigue dando un APPROVED y un PENDING | CA-27 |
| P-12 | `tests/catalog.test.ts` | Con un miembro y el modo apagado: `mode: "paused"`, aviso, auditoría `MODO_DESACTIVADO` y sin productos ni flujos. Con el modo activo: importa | CA-29 |
| P-13 | Búsqueda en el repositorio (`Grep`) | `sole-owner-card.tsx` sin `role="status"` en la línea estática. El CHANGELOG sin «pendiente de aplicar» | CA-26, CA-28 |
| P-14 | Comandos completos y `npm run build` | Sin `skip` ni pruebas borradas | CA-30 |

## Riesgos

| Riesgo | Mitigación | Cómo probarlo |
|---|---|---|
| El modelo inventa testimonios | `normalize` sustituye SOCIAL_PROOF por marcadores; `check`; `publishProblems` bloquea con `agentRunId`; guarda de actor en `updateSection` | P-6 (CA-17), P-7 y P-5 |
| La exención «testimonio» abre un hueco | Acotada a la etiqueta `testimonio`, a los textos de SOCIAL_PROOF y a `isHumanAuthored`. Todos los caminos de escritura están revisados (tabla de la regla) | P-7: la misma frase en otra sección o con `needsReview` bloquea |
| Urgencia inventada | URGENCY nunca llega al modelo y se desactiva. El diseñador no la activa. No hay cuenta atrás en el render | P-9 y P-6 (CA-21) |
| Timeout del proveedor real con 8000 tokens | Prompts de unas 90 palabras, brief breve y solo secciones activas (SOCIAL_PROOF y URGENCY suelen ir apagadas). 135 s con 2 intentos. Si falla, el paso se reintenta | P-10 (presupuesto). Prueba manual con un proveedor real midiendo la duración en `/agentes/ejecuciones/[id]` |
| Más coste por ejecución (8000 tokens de salida) | `maxOutputTokensWithin` sigue recortando por el tope de la ejecución. Si queda por debajo de `minOutputTokens` (1200), la ejecución falla con un motivo claro | Prueba del runner existente con un tope bajo. Revisar el coste en ejecuciones reales (sin inventar tarifas) |
| Falsos positivos de salud y finanzas («tratamiento de datos», «procura», «segura») | Límites de letra Unicode y exclusión de «tratamiento de datos». Solo avisan o reintentan; no bloquean la publicación | P-6 con frases negativas |
| Fuga de `imagePrompt` en la página pública | No se renderiza, `publicContent` en el servicio y solo escalares a componentes cliente | P-3, P-4 y búsqueda manual en el HTML y la carga útil RSC |
| Enum: uso del valor en la misma transacción | La migración solo tiene `ADD VALUE`, sin datos | `prisma migrate deploy` limpio en la base de pruebas (se recrea en cada `vitest`) |
| Código anterior con filas de tipos nuevos (vuelta atrás) | `default: return null` en `Section` y `Partial` donde aplique | Revisión en el paso 1 |
| Pruebas antiguas que cambian por diseño | Se actualizan las expectativas (no se borran) y se justifica en `04-implementacion.md` | P-10, `jobs.test.ts:323` y `catalog.test.ts` |
| El `normalize` del copywriter oculta errores de forma del prompt (cierre añadido) | Solo añade el cierre y la proporción. URL, comillas y SOCIAL_PROOF siguen rechazados por `check`. `check` también se prueba directamente sobre salidas sin normalizar | P-6 (CA-16) |
| Defecto (b): carrera entre la lectura sin bloqueo y la activación | Fallo cerrado: la solicitud queda PENDING. La desactivación se detecta al releer con bloqueo | P-11 |
| Defecto (d): las organizaciones con `soleOwnerMode = false` dejan de importar solas | Es el comportamiento pedido (H-4). El aviso queda en el resultado de la tarea | P-12 |
