# Diseño UX/UI: mejora del diseño visual (iteración 1, sistema visual compartido)

Fecha: 2026-10-24 · Entrada: `01-especificacion.md`, `02-arquitectura.md` · Autor: diseñador UX/UI

Referencia de calidad: Linear, Vercel y Stripe Dashboard. Referencia **interna**: el menú lateral recién rediseñado (`src/components/shell/sidebar.tsx`), que el usuario ha validado. Todo lo que sigue busca que el contenido se sienta de la misma familia que ese menú.

> Fuentes revisadas: las 18 capturas de `capturas-antes/` (tomadas hoy a las 15:44–15:45 con la cuenta demo, 1440 px y 390 px), `src/app/globals.css`, `src/components/ui.tsx`, `src/components/form.tsx`, `src/components/shell/sidebar.tsx`, `src/app/(app)/layout.tsx`, `src/app/(app)/admin/layout.tsx`, `src/app/(app)/productos/[id]/page.tsx` y `src/app/(app)/prospectos/page.tsx`. No se tomaron capturas nuevas: las de `capturas-antes/` son del mismo día y del mismo código.

---

## 0. Qué ADN visual tiene el menú lateral (y se extiende al resto)

| Rasgo del menú | Valor exacto en `sidebar.tsx` | Cómo se traslada al contenido |
|---|---|---|
| Iconos | `h-4 w-4`, `strokeWidth={1.75}`, `text-slate-400` → `group-hover:text-slate-600`; activo `text-brand-600` | Todos los iconos de `ui.tsx` y `form.tsx` pasan a 16 px y trazo 1.75 (constante `ICON_STROKE`). Iconos neutros en `slate-400/500`; solo lo activo o lo principal lleva `brand-600`. |
| Texto denso | `text-[13px] leading-5` | Tablas, pestañas, metadatos, «volver», botones pequeños y descripciones de tarjeta usan 13 px. Los formularios y párrafos se quedan en 14 px (`text-sm`). |
| Separadores | `border-slate-200/80` | Todo divisor **interior** (cabecera de tarjeta, filas de tabla, secciones de formulario, pestañas) usa `border-slate-200/80`. El borde **exterior** de superficie usa `border-line` (`slate-200`). |
| Acento | Barra de 3 px `bg-brand-600` en el elemento activo | Un único color de acento. Se repite como subrayado de 2 px en la pestaña activa (`TabNav`) y como franja de 3 px en `Stat` con tono (en ámbar/rojo, no en marca). |
| Estado activo | `bg-slate-100 font-medium text-slate-900` | Hover neutro (`hover:bg-slate-50`, `hover:text-slate-900`) en filas, pestañas y botones fantasma. Nada de hover en color de marca salvo en enlaces. |
| Radios | `rounded-md` (6 px) en ítems, `rounded-lg` (8 px) en cajas, `rounded-xl` (12 px) en menús flotantes | `rounded-md` en botones pequeños y pestañas; `rounded-lg` en controles y botones; `rounded-card` (12 px) en superficies. |

Regla práctica para el desarrollador: **si dudas, copia lo que hace el menú.**

---

## 1. Diagnóstico

Los problemas 1–11 de la especificación se confirman. Añado los que se ven al mirar con ojo de producto. Cada uno indica captura y ruta.

| # | Problema | Captura · ruta | Causa en el código |
|---|---|---|---|
| D1 | **Fuente genérica.** Segoe UI hace que todo parezca un formulario de Windows; los pesos 600 y 500 apenas se distinguen. | Todas | `--font-sans: system-ui…` |
| D2 | **Jerarquía plana en tarjetas.** El título de `Card` (`text-sm font-semibold`) es idéntico al título de `FormSection` (`text-sm font-semibold`): «Organización y límites» frente a «Organización»; «Editar producto» frente a «Datos básicos». | `escritorio_admin.png` · `/admin`; `escritorio_productos_cmvg….png` · `/productos/[id]` | `Card` h2 y `FormSection` p con las mismas clases |
| D3 | **Separadores casi invisibles.** El divisor de `FormSection` (`border-slate-100`) desaparece en pantallas con poco contraste; el de la cabecera de `Card` también. Con fondo `#f8fafc` el resultado parece «flotar». | `escritorio_admin.png`, `escritorio_productos_cmvg….png` | `border-slate-100` |
| D4 | **Cifras sin peso.** `Stat` en `text-xl` con etiqueta en MAYÚSCULAS de 12 px partida en 2–3 líneas («LLAMADAS / SIN COSTE / CONOCIDO»). El valor «Simulado» y «US$ 0,00» no se leen como el dato principal. | `escritorio_admin.png`, `movil_admin.png` · `/admin` | `uppercase tracking-wide`, `text-xl`, rejilla `lg:grid-cols-4` dentro de media columna |
| D5 | **Tarjeta estirada.** «Proveedor de IA y consumo del mes» deja ~600 px de blanco. | `escritorio_admin.png` · `/admin` | Grid estira la `section` |
| D6 | **Cabeceras de tabla gritonas.** MAYÚSCULAS + `font-semibold` + `tracking-wide`: compiten con los datos. El nombre de la fila va en `brand-700`, igual que cualquier enlace. | `escritorio_productos.png`, `escritorio_embudos.png` | `Th` y enlaces `text-brand-700` |
| D7 | **Tabla rota en móvil.** El nombre se parte palabra a palabra («Guía / de / café / de…») y «MARGEN UNITARIO» queda fuera sin aviso. | `movil_productos.png` · `/productos`; `movil_embudos.png` · `/embudos` | Sin columnas ocultables, `px-4` fijo |
| D8 | **Barra de filtros desordenada en móvil.** Selectores de anchos distintos, «Filtrar» suelto, la casilla «Próxima acción vencida» comparte fila con «Filtrar». | `movil_productos.png`, `movil_prospectos.png` | `flex-wrap` con `min-w-40` |
| D9 | **Alturas desiguales.** «COP» (38 px) junto a «Analizar el periodo» (36 px); «Borrador» junto a «Aplicar». | `escritorio_analitica.png` · `/analitica`; ficha de producto | `py-2` + borde en secundarios, sin borde en primario |
| D10 | **Avisos indistinguibles.** El aviso azul y el amarillo son cajas planas de texto; el amarillo del producto se lee como un banner publicitario. Sin icono. | `escritorio_analitica.png`, `escritorio_dashboard.png`, `escritorio_productos_cmvg….png` | `Notice` sin icono |
| D11 | **Cabecera de ficha sin estructura.** «Digital · [Borrador]» metido en la descripción, en 12 px. No hay icono ni línea de metadatos. | `escritorio_productos_cmvg….png` · `/productos/[id]` | `description` con insignias |
| D12 | **Orden de la ficha invertido.** «Embudos de este producto» ocupa todo el ancho con una línea y empuja las cifras; la columna lateral tiene dos tarjetas medio vacías. | `escritorio_productos_cmvg….png` | Maquetación de la página |
| D13 | **Pestañas de Admin que no lo parecen.** Encima del título, todas grises, sin activa; en móvil saltan a dos líneas. | `escritorio_admin.png`, `movil_admin.png` · `/admin` | `admin/layout.tsx` |
| D14 | **Enlace huérfano.** «Ver archivados» flota entre cabecera y tabla. | `escritorio_embudos.png` · `/embudos` | `<p>` suelto, línea 28 |
| D15 | **Icono de página con degradado.** El cuadrado `from-brand-50 to-violet-100` con anillo de marca parece de plantilla y compite con el título; desaparece en móvil. | Todas las cabeceras | `PageHeader` |
| D16 | **Etiquetas de filtros desalineadas.** «Desde/Hasta» con etiqueta suben la fila y los controles sin etiqueta no se alinean abajo de forma fiable. | `escritorio_pedidos.png` · `/pedidos`; `escritorio_analitica.png` | `.filter-label` + controles de altura variable |
| D17 | **Foco doble en campos.** El `:focus-visible` global (fuera de capa) gana a `focus:outline-none` (dentro de `@layer components`), así que un campo enfocado con teclado muestra a la vez el anillo de 4 px y el contorno de 2 px. | Cualquier formulario | Orden de cascada en `globals.css` |
| D18 | **Iconos con trazo 2** en el contenido frente a 1.75 en el menú: el contenido se ve más pesado que la navegación. | `PageHeader`, `EmptyState`, `FormMessage` | lucide por defecto |

