# Diseño UX: order bump, upsell y downsell (fase 4 del embudo PAS)

Fecha: 2026-11-09 · Paso 3 (diseño UX/UI) · Entradas: [`01-especificacion.md`](./01-especificacion.md) y [`02-arquitectura.md`](./02-arquitectura.md), incluidos los ajustes A-1 a A-4. Reutiliza `CopyButton` (fase 2, C-6) y `SuggestedImage` con `title`, `note` y `copiedMessage` (fase 3, C-1).

Alcance:

- tarjeta «Ofertas complementarias» en `/ofertas/[id]` (`complementary-offers.tsx`);
- páginas públicas `UPSELL` y `DOWNSELL` (`sales-page-view.tsx`), con la sección `DECLINE`, en los 5 temas;
- sección `DECLINE` en el editor (`/paginas/[id]`);
- paso «extras» en `/productos/[id]/pagina-ia/[flowId]`, y enlace en `/productos/[id]`.

## Capturas

No se hicieron. `.local/capturas/capturar.mjs` sigue sin existir (no hay carpeta `.local/capturas`), y la tarjeta y las páginas son nuevas. El diagnóstico sale de leer:

- `src/app/(app)/ofertas/[id]/page.tsx` y `ofertas/status-badge.tsx`;
- `src/components/sales-page-view.tsx` y `server/modules/sales-pages/design.ts` (`THEMES`);
- `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx`;
- `src/components/ui.tsx`, `form.tsx`, `copy-button.tsx` y `paginas/[id]/suggested-image.tsx`.

En QA (paso 5) hay que capturar a 390, 768 y 1440 px:

- `/ofertas/<id>` en 4 estados: con las 3 complementarias en borrador, con alguna aprobada, sin complementarias y archivada;
- `/vista-previa/paginas/<upsell>` con los temas `claro` y `oscuro`;
- `/p/<org>/<downsell>` publicado, si se llega a publicar;
- `/productos/<id>/pagina-ia/<flowId>` terminado.

## Diagnóstico (del código actual)

| # | Dónde | Problema | Decisión |
|---|---|---|---|
| P-1 | `/ofertas/[id]`, `Stat` «Precio propuesto» y tarjeta «Cambios pendientes» | Hoy el precio sin aprobar se distingue solo por la etiqueta del `Stat` y por la insignia «Propuesta IA». Si las 3 complementarias usaran el mismo patrón, quedarían 4 precios casi iguales en pantalla | El precio de cada complementaria va en una **caja de precio** con 3 formas distintas: borde discontinuo (propuesto o sin aprobar) y borde continuo con icono (aprobado), además de etiqueta e insignia. No depende solo del color |
| P-2 | `OfferStatusBadge` | Usa `APPROVED` = azul y `PUBLISHED` = verde. Si la complementaria aprobada fuera verde, en la misma pantalla «Aprobada» tendría dos colores | `ComplementaryStatusBadge` usa los tonos de `OfferStatusBadge`: `DRAFT` gris, `PENDING_APPROVAL` amarillo, `APPROVED` azul y `ARCHIVED` gris, con `dot` |
| P-3 | `/ofertas/[id]`, rejilla `xl:grid-cols-3` | La columna derecha (`Acciones`, `Nombre interno`) es estrecha. Tres ofertas con formularios no caben ahí | La tarjeta va en la **columna izquierda**, justo después de «Versión vigente» (la oferta principal, de la que dependen) |
| P-4 | `Notice` | Siempre lleva `role="status"`. Un aviso fijo se anunciaría como un cambio de estado (D-2 de la fase 3) | Los avisos fijos usan las clases de `Notice` en un `div` sin `role` |
| P-5 | `sales-page-view.tsx`, `StickyBuyBar` | En móvil, la barra fija mantiene siempre visible el botón de compra. En una página de upsell, «Sí» estaría siempre a mano y «No, gracias» solo al final. Es una presión asimétrica | En `UPSELL` y `DOWNSELL` no se pinta `StickyBuyBar`. Las páginas son cortas y la decisión, con sus dos opciones, queda junta en un solo bloque |
| P-6 | `sales-page-view.tsx`, `CtaButton` | Todas las acciones son botones de acento grandes. Pintar `DECLINE` con el caso `default` daría un segundo botón igual | `case "DECLINE"` propio: un enlace de texto subrayado, del color `theme.muted`, sin icono ni fondo, en la misma franja que el precio |
| P-7 | Páginas tras el checkout | La app no sabe si la persona compró. Un «¡Gracias por tu compra!» sería una afirmación sin datos | Ningún texto fijo afirma que hubo compra. La antesala es neutra: «Antes de terminar» (upsell) y «Una opción más sencilla» (downsell) |
| P-8 | Flujo, `StatusPanel` (éxito) | Ya tiene 3 botones. Con el 4.º, en escritorio la fila se alarga | Se mantiene `flex-wrap` y en móvil se apilan a lo ancho (`max-sm:flex-col`, ya existente). El orden sigue el recorrido del cliente |
| P-9 | `CopyButton` | El nombre accesible es el texto visible | El contexto lo da el `li` con encabezado propio, y `copiedMessage` dice qué se copió |

## Principios de esta iteración

