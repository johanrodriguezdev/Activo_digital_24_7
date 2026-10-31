# Diseño UX: eliminar, archivar y restaurar campañas

Fecha: 2026-10-25 · Entrada: `01-especificacion.md`, `02-arquitectura.md` · Capturas: `capturas-antes/` y `capturas-ux/`

Este diseño **no crea estilos nuevos**. Copia el aspecto que ya tienen la lista y la ficha de Páginas de venta (`src/app/(app)/paginas/page.tsx` y `paginas/[id]/page.tsx`) y la lista de Embudos (`embudos/page.tsx`). Todo se monta con `Table`, `Th`, `Td`, `Card`, `Badge`, `Notice`, `EmptyState`, `ResultCount` (`src/components/ui.tsx`) y con `ActionForm`, `SubmitButton`, `SelectAllCheckbox` y el nuevo `RowCheckbox` (`src/components/form.tsx`). No se toca `globals.css` y no se añade ninguna librería.

---

## 1. Diagnóstico

Capturas tomadas con la sesión de demostración (solo lectura), a 1440 px y a 390 px.

| # | Problema | Dónde | Captura |
|---|---|---|---|
| D-1 | La lista no tiene casillas, ni barra «Con las marcadas:», ni acciones por fila. No se puede archivar ni eliminar nada desde la lista, y sí se puede en Páginas y Embudos. Es una incoherencia entre módulos hermanos. | `/campanas` | `capturas-antes/escritorio_campanas.png` frente a `capturas-ux/escritorio_paginas.png` y `capturas-ux/escritorio_embudos.png` |
| D-2 | A 390 px la tabla se sale por la derecha. Se ven Campaña, Canal y Estado, y el resto exige desplazamiento horizontal. Canal ocupa casi un tercio del ancho y obliga a partir el nombre en cuatro líneas. | `/campanas` (móvil) | `capturas-antes/movil_campanas.png`, `capturas-ux/movil_campanas.png` |
| D-3 | El filtro dice «Todas (sin archivadas)». En móvil se corta («Todas (sin archiva…») y en Páginas la misma opción se llama «Sin archivar». | `/campanas` | `capturas-antes/movil_campanas.png` |
| D-4 | En la ficha, la tarjeta «Estado» es la penúltima de la columna derecha. En móvil queda al final de una página de unos 2.300 px, debajo de Detalles. No hay ninguna zona de eliminación. | `/campanas/[id]` | `capturas-ux/escritorio_campana_ficha.png`, `capturas-ux/movil_campana_ficha.png` |
| D-5 | En una campaña archivada desaparece la tarjeta «Estado», porque `transitions` está vacío. No hay forma de restaurarla y la persona no recibe ninguna explicación. | `/campanas/[id]` (archivada) | Descrito en la especificación. En la demo no hay campañas archivadas: `capturas-antes/escritorio_campanas_status_ARCHIVED.png` muestra «Sin resultados». |
| D-6 | El estado vacío del filtro Archivadas es correcto y coherente («Sin resultados» y «Limpiar filtros»), así que se mantiene. | `/campanas?status=ARCHIVED` | `capturas-antes/escritorio_campanas_status_ARCHIVED.png` |
| D-7 | En la lista de Páginas, las acciones por fila no quedan alineadas en columna. Con `justify-end`, «Archivar» se desplaza a la derecha cuando la fila no tiene «Eliminar» (filas publicadas). Es una observación del patrón que se copia; ver §4.1, «Celda de acciones». | `/paginas` | `capturas-ux/escritorio_paginas.png` |
| D-8 | En móvil, las casillas miden 16 × 16 px, por debajo de los 40 px de objetivo táctil. Ocurre también en Páginas y Embudos. | `/paginas` (móvil) | `capturas-ux/movil_paginas.png` |
| D-9 | Borrador y Archivada usan el mismo tono gris (`CAMPAIGN_TONE`). La diferencia está en el texto, así que no se depende solo del color. Se acepta. | `/campanas` | — |
| D-10 | En la lista de demostración, el subtítulo de la fila repite el nombre de la campaña, porque producto y campaña se llaman igual. Son datos, no un fallo de diseño. | `/campanas` | `capturas-antes/escritorio_campanas.png` |

---

## 2. Principios de esta iteración

1. **Mismo patrón, cero estilos nuevos.** Si Páginas lo resuelve de una forma, Campañas lo resuelve igual: mismos componentes, mismos textos de barra y mismos tamaños de botón.
2. **El rojo es solo para destruir.** El único elemento rojo es «Eliminar»: `variant="danger"` en la barra y en la ficha, `destructive` (texto rojo, botón fantasma) en la fila. Archivar y Restaurar son neutros (`secondary` o `ghost`). Nada de colores de celebración ni iconos llamativos.
3. **Siempre se explica el porqué.** Si algo no se puede hacer, se dice qué falta: motivos en la ficha, omitidas en el mensaje del bloque. Nunca se muestra un botón deshabilitado sin explicación.
4. **Densidad de tabla cómoda.** Se usan las filas de 13 px y `py-3` de `Table`. En móvil se ocultan columnas en lugar de forzar el desplazamiento horizontal.
5. **Lo irreversible pide confirmación.** Todos los botones de la lista y de la ficha usan `data-confirm`, a través de `confirm` o `confirmMessage`. El diálogo se pone en rojo con `variant="danger"` o `destructive`.

---

## 3. Tokens (los que ya existen, no se añade ninguno)

| Token | Valor / clase Tailwind 4 | Uso aquí |
|---|---|---|
| Acento | `brand-600` (#4f46e5), `brand-700` en enlaces (`text-brand-700 hover:underline`) | Enlace del nombre de campaña, casillas (`accent-brand-600`) y anillo de foco global (`outline-brand-600`) |
| Neutros | `slate-900` títulos, `slate-700` celdas, `slate-600` barra «Con las marcadas:», `slate-500` secundarios y cabeceras | Texto |
| Peligro | `.btn-danger` = `bg-red-600 text-white hover:bg-red-700 active:bg-red-800`. `destructive` en fantasma = `text-red-700 hover:bg-red-50 hover:text-red-800` | Eliminar |
| Avisos | `Notice` yellow = `border-amber-200 bg-amber-50/70`, texto `amber-900` / `amber-800` | Aviso de campaña archivada en la ficha |
| Mensajes de formulario | `FormMessage`: éxito `border-emerald-200 bg-emerald-50/70 text-emerald-900`, error `border-red-200 bg-red-50/70 text-red-900` | Resultado del bloque |
| Tipografía | Título de tarjeta `text-base/6 font-semibold`, tabla `text-[13px]/5`, cabecera `text-xs/5 font-medium text-slate-500`, ayudas `text-xs text-slate-500`, cuerpo de tarjeta `text-sm` | — |
| Espaciado | Barra en bloque `mb-3 flex flex-wrap items-center gap-2`, celdas `px-3 py-3 sm:px-4`, separador interno de tarjeta `mt-4 border-t border-slate-200 pt-4` (igual que el pie de «Editar campaña», `border-t border-slate-200 pt-4`) | — |
| Radios | `rounded-card` (12 px) en superficies, `rounded-lg` en `.btn`, `rounded-md` en `.btn-sm`, `rounded` en casillas | — |
| Sombras / bordes | `.surface` (`border-line shadow-card`), `.btn-secondary` con `border-slate-300 shadow-xs` | — |
| Alturas | `.btn`: 40 px. `.btn-sm`: 40 px en móvil y 32 px desde `sm`. Campos: 40 px. | Objetivos táctiles |

---

## 4. Especificación por componente

### 4.1 Lista `/campanas`

**Anatomía de arriba abajo** (igual que en `/paginas`):

1. `PageHeader` sin cambios (icono `Megaphone`, «Nueva campaña» solo con `canWrite`).
2. `form.filter-bar`: búsqueda, selector de estado y «Filtrar». La primera opción del selector pasa a **«Sin archivar»**.
3. `ResultCount` sin cambios.
4. Con `canWrite` y al menos una campaña: `ActionForm action={bulkCampaignsAction}` que envuelve la barra en bloque y la tabla. Sin `canWrite`, la tabla va sola, sin casillas ni acciones.

**Barra en bloque** (copia de la de Páginas):

```tsx
<div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
  <span>Con las marcadas:</span>
  {filters.status === "ARCHIVED"
    ? <SubmitButton variant="secondary" size="sm" name="intent" value="restore" pendingText="Restaurando…" confirm="¿Restaurar {n} campañas como borrador?">Restaurar</SubmitButton>
    : <SubmitButton variant="secondary" size="sm" name="intent" value="archive" pendingText="Archivando…" confirm="¿Archivar {n} campañas? Se omiten las activas y las pausadas: márcalas como terminadas antes de archivarlas.">Archivar</SubmitButton>}
  <SubmitButton variant="danger" size="sm" name="intent" value="delete" pendingText="Eliminando…"
    confirm="¿Eliminar {n} campañas para siempre? No se puede deshacer. Se omiten las activas, pausadas o terminadas y las que tienen pedidos, gastos, visitas reales o resultados registrados.">Eliminar</SubmitButton>
</div>
```

La barra se muestra siempre, como en Páginas: no aparece ni desaparece al marcar casillas. Si no hay ninguna marcada, `ActionForm` no pide confirmación y el servidor responde «Marca al menos una campaña.» como error.

**Columnas** (`Th` / `Td`):

| Columna | Clases / prop | Contenido |
|---|---|---|
| Casilla | `Th className="w-10"` con `<SelectAllCheckbox label="Marcar todas las campañas" />`. `Td className="w-10"` con `<RowCheckbox value={c.id} label={`Marcar «${c.name}»`} />` | Solo con `canWrite` |
| Campaña | sin `hideBelow` | `Link` `font-medium text-brand-700 hover:underline` y debajo `p.text-xs.text-slate-500` con el producto (como hoy) |
| Canal | `hideBelow="sm"` | `label("campaignChannel", …)` |
| Estado | sin `hideBelow` | `CampaignStatusBadge` |
| Presupuesto previsto | `hideBelow="md"`, `className="text-right"` (en `Th` y `Td`) | `formatMoney` o «—» |
| Variantes | `hideBelow="lg"`, `text-right` | número |
| Pedidos | `hideBelow="lg"`, `text-right` | número |
| Fechas | `hideBelow="md"`, `Td className="whitespace-nowrap"` | rango o «—» |
| Acciones | `Th hideBelow="sm"` con `<span className="sr-only">Acciones</span>`. `Td hideBelow="sm"` | Ver abajo. Solo con `canWrite` |

Las columnas numéricas llevan además `tabular-nums` para que las cifras se alineen. Es una utilidad de Tailwind, no un estilo nuevo.

**Celda de acciones por fila**: `<span className="flex justify-end gap-1">`, con `SubmitButton variant="ghost" size="sm" name="intent"`.

| Estado | Botones (en este orden) | `value` | `confirm` |
|---|---|---|---|
| DRAFT | Archivar · Eliminar (`destructive`) | `archive:<id>` · `delete:<id>` | «¿Archivar «Nombre»? Dejará de aparecer en la lista y en los selectores de pedidos y gastos. Podrás restaurarla como borrador.» · «¿Eliminar «Nombre» para siempre? Se borran sus variantes y sus datos de prueba. No se puede deshacer.» |
| ACTIVE / PAUSED | ninguno | — | — |
| COMPLETED | Archivar | `archive:<id>` | igual que DRAFT |
| ARCHIVED | Restaurar · Eliminar (`destructive`) | `restore:<id>` · `delete:<id>` | «¿Restaurar «Nombre» como borrador?» · igual que DRAFT |

`pendingText`: «Archivando…», «Restaurando…» y «Eliminando…».

En las filas ACTIVE y PAUSED la celda queda vacía, sin ningún texto, igual que en Páginas cuando no hay acción. El motivo se ve en la ficha.

Las acciones van ocultas por debajo de `sm`, como en Páginas. En móvil se usa la barra en bloque o la ficha.

D-7, alineación: para no romper la coherencia, Campañas usa exactamente el mismo `flex justify-end gap-1` que Páginas. Igualar la posición de «Archivar» entre filas (por ejemplo, con un hueco reservado para «Eliminar») queda como mejora compartida para las tres listas en otra iteración. No se hace solo en Campañas.

**Estados de la lista:**

| Estado | Comportamiento |
|---|---|
| Normal | Como se describe arriba. Al pasar el ratón por una fila: `bg-slate-50/70` (ya está en `Table`). |
| Hover en un botón | `.btn-ghost`: `hover:bg-slate-100`. Si es `destructive`: `hover:bg-red-50 hover:text-red-800`. `.btn-danger`: `hover:bg-red-700`. |
| Foco visible | Anillo global `outline-2 outline-brand-600` en botones, casillas y enlaces. No se quita en ningún caso. |
| Activo | `active:bg-slate-200/70` (ghost), `active:bg-red-800` (danger). |
| Enviando | `ActionForm` pone `aria-busy` en el formulario. El botón pulsado muestra `pendingText` con el spinner de `SubmitButton`, y los demás se deshabilitan (`disabled:opacity-50`). |
| Deshabilitado | No hay botones deshabilitados permanentes: si una acción no aplica, el botón no se dibuja. |
| Éxito del bloque | `FormMessage` verde encima de la barra, con `role="status"`: «3 campañas archivadas.» |
| Éxito parcial | Mismo mensaje verde (formato de `bulkMessage`): «2 campañas eliminadas. No se aplicó a 1: «Lanzamiento otoño» está en marcha: márcala como terminada y archívala antes de eliminarla.». Se mantiene como en Páginas por coherencia. El texto «No se aplicó a» deja clara la parte omitida sin depender del color. |
| Ninguna aplicada | `FormMessage` rojo con `role="alert"`, solo con los motivos (máximo 5 y «Y N más.»). |
| Sin marcar | Error rojo «Marca al menos una campaña.». |
| Vacío sin filtros | `EmptyState` «Aún no hay campañas» (se quita el ternario muerto), con la descripción actual y «Crear campaña» si `canWrite`. |
| Vacío con filtros | Sin cambios: «Sin resultados», «Ninguna campaña coincide con la búsqueda o los filtros.» y «Limpiar filtros». |
| Solo lectura (VIEWER) | Sin casillas, sin barra y sin columna de acciones. La tabla queda como hoy, pero con `hideBelow`. |

Limitación conocida que se hereda de Páginas: con una sola marcada, la confirmación dice «¿Archivar 1 campañas?». Como `{n}` se resuelve en el cliente, corregirlo exigiría cambiar `ActionForm`. Queda anotado para una mejora compartida y no se hace aquí.

### 4.2 `RowCheckbox` (nuevo, `src/components/form.tsx`)

Contrato del arquitecto: `<input type="checkbox" name="ids" value aria-label className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-brand-600" />`. El aspecto es idéntico al de la constante `CHECKBOX` actual.

**Mejora opcional** (D-8, objetivo táctil). Envolver el input en una etiqueta transparente que amplía la zona pulsable sin cambiar el aspecto:

```tsx
<label className="-m-3 inline-flex p-3 sm:m-0 sm:p-0">{input}</label>
```

Con 12 px de relleno por lado, la zona mide unos 40 × 40 px en móvil, y el margen negativo compensa el relleno de `Td`, así que la fila no crece. Si se aplica, debe hacerse igual en `SelectAllCheckbox` y en las tres listas (paso 7 de la arquitectura). Si no, se deja para otra iteración, pero nunca solo en Campañas.

### 4.3 Ficha `/campanas/[id]`

**Decisión:** la zona de eliminación vive **dentro de la tarjeta «Estado»**, debajo de los botones de transición y separada por una línea. Es el mismo criterio que la tarjeta «Publicación» de la ficha de página, que agrupa Archivar, Restaurar y Eliminar. Así no se añade otra tarjeta al final de una columna ya larga (D-4), y todo el ciclo de vida queda en un solo sitio.

**Tarjeta «Estado»** (`Card title="Estado"`). Se dibuja con `canWrite`. Tras el cambio, todos los estados tienen al menos una transición.

```
┌ Estado ─────────────────────────────────────────┐
│ [Marcar como activa] [Archivar]                 │  ← transiciones, SubmitButton variant="secondary"
│ Para activarla necesitas al menos una variante  │  ← text-xs text-slate-500 (solo DRAFT, ya existe)
│ aprobada.                                       │
│ ─────────────────────────────────────────────── │  ← mt-4 border-t border-slate-200 pt-4
│ [Eliminar campaña]                              │  ← SubmitButton variant="danger"
│ Se borran sus variantes y sus datos de prueba.  │  ← mt-2 text-xs text-slate-500
└─────────────────────────────────────────────────┘
```

Botones de transición (`STATUS_ACTION` como `Record<CampaignStatus, …>`):

| Destino | Texto | `confirmMessage` |
|---|---|---|
| ACTIVE | Marcar como activa | (actual) |
| PAUSED | Pausar | — |
| COMPLETED | Marcar como terminada | — |
| ARCHIVED | Archivar | «¿Archivar la campaña? Dejará de aparecer en la lista y en los selectores de pedidos y gastos. Podrás restaurarla como borrador.» |
| DRAFT | Restaurar como borrador | «¿Restaurar la campaña como borrador? Para volver a activarla necesitarás una variante aprobada.» |

Para que todo pida confirmación (principio 5), el destino DRAFT lleva `confirmMessage`. Con PAUSED y COMPLETED no se añade, porque son reversibles o habituales y hoy funcionan así.

Ayudas bajo los botones (`mt-2 text-xs text-slate-500`, el mismo estilo de la ayuda actual):

- ACTIVE / PAUSED: «Para archivarla, márcala antes como terminada.». Explica de antemano lo que dirá el error del servidor (S-5).
- ARCHIVED: «Al restaurarla vuelve a Borrador; su estado anterior no se guarda.».

**Zona de eliminación** (con `canWrite`, dentro de la misma tarjeta, `div.mt-4.border-t.border-slate-200.pt-4`):

Si `deletable` es verdadero:

```tsx
<ActionForm action={deleteCampaignAction.bind(null, campaign.id)}
  confirmMessage="¿Eliminar la campaña para siempre? Se borran sus variantes y sus eventos de prueba; los pedidos y gastos de prueba quedan sin campaña. No se puede deshacer.">
  <SubmitButton variant="danger" pendingText="Eliminando…">Eliminar campaña</SubmitButton>
</ActionForm>
<p className="mt-2 text-xs text-slate-500">Solo se puede eliminar porque no tiene pedidos, gastos, visitas reales ni resultados registrados.</p>
```

Si `deletable` es falso, no hay botón:

```tsx
<p className="text-sm font-medium text-slate-700">No se puede eliminar:</p>
<ul className="mt-1 list-disc pl-5 text-sm text-slate-600">{reasons.map(…)}</ul>
<p className="mt-2 text-xs text-slate-500">Archívala para quitarla de la vista y conservar el historial.</p>
```

La lista de motivos usa la misma estructura que la de «Publicación» en la ficha de página (`list-disc pl-5 text-sm`), pero en `slate-600` y no en `amber-800`: no es un problema que corregir, es información. Si la campaña ya está archivada, la última frase cambia a «Seguirá archivada para conservar el historial.».

**Estados de la zona:**

| Estado | Comportamiento |
|---|---|
| Normal | Como arriba. |
| Confirmación | Diálogo de `ActionForm`: icono ámbar, título «¿Seguro que quieres continuar?», el mensaje, y los botones «Cancelar» (secondary) y «Confirmar». «Confirmar» sale rojo porque el botón es `danger`. El foco inicial está en «Confirmar» (`autoFocus`, comportamiento actual) y Esc cierra el diálogo (`<dialog>` nativo). |
| Enviando | «Eliminando…» con `aria-busy`. |
| Éxito | Redirige a `/campanas`. No hay mensaje en la lista: la campaña ya no está. Ver la nota final. |
| Error (carrera: llegó un pedido REAL entre medias) | `FormMessage` rojo dentro de la tarjeta, con el motivo del servidor. El botón sigue visible hasta recargar. |
| Sin permiso | No se dibuja la tarjeta. |

**Aviso de campaña archivada.** En el bloque `mb-4` de avisos, debajo del `Notice` azul actual, se añade:

```tsx
{campaign.status === "ARCHIVED" ? <Notice tone="yellow" title="Campaña archivada">No se puede editar ni cambiar sus variantes. Puedes registrar resultados, restaurarla como borrador o eliminarla si no tiene datos reales.</Notice> : null}
```

Si no se puede eliminar, se omite la última cláusula («o eliminarla…»). Así la persona entiende, sin bajar, por qué faltan botones (D-5).

**Variantes de una campaña archivada.** En cada `li` se ocultan «Aprobar», «Archivar» y el desplegable «Editar». Se mantiene «Registrar resultados» (`details.disclosure`), que hoy solo aparece en variantes no DRAFT. En una variante DRAFT de una campaña archivada no queda ninguna acción, y el `div.mt-3` de acciones no se dibuja vacío.

**Cabecera.** Sin cambios: el `CampaignStatusBadge` en `actions` ya comunica «Archivada».

### 4.4 Diálogo de confirmación (existente, sin cambios)

`<dialog>` con `w-[min(28rem,calc(100vw-2rem))] rounded-2xl` y fondo `bg-slate-900/40`. En la lista, el mensaje sustituye `{n}`. En la ficha, `confirmMessage`. No se cambia `confirmLabel`: «Confirmar» es lo que usan Páginas y Embudos.

---

## 5. Responsive

| Ancho | Lista `/campanas` | Ficha `/campanas/[id]` |
|---|---|---|
| **390 px** | Columnas visibles: casilla, Campaña y Estado. No hay desplazamiento horizontal (CA-12). La barra «Con las marcadas: [Archivar] [Eliminar]» cabe en una línea, como en `capturas-ux/movil_paginas.png`, y sus botones `.btn-sm` miden 40 px. No hay acciones por fila: se gestiona con la barra o desde la ficha. El filtro muestra «Sin archivar» completo. | Una columna. El orden se mantiene y la tarjeta «Estado» con la zona de eliminación queda tras «Detalles». El `Notice` amarillo de archivada, arriba, avisa sin necesidad de bajar. Los botones de transición hacen `flex-wrap`, y «Eliminar campaña» mide 40 px. |
| **768 px** | Aparecen Canal (`sm`), Presupuesto previsto y Fechas (`md`) y la columna de acciones por fila (`sm`), con `.btn-sm` de 32 px. | Una columna (`xl:grid-cols-3` solo desde 1280 px). |
| **1440 px** | Todas las columnas, incluidas Variantes y Pedidos (`lg`). Acciones a la derecha. | Tres columnas: contenido en 2/3 y lateral con Resultados, Detalles, Estado (con la zona de eliminación) y Editar campaña. |

---

## 6. Accesibilidad

- **Contraste AA.** `text-red-700` sobre blanco: unos 6,5:1. Blanco sobre `bg-red-600`: unos 4,8:1. `slate-500` (texto secundario) sobre blanco: unos 4,8:1. `brand-700` en enlaces: más de 7:1. `amber-800` sobre `amber-50`: más de 6:1. Todo cumple AA.
- **Foco visible.** Se mantiene el anillo global `outline-brand-600` en casillas, botones y enlaces. Orden de tabulación: «marcar todas», barra (Archivar/Restaurar y Eliminar) y, después, cada fila (casilla, enlace, acciones).
- **Objetivos táctiles.** Todos los botones miden 40 px en móvil (`.btn` y `.btn-sm`). Las casillas cumplen solo si se aplica la mejora opcional de §4.2. En caso contrario, queda como deuda compartida de las tres listas (D-8).
- **Nombres accesibles:**
  - casilla de fila: `aria-label="Marcar «Nombre»"`;
  - «marcar todas»: `aria-label="Marcar todas las campañas"`;
  - cabecera de acciones: `<span className="sr-only">Acciones</span>`.
  - Los botones por fila dicen solo «Archivar» o «Eliminar». Para que el lector de pantalla sepa a qué fila se refieren, se añade `title` con el nombre de la campaña (`SubmitButton` ya acepta `title`), por ejemplo `title={`Eliminar «${c.name}»`}`. Es aditivo y en Páginas puede aplicarse después.
- **Mensajes:** `FormMessage` usa `role="status"` si hay éxito y `role="alert"` si hay error. El `Notice` amarillo usa `role="status"`. `ActionForm` desplaza la vista hasta el mensaje.
- **Diálogo:** `<dialog>` modal nativo con `aria-labelledby`. Atrapa el foco, Esc cancela y el foco vuelve al documento al cerrarse.
- **No depender del color:**
  - «Eliminar» se distingue por su texto, no solo por el rojo;
  - los estados son `Badge` con texto (Borrador y Archivada comparten el gris, pero el texto los diferencia);
  - las omitidas se anuncian con «No se aplicó a N:»;
  - los motivos de la ficha van tras «No se puede eliminar:».
- **Estado de carga:** el formulario lleva `aria-busy` y el botón pulsado `aria-busy`, con `pendingText`.

---

## 7. Antes / después

### Lista a 1440 px

```
ANTES
Campañas                                                  [Nueva campaña]
[Buscar por nombre…………………………] [Todas (sin archivadas) v] [Filtrar]
1 campaña
┌──────────────────────┬──────────┬──────────┬───────────┬─────┬─────┬──────┐
│ Campaña              │ Canal    │ Estado   │ Presupuesto│Var. │Ped. │Fechas│
│ Guía de café…        │ Meta     │ Borrador │         — │   0 │   0 │ —    │
└──────────────────────┴──────────┴──────────┴───────────┴─────┴─────┴──────┘
(sin casillas, sin acciones)

DESPUÉS
Campañas                                                  [Nueva campaña]
[Buscar por nombre…………………………] [Sin archivar v] [Filtrar]
1 campaña
Con las marcadas: [Archivar] [Eliminar]          ← secondary sm · danger sm
┌───┬──────────────────┬────────┬──────────┬────────────┬────┬────┬──────┬──────────────────┐
│ ☐ │ Campaña          │ Canal  │ Estado   │ Presupuesto│Var.│Ped.│Fechas│                  │
│ ☐ │ Guía de café…    │ Meta   │ Borrador │          — │  0 │  0 │ —    │ Archivar Eliminar│
│ ☐ │ (activa)         │ …      │ Activa   │          — │  — │  — │ —    │                  │
│ ☐ │ (terminada)      │ …      │ Terminada│          — │  — │  — │ —    │ Archivar         │
└───┴──────────────────┴────────┴──────────┴────────────┴────┴────┴──────┴──────────────────┘
                                         «Eliminar» de fila en texto rojo (ghost destructive)
```

Con el filtro Archivadas, la barra dice «Con las marcadas: [Restaurar] [Eliminar]» y cada fila «Restaurar · Eliminar».

### Lista a 390 px

```
ANTES                                 DESPUÉS
┌ Campaña   │ Canal      │ Est…→      ┌ Con las marcadas: [Archivar] [Eliminar]
│ Guía de   │ Meta       │ Borr…      ├───┬───────────────────────┬──────────┐
│ café de   │ (Facebook/ │            │ ☐ │ Campaña               │ Estado   │
│ especial… │ Instagram) │            │ ☐ │ Guía de café de       │ Borrador │
(desplazamiento horizontal)           │   │ especialidad en casa  │          │
[Todas (sin archiva v]                │   │ Guía de café de…      │          │
                                      └───┴───────────────────────┴──────────┘
                                      [Sin archivar v]  (sin corte)
```

### Ficha, columna lateral (campaña en borrador y sin datos reales)

```
ANTES                                  DESPUÉS
┌ Estado ──────────────────────┐       ┌ Estado ──────────────────────────────┐
│ [Marcar como activa][Archivar]│       │ [Marcar como activa] [Archivar]      │
│ Para activarla necesitas…    │       │ Para activarla necesitas al menos…   │
└──────────────────────────────┘       │ ──────────────────────────────────── │
(no se puede eliminar)                 │ [Eliminar campaña]   ← rojo          │
                                       │ Solo se puede eliminar porque no     │
                                       │ tiene pedidos, gastos, visitas…      │
                                       └──────────────────────────────────────┘
```

### Ficha de una campaña archivada con un pedido real

```
ANTES                                  DESPUÉS
(no hay tarjeta Estado;                ⚠ Campaña archivada
 variantes con Aprobar/Archivar/         No se puede editar ni cambiar sus variantes.
 Editar)                                 Puedes registrar resultados o restaurarla…
                                       ┌ Estado ──────────────────────────────┐
                                       │ [Restaurar como borrador]            │
                                       │ Al restaurarla vuelve a Borrador;    │
                                       │ su estado anterior no se guarda.     │
                                       │ ──────────────────────────────────── │
                                       │ No se puede eliminar:                │
                                       │ • «Nombre» tiene pedidos reales:     │
                                       │   archívala para conservar el        │
                                       │   historial.                         │
                                       │ Seguirá archivada para conservar     │
                                       │ el historial.                        │
                                       └──────────────────────────────────────┘
                                       Variantes: solo «Registrar resultados».
```

### Mensaje de un bloque mixto (encima de la barra)

```
┌ ✓ 2 campañas eliminadas. No se aplicó a 1: «Lanzamiento» está en marcha: márcala ┐
│   como terminada y archívala antes de eliminarla.                                 │
└───────────────────────────────────────────────────────────────────────────────────┘
  verde, role="status"   ·   si no se aplicó a ninguna: rojo, role="alert", solo motivos
```

---

## 8. Notas para implementación

- No añadir iconos a los botones de la barra ni a las filas: Páginas y Embudos no los llevan.
- Después de eliminar desde la ficha no aparece ningún aviso en la lista. Mostrar «Campaña eliminada» exigiría un parámetro de consulta (`?eliminada=1`) y un `Notice` verde. Páginas tampoco lo hace, así que se deja fuera por coherencia.
- Capturas de cierre para QA, en `capturas-despues/`:
  - `/campanas` y `/campanas?status=ARCHIVED`, a 1440 px y a 390 px;
  - la ficha de un borrador sin datos, de una campaña archivada y de una activa.