Nota sobre las capturas a página completa: el menú lateral corta a 900 px y la barra `FormActions` aparece a mitad del formulario (`escritorio_admin.png`, `escritorio_productos_cmvg….png`). Es un efecto de capturar una página completa con elementos `sticky`, **no** un fallo de la app. QA no debe reportarlo.

---

## 2. Principios de esta iteración

1. **Una sola familia.** Mismo trazo de icono (1.75), mismos separadores (`slate-200/80`), mismo texto denso (13 px) y mismo hover neutro que el menú lateral.
2. **Un solo acento.** `brand-600` solo para: botón primario, elemento activo (pestaña, menú), foco y enlaces al pasar el ratón. Los colores semánticos (ámbar, rojo, verde, azul) solo para estados, siempre con icono o texto que los acompañe.
3. **Jerarquía en 5 niveles, sin MAYÚSCULAS en el contenido.** Página (24 px) → tarjeta (16 px) → sección (14 px semibold) → etiqueta (14 px medium) → ayuda (12–13 px). Las MAYÚSCULAS quedan solo para los títulos de grupo del menú lateral.
4. **Superficies silenciosas, datos protagonistas.** Bordes finos, sombra mínima, sin degradados en el contenido. Las cifras son grandes, tabulares y en `slate-900`.
5. **Densidad cómoda y rejilla de 40 px.** Todo control interactivo mide 40 px (32 px el pequeño en escritorio); filas y cabeceras alinean a esa medida.

---

## 3. Tokens

### 3.1 `@theme` (nombres = contrato de arquitectura; valores ajustados)

```css
@theme {
  /* --font-sans y --font-mono: SIN CAMBIOS (la página pública depende de ellos). */
  --color-app: #f8fafc;      /* bg-app  · slate-50, igual que hoy */
  --color-line: #e2e8f0;     /* border-line · slate-200, borde exterior de superficie */
  --radius-card: 0.75rem;    /* rounded-card · 12 px */
  --shadow-card: 0 1px 2px rgb(15 23 42 / 0.04), 0 1px 1px rgb(15 23 42 / 0.03);
  --shadow-card-hover: 0 1px 2px rgb(15 23 42 / 0.05), 0 4px 12px rgb(15 23 42 / 0.07);
  /* paleta brand-* sin cambios */
}
@theme inline {
  --font-ui: var(--font-inter), ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
}
```

Justificación de los ajustes respecto a `02-arquitectura.md`:
- `--radius-card` **0.75rem** (no 0.875): coincide con `rounded-xl`, que ya usan el panel (fuera de alcance), `.disclosure`, `RadioCardsField` y los menús flotantes del lateral. Con 14 px habría dos radios de tarjeta casi iguales conviviendo en la misma pantalla del panel.
- `--shadow-card` más suave: con un borde `slate-200` la sombra solo debe insinuar elevación (estilo Vercel/Linear). La sombra de 3 px de desenfoque se veía «tarjeta Bootstrap».

### 3.2 Reglas base nuevas en `globals.css`

```css
@layer base {
  /* D17: el foco global pasa a la capa base para que los controles puedan sustituirlo por su anillo. */
  :focus-visible { outline: 2px solid var(--color-brand-600); outline-offset: 2px; }
  ::selection { background: var(--color-brand-100); color: var(--color-brand-900); }
}
body { background: var(--color-app); color: #0f172a; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }
```

> Al mover `:focus-visible` a `@layer base`: comprobar con `grep -rn "outline-none\|outline-hidden" src` que solo lo usan `.field-control` (anillo propio) y `src/lib/lead-form-style.ts` (página pública, con anillo propio). Hoy son exactamente esos dos.

### 3.3 Color (uso por rol)

| Rol | Clase | Contraste sobre blanco |
|---|---|---|
| Texto principal, cifras, títulos | `text-slate-900` | 17.9:1 |
| Texto de cuerpo, celdas | `text-slate-700` | 10.4:1 |
| Texto secundario, descripciones | `text-slate-600` | 7.6:1 |
| Ayudas, metadatos, cabeceras de tabla | `text-slate-500` | 4.8:1 (4.6:1 sobre `bg-app`) |
| Iconos neutros, marcadores, placeholder | `text-slate-400` | 2.6:1 — **nunca** para texto con información |
| Acento: primario, activo, foco | `bg-brand-600` / `text-brand-600` | 6.3:1 |
| Enlace en texto | `text-brand-700` | 7.9:1 |
| Borde exterior de superficie | `border-line` (slate-200) | — |
| Divisor interior | `border-slate-200/80` | — |
| Borde de control | `border-slate-300` (no se aclara: ya está en el límite) | — |
| Fondo de cabecera de tabla, barra de filtros en tarjeta | `bg-slate-50/80` / `bg-slate-50` | — |

### 3.4 Tipografía (Inter variable, `font-ui`)

| Nivel | Uso | Clases |
|---|---|---|
| T1 | `h1` de `PageHeader` | `text-2xl/8 font-semibold tracking-tight text-slate-900` |
| T2 | Cifra de `Stat` | `text-2xl/8 font-semibold tracking-tight tabular-nums text-slate-900` |
| T3 | `h2` de `Card` | `text-base/6 font-semibold text-slate-900` |
| T4 | Título de `FormSection` | `text-sm/5 font-semibold text-slate-900` |
| T5 | Etiqueta de campo | `text-sm/5 font-medium text-slate-700` |
| Cuerpo | Párrafos, descripción de página, `Notice` | `text-sm/6 text-slate-600` (descripción de página) · `text-sm/5` (resto) |
| Denso | Celdas, pestañas, metadatos, descripción de tarjeta, etiqueta de `Stat`, botón pequeño | `text-[13px]/5` |
| Ayuda | Hints, errores de campo, cabeceras de tabla, `dt` | `text-xs/5` |

- Números: `tabular-nums` en `Stat`, columnas numéricas de tabla, contadores y `ResultCount`.
- Texto largo: `text-pretty` en descripciones; `text-balance` en `h1`.
- Sin `uppercase` ni `tracking-wide` en ningún componente de `ui.tsx`/`form.tsx`.

### 3.5 Espaciado y medidas