1. **El precio dice de dónde viene.** Cada precio lleva su origen en texto: «Precio propuesto (IA)», «Precio sin aprobar» o «Precio aprobado». La forma de la caja refuerza la diferencia, sin depender del color.
2. **Decir que no es igual de fácil y digno.** «No, gracias» es menos prominente que «Sí, lo quiero», pero tiene el mismo tamaño de texto que el cuerpo, contraste AA, un objetivo táctil de 44 px y la misma franja que el precio. Nunca se esconde, nunca culpa y nunca es rojo.
3. **Nada sale sin una persona.** El texto copiable, la página y su botón de compra solo muestran el precio aprobado. Lo que falta se dice en la propia fila: «Disponible al aprobar» o «Sin enlace todavía».
4. **Mismo esqueleto para las tres.** Order bump, upsell y downsell comparten anatomía. Solo cambia el bloque propio de cada tipo: el texto del checkout en el bump y la página en el upsell y el downsell.
5. **Componentes existentes.** `Card`, `Badge`, `SimulatedBadge`, `DescriptionList`, `EmptyState`, `LinkButton`, `ActionForm`, `SubmitButton`, `TextField`, `TextAreaField`, `Disclosure`, `CopyButton` y `SuggestedImage`. No hay tokens nuevos ni cambios en `ui.tsx`, `form.tsx` o `globals.css`.

## Tokens

No hay tokens nuevos. Paleta `brand` y `slate` de la app; en las páginas públicas, `THEMES` y `--accent`.

| Uso | Clases |
|---|---|
| Caja de una complementaria | `rounded-xl border border-slate-200 bg-white p-4 sm:p-5` |
| Caja de una complementaria archivada | `rounded-xl border border-slate-200 bg-slate-50/70 p-4` |
| Título de tipo (`h3`) | `text-sm/5 font-semibold text-slate-900` |
| Ayuda del tipo | `text-[13px]/5 text-slate-600` |
| Nombre de la oferta | `text-[15px]/6 font-medium text-balance text-slate-900 break-words` |
| Antetítulo de campo | `text-xs/5 font-medium text-slate-500` (el `dt` de `DescriptionList`) |
| **Caja de precio: propuesto o sin aprobar** | `rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2.5` |
| **Caja de precio: aprobado** | `rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2.5` + icono `BadgeCheck` `h-4 w-4 text-blue-600` |
| Importe sin aprobar | `text-base/6 font-medium tabular-nums text-slate-700` |
| Importe aprobado | `text-lg/7 font-semibold tabular-nums text-slate-900` |
| Superficie del texto del checkout | `rounded-lg border border-slate-200 bg-slate-50/70 p-3.5` (la de «Imagen sugerida») |
| Aviso fijo neutro | `flex gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-[13px]/5 text-slate-700` + `Info` `h-4 w-4 text-slate-500` |
| Aviso en línea (regla) | `flex items-start gap-2 text-[13px]/5 text-amber-900` + `TriangleAlert` `mt-0.5 h-4 w-4 text-amber-600` + `sr-only` «Aviso: » |
| Foco (app) | El de `.btn` y el global: `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500` |
| Espaciado | `gap-4` entre complementarias; `gap-3` dentro; `gap-2` entre insignias y botones |
| Radios | `rounded-xl` cajas, `rounded-lg` superficies internas, `rounded-card` avisos |

**Etiquetas** (`lib/labels.ts`, textos exactos):

| Clave | Valores |
|---|---|
| `complementaryOfferKind` | ORDER_BUMP «Order bump» · UPSELL «Upsell» · DOWNSELL «Downsell» |
| `complementaryOfferStatus` | DRAFT «Borrador» · PENDING_APPROVAL «Pendiente de aprobación» · APPROVED «Aprobada» · ARCHIVED «Archivada» |
| `salesPageKind` | UPSELL «Upsell» · DOWNSELL «Downsell» |
| `sectionType` | DECLINE «Rechazo» |
| `salesPageFlowStep` | extras «Ofertas complementarias» |
| `approvalEntityType` (si existe el mapa) | ComplementaryOffer «Oferta complementaria» |

**Ayuda fija por tipo** (`KIND_HELP`, bajo el título):

- Order bump: «Casilla en tu checkout, junto al producto principal. Se usa con el producto.»
- Upsell: «Página después de la compra: el siguiente paso lógico, de mayor valor.»
- Downsell: «Solo se muestra si rechazan el upsell: más simple y más barato.»

## Especificación por componente

### C-1. `ComplementaryOffersCard` (`src/app/(app)/ofertas/[id]/complementary-offers.tsx`, componente de servidor)

**Ubicación:** columna izquierda de `/ofertas/[id]`, después de «Versión vigente» y antes de «Cambios pendientes». Lleva `id="complementarias"` y `scroll-mt-24`, porque el destino de los enlaces es `#complementarias`.

**Datos:**

- `listComplementaryOffers(tenant, offer.id)` (incluye `copyText`, `warnings` y `page`);
- `orderBumpRange` del precio vigente, expuesto por el servicio en la vista como `bumpRange: { min, max, currency } | null`;
- `autoApprove = mode.effective && mode.switches.autoApproveOffers` (`getSoleOwnerSettings`, el servicio que ya usa `/admin`);
- `canWrite = can(tenant, "data:write")` y `canDecide = can(tenant, "approvals:decide")`.

**Anatomía (1440 px, columna de unos 860 px):**

