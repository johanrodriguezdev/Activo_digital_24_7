# Diseño UX/UI: mejoras del módulo de Productos

Fecha: 2026-10-24 · Entrada: `01-especificacion.md`, `02-arquitectura.md` (si se contradicen, manda la arquitectura) · Autor: diseñador UX/UI

Referencia de calidad: Linear, Vercel, Stripe Dashboard, Shopify Admin (catálogo) y Attio (fichas por pestañas). Referencia **interna**: el sistema visual de la iteración anterior (`docs/specs/2026-10-24-diseno-visual/03-diseno-ux.md`), ya implementado en `src/components/ui.tsx`, `src/components/form.tsx` y `src/app/globals.css`. Este documento **no cambia tokens**: los reutiliza y añade los componentes nuevos que pide el módulo.

> Fuentes revisadas: las 6 capturas de `capturas-antes/` (de hoy, 1440 px y 390 px, cuenta demo), `src/components/ui.tsx`, `src/components/form.tsx`, `src/app/globals.css`, `src/app/(app)/productos/page.tsx` y `src/lib/labels.ts`. No se tomaron capturas nuevas: las de `capturas-antes/` son del mismo día y del mismo código, y `/proveedores` aún no existe.
>
> Datos de los ejemplos: solo el producto demo visible en las capturas («Guía de café de especialidad en casa», Digital, Borrador, $ 49.000). Todo lo demás se escribe como «—», «desconocido» o con marcadores `N`, `X`, `AAAA-MM-DD`.

---

## 1. Diagnóstico

| # | Problema | Captura · ruta | Consecuencia para esta iteración |
|---|---|---|---|
| P1 | **El listado no tiene nada visual.** Una sola fila de texto en una tabla de 1136 px; no hay miniatura ni forma de reconocer un producto de un vistazo. | `escritorio_productos.png` · `/productos` | Cuadrícula con miniatura y miniatura de 40 px en la tabla. |
| P2 | **Descripción de página larga** (2 líneas en escritorio, 3 en móvil) que repite una advertencia («no incluye publicidad») que ahora deja de ser cierta. | `escritorio_productos.png`, `movil_productos.png` | Texto nuevo, una línea: «Catálogo con costes, proveedor y rentabilidad por unidad.» |
| P3 | **La barra de filtros no admite 7 controles.** Hoy con 3 ya ocupa 3 filas en móvil (≈ 150 px). Con categoría, proveedor, origen, disponibilidad y orden serían 6 filas (≈ 300 px) antes del primer producto. | `movil_productos.png` · `/productos` | Filtros primarios a la vista y el resto tras «Más filtros» (§4.3). |
| P4 | **La ficha es un formulario.** El 80 % de la altura en escritorio y casi toda en móvil (≈ 4200 px) es el formulario de edición en línea; los datos de consulta (descripción, características) solo se ven como campos editables. | `escritorio_productos_cmvg….png`, `movil_productos_cmvg….png` · `/productos/[id]` | Ficha de lectura por pestañas; edición en `/productos/[id]/editar`. |
| P5 | **Variantes sin números.** La tarjeta «Variantes» solo tiene nombre y precio; el formulario de alta ocupa más que la lista. | `escritorio_productos_cmvg….png` | Pestaña Variantes con tabla de rentabilidad por variante. |
| P6 | **Aviso de costes mezcla conceptos.** «Si hay costes de producción, entrega, plataforma o comisiones de pago…» invita a meter la comisión en «Otros costes» (doble conteo con el nuevo campo). | `escritorio_productos_cmvg….png` | Avisos separados y precisos; pista de «Otros costes» sin «plataforma». |
| P7 | **Proveedor como texto libre** dentro de «Según el tipo», mezclado con versión e inventario. | `escritorio_productos_nuevo.png` · `/productos/nuevo` | Sección «Proveedor y abastecimiento» con selector. |
| P8 | **«Según el tipo»** obliga a leer cada pista («Solo productos físicos», «Solo productos digitales») para saber qué rellenar. | `escritorio_productos_nuevo.png` | Secciones por tema (Inventario, Digital) con descripción que dice a quién aplica. |
| P9 | **Cabecera de ficha sin imagen** y con «Lanzar embudo» como única acción; no hay «Editar» ni «Duplicar». | `escritorio_productos_cmvg….png` | Cabecera con `media`, Editar, Duplicar y Lanzar embudo. |
| P10 | En la columna derecha, «Estado» y «Variantes» quedan a la misma altura que el formulario: en 1440 px hay ≈ 1000 px de columna vacía. | `escritorio_productos_cmvg….png` | Resumen con rejilla equilibrada (§5.3). |

Nota (igual que en la iteración anterior): en las capturas de página completa, la barra fija `FormActions` aparece a mitad del formulario («Guardar cambios» sobre «Nombre» en `movil_productos_cmvg….png`). Es un efecto de capturar una página completa con `sticky`, no un fallo real: en el navegador la barra queda pegada al borde inferior de la ventana. QA no debe reportarlo.

---

## 2. Principios de esta iteración

1. **Consultar ≠ editar.** La ficha se lee de un vistazo (cifras, avisos, enlaces); los formularios largos viven en `/editar`. En la ficha solo hay formularios cortos de objetos hijos (imagen, enlace, variante, «coste comprobado»).
2. **Lo desconocido se ve como desconocido.** Nunca un 0 ni un hueco en blanco cuando falta un dato: «desconocido» + qué falta + un enlace para completarlo. Los cálculos de rentabilidad llevan siempre la frase «Estimación de planificación con tus datos».
3. **Un solo acento y avisos con texto.** `brand-600` solo para lo activo y lo principal (pestaña, vista, imagen principal, botón primario). Stock, coste caducado y pérdida usan ámbar/rojo **con palabra** («Stock bajo», «Sin stock», «Coste sin comprobar», «Pérdida»).
4. **Lo externo se anuncia.** Todo enlace que sale de la app lleva icono `ExternalLink`, muestra el dominio y dice «se abre en otra pestaña» a lectores de pantalla.
5. **Móvil primero en el catálogo.** Cuadrícula de 2 columnas, filtros plegados, pestañas desplazables, objetivos de 40 px.

---

## 3. Tokens

**Sin cambios** respecto a la iteración anterior (§3 de `2026-10-24-diseno-visual/03-diseno-ux.md`). Recordatorio de los que más se usan aquí:

| Token / rol | Clase |
|---|---|
| Superficie | `.surface` = `rounded-card border border-line bg-white shadow-card` |
| Superficie interactiva (tarjeta de producto) | `.surface transition-[box-shadow,border-color] duration-150 hover:border-slate-300 hover:shadow-card-hover` |
| Divisor interior | `border-slate-200/80` |
| Texto denso | `text-[13px]/5` |
| Ayuda / metadatos | `text-xs/5 text-slate-500` |
| Cifras | `tabular-nums`; cifra grande `text-2xl/8 font-semibold tracking-tight text-slate-900` |
| Iconos | `h-4 w-4` (14 px en `.btn-sm` e insignias), `strokeWidth={ICON_STROKE}` (1.75) |
| Control / botón | 40 px; `.btn-sm` 32 px en ≥ 640 px y 40 px en móvil |
| Radios | `rounded-card` (12 px) superficies · `rounded-lg` (8 px) controles, miniaturas ≥ 56 px · `rounded-md` (6 px) miniaturas ≤ 40 px, botón pequeño |

**Tokens nuevos de uso (sin variables CSS nuevas):**

| Uso | Clases |
|---|---|
| Fondo de marcador de imagen | `bg-slate-50` + `ring-1 ring-inset ring-slate-200/80` |
| Icono de marcador | `text-slate-300` (decorativo, `aria-hidden`) |
| Fondo de imagen cargando | `bg-slate-100` (el contenedor; la imagen lo tapa al cargar) |
| Imagen principal (galería) | `ring-2 ring-brand-600 ring-offset-2` |
| Zona de subida | `border border-dashed border-slate-300 bg-slate-50/60` → hover `border-slate-400 bg-slate-50` |
| Valor negativo / pérdida | `text-red-700` + palabra «pérdida» o signo «−» (nunca solo color) |
| Valor heredado (variante) | valor en `text-slate-500` + texto «del producto» `text-xs/5` |

---

## 4. Componentes compartidos nuevos o ampliados

Todos van en `ui.tsx`, `form.tsx` o `media.tsx` según el contrato de la arquitectura (§3.1). Donde propongo algo que el contrato no recoge, lo marco con **[ajuste]** y lo justifico.

### 4.1 `PageHeader` con `media`

`media` sustituye al tile del icono. En la ficha de producto es la imagen principal (o el marcador).

```
<div class="flex min-w-0 items-start gap-3 sm:gap-4">
  [media] <Link href="?pestana=imagenes" aria-label="Ver imágenes del producto"
                class="shrink-0 rounded-lg">
            <Thumbnail src alt="" size="lg" />          ← h-11 w-11 (44 px) móvil · sm:h-14 sm:w-14 (56 px)
          </Link>
  <div class="min-w-0 sm:pt-1">                          ← con media: pt-1 (centra con 56 px)
    <h1 …/> [meta] [description]
```
- El enlace a «Imágenes» es un atajo; si el usuario no tiene imágenes, el marcador lleva igualmente a la pestaña (donde está la zona de subida si tiene `data:write`).
- `alt=""` porque el nombre ya está en el `h1`; el enlace tiene su `aria-label`.
- Foco: contorno global sobre el enlace (`rounded-lg` le da forma).

### 4.2 `SegmentedNav` (alternador por enlaces)

Para «Tabla / Cuadrícula» en el listado y «Real / Prueba / Demostración» en Ventas.