| Elemento | Valor |
|---|---|
| Relleno de tarjeta | `p-5` (contrato con `FormActions -mx-5 -mb-5`) |
| Cabecera de tarjeta | `px-5 py-3.5` |
| Separación entre bloques de página | `gap-6` / `mb-6` |
| Separación entre `Stat` | `gap-3` |
| Entre cabecera de página y contenido | `mb-6` (sin pestañas) · `mb-6` y pestañas con `mt-5` |
| Control y botón normal | 40 px (`h-10` / `min-h-10`) |
| Botón pequeño | 32 px en ≥ 640 px; 40 px en móvil |
| Fila de tabla | `py-3` → ~44 px con una línea |
| Cabecera de tabla | `h-9` (36 px) |

### 3.6 Radios, bordes, sombras

| Elemento | Radio | Borde | Sombra |
|---|---|---|---|
| Superficies (`Card`, `Stat`, `Table`, `.filter-bar`, `Notice`, `EmptyState`) | `rounded-card` | `border-line` (Notice: tintado; EmptyState: discontinuo `slate-300`) | `shadow-card` (Notice y EmptyState: ninguna) |
| Controles, botones normales, icono de página en móvil | `rounded-lg` | `border-slate-300` | `shadow-xs` |
| Botón pequeño, pestaña (foco), icono de tarjeta | `rounded-md` | — | — |
| Insignias | `rounded-full` | `ring-1 ring-inset` | — |

`.surface` = `rounded-card border border-line bg-white shadow-card`.

Superficie interactiva (solo tarjetas que son enlaces, p. ej. accesos del panel): `.surface transition-[box-shadow,border-color] duration-150 hover:border-slate-300 hover:shadow-card-hover`. Las tarjetas **no** interactivas no cambian al pasar el ratón.

### 3.7 Iconos

- Exportar desde `ui.tsx`: `export const ICON_STROKE = 1.75;`
- Todos los iconos renderizados por `ui.tsx` y `form.tsx` (incluido el `Icon` que recibe `PageHeader`, `Card`, `Stat`, `EmptyState`) llevan `strokeWidth={ICON_STROKE}`.
- lucide-react 1.59 **no** añade la clase `lucide` al SVG, así que no se puede forzar con CSS global sin afectar a otros SVG (p. ej. la vista previa de la página de venta dentro de `main`). Se hace explícito en los componentes.
- Tamaños: 16 px (`h-4 w-4`) por defecto; 14 px (`h-3.5 w-3.5`) en botón pequeño, «volver» e insignias; 18–20 px solo en el icono de página.

---

## 4. Especificación por componente

Notación: «→» indica clases exactas. Las clases de estado van incluidas en la misma cadena salvo que se indique.

### 4.1 Botones (`.btn`, `.btn-*`, `.btn-sm`, `Button`, `LinkButton`, `SubmitButton`)

**Base `.btn`** →
```
inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-transparent px-3.5 py-1.5
text-sm/5 font-medium select-none transition-[color,background-color,border-color,box-shadow] duration-150
disabled:pointer-events-none disabled:opacity-50 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0
```
Se elimina `active:scale-[0.98]` (Linear y Stripe no escalan; el estado activo se marca por color).

| Variante | Normal | Hover | Activo (`:active`) |
|---|---|---|---|
| `.btn-primary` | `bg-brand-600 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_1px_2px_rgb(30_27_75/0.15)]` | `hover:bg-brand-700` | `active:bg-brand-800` |
| `.btn-secondary` | `border-slate-300 bg-white text-slate-800 shadow-xs` | `hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900` | `active:bg-slate-100` |
| `.btn-danger` | `bg-red-600 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_1px_2px_rgb(127_29_29/0.15)]` | `hover:bg-red-700` | `active:bg-red-800` |
| `.btn-ghost` | `text-slate-600` | `hover:bg-slate-100 hover:text-slate-900` | `active:bg-slate-200/70` |

**`.btn-sm`** (declarada después de `.btn`) → `min-h-10 gap-1.5 rounded-md px-2.5 py-1 text-[13px]/5 sm:min-h-8 [&_svg]:h-3.5 [&_svg]:w-3.5`
- Ajuste sobre la arquitectura: `text-[13px]` en vez de `text-xs` (familia del menú) y 40 px en móvil por el objetivo táctil (sección 7).

**Estados comunes:**
- **Foco visible:** contorno global `2px brand-600`, `offset 2px` (capa base). No se añade anillo.
- **Deshabilitado:** `opacity-50`, sin eventos.
- **Cargando** (`SubmitButton`): `disabled` + `aria-busy="true"`; icono `Loader2` `h-4 w-4 animate-spin` + `pendingText`. Regla extra (fuera de `@apply`, para ganar especificidad):
  ```css
  .btn[aria-busy="true"]:disabled { opacity: 0.8; cursor: progress; }
  ```
  Así el botón que se está enviando no parece «roto».
- **Error:** los botones no tienen estado de error; el error se muestra en `FormMessage`/`FieldShell`.
- **Con icono:** icono a la izquierda, mismo color que el texto. Botón solo icono: `.btn .btn-ghost px-0 w-10` (o `w-8` con `sm`) + `aria-label` o `<span class="sr-only">`.

### 4.2 Controles de formulario (`.field-control`)

**Base** →
```
rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm/5 text-slate-900 shadow-xs
transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-slate-400
hover:border-slate-400
focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 focus:outline-none
disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none
read-only:bg-slate-50 read-only:focus:ring-0
aria-[invalid=true]:border-red-400 aria-[invalid=true]:hover:border-red-500 aria-[invalid=true]:focus:border-red-500 aria-[invalid=true]:focus:ring-red-500/15
```
- `input.field-control, select.field-control` → `h-10 py-0` (altura fija; el texto se centra solo).
- `textarea.field-control` → sin altura fija, `py-2 leading-5` (como hoy).
- `select.field-control` → igual que hoy (chevron, `pr-9`). Cambiar el color del chevron a `%2394a3b8` (slate-400), como los iconos neutros del menú.
- `input[type=search]` → igual que hoy (lupa slate-400, `pl-9`).
- `input[type=date]` → sin cambios de estilo; `h-10` le aplica.

| Estado | Aspecto |
|---|---|
| Normal | Borde `slate-300`, fondo blanco, `shadow-xs` |
| Hover | Borde `slate-400` |
| Foco | Borde `brand-500` + anillo 4 px `brand-500/15`. **Solo** el anillo: el contorno global no aparece (D17). |
| Deshabilitado | Borde `slate-200`, fondo `slate-50`, texto `slate-500`, cursor no permitido |
| Solo lectura | Fondo `slate-50`, sin anillo al enfocar (el contorno global sí, para teclado) |
| Error | Borde `red-400` (hover/foco `red-500`, anillo rojo) **+** mensaje con icono debajo (no solo color) |
| Enviando | `form[aria-busy=true] .field-control { opacity: .7 }` (como hoy) |

### 4.3 `FieldShell` (solo estilos; `id`, `htmlFor`, `aria-*` intactos)

```
<div class="flex flex-col gap-1.5">
  <div class="flex items-baseline justify-between gap-2">
    <label class="text-sm/5 font-medium text-slate-700">Nombre<span aria-hidden class="ml-0.5 text-red-600">*</span></label>
    <span aria-hidden class="text-xs tabular-nums text-slate-500">19/80</span>   ← contador (≥ 90 %: text-amber-700)
  </div>
  {control}
  <p id="…-error" class="flex items-start gap-1.5 text-xs/5 font-medium text-red-700"><CircleAlert class="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden/>…</p>
  <p id="…-hint" class="text-xs/5 text-slate-500">…</p>
</div>
```
Cambios: asterisco `red-500 → red-600`, contador `slate-400 → slate-500`, error `red-600 → red-700`, `leading-relaxed → /5`. El orden (etiqueta, control, error, ayuda) no cambia.

