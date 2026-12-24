# Diseño UX: anuncio gancho y secuencia de seguimiento (fase 3 del embudo PAS)

Fecha: 2026-11-09 · Paso 3 (diseño UX/UI) · Entradas: [`01-especificacion.md`](./01-especificacion.md) y [`02-arquitectura.md`](./02-arquitectura.md). Reutiliza `CopyButton` y el bloque «Imagen sugerida» de la fase 2 ([`../2026-11-09-pagina-venta-pas/03-diseno-ux.md`](../2026-11-09-pagina-venta-pas/03-diseno-ux.md), C-6 y C-7).

Alcance:

- tarjeta «Anuncio gancho» en `/campanas/[id]`;
- pantalla nueva `/productos/[id]/seguimiento` y su enlace desde la ficha;
- casilla «Pago contra entrega» en el formulario del producto;
- paso 8 «Seguimiento» en `/productos/[id]/pagina-ia/[flowId]`.

## Capturas

No se hicieron capturas. `.local/capturas/capturar.mjs` sigue sin existir (comprobado: no hay carpeta `.local/capturas`) y las 4 pantallas exigen sesión. El diagnóstico sale de leer:

- `src/app/(app)/campanas/[id]/page.tsx`
- `src/app/(app)/productos/product-form-view.tsx` y `form-sections.tsx`
- `src/app/(app)/productos/[id]/page.tsx`
- `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx`
- `src/app/(app)/paginas/[id]/suggested-image.tsx`
- `src/components/copy-button.tsx`, `src/components/ui.tsx`, `src/components/form.tsx` y `src/app/globals.css`

En el paso 5 (QA) hay que tomar capturas a 390, 768 y 1440 px de `/campanas/<id con adKit>`, `/productos/<id físico COD>/seguimiento`, `/productos/<id digital>/seguimiento`, `/productos/<id sin secuencia>/seguimiento`, `/productos/<id>/editar#proveedor` y `/productos/<id>/pagina-ia/<flowId>` terminado.

## Diagnóstico (del código actual)

| # | Dónde | Problema | Decisión |
|---|---|---|---|
| D-1 | `/campanas/[id]`, primer `Notice` | Ya dice «Esta aplicación no publica anuncios ni gasta presupuesto…». Si la tarjeta repite el aviso como otro `Notice` azul, quedan dos cajas azules casi iguales | El aviso de la tarjeta va en una línea neutra compacta dentro de la tarjeta, no como `Notice` |
| D-2 | `ui.tsx` `Notice` | Siempre lleva `role="status"` (o `alert`): un texto fijo se anuncia como si fuera un cambio de estado (igual que D-6 de la fase 2) | Los avisos fijos nuevos usan las clases de `Notice` en un `div` **sin** `role`, como «Solo con datos reales» en `paginas/[id]/page.tsx:169` |
| D-3 | `/campanas/[id]`, variantes | Cada variante es un `li.rounded-xl.border.p-4` con la etiqueta en `strong` y las insignias. Un diseño distinto para los hooks rompería la coherencia | Las 3 variaciones usan la misma caja y la misma fila de cabecera |
| D-4 | `SimulatedBadge` | El texto visible es «IA simulada», no «Simulado» | Se usa `SimulatedBadge` tal cual en las dos pantallas: cumple la marca de la especificación y no crea una segunda forma de decir lo mismo |
| D-5 | `CopyButton` | El nombre accesible es el texto visible. Con 3 «Copiar texto» o 5 «Copiar», el lector oye nombres repetidos | Se mantienen los textos exactos. El contexto lo da el `li` con encabezado propio, y `copiedMessage` dice **qué** se copió («Texto de la variación 2 copiado al portapapeles») |
| D-6 | Formulario del producto, «Proveedor y envío» | La sección también se muestra en SERVICE (con el título «Proveedor»). Si la casilla se pone sin condición, aparece en servicios | La casilla va en un envoltorio `hidden` salvo `type === "PHYSICAL"`, con el mismo patrón que `shippingCost` (línea 130). El servicio guarda `false` en los demás tipos |
| D-7 | Ficha del producto, cabecera | `actions` solo se renderiza si `canWrite`, y en móvil ya lleva 3 botones | El enlace a la secuencia se muestra también a quien solo lee, como `LinkButton` secundario delante de «Duplicar». En móvil ocupa su propia fila |
| D-8 | Pantalla del flujo, `StatusPanel` (éxito) | El texto y los botones solo contemplan la campaña. Con la secuencia hay un 3.er botón | Se añade «Revisar la secuencia». En móvil, los botones se apilan a lo ancho |
| D-9 | Pantalla del flujo, «Detalles» | No hay ninguna fila para la secuencia | Se añade la fila «Seguimiento», con los 3 estados |

## Principios de esta iteración

1. **Borrador para copiar, nunca «listo para enviar».** Cada pantalla dice, en texto y sin depender del color, que la app no publica ni envía. Los botones son de copia y ninguno parece una acción de envío: no hay iconos de avión de papel ni verbos como «Enviar» o «Publicar».
2. **Lo que falta se ve.** Los marcadores `[…]` se resaltan en la secuencia y conservan los corchetes: se distinguen aunque no se vea el color.
3. **Comparar en igualdad.** Las 3 variaciones comparten la misma estructura y solo cambia el hook. Los campos comunes (formato, texto principal, titular y CTA) se muestran una sola vez, arriba.
4. **Componentes existentes.** Se usan `Card`, `Badge`, `SimulatedBadge`, `DescriptionList`, `EmptyState`, `LinkButton`, `CheckboxField` y `CopyButton`, más las clases de «Imagen sugerida». No hay tokens nuevos ni cambios en `ui.tsx`, `form.tsx` ni `globals.css`.
5. **Móvil primero.** Una columna, botones de copia a lo ancho y con 40 px (`.btn-sm` ya mide `min-h-10` por debajo de `sm`).