```
┌ ⧉ Ofertas complementarias                                       [IA simulada] ┐
│ Checkout → Upsell → Downsell (solo si rechazan el upsell)                      │
│ ⓘ La aplicación no cobra: los botones llevan a tu enlace de pago. Configura    │
│   tu checkout para que, tras la compra, lleve a la página de upsell.           │
│ ┌ Order bump  (● Aprobada)                                                  ┐ │
│ │ Casilla en tu checkout, junto al producto principal. Se usa con el…       │ │
│ │ Plantillas de seguimiento semanal                                         │ │
│ │ ┌ ✓ Precio aprobado ────────────┐  Rango recomendado: 20.000 – 60.000 COP │ │
│ │ │ 39.000 COP  · aprobado 09/11  │  (10–30 % del precio principal)         │ │
│ │ └───────────────────────────────┘                                         │ │
│ │ Qué incluye             Por qué complementa                               │ │
│ │ …                       …                                                 │ │
│ │ ┌ Texto de la casilla del checkout ──────── [⧉ Copiar texto del checkout]┐│ │
│ │ │ ☐ Añade las plantillas                                                 ││ │
│ │ │   Ordena tu semana desde el primer día.                                ││ │
│ │ │   Sí, añade Plantillas de seguimiento semanal por 39.000 COP           ││ │
│ │ └────────────────────────────────────────────────────────────────────────┘│ │
│ │ ┌ ▣ Imagen sugerida · 1:1 ─────────────────────── [⧉ Copiar prompt] ┐    │ │
│ │ Enlace de pago o de pedido (https)  [https://…            ] [Guardar]    │ │
│ │ ▸ Editar precio    ▸ Editar textos                         [Archivar]    │ │
│ └───────────────────────────────────────────────────────────────────────────┘ │
│ ┌ Upsell  (● Borrador)  (Propuesta IA)                                      ┐ │
│ │ …                                                                         │ │
│ │ ┌ Precio propuesto (IA) ┄┄┄┄┄┄┄┄┐  No se usa en ninguna página hasta que  │ │
│ │ ┆ 450.000 COP                   ┆  se apruebe.                            │ │
│ │ └┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┘                                         │ │
│ │ Página  «Mentoría de 4 semanas»  (● Borrador)  [✎ Editar página] [Vista completa ↗]│
│ │ ⚠ El botón «Sí, lo quiero» no tiene enlace todavía.                        │ │
│ │ Enlace de pago o de pedido (https)  [https://…            ] [Guardar]    │ │
│ │ [Aprobar]   ▸ Editar precio   ▸ Editar textos                [Archivar]   │ │
│ └───────────────────────────────────────────────────────────────────────────┘ │
│ ┌ Downsell … ┐                                                                 │
│ ▸ Archivadas (1)                                                               │
└────────────────────────────────────────────────────────────────────────────────┘
```

**Cabecera:**

```tsx
<Card
  icon={Layers}
  title="Ofertas complementarias"
  description="Checkout → Upsell → Downsell (solo si rechazan el upsell)"
  actions={<SimulatedBadge simulated={items.some((c) => c.simulated)} />}
  className="scroll-mt-24"
>
```

El `id="complementarias"` va en un `div` que envuelve la `Card`, porque `Card` no admite `id`. El `ui.tsx` no cambia.

**Aviso fijo** (sin `role`, siempre visible si hay alguna complementaria):

```tsx
<p className="flex gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-[13px]/5 text-slate-700">
  <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" strokeWidth={ICON_STROKE} />
  La aplicación no cobra: los botones llevan a tu enlace de pago. Configura tu checkout para que, tras la compra, lleve a la página de upsell.
</p>
```

**Lista:** `<ul aria-label="Ofertas complementarias" className="mt-4 flex flex-col gap-4">`. El orden es fijo (ORDER_BUMP, UPSELL, DOWNSELL) y solo incluye las no archivadas. Si falta un tipo, su lugar lo ocupa una línea `text-[13px]/5 text-slate-600`: «Sin {order bump|upsell|downsell} activo.».

#### C-1.1 `ComplementItem` (`li`)

```tsx
<li id={`complementaria-${kind.toLowerCase()}`} aria-labelledby={`co-${c.id}`} className="flex min-w-0 flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
  <div className="flex flex-wrap items-center gap-2">
    <h3 id={`co-${c.id}`} className="text-sm/5 font-semibold text-slate-900">{label("complementaryOfferKind", c.kind)}</h3>
    <ComplementaryStatusBadge status={c.status} />
    {c.priceProposed && c.status !== "APPROVED" ? <Badge tone="purple">Propuesta IA</Badge> : null}
    <SimulatedBadge simulated={c.simulated} />
  </div>
  <p className="-mt-2 text-[13px]/5 text-slate-600">{KIND_HELP[c.kind]}</p>
  <p className="text-[15px]/6 font-medium text-balance break-words text-slate-900">{c.name || "—"}</p>
  <PriceBlock c={c} bumpRange={c.kind === "ORDER_BUMP" ? bumpRange : null} />
  {c.warnings.length ? <ul className="flex flex-col gap-1">{c.warnings.map((w) => <WarningLine key={w} text={w} />)}</ul> : null}
  <DescriptionList items={[
    { term: "Qué incluye", value: <span className="whitespace-pre-wrap break-words">{c.includes || "—"}</span> },
    { term: c.kind === "DOWNSELL" ? "Por qué complementa y en qué se diferencia del upsell" : "Por qué complementa la oferta principal", value: <span className="whitespace-pre-wrap break-words">{c.rationale || "—"}</span> },
  ]} />
  {c.kind === "ORDER_BUMP" ? <BumpCheckoutText c={c} /> : <ComplementPageRow c={c} />}
  {c.kind === "ORDER_BUMP" ? <SuggestedImage … /> : null}
  {canWrite && !offerArchived ? <ComplementForms c={c} autoApprove={autoApprove} canDecide={canDecide} /> : <ReadOnlyLink c={c} />}
</li>
```