`CheckboxField` (interruptor): sin cambios de estructura; etiqueta `text-sm/5 font-medium text-slate-800`, ayuda `text-xs/5 text-slate-500`.

### 4.4 `FormSection`

```
<fieldset class="@container border-t border-slate-200/80 pt-6 first:border-t-0 first:pt-0">
  <legend class="sr-only">…</legend>
  <div class="grid grid-cols-1 gap-x-10 gap-y-4 @3xl:grid-cols-[14rem_minmax(0,1fr)]">
    <div aria-hidden>
      <p class="text-sm/5 font-semibold text-slate-900">Datos básicos</p>
      <p class="mt-1 text-[13px]/5 text-slate-500 text-pretty">Cómo se llama, qué es y para quién.</p>
    </div>
    <div class="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">…</div>
  </div>
</fieldset>
```
- Divisor `slate-100 → slate-200/80` (D3).
- `gap-y-5` entre campos (antes `gap-4`): con etiqueta + ayuda, 16 px dejaba los campos pegados.
- La jerarquía queda T3 (Card 16 px) > T4 (sección 14 px semibold `slate-900`) > T5 (etiqueta 14 px medium `slate-700`).

### 4.5 `FormActions`

```
sticky bottom-0 z-10 -mx-5 -mb-5 mt-2 flex flex-wrap items-center justify-end gap-3
rounded-b-card border-t border-slate-200/80 bg-white/90 px-5 py-3 backdrop-blur
supports-[backdrop-filter]:bg-white/75 [grid-column:1/-1]
```
- Pista (`hint`): `basis-full text-xs/5 text-slate-500 sm:mr-auto sm:basis-auto`.
- Móvil (< 640 px): los botones se reparten la fila → añadir `max-sm:[&>.btn]:flex-1`.

### 4.6 `FormMessage` (resultado del formulario)

Mismo patrón que `Notice` (4.11) para que «guardado» y «error» se vean igual que los avisos: `mb-4 flex items-start gap-3 rounded-card border px-4 py-3 text-sm/5`; icono `CircleCheck`/`CircleAlert` `mt-0.5 h-4 w-4 shrink-0` con `strokeWidth={ICON_STROKE}` en `emerald-600`/`red-600`; texto `emerald-900`/`red-900`; fondo `emerald-50/70`/`red-50/70`; borde `emerald-200`/`red-200`. `role` sin cambios.

### 4.7 `PageHeader`

**Anatomía (orden DOM del contrato):**
```
<div class="mb-6">
  [back]   <Link class="group mb-3 inline-flex items-center gap-1 rounded-md text-[13px]/5 font-medium text-slate-500 transition-colors hover:text-slate-900">
             <ChevronLeft class="h-4 w-4 transition-transform group-hover:-translate-x-0.5" strokeWidth={1.75} aria-hidden/>Productos</Link>
  <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
    <div class="flex min-w-0 items-start gap-3 sm:gap-4">
      [icon] <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-brand-600 shadow-xs ring-1 ring-slate-200 sm:h-11 sm:w-11 sm:rounded-xl">
               <Icon class="h-4.5 w-4.5 sm:h-5 sm:w-5" strokeWidth={1.75} aria-hidden/></span>
      <div class="min-w-0 sm:pt-1.5">          ← centra ópticamente el título con el icono de 44 px
        <h1 class="text-2xl/8 font-semibold tracking-tight text-balance text-slate-900">…</h1>
        [meta] <div class="mt-2 flex flex-wrap items-center gap-2 text-[13px]/5 text-slate-500">…</div>
        [description] <p class="mt-1.5 max-w-3xl text-sm/6 text-pretty text-slate-600">…</p>
      </div>
    </div>
    [actions] <div class="flex flex-wrap items-center gap-2 sm:shrink-0 [&>*]:whitespace-nowrap">…</div>
  </div>
  [tabs] <div class="mt-5">{tabs}</div>
</div>
```
Con `icon` y sin `back` en móvil: `sm:pt-1.5` no aplica; el icono de 36 px y el título de 32 px de línea quedan alineados arriba (aceptable). Si no hay icono, el bloque de texto no lleva `sm:pt-1.5`.

- Icono: **tile blanco con anillo** en lugar del degradado índigo-violeta (D15). Es el mismo lenguaje que la caja de organización del menú (`border-slate-200 bg-white shadow-xs`). El color de marca queda en el trazo.
- `meta`: convención para las páginas → texto plano y `Badge`, separados por `gap-2`; si hay dos textos seguidos, separador `<span aria-hidden class="text-slate-300">·</span>`.
- Estados: el `h1` no es interactivo. «Volver»: hover `slate-900`, foco con contorno global (`rounded-md` le da forma). Sin `actions`, la fila no reserva espacio.
- **Vacío / cargando / error:** no aplica (contenido del servidor).

### 4.8 `TabNav` (nuevo) y `AdminTabs`

```
<nav aria-label="Administración" class="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
  <ul class="flex min-w-max gap-5 border-b border-slate-200/80 sm:gap-6">
    <li>
      <Link aria-current="page"? class="
        relative -mb-px inline-flex h-10 items-center rounded-t-md text-[13px]/5 font-medium whitespace-nowrap
        text-slate-600 transition-colors hover:text-slate-900
        after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-transparent after:transition-colors
        hover:after:bg-slate-300
        aria-[current=page]:text-slate-900 aria-[current=page]:after:bg-brand-600
        focus-visible:outline-offset-[-2px]">General</Link>
    </li>
  </ul>
</nav>
```
| Estado | Aspecto |
|---|---|
| Normal | Texto `slate-600`, sin subrayado |
| Hover | Texto `slate-900`, subrayado 2 px `slate-300` |
| Activa | Texto `slate-900` + subrayado 2 px `brand-600` + `aria-current="page"` (no solo color: también cambia el peso visual por el subrayado) |
| Foco visible | Contorno global con `offset -2px` (no lo corta el `overflow`) |
| Móvil | Una sola línea, desplazable, sangra hasta el borde de la pantalla (`-mx-4 px-4`) |

- `border-b` va en el `ul` con `min-w-max`, así el divisor acompaña a todas las pestañas al desplazar.
- `AdminTabs` (cliente): tras montar, si la activa no es visible, `el.scrollIntoView({ inline: "nearest", block: "nearest" })` sobre el enlace activo. Es opcional y no produce salto vertical. Necesario porque a 390 px «Auditoría» queda fuera de la vista (≈ 415 px de pestañas en 358 px).
- En `/embudos`: `label="Vista de embudos"`, items «Activos» (`/embudos`) y «Archivados» (`/embudos?archivados=1`). **Sin recuentos** (arquitectura §4).

### 4.9 `Card`