## Tokens

No hay tokens nuevos. Estos son los que se usan (paleta `brand` y `slate` de la app).

| Uso | Clases |
|---|---|
| Caja de variación o mensaje | `rounded-xl border border-slate-200 bg-white` (+ `p-4` en las variaciones) |
| Superficie de trabajo (prompt, guion) | `rounded-lg border border-slate-200 bg-slate-50/70` (la de «Imagen sugerida») |
| Monoespaciado del prompt | `font-mono text-xs/5 text-slate-800` |
| Título de bloque | `text-sm/5 font-semibold text-slate-900` |
| Antetítulo de campo | `text-xs/5 font-medium text-slate-500` (el mismo que `dt` de `DescriptionList`) |
| Texto de contenido | `text-sm/6 text-slate-800 whitespace-pre-wrap break-words` |
| Hook (texto protagonista) | `text-[15px]/6 font-medium text-balance text-slate-900` (el mismo que el título de una variante) |
| Nota secundaria | `text-[13px]/5 text-slate-600` (no `slate-500` sobre `slate-50`, que queda al límite de AA) |
| Aviso fijo neutro | `flex gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-[13px]/5 text-slate-700` + icono `Info` `h-4 w-4 text-slate-500` |
| Aviso fijo de cautela | `flex gap-3 rounded-card border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm/5 text-amber-900`, cuerpo `text-amber-800` e icono `ShieldAlert` `text-amber-600` |
| Marcador `[…]` | `<mark>` con `rounded-sm bg-amber-100 px-0.5 font-medium text-amber-900 ring-1 ring-amber-300/70 ring-inset [box-decoration-break:clone]` |
| Nodo de línea de tiempo | `size-8 rounded-full bg-white ring-1 ring-slate-300 ring-inset text-sm font-semibold tabular-nums text-slate-700` |
| Conector | `w-px bg-slate-200` |
| Foco | `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500` (`.btn` ya lo trae) |
| Radios | `rounded-card` (12 px) para avisos, `rounded-xl` para cajas, `rounded-lg` y `rounded-md` dentro |
| Espaciado | `gap-4` entre cajas, `gap-3` dentro de una caja y `gap-2` entre insignias y botones |

**Etiquetas** (`lib/labels.ts`, textos exactos):

| Clave | Valores |
|---|---|
| `adFormat` | IMAGE «Imagen» · CAROUSEL «Carrusel» · SHORT_VIDEO «Video corto» |
| `adHookAngle` | PAIN «Dolor» · CURIOSITY_MECHANISM «Curiosidad o mecanismo» · RESULT_IDENTITY «Resultado o identidad» |
| `followupPurpose` | ORDER_CONFIRMATION «Confirmación del pedido» · SHIPPING «Envío» · DELIVERY «Entrega» · ACTIVATION «Activación» · REVIEW «Reseña» · REPURCHASE «Recompra» · REFERRAL «Referidos» |
| `followupChannel` | EMAIL «Email» · WHATSAPP «WhatsApp» |
| `salesPageFlowStep.sequence` | «Seguimiento» |

Uso de cada proporción (texto fijo de la interfaz): `4:5` → «4:5 · feed»; `9:16` → «9:16 · historias y Reels».

## Especificación por componente

### C-1. `AdKitCard` (`src/app/(app)/campanas/[id]/ad-kit-card.tsx`, componente de servidor)

**Ubicación:** es la **primera tarjeta de la columna izquierda**, antes de «Enlace con UTM». Es la pieza que se copia primero.

**Anatomía (`status: "ok"`):**

```
┌ 📣 Anuncio gancho                         [IA simulada] [Video corto] ┐
│ 3 hooks para probar en A/B. El resto del anuncio es igual en los 3.   │
│ ⓘ Borrador: la aplicación no publica anuncios. Cópialo en tu          │
│   plataforma de anuncios.                                             │
│ Formato                     Proporción                                │
│ Video corto                 9:16 · historias y Reels                  │
│ Texto principal                                                       │
│ …                                                                     │
│ Titular                     Llamada a la acción                       │
│ …                           …                                         │
│ ── Variaciones ───────────────────────────────────────────────────── │
│ ┌ Variación 1  (Dolor)                          [⧉ Copiar texto] ┐   │
│ │ «hook»                                                          │   │
│ │ PRIMEROS 3 SEGUNDOS (solo video)                                │   │
│ │ ┌ guion ──────────────────────────────────────────────────────┐ │   │
│ │ ┌ ▣ Imagen sugerida · 9:16 ─────────────── [⧉ Copiar prompt] ┐ │   │
│ │ │ PROMPT EN INGLÉS  <pre>…--ar 9:16</pre>                     │ │   │
│ │ └─────────────────────────────────────────────────────────────┘ │   │
│ └─────────────────────────────────────────────────────────────────┘   │
│ ┌ Variación 2  (Curiosidad o mecanismo) … ┐                           │
│ ┌ Variación 3  (Resultado o identidad) …  ┐                           │
└───────────────────────────────────────────────────────────────────────┘
```