`ComplementaryStatusBadge`: `<Badge dot tone={{ DRAFT: "gray", PENDING_APPROVAL: "yellow", APPROVED: "blue", ARCHIVED: "gray" }[status]}>{label("complementaryOfferStatus", status)}</Badge>`.

#### C-1.2 `PriceBlock` (precio propuesto frente a aprobado)

Fila: `flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4`. Caja de precio a la izquierda (`sm:min-w-56`) y nota a la derecha (`text-[13px]/5 text-slate-600`).

| Estado | Etiqueta (`text-xs/5 font-medium`) | Caja | Importe | Nota a la derecha |
|---|---|---|---|---|
| `priceProposed` y no `APPROVED` | «Precio propuesto (IA)» (`text-violet-700`) | discontinua | `formatMoney(price)`, importe sin aprobar | «No se usa en ninguna página hasta que se apruebe.» + `priceNote` en una segunda línea (si existe) |
| `!priceProposed` y no `APPROVED` | «Precio sin aprobar» (`text-slate-600`) | discontinua | `formatMoney(price)`, importe sin aprobar | «Lo fijó una persona. No se usa en ninguna página hasta que se apruebe.» |
| `PENDING_APPROVAL` (cualquiera de los anteriores) | igual que el caso que corresponda | igual | igual | Al final: «Esperando aprobación.» + enlace `Ver en Aprobaciones` → `/aprobaciones` |
| `APPROVED` | «Precio aprobado» (`text-blue-800`) + `BadgeCheck` | continua azul | `formatMoney(approvedPrice)`, importe aprobado | «Aprobado el {formatDate(approvedAt)}.» |
| `ARCHIVED` | «Precio» | ninguna (texto plano) | `formatMoney(approvedPrice ?? price)` en `text-slate-600` | — |

Solo en el bump, bajo la nota: «Rango recomendado: {min} – {max} {moneda} (10–30 % del precio principal).» Sin `bumpRange` (la oferta principal no tiene versión aprobada): «Rango recomendado: desconocido (falta un precio principal aprobado).».

La etiqueta del origen siempre es texto visible. Para lectores de pantalla, la caja es un `<p>` con la etiqueta y el importe en el mismo nodo: «Precio propuesto (IA): 450.000 COP».

#### C-1.3 `BumpCheckoutText` (solo ORDER_BUMP)

```tsx
<section aria-labelledby={`bump-${c.id}`} className="flex flex-col gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
  <div className="flex flex-wrap items-center justify-between gap-2">
    <h4 id={`bump-${c.id}`} className="text-sm font-semibold text-slate-900">Texto de la casilla del checkout</h4>
    {c.copyText ? <span className="hidden sm:block"><CopyButton text={c.copyText} label="Copiar texto del checkout" copiedMessage="Texto del order bump copiado al portapapeles" /></span> : null}
  </div>
  <div className="flex gap-3 rounded-md border border-slate-200 bg-white px-3 py-2.5">
    <span aria-hidden className="mt-0.5 size-4 shrink-0 rounded-[4px] ring-1 ring-slate-400 ring-inset" />
    <div className="min-w-0 text-sm/6">
      <p className="font-semibold break-words text-slate-900">{c.bumpHeadline || "—"}</p>
      <p className="break-words text-slate-700">{c.bumpValueLine || "—"}</p>
      {c.copyText ? <p className="mt-1 font-medium text-slate-900">{firstLine(c.copyText)}</p> : null}
    </div>
  </div>
  {c.copyText ? <div className="sm:hidden"><CopyButton … className="w-full" /></div> : (
    <p className="text-xs/5 text-slate-600">«Copiar texto del checkout» estará disponible al aprobar: el texto lleva el precio aprobado.</p>
  )}
</section>
```

El cuadrado es decorativo (`aria-hidden`) y sugiere la casilla sin ser un control. Se copia exactamente `orderBumpCopyText(c)`: el servicio devuelve `null` si la oferta no está aprobada, y entonces no se pinta el botón.

**Imagen del bump:**

```tsx
<SuggestedImage
  sectionId={`${c.id}-bump`}
  brief={c.imageBrief}
  prompt={c.imagePrompt}
  stale={false}
  title="Imagen sugerida · 1:1"
  note="Úsala en la casilla del checkout si tu plataforma admite imagen. Sin texto en la imagen."
  copiedMessage="Prompt de la imagen del order bump copiado al portapapeles"
/>
```

#### C-1.4 `ComplementPageRow` (UPSELL y DOWNSELL)

```tsx
<div className="flex flex-col gap-2 rounded-lg border border-slate-200 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
  <p className="flex min-w-0 flex-wrap items-center gap-2 text-sm/5">
    <span className="text-xs/5 font-medium text-slate-500">Página</span>
    <span className="truncate font-medium text-slate-900 max-sm:whitespace-normal">{c.page.title}</span>
    <Badge dot tone="gray">{label("salesPageStatus", c.page.status)}</Badge>
  </p>
  <div className="flex shrink-0 gap-2 max-sm:[&>.btn]:flex-1">
    <LinkButton size="sm" variant="secondary" href={`/paginas/${c.page.id}`}><Pencil aria-hidden />Editar página<span className="sr-only"> de {kindLabel}</span></LinkButton>
    <LinkButton size="sm" variant="ghost" href={`/vista-previa/paginas/${c.page.id}`} target="_blank">Vista completa ↗<span className="sr-only"> de la página de {kindLabel} (se abre en otra pestaña)</span></LinkButton>
  </div>
</div>
```

Debajo, si `!c.checkoutUrl`, una línea de aviso: «El botón «Sí, lo quiero» no tiene enlace todavía.».

