# Implementación: página de venta PAS en la app

Fecha: 2026-11-09 · Paso 4 (implementación) · Entradas: [`01-especificacion.md`](./01-especificacion.md) (CA-1 a CA-31), [`02-arquitectura.md`](./02-arquitectura.md) (12 pasos) y [`03-diseno-ux.md`](./03-diseno-ux.md). Incluye la corrección de los 4 defectos de [`../2026-11-08-modo-dueno-unico/05-qa.md`](../2026-11-08-modo-dueno-unico/05-qa.md).

No se leyó `.env`, no se ejecutó `npm run build`, no se reinició el servidor y no se hizo ningún commit.

## Migración

- Antes de tocar el schema: `npx prisma migrate status` → 6 migraciones, «Database schema is up to date!». `prisma migrate diff --from-config-datasource --to-schema` → «This is an empty migration» (sin drift).
- `prisma/migrations/20261109120000_section_types_pas/migration.sql` se generó con `prisma migrate diff` y contiene **solo** los 4 `ALTER TYPE "SectionType" ADD VALUE` (AGITATION, MECHANISM, SOCIAL_PROOF y URGENCY) y el comentario estándar de Prisma. No contiene `DROP`, `RENAME`, `ALTER COLUMN` ni `UPDATE`. No la apliqué yo.
- El coordinador la aplicó después. Comprobación final: `prisma migrate status` → 7 migraciones, «Database schema is up to date!», y el diff contra la BD de desarrollo está vacío.
- Ejecuté `prisma generate`, que solo regenera el cliente.

## Archivos

