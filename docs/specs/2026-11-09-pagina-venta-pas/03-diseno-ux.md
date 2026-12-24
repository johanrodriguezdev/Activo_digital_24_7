# Diseño UX: página de venta PAS

Fecha: 2026-11-09 · Paso 3 (diseño UX/UI) · Entradas: [`01-especificacion.md`](./01-especificacion.md) y [`02-arquitectura.md`](./02-arquitectura.md).

Alcance de este documento: render público de AGITATION, MECHANISM, SOCIAL_PROOF y URGENCY; editor de páginas (`/paginas/[id]`): etiquetas, bloque «Imagen sugerida», aviso «solo con datos reales» y acceso al brief PAS; plantilla «Venta PAS» en `/paginas/nueva`.

## Capturas

No se hicieron capturas. `.local/capturas/capturar.mjs` no existe (S-9) y el proyecto no tiene Playwright ni Puppeteer instalados. Este paso no modifica código ni instala dependencias. El servidor de desarrollo responde en `:3000`, pero las rutas del editor exigen sesión.

El diagnóstico se basa en la lectura de `src/components/sales-page-view.tsx`, `src/app/(app)/paginas/[id]/page.tsx`, `src/app/(app)/paginas/nueva/page.tsx`, `src/components/copy-button.tsx`, `src/components/ui.tsx`, `src/components/form.tsx`, `src/app/globals.css` y `src/server/modules/sales-pages/design.ts`. En el paso 5 (QA) hay que tomar capturas reales a 390, 768 y 1440 px de `/paginas/<id venta-pas>`, `/vista-previa/paginas/<id>` y `/paginas/nueva`.

## Diagnóstico (del código actual)

| # | Dónde | Problema | Consecuencia para esta iteración |
|---|---|---|---|
| D-1 | `sales-page-view.tsx` `Section` `default` | Los tipos sin `case` caen en una lista genérica con checks. Si AGITATION usara ese camino, mostraría ✓ verdes junto a frases de dolor, que es lo contrario del mensaje | Cada tipo nuevo tiene su componente |
| D-2 | `Problem` (VALUE_PROPOSITION) | Usa `bg-rose-500/12 text-rose-500` con una X: es el único color fuera del acento en la página. Si AGITATION repite el rojo justo debajo, quedan dos franjas «de alarma» seguidas, lo que choca con la regla de empatía (RN-4) | AGITATION usa el acento suave, no el rojo |
| D-3 | `Problem` | La lista va a la izquierda y el titular a la derecha. Si AGITATION copiara la misma composición, PROBLEMA→AGITACIÓN se verían como un bloque duplicado | AGITATION invierte el orden: titular a la izquierda y tarjeta a la derecha |
| D-4 | `paginas/[id]` `SectionEditor` | Con 15 secciones, la lista solo distingue por número, etiqueta y título. No hay ninguna señal de qué secciones dependen de datos reales | Nueva insignia «Solo datos reales» en la fila |
| D-5 | `copy-button.tsx` | `aria-live="polite"` está en el propio `<button>`: el anuncio depende del lector y el nombre accesible cambia mientras el foco sigue en él. El estado «Copiado» se distingue solo por el texto y el icono (correcto), pero no hay región de estado separada | Ajuste mínimo y compatible de `CopyButton` (ver C-6) |
| D-6 | `ui.tsx` `Notice` | Siempre lleva `role="status"` (o `alert`). Es el mismo patrón que el defecto (c) de la fase anterior: texto estático anunciado como estado | El aviso fijo «Solo con datos reales» no usa `Notice`, sino un bloque con las mismas clases y sin `role` |
| D-7 | `/paginas/nueva` | `meta` lista solo las secciones activas. En `venta-pas`, las 6 secciones desactivadas (incluidas prueba social y urgencia) quedarían invisibles al elegir | `meta` muestra también «Desactivadas: …» |
| D-8 | Ejecución del agente (`/agentes/ejecuciones/[id]`) | La salida se muestra como JSON crudo en `<pre>`. El brief PAS sería legible solo para técnicos | Tarjeta opcional «Brief PAS» (C-9), sin pantalla nueva |

## Principios de esta iteración

1. **Un solo color de acento en la página pública.** Las secciones nuevas usan solo `var(--accent)`, `ACCENT_SOFT` y `theme.*`. Nada de rojo, ámbar ni verde «de urgencia». Así funcionan los 5 temas, incluido `oscuro`.
2. **Honestidad visible.** No hay estrellas, contadores, cuentas atrás, avatares generados ni «+1000 clientes». Lo que depende de datos reales se marca en el editor con texto, no solo con color.
3. **Ritmo PAS.** Problema → Agitación → Mecanismo se leen como una progresión: tarjeta a la izquierda, tarjeta a la derecha y después una cuadrícula numerada. Ninguna franja repite la composición de la anterior.
4. **Material de trabajo separado del contenido.** `imageBrief` e `imagePrompt` solo existen en el editor, en un bloque gris neutro y de solo lectura, claramente distinto de los campos editables.
5. **Móvil primero.** Una columna hasta `@3xl`, CTAs al 100 % de ancho y objetivos táctiles de 40 px como mínimo.