Si `c.page` es `null` (la página se borró: `SetNull`), se muestra «Página: no disponible (se eliminó).» en `text-[13px]/5 text-slate-600`.

En el downsell, bajo la fila: «Solo se llega desde «No, gracias» del upsell.» (`text-xs/5 text-slate-600`).

#### C-1.5 `ComplementForms` (con `data:write` y la oferta principal no archivada)

Orden: primero el enlace (siempre visible), después la fila de acciones.

**Enlace de pago** (siempre visible, formulario propio; cambiarlo no reabre la aprobación):

```tsx
<ActionForm action={updateComplementAction.bind(null, c.id, offerId)} className="flex flex-col gap-2 sm:flex-row sm:items-end">
  {/* hidden: name, includes, rationale, price con los valores actuales */}
  <TextField name="checkoutUrl" type="url" inputMode="url" label="Enlace de pago o de pedido (https)" placeholder="https://…" defaultValue={c.checkoutUrl} className="min-w-0 flex-1" hint={CHECKOUT_HINT[c.kind]} />
  <SubmitButton variant="secondary" pendingText="Guardando…">Guardar enlace</SubmitButton>
</ActionForm>
```

`CHECKOUT_HINT`:

- ORDER_BUMP: «Opcional. Ningún botón lo usa: el order bump se configura dentro de tu checkout.»
- UPSELL y DOWNSELL: «Lo usa el botón «Sí, lo quiero» de su página. Solo enlaces https://.»

Si la página ya está publicada, el aviso es «La página está publicada: al cambiar el enlace tendrás que volver a solicitar su publicación.».

**Fila de acciones:** `flex flex-wrap items-start gap-2 border-t border-slate-200/80 pt-3`. En móvil, el botón principal ocupa todo el ancho (`max-sm:w-full`).

| Botón | Cuándo | Variante | Texto exacto | Confirmación | `pendingText` |
|---|---|---|---|---|---|
| Aprobar | `DRAFT` y `autoApprove` | `primary` | «Aprobar» | «Se aprobará el {tipo} «{name}» por {price} {moneda} con tu regla de dueño único. Queda registrado en Aprobaciones. ¿Continuar?» | «Aprobando…» |
| Pedir aprobación | `DRAFT` y sin `autoApprove` | `primary` | «Pedir aprobación» | — | «Enviando…» |
| — | `PENDING_APPROVAL` | `LinkButton secondary sm` | «Decidir en Aprobaciones» (`canDecide`) o «Ver en Aprobaciones» | — | — |
| Editar precio | no `ARCHIVED` | `Disclosure` | «Editar precio» | Si `APPROVED` o `PENDING_APPROVAL`: «Cambiar el precio devuelve el {tipo} a borrador y retira su aprobación. ¿Continuar?» | «Guardando…» |
| Editar textos | no `ARCHIVED` | `Disclosure` | «Editar textos» | Igual que «Editar precio» si está aprobada o pendiente | «Guardando…» |
| Archivar | no `ARCHIVED` | `ghost` (con `ml-auto` en `sm`) | «Archivar» | «¿Archivar el {tipo} «{name}»? Se cancela su solicitud pendiente. La página no se borra, pero no podrá publicarse.» | «Archivando…» |

Notas:

- Junto a «Pedir aprobación», en `text-xs/5 text-slate-600`: «La decide una persona OWNER o ADMIN en Aprobaciones.».
- Junto a «Aprobar»: «Regla de dueño único activa para ofertas.».
- En modo dueño único, «Aprobar» llama al mismo `submitComplementAction`, y el servicio decide (`sole-owner:v1`). La interfaz no decide nada. Si el servicio deja la solicitud pendiente (porque la regla cambió), el resultado se ve tras `revalidatePath`.

**Contenido de «Editar precio»:**

```tsx
<ActionForm action={…} confirmMessage={reopens ? CONFIRM_REOPEN : undefined} className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
  <TextField name="price" label={`Precio (${c.currency})`} inputMode="decimal" defaultValue={c.price} required className="sm:w-48"
    hint={c.kind === "ORDER_BUMP" ? `Recomendado: ${min} – ${max} ${cur}.` : c.kind === "UPSELL" ? `Debe ser mayor que el precio principal (${main}).` : `Debe ser menor que el upsell (${upsell}).`} />
  <SubmitButton variant="secondary">Guardar precio</SubmitButton>
</ActionForm>
```

La moneda no es editable: siempre es la de la oferta principal. Va en la etiqueta del campo.

**Contenido de «Editar textos»:**

- `TextField name="name"`, «Nombre», obligatorio;
- `TextAreaField name="includes"`, «Qué incluye», obligatorio, 3 filas;
- `TextAreaField name="rationale"`, «Por qué complementa la oferta principal», 3 filas;
- botón «Guardar textos».

El texto de la casilla del bump y los de la página no se editan aquí: los de la página se editan en el editor de la página.

**Solo lectura** (sin `data:write`, o la oferta principal archivada): no hay formularios. El enlace se muestra como `ExternalLink`, o «Sin enlace de pago».

#### C-1.6 Archivadas y estados de la tarjeta

- **Archivadas:** al final, `<details className="disclosure mt-4"><summary>Archivadas ({n})</summary>…</details>`, con cajas `bg-slate-50/70` y solo el título, el nombre y el precio. Sin acciones.
- **Vacío** (ninguna complementaria):

  ```tsx
  <EmptyState bare icon={Layers} title="Sin ofertas complementarias"
    description="Esta oferta aún no tiene ofertas complementarias. Se generan con «Crear embudo con IA» en el producto."
    action={<LinkButton variant="secondary" href={`/productos/${productId}`}>Ir al producto</LinkButton>} />
  ```

  Sin aviso fijo y sin `SimulatedBadge`.