**Código de referencia:**

```tsx
<Card
  icon={Megaphone}
  title="Anuncio gancho"
  description="3 hooks para probar en A/B. El resto del anuncio es igual en los 3."
  actions={<><SimulatedBadge simulated={kit.simulated} /><Badge tone="gray">{label("adFormat", kit.format)}</Badge></>}
>
  <div className="flex flex-col gap-5">
    <p className="flex gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-[13px]/5 text-slate-700">
      <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" strokeWidth={ICON_STROKE} />
      Borrador: la aplicación no publica anuncios. Cópialo en tu plataforma de anuncios.
    </p>
    <DescriptionList items={[
      { term: "Formato", value: label("adFormat", kit.format) },
      { term: "Proporción", value: RATIO_USE[adRatioFor(kit.format)] },        // «9:16 · historias y Reels»
      { term: "Texto principal", value: kit.primaryText || "—", wide: true },
      { term: "Titular", value: kit.headline || "—" },
      { term: "Llamada a la acción", value: kit.callToAction || "—" },
    ]} />
    <div>
      <h3 className="text-sm/5 font-semibold text-slate-900">Variaciones</h3>
      <p className="mt-0.5 text-[13px]/5 text-slate-600">«Copiar texto» copia el hook, el texto principal, el titular y la llamada a la acción, en ese orden.</p>
      <ol className="mt-3 flex flex-col gap-4">{kit.hooks.map((h, i) => <HookItem … />)}</ol>
    </div>
  </div>
</Card>
```

**`HookItem`** (`li`):

```tsx
<li aria-labelledby={`hook-${i}`} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
  <div className="flex flex-wrap items-center justify-between gap-2">
    <h4 id={`hook-${i}`} className="flex flex-wrap items-center gap-2 text-sm/5 font-semibold text-slate-900">
      Variación {i + 1} <Badge tone="blue">{label("adHookAngle", h.angle)}</Badge>
    </h4>
    <span className="max-sm:hidden"><CopyButton text={adCopyText(kit, h)} label="Copiar texto" copiedMessage={`Texto de la variación ${i + 1} copiado al portapapeles`} /></span>
  </div>
  <p className="text-[15px]/6 font-medium text-balance whitespace-pre-wrap text-slate-900">{h.hook || "—"}</p>
  <div className="sm:hidden"><CopyButton … className="w-full" /></div>
  {kit.format === "SHORT_VIDEO" ? (
    <div>
      <p id={`video-${i}`} className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Primeros 3 segundos</p>
      <p aria-labelledby={`video-${i}`} className="mt-1 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm/6 whitespace-pre-wrap text-slate-800">{h.videoOpening || "—"}</p>
    </div>
  ) : null}
  {/* Bloque «Imagen sugerida» de la fase 2, mismas clases */}
</li>
```

**Bloque de imagen.** Es el de `SuggestedImage` (fase 2, C-7) con 3 diferencias:

- el título es «Imagen sugerida · 4:5» o «Imagen sugerida · 9:16» (`h5`);
- no hay brief;
- la nota final es «Úsalo en Midjourney, Ideogram o DALL·E. Sin texto en la imagen: el texto va en el anuncio.»

Para no duplicar el marcado, se recomienda añadir a `SuggestedImage` dos props opcionales, `title` y `note`, cuyo valor por defecto deje la salida actual idéntica. Si no, se copian sus clases tal cual. Los id usan `sectionId={`${campaign.id}-hook-${i}`}`. «Copiar prompt» lleva `copiedMessage={`Prompt de la variación ${i + 1} copiado al portapapeles`}` y copia exactamente `h.imagePrompt`.

**Estados:**

| Estado | Qué se ve |
|---|---|
| Sin adKit (`none`): campañas manuales o anteriores a la fase 3 | No se renderiza nada. La página queda igual que hoy |
| JSON inválido (`invalid`) | `Card` «Anuncio gancho» con el icono, sin acciones, y en el cuerpo `<p className="text-sm/6 text-slate-600">Anuncio gancho no disponible: el borrador guardado no tiene el formato esperado. Las variantes de la campaña no se ven afectadas.</p>`. Sin `role` |
| Imagen o carrusel | Sin bloque «Primeros 3 segundos». Proporción «4:5 · feed» |
| Video corto | Con bloque «Primeros 3 segundos». Proporción «9:16 · historias y Reels» |
| Campo vacío | «—» (nunca un texto inventado) |
| Simulado | `SimulatedBadge` en la cabecera. El «(simulado)» del texto se ve tal cual |
| Campaña archivada | La tarjeta se ve igual (es de solo lectura) |
| Hover / foco / activo en «Copiar» | Los de `.btn-secondary` y el anillo de foco global |
| Copiado / error | Los de `CopyButton` (fase 2, C-6): «Copiado» con `Check` verde y texto, o «No se pudo copiar». El `<pre>` tiene `select-all` como respaldo |
| Cargando | No aplica: es un componente de servidor sin acciones |

### C-2. Pantalla `/productos/[id]/seguimiento` (`page.tsx`, componente de servidor)

**Anatomía (1440 px):**