## Tokens

No hay tokens nuevos (lo confirma la arquitectura). Estos son los que se usan.

**Página pública** (constantes de `sales-page-view.tsx` y `design.ts`):

| Token | Clase o constante |
|---|---|
| Acento | `bg-[var(--accent)]`, `text-[var(--accent)]`, `border-[var(--accent)]`, `text-[var(--accent-fg)]` |
| Acento suave (fondo de iconos y números) | `ACCENT_SOFT` = `bg-[color-mix(in_oklab,var(--accent)_14%,transparent)]` |
| Tarjeta | `rounded-2xl border p-6 @xl:p-8 ${CARD_SHADOW} ${theme.card}` |
| Antetítulo | `EYEBROW` = `text-xs font-bold tracking-[0.14em] uppercase text-[var(--accent)]` |
| Titular de sección | `Heading` → `text-balance text-3xl font-extrabold tracking-tight @xl:text-4xl ${theme.heading}` |
| Texto | `Paragraphs` con `text-lg leading-relaxed ${theme.muted}` |
| Elemento de lista | `LeadText` (negrita automática en «Título: descripción») |
| Icono en pastilla | `inline-flex size-6 shrink-0 items-center justify-center rounded-full` (listas) y `size-11 rounded-xl` (tarjetas) |
| Espaciado vertical | La franja ya aplica `py-12 @3xl/pagina:py-20`. Dentro, `gap-8` entre bloques y `gap-3`/`gap-4` en listas |

**Editor** (Tailwind con `brand` y `slate` de la app):

| Token | Clase |
|---|---|
| Superficie de trabajo (solo lectura) | `rounded-lg border border-slate-200 bg-slate-50/70` |
| Monoespaciado | `font-mono text-xs/5 text-slate-800` |
| Título de bloque | `text-sm font-semibold text-slate-900` |
| Texto secundario | `text-xs/5 text-slate-500` |
| Aviso | Clases de `Notice` amarillo: `border-amber-200 bg-amber-50/70 text-amber-900`, cuerpo `text-amber-800` e icono `text-amber-600` |
| Foco | `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500` |

## Especificación por componente

### C-1. `Agitation` (público)

**Anatomía** (con items):

```
@3xl: [ Heading (izq., sin centrar) + Paragraphs + CtaButton ] [ Tarjeta con lista ]
móvil: Heading → Paragraphs → Tarjeta → CtaButton
```

```tsx
<div className="grid items-center gap-10 @3xl:grid-cols-2 @3xl:gap-14">
  <div className="flex flex-col gap-5">
    <Heading title={content.title} theme={theme} center={false} />
    <Paragraphs text={content.body} className={`text-lg leading-relaxed ${theme.muted}`} />
    <div className="hidden @3xl:block">{cta}</div>
  </div>
  <ul className={`flex flex-col gap-3 rounded-2xl border p-6 @xl:p-8 ${CARD_SHADOW} ${theme.card}`}>
    {content.items.map((item, i) => (
      <li key={i} className="flex gap-3">
        <span aria-hidden className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[var(--accent)] ${ACCENT_SOFT}`}>
          <CircleAlert className="size-3.5" strokeWidth={2.5} />
        </span>
        <span className={theme.muted}><LeadText text={item} /></span>
      </li>
    ))}
  </ul>
  <div className="@3xl:hidden">{cta}</div>
</div>
```

- El titular va a la **izquierda**, al revés que en `Problem` (D-3). En móvil, el texto va antes que la tarjeta: primero se nombra el costo y después se enumera.
- El CTA es opcional (no está en `FIELDS`, así que normalmente no se muestra). Se mantiene por coherencia con `Problem`. Si se simplifica, basta con `{cta}` al final.
- **Sin items:** la misma composición centrada que `Problem` sin items (`mx-auto flex max-w-2xl flex-col items-center gap-6 text-center`).
- **Vacío** (sin title, body ni items): no llega a publicarse («activa pero vacía»). En la vista previa no renderiza nada.

### C-2. `Mechanism` (público)

```
        CÓMO FUNCIONA             ← EYEBROW
   [Nombre del mecanismo]         ← Heading (title)
   Por qué funciona… (body)       ← max-w-2xl, centrado
 ┌───────────┐ ┌───────────┐ ┌───────────┐
 │ (1)       │ │ (2)       │ │ (3)       │   ← @xl 2 col. / @4xl 3 col. (columns())
 │ Pilar…    │ │ Pilar…    │ │ Pilar…    │
 └───────────┘ └───────────┘ └───────────┘