| Estado | Qué se ve |
|---|---|
| Normal | Como en la anatomía |
| Hover y foco | Los de `.btn-*`, `summary` de `.disclosure` y el anillo global `outline-brand-500` |
| Activo | `active:` de `.btn-secondary` y `.btn-ghost` |
| Deshabilitado | `SubmitButton` mientras envía (`disabled`, `aria-busy`) |
| Cargando | `Loader2` + `pendingText` |
| Error del servicio | Mensaje de `ActionForm` bajo el formulario, con los textos del servicio (p. ej. «El upsell debe costar más que la oferta principal.») |
| Error de campo | `checkoutUrl`: «Usa un enlace que empiece por https:// y sin espacios.»; `price`: «Escribe un precio mayor que 0.» |
| Copiado | Lo de `CopyButton`: «Copiado» con `Check` verde, o «No se pudo copiar» |
| Simulado | `SimulatedBadge` en la cabecera y en cada caja. El «(simulado)» del texto se ve tal cual |
| Campo vacío | «—». Nunca un texto inventado |

### C-2. Páginas públicas `UPSELL` y `DOWNSELL` (`sales-page-view.tsx`)

**Orden de secciones** (de la plantilla): `HERO` → `VALUE_PROPOSITION` «Por qué ahora» → `FEATURES` «Qué incluye» → `PRICING` («Sí, lo quiero») → `DECLINE` («No, gracias»).

**Cambios de la vista** (sin props nuevas; se usa `kind`):

1. **Antetítulo de `HERO`** (fijo, de código): UPSELL «Antes de terminar» y DOWNSELL «Una opción más sencilla». Clase `EYEBROW` existente. No afirma que hubo compra (P-7).
2. **Sin `StickyBuyBar`** en `UPSELL` ni `DOWNSELL` (P-5). Tampoco hay botones intermedios: `JUMP_AFTER` no se aplica en esos tipos.
3. **`TopBar`** sin el botón `jump` en esos tipos; queda la marca y «Paso n de m». El downsell solo aparece en la cabecera de su propia página (lo resuelve `funnelStepsOf`).
4. **`PRICING`:**
   - usa la variante compacta (sin `included` duplicado, porque «Qué incluye» ya va justo encima). Es decir, para estos tipos se pinta la caja `max-w-lg` centrada con el precio y `CtaButton wide`;
   - sin `offer` (vista previa sin aprobación), se muestra `<p className="text-sm font-medium text-amber-700">Precio pendiente de aprobación</p>` en lugar del importe; en la pública no ocurre, porque `publishProblems` bloquea;
   - sin garantía ni bonos, porque `complementPriceFacts` no los trae.
5. **`DECLINE`:** misma franja de fondo que `PRICING` (tono `plain`), con relleno superior reducido (`pt-0`) para que las dos opciones se lean como una sola decisión.

**`case "DECLINE"`:**

```tsx
case "DECLINE": {
  const href = ctaHref(section, resolveLink);
  if (!href) return null;
  return (
    <div className="flex justify-center">
      <a
        href={href}
        className={`inline-flex min-h-11 items-center justify-center rounded-md px-4 text-base underline decoration-current/40 underline-offset-4 transition hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current ${theme.muted}`}
      >
        {section.content.ctaLabel || "No, gracias"}
      </a>
    </div>
  );
}
```

- Mismo `resolveLink` que los botones; en la pública, `/ir/[sectionId]` → siguiente paso. Mismo tab: sin `target`, porque es un enlace interno.
- Sin icono, sin flecha, sin fondo, sin borde, sin rojo y sin texto de culpa (lo valida `declineLabelProblems`).
- El texto lo escribe la persona; por defecto, «No, gracias». En `DECLINE` no se pintan `title` ni `body`, aunque existan.
- En la franja de `TONE`, `DECLINE` va en `ACTION_TYPES`, para que no se añada un botón intermedio después.

**Los 5 temas** (color del rechazo = `theme.muted`; el foco usa `outline-current`):

| Tema | Fondo de la franja | Texto «No, gracias» | Contraste aprox. | «Sí, lo quiero» |
|---|---|---|---|---|
| `claro` | `bg-white` | `text-slate-600` | 7,6 : 1 | `--accent` + `--accent-fg` |
| `suave` | `bg-slate-50` | `text-slate-600` | 7,2 : 1 | igual |
| `tintado` | `bg-white` (o la franja tintada al 7 %) | `text-slate-600` | ≥ 6,8 : 1 | igual |
| `calido` | `bg-amber-50` | `text-stone-600` | 7,0 : 1 | igual |
| `oscuro` | `bg-slate-950` | `text-slate-400` | 7,9 : 1 | igual |

Todos superan AA (4,5 : 1). La diferencia de jerarquía viene del tamaño, el peso, el fondo y la sombra, no de bajar el contraste del rechazo. El texto de `--accent-fg` ya se calcula con `accentForeground` (WCAG).

**Responsive de la página:**

| Ancho | Comportamiento |
|---|---|
| 390 px | Una columna. HERO `text-4xl` con imagen debajo (si la hay). «Sí, lo quiero» a todo el ancho (`w-full`, unos 60 px de alto). «No, gracias» centrado, de 44 px de alto, entre 12 y 16 px por debajo. Sin barra fija |
| 768 px | Igual, con más aire. La caja del precio queda en `max-w-lg` |
| 1440 px | HERO a dos columnas si hay imagen. Precio y rechazo centrados en `max-w-lg`. La cabecera muestra los pasos |