```
‹ Nombre del producto
Secuencia de seguimiento
(● Borrador) (IA simulada)  Producto físico · Pago contra entrega · Creada 09/11/2026 14:05 · Ver ejecución
5 mensajes para después de la compra: confirmación, envío, entrega, reseña y recompra.

┌ ⚠ Borrador: la aplicación no envía estos mensajes. ───────────────────────┐
│ Envíalos solo a contactos que hayan dado su consentimiento.                │
│ Completa los textos entre [corchetes] antes de enviarlos: son datos que la │
│ aplicación no tiene.                                                       │
└────────────────────────────────────────────────────────────────────────────┘
┌ Mensajes ─────────────────────────────────────────┐ ┌ Datos por confirmar ─┐
│ (1)─ Confirmación del pedido  [WhatsApp] Inmediato│ │ Mensaje 3: …         │
│  │   ┌──────────────────────────────────────────┐ │ │   motivo…            │
│  │   │ Hola, recibimos tu pedido de …           │ │ └──────────────────────┘
│  │   │ Confirma tu [dirección de entrega] …     │ │ ┌ Cómo usarla ────────┐
│  │   ├──────────────────────────────────────────┤ │ │ • Canal preferido:  │
│  │   │ 214 caracteres               [⧉ Copiar]  │ │ │   WhatsApp          │
│  │   └──────────────────────────────────────────┘ │ │ • …                 │
│ (2)─ Envío  [Email] Día 1                         │ └──────────────────────┘
│  │   ┌ Asunto  Tu pedido va en camino ──────────┐ │
│  │   │ … [número de guía] … [transportadora] …  │ │
│ … (3) (4) (5)                                     │
└───────────────────────────────────────────────────┘
```

**Cabecera.**

```tsx
<PageHeader
  back={{ href: `/productos/${product.id}`, label: product.name }}
  title="Secuencia de seguimiento"
  meta={<>
    <Badge dot tone="gray">{label("contentStatus", sequence.status)}</Badge>
    <SimulatedBadge simulated={sequence.simulated} />
    <span>{label("productType", sequence.productType)}{sequence.cashOnDelivery ? " · Pago contra entrega" : ""}</span>
    <span aria-hidden className="text-slate-300 max-sm:hidden">·</span>
    <span>Creada {formatDateTime(sequence.createdAt)}</span>
    {sequence.agentRunId ? <Link href={`/agentes/ejecuciones/${sequence.agentRunId}`} className="inline-flex min-h-10 items-center rounded-sm text-xs/5 font-medium text-brand-700 hover:underline sm:min-h-0">Ver ejecución</Link> : null}
  </>}
  description={DESCRIPTION[variant]}
/>
```

`DESCRIPTION` (texto exacto):

- PHYSICAL: «5 mensajes para después de la compra: confirmación, envío, entrega, reseña y recompra o referidos.»
- DIGITAL o SERVICE: «5 mensajes para después de la compra: entrega del acceso, activación, recompra y referidos.»

**Aviso fijo** (cautela, sin `role`, siempre visible, encima de todo):

```tsx
<div className="mb-6 flex gap-3 rounded-card border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm/5 text-amber-900">
  <ShieldAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" strokeWidth={ICON_STROKE} />
  <div className="min-w-0 flex-1">
    <p className="font-semibold">Borrador: la aplicación no envía estos mensajes.</p>
    <p className="mt-0.5 text-amber-800">Envíalos solo a contactos que hayan dado su consentimiento.</p>
    {hasMarkers ? <p className="mt-1.5 text-amber-800">Completa los textos entre [corchetes] antes de enviarlos: son datos que la aplicación no tiene.</p> : null}
  </div>
</div>
```

El título y la primera línea juntos forman el texto de la especificación: «Borrador: la aplicación no envía estos mensajes. Envíalos solo a contactos que hayan dado su consentimiento.»

**Rejilla:** `grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]`. A la izquierda va la `Card title="Mensajes" description="En orden de envío. El momento es orientativo: decides tú cuándo enviar cada uno."`; a la derecha, la columna lateral (`flex flex-col gap-4`).

**Línea de tiempo** (dentro de la tarjeta «Mensajes»):

```tsx
<ol aria-label="Mensajes de la secuencia" className="flex flex-col">
  {messages.map((m, i) => (
    <li key={m.position} aria-labelledby={`msg-${m.position}`} className="relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 pb-6 last:pb-0">
      {i < messages.length - 1 ? <span aria-hidden className="absolute top-9 bottom-1 left-4 w-px -translate-x-1/2 bg-slate-200" /> : null}
      <span aria-hidden className="relative z-10 flex size-8 items-center justify-center rounded-full bg-white text-sm font-semibold text-slate-700 tabular-nums ring-1 ring-slate-300 ring-inset">{m.position}</span>
      <div className="min-w-0 pt-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 id={`msg-${m.position}`} className="text-sm/5 font-semibold text-slate-900">
            <span className="sr-only">Mensaje {m.position} de 5: </span>{label("followupPurpose", m.purpose)}
          </h2>
          <Badge tone={m.channel === "WHATSAPP" ? "green" : "blue"}>
            <ChannelIcon aria-hidden className="mr-1 h-3 w-3" strokeWidth={ICON_STROKE} />{label("followupChannel", m.channel)}
          </Badge>
          <span className="text-[13px]/5 text-slate-600">{m.timing || "—"} <span className="text-slate-500">· día {m.dayOffset}</span></span>
        </div>
        <div className="mt-2 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {m.channel === "EMAIL" ? (
            <p className="border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 text-sm/5">
              <span className="mr-2 text-xs/5 font-medium text-slate-500">Asunto</span>
              <span className="font-semibold text-slate-900"><Marked text={m.subject} /></span>
            </p>
          ) : null}
          <p className="px-4 py-3 text-sm/6 break-words whitespace-pre-wrap text-slate-800"><Marked text={m.body} /></p>
          <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-4 py-2 max-sm:flex-col-reverse max-sm:items-stretch">
            <span className="text-xs/5 text-slate-600 tabular-nums">{m.body.length} caracteres</span>
            <CopyButton text={messageCopyText(m)} label="Copiar" copiedMessage={`Mensaje ${m.position} copiado al portapapeles`} className="max-sm:w-full" />
          </div>
        </div>
      </div>
    </li>
  ))}
</ol>
```