```

```tsx
<div className="flex flex-col items-center gap-8">
  <Heading title={content.title} theme={theme} eyebrow="Cómo funciona" />
  <Paragraphs text={content.body} className={`max-w-2xl text-center text-lg leading-relaxed ${theme.muted}`} />
  {content.items.length ? (
    <ol className={`grid w-full gap-4 ${columns(content.items.length)}`}>
      {content.items.map((item, i) => (
        <li key={i} className={`flex flex-col gap-3 rounded-2xl border p-5 @xl:p-6 ${CARD_SHADOW} ${theme.card}`}>
          <span aria-hidden className={`inline-flex size-11 items-center justify-center rounded-xl text-lg font-extrabold tabular-nums text-[var(--accent)] ${ACCENT_SOFT}`}>{i + 1}</span>
          <span className={theme.muted}><LeadText text={item} /></span>
        </li>
      ))}
    </ol>
  ) : null}
  {cta}
</div>
```

- Se usa `columns()` (ya existe): con 2 o 4 pilares no quedan filas cojas. Esto **sustituye** al `@xl:grid-cols-2`/`@3xl:grid-cols-3` de la arquitectura, que deja un hueco con 4 pilares.
- `<ol>` da la numeración semántica, y el número visual es `aria-hidden`.
- Se distingue de STEPS (círculos rellenos y línea de conexión) en que los números van en `ACCENT_SOFT` dentro de tarjetas: son pilares, no una secuencia temporal.
- Con `LeadText`, «Pilar: explicación» pone el pilar en negrita sin campos extra.

### C-3. `SocialProof` (público)

```
   [Titular escrito por una persona]
   body opcional
 ┌──────────────────────┐ ┌──────────────────────┐
 │ ❝                    │ │ ❝                    │   ← @xl 2 col. / @4xl 3 col.
 │ Cita textual…        │ │ Cita textual…        │
 │ — Nombre             │ │ — Nombre             │
 └──────────────────────┘ └──────────────────────┘
```

```tsx
<div className="flex flex-col items-center gap-8">
  {heading}
  <Paragraphs text={content.body} className={`max-w-2xl text-center ${theme.muted}`} />
  <ul className={`grid w-full gap-4 ${columns(quotes.length)}`}>
    {quotes.map((q, i) => (
      <li key={i}>
        <figure className={`flex h-full flex-col gap-4 rounded-2xl border p-6 ${CARD_SHADOW} ${theme.card}`}>
          <Quote aria-hidden className="size-6 text-[var(--accent)]" />
          <blockquote className={`flex-1 whitespace-pre-line text-lg leading-relaxed ${theme.heading}`}>{q.question}</blockquote>
          {q.answer ? <figcaption className={`text-sm font-semibold ${theme.muted}`}>— {q.answer}</figcaption> : null}
        </figure>
      </li>
    ))}
  </ul>
</div>
```

- `quotes = parseFaq(content.items)` (Cita | Autor). Sin `|`, no hay `figcaption`. **No** se inventa «Cliente».
- **Prohibido:** estrellas, puntuaciones, contadores, logos de «visto en», fotos o avatares. No hay campo de imagen en `FIELDS`.
- No hay antetítulo fijo: la palabra «testimonio» en texto público fijo activaría `CLAIM_PATTERNS` en otras lecturas, y el titular lo escribe la persona.
- **Con marcadores** (solo en la vista previa, porque desactivada no se muestra): se ven tal cual, «[Cita real…]». Es intencionado: la vista previa debe dejar claro que falta el dato.

### C-4. `Urgency` (público)

```
 ┃ ┌─────────────────────────────────────────────┐
 ┃ │  [icono]  Titular (motivo real)              │   borde 2 px de acento
 ┃ │           Texto (fecha, cupos, stock…)       │
 ┃ │           [ CTA opcional → ]                 │
 ┃ └─────────────────────────────────────────────┘
```

```tsx
<div className={`mx-auto flex max-w-3xl flex-col items-center gap-5 rounded-2xl border-2 border-[var(--accent)] p-6 text-center @xl:flex-row @xl:items-start @xl:gap-6 @xl:p-8 @xl:text-left ${theme.card}`}>
  <span aria-hidden className={`inline-flex size-14 shrink-0 items-center justify-center rounded-full text-[var(--accent)] ${ACCENT_SOFT}`}>
    <CalendarClock className="size-7" />
  </span>
  <div className="flex flex-col gap-3">
    {content.title ? <h2 className={`text-balance text-2xl font-extrabold tracking-tight @xl:text-3xl ${theme.heading}`}>{content.title}</h2> : null}
    <Paragraphs text={content.body} className={`text-lg leading-relaxed ${theme.muted}`} />
    <div className="mt-2"><CtaButton section={section} resolveLink={resolveLink} /></div>
  </div>