### C-3. Editor de páginas (`/paginas/[id]`)

- `FIELDS.DECLINE = { ctaLabelOnly: true }`: solo el campo «Texto del enlace», con el valor por defecto «No, gracias». No hay campo de enlace.
- `SECTION_HINTS.DECLINE`: «Lleva al siguiente paso del embudo. Usa un texto neutro, como «No, gracias».»
- `SECTION_HINTS.PRICING` en `UPSELL` y `DOWNSELL`: «El precio sale de la oferta complementaria aprobada.» + enlace «Ver ofertas complementarias» → `/ofertas/{offerId}#complementarias`.
- Error de publicación de `declineLabelProblems`, en la lista de avisos existente: «El texto de rechazo debe ser neutro: no culpes ni avergüences a quien dice que no (p. ej., «No, gracias»).».

### C-4. Paso «extras» en la vista del flujo (`pagina-ia/[flowId]/page.tsx`)

**`StepList`:** el 9.º paso, con el título «Ofertas complementarias» y estos mensajes (los escribe el servicio):

| Estado | Mensaje |
|---|---|
| `PENDING` | — |
| `RUNNING` | «Proponiendo el order bump, el upsell y el downsell…» |
| `SUCCEEDED` | «3 ofertas complementarias y 2 páginas en borrador. {a} aprobadas · {p} pendientes de aprobación.» (los recuentos que sean 0 se omiten) |
| `SUCCEEDED` con un envío fallido | Lo anterior + « El {tipo} quedó en borrador: pide su aprobación desde la ficha de la oferta.» |
| `SUCCEEDED` (reanudado) | «Las ofertas complementarias ya estaban creadas.» |
| `SKIPPED` | «La variante para servicios aún no está disponible.» · «Este tipo de embudo no tiene página de venta.» · «La oferta ya tiene ofertas complementarias: revísalas en la ficha de la oferta.» · `LEGACY_EXTRAS_MESSAGE`: «Este flujo se creó antes de las ofertas complementarias.» |
| `FAILED` | El error saneado (bloque rojo de `StepList`) + `FAILED_RESUME_NOTE.extras`: «Puedes reanudar el flujo: los pasos anteriores no se repiten.» |

`href` «Ver ejecución» si hay `agentRunId` (patrón existente).

**`StatusPanel` (éxito con embudo):**

- `ExtrasNote` añade la frase «También hay 3 ofertas complementarias (order bump, upsell y downsell) con sus precios propuestos: ninguno se usa sin aprobación.» Si ya están todas aprobadas, la frase es «…con sus precios aprobados.».
- Los botones van en este orden: «Abrir el embudo» (primary) · «Revisar la campaña» · «Revisar la secuencia» · **«Revisar las ofertas complementarias»** (`secondary`, → `/ofertas/{offerId}#complementarias`). Solo se muestra si `flow.complements`.

**`FunnelPagesCard`:** las páginas `UPSELL` y `DOWNSELL` salen en su orden con `Badge` «Upsell» o «Downsell». En el downsell se añade la línea `text-xs/5 text-slate-600` «Solo si rechazan el upsell».

**`Detalles`:** fila nueva tras «Seguimiento»:

```tsx
<Detail term="Ofertas complementarias">
  {flow.complements ? (
    <>
      <Link className="font-medium text-brand-700 hover:underline" href={`/ofertas/${flow.complements.offerId}#complementarias`}>{flow.complements.count} en la ficha de la oferta</Link>
      <span className="text-slate-500"> · {flow.complements.approved} aprobadas · {flow.complements.pending} pendientes</span>
    </>
  ) : stepOf(flow, "extras").status === "SKIPPED" ? "No incluidas en este flujo" : "Se crearán en el paso Ofertas complementarias"}
</Detail>
```

### C-5. Ficha del producto (`/productos/[id]`)

Junto a «Secuencia de seguimiento», un `LinkButton variant="secondary"` «Ofertas complementarias» → `/ofertas/{currentOfferId}#complementarias`. Solo se muestra si existe esa oferta, también para quien solo lee. En móvil ocupa su propia fila, como la secuencia.

## Responsive (tarjeta y flujo)

| Ancho | `/ofertas/[id]` | Flujo |
|---|---|---|
| 390 px | Una columna; la tarjeta va después de «Versión vigente». Caja de precio a lo ancho y la nota debajo. `DescriptionList` en una columna. «Copiar texto del checkout» y «Copiar prompt» a lo ancho (`sm:hidden`). La fila de la página se apila y sus 2 botones se reparten el ancho. Enlace: campo a lo ancho y «Guardar enlace» a lo ancho. Acciones apiladas, con «Archivar» al final. Sin desbordamiento: `min-w-0`, `break-words`, `truncate` con `max-sm:whitespace-normal` | Los 4 botones del panel, apilados a lo ancho. `Detalles` bajo «Progreso» |
| 768 px | Una columna (la rejilla de 3 empieza en `xl`). Precio y nota en fila (`sm:flex-row`). `DescriptionList` en 2 columnas | Botones en fila con `wrap`. `Detalles` en 2 columnas (`md:max-lg:grid-cols-2`) |
| 1440 px | La tarjeta ocupa la columna izquierda (`xl:col-span-2`), y «Acciones» y «Nombre interno» siguen a la derecha | `Progreso` + `Detalles` (20 rem) |

## Accesibilidad