```
<nav aria-label="Vista del listado" class="inline-flex shrink-0 rounded-lg bg-slate-100 p-0.5 ring-1 ring-inset ring-slate-200/80">
  <Link href="…&vista=tabla" aria-current="page"?
        class="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-[13px]/5 font-medium whitespace-nowrap
               text-slate-600 transition-colors hover:text-slate-900
               focus-visible:outline-offset-0 sm:h-7 sm:px-2.5
               aria-[current=page]:bg-white aria-[current=page]:text-slate-900 aria-[current=page]:shadow-xs
               aria-[current=page]:ring-1 aria-[current=page]:ring-slate-200">
    <Rows3 class="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden/>Tabla
  </Link>
  <Link …><LayoutGrid …/>Cuadrícula</Link>
</nav>
```
| Estado | Aspecto |
|---|---|
| Normal | Texto `slate-600` sobre `slate-100` |
| Hover | Texto `slate-900` |
| Activo | «Píldora» blanca con sombra y anillo, texto `slate-900`, `aria-current="page"` (forma, no solo color) |
| Foco visible | Contorno global con `offset 0` (no lo corta el contenedor) |
| Deshabilitado | No aplica (son enlaces). Si una opción no tiene sentido, no se pinta. |

Altura total: 40 px en móvil (`h-9` + `p-0.5`×2), 32 px en escritorio, igual que `.btn-sm`.

Iconos: `Rows3` (Tabla), `LayoutGrid` (Cuadrícula). En Ventas, sin iconos.

### 4.3 Barra de filtros del listado: `.filter-panel` **[ajuste]**

La arquitectura solo prevé ensanchar `.filter-bar` para 7 controles. Eso deja 6 filas en móvil (P3). Propongo un panel con una fila primaria siempre visible y los filtros secundarios en un `<details>` nativo (sin JS, compatible con el formulario GET, estado expandido anunciado por el navegador).

**Decisión de estructura:** el `summary` no puede contener campos (rompería el teclado), y mover el `summary` de fila al abrir el panel produce un salto visual. Por eso el `details` ocupa siempre su propia fila, debajo de la primaria, y el `summary` es un botón pequeño de texto alineado a la izquierda.

```html
<form role="search" class="filter-panel">
  <input type="hidden" name="vista" value="tabla|cuadricula">
  <input type="search" name="q" class="field-control" aria-label="Buscar por nombre o SKU" placeholder="Buscar por nombre o SKU">
  <select name="orden" class="field-control" aria-label="Ordenar">…</select>
  <button class="btn btn-secondary">Filtrar</button>
  <details open={hayFiltrosSecundarios} class="group/more">
    <summary>
      <SlidersHorizontal aria-hidden/>Más filtros
      {n > 0 && <span class="rounded-full bg-brand-50 px-1.5 text-xs/5 font-semibold tabular-nums text-brand-700 ring-1 ring-inset ring-brand-200">{n}<span class="sr-only"> activos</span></span>}
      <ChevronDown aria-hidden class="transition-transform group-open/more:rotate-180"/>
    </summary>
    <div>
      Categoría ▾  Proveedor ▾  Origen ▾  Disponibilidad ▾  Tipo ▾  Estado ▾
    </div>
  </details>
</form>
```

**CSS en `globals.css` (`@layer components`).** Bloque nuevo y aislado: `.filter-bar` no cambia para los demás listados. Solo usa utilidades de Tailwind (en Tailwind 4, `@apply` no admite clases de componente como `.surface` o `.btn`).

```css
.filter-panel {
  @apply mb-4 grid grid-cols-2 items-end gap-2 rounded-card border border-line bg-white p-2 shadow-card
         sm:grid-cols-[minmax(0,1fr)_14rem_auto];
}
.filter-panel > input[type="hidden"] { display: none; }
.filter-panel > input[type="search"] { @apply col-span-2 sm:col-span-1; }
.filter-panel > details { @apply col-span-full; }
.filter-panel > details > summary {
  @apply inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-md px-2.5 text-[13px]/5
         font-medium text-slate-600 select-none hover:bg-slate-100 hover:text-slate-900 sm:min-h-8
         [&::-webkit-details-marker]:hidden [&_svg]:h-3.5 [&_svg]:w-3.5;
}
.filter-panel > details > div {
  @apply mt-2 grid grid-cols-2 gap-2 border-t border-slate-200/80 pt-2 sm:grid-cols-3 lg:grid-cols-6;
}
.filter-panel > details select { @apply w-full min-w-0; }
```

Disposición resultante:
- **Móvil:** buscador a todo el ancho; Orden y Filtrar al 50 %; «Más filtros» debajo; al abrirse, 6 selectores en 2 columnas.
- **≥ 640 px:** buscador, Orden (14rem) y Filtrar en una fila; «Más filtros» debajo; al abrirse, 3 columnas (6 en `lg`).

Comportamiento:
- **Filtros activos:** el `summary` muestra su número en una insignia `bg-brand-50 text-brand-700`, con «activos» en `sr-only`.
- **Apertura:** el servidor pone `open` si hay algún filtro secundario activo, para que el usuario vea qué está filtrando.
- **Opciones** (todas en español, desde `labels.ts`):
  - Orden: «Más recientes», «Precio: de menor a mayor», «Precio: de mayor a menor», «Margen: de menor a mayor», «Margen: de mayor a menor».
  - Categoría: «Todas las categorías» y la lista.
  - Proveedor: «Todos los proveedores» y la lista.
  - Origen: «Todos los orígenes», Propio, Dropshipping, Bajo pedido, Digital.
  - Disponibilidad: «Toda la disponibilidad», Disponible, Limitado, Agotado, Preventa, «Stock bajo o agotado» (`stock_bajo`).
  - Tipo y Estado: como hoy.
- **Etiquetas:** cada `select` lleva `aria-label`. No hay etiqueta visible, pero el texto de la opción vacía dice qué filtra.

Estados:

| Estado | Aspecto |
|---|---|
| Normal | Texto `slate-600` |
| Hover | Fondo `slate-100` |
| Foco | Contorno global |
| Abierto | Chevron girado (`group-open/more:rotate-180`) |
| Con filtros activos | Insignia con el número de filtros |

### 4.4 Barra de resultados del listado

```
<div class="mb-3 flex flex-wrap items-center justify-between gap-2 [&>p]:mb-0">
  <ResultCount …/>                                  ← izquierda
  <div class="flex items-center gap-2">
    <a href="/productos/exportar?{filtros}" class="btn btn-secondary btn-sm max-sm:w-10 max-sm:px-0" download>
      <Download aria-hidden/><span class="max-sm:sr-only">Exportar CSV</span>
    </a>
    <SegmentedNav label="Vista del listado" …/>
  </div>
</div>
```
- `title="Exporta los productos que cumplen los filtros actuales"` en el botón de exportar (la `sr-only` ya lo nombra en móvil).
- La exportación es una descarga directa: sin estado de carga propio (el navegador muestra la descarga).

### 4.5 Aviso de stock en el listado

Solo si `countStockAlerts > 0` y el filtro `stock_bajo` **no** está activo. Encima de la barra de resultados.

```
<Notice tone="yellow">
  <span class="tabular-nums font-medium">{N}</span> productos con stock bajo o agotado.
  <Link href="/productos?disponibilidad=stock_bajo&vista=…">Ver solo esos</Link>
</Notice>
```
Singular: «1 producto con stock bajo o agotado.» Con el filtro activo, el aviso desaparece y `ResultCount` muestra «N productos con estos filtros · Limpiar filtros».

### 4.6 `Thumbnail` e `ImagePlaceholder` (`media.tsx`)

| `size` | Medida | Radio | Uso |
|---|---|---|---|
| `sm` | `h-10 w-10` (40 px) | `rounded-md` | Fila de tabla, lista de proveedores |
| `md` | `h-16 w-16` (64 px) | `rounded-lg` | Reservado |
| `lg` | `h-11 w-11 sm:h-14 sm:w-14` | `rounded-lg` | Cabecera de ficha |
| `fill` | `h-full w-full` | hereda | Cuadrícula y galería (el padre fija `aspect-square`) |

**Anatomía:**
```
<span class="relative block shrink-0 overflow-hidden bg-slate-100 ring-1 ring-inset ring-slate-200/80 {size} {radius}">
  <img src alt referrerPolicy="no-referrer" loading="lazy" decoding="async"
       class="h-full w-full object-cover" onError={→ estado error}/>
</span>
```

| Estado | Aspecto |
|---|---|
| Cargando | Fondo `bg-slate-100` del contenedor; sin spinner (la imagen aparece encima al cargar) |
| Cargada | Imagen `object-cover` |
| Sin imagen (`src = null`) | `ImagePlaceholder`: `flex items-center justify-center bg-slate-50` + `Package` `text-slate-300` (`h-4 w-4` en `sm`, `h-5 w-5` en `lg`, `h-8 w-8` en `fill`). En `fill` añade debajo `text-xs/5 text-slate-500` «Sin imagen». |
| Error de carga (URL externa rota, archivo borrado) | El mismo marcador con `ImageOff` en lugar de `Package`; en `fill`, texto «Imagen no disponible». `title="No se pudo cargar la imagen"`. **[ajuste]** la arquitectura dice «marcador con `Package`»; propongo `ImageOff` para que el usuario distinga «no hay imagen» de «la imagen se ha roto» (útil en dropshipping, donde los enlaces caducan). Si se prefiere el contrato literal, vale `Package` + el texto. |

Nunca `next/image`; nunca una imagen de relleno inventada.

### 4.7 `StockBadge`