- `ChannelIcon` es `Mail` en email y `MessageCircle` en WhatsApp. Es decorativo: el nombre del canal siempre va en texto.
- «Copiar» copia `messageCopyText(m)`: el asunto, una línea en blanco y el cuerpo en email; solo el cuerpo en WhatsApp. Los corchetes se copian tal cual.
- `{m.body.length} caracteres` es un dato real que ayuda con el límite de WhatsApp. No se muestra ningún límite ni semáforo.

**`Marked`** resalta los marcadores. Es una función local, pura y de servidor. Usa una expresión **sin** el indicador `g` para no compartir `lastIndex` con `MARKER` de `honesty.ts`:

```tsx
const MARKER_SPLIT = /(\[[^[\]\d]{2,80}\])/;   // misma forma que MARKER, con grupo de captura
function Marked({ text }: { text: string }) {
  return text.split(MARKER_SPLIT).map((part, i) =>
    i % 2 === 1
      ? <mark key={i} className="rounded-sm bg-amber-100 px-0.5 font-medium text-amber-900 ring-1 ring-amber-300/70 ring-inset [box-decoration-break:clone]">{part}</mark>
      : part);
}
```

El texto del marcador conserva los corchetes. `hasMarkers` se calcula con la misma expresión sobre los asuntos y los cuerpos.

**Columna lateral:**

1. **«Datos por confirmar»** (solo si hay `estimates`): `Card title="Datos por confirmar" description="Valores que la IA estimó. Compruébalos antes de enviar."`, con `<ul className="flex flex-col gap-3 text-sm/5">`. Cada `li` lleva `<p className="font-medium text-slate-900">Mensaje {e.position}: {e.value}</p>` y debajo `<p className="text-[13px]/5 text-slate-600">{e.reason}</p>`.
2. **«Cómo usarla»** (siempre): `Card title="Cómo usarla"`, con una `<ul className="list-disc pl-5 text-[13px]/5 text-slate-700 flex flex-col gap-1.5">`:
   - «Canal preferido: {WhatsApp|Email}.»
   - Solo si hay contra entrega: «Pago contra entrega: el primer mensaje pide confirmar el pedido y la dirección por WhatsApp.»
   - «La aplicación no envía mensajes ni programa envíos.»
   - «Cambia los textos a tu voz antes de usarlos.»

   El canal preferido se deduce con `followupChannels({ type, cashOnDelivery })`: no se inventa.

**Estados:**

| Estado | Qué se ve |
|---|---|
| Con secuencia | Lo descrito arriba |
| Sin secuencia (`sequence === null`) | `PageHeader` con el mismo título, sin `meta` ni `description`, y `EmptyState icon={MessagesSquare}` con: `title`: «Aún no hay secuencia de seguimiento»; `description`: «Se genera al final de «Crear embudo con IA», en el paso «Seguimiento»: 5 mensajes en borrador para copiar. La aplicación no los envía.»; `action`: `LinkButton variant="secondary" href={/productos/${id}}` «Volver al producto» y, si la persona tiene `data:write` y `ai:run` y el producto no está archivado, `LinkButton href={/embudos/nuevo?producto=${id}}` «Crear embudo con IA» (con `Sparkles`). No se muestra el aviso ámbar: no hay nada que enviar |
| JSON inválido (`messages === null`) | Cabecera completa y aviso ámbar. En lugar de la tarjeta «Mensajes», `EmptyState bare` dentro de una `Card`: «Secuencia no disponible» y «La secuencia guardada no tiene el formato esperado y no se puede mostrar.» |
| Sin estimaciones | No aparece «Datos por confirmar» |
| Sin marcadores | El aviso ámbar sin su tercera línea |
| Simulada | `SimulatedBadge` en `meta`. El «(simulado)» se ve en los cuerpos |
| Producto de otra organización | 404 (`orNotFound`). Sin interfaz propia |
| Hover / foco / copiado / error | Los de `CopyButton`. Los `mark` no son interactivos |
| Cargando | No aplica (servidor). Si hubiera `loading.tsx` en `(app)`, se usa el existente |

**Enlace desde la ficha del producto** (`/productos/[id]`). Si `latestSequenceSummary` no es `null`, se muestra en `actions` un `LinkButton variant="secondary"` con el icono `MessagesSquare` y el texto «Secuencia de seguimiento»:

- va delante de «Editar»;
- se muestra también a quien no tiene `data:write`: `actions` deja de depender solo de `canWrite`;
- en móvil lleva `max-sm:w-full` y va antes del botón «Crear embudo con IA», que sigue `order-last`.

### C-3. Casilla «Pago contra entrega» (`product-form-view.tsx`, sección «Proveedor y envío»)

Se añade un tercer `FieldGroup` tras «Plazo y origen del envío»:

```tsx
<div className={type === "PHYSICAL" ? undefined : "hidden"}>
  <FieldGroup label="Cobro">
    <div className="sm:col-span-2">
      <CheckboxField
        name="cashOnDelivery"
        label="Pago contra entrega"
        defaultChecked={product?.cashOnDelivery ?? false}
        hint="Marca esta casilla si cobras al entregar. La secuencia de seguimiento empezará con una confirmación del pedido por WhatsApp."
      />
    </div>
  </FieldGroup>
</div>
```

- Se oculta con `hidden`, sin desmontarlo, igual que `shippingCost`. Si alguien cambia a Físico, luego a Digital y vuelve a Físico, la casilla conserva su valor. Si se envía en otro tipo, el servicio guarda `false` (CA-30).
- `CheckboxField` ya es un interruptor (`role="switch"`), con `aria-describedby` hacia la ayuda y el anillo de foco `peer-focus-visible:ring-brand-500`.
- Para el objetivo táctil en móvil, la etiqueta (`label htmlFor`) es clicable y amplía la zona. Como el interruptor mide 20 × 36 px, el envoltorio lleva `py-2.5 sm:py-0`, de modo que la fila alcanza 40 px sin tocar `form.tsx`.
- **Estados:** apagado (por defecto en productos nuevos); encendido (`bg-brand-600`; los importados de Dropi llegan encendidos); foco visible; error de validación (no aplica: es booleano); oculto (Digital o Servicio).
- **Ficha del producto (opcional, bajo coste):** en `meta`, si el producto es PHYSICAL y tiene `cashOnDelivery`, `<Badge>Pago contra entrega</Badge>`. Así la persona ve que el producto importado ya lo trae.

### C-4. Paso 8 «Seguimiento» en `/productos/[id]/pagina-ia/[flowId]`

**`StepList`.** No requiere cambios de marcado: el paso sale de `flow.steps` con `label("salesPageFlowStep","sequence")` = «Seguimiento». Los mensajes del servicio se muestran tal cual:

- en ejecución: «Trabajando…»;
- al terminar: «Secuencia en borrador de 5 mensajes (canal preferido: WhatsApp). No se envía: cópiala desde la ficha del producto.»;
- en un flujo antiguo: «Flujo anterior al paso «Seguimiento»: no incluye la secuencia de mensajes.»

«Ver ejecución» enlaza con la ejecución del agente, como en los demás pasos. La descripción de la tarjeta («8 pasos · …») se calcula sola.

**`StatusPanel`, éxito.** En las dos ramas (embudo y página única):

- **Texto**, si existen la campaña y la secuencia, sustituye al párrafo actual de la campaña: «También están listas la campaña en borrador «{nombre}» con {N} {variante|variantes} de anuncio, publicación y email, y una secuencia de seguimiento de 5 mensajes. No tienen presupuesto, no se activan y no se envían solas.»
- **Solo secuencia** (caso raro): «También está lista una secuencia de seguimiento de 5 mensajes en borrador. No se envía sola.»
- **Solo campaña:** el texto actual, sin cambios.
- **Botones:** `<LinkButton variant="secondary" href={/productos/${flow.productId}/seguimiento} className="no-underline!">Revisar la secuencia</LinkButton>`, tras «Revisar la campaña».
- El contenedor pasa a `mt-3 flex flex-wrap gap-2 max-sm:flex-col max-sm:[&>.btn]:w-full`: en móvil son 3 o 4 botones apilados a lo ancho, de 40 px.

**`FAILED_RESUME_NOTE.sequence`:** «Las páginas y la campaña ya están creadas. Al reanudar solo se redacta la secuencia; no se guardó ninguna.»

**`Detalles`:** fila nueva tras «Campaña».

```tsx
<Detail term="Seguimiento">
  {flow.sequence ? (
    <>
      <Link className="font-medium text-brand-700 hover:underline" href={`/productos/${flow.productId}/seguimiento`}>Secuencia en borrador</Link>
      <span className="text-slate-500"> · {flow.sequence.messages} mensajes</span>
    </>
  ) : stepOf(flow, "sequence").status === "SKIPPED" ? "No incluida en este flujo" : "Se creará en el paso Seguimiento"}
</Detail>
```

**`liveSummary`:** no cambia. Ya anuncia «Paso 8 de 8, Seguimiento: en curso.».

## Responsive