</div>
```

- Su composición es hermana de GUARANTEE (tarjeta horizontal con icono), pero con **borde de acento de 2 px** para destacar sin color de alarma.
- **Nunca** hay cuenta atrás, reloj en marcha, JavaScript, parpadeo, `animate-*` ni texto fijo tipo «¡Últimas horas!». Todo el texto sale del contenido escrito por una persona.
- `CalendarClock` es decorativo. Si se prefiere evitar la connotación de reloj, la alternativa es `CalendarDays`.
- **Sin CTA:** el `div.mt-2` no se renderiza (envolver con la comprobación `ctaHref`).
- Va en `ACTION_TYPES` (arquitectura): no lleva un `JumpButton` justo antes ni justo después.

### C-5. Integración con `layout()`

- **Tonos:** las 4 secciones nuevas entran en la alternancia `band`/`plain` sin cambios.
- **`JUMP_AFTER`:** añade AGITATION, MECHANISM y SOCIAL_PROOF. Con la plantilla, el primer botón intermedio aparece tras MECHANISM (dos secciones sin acción después de PROBLEMA), lo que coincide con el método (CTA tras la solución).
- **`ACTION_TYPES`:** añade URGENCY.

### C-6. `CopyButton` (ajuste compatible en `src/components/copy-button.tsx`)

Cambios mínimos, que no rompen el uso actual en `prospectos/[id]/agent-panel.tsx`:

```tsx
export function CopyButton({ text, label = "Copiar", copiedMessage = "Copiado al portapapeles", className }: { text: string; label?: string; copiedMessage?: string; className?: string }) {
  …
  return (
    <>
      <button type="button" onClick={copy} className={buttonClass("secondary", className, "sm")}>
        <Icon className={clsx("h-3.5 w-3.5", state === "done" && "text-emerald-600")} strokeWidth={ICON_STROKE} aria-hidden />
        {state === "done" ? "Copiado" : state === "error" ? "No se pudo copiar" : label}
      </button>
      <span role="status" className="sr-only">{state === "done" ? copiedMessage : state === "error" ? "No se pudo copiar. Selecciona el texto y cópialo a mano." : ""}</span>
    </>
  );
}
```

| Estado | Visual | Lector de pantalla |
|---|---|---|
| Normal | `Copy` + «Copiar prompt» (`btn-secondary btn-sm`) | «Copiar prompt, botón» |
| Hover | `hover:border-slate-400 hover:bg-slate-50` (de `.btn-secondary`) | — |
| Foco visible | Anillo de foco global de `.btn` (`brand-500`) | — |
| Activo | `active:bg-slate-100` | — |
| Copiado (2,5 s) | `Check` en `text-emerald-600` + «Copiado». El texto cambia: no depende solo del color | Región `status`: «Prompt copiado al portapapeles» |
| Error (sin permiso de portapapeles o sin HTTPS) | `Copy` + «No se pudo copiar» | «No se pudo copiar. Selecciona el texto y cópialo a mano.» |
| Deshabilitado | No aplica: sin prompt no se renderiza el botón | — |

- En el editor: `<CopyButton text={prompt} label="Copiar prompt" copiedMessage="Prompt copiado al portapapeles" className="w-full sm:w-auto" />`.
- `.btn-sm` ya mide 40 px en móvil y 32 px desde `sm` (en `globals.css`).

### C-7. `SuggestedImage` (editor, nuevo `src/app/(app)/paginas/[id]/suggested-image.tsx`, componente de servidor)

Se coloca **después del `ActionForm`** de la sección, fuera del formulario: es de solo lectura y no se envía al guardar. Se renderiza solo si `brief` o `prompt` tienen texto. Si ambos son `null`, devuelve `null` (CA-11).

```
┌ Imagen sugerida ─────────────────────────── [⧉ Copiar prompt] ┐
│ Usa una foto real del producto: el generador no reproduce…     │  ← brief
│ PROMPT EN INGLÉS                                               │
│ ┌────────────────────────────────────────────────────────────┐ │
│ │ Close-up of hands holding… no text, no letters, no logos,  │ │  ← <pre>, máx. 10 rem, scroll
│ │ no watermark --ar 4:5                                      │ │
│ └────────────────────────────────────────────────────────────┘ │
│ Material de trabajo: no se muestra en la página pública.       │
└────────────────────────────────────────────────────────────────┘
```

```tsx
<section aria-labelledby={`img-${sectionId}`} className="flex flex-col gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
  <div className="flex flex-wrap items-center justify-between gap-2">
    <h3 id={`img-${sectionId}`} className="flex items-center gap-2 text-sm font-semibold text-slate-900">
      <ImageIcon aria-hidden className="h-4 w-4 text-slate-500" strokeWidth={ICON_STROKE} /> Imagen sugerida
    </h3>
    {prompt ? <span className="hidden sm:block"><CopyButton … /></span> : null}
  </div>
  {brief ? <p className="text-sm/6 text-slate-700">{brief}</p> : null}
  {prompt ? (
    <>
      <p id={`prompt-${sectionId}`} className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Prompt en inglés</p>
      <pre lang="en" tabIndex={0} aria-labelledby={`prompt-${sectionId}`}
        className="max-h-40 overflow-auto rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs/5 whitespace-pre-wrap break-words text-slate-800 select-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">{prompt}</pre>
      <div className="sm:hidden"><CopyButton … className="w-full" /></div>
    </>
  ) : null}
  <p className="text-xs/5 text-slate-500">Material de trabajo: no se muestra en la página pública.{prompt ? " Úsalo en Midjourney, Ideogram o DALL·E." : ""}</p>
  {stale ? <p className="text-xs/5 text-slate-500">Se generó con el texto de la IA. Si cambias mucho la sección, revisa que la imagen siga encajando.</p> : null}