```
alert = "OUT" → <Badge dot tone="red">Sin stock</Badge>
alert = "LOW" → <Badge dot tone="yellow">Stock bajo</Badge>
alert = null  → nada
```
- Opcional **[ajuste]**: prop `title` para el detalle («Stock 3 · aviso con 5 o menos»), pasado por la página con datos reales.
- El texto lleva el significado; el punto es refuerzo.

### 4.8 `ExternalLink`

```
<a href target="_blank" rel="noopener noreferrer nofollow"
   class="inline-flex max-w-full items-center gap-1 rounded-sm font-medium text-brand-700 underline-offset-2
          hover:text-brand-800 hover:underline {className}">
  <span class="truncate">{children}</span>
  <ExternalLinkIcon class="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden/>
  <span class="sr-only"> (se abre en otra pestaña)</span>
</a>
```
- Protocolo no válido (no `http:`/`https:`): `<span class="break-all text-slate-700">{texto}</span>`, sin icono ni enlace.
- `children` por defecto: el dominio (`new URL(href).host` sin `www.`). La URL completa va en `title`.
- Estados: normal `brand-700`; hover `brand-800` + subrayado; foco contorno global; visitado igual que normal.

### 4.9 Lista de enlaces externos (`LinkList`, en la pestaña Proveedor)