| Ancho | `/campanas/[id]` (Anuncio gancho) | `/productos/[id]/seguimiento` | Formulario del producto | Flujo |
|---|---|---|---|---|
| **390 px** | Una columna. La tarjeta es la primera tras «Ruta de la campaña». En la cabecera, las insignias pasan bajo el título (`flex-wrap`). `DescriptionList` en una columna. En cada variación, «Copiar texto» bajo el hook y «Copiar prompt» bajo el `<pre>`, a lo ancho y con 40 px. El `<pre>` hace `whitespace-pre-wrap break-words` y no provoca scroll horizontal | El aviso ámbar arriba. La línea de tiempo conserva el nodo de 32 px y el conector, y el contenido ocupa el resto. Las insignias de canal y el momento pasan a la segunda línea. El pie de cada mensaje se apila: «Copiar» a lo ancho y el recuento debajo. La columna lateral («Datos por confirmar» y «Cómo usarla») va **después** de los mensajes | «Cobro» en una columna. Fila del interruptor de 40 px | Botones del panel de éxito apilados a lo ancho. «Detalles» en una columna |
| **768 px** | Una columna (`xl:` aún no aplica): la tarjeta ocupa todo el ancho. `DescriptionList` en 2 columnas (`sm:`). Los botones de copia en la cabecera de su bloque, con 32 px | Una columna (`lg:` aún no aplica). El pie de cada mensaje en fila: recuento a la izquierda y «Copiar» a la derecha | `FieldGroup` en 2 columnas, con la casilla a lo ancho (`sm:col-span-2`) | Los botones en fila con `flex-wrap`. «Detalles» en 2 columnas (`md:max-lg:grid-cols-2`) |
| **1440 px** | La tarjeta en la columna izquierda (`xl:col-span-2`, unos 820 px). Las variaciones van **apiladas, no en 3 columnas**: cada prompt necesita ancho para leerse | Rejilla `lg:grid-cols-[minmax(0,1fr)_18rem]`, con los mensajes a la izquierda y la columna lateral a la derecha. El cuerpo de los mensajes no supera unos 75 caracteres por línea (`max-w-prose` en el `<p>`) | Columna lateral de la sección (`@3xl:grid-cols-[14rem_…]`) y campos a la derecha | «Progreso» y «Detalles» lado a lado (`lg:grid-cols-[…_20rem]`) |

## Accesibilidad

- **Contraste AA:**
  - el texto amber-900 sobre amber-100 de `<mark>` da ≈ 9:1;
  - amber-800 sobre amber-50 da ≈ 7:1;
  - las notas sobre `slate-50` van en `slate-600` (≈ 6,9:1), no en `slate-500`;
  - las insignias de `Badge` ya cumplen (blue-700/blue-50 y emerald-700/emerald-50 ≥ 4,5:1).
- **No depender del color:**
  - el canal se nombra en texto («Email», «WhatsApp»);
  - el ángulo es una insignia con palabras;
  - los marcadores conservan los corchetes y `<mark>` se anuncia como resaltado en NVDA y VoiceOver;
  - «Copiado» cambia el texto, no solo el icono;
  - el aviso ámbar tiene un título explícito.
- **Semántica y nombres:**
  - el anuncio tiene un `<ol>` de variaciones y cada `li` lleva `aria-labelledby` hacia «Variación N · Ángulo»;
  - la secuencia tiene un `<ol aria-label="Mensajes de la secuencia">`, y cada `li` lleva `aria-labelledby` hacia un `h2` con «Mensaje N de 5: Propósito» (prefijo `sr-only`);
  - el número visual del nodo es `aria-hidden`;
  - jerarquía: `h1` en la página, `h2` en la tarjeta (`Card`), `h3` «Variaciones» y `h4` por variación. En la secuencia, los títulos de los mensajes son `h2` dentro de la tarjeta «Mensajes»; si se quiere estricta, `h3`.
  - el prompt va en `lang="en"`.
- **Copia:**
  - `CopyButton` anuncia por su región `role="status"` un `copiedMessage` específico: «Texto de la variación 2 copiado al portapapeles», «Prompt de la variación 2 copiado al portapapeles» o «Mensaje 3 copiado al portapapeles»;
  - las etiquetas visibles son las exactas («Copiar texto», «Copiar prompt» y «Copiar») y su propósito se entiende por su `li` con nombre;
  - si falla, «No se pudo copiar. Selecciona el texto y cópialo a mano.», con `select-all` en el `<pre>`.
- **Avisos fijos:** sin `role="status"` ni `alert` (D-2). Se leen en el orden normal.
- **Foco visible:**
  - todos los botones y enlaces nuevos usan el anillo de `.btn` o `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500`;
  - el `<pre>` con scroll lleva `tabIndex={0}` y el contorno;
  - el interruptor usa `peer-focus-visible:ring-2`.
- **Objetivos táctiles:**
  - `.btn` y `.btn-sm` miden `min-h-10` por debajo de `sm`;
  - el enlace «Ver ejecución» lleva `inline-flex min-h-10 items-center sm:min-h-0`;
  - la fila del interruptor «Pago contra entrega» lleva `py-2.5 sm:py-0`.
- **Movimiento:** nada nuevo se anima.

## Antes / después

**`/campanas/[id]` (390 px), campaña creada por el flujo:**