</section>
```

- `sectionId` es `section.id`. Los id son únicos aunque haya 15 secciones abiertas.
- `stale = c.agentRunId === null && Boolean(prompt)`: la persona guardó cambios sobre una sección redactada por la IA (S-8 conserva los campos).
- `select-all` permite seleccionar el prompt de un clic si el portapapeles falla. `tabIndex={0}` hace que el `<pre>` con scroll sea accesible por teclado.
- `lang="en"` hace que el lector de pantalla pronuncie el prompt en inglés.
- **Estados:**

| Estado | Qué se ve |
|---|---|
| Solo brief (SOCIAL_PROOF, URGENCY o FAQ) | Título, brief y nota. Sin `<pre>` ni botón |
| Solo prompt | Título, `<pre>`, botón y nota |
| Brief y prompt | Todo |
| Ninguno (páginas antiguas o secciones añadidas a mano) | Nada |
| Prompt largo (hasta 1500 caracteres) | `max-h-40` con scroll interno. El botón sigue a la vista arriba (≥ sm) o justo debajo (móvil) |
| Página publicada | El editor no muestra `SectionEditor` (no editable), así que no hay bloque. Aceptado: se publica desde un borrador |

### C-8. `SectionEditor`: tipos nuevos, etiquetas y aviso «Solo con datos reales»

**Etiquetas** (`labels.ts`, CA-3): «Agitación», «Mecanismo único», «Prueba social» y «Urgencia». El selector «Añadir sección» (`optionsOf("sectionType")`) las muestra sin cambios.

**Campos** (`ITEMS_LABEL` de la arquitectura), con estos textos exactos:

| Tipo | Etiqueta de `items` | Ayuda bajo el campo (`hint`) |
|---|---|---|
| AGITATION | «Situaciones (una por línea)» | «Lo que ya probó tu cliente o lo que le cuesta seguir así.» |
| MECHANISM | «Pilares (uno por línea)» | «De 2 a 4. Formato opcional: «Pilar: explicación».» |
| SOCIAL_PROOF | «Testimonios (uno por línea: Cita \| Nombre)» | «Copia la cita tal como la dio el cliente. Sin estrellas ni cifras que no puedas demostrar.» |
| URGENCY | (sin `items`; usa `cta`) | — |

`TextAreaField` ya admite `hint` (se pasa junto a `label`). `SECTION_HINTS` queda exactamente como en la arquitectura (va bajo «Mostrar esta sección»).

**Fila de la sección (`summary`)**, para SOCIAL_PROOF y URGENCY:

```tsx
{HUMAN_ONLY_SECTION_TYPES.includes(section.type) ? <Badge title="Solo se activa con datos reales escritos por una persona">Solo datos reales</Badge> : null}
```

Con tono `gray`, va justo después de la etiqueta y antes de «Oculta». La fila queda así: `› 8 Prueba social · [Titular…] (Solo datos reales) (Oculta)`. El texto basta: no depende del color.

**Aviso al abrir la sección** (primer hijo del cuerpo, antes de los botones Subir/Bajar). No usa `Notice` para no añadir un `role="status"` sobre texto estático (D-6). Usa sus mismas clases:

```tsx
<div className="flex gap-3 rounded-card border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm/5 text-amber-900">
  <ShieldAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={ICON_STROKE} />
  <div className="min-w-0 flex-1">
    <p className="font-semibold">Solo con datos reales</p>
    <p className="mt-0.5 text-amber-800">{TEXTO}</p>
    {hasPlaceholders ? <p className="mt-1.5 text-amber-800">Quedan textos entre [corchetes]: sustitúyelos antes de mostrar la sección o la página no se podrá publicar.</p> : null}
  </div>