| Archivo | Cambio |
|---|---|
| `prisma/schema.prisma` | 4 valores al final de `enum SectionType` |
| `prisma/migrations/20261109120000_section_types_pas/migration.sql` | Nuevo (ver arriba) |
| `src/lib/labels.ts` | «Agitación», «Mecanismo único», «Prueba social» y «Urgencia» |
| `src/server/modules/sales-pages/content.ts` | `imageBrief` (500) e `imagePrompt` (1500), nullable y por defecto null, también en `EMPTY_CONTENT`. `COPY_SECTION_TYPES` con los 4 tipos. Nuevos `isPlaceholderOnly`, `HUMAN_ONLY_SECTION_TYPES`, `isHumanAuthored`, `SOCIAL_PROOF_PLACEHOLDER`, `URGENCY_NOTE`, `publicContent` y `trustPendingNote`. `publishProblems`: bloqueo de SOCIAL_PROOF y URGENCY con `agentRunId`, y exención acotada de «testimonio» solo en una SOCIAL_PROOF escrita por una persona |
| `src/server/modules/sales-pages/image-prompts.ts` | **Nuevo**, puro: cierre sin texto, proporción por tipo, `imagePromptProblems`, `withImageClosing`, `paletteClause`, escenas del simulado y briefs estáticos |
| `src/server/modules/agents/sensitive-claims.ts` | **Nuevo**: patrones de salud y finanzas y `findSensitiveClaims`. No toca `CLAIM_PATTERNS` |
| `src/server/modules/sales-pages/templates.ts` | `PageTemplate.variants`, plantilla `venta-pas` (15 filas, variante física), `templateVariant`, `templateSections({ productType })`, `SALES_TEMPLATE_KEYS` con `venta-pas`, embudos `captacion-venta-gracias` y `producto-fisico-gracias` → `venta-pas` |
| `src/server/modules/sales-pages/service.ts` | `insertSalesPage` lee `product.type` (filtrado por organización). `updateSection`: guarda de actor humano para SOCIAL_PROOF y URGENCY, y conserva la imagen sugerida. `isHumanTrustSection`, `copyTargets`, `urgencyToDisable` y `disableUrgency`. `generateWithCopywriter`: excluye URGENCY, pasa `accent`, guarda `imageBrief`/`imagePrompt` (vacío → null), desactiva la urgencia en la misma tx, audita `urgencyDisabled` y devuelve `{ ...result, urgencyDisabled }`. `isPageCopywritten` y `readSalesPageForReview` adaptados. `getPublishedPage` usa `publicContent` |
| `src/server/modules/funnels/service.ts` | `createFunnel` e `insertFunnelFromTemplate` pasan el tipo de producto. La copia a otro producto anula la imagen sugerida |
| `src/server/modules/sales-page-flow/service.ts` | El paso «copy» añade `trustPendingNote` («La prueba social y la urgencia quedan pendientes…») |
| `src/server/modules/agents/definitions/offers.ts` | Copywriter v8: prompt PAS, `copyBriefSchema` (`brief` antes de `sections`), `imageBrief`/`imagePrompt`, entrada `accent`, `LIST_SECTIONS`, `mock`, `normalize`, `check` y límites (8000 tokens, 135 s, 2 intentos) |
| `src/server/modules/agents/definitions/page-design.ts` | v7: `venta-pas` para DIGITAL y PHYSICAL, y `HUMAN_ONLY_SECTIONS` en el prompt, `mock`, `normalize` y `check` |
| `src/server/modules/agents/definitions/claims-review.ts` | v3: bloque «Secciones del método PAS» y avisos deterministas de salud y finanzas |
| `src/components/sales-page-view.tsx` | `Agitation`, `Mechanism`, `SocialProof` y `Urgency`. `JUMP_AFTER` y `ACTION_TYPES` revisados. No lee la imagen sugerida |
| `src/components/copy-button.tsx` | C-6: `copiedMessage`, `className` y región `role="status"` separada. Compatible con `prospectos/[id]/agent-panel.tsx` |
| `src/app/(app)/paginas/[id]/suggested-image.tsx` | **Nuevo**: bloque «Imagen sugerida» (C-7) |
| `src/app/(app)/paginas/[id]/page.tsx` | `FIELDS`, `SECTION_HINTS`, `ITEMS_FIELD` (etiqueta y ayuda), insignia «Solo datos reales», aviso fijo sin `role`, `SuggestedImage`, enlace «Redactado por IA (brief y detalles)» y textos de «Redactar con IA» |
| `src/app/(app)/paginas/actions.ts` | El mensaje de «Redactar secciones» añade el aviso de urgencia desactivada |
| `src/app/(app)/paginas/nueva/page.tsx` | `venta-pas` seleccionada por defecto, insignia «Recomendada», línea «Desactivadas: …» y nota en la descripción |
| `src/app/(app)/agentes/ejecuciones/[id]/page.tsx` | Tarjeta «Brief PAS» (C-9) si la salida del copywriter valida con `copyBriefSchema` |
| `src/server/modules/approvals/requests.ts` | Defecto (b): `readSoleOwnerSetting` sin bloqueo y `FOR UPDATE` solo con el modo activo. Contrato documentado |
| `src/server/modules/organizations/sole-owner.ts` | `readSoleOwnerSetting(ctx, client)` y `soleOwnerDisabledNotice()` |
| `src/server/modules/catalog/auto-import.ts` | Defecto (d): pausa con `MODO_DESACTIVADO` al empezar y dentro de cada importación. `blocked(reason, memberCount, notice)` |
| `src/app/(app)/admin/sole-owner-card.tsx` | Defecto (c): sin `role="status"` en la línea estática |
| `docs/CHANGELOG.md` | Defecto (a) y entradas «Añadido» y «Corregido» del 2026-11-09 |
| `tests/sales-page-pas.test.ts` | **Nuevo**: 22 pruebas (ver la cobertura) |
| `tests/agents.test.ts`, `tests/jobs.test.ts`, `tests/sales-page-flow.test.ts`, `tests/ai.test.ts` | Expectativas que cambian por diseño (ver abajo) |

### Pruebas antiguas actualizadas (por diseño, sin borrar ni relajar)

- `agents.test.ts`, «el mock elige la plantilla…»: PHYSICAL y DIGITAL → `venta-pas` (CA-21).
- `agents.test.ts`, «normalize ajusta una salida…»:
  - comparaba con `mockDesign(input)`, que ahora es `venta-pas`. Ahora compara con `templateSectionTypes("producto-fisico")`, la plantilla que eligió el modelo, y añade `expect(fixed.template).toBe("producto-fisico")`;
  - el caso de una plantilla no permitida usa por defecto `venta-pas`.
- `jobs.test.ts:323`: el mensaje del paso «design» contiene `venta-pas` (S-5).
- `sales-page-flow.test.ts:418` y `:465`: el diseño de la página de venta de `captacion-venta-gracias` se pide con `["venta-pas"]`.
- `sales-page-flow.test.ts`, Descubrir con el modo apagado: la prueba fijaba el comportamiento antiguo (importaba y los flujos fallaban). Ahora comprueba CA-29: `mode: "paused"`, el aviso, ningún producto ni flujo y la auditoría `MODO_DESACTIVADO`. Además comprueba que con el modo activo importa los 2 como antes.
- `ai.test.ts:230`: la llamada a `normalize` pasa `brief`, que ahora es obligatorio en la salida (cambio de tipo, no de aserción).