```
ANTES                               DESPUÉS
┌──────────────────────────┐        ┌──────────────────────────┐
│ ‹ Campañas               │        │ ‹ Campañas               │
│ Campaña X     (Borrador) │        │ Campaña X     (Borrador) │
│ ⓘ No publica anuncios…   │        │ ⓘ No publica anuncios…   │
│ Ruta de la campaña       │        │ Ruta de la campaña       │
│ Enlace con UTM           │        │ 📣 Anuncio gancho        │
│ Variantes de contenido   │        │ (IA simulada)(Video corto)│
│  A — beneficio …         │        │ ⓘ Borrador: la aplicación│
│  B — …                   │        │   no publica anuncios…   │
└──────────────────────────┘        │ Formato   Video corto    │
                                    │ Proporción 9:16 · …      │
                                    │ Texto principal …        │
                                    │ Titular … / CTA …        │
                                    │ ┌ Variación 1 (Dolor) ─┐ │
                                    │ │ hook…                │ │
                                    │ │ [ Copiar texto     ] │ │
                                    │ │ PRIMEROS 3 SEGUNDOS  │ │
                                    │ │ ┌ Imagen sug. · 9:16┐│ │
                                    │ │ │ <pre> …--ar 9:16  ││ │
                                    │ │ │ [ Copiar prompt  ]││ │
                                    │ └──────────────────────┘ │
                                    │ Variación 2 · 3 …        │
                                    │ Enlace con UTM           │
                                    │ Variantes de contenido   │
                                    └──────────────────────────┘
```

**`/productos/[id]/seguimiento` (390 px):**

```
ANTES: la ruta no existe.           DESPUÉS
                                    ┌──────────────────────────┐
                                    │ ‹ Producto X             │
                                    │ Secuencia de seguimiento │
                                    │ (● Borrador)(IA simulada)│
                                    │ Físico · Pago contra ent.│
                                    │ ┌ ⚠ Borrador: la apli- ─┐│
                                    │ │ cación no envía estos  ││
                                    │ │ mensajes. Envíalos solo││
                                    │ │ a contactos con consen-││
                                    │ │ timiento. Completa los ││
                                    │ │ [corchetes]…           ││
                                    │ └────────────────────────┘│
                                    │ (1) Confirmación del ped.│
                                    │  │ (WhatsApp) Inmediato  │
                                    │  │ ┌──────────────────┐  │
                                    │  │ │ Hola … confirma  │  │
                                    │  │ │ tu ▓[dirección]▓ │  │
                                    │  │ │ [   Copiar     ] │  │
                                    │  │ └──────────────────┘  │
                                    │ (2) Envío (Email) Día 1  │
                                    │  │ Asunto: …             │
                                    │ … (3) (4) (5)            │
                                    │ Datos por confirmar      │
                                    │ Cómo usarla              │
                                    └──────────────────────────┘

Vacío:  ┌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┐
        ╎            (💬)                           ╎
        ╎ Aún no hay secuencia de seguimiento        ╎
        ╎ Se genera al final de «Crear embudo con    ╎
        ╎ IA», en el paso «Seguimiento»: …           ╎
        ╎ [Volver al producto] [✦ Crear embudo con IA]╎
        └╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┘
```

**Formulario del producto, «Proveedor y envío» (Físico):**

```
ANTES                                   DESPUÉS
Origen · Proveedor · o crea uno · SKU   Origen · Proveedor · o crea uno · SKU
PLAZO Y ORIGEN DEL ENVÍO                PLAZO Y ORIGEN DEL ENVÍO
Plazo mín. · Plazo máx. · País          Plazo mín. · Plazo máx. · País
                                        COBRO
                                        (●○) Pago contra entrega
                                             Marca esta casilla si cobras al entregar. La secuencia
                                             de seguimiento empezará con una confirmación del pedido
                                             por WhatsApp.
(Digital: sección oculta. Servicio: «Proveedor» sin el grupo «Cobro».)
```

**Flujo terminado (1440 px):**

```
ANTES                                            DESPUÉS
✓ Embudo creado en borrador · 3 páginas          ✓ Embudo creado en borrador · 3 páginas
  … También está lista la campaña …                … También están listas la campaña … y una
  [Abrir el embudo] [Revisar la campaña]             secuencia de seguimiento de 5 mensajes …
                                                   [Abrir el embudo] [Revisar la campaña] [Revisar la secuencia]
Progreso (7 pasos)        Detalles               Progreso (8 pasos)         Detalles
 ✓ Oferta … ✓ Campaña      Campaña: X             ✓ Oferta … ✓ Campaña       Campaña: X · 2 variantes
                                                  ✓ Seguimiento              Seguimiento: Secuencia en
                                                    Secuencia en borrador…   borrador · 5 mensajes
```

## Comprobaciones para QA (paso 5)

1. **`/campanas/[id]`:**
   - con `adKit` de imagen (4:5) y de video (9:16): el bloque «Primeros 3 segundos» solo aparece en video;
   - «Copiar prompt» pega exactamente `imagePrompt`, y «Copiar texto» pega el hook, el texto principal, el titular y el CTA separados por líneas en blanco;
   - una campaña sin `adKit` no muestra la tarjeta.
2. **`/productos/[id]/seguimiento`:**
   - los 5 mensajes están en orden y el asunto solo aparece en email;
   - los `[…]` están resaltados y se copian con sus corchetes;
   - se ve el aviso ámbar;
   - el estado vacío y el de JSON inválido funcionan;
   - un producto de otra organización da 404.
3. **Formulario:**
   - la casilla solo es visible en Físico;
   - al guardar un Digital con ella marcada antes, se persiste `false`.
4. **Flujo:**
   - se ven el paso 8 y la fila «Seguimiento», con sus 3 estados;
   - aparece «Revisar la secuencia»;
   - se muestra la nota de reanudación del paso `sequence`.
5. **Teclado y lector:**
   - Tab recorre «Copiar texto», el `<pre>` y «Copiar prompt» de cada variación;
   - al copiar se anuncia el `copiedMessage` específico;
   - no hay scroll horizontal a 390 px.