</div>
```

`TEXTO`:

- SOCIAL_PROOF: «Actívala solo cuando tengas testimonios reales de clientes, con su permiso para publicarlos. La IA nunca los escribe: escribe tú cada cita y el nombre de quien la dio.»
- URGENCY: «Actívala solo si tienes una urgencia real: fecha de cierre, cupos, stock o un bono limitado. La IA no redacta esta sección y la página no muestra cuentas atrás.»

`hasPlaceholders` se calcula en el servidor con `PLACEHOLDER_RE` sobre title, body e items.

**Estados de la sección:**

| Estado | Señal en el editor |
|---|---|
| Desactivada con marcadores (por defecto) | Insignias «Solo datos reales» y «Oculta». Aviso con la línea de corchetes |
| Activada con marcadores | Sin «Oculta». Aviso con la línea de corchetes. La tarjeta «Publicación» lista el problema (ya existe en `publishProblems`) |
| Activada con `agentRunId` (no debería ocurrir) | La tarjeta «Publicación» muestra el texto de la arquitectura: «La sección «Prueba social» la redactó la IA…» |
| Escrita por una persona y sin marcadores | Solo la insignia «Solo datos reales». El aviso sin la línea de corchetes |
| Guardar como agente o sistema | No hay interfaz: lo bloquea `ForbiddenError` en el servicio |

**Tras «Redactar secciones»**: el mensaje de `generateCopyAction` (mostrado por `ActionForm`) añade, si `urgencyDisabled`:

«Texto generado. Revísalo antes de solicitar la publicación. La urgencia se desactivó: actívala solo si tienes una urgencia real.»

En la variante simulada se antepone el mensaje actual de proveedor simulado y se añade la misma frase.

**Tarjeta «Redactar con IA»**: se sustituye la segunda viñeta por:

«No inventa garantías, descuentos, testimonios ni urgencia. La prueba social y la urgencia las completas tú.»

Y se añade una viñeta:

«Propone para cada sección una imagen y un prompt en inglés para copiar. Los verás en «Imagen sugerida».»

### C-9. Brief PAS (sin pantalla nueva, S-7)

El brief se guarda en la salida de la ejecución del copywriter. Para llegar a él se usa el enlace que ya existe en cada sección redactada:

- El enlace «Redactado por IA» cambia a «Redactado por IA · ver brief» **solo** si la sección es de una página con plantilla `venta-pas`. Si no es fácil de saber, se usa «Redactado por IA (brief y detalles)» en todas. Mantiene `text-xs text-brand-700 hover:underline` y se añade `focus-visible:outline-2 focus-visible:outline-brand-500 rounded-sm`.
- **Opcional (recomendado si cabe en el paso 6):** en `/agentes/ejecuciones/[id]`, si `run.agentKey === "copywriter"` y `output.brief` existe, se muestra antes del JSON una `Card` «Brief PAS» con `DescriptionList` (o `dl` con `grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-[10rem_1fr] text-sm`):
  - Avatar → `brief.avatar`
  - Problema → `brief.problem`
  - Agitación → `brief.agitation`
  - Mecanismo → `brief.mechanism.name` en `font-semibold` y debajo `brief.mechanism.why`
  - Gran promesa → `brief.bigPromise`

  Si falta un campo, se muestra «—». La salida simulada lleva la insignia `SimulatedBadge` que ya usa la página. Se lee con `safeParse`: si no valida, no se muestra la tarjeta y queda el JSON.

### C-10. Plantilla «Venta PAS» en `/paginas/nueva`

- **Orden:** `venta-pas` es la **primera** de `PAGE_TEMPLATES`, y `selected` por defecto pasa de `venta-completa` a `venta-pas`. La arquitectura la recomienda por defecto para la venta.
- **Textos exactos** (`templates.ts`):
  - `name`: «Venta PAS»;
  - `description`: «Página larga con el método Problema, Agitación y Solución: mecanismo único, beneficios, oferta y preguntas. El texto guía se adapta a productos digitales o físicos.»
- **Tarjeta** (`RadioCardsField`, sin cambios en `form.tsx`):
  - `title`: `<>{t.name} <span className="font-normal text-slate-500">· {label("salesPageKind", t.kind)}</span>{t.key === "venta-pas" ? <> <Badge tone="blue">Recomendada</Badge></> : null}</>`;
  - `meta` (para todas las plantillas, corrige D-7): `activas.join(" · ")` y, si hay desactivadas, `"\nDesactivadas: " + desactivadas.join(", ")`, en una segunda línea con `<span className="block">`. Como `meta` es `ReactNode`, se pasa un fragmento con dos `span.block`.
- **Resultado:**

```
( ) Venta PAS · Venta  [Recomendada]
    Página larga con el método Problema, Agitación y Solución: …
    Portada · Propuesta de valor · Agitación · Mecanismo único · Características · Beneficios · Precio · Preguntas frecuentes · Llamada a la acción
    Desactivadas: Imagen, Prueba social, Bonos, Garantía, Condiciones, Urgencia
