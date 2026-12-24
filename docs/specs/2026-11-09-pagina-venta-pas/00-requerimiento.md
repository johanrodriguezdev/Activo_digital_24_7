# Requerimiento: página de venta PAS en la app

## Contexto

El usuario creó la skill de Claude Code `.claude/skills/embudo-de-ventas`. Construye embudos con el ángulo PAS: Problema → Agitación → Solución con mecanismo único. Para cada sección da un texto final y un prompt de imagen en inglés, y no inventa pruebas ni urgencia.

Quiere que la app genere lo mismo al usar «Crear embudo con IA» (`src/server/modules/sales-page-flow`) con los datos del producto. El método de referencia está en:

- `.claude/skills/embudo-de-ventas/SKILL.md`
- `references/variantes-producto.md`
- `references/prompts-imagen.md`

El alcance decidido por el usuario es «PAS completo», con migración solo aditiva. Esta fase cubre **solo la página de venta**. Hooks, secuencia, order bump y upsell van en fases posteriores.

## Alcance

1. **Cuatro tipos de sección nuevos** en el enum `SectionType`, con migración solo aditiva (`ALTER TYPE … ADD VALUE`):
   - `AGITATION`: agitación;
   - `MECHANISM`: mecanismo único;
   - `SOCIAL_PROOF`: prueba social;
   - `URGENCY`: urgencia o escasez.

   Cada uno lleva su esquema Zod, su render público, su editor, sus etiquetas en español y sus estilos coherentes con el resto.
2. **Plantilla de página «Venta PAS»** (`venta-pas`) con las 12 secciones, en este orden:
   1. hero (HERO);
   2. problema (VALUE_PROPOSITION);
   3. agitación;
   4. mecanismo único;
   5. presentación del producto (FEATURES o IMAGE);
   6. beneficios;
   7. prueba social;
   8. oferta con stack y bonos (PRICING y BONUSES);
   9. garantía;
   10. urgencia;
   11. preguntas frecuentes;
   12. CTA final.

   Hay una variante para producto digital y otra para físico, según `references/variantes-producto.md`. Las plantillas de embudo de venta de producto digital y físico pasan a usar `venta-pas` como página de venta por defecto. Las plantillas antiguas se conservan.
3. **Copywriter v8** (`agents/definitions/offers.ts`): integra el método PAS de la skill.
   - Antes de las secciones, un brief: avatar concreto, problema, agitación empática, mecanismo con nombre y por qué funciona cuando otras cosas fallan, y gran promesa.
   - Reglas de copy de la skill: español neutro latinoamericano, CTA con verbo más resultado y beneficio antes que característica.
   - Se mantienen todas sus reglas de honestidad actuales:
     - **Prueba social:** sin testimonios reales registrados, la sección queda con marcadores entre corchetes (no publicable, regla que ya existe) y una explicación de cómo conseguirlos. Nunca se inventan.
     - **Urgencia:** solo si la oferta registra una condición real (fecha de cierre, cupos, stock o bono limitado). Si no, la sección se desactiva con la nota «Activa esta sección solo si tienes una urgencia real».
     - **Salud y dinero:** en salud, nada de cura ni tratamiento; en finanzas, nada de promesas de ingresos.
   - `check` y `normalize` se actualizan para los tipos nuevos.
   - El revisor de afirmaciones (`claims-review`) también los cubre.
4. **Prompts de imagen por sección.** El contenido de cada sección (`storedContentSchema`, en JSON, sin migración) gana dos campos:
   - `imageBrief`: qué imagen usar y por qué, en español;
   - `imagePrompt`: el prompt en inglés para Midjourney, Ideogram o DALL·E, siguiendo `references/prompts-imagen.md`, con estilo, iluminación, encuadre y colores de marca si el producto los tiene, terminado en «no text, no letters, no logos, no watermark» y con la proporción adecuada.

   Prueba social no lleva prompt de personas: recomienda fotos reales. Los generan el copywriter o el diseñador de páginas, en el paso que encaje mejor según la arquitectura. El editor muestra ambos campos con un botón «Copiar prompt». No se muestran en la página pública.
5. **El diseñador de páginas** (`page-design.ts`) puede elegir `venta-pas` y la recomienda por defecto para venta.
6. **Corrección de los defectos bajos de la fase anterior** (`docs/specs/2026-11-08-modo-dueno-unico/05-qa.md`):
   - (a) CHANGELOG: la migración ya está aplicada.
   - (b) El bloqueo `FOR UPDATE` de la organización solo cuando el modo dueño único aplica.
   - (c) `role="status"` correcto en la línea de estado de la tarjeta.
   - (d) La importación automática de Descubrir respeta `soleOwnerMode` apagado: no importa solo y deja un aviso.
7. **Pruebas:**
   - esquemas y render de los tipos nuevos;
   - plantilla de 12 secciones;
   - copywriter mock y check: sin testimonios inventados, urgencia desactivada sin dato real y prompts sin texto;
   - campos de imagen;
   - corrección de los defectos.

## Fuera de alcance

Generar imágenes reales con un proveedor de IA, anuncios, secuencias, order bump y upsell (fases 3 y 4).

## Restricciones

La migración debe ser solo aditiva. No se lee `.env`. Textos en español.