```
<section class="surface h-fit | h-full(stretch) {className}">
  [header] <header class="flex items-center gap-3 border-b border-slate-200/80 px-5 py-3.5">
    [icon]  <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-50 text-slate-500 ring-1 ring-inset ring-slate-200/80">
              <Icon class="h-4 w-4" strokeWidth={1.75} aria-hidden/></span>
    <div class="min-w-0 flex-1">
      <h2 class="text-base/6 font-semibold text-slate-900">Organización y límites</h2>
      [description] <p class="mt-0.5 text-[13px]/5 text-pretty text-slate-500">…</p>
    </div>
    [actions] <div class="flex shrink-0 items-center gap-2">…</div>
  </header>
  <div class="p-5">{children}</div>
</section>
```
- La cabecera se pinta si hay `title`, `actions`, `icon` o `description` (contrato). Si solo hay `actions`, el `div` del título queda vacío con `flex-1` y las acciones a la derecha.
- Icono de tarjeta **neutro** (`slate-500` sobre `slate-50`): el acento de marca se reserva para el icono de página y lo activo (principio 2).
- Acciones de cabecera: usar `size="sm"` (`.btn-sm`) o enlace `text-[13px] font-medium text-brand-700 hover:text-brand-800 hover:underline underline-offset-2`.

| Estado | Aspecto |
|---|---|
| Normal | `.surface`, sin hover |
| Interactiva (si toda la tarjeta es enlace) | Ver «superficie interactiva» §3.6; foco con contorno global en el enlace |
| Vacía | El contenido decide: texto `text-sm text-slate-500` («Sin variantes.») o `EmptyState` sin borde. Nunca cifras de relleno. |
| Error | `Notice tone="red"` como primer hijo del cuerpo |
| Cargando | No aplica (servidor). Si en el futuro hay `loading.tsx`: bloques `animate-pulse rounded-md bg-slate-100` de `h-4` dentro de `p-5` |

### 4.10 `Badge`

- **Sin `dot`: clases y marcado idénticos a hoy (CA-15).** No se toca.
- **Con `dot`:** se añade `gap-1.5` y un `<span aria-hidden class="h-1.5 w-1.5 shrink-0 rounded-full {dotColor}" />` antes del texto. Propuesta de color por tono (mejora sobre `bg-current`, que en `gray` daría un punto casi negro):

| Tono | Punto |
|---|---|
| `gray` | `bg-slate-400` |
| `blue` | `bg-blue-500` |
| `green` | `bg-emerald-500` |
| `yellow` | `bg-amber-500` |
| `red` | `bg-red-500` |
| `purple` | `bg-violet-500` |

El significado lo lleva el texto («Borrador», «Activo»), así que no depende solo del color. `OriginBadge` no cambia.

Mapa recomendado para estados de producto en la ficha: `DRAFT → gray`, `ACTIVE → green`, `ARCHIVED → gray` (el mismo criterio que hoy: `ACTIVE ? green : gray`).

### 4.11 `Notice`

```
<div role="status|alert" class="flex gap-3 rounded-card border px-4 py-3 text-sm/5 {tono}">
  <Icon aria-hidden class="mt-0.5 h-4 w-4 shrink-0 {iconColor}" strokeWidth={1.75}/>
  <div class="min-w-0 flex-1 [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-2 [&_code]:rounded [&_code]:bg-white/70 [&_code]:px-1 [&_code]:py-px [&_code]:font-mono [&_code]:text-[12px]">
    [title] <p class="font-semibold">Modo simulado</p>
    <div class="mt-0.5 {bodyColor}">…</div>      ← sin title: sin mt
  </div>
</div>
```
| Tono | Contenedor | Icono | Cuerpo | `role` |
|---|---|---|---|---|
| `blue` | `border-blue-200 bg-blue-50/70 text-blue-900` | `Info` · `text-blue-600` | `text-blue-800` | `status` |
| `yellow` | `border-amber-200 bg-amber-50/70 text-amber-900` | `TriangleAlert` · `text-amber-600` | `text-amber-800` | `status` |
| `red` | `border-red-200 bg-red-50/70 text-red-900` | `CircleAlert` · `text-red-600` | `text-red-800` | `alert` |
| `green` | `border-emerald-200 bg-emerald-50/70 text-emerald-900` | `CircleCheck` · `text-emerald-600` | `text-emerald-800` | `status` |

- Sin sombra: un aviso no es una superficie.
- El icono distingue el tipo sin depender del color (D10).
- Enlaces dentro: subrayados siempre (fondo tintado = el color solo no basta).

### 4.12 `Stat`

```
<div class="surface relative flex h-full flex-col overflow-hidden p-4
            {warning: border-amber-200 before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-amber-500}
            {danger:  border-red-200   before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-red-500}">
  <div class="flex items-start gap-1.5">
    [icon] <Icon aria-hidden class="mt-0.5 h-4 w-4 shrink-0 {default: text-slate-400 · warning: text-amber-600 · danger: text-red-600}" strokeWidth={1.75}/>
    <p class="text-[13px]/5 font-medium text-pretty text-slate-600">
      [warning/danger] <span class="sr-only">Advertencia: | Alerta: </span>Gasto del mes</p>
  </div>
  <p class="mt-2 text-2xl/8 font-semibold tracking-tight tabular-nums text-slate-900 [overflow-wrap:anywhere]">US$ 0,00</p>
  [hint] <p class="mt-1 text-xs/5 text-slate-500">0 % de US$ 5,00</p>
</div>
```
- Icono por defecto de tono (si no se pasa `icon`): `warning → TriangleAlert`, `danger → CircleAlert`. Con tono `default` y sin `icon`: sin icono.
- La franja de 3 px repite la barra activa del menú (misma anchura `w-0.75`), en color semántico.
- El valor siempre en `slate-900`: el tono lo comunican franja, borde, icono y el texto `sr-only`.
- Valor desconocido: el servicio pasa «—» o «desconocido»; se muestra igual, sin color especial.
- `ai-status.tsx`: contenedor `@container` y rejilla `grid grid-cols-2 gap-3 @xl:grid-cols-4` (contrato). En media columna de `/admin` (~520 px) quedan 2×2 y las etiquetas caben en 1–2 líneas (CA-10).

### 4.13 `DescriptionList`

```
<dl class="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
  <div><dt class="text-xs/5 font-medium text-slate-500">Moneda</dt>
       <dd class="mt-0.5 text-sm/5 whitespace-pre-line text-slate-900">COP</dd></div>
```
Sin `uppercase`/`tracking-wide`. Vacío: «—» (como hoy).

### 4.14 `EmptyState`

Solo `rounded-xl → rounded-card` y el icono con `strokeWidth={ICON_STROKE}`. Se conserva todo lo demás (validado en la especificación). Fuera de una tarjeta lleva su borde discontinuo; dentro de `Card`, las páginas pueden seguir usándolo tal cual.

### 4.15 `Table`, `Th`, `Td`, `TableLink`

```
<div class="surface table-scroll">
  <table class="min-w-full text-[13px]/5 [&_tbody_tr]:border-t [&_tbody_tr]:border-slate-200/80 [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-slate-50/70">
    <thead class="…sin cambios en páginas…">
      <th scope="col" class="h-9 border-b border-slate-200/80 bg-slate-50/80 px-3 py-2 text-left text-xs/5 font-medium whitespace-nowrap text-slate-500 sm:px-4 {hideBelow}">Margen unitario</th>
    <tbody>
      <td class="px-3 py-3 align-top text-slate-700 sm:px-4 {hideBelow}">…</td>
```
- Se sustituye `divide-y divide-slate-200` por `border-t` en filas de `tbody` (el primer borde lo pone el `Th`). Si se prefiere no tocar la estructura, vale `divide-y divide-slate-200/80`.
- **Cabeceras sin mayúsculas** (decisión pedida por la arquitectura): `text-xs font-medium text-slate-500`, en mayúscula inicial. Es el estilo de Linear/Stripe y elimina D6. Las páginas ya escriben los textos en mayúscula inicial («Nombre», «Margen unitario»).
- Columnas numéricas: la página añade `text-right tabular-nums` en `Th` y `Td`.
- Primera columna con nombre: `min-w-40` (productos) para que no se parta palabra a palabra.
- `hideBelow`: `{ sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell" }` (literales).