```

  (Los nombres son los que devuelva `label("sectionType", …)`.)
- **Nota bajo la cuadrícula**, solo cuando la plantilla elegida es `venta-pas`. No se puede reaccionar en el servidor a la selección, así que se coloca de forma fija en la descripción de `FormSection`. Texto: «Las plantillas no traen cifras, testimonios ni garantías. En «Venta PAS», la prueba social y la urgencia empiezan desactivadas: actívalas solo con datos reales.»

## Responsive

| Ancho | Página pública (contenedor `@container`) | Editor `/paginas/[id]` | `/paginas/nueva` |
|---|---|---|---|
| **390 px** | Todo en una columna. AGITATION: titular → texto → tarjeta → CTA. MECHANISM: pilares apilados. SOCIAL_PROOF: citas apiladas. URGENCY: icono centrado sobre el texto y CTA al 100 %. Ningún texto fijo se corta: `text-balance` en titulares | Una columna, con la vista previa debajo. «Imagen sugerida»: «Copiar prompt» bajo el `<pre>`, a lo ancho y con 40 px. Las insignias de la fila hacen `flex-wrap` | Tarjetas de plantilla en una columna. «Recomendada» puede pasar a la segunda línea |
| **768 px** | `@xl` (36 rem): MECHANISM y SOCIAL_PROOF a 2 columnas; URGENCY en horizontal (icono a la izquierda). AGITATION sigue en una columna hasta `@3xl` | Formulario de sección a 2 columnas (`sm:grid-cols-2`). «Copiar prompt» en la cabecera del bloque, a 32 px. Vista previa debajo (`xl:` aún no aplica) | 2 columnas (`sm:grid-cols-2`) |
| **1440 px** | `@3xl`: AGITATION a 2 columnas (texto a la izquierda y tarjeta a la derecha). `@4xl`: 3 columnas con 3 pilares o citas, y 2 con 2 o 4 | Editor y vista previa lado a lado (`xl:grid-cols-2`). La vista previa es un contenedor más estrecho y aplica sus propias consultas `@container` (por eso se usan `@xl`/`@3xl` y no `md:`/`lg:`) | 3 columnas (`lg:grid-cols-3`) |

## Accesibilidad

- **Contraste AA.**
  - Texto de lista en `theme.muted` (slate-600 sobre blanco: 7,5:1; slate-400 sobre slate-900 en oscuro: 6,9:1).
  - Los iconos y números en acento sobre `ACCENT_SOFT` son decorativos (`aria-hidden`), y la información la dan el `<ol>` y el texto. Con el acento por defecto (#4f46e5) superan 3:1. Con acentos muy claros pueden quedar bajos: es el riesgo que ya existe en BENEFITS y GUARANTEE, aceptable porque no transmiten información.
  - El borde de URGENCY es decorativo: el titular da el sentido.
  - En el editor, amber-800 sobre amber-50 (≈ 7:1) y slate-500 sobre slate-50 (≈ 4,6:1, al límite). Si en QA no llega a 4,5:1, se usa `text-slate-600`.
- **Semántica.**
  - `<ol>` en MECHANISM; `<ul>` en AGITATION.
  - `<figure>`/`<blockquote>`/`<figcaption>` en SOCIAL_PROOF.
  - `<h2>` en cada sección pública; `<h3>` en «Imagen sugerida», dentro del `details` de la sección.
  - `<section aria-labelledby>` en el bloque de imagen.
  - `lang="en"` en el prompt.
- **Foco visible.**
  - Todos los enlaces y botones nuevos usan `focus-visible:outline-2 focus-visible:outline-offset-2` (acento en público y `brand-500` en el editor).
  - El `<pre>` con scroll es enfocable (`tabIndex={0}`) y muestra el contorno.
- **Anuncios.**
  - `CopyButton` usa una región `role="status"` separada y `sr-only` (C-6).
  - Los avisos estáticos («Solo con datos reales») van sin `role` (D-6).
  - Los mensajes de resultado de `ActionForm` mantienen su mecanismo actual.
- **Táctil.** `.btn` y `.btn-sm` miden 40 px en móvil. Los CTA públicos (`px-8 py-4`) y `JumpButton` (`py-3`) superan los 44 px. El enlace «Redactado por IA» es `text-xs`: se le añade `inline-flex min-h-10 items-center sm:min-h-0` para el móvil.
- **No depender del color.**
  - El estado «Copiado» cambia el texto.
  - «Solo datos reales» y «Oculta» son texto.
  - Agitación usa un icono de aviso, no un color rojo.
- **Movimiento.**
  - URGENCY no tiene animación.
  - Las transiciones de hover existentes (`hover:-translate-y-0.5`) se mantienen. Si se añadiera alguna, iría con `motion-safe:`.

## Antes / después

**Página pública (`/p/<org>/<slug>`), móvil de 390 px, plantilla de venta:**

```
ANTES (venta-completa)            DESPUÉS (venta-pas)
┌──────────────────────┐          ┌──────────────────────┐
│ Portada + CTA        │          │ Portada + CTA        │
│ Problema (✗ rojas)   │          │ Problema (✗ rojas)   │
│ Beneficios (✓)       │          │ Agitación (ⓘ acento) │  ← titular, texto, tarjeta
│ Cómo funciona (1-2-3)│          │ CÓMO FUNCIONA        │
│ [Ver precio ↓]       │          │ Nombre del método    │
│ Precio               │          │ (1) (2) (3) pilares  │
│ Preguntas            │          │ [Ver precio ↓]       │
│ CTA final            │          │ Características      │
└──────────────────────┘          │ Beneficios (✓)       │
                                  │ Precio               │
                                  │ Preguntas            │
                                  │ CTA final            │
                                  └──────────────────────┘
  (Prueba social y Urgencia no aparecen: nacen desactivadas.
   Si una persona las activa con datos reales:)
                                  │ ❝ Cita… — Nombre     │  tras Beneficios
                                  │ ┃▣ Motivo real…  [→] │  tras Garantía/Condiciones