La prueba del presupuesto («cada paso cabe») no se tocó. `git diff` no muestra ningún cambio en `SALES_PAGE_FLOW_TIMEOUT_MS`, `RELAY_MARGIN_MS`, `MAX_FUNNEL_STEPS` ni en `budget.ts`.

## Desviaciones y decisiones

1. **Urgencia escrita por una persona.** RN-3 dice que `generateWithCopywriter` desactiva cualquier URGENCY activa. Si se aplica literalmente, al pulsar «Redactar» se borraría el texto real de una urgencia que escribió una persona, que es el único camino legítimo. Por eso solo se desactiva (con la nota) la urgencia activa que **no** es «texto humano real» (`agentRunId = null`, no simulada, sin `needsReview`, con texto y sin corchetes). La de la plantilla, activada a mano y con marcadores, se desactiva, como pide CA-18. La urgencia humana real no se envía al modelo ni se toca. Con el mismo criterio, la prueba social humana real no se envía, no se pisa y no se revisa.
2. **Corchetes en el `check` del copywriter.** Se rechaza cualquier `[` o `]` fuera de SOCIAL_PROOF y URGENCY, no solo `hasPlaceholder` (de 2 a 160 caracteres), para que también falle un «[x]» corto (CA-16).
3. **Briefs estáticos en la plantilla.** Además de SOCIAL_PROOF, URGENCY y FAQ, HERO e IMAGE llevan brief en las dos variantes (en la física recomiendan una foto real).
4. **Mecanismo.** Se usa `columns()` en lugar de `@xl:grid-cols-2`/`@3xl:grid-cols-3`, como indica el diseño (C-2).
5. **Urgencia: borde de acento.** `theme.card` incluye un color de borde. Para que gane el acento se usa `border-[var(--accent)]!` después de `theme.card`.
6. **Contraste en «Imagen sugerida».** Las notas usan `text-slate-600` en lugar de `slate-500`, que el diseño dejaba al límite de 4,5:1.
7. **`isPageCopywritten`** usa `copyTargets` con la oferta real de la página: las secciones de oferta sin oferta aprobada ya no cuentan como pendientes.
8. **Reglas de imagen.** `imagePromptProblems` comprueba que haya cierre y una proporción `--ar N:M`, pero no que sea la recomendada por tipo. `normalize` y el simulado sí ponen la recomendada.
9. **Capturas.** `.local/capturas/capturar.mjs` no existe y las rutas del editor exigen sesión, así que **no hice comprobación visual**. Queda pendiente para QA.

## Cobertura de los criterios