**`TableLink`** →
```
rounded-sm font-medium text-slate-900 decoration-brand-300 underline-offset-2 transition-colors
hover:text-brand-700 hover:underline
```
Subtexto bajo el nombre (p. ej. producto del embudo, estado en móvil): `mt-0.5 block text-xs/5 text-slate-500`.

**`.table-scroll`** (CSS puro, fuera de `@apply`):
```css
.table-scroll {
  overflow-x: auto;
  background-color: #fff;
  background-image:
    linear-gradient(to right, #fff 30%, rgb(255 255 255 / 0)),
    linear-gradient(to left, #fff 30%, rgb(255 255 255 / 0)),
    radial-gradient(farthest-side at 0 50%, rgb(15 23 42 / 0.12), transparent),
    radial-gradient(farthest-side at 100% 50%, rgb(15 23 42 / 0.12), transparent);
  background-position: left center, right center, left center, right center;
  background-repeat: no-repeat;
  background-size: 40px 100%, 40px 100%, 12px 100%, 12px 100%;
  background-attachment: local, local, scroll, scroll;
}
```
Las filas con hover `bg-slate-50/70` son semitransparentes: la sombra sigue viéndose a través de ellas (deseado).

| Estado | Aspecto |
|---|---|
| Fila normal | Fondo blanco, divisor `slate-200/80` |
| Fila hover | `bg-slate-50/70` (como el hover del menú) |
| Enlace de fila foco | Contorno global sobre el enlace (`rounded-sm`) |
| Desbordada | Sombra de 12 px en el borde con contenido oculto |
| Vacía | La página muestra `EmptyState` en lugar de la tabla (como hoy) |
| Filtrada sin resultados | `EmptyState` con título «Sin resultados» y `ResultCount` con «Limpiar filtros» (como hoy) |

### 4.16 `.filter-bar`

**Contenedor:** `mb-4 grid grid-cols-2 gap-2 rounded-card border border-line bg-white p-2 shadow-card sm:flex sm:flex-wrap sm:items-end`
- Dentro de una `section`: `border-slate-200/80 bg-slate-50 shadow-none` (como hoy).

**Hijos (< 640 px):**
```css
.filter-bar > * { @apply w-full min-w-0; }
.filter-bar > input[type="hidden"] { display: none; }
.filter-bar > input[type="search"],
.filter-bar > .btn,
.filter-bar > button { @apply col-span-2; }
```
**Hijos (≥ 640 px):** `sm:w-auto`; `.field-control` y `label > .field-control` con `sm:min-w-40`; buscador `sm:min-w-56 sm:flex-1`; botones `sm:col-auto`.

**Etiqueta de filtro** `.filter-label` → `flex flex-col gap-1 text-xs/5 font-medium text-slate-500`. Con `items-end` y controles de 40 px, «Desde/Hasta» y los campos sin etiqueta quedan alineados por abajo (D16).

**Casilla como filtro** (p. ej. «Próxima acción vencida» en `/prospectos`): las páginas ya la escriben como `label` con borde. Regla para que mida lo mismo que un control y no dependa de `self-stretch`:
```css
.filter-bar > label:not(.filter-label) { @apply col-span-2 min-h-10 sm:col-auto; }
```
Así en móvil ocupa su propia fila y «Filtrar» la siguiente (D8). Estados de esa etiqueta (ya en la página): hover `border-slate-400`, marcada `border-brand-500 bg-brand-50 text-brand-800`, foco del `checkbox` con el contorno global.

**Botón «Filtrar»:** `.btn .btn-secondary` (como hoy), 40 px. En móvil, todo el ancho.

### 4.17 `ResultCount`

`mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[13px]/5 text-slate-500`; número `font-semibold tabular-nums text-slate-700`; «Limpiar filtros» `text-brand-700 hover:text-brand-800 hover:underline underline-offset-2` con `X` `h-3.5 w-3.5` trazo 1.75. Sin otros cambios.

### 4.18 `.disclosure`

Sin cambios de estructura. `rounded-xl` = `rounded-card` (mismo valor); se puede dejar. El `summary` pasa de `text-brand-700` a `text-slate-700 hover:text-slate-900 hover:bg-slate-50` y el «+» a `bg-slate-100 text-slate-600` para no añadir un segundo acento por pantalla. **Opcional** en esta iteración; si se hace, revisar `/investigaciones/[id]` y `/prospectos/[id]`.

---

## 5. Pantallas

### 5.1 Ficha de producto (`/productos/[id]`)

```
← Productos
Guía de café de especialidad en casa                         [Lanzar embudo]
Digital  ● Borrador                                           (meta: texto + Badge dot)
──────────────────────────────────────────────────────────────────────────────
┌ Precio ─────┐ ┌ Coste variable ┐ ┌ Margen unitario ┐ ┌ Disponibilidad ┐   grid-cols-2 lg:grid-cols-4 gap-3 mb-6
│ $ 49.000    │ │ $ 0            │ │ $ 49.000        │ │ Disponible     │
│             │ │ Coste + envío… │ │ 100 % del precio│ │                │
└─────────────┘ └────────────────┘ └─────────────────┘ └────────────────┘
[⚠ Los costes por unidad suman 0. …]                                         Notice yellow, mb-6
┌ Editar producto ──────────────────────────┐  ┌ Embudos de este producto ┐
│ Datos básicos | campos…                   │  │ Guía de café…        ›   │
│ ───────────────                           │  │ 3 pasos · 3 publicados   │
│ Precio y costes | campos…                 │  └──────────────────────────┘
│ …                                         │  ┌ Estado ──────────────────┐
│ [barra fija: Los campos con *…  Guardar] │  │ [Borrador      ▾][Aplicar]│
└───────────────────────────────────────────┘  └──────────────────────────┘
                                               ┌ Variantes ───────────────┐
                                               └──────────────────────────┘
```
- Rejilla: `grid grid-cols-1 gap-6 xl:grid-cols-3`; formulario `xl:col-span-2`; lateral `flex flex-col gap-6` (las tarjetas con `h-fit` por defecto).
- **Lista compacta de embudos** (cuerpo de `Card` con `p-5`):
  ```
  <ul class="-my-2 divide-y divide-slate-200/80">
    <li><Link href="/embudos/{id}" class="group -mx-2 flex items-center gap-3 rounded-md px-2 py-2.5 transition-colors hover:bg-slate-50">
      <span class="min-w-0 flex-1">
        <span class="block truncate text-[13px]/5 font-medium text-slate-900 group-hover:text-brand-700">{nombre}</span>
        <span class="block text-xs/5 tabular-nums text-slate-500">{n} pasos · {m} publicados</span>
      </span>
      <ChevronRight class="h-4 w-4 shrink-0 text-slate-400 group-hover:text-slate-600" strokeWidth={1.75} aria-hidden/>
    </Link></li>
  ```
  Se mantiene la condición actual (`funnels.length ? … : null`): si no hay embudos, la tarjeta no aparece; la acción «Lanzar embudo» ya está en la cabecera.