- **Contraste:** texto de la app en `slate-600` o más oscuro sobre blanco o `slate-50` (≥ 7 : 1). La etiqueta «Precio propuesto (IA)» en `violet-700` sobre blanco (≈ 7 : 1). «Precio aprobado» en `blue-800` sobre `blue-50` (≈ 8 : 1). En las páginas públicas, «No, gracias» ≥ 6,8 : 1 en los 5 temas (tabla de C-2).
- **Sin depender del color:** estado con texto en la insignia y punto; origen del precio en la etiqueta y en la forma de la caja (discontinua o continua con icono); avisos con icono y «Aviso: » en `sr-only`. El rechazo se distingue por la forma (enlace subrayado frente a botón), no solo por el color.
- **Foco visible:** el anillo global `outline-brand-500` en la app. En las páginas públicas, `outline-[var(--accent)]` en «Sí» y `outline-current` en «No, gracias», visible en los 5 temas.
- **Objetivos táctiles:** `.btn` y `.btn-sm` miden ≥ 40 px por debajo de `sm`; `summary` de `.disclosure` ≥ 40 px; «No, gracias» `min-h-11` (44 px) con `px-4`; «Ver en Aprobaciones» y los enlaces de texto de la tarjeta con `min-h-10 sm:min-h-0` (patrón de «Ver ejecución»).
- **Estructura:**
  - `Card` (`h2`) → cada complementaria `li` con `aria-labelledby` a su `h3` → «Texto de la casilla del checkout» y «Imagen sugerida» como `section` con `h4` o `h3` propio;
  - `ul aria-label="Ofertas complementarias"`;
  - `ol aria-label="Progreso del flujo"` (existente).
- **`aria-*`:**
  - botones repetidos con `sr-only` («Editar página de Upsell», «… (se abre en otra pestaña)»);
  - `CopyButton` con `copiedMessage` específico en su región `role="status"`;
  - `SubmitButton` con `aria-busy`;
  - campos con `hint` vinculado por `aria-describedby` (`form.tsx`);
  - avisos fijos sin `role`;
  - el cuadrado de la casilla del bump con `aria-hidden`.
- **Confirmaciones:** el `dialog` de `ActionForm` en las acciones que retiran una aprobación, archivan o aprueban por regla.
- **Idioma:** el prompt de imagen va en un `pre lang="en"` (`SuggestedImage`).
- **Enlaces externos:** «Sí, lo quiero» abre el pago en otra pestaña (comportamiento existente de `CtaButton`). Se recomienda, como mejora general fuera de esta fase, añadirle `<span class="sr-only"> (se abre en otra pestaña)</span>`.

## Antes / después

**`/ofertas/[id]` (1440 px):**

```
ANTES                                         DESPUÉS
[Precio][Margen][Versiones][Experimentos]     [Precio][Margen][Versiones][Experimentos]
┌ Versión vigente ───────┐ ┌ Acciones ┐      ┌ Versión vigente ───────┐ ┌ Acciones ┐
│ …                      │ │ …        │      │ …                      │ │ …        │
└────────────────────────┘ └──────────┘      └────────────────────────┘ └──────────┘
┌ Cambios pendientes ────┐ ┌ Nombre   ┐      ┌ ⧉ Ofertas complementarias ┐ ┌ Nombre ┐
┌ Historial de versiones ┐ ┌ Coste    ┐      │ ⓘ La aplicación no cobra… │ ┌ Coste  ┐
┌ Crear versión nueva ───┐                    │ ┌ Order bump (● Aprobada) │
┌ Experimentos ──────────┐                    │ │ ✓ Precio aprobado 39.000│
                                              │ │ Texto del checkout [⧉]  │
                                              │ ┌ Upsell (● Borrador)(IA) │
                                              │ │ ┆Precio propuesto (IA)┆ │
                                              │ │ Página … [Editar][↗]    │
                                              │ │ [Aprobar] ▸Editar precio│
                                              │ ┌ Downsell …              │
                                              └───────────────────────────┘
                                              ┌ Cambios pendientes … (igual)
```

**Página de upsell (390 px, tema `claro`):**

```
┌──────────────────────────────┐
│ Marca            Paso 3 de 4 │
├──────────────────────────────┤
│ ANTES DE TERMINAR            │
│ {Titular del upsell}         │
│ {texto}                      │
│ [imagen]                     │
├──────────────────────────────┤
│ Por qué ahora                │
│ {texto}                      │
├──────────────────────────────┤
│ Qué incluye                  │
│ ✓ {elemento}                 │
│ ✓ {elemento}                 │
├──────────────────────────────┤
│ ┌──────────────────────────┐ │
│ │        450.000 COP       │ │
│ │ ┌──────────────────────┐ │ │
│ │ │  Sí, lo quiero  →    │ │ │   ← botón de acento, 100 % de ancho
│ │ └──────────────────────┘ │ │
│ └──────────────────────────┘ │
│          No, gracias         │   ← enlace subrayado, 16 px, 44 px de alto
└──────────────────────────────┘   (sin barra fija abajo)
```

Antes no existía la página: con la plantilla `default`, `DECLINE` habría sido un segundo botón de acento igual al de compra.

**Flujo (paso 9):**

```
ANTES                                   DESPUÉS
… (8) Seguimiento  ● Completado         … (8) Seguimiento  ● Completado
                                        (9) Ofertas complementarias ● Completado  Ver ejecución
                                            3 ofertas complementarias y 2 páginas en borrador.
                                            1 aprobada · 2 pendientes de aprobación.
[Abrir el embudo][Campaña][Secuencia]   [Abrir el embudo][Campaña][Secuencia][Revisar las ofertas complementarias]
```