```

**Editor (`/paginas/[id]`), sección redactada por la IA, abierta:**

```
ANTES                                         DESPUÉS
› 4 Beneficios · Lo que vas a conseguir       › 4 Mecanismo único · Método X
  [↑][↓][Duplicar][Eliminar] Redactado por IA   [↑][↓][Duplicar][Eliminar] Redactado por IA (brief y detalles)
  ☑ Mostrar esta sección                        ☑ Mostrar esta sección
  Título / Texto / Lista / Botón                  El nombre de tu método, por qué funciona…
  [Guardar sección]                             Título / Texto / Pilares (uno por línea)
                                                [Guardar sección]
                                                ┌ ▣ Imagen sugerida ────── [⧉ Copiar prompt] ┐
                                                │ Ilustración que muestre los 3 pilares…     │
                                                │ PROMPT EN INGLÉS                           │
                                                │ ┌ Flat-lay of three… --ar 1:1 ───────────┐ │
                                                │ Material de trabajo: no se muestra…        │
                                                └────────────────────────────────────────────┘
```

**Editor, prueba social (cerrada y abierta):**

```
› 8 Prueba social · [Titular, p. ej. «Lo que…»]  (Solo datos reales) (Oculta)
  ┌ ⚠ Solo con datos reales ─────────────────────────────────────────┐
  │ Actívala solo cuando tengas testimonios reales de clientes…      │
  │ Quedan textos entre [corchetes]: sustitúyelos antes de mostrar…  │
  └──────────────────────────────────────────────────────────────────┘
  ☐ Mostrar esta sección
    Solo testimonios reales, con permiso de cada cliente. La IA nunca…
  Testimonios (uno por línea: Cita | Nombre)
  ┌ Imagen sugerida ─────────────────────────────────────────────────┐
  │ Usa fotos o videos reales de clientes, con su permiso. No generes│
  │ personas que se hagan pasar por clientes.                        │
  │ Material de trabajo: no se muestra en la página pública.         │  (sin prompt ni botón)
  └──────────────────────────────────────────────────────────────────┘
```

## Comprobaciones para QA (paso 5)

1. Capturas a 390, 768 y 1440 px de la vista previa con las 4 secciones activadas y con texto, en los temas `claro` y `oscuro`. Comprobar que no hay rojo, estrellas, contadores ni animación.
2. Buscar un `imagePrompt` centinela en el HTML y la carga útil RSC de `/p/…` (CA-10).
3. Teclado: Tab llega a «Copiar prompt» y al `<pre>`. Al pulsar Enter, el lector anuncia «Prompt copiado al portapapeles».
4. `/paginas/nueva`: «Venta PAS» aparece primera, seleccionada y con «Recomendada» y la línea «Desactivadas: …».