- **Estado:** `ActionForm className="flex items-end gap-2"`; `SelectField` `min-w-0 flex-1`; `SubmitButton variant="secondary"` (40 px = 40 px, CA-4).
- Icono de página: opcional; si se pasa, `Package` (el mismo del menú).

### 5.2 Listado de productos (`/productos`)

```
Escritorio                                                     Móvil (390)
[▣] Productos                              [Nuevo producto]    [▣] Productos
    Productos digitales, físicos…                                  Productos digitales…
┌──────────────────────────────────────────────────────────┐   [Nuevo producto]
│ (🔍 Buscar por nombre           ) [Todos los tipos ▾]    │   ┌──────────────────────┐
│                       [Activos y borradores ▾] [Filtrar] │   │(🔍 Buscar por nombre)│
└──────────────────────────────────────────────────────────┘   │[Tipos ▾ ][Estado ▾ ] │
1 producto                                                     │[      Filtrar       ]│
┌ Nombre ──────────────── Tipo ── Estado ─── Precio ─ Margen ┐ └──────────────────────┘
│ Guía de café de…        Digital ● Borrador $ 49.000 $ 49.000│ ┌ Nombre ──── Margen u.┐
│                                                     100 %   │ │ Guía de café $ 49.000│
└─────────────────────────────────────────────────────────────┘ │ de especial… 100 %   │
                                                                │ ● Borrador           │
                                                                └──────────────────────┘
```
- `hideBelow`: Tipo `sm`, Estado `sm`, Precio `md` (contrato); Margen se mantiene.
- Estado bajo el nombre en móvil: `<span class="mt-1 block sm:hidden"><Badge dot …/></span>`.
- En la tabla, el estado puede usar `Badge dot` también en escritorio (recomendado; el aspecto sin `dot` no cambia para nadie más).

### 5.3 Listado de embudos (`/embudos`)

```
[▽] Embudos                                                 [Nuevo embudo]
    Secuencias de páginas: captación, venta y gracias…
 Activos   Archivados
 ━━━━━━━  ─────────────────────────────────────────────────────────────────  (TabNav dentro de PageHeader)
┌ Embudo ─────────────────────────── Pasos ─────────────── Publicadas ── Actualizado ┐
│ Guía de café de especialidad…      Captación → Venta …   ● 3 de 3      19/10/2026  │
│ Guía de café de especialidad…  (subtexto xs slate-500)                             │
└────────────────────────────────────────────────────────────────────────────────────┘
```
- `hideBelow`: Pasos `md`, Actualizado `sm`. En 390 px quedan «Embudo» y «Publicadas».
- Desaparece el `<p>` «Ver archivados» (D14, CA-17).

### 5.4 Administración (`/admin` y subpáginas)

```
[⚙] Administración
    Configuración de la organización, límites de IA y políticas de publicación.
 General   Miembros   Tarifas de IA   Integraciones   Auditoría
 ━━━━━━━  ─────────────────────────────────────────────────────
┌ Organización y límites ───────────────┐ ┌ Proveedor de IA y consumo del mes ──┐
│ Organización                          │ │ ⚠ Modo simulado                      │
│ Nombre, moneda…  | [Nombre      ]     │ │   Las respuestas … `AI_DEFAULT_…`    │
│ ───────────────                       │ │ ┌ Proveedor ─┐ ┌ Gasto del mes ──┐  │
│ Límites de IA    | […] […]            │ │ │ Simulado   │ │ US$ 0,00        │  │
│ …                                     │ │ └────────────┘ └─────────────────┘  │
│ [barra fija ……… Guardar configuración]│ │ ┌ Llamadas del mes ┐┌ Llamadas sin…┐ │
└───────────────────────────────────────┘ │ └──────────────────┘└──────────────┘ │
                                          └──────────────────────────────────────┘  ← h-fit, acaba aquí
```
- Rejilla de la página: igual (`grid-cols-1 gap-6 xl:grid-cols-2`); las tarjetas dejan de estirarse por `h-fit`.
- `Stat` de consumo en 2×2 dentro de media columna (rejilla `@container`).
- Iconos de tarjeta opcionales: «Organización y límites» → `Building2`; «Proveedor de IA…» → `Cpu`.

### 5.5 Rentabilidad (`/analitica`)

Solo hereda: filtros alineados a 40 px, `Notice` con icono `Info`, `Card` con jerarquía nueva, «Moneda» y «Analizar el periodo» a la misma altura (CA-4). Sin gráficos ni cifras nuevas.

### 5.6 Panel (`/dashboard`)

Fuera de alcance de rediseño. Hereda fuente, `Notice`, `Card` (con `h-fit`) y botones pequeños. **Revisar:** la columna derecha («Tu espacio de trabajo», «Tu cuenta») y la tarjeta «Uso de IA» ya no se estiran; si queda un hueco que parezca roto, usar `stretch` solo en esa tarjeta.

---

## 6. Responsive

Puntos de ruptura de Tailwind: `sm` 640, `md` 768, `lg` 1024 (aparece el menú lateral), `xl` 1280.

| Elemento | 390 px | 768 px | 1440 px |
|---|---|---|---|
| Marco | Barra superior del menú; `main px-4 py-6` | Barra superior; `px-6 py-6` | Menú lateral 240 px; `px-8 py-8`; contenido `max-w-7xl` (~1136 px útiles) |
| `PageHeader` | Icono 36 px; acciones debajo del texto, en fila con `flex-wrap`; título 24 px | Icono 44 px; acciones a la derecha | Igual que 768 |
| `TabNav` | Una línea, desplazable, sangra al borde; pestaña activa visible por `scrollIntoView` (admin) | Todas visibles | Todas visibles |
| `.filter-bar` | Rejilla 2 columnas: buscador, casilla y botón a todo el ancho; selectores 50/50 | `flex-wrap` alineado abajo; buscador `flex-1` | Una sola fila en la mayoría de listados |
| `Table` | Solo columnas primarias; estado bajo el nombre; `px-3`; sombra si aún desborda | Aparecen columnas `sm` y `md` | Todas |
| `Stat` (página) | 2 columnas | 2 columnas (`lg:grid-cols-4` empieza en 1024) | 4 columnas |
| `Stat` (dentro de tarjeta, `@container`) | 2 columnas | 2 o 4 según el ancho de la tarjeta (`@xl` = 576 px) | 2 columnas en media columna de admin |
| Ficha de producto | Una columna: cabecera → cifras → aviso → formulario → embudos → estado → variantes | Una columna | Formulario 2/3 + lateral 1/3 |
| `FormSection` | Título encima de los campos; campos en 1 columna | Campos en 2 columnas (`sm`) | Título a la izquierda (14rem) cuando el formulario mide ≥ 48rem (`@3xl`) |
| `FormActions` | Pista a todo el ancho; botones reparten la fila | Pista a la izquierda, botones a la derecha | Igual |
| `.btn-sm` | 40 px de alto | 32 px | 32 px |

Nota de orden en la ficha a 390 px: con `xl:grid-cols-3`, la columna lateral va **después** del formulario largo. Es aceptable en esta iteración (la cabecera y las cifras ya dan el resumen). En la iteración 3 se valorará mover «Estado» arriba en móvil.

---