```
<ul class="-my-1 divide-y divide-slate-200/80">
  <li class="flex items-center gap-3 py-2.5">
    <span aria-hidden class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-50 text-slate-500 ring-1 ring-inset ring-slate-200/80">
      <Link2 class="h-4 w-4" strokeWidth={1.75}/></span>
    <div class="min-w-0 flex-1">
      <ExternalLink href={url}>{label ?? host}</ExternalLink>
      <p class="truncate text-xs/5 text-slate-500" title={url}>{host}{ruta abreviada}</p>
    </div>
    [data:write] <ActionForm action={deleteSupplierLinkAction} confirmMessage="Se quitará este enlace del producto. No afecta a la página del proveedor." confirmLabel="Quitar enlace">
      <button class="btn btn-ghost btn-sm w-10 px-0 sm:w-8" aria-label="Quitar enlace {label ?? host}"><Trash2/></button>
    </ActionForm>
  </li>
</ul>
```
- Sin favicons (los cargaría el navegador desde el dominio del proveedor; innecesario y filtra el uso).
- **Vacío:** `text-sm/5 text-slate-500` «Sin enlaces. Añade el enlace del producto en la tienda del proveedor para abrirlo desde aquí.»
- **Formulario de alta** (data:write), bajo la lista, separado por `border-t border-slate-200/80 pt-4 mt-4`:
  `ActionForm className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_14rem_auto] sm:items-end"`: `TextField type="url" name="url" label="URL del producto" placeholder="https://…" inputMode="url" required` · `TextField name="label" label="Etiqueta (opcional)" maxLength={80} placeholder="Ej.: tienda principal"` · `SubmitButton variant="secondary" pendingText="Añadiendo…"` «Añadir enlace».
  - Error de URL: error de campo («Introduce una URL que empiece por http:// o https://», «La URL no puede incluir usuario ni contraseña», «La URL es demasiado larga (máximo 2000 caracteres)»).
  - Con 10 enlaces: el formulario se sustituye por `text-xs/5 text-slate-500` «Has llegado al máximo de 10 enlaces. Quita uno para añadir otro.»
- Contador en la cabecera de la tarjeta (`actions`): `text-xs/5 tabular-nums text-slate-500` «N de 10».

### 4.10 Zona de subida: `FileField` + `FetchForm` (`form.tsx`)

**Anatomía** (dentro de `FieldShell`, con etiqueta visible «Subir archivo»):
```
<div class="relative flex flex-col items-center justify-center gap-2 rounded-card border border-dashed border-slate-300
            bg-slate-50/60 px-4 py-8 text-center transition-colors
            hover:border-slate-400 hover:bg-slate-50
            has-[input:focus-visible]:border-brand-500 has-[input:focus-visible]:ring-4 has-[input:focus-visible]:ring-brand-500/15
            data-[drag=true]:border-brand-500 data-[drag=true]:bg-brand-50/60
            aria-[invalid=true]:border-red-400 aria-[invalid=true]:bg-red-50/40">
  <span aria-hidden class="flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-500 shadow-xs ring-1 ring-slate-200">
    <ImageUp class="h-5 w-5" strokeWidth={1.75}/></span>
  <p class="text-sm/5 text-slate-700"><span class="font-medium text-brand-700">Elige una imagen</span> o arrástrala aquí</p>
  <p id="…-hint" class="text-xs/5 text-slate-500">JPG, PNG o WebP · máximo 5 MB</p>
  <input id type="file" name="file" accept="image/jpeg,image/png,image/webp"
         aria-describedby="…-hint …-error" class="absolute inset-0 h-full w-full cursor-pointer opacity-0"/>
</div>
```
- El `input` cubre toda la zona: clic, toque y **soltar archivo** funcionan de forma nativa. `data-drag` (opcional, `onDragEnter/Leave`) solo cambia el estilo.
- Tras elegir archivo, la zona se compacta y muestra el archivo:
  ```
  [Thumbnail local (URL.createObjectURL), sm]  foto.jpg · 1,2 MB          [Cambiar]
  ```
  (`text-[13px]/5 font-medium text-slate-900` + tamaño `text-xs/5 text-slate-500 tabular-nums`). La vista previa local se revoca al desmontar.
- Comprobación previa en cliente (solo para avisar antes; el servidor valida de nuevo): tamaño > 5 MB o tipo de navegador fuera de la lista → error de campo inmediato y botón deshabilitado.
- Debajo: `TextField name="altText" label="Texto alternativo (opcional)" maxLength={200} hint="Describe la imagen para quien no puede verla."` y `SubmitButton pendingText="Subiendo…"` «Subir imagen».

| Estado | Aspecto y texto |
|---|---|
| Vacío | Zona discontinua con icono y textos de arriba |
| Hover / arrastrando | Borde `slate-400` / borde `brand-500` + fondo `brand-50/60` |
| Foco (teclado) | Borde `brand-500` + anillo `brand-500/15` en la zona (el input es invisible) |
| Archivo elegido | Fila compacta con vista previa, nombre y tamaño; botón «Subir imagen» activo |
| Subiendo | `form aria-busy`; botón «Subiendo…» con `Loader2`; zona `opacity-70 pointer-events-none`. Sin barra de progreso (`fetch` no la da); el mensaje dice «Subiendo la imagen…» en una región `aria-live="polite"` |
| Correcto | `FormMessage` verde «Imagen añadida.»; el formulario se vacía; `router.refresh()` la muestra en la galería |
| Error de tipo | Error de campo: «Formato no admitido. Usa JPG, PNG o WebP (SVG y GIF no se admiten).» |
| Error de tamaño | «La imagen pesa X MB. El máximo es 5 MB.» (X = tamaño real, una cifra decimal) |
| Archivo vacío | «El archivo está vacío.» |
| Máximo alcanzado | La zona no se pinta; en su lugar `text-xs/5 text-slate-500` «Has llegado al máximo de 10 imágenes. Elimina una para añadir otra.» |
| Límite de frecuencia (429) | `FormMessage` rojo «Has subido muchas imágenes en poco tiempo. Inténtalo más tarde.» |
| Sin sesión (401) / sin permiso (403) | «Tu sesión ha caducado. Vuelve a iniciar sesión.» / «Tu rol no permite subir imágenes.» |
| Error de red | «No se pudo subir la imagen. Revisa la conexión e inténtalo de nuevo.» |
| Sin JS | El formulario no funciona (decisión de arquitectura §1.2); se acepta en el área privada. Añadir `<noscript><p class="text-xs text-slate-500">La subida de archivos necesita JavaScript. Puedes añadir la imagen por URL.</p></noscript>` |

### 4.11 Formulario «Pegar URL de imagen»

`ActionForm` con `TextField type="url" name="url" label="URL de la imagen" placeholder="https://…" inputMode="url" required hint="Solo https. La imagen se carga desde su sitio de origen: si allí la cambian o la borran, dejará de verse."` + `TextField altText` + `SubmitButton variant="secondary" pendingText="Añadiendo…"` «Añadir por URL».
Errores de campo: «La URL de una imagen debe empezar por https://», «La URL no puede incluir usuario ni contraseña», «La URL es demasiado larga (máximo 2000 caracteres)». No hay vista previa antes de guardar (el servidor no la descarga y la arquitectura no prevé vista previa en cliente; tras guardar se ve en la galería y, si está rota, con el marcador de error).

### 4.12 Galería (`ImageGallery`)

```
<ul class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" aria-label="Imágenes del producto">
  <li class="flex flex-col overflow-hidden rounded-lg border border-line bg-white {principal: ring-2 ring-brand-600 ring-offset-2}">
    <div class="relative aspect-square border-b border-slate-200/80">
      <Thumbnail src alt={altText ?? ""} size="fill"/>
      [principal] <span class="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-xs font-medium text-slate-900 shadow-xs ring-1 ring-slate-200">
                    <Star class="h-3 w-3 fill-brand-600 text-brand-600" aria-hidden/>Principal</span>
    </div>
    <div class="flex flex-1 flex-col gap-2 p-2.5">
      <p class="truncate text-xs/5 text-slate-500" title>{subida: "JPG · 1,2 MB" | externa: <ExternalLink href>{host}</ExternalLink>}</p>
      <p class="line-clamp-2 text-xs/5 {alt ? 'text-slate-700' : 'text-amber-800'}">
        {alt ?? <><TriangleAlert class="mr-1 inline h-3.5 w-3.5" aria-hidden/>Sin texto alternativo</>}</p>
      [data:write] <div class="mt-auto flex items-center gap-1">
        [no principal] <SubmitButton size="sm" variant="ghost" pendingText="…"><Star/>Principal</SubmitButton>   ← aria-label="Marcar como principal"
        <details class="relative"> <summary class="btn btn-ghost btn-sm w-10 px-0 sm:w-8" aria-label="Editar texto alternativo"><Pencil/></summary> … </details>
        <ActionForm confirmMessage="Se eliminará esta imagen del producto. Si es una imagen subida, también se borrará el archivo." confirmLabel="Eliminar imagen">
          <button class="btn btn-ghost btn-sm ml-auto w-10 px-0 text-red-700 hover:bg-red-50 hover:text-red-800 sm:w-8" aria-label="Eliminar imagen"><Trash2/></button>
        </ActionForm>
      </div>
    </div>
  </li>
```
- **Editar texto alternativo:** el `details` abre debajo de la fila de acciones (no flotante, `relative` → contenido en flujo con `col-span` del `li`): `TextField name="altText" label="Texto alternativo" maxLength={200}` + `SubmitButton size="sm"` «Guardar».
- **Principal**: anillo de marca + insignia «Principal» con estrella **y** texto (no solo color). Es siempre la primera de la rejilla.
- **Imagen rota**: el marcador `ImageOff` «Imagen no disponible» en el cuadro; las acciones siguen disponibles (el usuario puede borrarla).
- **Lector (VIEWER)**: sin fila de acciones; solo imagen, origen y texto alternativo.
- **Vacía**: la galería no se pinta; la tarjeta muestra `EmptyState` sin borde: icono `Images`, «Este producto aún no tiene imágenes», descripción «Sube una foto o pega la URL de la imagen del proveedor.» (lector: «Este producto aún no tiene imágenes.» sin descripción de acción).

### 4.13 Tarjeta de producto (cuadrícula) — `product-grid.tsx`

```
<li>
 <article class="group surface relative flex h-full flex-col overflow-hidden transition-[box-shadow,border-color] duration-150
                 hover:border-slate-300 hover:shadow-card-hover has-[a:focus-visible]:border-brand-500">
  <div class="relative aspect-square border-b border-slate-200/80">
    <Thumbnail src alt="" size="fill"/>
    [data:write] <ActionForm action={duplicateProductAction} confirmMessage="Se creará «Copia de {nombre}» en borrador. Las imágenes subidas no se copian." confirmLabel="Duplicar"
                  className="absolute right-2 top-2 z-10 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
      <button class="btn btn-secondary btn-sm w-10 px-0 sm:w-8" aria-label="Duplicar {nombre}"><Copy/></button>
    </ActionForm>
  </div>
  <div class="flex flex-1 flex-col gap-1.5 p-3 sm:p-4">
    <h3 class="line-clamp-2 text-[13px]/5 font-medium text-slate-900 sm:text-sm/5">
      <Link href="/productos/{id}" class="rounded-sm after:absolute after:inset-0 focus-visible:outline-none group-hover:text-brand-700">{nombre}</Link></h3>
    [categoría] <p class="truncate text-xs/5 text-slate-500">{categoría}</p>
    <p class="mt-1 text-base/6 font-semibold tabular-nums text-slate-900">{precio}</p>
    <p class="text-xs/5 tabular-nums text-slate-600">
      Margen {margen} · {%}      ← pérdida: <span class="text-red-700">Margen −$X (pérdida)</span>
    </p>
    <div class="mt-auto flex flex-wrap gap-1 pt-2">
      <Badge dot tone=estado>{estado}</Badge>
      [origen] <Badge>{Dropshipping}</Badge>
      <StockBadge/>
      [coste UNCHECKED|STALE] <Badge dot tone="yellow">Coste sin comprobar</Badge>
    </div>
  </div>
 </article>
</li>
```
- **Enlace estirado:** un único enlace (el nombre) cubre la tarjeta con `after:absolute after:inset-0`. El botón Duplicar está por encima (`z-10`). El foco del enlace se muestra en el **borde de la tarjeta** (`has-[a:focus-visible]:border-brand-500` + contorno global en la tarjeta vía `has-[a:focus-visible]:outline-2 outline-brand-600 outline-offset-2`), porque el contorno del texto quedaría pequeño.
- **Imagen `alt=""`**: el nombre ya está al lado; evita leerlo dos veces.
- **Duplicar visible siempre en móvil** (no hay hover); en escritorio aparece al pasar el ratón o al tabular dentro de la tarjeta.
- **Margen desconocido** (coste no indicado no ocurre: `unitCost` es obligatorio en el modelo; si en algún caso el servicio devuelve `null`): «Margen desconocido».
- Orden de insignias por importancia de lectura: estado → origen → stock → coste. Con 390 px caben 2 por línea; se permiten 2 líneas.
- **Vacío / sin resultados:** los mismos `EmptyState` del listado actual.
- **Cargando** (si se añade `loading.tsx`): 8 tarjetas esqueleto `surface overflow-hidden` con `aspect-square animate-pulse bg-slate-100` y dos barras `h-3 rounded bg-slate-100` (60 % y 35 %).

Rejilla: `<ul class="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4" aria-label="Productos">`.

### 4.14 Desglose de rentabilidad (`ProfitBreakdown`, pestaña Precio y costes)

Es la «calculadora»: de solo lectura, con los datos guardados (no hay simulador; ver §9).

```
<dl class="divide-y divide-slate-200/80 text-sm/5">
  <Row term="Precio de venta"            value="$ 49.000"              strong/>
  <Row term="Coste unitario"             value="− $ 0"   minus/>
  <Row term="Envío"                      value="− $ 0"   minus/>
  <Row term="Otros costes"               value="− $ 0"   minus/>
  <Row term="Margen unitario"            value="$ 49.000 · 100 %"     total/>
  <Row term="Comisión de pasarela (X %)" value="− $ …" | "desconocido" minus/>
  <Row term="Publicidad por venta"       value="− $ …" | "desconocido" minus/>
  <Row term="Margen tras anuncios"       value="$ … · … %" | "desconocido" total/>
</dl>
```
Fila: `<div class="flex items-baseline justify-between gap-4 py-2.5">` · `dt text-slate-600` · `dd tabular-nums text-slate-900 text-right`.
- `minus`: el `dd` empieza por «− » (signo menos tipográfico) en `text-slate-700`.
- `total`: fila `bg-slate-50/80 -mx-5 px-5 font-semibold` (sangra al borde de la tarjeta); valor negativo → `text-red-700` + sufijo « (pérdida)».
- «desconocido»: `text-slate-500 italic` + enlace `text-[13px] font-medium text-brand-700` «Indicar» → `/productos/[id]/editar#precio`.

**Precio de equilibrio** (debajo, bloque destacado):
```
<div class="mt-5 rounded-lg border border-slate-200/80 bg-slate-50/60 p-4">
  <p class="text-[13px]/5 font-medium text-slate-600">Precio mínimo de equilibrio</p>
  <p class="mt-1 text-2xl/8 font-semibold tracking-tight tabular-nums text-slate-900">{valor | "desconocido"}</p>
  <p class="mt-1 text-xs/5 text-slate-500">Precio por debajo del cual cada venta pierde dinero, contando comisión y publicidad.</p>
  [falta algo] <p class="mt-2 text-xs/5 text-slate-600">Falta: comisión de pasarela y coste de publicidad por venta. <Link>Completar</Link></p>
  [precio < equilibrio] <p class="mt-2 flex gap-1.5 text-xs/5 font-medium text-red-700"><CircleAlert/>El precio actual está por debajo del equilibrio.</p>
</div>
```
Pie obligatorio (`text-xs/5 text-slate-500`, con `Info` 14 px): «Estimación de planificación con tus datos; la rentabilidad real está en <Link href="/analitica">Rentabilidad</Link>.»

**Barra de composición (opcional):** solo si el margen tras anuncios es conocido y ≥ 0. `<div aria-hidden class="mt-4 flex h-2 overflow-hidden rounded-full bg-slate-100">` con segmentos `bg-slate-400` (costes), `bg-slate-300` (comisión + publicidad) y `bg-brand-600` (margen), anchos en %. Es decorativa: los números ya están en la lista. Si añade ruido en revisión, se omite.

### 4.15 Estado del coste del proveedor (`SupplierCostLine`)

| `kind` | Aspecto |
|---|---|
| `OK` | `CircleCheck` `text-emerald-600` + «Comprobado el DD/MM/AAAA (hace N días)» `text-slate-700` |
| `STALE` | `TriangleAlert` `text-amber-600` + «Comprobado el DD/MM/AAAA: hace N días» `text-amber-800 font-medium` |
| `UNCHECKED` | `TriangleAlert` `text-amber-600` + «Sin comprobar» `text-amber-800 font-medium` |
| `NOT_APPLICABLE` | «—» (y sin fecha: «Sin comprobar» en `text-slate-500`) |

Acción (data:write), a la derecha o debajo en móvil: `ActionForm` + `SubmitButton size="sm" variant="secondary" pendingText="Guardando…"` con `CalendarCheck` «Marcar coste como comprobado hoy». Tras guardar: `FormMessage` verde «Coste marcado como comprobado hoy.»

### 4.16 Historial de precio y coste (`PriceHistory`)

```
<ol class="-my-3 divide-y divide-slate-200/80">
  <li class="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
    <div class="text-xs/5 text-slate-500">
      <time datetime>DD/MM/AAAA HH:MM</time>
      <p class="font-medium text-slate-700">{actor}</p>       ← nombre, «Agente», «Sistema» o «Usuario (ya no es miembro)»
    </div>
    <ul class="space-y-1 text-[13px]/5">
      <li class="flex flex-wrap items-baseline gap-x-2">
        <span class="text-slate-600">Precio</span>
        <span class="tabular-nums text-slate-500 line-through decoration-slate-300">{antes ?? "—"}</span>
        <ArrowRight class="h-3.5 w-3.5 self-center text-slate-400" aria-hidden/><span class="sr-only">pasa a</span>
        <span class="tabular-nums font-medium text-slate-900">{después ?? "—"}</span>
      </li>
```
- Etiquetas de campo: Precio, Coste unitario, Envío, Otros costes, Comisión de pasarela, Publicidad por venta.
- **Vacío:** «Aún no hay cambios de precio ni de costes registrados.» y, debajo, `text-xs/5 text-slate-500` «Los registros anteriores a esta versión solo incluyen precio y coste unitario.»
- Con 50 entradas: pie «Mostrando los 50 cambios más recientes.»

### 4.17 `TabNav` con contador **[ajuste opcional]**

Añadir a cada item `count?: number`, pintado tras el texto: `<span class="ml-1.5 rounded-full bg-slate-100 px-1.5 text-xs/5 tabular-nums text-slate-600 group-aria-[current=page]:bg-brand-50 group-aria-[current=page]:text-brand-700">{n}</span>` (y `sr-only` no hace falta: «Imágenes 3» se lee bien). Solo en Imágenes y Variantes. Si no se quiere tocar `TabNav`, se omite sin pérdida de función.

**Móvil:** a 390 px las 6 pestañas miden ≈ 560 px frente a 358 px útiles. Además del desplazamiento que ya tiene `TabNav`:
- Máscara de borde que indica que hay más: `max-sm:[mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)]` en el `nav`.
- Llevar la pestaña activa a la vista al cargar: mismo patrón que `AdminTabs` (componente cliente mínimo que hace `scrollIntoView({ inline: "nearest", block: "nearest" })`). Sin esto, al abrir `?pestana=ventas` la activa queda fuera de la pantalla.

---

## 5. Pantallas

### 5.1 Listado `/productos`

**Cabecera:** `PageHeader icon={Package} title="Productos" description="Catálogo con costes, proveedor y rentabilidad por unidad."` · acciones: `LinkButton` «Nuevo producto» (data:write).

**Orden de bloques:** cabecera → aviso de stock (§4.5) → panel de filtros (§4.3) → barra de resultados (§4.4) → tabla o cuadrícula.

**Tabla** (vista por defecto: `tabla`, para no cambiar lo que el usuario ya conoce; la elección viaja en `vista=`):

| Columna | Contenido | `hideBelow` | Alineación |
|---|---|---|---|
| Producto | `flex items-start gap-3`: `Thumbnail sm` (`alt=""`) + nombre (`TableLink`) + categoría `text-xs/5 text-slate-500` + en móvil (`sm:hidden`) estado y `StockBadge` | — | izq., `min-w-56` |
| Tipo | Etiqueta | `lg` | izq. |
| Origen | `Badge` gris o «—» | `lg` | izq. |
| Proveedor | Nombre (enlace a `/proveedores/[id]`, `text-slate-700 hover:text-brand-700`) o «—» | `lg` | izq. |
| Estado | `Badge dot` | `sm` | izq. |
| Precio | `formatMoney` | `md` | der., `tabular-nums` |
| Margen unitario | importe + % (`text-xs/5 text-slate-500`); pérdida `text-red-700` + «pérdida» en el %: «−X % (pérdida)» | — | der. |
| Stock | número o «—» + `StockBadge` debajo | `md` | der. |
| (acciones) | Duplicar: `btn-ghost btn-sm w-10 px-0 sm:w-8`, `Copy`, `aria-label="Duplicar {nombre}"`, con confirmación | — (data:write) | der., `w-12` |

`Th` de acciones: `<Th><span class="sr-only">Acciones</span></Th>`.

### 5.2 Ficha `/productos/[id]` — marco común

```
<PageHeader
  back={{ href: "/productos", label: "Productos" }}
  media={<Thumbnail lg/>}
  title={nombre}
  meta={<>Digital <Sep/> <Badge dot>Borrador</Badge> [origen Badge] [StockBadge] [Coste sin comprobar]</>}
  actions={<>
    [data:write] <LinkButton variant="secondary" href="/productos/{id}/editar"><Pencil/>Editar</LinkButton>
    [data:write] <ActionForm confirm…><SubmitButton variant="secondary" pendingText="Duplicando…"><Copy/>Duplicar</SubmitButton></ActionForm>
    <LinkButton href=…>Lanzar embudo</LinkButton>
  </>}
  tabs={<TabNav label="Secciones del producto" items=[Resumen, Precio y costes, Proveedor y enlaces, Imágenes (n), Variantes (n), Ventas]/>}
/>
```
`Sep` = `<span aria-hidden class="text-slate-300">·</span>`. Origen nulo: no se muestra en `meta` (se ve «Sin indicar» en la pestaña Proveedor).

### 5.3 Pestaña Resumen

```
grid grid-cols-2 gap-3 lg:grid-cols-5 mb-6
 Stat Precio · Stat Coste variable (hint «Coste + envío + otros») · Stat Margen unitario (hint «N % del precio»; danger si pérdida)
 Stat Margen tras anuncios (valor «desconocido», hint «Falta: comisión y publicidad») · Stat Disponibilidad (col-span-2 lg:col-span-1; hint «Stock: N» o «—»)

flex flex-col gap-3 mb-6   ← avisos, del más grave al menos grave; cada uno con su acción
 Notice red    «Este producto se vende con pérdida: el margen unitario es negativo.» <Link editar#precio>Revisar costes</Link>
 Notice yellow «Sin stock.» / «Stock bajo: quedan N unidades (aviso con M o menos).» [+ «N variantes con stock bajo.» → ?pestana=variantes]
 Notice yellow «El coste del proveedor no se comprueba desde hace N días.» / «Coste del proveedor sin comprobar.» <Link ?pestana=proveedor>Revisar proveedor</Link>
 Notice yellow «Los costes por unidad suman 0. Si tienes costes de producción, compra o envío, regístralos para que el margen sea real.» <Link editar#precio>Añadir costes</Link>

grid grid-cols-1 gap-6 xl:grid-cols-3
 xl:col-span-2  Card «Descripción» (icon FileText): descripción + «Público objetivo» (DescriptionList); vacío «—»
                Card «Características y beneficios» (icon ListChecks): dos listas `ul list-disc pl-5 text-sm/6`, en 2 columnas desde sm; vacía «Sin características registradas.»
 lateral        Card «Estado» (formulario actual, data:write; lector: Badge)
                Card «Embudos de este producto» (lista compacta actual; si no hay, no aparece)
```
- El texto del aviso de costes en 0 ya **no** menciona «plataforma» ni «comisiones» (P6).
- Margen tras anuncios: tono `danger` si es negativo; valor «desconocido» con tono `default` (desconocido no es una alerta).

### 5.4 Pestaña Precio y costes

`grid grid-cols-1 gap-6 xl:grid-cols-5`:
- `xl:col-span-3` → `Card title="Rentabilidad por unidad" icon={Calculator} description="Con los costes que has indicado." actions={data:write && <Link editar#precio>Editar costes</Link>}` con `ProfitBreakdown` (§4.14).
- `xl:col-span-2` → `Card title="Historial de precio y coste" icon={History}` con `PriceHistory` (§4.16).

Variantes con precio o coste propios: debajo del desglose, `text-xs/5 text-slate-500` «N variantes tienen precio o coste propio. <Link ?pestana=variantes>Ver su rentabilidad</Link>».

### 5.5 Pestaña Proveedor y enlaces

`grid grid-cols-1 gap-6 xl:grid-cols-2`:

**Card «Proveedor» (icon `Truck`, acción `Editar` → `editar#proveedor`):**
`DescriptionList`:
| Término | Valor |
|---|---|
| Proveedor | enlace interno a `/proveedores/[id]` o «Sin proveedor» |
| Origen | etiqueta o «Sin indicar» |
| SKU del proveedor | `font-mono text-[13px]` o «—» |
| Plazo de entrega | «X–Y días» / «X días» (mín = máx) / «—»; si es «—» y el proveedor tiene plazo habitual: «—» + debajo `text-xs/5 text-slate-500` «Plazo habitual del proveedor: X–Y días» |
| Envía desde | «CN · China» (nombre con `Intl.DisplayNames('es')`, calculado en servidor) o «—» |
| Web del proveedor | `ExternalLink` o «—» |
| Coste del proveedor | `SupplierCostLine` (§4.15) + acción, ocupa las 2 columnas (`sm:col-span-2`) |

**Card «Enlaces del producto en el proveedor» (icon `Link2`, actions «N de 10»):** `LinkList` + formulario (§4.9).
Pie de tarjeta `text-xs/5 text-slate-500`: «La app no visita estos enlaces ni lee precios: compruébalos tú.»

### 5.6 Pestaña Imágenes

```
Card title="Imágenes" icon={Images} description="Hasta 10. La principal aparece en el listado y en la cabecera." actions="N de 10"
  Notice blue (compacto): «Las imágenes se guardan tal cual, incluidos sus metadatos (por ejemplo, la ubicación de una foto hecha con el móvil).»
  Galería (§4.12)  — o EmptyState sin borde si no hay
  [data:write y < 10] border-t pt-5 mt-5
    grid grid-cols-1 gap-6 lg:grid-cols-2
      FetchForm (§4.10)  «Subir archivo»
      ActionForm (§4.11) «O pega la URL de una imagen»   (título T4: text-sm/5 font-semibold)
```
En `lg`, entre ambos un separador vertical `lg:border-l lg:border-slate-200/80 lg:pl-6`; en móvil, un rótulo centrado «o» (`text-xs text-slate-500` entre dos líneas) separa los formularios.

### 5.7 Pestaña Variantes

**≥ 640 px — tabla:**

| Variante | Precio | Coste | Stock | Margen unitario | Margen tras anuncios | Precio de equilibrio | |
|---|---|---|---|---|---|---|---|
| nombre (`font-medium text-slate-900`) + SKU `text-xs/5 font-mono text-slate-500` | valor o heredado | valor o heredado | N o «—» + `StockBadge` | importe · % | importe o «desconocido» | importe o «desconocido» | Editar · Eliminar |

`hideBelow`: Coste `md`, Margen tras anuncios `lg`, Precio de equilibrio `lg`. Numéricas a la derecha y `tabular-nums`.

- **Heredado:** `<span class="text-slate-500">$ 49.000</span><span class="block text-xs/5 text-slate-500">del producto</span>` (la palabra lo distingue, no solo el gris).
- **Editar en línea** sin JS: «Editar» es un enlace `?pestana=variantes&editar=<id>`; esa fila se sustituye por `<tr><td colSpan={8} class="bg-slate-50/60">` con `ActionForm className="grid grid-cols-2 gap-3 sm:grid-cols-5 sm:items-end"`: Nombre, SKU, Precio (pista «Vacío = precio del producto»), Coste (ídem), Stock + `SubmitButton size="sm"` «Guardar» y `LinkButton size="sm" variant="ghost"` «Cancelar». El primer campo con `autoFocus`. Tras guardar, vuelve a la tabla (`revalidatePath` + redirección sin `editar`).
- **Eliminar:** `btn-ghost btn-sm` rojo con `Trash2` y confirmación «Se eliminará la variante «{nombre}». Esta acción no se puede deshacer.»

**< 640 px — lista de tarjetas** (`sm:hidden`; la tabla `hidden sm:block`), porque las dos columnas nuevas son justo las que se ocultarían:
```
<ul class="flex flex-col gap-3">
  <li class="surface p-4">
    <div class="flex items-start justify-between gap-3">
      <div><p class="text-sm/5 font-medium text-slate-900">{nombre}</p><p class="font-mono text-xs/5 text-slate-500">{sku}</p></div>
      <StockBadge/>
    </div>
    <dl class="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]/5">
      Precio · Coste · Stock · Margen unitario · Margen tras anuncios · Equilibrio     (dt text-xs/5 text-slate-500 · dd tabular-nums)
    </dl>
    [data:write] <div class="mt-3 flex gap-2 border-t border-slate-200/80 pt-3">Editar (btn-secondary btn-sm flex-1) · Eliminar (icono)</div>
  </li>
```

**Añadir variante** (data:write): `details.disclosure` «Añadir variante» bajo la tabla, **abierto** si no hay variantes. Campos: Nombre*, SKU, Precio, Coste, Stock.
**Vacío:** `text-sm/5 text-slate-500` «Sin variantes. Úsalas si vendes el mismo producto en tallas, colores o planes con precio o stock distintos.»
Pie: «Comisión, publicidad, envío y otros costes son los del producto.» + estimación de planificación (misma frase de §4.14).

### 5.8 Pestaña Ventas

```
Card title="Ventas de este producto" icon={ShoppingBag}
     actions={<SegmentedNav label="Origen de los datos" items=[Real, Prueba, Demostración]/>}
  [TEST|DEMO] Notice yellow title="Datos de prueba|demostración": «Estos pedidos no son ventas reales y no se suman a las reales.»
  grid grid-cols-2 gap-3 sm:grid-cols-3 mb-5  ← por cada moneda: Stat «Unidades» · Stat «Ingresos (COP)»; hint «Sin pedidos cancelados»; con TEST/DEMO el label lleva OriginBadge
  Table: Pedido (TableLink a /pedidos/[id]; en móvil fecha y estado debajo) · Fecha (sm) · Estado (sm, Badge dot) · Cantidad (der.) · Precio unitario (md, der.) · Total (der.)
  [TEST|DEMO] cada fila lleva OriginBadge junto al número de pedido
  [limited] <p class="mt-3 text-xs/5 text-slate-500">Mostrando las 50 más recientes.</p>
```
- **Vacío por origen:** `EmptyState` sin borde, icono `ShoppingBag`: «Sin ventas reales de este producto.» / «Sin pedidos de prueba de este producto.» / «Sin pedidos de demostración de este producto.»
- Las cifras nunca mezclan monedas ni orígenes; si hay varias monedas, un par de `Stat` por moneda.

### 5.9 Edición `/productos/[id]/editar` y alta `/productos/nuevo`

```
PageHeader back={{ href: "/productos/{id}", label: {nombre recortado a 40} }} title="Editar producto" description="Los cambios de precio y costes quedan en el historial."
Card (sin título)
  ActionForm → 6 FormSection con id para anclas (§ajuste: FormSection admite `id`, con `scroll-mt-6`)
    1 «Datos básicos» (id="basicos")         Nombre*, Tipo*, Estado, Categoría, SKU, Descripción, Público objetivo
    2 «Precio y costes» (id="precio")        Moneda*, Precio de venta*, Coste unitario, Coste de envío, Otros costes por unidad,
                                              Comisión de pasarela (%), Publicidad por venta
    3 «Proveedor y abastecimiento» (id="proveedor")  Origen, Proveedor, «o crea uno nuevo», SKU del proveedor, Plazo mín. (días), Plazo máx. (días), País de envío
    4 «Inventario» (id="inventario")         Disponibilidad, Stock (unidades), Aviso de stock bajo
    5 «Digital» (id="digital")               Versión, Condiciones de licencia / acceso
    6 «Características y beneficios»         (como hoy)
  FormActions hint="Los campos con * son obligatorios." → LinkButton variant="secondary" «Cancelar» (a la ficha) + SubmitButton «Guardar cambios»
```
Descripciones de sección (`text-[13px]/5 text-slate-500`):
- Precio y costes: «Datos tuyos por unidad vendida. El sistema no estima los que falten.»
- Proveedor y abastecimiento: «De dónde sale el producto. Útil en dropshipping y bajo pedido.»
- Inventario: «Para productos físicos. El aviso de stock bajo solo aparece si indicas un umbral.»
- Digital: «Solo para productos digitales.»

Pistas de campo nuevas:
| Campo | Pista |
|---|---|
| Otros costes por unidad | «Empaque, licencias… La comisión de pasarela va en su propio campo.» |
| Comisión de pasarela (%) | «Lo que cobra tu pasarela de pago por venta, según tu contrato. Vacío = desconocido.» `inputMode="decimal"`, placeholder vacío |
| Publicidad por venta | «Lo que te cuesta en anuncios cada venta, según tus datos. Vacío = desconocido; 0 si no haces publicidad.» |
| Proveedor | `SelectField placeholder="Sin proveedor"`; pista con enlace «Gestionar proveedores» (`/proveedores`, misma pestaña) |
| o crea uno nuevo | `TextField name="newSupplierName" maxLength={120}`; pista «Solo si no está en la lista. Se crea al guardar.» |
| Plazo mín./máx. (días) | `inputMode="numeric"`; error en máx.: «El plazo máximo no puede ser menor que el mínimo.» |
| País de envío | `maxLength={2}`, `class="uppercase"`, `autoComplete="off"`; pista «Código de 2 letras (ISO 3166), por ejemplo CN o CO.» |
| Aviso de stock bajo | «Avisa cuando queden estas unidades o menos. Vacío = sin aviso.» |

Columnas: Precio y costes `columns={3}` (7 campos: 3 + 3 + 1); Proveedor `columns={2}` con «Proveedor» y «o crea uno nuevo» en la misma fila; Plazo mín./máx. y País en una fila de 3 a partir de `sm` (subrejilla `sm:col-span-2` no es necesaria si se usa `columns={3}`).

Sin `data:write`: `PageHeader` + `Notice blue` «Tu rol solo permite consultar.» + `LinkButton variant="secondary"` «Volver a la ficha».

`/productos/nuevo` usa el mismo formulario, `back="Productos"`, botón «Crear producto».

### 5.10 Proveedores

**Listado `/proveedores`:** `PageHeader icon={Truck} title="Proveedores" description="A quién compras o encargas tus productos."` · acción «Nuevo proveedor» (data:write).
`.filter-bar` con buscador «Buscar por nombre» + «Buscar». `ResultCount` («proveedor/proveedores»).

| Columna | Contenido | `hideBelow` |
|---|---|---|
| Proveedor | `TableLink` + dominio de la web debajo (`text-xs/5 text-slate-500`, texto, no enlace) | — |
| País | «CN · China» o «—» | `sm` |
| Plazo habitual | «X–Y días» o «—» | `md` |
| Productos | número, der., `tabular-nums` | — |
| Web | `ExternalLink` solo icono: `aria-label="Web de {nombre} (se abre en otra pestaña)"`, `btn-ghost btn-sm w-10 px-0 sm:w-8` | `md` |

Vacío: `EmptyState icon={Truck}` «Aún no hay proveedores» · «Registra a quién compras para enlazarlo con tus productos y ver plazos y enlaces en un solo sitio.» · acción «Nuevo proveedor».

**Ficha `/proveedores/[id]`:**
```
PageHeader back «Proveedores», icon Truck, title {nombre}, meta «CN · China · N productos» (o «—»), actions [Web ExternalLink como btn-secondary]
grid grid-cols-1 gap-6 xl:grid-cols-3
 xl:col-span-2  Card «Datos» (DescriptionList: Web, Contacto, País, Plazo habitual, Notas; vacíos «—»)
                Card «Productos (N)» → Table (Producto con Thumbnail sm, Estado, Precio der.) · vacío «Ningún producto usa este proveedor.»
 lateral        [data:write] Card «Editar proveedor» → supplier-form + FormActions «Guardar cambios»
                [data:write] Card «Eliminar proveedor» (borde `border-red-200`):
                    N = 0 → texto «Se eliminará el proveedor. Esta acción no se puede deshacer.» + btn-danger «Eliminar proveedor» con confirmación
                    N > 0 → texto «Para eliminarlo, reasigna o quita el proveedor de sus N productos.» sin botón
```
`/proveedores/nuevo`: `Card` con `FormSection` «Datos» (Nombre*, Web, País) y «Contacto y plazos» (Contacto `TextAreaField`, Plazo habitual mín./máx.) y «Notas». Error de nombre repetido como error de campo: «Ya existe un proveedor con ese nombre.»

**Navegación:** «Proveedores» con `Truck` justo después de «Productos» en «Mercado y oferta».

---

## 6. Responsive

| Elemento | 390 px | 768 px | 1440 px |
|---|---|---|---|
| Panel de filtros | Buscador a todo el ancho; Orden + Filtrar 50/50; «Más filtros» debajo; abierto: 6 selectores en 2 columnas | Fila: buscador, Orden, Filtrar; «Más filtros» debajo; abierto: 3 columnas | Igual; abierto: 6 en una fila |
| Barra de resultados | Recuento a la izquierda; exportar solo icono (40 px) + alternador 40 px | Exportar con texto; controles 32 px | Igual |
| Cuadrícula | 2 columnas, `gap-3`, tarjeta ≈ 171 px; nombre 13 px en 2 líneas; Duplicar siempre visible | 3 columnas | 4 columnas (≈ 270 px) |
| Tabla de productos | Producto (con estado y stock bajo el nombre), Margen, Duplicar | + Estado, Precio, Stock | + Tipo, Origen, Proveedor |
| Cabecera de ficha | Imagen 44 px; título hasta 3 líneas; acciones en fila con `flex-wrap` (Editar, Duplicar, Lanzar embudo ≈ 330 px caben) | Imagen 56 px; acciones a la derecha | Igual |
| Pestañas | Desplazables, máscara de borde, activa llevada a la vista | Todas visibles (≈ 560 px) | Todas visibles |
| Resumen | Stats 2×2 + Disponibilidad a lo ancho; avisos; tarjetas en una columna (Descripción → Características → Estado → Embudos) | Igual que 390 con más aire | Stats en 5; contenido 2/3 + lateral 1/3 |
| Precio y costes | Desglose y luego historial; historial con fecha encima de los cambios | Igual | Desglose 3/5 + historial 2/5 |
| Proveedor y enlaces | Una columna; formulario de enlace apilado; botón «Marcar coste…» a todo el ancho | Formulario de enlace en una fila | Dos tarjetas lado a lado |
| Imágenes | Galería 2 columnas; subir y URL apilados con «o» | Galería 3; formularios apilados | Galería 5; formularios lado a lado |
| Variantes | Lista de tarjetas | Tabla sin Margen tras anuncios ni Equilibrio (aparecen en `lg`)… | Tabla completa |
| Ventas | Origen en la cabecera de la tarjeta (baja a otra línea si no cabe); Stats 2 columnas; tabla Pedido/Cantidad/Total | + Fecha, Estado | + Precio unitario |
| Editar | Secciones con título encima; campos 1 columna; barra fija con Cancelar/Guardar 50/50 | Campos 2–3 columnas | Título de sección a la izquierda (`@3xl`) |
| Proveedores | Tabla Proveedor + Productos; ficha en una columna (Datos → Productos → Editar → Eliminar) | + País | Ficha 2/3 + lateral |

> Nota para 768 px en Variantes: con la tabla sin las dos columnas nuevas, añadir en la celda «Margen unitario» una segunda línea `lg:hidden text-xs/5 text-slate-500` «Tras anuncios: X · Equilibrio: Y» para que no se pierdan. Alternativa más simple: usar la lista de tarjetas hasta `lg` (`lg:hidden` / `hidden lg:block`). **Recomiendo esta alternativa.**

---

## 7. Accesibilidad

- **Contraste AA:** texto informativo ≥ `slate-500` sobre blanco (4.8:1). Ámbar en texto: `amber-800` (≥ 7:1 sobre `amber-50`). Rojo de pérdida: `red-700` (6.5:1). Insignia «Principal» sobre imagen: fondo blanco 95 % + texto `slate-900`. `slate-300`/`slate-400` solo en iconos decorativos.
- **Foco visible:** contorno global 2 px `brand-600`. Casos especiales: tarjeta de producto (el foco del enlace estirado se pinta en la tarjeta), zona de subida (anillo en la zona con `has-[input:focus-visible]`), `SegmentedNav` y pestañas (`outline-offset` 0 / −2 px para que no se recorte).
- **Objetivos táctiles (móvil):** todo control 40 px: botones de icono `w-10` en móvil (`sm:w-8`), `SegmentedNav` 40 px, «Más filtros» 40 px, pestañas `h-10`, zona de subida ≥ 120 px, enlaces de la lista con fila ≥ 44 px.
- **ARIA y semántica:**
  - `TabNav` y `SegmentedNav`: `<nav aria-label>` + `aria-current="page"`; **no** `role="tablist"` (son enlaces).
  - Cuadrícula: `<ul aria-label="Productos">`, cada tarjeta `<article>` con `h3`; un solo enlace por tarjeta; botón «Duplicar {nombre}» con nombre propio.
  - Botones solo icono: `aria-label` con el objeto («Quitar enlace {etiqueta}», «Eliminar imagen», «Duplicar {nombre}»).
  - Enlaces externos: `sr-only` «(se abre en otra pestaña)» + icono `aria-hidden`.
  - Subida: `input` con etiqueta y `aria-describedby` (formatos + error); `form aria-busy` al subir; mensaje en `role="status"`/`"alert"` (`FormMessage`); región `aria-live="polite"` para «Subiendo la imagen…».
  - Galería: `alt` = texto alternativo del usuario; sin él, `alt=""` y el aviso visible «Sin texto alternativo» invita a completarlo.
  - Historial: `<time datetime>`; flecha con `sr-only` «pasa a»; antes tachado **y** en otra posición (no solo estilo).
  - Desglose: `<dl>`; el signo «−» se lee; las barras decorativas `aria-hidden`.
  - `details` de «Más filtros» y «Añadir variante»: estado expandido nativo.
- **No depender del color:** stock, coste, pérdida, principal, origen de datos y pestaña activa llevan siempre texto, icono o forma además del color.
- **Movimiento:** solo transiciones de color, sombra y opacidad (150 ms), cubiertas por `prefers-reduced-motion`.
- **Teclado en la galería:** orden de tabulación por imagen: Principal → Texto alternativo → Eliminar. Tras eliminar, el foco vuelve al encabezado de la tarjeta (lo hace `router.refresh` + `ActionForm`; si se pierde, enfocar el `h2` «Imágenes»).

---

## 8. Antes / después

**`/productos`, 1440 px — antes** (`escritorio_productos.png`):
```
[▣] Productos                                                  [Nuevo producto]
    Productos digitales, físicos y servicios… no incluye publicidad ni
    costes fijos.
┌ (🔍 Buscar por nombre                 ) [Todos los tipos▾][Activos y borr.▾][Filtrar] ┐
1 producto
┌ Nombre ─────────────────────── Tipo ──── Estado ──── Precio ──── Margen unitario ┐
│ Guía de café de especialidad…  Digital   ● Borrador  $ 49.000    $ 49.000 · 100 % │
└───────────────────────────────────────────────────────────────────────────────────┘
                     (resto de la pantalla vacío)
```
**Después (cuadrícula):**
```
[▣] Productos                                                  [Nuevo producto]
    Catálogo con costes, proveedor y rentabilidad por unidad.
[⚠ N productos con stock bajo o agotado. Ver solo esos]          ← solo si N > 0
┌ (🔍 Buscar por nombre o SKU                     ) [Más recientes      ▾] [Filtrar] ┐
│ ⚙ Más filtros (2) ▾                                                                │
│ [Categoría▾] [Proveedor▾] [Origen▾] [Disponibilidad▾] [Tipo▾] [Estado▾]  ← abierto │
└─────────────────────────────────────────────────────────────────────────────────────────┘
1 producto                                         [⤓ Exportar CSV] [ ≡ Tabla | ▦ Cuadrícula ]
┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
│              │ │              │ │              │ │              │
│   📦         │ │      …       │ │      …       │ │      …       │
│  Sin imagen  │ │              │ │              │ │              │
├──────────────┤
│ Guía de café │
│ de especial… │
│ $ 49.000     │
│ Margen $ 49.000 · 100 %
│ ● Borrador   │
└──────────────┘
```
**Después (tabla):**
```
┌ Producto ──────────────────── Tipo ─ Origen ─ Proveedor ─ Estado ── Precio ── Margen u. ── Stock ─ ┐
│ [📦] Guía de café de esp…     Digital  —        —         ● Borrador $ 49.000  $ 49.000     —    ⧉ │
│      (categoría)                                                              100 %              │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**`/productos`, 390 px — después (cuadrícula):**
```
[▣] Productos
    Catálogo con costes, proveedor…
[Nuevo producto]
┌─────────────────────────────┐
│(🔍 Buscar por nombre o SKU) │
│[Más recientes▾][  Filtrar  ]│
│ ⚙ Más filtros ▾             │
└─────────────────────────────┘
1 producto        [⤓][≡ Tabla|▦ Cuadr.]
┌─────────────┐ ┌─────────────┐
│          [⧉]│ │          [⧉]│
│     📦      │ │     …       │
│  Sin imagen │ │             │
├─────────────┤ ├─────────────┤
│Guía de café │ │ …           │
│de especial… │ │             │
│$ 49.000     │ │             │
│Margen $ 49… │ │             │
│● Borrador   │ │             │
└─────────────┘ └─────────────┘
```

**Ficha `/productos/[id]`, 1440 px — antes** (`escritorio_productos_cmvg….png`): cabecera + 4 cifras + aviso + **formulario de 1600 px** a la izquierda y tres tarjetas cortas a la derecha.

**Después (Resumen):**
```
← Productos
┌────┐ Guía de café de especialidad en casa          [✎ Editar] [⧉ Duplicar] [Lanzar embudo]
│ 📦 │ Digital · ● Borrador
└────┘
 Resumen  Precio y costes  Proveedor y enlaces  Imágenes 0  Variantes 0  Ventas
 ━━━━━━━ ─────────────────────────────────────────────────────────────────────────
┌ Precio ───┐┌ Coste variable ┐┌ Margen unitario ┐┌ Margen tras anuncios ┐┌ Disponibilidad ┐
│ $ 49.000  ││ $ 0            ││ $ 49.000        ││ desconocido          ││ Disponible     │
│           ││ Coste+envío+…  ││ 100 % del precio││ Falta: comisión y    ││ Stock: —       │
└───────────┘└────────────────┘└─────────────────┘│ publicidad           │└────────────────┘
                                                  └──────────────────────┘
[⚠ Los costes por unidad suman 0. Si tienes costes de producción, compra o envío, regístralos… Añadir costes]
┌ Descripción ─────────────────────────────────┐ ┌ Estado ─────────────────────┐
│ Guía práctica en PDF para preparar café…     │ │ [Borrador        ▾][Aplicar]│
│ Público objetivo                             │ └─────────────────────────────┘
│ Personas que disfrutan el café…              │ ┌ Embudos de este producto ───┐
└──────────────────────────────────────────────┘ │ Guía de café de…          › │
┌ Características y beneficios ────────────────┐ │ 3 pasos · 3 publicados      │
│ • Guía en PDF de 60 páginas  • Mejor sabor…  │ └─────────────────────────────┘
└──────────────────────────────────────────────┘
```
(Textos tomados de la captura del producto demo.)

**Precio y costes, 1440 px:**
```
┌ Rentabilidad por unidad ───────── Editar costes ┐ ┌ Historial de precio y coste ─────┐
│ Precio de venta                      $ 49.000   │ │ Aún no hay cambios de precio ni  │
│ Coste unitario                       − $ 0      │ │ de costes registrados.           │
│ Envío                                − $ 0      │ │ Los registros anteriores… solo   │
│ Otros costes                         − $ 0      │ │ incluyen precio y coste unitario.│
│▓Margen unitario               $ 49.000 · 100 %▓│ └──────────────────────────────────┘
│ Comisión de pasarela        desconocido Indicar │
│ Publicidad por venta        desconocido Indicar │
│▓Margen tras anuncios               desconocido ▓│
│ ┌ Precio mínimo de equilibrio ────────────────┐ │
│ │ desconocido                                 │ │
│ │ Falta: comisión de pasarela y coste de      │ │
│ │ publicidad por venta. Completar             │ │
│ └─────────────────────────────────────────────┘ │
│ ⓘ Estimación de planificación con tus datos;   │
│   la rentabilidad real está en Rentabilidad.    │
└─────────────────────────────────────────────────┘
```

**Ficha, 390 px — antes:** ≈ 4200 px: cifras, aviso, formulario completo, embudos, estado, variantes.
**Después (Imágenes):**
```
← Productos
[📦] Guía de café de
     especialidad en casa
     Digital · ● Borrador
[✎ Editar][⧉ Duplicar][Lanzar embudo]
 Resumen  Precio y costes  Proveedor y en░   ← desplazable, borde difuminado
 ─────────────────────────────────────
┌ Imágenes                    0 de 10 ┐
│ ⓘ Las imágenes se guardan tal cual, │
│   incluidos sus metadatos…          │
│        [Images]                     │
│ Este producto aún no tiene imágenes │
│ ─────────────────────────────────── │
│ Subir archivo                       │
│ ┌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┐ │
│ ╎        (⇪)                      ╎ │
│ ╎ Elige una imagen o arrástrala   ╎ │
│ ╎ JPG, PNG o WebP · máximo 5 MB   ╎ │
│ └╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┘ │
│ Texto alternativo (opcional)        │
│ [                                 ] │
│ [         Subir imagen            ] │
│ ──────────────── o ──────────────── │
│ URL de la imagen                    │
│ [https://…                        ] │
│ [         Añadir por URL          ] │
└─────────────────────────────────────┘
```

**Proveedor y enlaces, 390 px:**
```
┌ Proveedor                  Editar ┐
│ Proveedor        Sin proveedor    │
│ Origen           Sin indicar      │
│ SKU del proveedor —               │
│ Plazo de entrega  —               │
│ Envía desde       —               │
│ Coste del proveedor               │
│ — Sin comprobar                   │
│ [📅 Marcar coste como comprobado hoy]│
└───────────────────────────────────┘
┌ Enlaces del producto…      0 de 10┐
│ Sin enlaces. Añade el enlace del  │
│ producto en la tienda del…        │
│ URL del producto *                │
│ [https://…                      ] │
│ Etiqueta (opcional)               │
│ [Ej.: tienda principal          ] │
│ [        Añadir enlace          ] │
│ La app no visita estos enlaces ni │
│ lee precios: compruébalos tú.     │
└───────────────────────────────────┘
```
Con un enlace: `[🔗] {etiqueta o dominio} ↗` / `{dominio}/{ruta…}` `[🗑]`.

---

## 9. Ajustes respecto a la arquitectura y decisiones abiertas

| # | Ajuste | Motivo | Impacto |
|---|---|---|---|
| A1 | `.filter-panel` en `globals.css` (fila primaria + `details` «Más filtros») en lugar de solo ensanchar `.filter-bar` | 9 controles en una barra = 6 filas en móvil (P3) | CSS nuevo aislado; `.filter-bar` no cambia para otros listados |
| A2 | `Thumbnail` con estado de error distinto (`ImageOff`, «Imagen no disponible») | Distinguir «sin imagen» de «imagen rota» en dropshipping | Mismo componente y firma; opcional |
| A3 | `TabNav` con `count?` y activa llevada a la vista en móvil | Orientación; con 6 pestañas la activa puede quedar fuera | Opcional; compatible hacia atrás |
| A4 | `FormSection` admite `id` (con `scroll-mt-6`) | Los avisos enlazan a `editar#precio`, `#proveedor`, `#inventario` | Prop opcional |
| A5 | `StockBadge` admite `title` | Detalle de stock y umbral al pasar el ratón | Opcional |
| A6 | Variantes: lista de tarjetas por debajo de `lg` y edición por `?editar=<id>` | Las columnas nuevas son las que se ocultarían; edición sin JS ni diálogos | Solo en la pestaña |
| A7 | Vista por defecto `tabla` | No cambia la costumbre actual; la cuadrícula queda a un clic y se conserva en la URL | Ninguno |

**Fuera de esta iteración (no diseñado):** simulador interactivo «¿y si cambio el precio?» (sería una calculadora cliente con los mismos cálculos; no lo pide la especificación), reordenar imágenes arrastrando (solo «Marcar como principal»), acciones masivas en el listado.

---

## 10. Checklist para el desarrollador

1. Ningún valor ausente se muestra como 0: margen tras anuncios, equilibrio, comisión y publicidad → «desconocido» + qué falta + enlace.
2. Todos los enlaces al proveedor pasan por `ExternalLink` (icono + «se abre en otra pestaña»); ninguna imagen externa usa `next/image`.
3. Insignias de stock, coste y pérdida siempre con palabra.
4. Botones de icono con `aria-label` que nombra el objeto; 40 px en móvil.
5. Probar a 390 px: pestañas desplazables con la activa visible, cuadrícula 2 columnas sin desbordamiento horizontal, «Más filtros» plegado.
6. Probar la zona de subida con teclado (Tab → Enter abre el selector), con un SVG renombrado (mensaje de tipo) y con un archivo > 5 MB (mensaje de tamaño antes de enviar y desde el servidor).
7. Textos de rentabilidad: revisar que ninguno diga «sugerido», «estimado por el sistema» ni «recomendado» (CA-19).
8. Capturas `capturas-despues/`: listado en tabla y cuadrícula, `/productos/nuevo`, cada pestaña de la ficha, `/productos/[id]/editar`, `/proveedores` y su ficha, en 1440 y 390 px.

---

## Resumen

- Diagnóstico de 10 problemas sobre las capturas actuales: listado sin imágenes, ficha convertida en formulario de 4200 px en móvil, filtros que no escalan y avisos que mezclan la comisión con otros costes.
- Se reutilizan los tokens y componentes de la iteración anterior y se especifican con estados completos los nuevos: `SegmentedNav`, `Thumbnail`/marcador, `StockBadge`, `ExternalLink`, lista de enlaces, zona de subida, galería, tarjeta de producto, desglose de rentabilidad, estado del coste e historial.
- Pantallas: listado (tabla/cuadrícula, filtros plegables, exportar, aviso de stock), ficha por 6 pestañas, edición en 6 secciones y proveedores (listado y ficha), con su comportamiento a 390, 768 y 1440 px.
- 7 ajustes razonados a la arquitectura, casi todos opcionales; los dos con más impacto son `.filter-panel` y la lista de tarjetas de variantes por debajo de `lg`.

Archivo creado: `docs/specs/2026-10-24-productos/03-diseno-ux.md`
