# Diseño UX/UI: flujo de agentes de producto a página de venta

Fecha: 2026-10-25 · Entrada: `01-especificacion.md`, `02-arquitectura.md` · Capturas: `capturas-ux/` (cuenta de demostración «Café en Casa (demo)», 1440 px y 390 px).

Este documento diseña sobre el sistema visual existente (`globals.css`, `ui.tsx`, `form.tsx`). No añade librerías: Tailwind 4 y `lucide-react`. Todos los textos de ejemplo usan «—» o «desconocido» donde no hay datos reales.

---

## 1. Diagnóstico

Capturas tomadas con la app en marcha (`npm run dev`). La organización de demostración no tiene ningún job ni ninguna página en borrador, así que el editor de secciones y los resultados de tareas se han revisado también en el código.

| # | Problema | Dónde | Captura |
|---|---|---|---|
| D-1 | **No hay forma de llegar de un producto a una página de venta.** La cabecera solo ofrece «Editar», «Duplicar» y «Lanzar embudo». El tercer paso del recorrido del PRD (oferta → página) no tiene puerta de entrada. | `/productos/[id]` | `escritorio_productos_cmvg3dnuu009jlwhx73z2sgq7.png` |
| D-2 | **A 390 px las tres acciones de la cabecera ya llenan una fila** (Editar 92 px, Duplicar 110 px, Lanzar embudo 133 px). Un cuarto botón con texto largo («Crear página de venta con IA», ~230 px) caería solo en una segunda fila, desalineado a la izquierda y con ancho arbitrario. | `/productos/[id]` móvil | `movil_productos_cmvg3dnuu009jlwhx73z2sgq7.png` |
| D-3 | **El embudo no explica qué pasó con la redacción con IA.** Solo hay un aviso verde con `?redaccion=1` que remite a Tareas. No hay estado, ni recuentos, ni notas, ni camino para arreglar «falta una oferta aprobada». | `/embudos/[id]` | `escritorio_embudos_cmvg3drih009wlwhx4sqvuvt0.png` |
| D-4 | **Desbordamiento horizontal del documento a 390 px en la ficha del embudo**: `scrollWidth = 670 px` con un viewport de 390 px (la tabla «Resultados por paso» mide 777 px y empuja el documento, no solo su contenedor `.table-scroll`). Es un defecto previo; el bloque nuevo no debe agravarlo y conviene corregirlo en la misma entrega (ver §5.3). | `/embudos/[id]` móvil | `movil_embudos_cmvg3drih009wlwhx4sqvuvt0.png` |
| D-5 | **La cabecera del embudo no usa el patrón del resto de fichas**: no tiene icono ni `meta`; el producto va como texto suelto «Producto: …» en `description`. El bloque nuevo debe encajar sin añadir otro estilo más. | `/embudos/[id]` | `escritorio_embudos_cmvg3drih009wlwhx4sqvuvt0.png` |
| D-6 | **El resultado de los jobs en `/tareas` es JSON truncado** en `<code class="break-all">` a 300 caracteres. Ilegible para el perfil del PRD (persona no técnica) y corta notas a mitad. Con la lista vacía (demo), el problema no se ve, pero está en `tareas/page.tsx`. | `/tareas` | `escritorio_tareas.png`, `movil_tareas.png` |
| D-7 | **El editor de secciones no tiene ningún espacio para avisos por sección.** El resumen (`<summary>`) solo muestra número, tipo, título, «Oculta» y «IA simulada». Con 10–12 secciones plegadas, la persona no sabría cuáles revisar sin abrirlas todas. Además, siempre se abre la primera sección (`open={index === 0}`), aunque los avisos estén en la quinta. | `/paginas/[id]` (borrador) | Código: `paginas/[id]/page.tsx` l. 70-83. Las páginas de la demo están publicadas (`escritorio_paginas_*.png`) y el editor no se muestra. |
| D-8 | **No existe ningún patrón de «proceso por pasos» ni de progreso en vivo** en la app. Lo más parecido es la tabla de pasos del embudo, que es de analítica, no de progreso. Hay que crear `StepList` sin parecerse a esa tabla. | Toda la app | — |
| D-9 | **Etiqueta de simulación**: la app usa siempre «IA simulada» (`SimulatedBadge`, violeta). La especificación habla de «Simulado». Para no tener dos etiquetas para lo mismo, se mantiene «IA simulada» en todas partes. | Toda la app | `escritorio_agentes.png` |
| D-10 | Bien resuelto y a conservar: foco visible de marca (`:focus-visible` con `outline brand-600`), botones de 40 px en móvil (`.btn`, `.btn-sm`), `Notice` con icono además del color, `Badge dot` para estados. Todo lo nuevo se apoya en esto. | Toda la app | — |

---

## 2. Principios de esta iteración

1. **Una acción principal por pantalla.** Cada vista tiene un solo botón `btn-primary` (indigo `brand-600`), el que hace avanzar el flujo: «Aprobar oferta y continuar», «Abrir la página en el editor» o «Reanudar». El resto es `secondary` o `ghost`.
2. **El estado se lee sin color.** Cada estado lleva icono con forma propia + texto («Completado», «Fallido»…). El color refuerza, no informa solo.
3. **Progreso tranquilo.** El refresco cada 3 s no mueve el diseño: alturas estables, sin parpadeos, sin anuncios repetidos al lector de pantalla. Solo se anuncia el cambio de paso.
4. **Veracidad visible.** Lo simulado se marca con `SimulatedBadge` en cada paso y en el flujo; lo no verificado (avisos del revisor) se marca en amarillo con el texto exacto. Nunca se muestran cifras que no existen: «—» o «desconocido».
5. **Densidad cómoda, componentes existentes.** Se reutilizan `Card`, `Notice`, `Badge`, `DescriptionList`, `ActionForm`/`SubmitButton`. Lo nuevo (`StepList`, `JobResultSummary`, `AutoRefresh`) es aditivo y genérico.