## 7. Accesibilidad

- **Contraste AA:** texto informativo nunca por debajo de `slate-500` sobre blanco (4.8:1) o sobre `bg-app`/`slate-50` (4.6:1). `slate-400` solo en iconos decorativos y placeholder (siempre hay etiqueta visible o `aria-label`). Texto sobre fondos tintados de `Notice`: tono-800/900 (≥ 7:1). Blanco sobre `brand-600`: 6.3:1; sobre `red-600`: 4.8:1.
- **Foco visible:** contorno global `2px brand-600 offset 2px` en `@layer base`; controles de formulario con anillo `ring-4 brand-500/15` + borde `brand-500` (sustituye al contorno, no se suman). Pestañas con `outline-offset: -2px` para que el `overflow` no lo recorte. No se elimina ningún foco.
- **Objetivos táctiles (móvil):** controles y botones 40 px; `.btn-sm` 40 px por debajo de `sm`; pestañas `h-10`; filas de la lista de embudos ≥ 40 px (`py-2.5` + 2 líneas); «Volver» se queda en 20 px de alto pero con `py-2 -my-2` si QA lo marca (recomendado: añadir `py-2 -my-2` desde ya).
- **ARIA:**
  - `TabNav`: `<nav aria-label>`, `aria-current="page"` en la activa. No usar `role="tablist"`: son enlaces de navegación, no pestañas de panel.
  - Iconos decorativos: `aria-hidden` siempre (`PageHeader`, `Card`, `Notice`, `Stat`, `Badge dot`, chevrons).
  - `Notice`: `role="alert"` (rojo) / `role="status"` (resto), sin cambios.
  - `Stat` con tono: `sr-only` «Advertencia:» / «Alerta:» antes de la etiqueta.
  - `SubmitButton`: `aria-busy` + `disabled` mientras envía (como hoy).
  - `FieldShell`: `htmlFor`, `aria-describedby`, `aria-invalid` sin tocar (CA-19).
  - Tabla desplazable: el contenedor `.table-scroll` puede recibir foco por teclado si desborda; añadir `tabIndex={0}` **no** es necesario porque las celdas contienen enlaces enfocables que provocan el desplazamiento.
- **No depender del color:** estados con texto (`Badge`), avisos con icono distinto por tono, `Stat` con icono + franja + texto oculto, pestaña activa con subrayado, errores con icono y mensaje.
- **Movimiento:** solo transiciones de color/sombra de 150 ms; ya cubiertas por `prefers-reduced-motion` en `globals.css`. Se elimina el `scale` de `:active`.
- **Columnas ocultas:** solo secundarias; el estado se recoloca bajo el nombre; todo está en la ficha de detalle. El origen REAL/TEST/DEMO no se oculta en ningún listado.

---

## 8. Antes / después (resumen)

| Pantalla | Antes | Después |
|---|---|---|
| Todas | Segoe UI, iconos trazo 2, títulos de tarjeta = títulos de sección | Inter, iconos trazo 1.75, jerarquía 24 / 16 / 14 semibold / 14 medium / 12–13 |
| Cabecera | Icono con degradado (oculto en móvil); estado dentro de la descripción | Tile blanco con anillo e icono de marca (visible en móvil); línea `meta` con `Badge dot`; pestañas al pie |
| Tarjetas | `rounded-xl`, divisor `slate-100`, se estiran en rejilla | `.surface`, divisor `slate-200/80`, `h-fit`, icono y descripción opcionales |
| Cifras | `PRECIO` 12 px en mayúsculas partido; cifra 20 px | «Precio» 13 px; cifra 24 px tabular; franja + icono en avisos |
| Tablas | Cabecera en MAYÚSCULAS semibold; nombre en índigo; columnas cortadas en móvil | Cabecera 12 px medium `slate-500`; nombre `slate-900` → marca al pasar; columnas ocultables + sombra de desplazamiento |
| Filtros | Anchos irregulares en móvil; alturas 36/38 px | Rejilla 2 columnas en móvil; todo a 40 px y alineado abajo |
| Avisos | Cajas planas de texto | Icono por tono, radio de tarjeta, enlaces y `code` legibles |
| Admin | Enlaces grises encima del título, en dos líneas en móvil | Pestañas bajo el título con subrayado `brand-600`, una línea desplazable |
| Embudos | «Ver archivados» suelto | Pestañas «Activos / Archivados» en la cabecera |

**`/admin`, 1440 px — antes:**
```
 General  Miembros  Tarifas de IA  Integraciones  Auditoría        ← sin activa, encima
 ─────────────────────────────────────────────────────
 [◇] Administración
 ┌ Organización y límites ─────┐ ┌ Proveedor de IA… ───────────────┐
 │ Organización   (mismo peso) │ │ [aviso amarillo sin icono]      │
 │ …                           │ │ PROVEE│GASTO │LLAMA│LLAMADAS    │
 │                             │ │ DOR   │DEL   │DAS  │SIN COSTE   │
 │                             │ │       │MES   │DEL  │CONOCIDO    │
 │                             │ │                                 │
 │                             │ │        (600 px en blanco)       │
 └─────────────────────────────┘ └─────────────────────────────────┘
```
**Después:** ver §5.4.

**`/productos`, 390 px — antes:**
```
┌ NOMBRE   TIPO    ESTADO     PRECIO ┊ (MARGEN cortado)
│ Guía     Digital [Borrador] $ 49.0…┊
│ de café
│ de especialidad
│ en casa
```
**Después:** ver §5.2.

---

## 9. Checklist para el desarrollador

1. `ICON_STROKE` exportado y aplicado en todos los iconos de `ui.tsx` y `form.tsx`.
2. `:focus-visible` movido a `@layer base`; comprobar que un campo enfocado con teclado muestra **solo** el anillo.
3. Tokens con los valores de §3.1 (nombres del contrato).
4. Ninguna clase `uppercase`/`tracking-wide` queda en `ui.tsx`/`form.tsx`.
5. `Badge` sin `dot`: `git diff` de su rama sin `dot` vacío de cambios de clases.
6. Medir CA-4 y CA-13 tras los pasos 4 y 8 del orden de implementación.
7. Pasada visual extra por `/contactos`, `/ofertas`, `/agentes`, `/aprobaciones`, `/prospectos` (casilla en filtros) y `/pedidos` (Desde/Hasta) a 390 y 1440 px.

---

## Resumen

- El sistema visual se alinea con el ADN del menú lateral: iconos 16 px con trazo 1.75, texto denso de 13 px, divisores `slate-200/80` y `brand-600` como único acento.
- Tokens con los nombres del contrato (`bg-app`, `border-line`, `rounded-card` = 12 px, `shadow-card` más suave) y jerarquía tipográfica en 5 niveles con Inter, sin mayúsculas en el contenido.
- Especificación completa con clases Tailwind 4 y estados de botones, controles, `FieldShell`, `FormSection`, `FormActions`, `PageHeader`, `TabNav`, `Card`, `Badge`, `Notice`, `Stat`, `DescriptionList`, `Table`/`TableLink`, `.filter-bar` y las cuatro pantallas.
- Ajustes razonados a la arquitectura: radio 0.75 rem, `.btn-sm` a 13 px y 40 px en móvil, foco global en `@layer base` (corrige foco doble), color de punto por tono en `Badge dot`.

Archivo creado: `docs/specs/2026-10-24-diseno-visual/03-diseno-ux.md`