| CA | Cómo se cubre | Estado |
|---|---|---|
| CA-1 | `migration.sql` con 4 `ADD VALUE` y nada más; enum al final en `schema.prisma` | Cumple (revisión del archivo) |
| CA-2 | Prueba «el contenido antiguo valida…» (null, 1501 caracteres no valida) | Prueba |
| CA-3 | Prueba de etiquetas; `npm run typecheck` en verde (`FIELDS` completo) | Prueba + typecheck |
| CA-4 | Prueba «es de venta, con los 15 tipos…» | Prueba |
| CA-5 | Prueba de marcadores (≤ 160, sin `CLAIM_PATTERNS`) y de la nota de urgencia | Prueba |
| CA-6 | Prueba de variantes (mismos tipos, envío en FAQ, foto real en IMAGE y HERO; SERVICE = digital) | Prueba |
| CA-7 | Prueba de embudos y de las plantillas antiguas con sus secciones exactas | Prueba |
| CA-8 | Prueba de presupuesto existente sin modificar, en verde (copywriter: 3 × 270 500 = 811 500 ms ≤ 840 000) | Prueba |
| CA-9 | Prueba de render con centinelas en `imageBrief`/`imagePrompt` y `<script>` | Prueba |
| CA-10 | Prueba de servicio: página publicada con centinelas → `getPublishedPage` sin ellos (`JSON.stringify` sin «CENTINELA»). La comprobación del HTML y la carga RSC en el navegador queda para QA | Prueba (servicio) |
| CA-11 | `SuggestedImage`: `CopyButton text={prompt}`; devuelve null sin brief ni prompt | Código; **visual pendiente** |
| CA-12 | Prueba: `updateSection` (USER) conserva y `duplicateSection` copia | Prueba |
| CA-13 | Prueba de `optionsOf`; `FIELDS`, `SECTION_HINTS` e `ITEMS_FIELD` en el editor | Prueba + código; visual pendiente |
| CA-14 | Prueba de `promptVersion` 8 y del contenido del prompt | Prueba |
| CA-15 | Prueba del simulado (DIGITAL y PHYSICAL): brief, secciones, SOCIAL_PROOF con marcadores, cierre `--ar`, `check` igual a `[]` | Prueba |
| CA-16 | Prueba con los 7 casos más URGENCY y falsos positivos | Prueba |
| CA-17 | Prueba de `normalize` con citas inventadas | Prueba |
| CA-18 | Prueba de servicio: URGENCY desactivada, `URGENCY_NOTE`, sin `agentRunId`; la entrada no incluye URGENCY | Prueba |
| CA-19 | Misma prueba: `accent` en la entrada; prompt y brief guardados; FAQ con `imagePrompt: null` | Prueba |
| CA-20 | Prueba de límites (`2 × 135 000 + 500 = 270 500 ≤ 280 000`; 8000 ≥ 7000) | Prueba |
| CA-21 | Prueba del diseñador v7 (plantillas por tipo, `check` y `normalize`) | Prueba |
| CA-22 | Dos pruebas de flujo completo (DIGITAL y PHYSICAL): 15 secciones en orden, SOCIAL_PROOF y URGENCY desactivadas y nota en el paso «copy» | Prueba |
| CA-23 | Prueba del revisor v3: «cura» señalada; marcadores y «tratamiento de tus datos» sin señalar | Prueba |
| CA-24 | Prueba pura de `publishProblems` con todos los casos de bloqueo y exención | Prueba |
| CA-25 | Pruebas de `publishProblems` existentes sin cambios, en verde | Prueba |
| CA-26 | `grep -c "pendiente de aplicar" docs/CHANGELOG.md` → 0, tras comprobar con `migrate status` | Comprobado |
| CA-27 | Prueba con un proxy que cuenta `$queryRaw`: modo apagado → 0 y PENDING; modo activo → 1 y APPROVED. La prueba de concurrencia de `sole-owner-mode.test.ts` sigue en verde | Prueba |
| CA-28 | Prueba que lee `sole-owner-card.tsx` y no encuentra `role="status"` | Prueba |
| CA-29 | Prueba de Descubrir actualizada (pausa, aviso, auditoría y modo activo importa) | Prueba |
| CA-30 | typecheck, eslint y vitest en verde. **`npm run build` no ejecutado** (prohibido en este paso) | Parcial: falta el build |
| CA-31 | Textos de interfaz, prompts y errores en español; solo `imagePrompt` y las escenas del simulado en inglés | Revisión del código |

## Comprobaciones (salida real, 2026-11-09)

```
$ npm run typecheck
✓ Types generated successfully        (tsc --noEmit sin errores)
$ npx eslint src tests scripts prisma
(sin salida, código 0)
$ npx vitest run
 Test Files  42 passed (42)
      Tests  432 passed (432)
   Duration  58.90s
```

Antes de este cambio había 41 archivos y 410 pruebas. Se añaden `tests/sales-page-pas.test.ts` (22 pruebas) y las actualizaciones descritas. `grep -rnE "\.(skip|todo|only)\(" tests/` no devuelve nada.

## Qué debe revisar QA con más cuidado

1. **Visual** (no se pudo hacer aquí):
   - `/paginas/<id venta-pas>`: insignia «Solo datos reales», aviso amarillo, «Imagen sugerida» con «Copiar prompt» y su anuncio en el lector de pantalla;
   - la vista previa con las 4 secciones activas, en los temas `claro` y `oscuro`, a 390, 768 y 1440 px. En particular, el borde de acento de URGENCY con `border-[var(--accent)]!`;
   - `/paginas/nueva`: «Venta PAS» primera, seleccionada y con «Desactivadas: …»;
   - la tarjeta «Brief PAS» en `/agentes/ejecuciones/[id]`.
2. **CA-10 en el navegador:** buscar un `imagePrompt` en el HTML y en la carga RSC de `/p/<org>/<slug>`.
3. **Exención «testimonio»** en `publishProblems` y la guarda de actor de `updateSection`: confirmar que ningún camino de agente deja texto en SOCIAL_PROOF sin `agentRunId`.
4. **Desviación 1** (urgencia humana real no se desactiva): validar que es el comportamiento deseado.
5. **Presupuesto con un proveedor real:** 8000 tokens de salida en 135 s por intento. Medir la duración en una ejecución real del copywriter.
6. **`npm run build`**, pendiente de que lo ejecute el coordinador.