---

## 3. Tokens

No se crean tokens nuevos en `@theme`. Se usan los existentes:

### Color

| Uso | Clases |
|---|---|
| Fondo de app | `bg-app` (#f8fafc) |
| Superficie | `.surface` = `rounded-card border border-line bg-white shadow-card` |
| Texto principal / secundario / terciario | `text-slate-900` / `text-slate-600` / `text-slate-500` (mín. 4.6:1 sobre blanco) |
| Acento único (acción, paso actual, enlaces) | `brand-600` (botón), `brand-700` (enlace, 6.3:1), `brand-50` (fondo suave) |
| Estado en ejecución | `blue-600` icono, `Badge tone="blue"` |
| Esperando decisión humana | `amber-600` icono, `Badge tone="yellow"`, `Notice tone="yellow"` |
| Completado | `emerald-600` icono, `Badge tone="green"` |
| Fallido | `red-600` icono, `Badge tone="red"`, texto `text-red-700` |
| Pendiente / Omitido / Cancelado | `slate-400` icono, `Badge tone="gray"` |
| Simulado | `SimulatedBadge` (violeta, «IA simulada») |
| Línea de conexión entre pasos | `bg-slate-200`; tramo completado `bg-emerald-300` |

Nota: la arquitectura fija `RUNNING = azul`. Se respeta, aunque el acento es indigo; el azul del badge es suficientemente distinto del `brand-600` del botón y solo aparece en el estado transitorio.

### Tipografía (fuente `font-ui`, Inter)

| Rol | Clases |
|---|---|
| Título de página | `text-2xl/8 font-semibold tracking-tight` (de `PageHeader`) |
| Título de tarjeta | `text-base/6 font-semibold` (de `Card`) |
| Título de paso | `text-sm/5 font-semibold text-slate-900` |
| Texto de paso / notas | `text-[13px]/5 text-slate-600` |
| Metadatos (horas, «Ver ejecución») | `text-xs/5 text-slate-500` |
| Cifras de recuentos | `text-sm/5 font-semibold tabular-nums text-slate-900` |
| Etiqueta de recuento | `text-xs/5 text-slate-500` |

### Espaciado, radios, sombras, bordes

- Ritmo vertical entre bloques: `gap-4` (16 px) en columnas, `mb-6` bajo la cabecera (ya en `PageHeader`).
- Interior de tarjeta: `p-5` (contrato de `Card`). Interior de cada paso: `py-4`, separador `border-t border-slate-200/80` salvo el primero.
- Radios: tarjetas `rounded-card` (12 px); indicador de paso `rounded-full`; cajas internas (error, propuesta) `rounded-lg`.
- Sombras: solo `shadow-card` de `.surface`. La tarjeta de «decisión necesaria» añade `ring-1 ring-amber-200` en vez de una sombra mayor.
- Bordes internos: `border-slate-200/80` (como `Card`).

---

## 4. Componentes compartidos nuevos

### 4.1 `StepList` (`src/components/ui.tsx`, servidor)

**Anatomía** (contrato de la arquitectura §3.1, sin cambios de props salvo `current?` opcional, ver abajo):

```
<ol aria-label="Progreso del flujo">
  <li aria-current="step"?>          ← rejilla [2rem | 1fr]
    [indicador 32px]  Título del paso   [Badge estado] [IA simulada]      Ver ejecución →
    |                 Mensaje (13px, slate-600)
    |                 [caja de error roja, si hay]
    | (línea vertical hasta el siguiente indicador)
  </li>
</ol>
```

**Clases:**

```tsx
<ol aria-label={label} className="relative">
  <li
    aria-current={isCurrent ? "step" : undefined}
    className="relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 pb-5 last:pb-0"
  >
    {/* Línea de conexión (no en el último). */}
    <span aria-hidden className={cx(
      "absolute top-9 bottom-1 left-4 w-px -translate-x-1/2",
      state === "SUCCEEDED" || state === "SKIPPED" ? "bg-emerald-300" : "bg-slate-200",
      "group-last:hidden" /* o condicional en el map */
    )} />
    {/* Indicador */}
    <span aria-hidden className={cx(
      "relative z-10 flex h-8 w-8 items-center justify-center rounded-full ring-1 ring-inset",
      INDICATOR[state]
    )}>
      <Icon className="h-4 w-4" strokeWidth={ICON_STROKE} />
    </span>
    <div className="min-w-0 pt-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="text-sm/5 font-semibold text-slate-900">
          <span className="sr-only">Paso {n} de {total}: </span>{title}
        </p>
        <Badge dot tone={TONE[state]}>{stateLabel}</Badge>
        <SimulatedBadge simulated={Boolean(simulated)} />
        {href ? (
          <Link href={href.href} className="ml-auto rounded-sm text-xs/5 font-medium text-brand-700 underline-offset-2 hover:text-brand-800 hover:underline max-sm:ml-0 max-sm:basis-full">
            {href.label}
          </Link>
        ) : null}
      </div>
      {message ? <div className="mt-1 text-[13px]/5 text-pretty text-slate-600">{message}</div> : null}
      {error ? (
        <p className="mt-2 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-[13px]/5 text-red-800">
          <CircleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={ICON_STROKE} />
          <span><span className="sr-only">Error: </span>{error}</span>
        </p>
      ) : null}
    </div>
  </li>
</ol>
```

**Indicador por estado** (forma + color, nunca solo color):

| Estado | Icono lucide | `INDICATOR[state]` | Badge |
|---|---|---|---|
| PENDING | `Circle` (o el número del paso en `text-xs font-semibold`) | `bg-white text-slate-400 ring-slate-300` | gris «Pendiente» |
| RUNNING | `LoaderCircle` + `animate-spin` (respeta `prefers-reduced-motion`, ya global) | `bg-blue-50 text-blue-600 ring-blue-200` | azul «En ejecución» |
| WAITING | `Hourglass` | `bg-amber-50 text-amber-600 ring-amber-200` | amarillo «Esperando aprobación» |
| SUCCEEDED | `Check` | `bg-emerald-50 text-emerald-600 ring-emerald-200` | verde «Completado» |
| FAILED | `X` | `bg-red-50 text-red-600 ring-red-200` | rojo «Fallido» |
| SKIPPED | `Minus` | `bg-slate-50 text-slate-400 ring-slate-200` | gris «Omitido» |

**Estados del componente:**
- *Normal:* como arriba. El paso actual (`aria-current="step"`) añade `[&>div>div>p]:text-slate-900` (ya lo es) y su indicador lleva `ring-2` en vez de `ring-1` para distinguirlo por grosor.
- *Hover / foco:* solo el enlace «Ver ejecución» es interactivo; usa el foco global (`outline brand-600`). Los `li` no son interactivos ni tienen hover.
- *Cargando:* RUNNING con el icono girando. Para no saltar, el mensaje del paso en ejecución siempre tiene texto («Trabajando…» si el servicio no da otro).
- *Error:* caja roja bajo el mensaje; los pasos siguientes en PENDING.
- *Vacío:* no aplica (siempre hay cinco pasos).
- *Deshabilitado:* no aplica.

**Accesibilidad:** el número de paso se da con `sr-only`; el icono es `aria-hidden` porque el estado ya va en texto. No se pone `aria-live` en la lista (se repetiría cada 3 s); el anuncio va en el resumen de estado de la pantalla (§5.2).

### 4.2 `JobResultSummary` (`src/components/ui.tsx`, servidor)

Contrato de la arquitectura más una prop aditiva `density?: "comfortable" | "compact"` (por defecto `comfortable`). `compact` es para la celda de la tabla de `/tareas`.

**Anatomía `comfortable`:**

```
Redactadas 2   Omitidas 1   Fallidas 0   Con IA simulada 2      ← <dl> en línea
─────────────────────────────────────────────
⚠ Venta: falta una oferta con una versión aprobada.
   [Crear página de venta con IA]  [Crear oferta]
• Captación: redactada.
```

```tsx
<div className="flex flex-col gap-3">
  <dl className="flex flex-wrap gap-x-6 gap-y-2">
    {counts.map((c) => (
      <div key={c.label} className="flex items-baseline gap-1.5">
        <dt className="text-xs/5 text-slate-500">{c.label}</dt>
        <dd className="text-sm/5 font-semibold text-slate-900 tabular-nums">{c.value}</dd>
      </div>
    ))}
  </dl>
  {lines.length ? (
    <ul className="flex flex-col divide-y divide-slate-200/80 border-t border-slate-200/80">
      {lines.map((l, i) => (
        <li key={i} className="flex items-start gap-2.5 py-2.5 text-[13px]/5">
          <LineIcon tone={l.tone} />  {/* gray: Dot slate-400 · yellow: TriangleAlert amber-600 · red: CircleAlert red-600 */}
          <div className="min-w-0 flex-1">
            <p className={l.tone === "red" ? "text-red-800" : l.tone === "yellow" ? "text-amber-900" : "text-slate-700"}>
              {l.tone === "yellow" ? <span className="sr-only">Aviso: </span> : l.tone === "red" ? <span className="sr-only">Error: </span> : null}
              {l.text}
            </p>
            {l.action ? <div className="mt-2 flex flex-wrap gap-2">{l.action}</div> : null}
          </div>
        </li>
      ))}
    </ul>
  ) : <p className="text-[13px]/5 text-slate-500">{empty ?? "Sin notas."}</p>}
</div>
```

**Anatomía `compact`** (celda de tabla):

```tsx
<div className="flex flex-col gap-1 text-xs/5">
  <p className="text-slate-600 tabular-nums">2 redactadas · 1 omitida · 0 fallidas · 2 con IA simulada</p>
  <ul className="flex flex-col gap-0.5">  {/* máx. 3 líneas + «y N notas más» */}
    <li className="flex items-start gap-1.5 text-amber-800"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />Venta: falta una oferta…</li>
  </ul>
</div>
```

Los recuentos a 0 se muestran (son un dato real: «0 fallidas»). Si un recuento no existe en el resultado (formato antiguo), se omite; nunca se inventa un 0.

**Estados:** normal; vacío (`empty`); sin hover (solo los enlaces/botones de `action` son interactivos y usan sus propias clases).

### 4.3 `AutoRefresh` (`src/components/auto-refresh.tsx`, cliente)

Sin interfaz propia (`return null`), según la arquitectura. El indicador visible lo pinta la página (§5.2) para que funcione también sin JavaScript como texto estático.

---

## 5. Especificación por pantalla

### 5.1 Ficha del producto `/productos/[id]` — botón de entrada

**Anatomía de la cabecera (acciones):**

```
[✎ Editar] [⧉ Duplicar] [✦ Crear página de venta con IA] [Lanzar embudo]
```

- «Crear página de venta con IA»: `SubmitButton variant="secondary"` dentro de `ActionForm` (campo oculto `productId`), con icono `Sparkles` (`h-4 w-4`, `strokeWidth={ICON_STROKE}`, `text-brand-600`). `pendingText="Iniciando…"`.
- «Lanzar embudo» sigue siendo el único `primary`. Razón: es la acción de mayor alcance y cambiarla rompería la costumbre del usuario; además, el flujo nuevo ya tiene su propia acción principal en su pantalla.
- Con flujo no terminal: el botón se sustituye por `LinkButton variant="secondary"` «Ver el flujo en curso» con un `Badge dot` del estado a la derecha dentro del botón (`<Badge dot tone="yellow">Esperando aprobación</Badge>`), para que se vea desde la ficha que hay algo pendiente.
- Sin `data:write` + `ai:run`, o producto archivado: no se pinta.

**Estados:**
| Estado | Presentación |
|---|---|
| Normal | `btn btn-secondary` + icono de marca |
| Hover | `hover:border-slate-400 hover:bg-slate-50` (de `.btn-secondary`) |
| Foco | contorno global `brand-600`, 2 px, separación 2 px |
| Activo | `active:bg-slate-100` |
| Cargando | `Loader2` girando + «Iniciando…», `aria-busy`, `disabled` (opacidad 0.8 por la regla existente) |
| Error | `FormMessage` de `ActionForm` (rojo, `role="alert"`) sobre el botón. Como el formulario vive en la cabecera, el mensaje se ve encima de las acciones; aceptable porque es raro (permisos o producto archivado). |
| Flujo en curso | «Ver el flujo en curso» + badge de estado |

**Responsive (D-2):** el contenedor `actions` de `PageHeader` es `flex flex-wrap gap-2`. Para que el cuarto botón no quede descolgado, en móvil el botón de IA ocupa la fila completa debajo de las tres acciones existentes: `className="max-sm:order-last max-sm:w-full"` en el `<form>` y `max-sm:w-full` en el botón. (No se toca `PageHeader`.)

### 5.2 Pantalla del flujo `/productos/[id]/pagina-ia/[flowId]` (nueva)

**Estructura:**

```
PageHeader
  back: «‹ <nombre del producto>» → /productos/<id>
  icon: Sparkles
  title: «Página de venta con IA»
  meta: [Badge dot estado del flujo] [IA simulada] · Iniciado <fecha> · Actualizado <fecha>
  actions: [Reanudar]? [Cancelar]?  (secondary / ghost)

Panel de estado (tarjeta contextual, ancho completo)   ← la única acción primaria vive aquí
Rejilla lg: [ Card «Progreso» (StepList) | Card «Detalles» ]
```

Rejilla: `grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]`. El panel de estado va encima, `mb-4`.

Resumen para lectores de pantalla (único `aria-live`): `<p className="sr-only" aria-live="polite">Paso 3 de 5, Diseño: en ejecución.</p>`. Solo cambia cuando cambia el paso o el estado, así que no se repite cada 3 s.

Indicador de refresco (cuando `AutoRefresh active`): en `meta`, `<span className="inline-flex items-center gap-1.5 text-xs/5 text-slate-500"><span className="h-1.5 w-1.5 rounded-full bg-blue-500 motion-safe:animate-pulse" aria-hidden />Se actualiza solo</span>`.

**Panel de estado por estado del flujo:**

| Estado del flujo | Panel | Acción principal |
|---|---|---|
| QUEUED con job activo | `Notice tone="blue" title="En cola"`: «El flujo empezará en cuanto el proceso de trabajo lo recoja. Necesita el proceso de trabajo en marcha.» | — |
| QUEUED/RUNNING `interrupted` | `Notice tone="yellow" title="El flujo se interrumpió"`: «No hay ninguna tarea trabajando en él. Puedes reanudarlo desde el paso pendiente.» | `primary` «Reanudar» (dentro del Notice, `mt-3`) |
| RUNNING | `Notice tone="blue" title="Trabajando: <paso>"`: «Puedes cerrar esta pantalla; el flujo sigue en segundo plano.» | — |
| WAITING_APPROVAL, `canApprove` | **Tarjeta de decisión** (abajo) | `primary` «Aprobar oferta y continuar» |
| WAITING_APPROVAL, sin permiso | Tarjeta de decisión sin botón de aprobar; texto «Esperando la aprobación de un propietario o administrador.» | `secondary` «Ver la oferta» |
| SUCCEEDED | `Notice tone="green" title="Página creada en borrador"`: «Revisa los avisos y los textos marcados como IA simulada antes de solicitar su publicación. Los agentes no publican.» | `primary` `LinkButton` «Abrir la página en el editor» |
| FAILED | `Notice tone="red" title="El flujo se detuvo en <paso>"`: `{flow.error}` | `primary` «Reanudar» si `canResume` |
| CANCELLED | `Notice tone="blue" title="Flujo cancelado"`: «La oferta y su solicitud de aprobación no se han eliminado.» | `secondary` `LinkButton` «Volver al producto» |

**Tarjeta de decisión (WAITING_APPROVAL):**

```tsx
<section aria-labelledby="decision-title" className="surface mb-4 ring-1 ring-amber-200">
  <header className="flex items-start gap-3 border-b border-amber-200/70 bg-amber-50/60 px-5 py-3.5 rounded-t-card">
    <Hourglass aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
    <div>
      <h2 id="decision-title" className="text-base/6 font-semibold text-slate-900">Revisa y aprueba la oferta</h2>
      <p className="mt-0.5 text-[13px]/5 text-slate-600">La página solo se redacta con una oferta aprobada por una persona.</p>
    </div>
  </header>
  <div className="p-5">
    {lastRejectionNote ? <Notice tone="red" title="Versión anterior rechazada">{lastRejectionNote}</Notice> : null}  {/* mb-4 */}
    <DescriptionList items={[
      { term: "Propuesta de valor", value: v.valueProposition, wide: true },
      { term: "Segmento", value: v.customerSegment },
      { term: "Precio", value: formatMoney(v.price, v.currency) },   // de lo que registró una persona
    ]} />
    <p className="mt-3 text-xs/5 text-slate-500">El precio, la moneda y la garantía vienen de lo registrado por una persona; el agente no los propone.</p>
  </div>
  <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 px-5 py-3 max-sm:[&>*]:w-full max-sm:[&_.btn]:w-full">
    <LinkButton variant="secondary" href={`/ofertas/${offerId}`}>Editar la oferta</LinkButton>
    {canApprove ? (
      <ActionForm action={approveFlowOfferAction}>…<SubmitButton pendingText="Aprobando…">Aprobar oferta y continuar</SubmitButton></ActionForm>
    ) : (
      <p className="text-[13px]/5 text-slate-600 sm:mr-auto">Esperando la aprobación de un propietario o administrador.</p>
    )}
  </footer>
</section>
```

- Sin `pendingVersion` (caso raro): `DescriptionList` con «—» en cada valor y el texto «No se encontró la versión pendiente. Abre la oferta para revisarla.».
- Sin diálogo de confirmación: la tarjeta ya muestra exactamente lo que se aprueba y la especificación pide un clic. El texto del botón dice la consecuencia («y continuar»).
- Error de la acción (p. ej. permisos): `FormMessage` rojo dentro del pie, sobre los botones.

**Card «Progreso»:** `Card title="Progreso"`, `description="5 pasos · el flujo se detiene para que una persona apruebe la oferta"`, contenido `StepList`. Mensajes por paso (los da el servicio; ejemplos de forma, sin datos inventados):

| Paso | Título | Mensaje típico |
|---|---|---|
| offer | Oferta | «Propuesta del estratega de oferta.» / «Omitido: se usa la oferta aprobada «<nombre>».» |
| approval | Aprobación | «Esperando la aprobación de la oferta.» |
| design | Diseño | «Plantilla «<nombre>», <n> secciones activas.» |
| copy | Redacción | «Secciones redactadas por el redactor.» |
| review | Revisión | «<n> avisos en <m> secciones.» o «Sin afirmaciones por revisar.» |

`href` de cada paso con `agentRunId`: «Ver ejecución» → `/agentes/ejecuciones/<id>`.

**Card «Detalles»** (`DescriptionList`, una columna en esta anchura con `sm:grid-cols-1` vía contenedor estrecho; en móvil ya es una columna):
- Producto → enlace a la ficha.
- Oferta → enlace o «—».
- Página → enlace al editor o «Se creará en el paso Diseño».
- Proveedor de IA → «Simulado» / «Real» / «desconocido» (OR de los pasos; si ningún paso se ha ejecutado, «desconocido»).
- Iniciado / Terminado → fecha o «—».

**Acciones de cabecera:**
- «Reanudar»: `secondary` en cabecera solo si el panel no la muestra ya como primaria (evita duplicar). En la práctica: se muestra en el panel; en cabecera no.
- «Cancelar»: `SubmitButton variant="ghost"` con `ActionForm confirmMessage="Se detendrá el flujo. La oferta y su solicitud de aprobación no se eliminan." confirmLabel="Cancelar flujo"`. Solo si `canCancel`.

**Estados de la pantalla completos:** cargando (el primer render es de servidor; no hay esqueleto), vacío (no aplica), no encontrado (`notFound()` estándar), error de acción (`FormMessage`), refrescando (indicador en `meta`).

### 5.3 Ficha del embudo `/embudos/[id]` — bloque «Redacción con IA»

**Posición:** justo después del bloque de `Notice` superiores y antes de «Lista de publicación» (`mb-6`). Es diagnóstico y debe verse sin desplazar.

**Anatomía:**

```tsx
<Card
  icon={Sparkles}
  title="Redacción con IA"
  description={`Última tarea · ${formatDateTime(job.createdAt)}`}
  actions={<>
    <Badge dot tone={TONE[job.status]}>{label("jobStatus", job.status)}</Badge>
    <Link href="/tareas" className="rounded-sm text-xs/5 font-medium text-brand-700 hover:underline max-sm:hidden">Ver en Tareas</Link>
  </>}
>
  {/* según estado, ver tabla */}
</Card>
```

| Estado del job | Contenido |
|---|---|
| PENDING / RUNNING | `<p className="text-[13px]/5 text-slate-600">Redactando las páginas del embudo. Necesita el proceso de trabajo en marcha.</p>` |
| SUCCEEDED | `JobResultSummary` con recuentos «Redactadas», «Omitidas», «Fallidas», «Con IA simulada» y una línea por nota |
| FAILED | `Notice tone="red" title="La redacción falló">{job.lastError ?? "desconocido"}</Notice>` |
| CANCELLED | texto gris «La tarea se canceló.» |
| Sin job | no se pinta la tarjeta |

**Nota `missing_approved_offer`** (tono amarillo) con acciones:

```tsx
action={<>
  <ActionForm action={startSalesPageFlowAction}>
    <input type="hidden" name="productId" value={funnel.productId} />
    <SubmitButton size="sm" pendingText="Iniciando…"><Sparkles />Crear página de venta con IA</SubmitButton>
  </ActionForm>
  <LinkButton size="sm" variant="secondary" href={`/ofertas/nueva?producto=${funnel.productId}`}>Crear oferta</LinkButton>
</>}
```

Aquí «Crear página de venta con IA» sí es `primary` (`btn-sm`): es la acción que resuelve el problema y la cabecera del embudo no tiene primario. Si ya hay un flujo activo para el producto, se sustituye por `LinkButton size="sm"` «Ver el flujo en curso». Sin `ai:run`, solo «Crear oferta».

**Aviso de simulación** (si `simulated > 0`), dentro de la tarjeta bajo el resumen: `Notice tone="yellow"`: «N páginas se redactaron con el proveedor simulado: reescríbelas o redáctalas con un proveedor real.» (singular: «1 página se redactó…»).

**Notas antiguas (`string[]`):** se muestran como líneas grises sin acciones. Si el texto empieza por «Venta:» no se intenta adivinar el código.

**D-4 (recomendado en la misma entrega):** el documento desborda a 390 px. La tabla está dentro de `.table-scroll`, pero algún ancestro de la rejilla no limita su ancho. Comprobar que la columna que contiene la `Card` «Resultados por paso» tenga `min-w-0` (los hijos de `grid`/`flex` tienen `min-width: auto` por defecto). El bloque nuevo usa solo `flex-wrap`, sin anchos fijos, para no añadir otro desbordamiento.

### 5.4 `/tareas` — resultados legibles

En la columna «Resultado», para `funnel.copywrite` y `sales-page.flow`:

- `funnel.copywrite`: `JobResultSummary density="compact"`. Máximo 3 notas y «y N notas más» (`text-slate-500`). Enlace «Ver embudo» (`text-brand-700 text-xs`) si el payload tiene `funnelId`.
- `sales-page.flow`: línea «Estado: <etiqueta del flujo>» + `Badge` de simulación si `simulated` en algún paso + 1–2 notas + enlace «Ver el flujo».
  - **Dependencia:** la ruta del flujo necesita `productId`, y `FlowJobResult` solo trae `flowId`. Propuesta: que el servicio de `/tareas` resuelva la ruta, o añadir `productId` a `FlowJobResult` (aditivo, sin migración). A decidir por el implementador; sin él, el enlace no se muestra.
- La columna mantiene `max-w-xs`. Se elimina `break-all` para estos tipos (corta palabras en español); se usa `text-pretty [overflow-wrap:anywhere]` solo en rutas o identificadores.
- `lastError` sigue en `text-red-700`, con `<span className="sr-only">Error: </span>`.
- Resto de tipos: sin cambios.

### 5.5 Editor `/paginas/[id]` — avisos del revisor

**Resumen de la sección (`<summary>`):** tras «IA simulada», si `c.reviewWarnings.length > 0`:

```tsx
<Badge dot tone="yellow" title="El revisor marcó afirmaciones que no están en los datos">
  {n === 1 ? "1 aviso" : `${n} avisos`}
</Badge>
```

Texto con número (no depende del color). En móvil el `summary` ya hace `flex-wrap`.

**Cuerpo de la sección:** primer elemento del contenedor `flex flex-col gap-3`, antes de los botones Subir/Bajar:

```tsx
<Notice tone="yellow" title="Revisa estas afirmaciones">
  <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 marker:text-amber-500">
    {c.reviewWarnings.map((w, i) => <li key={i}>{w}</li>)}   {/* texto plano, formato «excerpt»: reason */}
  </ul>
  <p className="mt-2 text-xs/5 text-amber-800">No bloquean la publicación. Desaparecen al guardar la sección.</p>
</Notice>
```

**Apertura por defecto:** abrir la primera sección con avisos; si no hay, la primera (`open={index === firstWarned ?? 0}`). Así la persona aterriza donde tiene trabajo (D-7).

**Aviso de página (recomendado):** en el bloque de avisos superior, junto a «Contiene texto simulado», un `Notice tone="yellow" title="El revisor marcó afirmaciones"`: «N avisos en M secciones. Ábrelas en «Secciones» y corrige o confirma el texto.» Sin enlaces de ancla (las secciones no tienen `id` hoy; si se añade `id={`seccion-${s.id}`}` al `details`, se puede enlazar).

**Estados:** con avisos (badge + Notice), sin avisos (nada), tras guardar (desaparecen al revalidar), página publicada (el editor no se muestra; los avisos no se ven: correcto, porque no se puede editar).

**Vista pública:** `sales-page-view.tsx` no muestra avisos (arquitectura §4).

---

## 6. Responsive

| Pantalla | 390 px | 768 px | 1440 px |
|---|---|---|---|
| Ficha del producto | Tres acciones en una fila; «Crear página de venta con IA» en fila propia a ancho completo (`max-sm:w-full max-sm:order-last`). | Las cuatro acciones bajo el título (`sm:flex-row` de `PageHeader`); pueden pasar a dos filas, alineadas a la derecha. | Una fila a la derecha del título. |
| Pantalla del flujo | Una columna: panel de estado → Progreso → Detalles. En `StepList`, «Ver ejecución» baja a su propia línea (`max-sm:basis-full max-sm:ml-0`) con objetivo ≥ 40 px (`py-2.5 -my-2.5` o `inline-flex min-h-10 items-center`). Pie de la tarjeta de decisión con botones a ancho completo, «Aprobar» primero visualmente (`max-sm:flex-col-reverse`). | Una columna; Detalles a ancho completo con `DescriptionList` de 2 columnas. | Dos columnas `minmax(0,1fr)_20rem`. Ancho de lectura del panel limitado por la rejilla. |
| Embudo, «Redacción con IA» | Recuentos en 2×2 (`flex-wrap gap-x-6`); acciones de la nota a ancho completo (`max-sm:[&_.btn]:w-full`); «Ver en Tareas» se oculta en cabecera y aparece al final del cuerpo. Corregir D-4. | Recuentos en una fila. | Igual que 768 px. |
| `/tareas` | Tabla con desplazamiento horizontal (`.table-scroll`); la celda compacta sigue legible a `max-w-xs`. | Igual. | Igual. |
| Editor | `summary` con `flex-wrap`: el badge de avisos baja de línea si no cabe. Notice a ancho completo. | Igual. | Igual. |

---

## 7. Accesibilidad

- **Contraste AA:** textos sobre blanco `slate-600` (7.6:1), `slate-500` (4.8:1, solo para metadatos ≥ 12 px), `brand-700` (6.3:1), `red-800`/`amber-900` sobre sus fondos `-50` (> 7:1). Badges existentes ya cumplen. Los iconos de estado (componentes no textuales) cumplen 3:1 (`emerald-600`, `amber-600`, `red-600`, `blue-600`, `slate-400` sobre su fondo `-50`: `slate-400` queda en ~2.9:1, por eso el estado siempre va además en texto).
- **Sin depender del color:** cada estado tiene icono con forma distinta y etiqueta; los avisos llevan número y texto; las líneas amarillas/rojas llevan prefijo `sr-only` «Aviso:» / «Error:».
- **Foco visible:** el global (`outline 2px brand-600, offset 2px`). En la tarjeta de decisión, tras aprobar con error, `ActionForm` desplaza el foco al mensaje. Tras redirigir a la pantalla del flujo, el foco queda en el `h1` (comportamiento por defecto de la navegación de Next).
- **Objetivos táctiles de 40 px en móvil:** `.btn` y `.btn-sm` ya miden 40 px por debajo de `sm`. Los enlaces de texto nuevos («Ver ejecución», «Ver en Tareas», «Ver el flujo») llevan `inline-flex min-h-10 items-center sm:min-h-0` en móvil.
- **`aria-*`:**
  - `StepList`: `<ol aria-label="Progreso del flujo">`, `aria-current="step"` en el paso activo, número de paso en `sr-only`.
  - Pantalla del flujo: un único `<p className="sr-only" aria-live="polite">` con el resumen del paso y estado; no en la lista.
  - Tarjeta de decisión: `<section aria-labelledby="decision-title">`.
  - Botones en envío: `aria-busy` (ya en `SubmitButton`).
  - Diálogo de cancelar: el de `ActionForm` (`<dialog>` con `aria-labelledby`).
  - Badge de avisos: `title` descriptivo; el número ya está en el texto.
- **Movimiento:** el giro del indicador RUNNING y el pulso del indicador de refresco quedan anulados por la regla global `prefers-reduced-motion`; además el pulso usa `motion-safe:`.
- **Refresco:** `AutoRefresh` no roba el foco ni recarga el documento (`router.refresh()` conserva el estado del cliente), y se pausa con la pestaña oculta.

---

## 8. Antes / después

### 8.1 Ficha del producto (escritorio)

```
ANTES
‹ Productos
[img] Guía de café de especialidad en casa        [Editar] [Duplicar] [Lanzar embudo]
      Digital · ● Borrador

DESPUÉS (sin flujo)
‹ Productos
[img] Guía de café de especialidad en casa   [Editar] [Duplicar] [✦ Crear página de venta con IA] [Lanzar embudo]
      Digital · ● Borrador

DESPUÉS (con flujo en espera)
[img] Guía de café de especialidad en casa   [Editar] [Duplicar] [Ver el flujo en curso ● Esperando aprobación] [Lanzar embudo]
```

Móvil (390 px):

```
[Editar] [Duplicar] [Lanzar embudo]
[✦ Crear página de venta con IA      ]   ← ancho completo
```

### 8.2 Pantalla del flujo, esperando aprobación (escritorio)

```
‹ Guía de café de especialidad en casa
[✦] Página de venta con IA                                                   [Cancelar]
    ● Esperando aprobación  [IA simulada] · Iniciado — · Actualizado —

┌ ⌛ Revisa y aprueba la oferta ────────────────────────────────────────────────────┐
│   La página solo se redacta con una oferta aprobada por una persona.               │
├────────────────────────────────────────────────────────────────────────────────────┤
│ Propuesta de valor                                                                 │
│ —                                                                                  │
│ Segmento                         Precio                                            │
│ —                                —                                                 │
│ El precio, la moneda y la garantía vienen de lo registrado por una persona.        │
├────────────────────────────────────────────────────────────────────────────────────┤
│                                   [Editar la oferta] [Aprobar oferta y continuar]  │
└────────────────────────────────────────────────────────────────────────────────────┘

┌ Progreso ─────────────────────────────────────────────┐ ┌ Detalles ─────────────┐
│ (✓) Oferta  ● Completado [IA simulada]  Ver ejecución │ │ Producto   Guía de…   │
│  │  Propuesta del estratega de oferta.                │ │ Oferta     —          │
│ (⌛) Aprobación ● Esperando aprobación                 │ │ Página     Se creará… │
│  │  Esperando la aprobación de la oferta.             │ │ Proveedor  Simulado   │
│ (○) Diseño  ● Pendiente                               │ │ Iniciado   —          │
│  │                                                    │ └───────────────────────┘
│ (○) Redacción  ● Pendiente                            │
│  │                                                    │
│ (○) Revisión  ● Pendiente                             │
└───────────────────────────────────────────────────────┘
```

Antes: la pantalla no existía; el recorrido eran cuatro pantallas sin guía (spec §2).

### 8.3 Pantalla del flujo, fallido (móvil 390 px)

```
‹ Guía de café de…
Página de venta con IA
● Fallido  [IA simulada]
[Cancelar]

┌ ⓧ El flujo se detuvo en Redacción ┐
│ <mensaje del servicio>            │
│ [Reanudar                       ] │
└───────────────────────────────────┘
┌ Progreso ─────────────────────────┐
│ (✓) Oferta ● Completado           │
│     [IA simulada]                 │
│     Ver ejecución                 │
│ (✓) Aprobación ● Completado       │
│ (✓) Diseño ● Completado           │
│ (✕) Redacción ● Fallido           │
│     ┌ ⓧ <error del paso>        ┐ │
│     └───────────────────────────┘ │
│ (○) Revisión ● Pendiente          │
└───────────────────────────────────┘
┌ Detalles ─────────────────────────┐
```

### 8.4 Ficha del embudo

```
ANTES
✓ Embudo creado
  … La redacción con IA está en cola: sigue su estado en Tareas …
┌ Lista de publicación ┐ …

DESPUÉS
┌ [✦] Redacción con IA                         ● Completada   Ver en Tareas ┐
│     Última tarea · <fecha>                                                │
├───────────────────────────────────────────────────────────────────────────┤
│ Redactadas 2   Omitidas 1   Fallidas 0   Con IA simulada 2                │
│ ───────────────────────────────────────────────────────────────────────── │
│ ⚠ Venta: falta una oferta con una versión aprobada.                       │
│   [✦ Crear página de venta con IA]  [Crear oferta]                        │
│ ───────────────────────────────────────────────────────────────────────── │
│ ⚠ 2 páginas se redactaron con el proveedor simulado: reescríbelas o       │
│   redáctalas con un proveedor real.                                       │
└───────────────────────────────────────────────────────────────────────────┘
┌ Lista de publicación ┐ …
```

(Las cifras son ilustrativas del formato; en la pantalla salen del resultado real del job.)

### 8.5 `/tareas`, columna «Resultado»

```
ANTES
{"done":2,"skipped":1,"failed":0,"simulated":2,"notes":["Venta: la página de venta necesita una oferta con una versi…
12,4 s

DESPUÉS
2 redactadas · 1 omitida · 0 fallidas · 2 con IA simulada
⚠ Venta: falta una oferta con una versión aprobada.
Ver embudo
12,4 s
```

### 8.6 Editor de página, sección con avisos

```
ANTES
› [3] Beneficios · Lo que consigues        [IA simulada]

DESPUÉS
⌄ [3] Beneficios · Lo que consigues        [IA simulada] [● 2 avisos]
  ┌ ⚠ Revisa estas afirmaciones ───────────────────────────────┐
  │ • «<fragmento>»: <motivo>                                   │
  │ • «<fragmento>»: <motivo>                                   │
  │ No bloquean la publicación. Desaparecen al guardar la sección.│
  └─────────────────────────────────────────────────────────────┘
  [↑ Subir] [↓ Bajar] [Duplicar] [Eliminar]  Redactado por IA
  …campos…
```

---

## 9. Notas para la implementación

- `lucide-react` ya está: `Sparkles`, `Hourglass`, `LoaderCircle`, `Check`, `X`, `Minus`, `Circle`, `TriangleAlert`, `CircleAlert`. Siempre con `strokeWidth={ICON_STROKE}` y `aria-hidden`.
- Etiquetas: usar las de `labels.ts` previstas en la arquitectura. Para simulación, `SimulatedBadge` («IA simulada»), no un texto «Simulado» nuevo (D-9).
- Fechas en `meta`: formateadas en el servidor con `formatDateTime`; sin `Date.now()` en el render.
- Ningún cambio en `globals.css` es necesario; la línea entre pasos se resuelve con un `span` absoluto (no hace falta `.step-list`).
- Pendiente de decisión del implementador: `productId` para el enlace «Ver el flujo» en `/tareas` (§5.4).
