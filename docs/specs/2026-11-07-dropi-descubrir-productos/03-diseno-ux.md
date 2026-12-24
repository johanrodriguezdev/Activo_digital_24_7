# Diseño UX/UI: Dropi, descubrir e importar productos ganadores

Fecha: 2026-11-08 · Paso 3 (diseño visual) · Entrada: [`01-especificacion.md`](./01-especificacion.md) (incluida la §10, CA-35 a CA-52) y [`02-arquitectura.md`](./02-arquitectura.md) (incluida la §8) · Sistema visual: [`DESIGN.md`](../../../DESIGN.md)

Pantallas: `/productos` (solo el enlace nuevo), `/productos/descubrir`, `/productos/descubrir/[id]` y `/productos/descubrir/ajustes`.

---

## 0. Método y límites de esta revisión

- **No se pudieron tomar capturas.** El script `.local/capturas/capturar.mjs` que cita `DESIGN.md` no existe en el repositorio (`.local/` solo contiene `pgdata` y `postgres.log`), no hay Playwright ni Puppeteer en `node_modules`, y las rutas de `(app)` exigen sesión (`/productos` sin sesión responde 404). No he creado usuarios ni sesiones para no tocar datos.
- Por eso, el diagnóstico se basa en la **lectura del código** de las pantallas que el diseño reutiliza: `src/app/(app)/productos/page.tsx`, `productos/[id]/page.tsx`, `productos/[id]/tabs/summary.tsx` y `tabs/shared.tsx`, `src/components/ui.tsx`, `form.tsx`, `media.tsx`, `src/app/globals.css`, `src/lib/format.ts` y `DESIGN.md`.
- **Pendiente para la implementación:** restaurar o crear `.local/capturas/capturar.mjs` y revisar las tres pantallas nuevas a 390, 768 y 1440 px, en claro y en oscuro, antes de cerrar (ver §9).

---

## 1. Diagnóstico

No hay pantallas actuales de Descubrir, así que el diagnóstico apunta a lo que, en el sistema existente, provocaría errores visuales o de honestidad de datos al construirlas.

| # | Problema | Dónde | Consecuencia si no se trata | Decisión |
|---|---|---|---|---|
| D-1 | **`formatMoney(null)` devuelve «$ 0»**: `toNumber` convierte null en 0. | `src/lib/format.ts` l. 5–19 | Un costo, precio o margen desconocido se pintaría como «$ 0». Viola RN-1 y la regla de no inventar datos. | Nunca se llama a `formatMoney` con un valor null: se pinta `<Unknown>` (§4.2). Regla de revisión de código. |
| D-2 | **Tres etiquetas distintas para «no real»**: `OriginBadge` TEST dice «Prueba» (amarillo), `SimulatedBadge` dice «IA simulada» (violeta) y la especificación pide «Simulado» para los candidatos TEST. | `ui.tsx` l. 399–421; spec RN-7 y CA-29 | El usuario confundiría «datos del catálogo simulado» con «análisis hecho por la IA simulada». Son cosas distintas y las dos pueden darse a la vez. | Dos insignias con significados fijos (§4.3): **«Simulado»** (ámbar) = el candidato es TEST; **«IA simulada»** (violeta, la existente) = el análisis lo hizo el proveedor simulado. |
| D-3 | El «desconocido» actual (`Unknown` de `tabs/shared.tsx`) es solo texto en cursiva `slate-500`. | `productos/[id]/tabs/shared.tsx` l. 53 | En una tabla densa con importes alineados a la derecha, se pierde: parece un hueco. El requerimiento pide «desconocido» **bien visible**. | `UnknownValue` con icono `CircleHelp` + texto + `title` con el motivo (§4.2). |
| D-4 | El amarillo ya está ocupado en la misma fila por `OriginBadge` TEST y `StockBadge` «Stock bajo». | `ui.tsx` l. 399–412 | Si PROMETEDOR fuera ámbar, una fila TEST con stock bajo tendría tres ámbares sin jerarquía. | GANADOR verde, PROMETEDOR azul, DESCARTAR rojo, «Sin analizar» gris (§4.1). |
| D-5 | `CheckboxField` no admite `disabled`. | `form.tsx` l. 369 | CA-52 pide que un MEMBER o VIEWER vea los cuatro ajustes sin poder guardarlos. Un interruptor «activo» pero inerte engaña. | Para quien no tiene `settings:manage`, los ajustes se muestran como `DescriptionList` de solo lectura, no como formulario (§7.4). |
| D-6 | `updateScoutSettings` guarda un campo vacío como null («desconocido»). | arquitectura §3.4 | Si «Supuestos» e «Importación automática» fueran **dos formularios**, guardar uno enviaría vacíos los campos del otro y borraría los supuestos. | **Un solo formulario** con dos `FormSection` y un único «Guardar ajustes» (§7.3). Si Arquitectura prefiere dos formularios, el servicio debe ignorar los campos ausentes (no vacíos). |
| D-7 | El botón de ojo de `TextField type="password"` se anuncia como «Mostrar contraseña». | `form.tsx` l. 252 | En el campo del token, el lector de pantalla dice «contraseña» cuando se pide expresamente **no** usar la contraseña de Dropi. | Aceptable en esta fase (la arquitectura no toca `form.tsx`); se anota como mejora: prop opcional `revealLabel`. El texto visible del campo deja claro que es un token. |
| D-8 | No existe ningún `loading.tsx` en `src/app` y las acciones solo **encolan** tareas: el resultado llega minutos después y la página no se actualiza sola. | `src/app/(app)/**` | Tras «Analizar con IA», la lista no cambia y el usuario cree que no ha pasado nada. | Franja «Trabajo en curso» con `listJobs(ctx, {type, status})` (servicio existente), enlace a `/tareas` y botón «Actualizar» (§6.5). |
| D-9 | La arquitectura propone la confirmación de importación con `Disclosure` (`<details>` cerrado). | arquitectura §2.3, `import-form.tsx` | El botón «Importar como producto» de la cabecera no puede abrir un `<details>` cerrado con un ancla `#importar`; el usuario aterriza en un bloque plegado. | Tarjeta siempre visible con `id="importar"` y `scroll-mt-6` (§6.7). `ActionForm` + `confirmMessage` sigue dando la confirmación modal. |
| D-10 | `getCandidate` no devuelve si la importación fue **automática**. | arquitectura §3.4 y §8.3 | El detalle no podría mostrar «Importado automáticamente», que pide el encargo. | **Dependencia para Arquitectura:** `getCandidate` añade `importInfo: { at, auto: boolean, rule?, minScore?, score? } \| null`, leído de la auditoría `candidate.import` (o de una columna, si se prefiere). |
| D-11 | `DESIGN.md` prohíbe versalitas (`uppercase tracking-…`). | `DESIGN.md` §Tipografía | «GANADOR / PROMETEDOR / DESCARTAR» en mayúsculas gritaría frente al resto de insignias. | Se muestran como «Ganador», «Prometedor», «Descartar»; los valores del enum no cambian. Si el dueño quiere mayúsculas, es un cambio de una línea en `labels.ts`. |

---

## 2. Principios de esta iteración

1. **Honestidad antes que densidad.** Cada cifra dice de dónde sale: **Dropi**, **Supuesto** (de tu organización), **Código** o **IA**. Lo que falta se ve como «desconocido», con icono, nunca como «$ 0» ni como hueco.
2. **El código decide, la IA opina.** El desglose separa visualmente los criterios calculados por el código de los valorados por la IA, y la clasificación final siempre se explica con su regla.
3. **Una acción principal por pantalla.** Lista: «Analizar nuevos con IA». Detalle: «Importar como producto» (o «Ver producto» si ya se importó). Ajustes: «Conectar» si no hay conexión; si la hay, «Guardar ajustes».
4. **Nada pasa en silencio.** Las tareas asíncronas, la importación automática y su pausa por número de miembros siempre tienen un texto visible y un enlace a `/tareas`.
5. **Mismo lenguaje que Productos.** Mismos componentes, tablas, filtros, tarjetas y franjas de cifras que `/productos` y su ficha; sin componentes compartidos nuevos.

---

## 3. Tokens

Se usan los tokens existentes de `globals.css` y `DESIGN.md`, sin colores nuevos. Todos funcionan en claro y en oscuro porque se declaran con `light-dark()` en `.app-theme`.

### 3.1 Color

| Uso | Clases Tailwind 4 | Nota |
|---|---|---|
| Fondo de página | `bg-app` (lo pone el layout) | — |
| Superficie de tarjeta y tabla | `.surface` (`rounded-card border border-line bg-white shadow-card`) | — |
| Texto de título / cuerpo / secundario | `text-slate-900` / `text-slate-700` / `text-slate-500` | `slate-500` sobre blanco ≈ 5,3:1 (AA) |
| Texto prohibido para contenido | `text-slate-400` y `text-slate-300` | Solo iconos decorativos y separadores «·» |
| Acción principal, barra de puntos | `bg-brand-600`, enlaces `text-brand-700` | — |
| Rubí (`acento`) | **No se usa** en estas pantallas | Reservado al «siguiente paso» de la ruta |
| GANADOR | `Badge tone="green" dot` | emerald |
| PROMETEDOR | `Badge tone="blue" dot` | blue |
| DESCARTAR | `Badge tone="red" dot` | red |
| Sin analizar | `Badge tone="gray" dot` | slate |
| Candidato TEST («Simulado») | `Badge tone="yellow"` | Mismo tono que `OriginBadge` TEST |
| Análisis con IA simulada | `SimulatedBadge` (purple) | Componente existente |
| Etiqueta «Supuesto» | `rounded-md border border-dashed border-amber-300 bg-amber-50/70 px-1.5 text-[11px]/4 font-medium text-amber-800` | El borde discontinuo es la marca de «no es un dato» |
| Etiqueta de fuente «Código» | `rounded-md bg-slate-100 px-1.5 text-[11px]/4 font-medium text-slate-700 ring-1 ring-inset ring-slate-200` + icono `Calculator` | — |
| Etiqueta de fuente «IA» | `rounded-md bg-violet-50 px-1.5 text-[11px]/4 font-medium text-violet-700 ring-1 ring-inset ring-violet-200` + icono `Sparkles` | — |
| Etiqueta de fuente «Dropi» | `text-xs/5 text-slate-500` (texto, sin caja) | Los datos de Dropi son lo normal; no necesitan caja |
| Margen negativo | `text-red-700` + icono `CircleAlert text-red-600` + texto «(pérdida)» | Nunca solo color |

### 3.2 Tipografía (Figtree, ya cargada)

| Elemento | Clases |
|---|---|
| Título de página | el de `PageHeader` (`text-[1.625rem]/8 font-semibold tracking-[-0.025em] sm:text-[1.75rem]/9`) |
| Título de tarjeta | el de `Card` (`text-[15px]/6 font-semibold tracking-[-0.01em]`) |
| Cifra principal (puntuación en el detalle) | `text-[28px]/9 font-semibold tabular-nums` |
| Cifras secundarias de la franja | `text-xl/7 font-medium tabular-nums` (como `KeyFigure`) |
| Cuerpo | `text-sm/6 text-slate-700` |
| Tabla | `text-[13px]/5` (la de `Table`) |
| Etiquetas de datos | `text-xs/5 font-medium text-slate-500`, en minúscula de frase |
| Justificaciones de la IA | `text-[13px]/5 text-pretty text-slate-600 max-w-prose` |
| Etiquetas de fuente | `text-[11px]/4 font-medium` (mínimo; nunca menos de 11 px) |

### 3.3 Espaciado, radios, sombras y bordes

- Separación entre bloques de página: `mb-4` para avisos, `gap-6` entre tarjetas (`grid gap-6`), como en la ficha de producto.
- Relleno de tarjeta: el de `Card` (`p-5`, cabecera `px-5 pt-4.5`).
- Filas del desglose: `py-3` con `divide-y divide-slate-200/80`.
- Radios: controles `rounded-md`, botones `rounded-lg` (`.btn`) y `rounded-md` (`.btn-sm`), bloques internos `rounded-lg`, tarjetas `rounded-card`, insignias `rounded-full` (solo `Badge`), etiquetas de fuente y «Supuesto» `rounded-md`.
- Sombras: solo las de `.surface` (`shadow-card`) y `shadow-xs` de los botones. Sin sombras nuevas.
- Bordes: `border-line` en superficies; `border-slate-200/80` en divisiones internas; **discontinuo** solo para «Supuesto», `EmptyState` y `.disclosure`.

---

## 4. Piezas locales de la funcionalidad

No se añade nada a `ui.tsx` ni a `form.tsx`, como pide la arquitectura. Las piezas de presentación van **colocadas en la ruta**, en un archivo nuevo `src/app/(app)/productos/descubrir/parts.tsx` (componentes de servidor, sin `"use client"`), y sus textos en `labels.ts`. Se le pide a Arquitectura que añada esa fila a su §2.3.

### 4.1 `VerdictBadge`

```tsx
// verdict: "GANADOR" | "PROMETEDOR" | "DESCARTAR" | null
<Badge dot tone={TONE[verdict ?? "NONE"]} title={RULE[verdict ?? "NONE"]}>{LABEL[verdict ?? "NONE"]}</Badge>
```

| Valor | Texto | Tono | `title` (explica la regla) |
|---|---|---|---|
| `GANADOR` | Ganador | green | «70 puntos o más y margen positivo conocido.» |
| `PROMETEDOR` | Prometedor | blue | «Entre 45 y 69 puntos, o 70 o más con margen desconocido.» |
| `DESCARTAR` | Descartar | red | «Menos de 45 puntos, margen negativo, sin stock o un riesgo alto de anuncios o de marca.» |
| `null` | Sin analizar | gray | «Pulsa «Analizar con IA» para puntuarlo.» |

El `title` es una ayuda adicional; la regla también se escribe en el detalle (§6.3), porque `title` no llega a pantallas táctiles.

### 4.2 `UnknownValue`

```tsx
<span className="inline-flex items-center gap-1 whitespace-nowrap text-slate-500" title={reason}>
  <CircleHelp aria-hidden className="h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE} />
  <span className="italic">desconocido</span>
  {reason ? <span className="sr-only">: {reason}</span> : null}
</span>
```

- `reason` sale de `labels.ts`: «Dropi no trae este dato», «Faltan supuestos de envío o devolución», «Sin fuente de demanda», «Sin analizar».
- En celdas numéricas se alinea a la derecha (`justify-end`).
- Variante con enlace (solo con `settings:manage`): añade `<Link className="text-[13px] font-medium text-brand-700 hover:underline">Indicar</Link>` hacia `/productos/descubrir/ajustes#supuestos`, igual que el `Unknown` existente.

### 4.3 `CandidateOriginBadge`

```tsx
{dataOrigin === "TEST" ? <Badge tone="yellow" title="Dato del catálogo simulado (TEST). No es un producto real de Dropi.">Simulado</Badge> : null}
```

Los candidatos REAL no llevan insignia (es el caso normal). La «IA simulada» se marca aparte con `SimulatedBadge` cuando `analysis.simulated` es true.

### 4.4 `SourceTag`

```tsx
// source: "codigo" | "modelo" | "mixto"
<span className="inline-flex items-center gap-1 rounded-md px-1.5 text-[11px]/4 font-medium ring-1 ring-inset …">
  <Calculator | Sparkles aria-hidden className="h-3 w-3" strokeWidth={ICON_STROKE} />
  Código | IA | IA + código
</span>
```

«IA + código» (para Riesgos: la IA detecta y el código resta) usa el estilo de «IA».

### 4.5 `AssumptionTag`

```tsx
<span title="Valor que fijó tu organización en Ajustes. No es un dato de Dropi." className="inline-flex items-center rounded-md border border-dashed border-amber-300 bg-amber-50/70 px-1.5 text-[11px]/4 font-medium text-amber-800">
  Supuesto
</span>
```

### 4.6 `ScoreMeter`

```tsx
<div className="flex items-center gap-2">
  <span className="text-sm/5 font-semibold text-slate-900 tabular-nums">{points}<span className="font-normal text-slate-500"> / {max}</span></span>
  <span aria-hidden className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 sm:w-24">
    <span className="block h-full rounded-full bg-brand-600" style={{ width: `${(points / max) * 100}%` }} />
  </span>
</div>
```

- La barra es decorativa (`aria-hidden`): el texto «22 / 30» es lo que se anuncia.
- Si el criterio es **desconocido**: en lugar de la barra, una pista vacía con `border border-dashed border-slate-300 bg-transparent`, y el texto `UnknownValue` + «0 / 10».

### 4.7 `ConnectionChip`

Estado compacto de la conexión, para la cabecera de la lista y la tarjeta de ajustes. Siempre texto + punto, nunca solo color.

| Estado (de `getConnectionStatus`) | Insignia | Texto secundario (`text-xs/5 text-slate-500`) |
|---|---|---|
| `connected: false` | `Badge dot tone="gray"` «Sin conectar» | — |
| conectado, `lastCheckedAt` null | `Badge dot tone="green"` «Conectado · ····1234» | «Sin probar todavía» |
| conectado, `status` CONFIGURED y probado | `Badge dot tone="green"` «Conectado · ····1234» | «Probado el {formatDateTime}» |
| conectado, `status` ERROR | `Badge dot tone="red"` «Error de conexión · ····1234» | «{lastError} · {formatDateTime}» |
| `encryptionReady: false` | `Badge dot tone="red"` «Cifrado sin configurar» | — |

`····1234` se escribe con cuatro `·` (U+00B7) y los cuatro últimos caracteres en `font-mono tabular-nums`, con `aria-label="Conectado, token terminado en 1 2 3 4"` para que el lector no lea «punto punto punto punto».

---

## 5. Enlace en `/productos`

En `PageHeader.actions`, **antes** de «Nuevo producto», visible con `data:read`:

```tsx
<LinkButton variant="secondary" href="/productos/descubrir">
  <Compass className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
  Descubrir
</LinkButton>
```

- «Nuevo producto» sigue siendo la única acción principal.
- En 390 px, `PageHeader` ya apila las acciones bajo el título; los dos botones quedan en una fila (`flex-wrap`).

---

## 6. `/productos/descubrir` (lista)

### 6.1 Anatomía

```
PageHeader
  ‹ Productos
  Descubrir productos                         [Ajustes]  [✦ Analizar nuevos con IA (N)]
  [● Conectado · ····1234]  Probado el —
  Candidatos del catálogo de Dropi. No son productos hasta que los importas.

Avisos (máximo 2, por prioridad)          → §6.4
Franja «Trabajo en curso» (si hay tareas) → §6.5
Disclosure «Traer candidatos del catálogo» → §6.2

TabNav: Por revisar (n) · Descartados (n) · Importados (n)
Barra de filtros                           → §6.3
ResultCount
Tabla de candidatos (o estado vacío)       → §6.6
```

- **Acciones de cabecera:**
  - «Ajustes»: `LinkButton variant="secondary"` con icono `Settings2`, visible para todos (un VIEWER ve los ajustes en solo lectura).
  - «Analizar nuevos con IA»: `SubmitButton` primario dentro de un `ActionForm` (`scoutCandidatesAction`, campos ocultos `onlyNew=true` y `max=10`), icono `Sparkles`, `pendingText="Encolando…"`. Solo con `ai:run` y si hay al menos un candidato NEW; el contador `(N)` es el número de NEW, como máximo 10. Si no hay NEW, no se pinta.
  - Bajo el botón no cabe texto; la ayuda va en su `title`: «Analiza hasta 10 candidatos sin analizar. Cada uno es una ejecución de IA.»
- **`meta`:** `ConnectionChip` (§4.7). Si existe un candidato TEST en la lista visible, se añade `Badge tone="yellow"` «Hay datos simulados».

### 6.2 «Traer candidatos del catálogo» (sincronizar)

`Disclosure` (componente existente), **abierto por defecto solo si no hay ningún candidato** (regla de `DESIGN.md`). Solo con `data:write`.

```
+ Traer candidatos del catálogo
  ┌────────────────────────────────────────────────────────────┐
  │ Fuente                                                     │
  │ (•) Dropi                  ( ) Catálogo simulado (TEST)    │
  │     Catálogo real, solo     Datos de prueba deterministas │
  │     lectura.                para practicar.               │
  │ Texto            Categoría                                 │
  │ [__________]     [__________]                              │
  │ Precio mínimo (COP)  Precio máximo (COP)  Máximo de ítems  │
  │ [______]             [______]             [ 50 ]           │
  │ Solo lectura: no se crea nada en Dropi.  [Traer candidatos]│
  └────────────────────────────────────────────────────────────┘
```

| Campo | Componente | Props | Texto |
|---|---|---|---|
| `source` | `RadioCardsField` | `gridClassName="sm:grid-cols-2"`, valor por defecto `dropi` si hay conexión, `simulado` si no | Leyenda «Fuente». Opciones: «Dropi» (descripción «Catálogo real de tu tienda, solo lectura.») y «Catálogo simulado (TEST)» («Datos de prueba deterministas para practicar. Se marcan como Simulado.») |
| `q` | `TextField` | `maxLength={100}` | «Texto» · hint «Opcional. Busca en el nombre.» |
| `category` | `TextField` | `maxLength={100}` | «Categoría» · hint «Opcional, tal como la nombra Dropi.» |
| `minPrice`, `maxPrice` | `TextField type="number"` | `min={0} step={1} inputMode="numeric"` | «Precio mínimo (COP)», «Precio máximo (COP)» |
| `maxItems` | `TextField type="number"` | `min={1} max={200} defaultValue={50}` | «Máximo de ítems» · hint «De 1 a 200.» |

- **Sin conexión:** la opción «Dropi» se sustituye por un texto, porque `RadioCardsField` no admite opciones desactivadas: bajo el grupo, `text-xs/5 text-slate-500` «Para usar Dropi, conecta tu tienda en [Ajustes].» y el valor por defecto pasa a «Catálogo simulado (TEST)». Si `RadioCardOption` admite `disabled`, se usa con esa misma descripción.
- `FormActions` con `hint="Solo lectura: no se crea nada en Dropi."` y `SubmitButton` **secundario** «Traer candidatos» (`pendingText="Encolando…"`). Es secundario para no competir con «Analizar nuevos con IA»; si la lista está vacía, este pasa a ser el primario.
- **Mensajes** (`FormMessage` existente):
  - correcto: «Sincronización en cola. Los candidatos aparecerán cuando termine.»;
  - deduplicada: «Ya hay una sincronización en curso. Espera a que termine.»;
  - error de campo: el de Zod en el campo (por ejemplo, «El precio máximo no puede ser menor que el mínimo.» en `maxPrice`).
- Bajo el formulario, un enlace pequeño: «¿Cada semana? [Prográmalo en Tareas]» → `/tareas`.

### 6.3 Filtros

**Estado:** `TabNav label="Estado de los candidatos"` con `count`:

| Pestaña | URL | Contenido |
|---|---|---|
| Por revisar | `/productos/descubrir` | NEW + ANALYZED (por defecto) |
| Descartados | `?estado=descartados` | DISCARDED |
| Importados | `?estado=importados` | IMPORTED |

**Barra:** `<form className="filter-bar" role="search">`, con todos los filtros en la URL. Cada control lleva etiqueta visible con `label.filter-label`, porque «Margen mínimo» sin etiqueta es ambiguo.

| Filtro | URL | Control | Opciones o formato |
|---|---|---|---|
| Clasificación | `clasificacion` | `select.field-control` | «Todas», «Ganador», «Prometedor», «Descartar», «Sin analizar» |
| Puntuación mínima | `puntuacion` | `select` | «Cualquiera», «45 o más», «70 o más (umbral de ganador)» |
| Margen mínimo | `margen` | `input type="number" min=0 step=1000 inputMode="numeric"` | Placeholder «COP». Hint visible bajo la barra si está activo: «Excluye los candidatos con margen desconocido.» |
| Categoría | `categoria` | `select` | «Todas las categorías» + categorías distintas de los candidatos |
| Origen | `origen` | `select` | «Todos los orígenes», «Dropi (real)», «Simulado (TEST)» |
| — | — | `button.btn.btn-secondary` | «Filtrar» |

- En 390 px, `.filter-bar` ya forma una rejilla de 2 columnas y el botón ocupa la fila entera.
- `ResultCount` con `noun={["candidato","candidatos"]}`, `limit={100}` y `clearHref` que conserva solo la pestaña de estado.
- El aviso de margen: si `margen` está activo, `ResultCount` va seguido de `<p className="px-1 text-xs/5 text-slate-500">Los candidatos con margen desconocido no aparecen con este filtro.</p>`.

### 6.4 Avisos (orden de prioridad, máximo 2 a la vez)

Todos con `Notice` y separados con `mb-4`. Si hay más de dos, se muestran los dos primeros de esta tabla.

| Prioridad | Condición | Tono | Título | Texto |
|---|---|---|---|---|
| 1 | `encryptionReady` false | red | Falta configurar la clave de cifrado del servidor | «No se puede conectar Dropi hasta que el administrador del servidor defina `APP_ENCRYPTION_KEY`. Puedes probar con el catálogo simulado.» |
| 2 | Conexión con `status` ERROR | red | La conexión con Dropi falló | «{lastError}. Revisa el token o la cabecera en [Ajustes].» |
| 3 | Sin conexión | yellow | Dropi no está conectado | «Conecta tu tienda con el token de integración para traer el catálogo real. Mientras tanto, puedes probar con el catálogo simulado. [Ir a ajustes]» |
| 4 | Falta algún supuesto | yellow | Faltan supuestos de margen | «Sin el envío, la tasa de devolución y el costo por devolución, el margen es «desconocido» y no suma puntos. [Indicarlos en ajustes]» (para quien no tiene `settings:manage`: «Pide a un administrador que los indique.») |
| 5 | Modo dueño único **en pausa** (`autoImportWinners` y `memberCount > 1`) | yellow | Importación automática en pausa | «Tu organización tiene N miembros. La importación automática solo funciona con un único miembro; importa los candidatos a mano.» |
| 6 | Modo dueño único **activo** | blue | — | «Importación automática activa: tras cada análisis se importan como borrador hasta {max} ganadores con {min} puntos o más. [Cambiar]» |

### 6.5 Franja «Trabajo en curso» y resultado de la última tarea

La página consulta `listJobs(tenant, { type: "dropi.catalog-sync" })` y `listJobs(tenant, { type: "dropi.scout-candidates" })` (servicio existente) y toma la más reciente de cada tipo.

**En cola o en curso:**

```tsx
<div role="status" className="surface mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm/5">
  <LoaderCircle aria-hidden className="h-4 w-4 shrink-0 animate-spin text-blue-600 motion-reduce:animate-none" strokeWidth={ICON_STROKE} />
  <p className="min-w-0 flex-1 text-slate-700">{texto}</p>
  <Link href="/tareas" className="text-[13px] font-medium text-brand-700 hover:underline">Ver en Tareas</Link>
  <LinkButton href={urlActual} variant="secondary" size="sm">
    <RefreshCw aria-hidden … />Actualizar
  </LinkButton>
</div>
```

- Textos: «Trayendo candidatos del catálogo: en cola.», «Trayendo candidatos del catálogo: en curso.», «Analizando candidatos con IA: en cola.», «Analizando candidatos con IA: en curso.»
- **Terminada con error (en las últimas 24 h, calculado en el servicio):** `Notice tone="red"` «La última sincronización falló: {mensaje saneado}. [Ver en Tareas]». No se reintenta desde aquí.
- **Terminada con importación automática** (la última `dropi.scout-candidates` con `autoImport.imported.length > 0`): `Notice tone="green"` «La última ejecución importó {n} candidatos como borrador. [Ver importados]» → pestaña Importados. Si hubo `flows.started > 0`, se añade «y lanzó {k} flujos de «Crear embudo con IA»».

### 6.6 Tabla

Envuelta en `<ActionForm action={scoutCandidatesAction}>` para la selección múltiple (`bulkInput(fd)` de la arquitectura). Columnas en este orden:

| Columna | `Th` | Contenido de la celda | Oculta por debajo de |
|---|---|---|---|
| Selección | `<SelectAllCheckbox label="Marcar todos" />`, `className="w-10"` | `<RowCheckbox value={id} label={`Seleccionar ${name}`} />` | — (solo con `ai:run`) |
| Candidato | «Candidato» | `Thumbnail size="sm" alt=""` + `TableLink` al detalle + línea secundaria `text-xs/5 text-slate-500`: `{categoría ?? "Sin categoría"} · {proveedor}`. Debajo, en `mt-1 flex flex-wrap gap-1`: `CandidateOriginBadge`, `SimulatedBadge`; y **solo en móvil** (`sm:hidden`): `VerdictBadge` y «Margen: {valor o UnknownValue}». | — |
| Categoría | «Categoría» | texto o `—` | `lg` (ya va bajo el nombre) |
| Costo | «Costo» `text-right` | `formatMoney` o `UnknownValue` | `md` |
| Precio sugerido | «Precio sugerido» `text-right` | `formatMoney` o `UnknownValue` | `md` |
| Margen | «Margen est.» `text-right` + `title="Estimación con supuestos"` | importe `font-semibold tabular-nums` + línea `text-xs/5` con «{x} % del precio». Negativo: `text-red-700` + «(pérdida)». Desconocido: `UnknownValue reason="Faltan supuestos…"` | `sm` (se repite bajo el nombre) |
| Stock | «Stock» `text-right` | número o `UnknownValue`; si es 0, `Badge dot tone="red"` «Sin stock» | `md` |
| Puntuación | «Puntuación» `text-right` | `72` `font-semibold tabular-nums` + `/100` `text-slate-500`; sin analizar: `text-xs/5 text-slate-500` «Sin analizar» | — |
| Clasificación | «Clasificación» | `VerdictBadge` | `sm` |
| Sincronizado | «Sincronizado» | `formatDate(syncedAt)` `text-slate-500` | `lg` |
| Acciones | `<span className="sr-only">Acciones</span>` | ver abajo | — (solo con `data:write` o `ai:run`) |

**Acciones por fila** (máximo dos botones visibles, `flex justify-end gap-1`):

| Estado del candidato | Botón 1 | Botón 2 |
|---|---|---|
| NEW | «Analizar» (`SubmitButton variant="secondary" size="sm"`, `name="intent" value={`analizar:${id}`}`, icono `Sparkles`) | Descartar (icono) |
| ANALYZED, no DESCARTAR | «Importar» (`LinkButton variant="secondary" size="sm"` → `/productos/descubrir/{id}#importar`, icono `PackagePlus`) | Descartar (icono) |
| ANALYZED, DESCARTAR | — | Descartar (icono) |
| DISCARDED | — | — |
| IMPORTED | «Ver producto» (`LinkButton variant="ghost" size="sm"`) | — |

- **Por qué «Importar» lleva al detalle y no importa desde la fila:** importar es la acción humana explícita del flujo y exige ver el desglose, los riesgos y, a veces, indicar el precio (CA-26). El botón existe en la lista, pero la confirmación siempre se hace en el detalle.
- **Descartar (icono):** formulario propio por fila (`discardCandidateAction.bind(null, id)`), `SubmitButton variant="ghost" size="sm"` con `X`, `className="max-sm:w-10 max-sm:px-0"`, texto `sr-only` «Descartar {nombre}», `title="Descartar"`, `confirm="«{nombre}» dejará de aparecer en Por revisar. No se puede deshacer."`, `destructive`. Como no se pueden anidar formularios, la tabla con casillas usa el atributo `form="descartar-{id}"` en el botón, y los formularios de descarte se pintan fuera de la tabla, o bien la fila usa `name="intent" value="descartar:{id}"` si la acción de lote lo admite. Arquitectura elige; el aspecto no cambia.
- **En móvil (390 px):** «Analizar» e «Importar» pasan a icono (`max-sm:w-10 max-sm:px-0`, texto `max-sm:sr-only`), así cada botón mide 40 × 40 px.
- **Barra de lote** (encima de la tabla, a la derecha de `ResultCount`, solo con `ai:run`): `SubmitButton variant="secondary" size="sm"` «Analizar seleccionados», `confirm="Se analizarán {n} candidatos con IA (una ejecución por candidato)."`, `confirmOne="Se analizará 1 candidato con IA."`. Sin selección, el servidor responde «Elige al menos un candidato.». Máximo 20; si se marcan más, error de campo «Como máximo 20 candidatos por análisis.».

### 6.7 Estados de la lista

| Estado | Qué se ve |
|---|---|
| **Vacío, sin conexión** (`data:write`) | `EmptyState icon={Compass}` · título «Aún no hay candidatos» · texto «Conecta Dropi para traer su catálogo o prueba primero con el catálogo simulado.» · acciones: `LinkButton` primario «Conectar Dropi» (solo con `settings:manage`) y un `ActionForm` con `SubmitButton variant="secondary"` «Probar con el catálogo simulado» (`source=simulado`, `maxItems=50`). |
| **Vacío, conectado** | Mismo `EmptyState` · texto «Trae productos del catálogo de Dropi para analizarlos y decidir cuáles importar.» · acción primaria «Traer candidatos de Dropi» (`source=dropi`, valores por defecto). El `Disclosure` de §6.2 queda abierto para quien quiera filtros. |
| **Vacío, VIEWER** | Texto «Cuando alguien traiga candidatos, aparecerán aquí.», sin acciones. |
| **Filtros sin resultados** | `EmptyState icon={SearchX}` «Sin resultados» · «Ningún candidato coincide con los filtros.» · «Limpiar filtros» (secundario). |
| **Descartados vacío** | `EmptyState bare` «No hay candidatos descartados.» |
| **Importados vacío** | `EmptyState bare` «Aún no has importado ningún candidato.» |
| **Cargando la página** | `loading.tsx` opcional en `descubrir/`: la cabecera real no está disponible, así que se pinta un esqueleto de tabla de 6 filas (`surface`, filas `h-14`, bloques `rounded-md bg-slate-100 animate-pulse motion-reduce:animate-none`) con `aria-busy="true"` y `<span className="sr-only">Cargando candidatos…</span>`. Si el equipo prefiere no introducir el primer `loading.tsx` de la app, se omite: el estado importante es el de §6.5. |
| **Enviando una acción** | `SubmitButton` muestra `Loader2` giratorio y el `pendingText` («Encolando…»); el formulario lleva `aria-busy`. |
| **Error de una acción** | `FormMessage` rojo existente, encima del formulario, con `role="alert"`. |
| **Error de página** | `src/app/(app)/error.tsx` existente. |
| **Datos simulados** | Insignia «Simulado» en cada fila TEST, `Badge` «Hay datos simulados» en la cabecera y filtro «Origen». |
| **Análisis con IA simulada** | `SimulatedBadge` bajo el nombre de la fila. |

---

## 7. `/productos/descubrir/ajustes`

### 7.1 Anatomía

```
PageHeader
  ‹ Descubrir
  Ajustes de Descubrir
  Conexión con Dropi, supuestos de margen e importación automática.

[Notice cifrado sin configurar]  (si aplica)

Card «Conexión con Dropi»                       → §7.2
Card «Análisis e importación» (un formulario)   → §7.3
  FormSection «Supuestos de margen»  (id="supuestos")
  FormSection «Importación automática» (id="importacion-automatica")
  FormActions [Guardar ajustes]
Card «Programar»                                → enlace a /tareas
```

Ancho: `max-w-3xl` en una sola columna (`flex flex-col gap-6`). Es un formulario, no un panel: a 1440 px, una línea de lectura de unos 70 caracteres es más cómoda que estirar los campos.

### 7.2 Tarjeta «Conexión con Dropi»

`Card title="Conexión con Dropi" icon={Plug}` con `description="Solo lectura del catálogo con el token de integración de tu tienda. Nunca con tu usuario ni tu contraseña."`

**Cabecera de estado** (dentro del cuerpo, `mb-5 flex flex-wrap items-center gap-x-3 gap-y-1`): `ConnectionChip` (§4.7) y su texto secundario.

**A. Sin conectar (con `settings:manage`):** `ActionForm action={connectDropiAction}`.

| Campo | Componente | Props | Texto |
|---|---|---|---|
| `token` | `TextField type="password"` | `autoComplete="off" spellCheck={false} autoCapitalize="off"`, **sin `defaultValue`**, `required` | Etiqueta «Token de integración» · hint «Pégalo tal como te lo da Dropi. Se guarda cifrado y solo se mostrarán sus 4 últimos caracteres.» |
| `authHeader` | `SelectField` | valor por defecto: el de la configuración del servidor | Etiqueta «Cabecera de autenticación» · opciones «dropi-integration-key» y «Authorization: Bearer» · hint «Si la prueba devuelve «Credencial rechazada», cambia a la otra cabecera y vuelve a conectar.» |

- `FormActions` con `SubmitButton` **primario** «Conectar» (`pendingText="Conectando…"`).
- Mensaje correcto: «Dropi conectado. Pulsa «Probar conexión» para comprobar que el token funciona.»
- Error de campo en `token`: «El token debe tener entre 16 y 512 caracteres, sin espacios.» El campo vuelve **vacío** tras un error (`runAction(null, …)`): es intencionado (RN-6) y el hint lo explica: tras un error, añadir bajo el campo `text-xs/5 text-slate-500` «Por seguridad, el token no se conserva: vuelve a pegarlo.»

**B. Conectado (con `settings:manage`):** sin campo de token a la vista.

```
[● Conectado · ····1234]  Probado el —
Cabecera: dropi-integration-key

[Probar conexión]  [Desconectar]
+ Reemplazar el token
```

- «Probar conexión»: `ActionForm action={testDropiAction}`, `SubmitButton variant="secondary"` con `PlugZap`, `pendingText="Probando…"`. Resultado correcto: «Conexión correcta: Dropi respondió.» Error: el mensaje de la lista cerrada de la arquitectura («Credencial rechazada (401/403)», «Dropi no respondió a tiempo», «Respuesta con formato inesperado», «Error del servicio de Dropi»).
- «Desconectar»: `ActionForm action={disconnectDropiAction} confirmLabel="Desconectar"`, `SubmitButton variant="secondary" destructive` con `Unplug`, `confirm="Se borrará el token cifrado. Para volver a traer candidatos de Dropi tendrás que pegarlo de nuevo."`
- «Reemplazar el token»: `Disclosure` cerrado con el formulario de A (botón «Guardar token nuevo», secundario).
- Si `status` es ERROR, sobre los botones: `Notice tone="red" title="La última prueba falló"` «{lastError}. Comprueba el token o cambia la cabecera.»

**C. Sin `settings:manage` (MEMBER, VIEWER):** solo la cabecera de estado y `text-[13px]/5 text-slate-500` «Solo un propietario o administrador puede conectar, probar o desconectar Dropi.»

**D. Cifrado sin configurar:** `Notice tone="red" title="Falta configurar la clave de cifrado del servidor"` «Un administrador del servidor debe definir `APP_ENCRYPTION_KEY`. Hasta entonces no se puede conectar Dropi.»; los controles de A se pintan con `disabled` (`TextField` y `SelectField` lo admiten) y el botón «Conectar» también.

**Pie de la tarjeta** (siempre, `mt-5 border-t border-slate-200/80 pt-4`, lista `flex flex-col gap-1.5 text-xs/5 text-slate-500`, iconos `h-3.5 w-3.5 text-slate-400`):
- `ShieldCheck` «Solo lectura: la app nunca crea pedidos, pagos ni cambios en Dropi.»
- `Lock` «El token se guarda cifrado. Si se pierde la clave de cifrado del servidor, tendrás que volver a conectar.»

### 7.3 Tarjeta «Análisis e importación» (un único formulario)

`Card title="Análisis e importación" icon={SlidersHorizontal}`, un `ActionForm action={updateScoutSettingsAction}` con dos `FormSection` (ver D-6).

**FormSection `id="supuestos"` «Supuestos de margen»**, `columns={1}`. Descripción: «Valores de tu operación, no datos de Dropi. Sin ellos, el margen es «desconocido» y no suma puntos.»

Encima de los campos, la fórmula en una caja `rounded-lg border border-slate-200/70 bg-slate-50 px-3 py-2 text-[13px]/5 text-slate-700`:

> Margen estimado = precio sugerido − costo − envío − (tasa de devolución × costo por devolución)

| Campo | Componente | Props | Etiqueta y ayuda |
|---|---|---|---|
| `shippingCost` | `TextField type="number"` | `min={0} step={1} inputMode="numeric"`, `defaultValue` = valor o vacío | «Envío por pedido (COP)» · «Supuesto. Déjalo vacío si no lo sabes: el margen será «desconocido».» |
| `returnRatePct` | `TextField type="number"` | `min={0} max={100} step={0.01} inputMode="decimal"` | «Tasa de devolución (%)» · «Supuesto. Porcentaje de pedidos contra entrega que se devuelven, de 0 a 100.» |
| `returnCost` | `TextField type="number"` | `min={0} step={1} inputMode="numeric"` | «Costo por devolución (COP)» · «Supuesto. Lo que te cuesta cada pedido devuelto.» |

Los tres hints empiezan por «Supuesto.» para que el rótulo se lea también con lector de pantalla; el `AssumptionTag` visual va en la descripción de la sección.

**FormSection `id="importacion-automatica"` «Importación automática»**, `columns={1}`. Descripción: «Solo con un único miembro en la organización. Todo queda en borrador.»

Contenido, en este orden:

1. **Aviso de estado** (siempre uno de los dos):
   - `memberCount > 1`: `Notice tone="yellow"` con el texto exacto de la especificación: «Tu organización tiene N miembros. La importación automática solo funciona con un único miembro y está en pausa; importa los candidatos a mano.»
   - `memberCount === 1`: `<p className="flex items-center gap-1.5 text-[13px]/5 text-slate-600"><UserRound …/>Eres el único miembro: la importación automática puede actuar.</p>`
2. `CheckboxField name="autoImportWinners"` · «Importar automáticamente los ganadores» · hint «Tras cada «Analizar con IA», los candidatos Ganador que cumplan las reglas se importan como producto en borrador.»
3. `CheckboxField name="autoLaunchFunnel"` · «Lanzar “Crear embudo con IA” tras importar» · hint «Todo queda en borrador: no se publica ni se envía nada. Usa ejecuciones de IA de tu presupuesto. Solo actúa si la importación automática está activada.»
4. Rejilla `grid grid-cols-1 gap-4 sm:grid-cols-2`:
   - `TextField type="number" name="minScoreForAutoImport"` `min={0} max={100} step={1}` · «Puntuación mínima» · «De 0 a 100. Por defecto, 70.»
   - `TextField type="number" name="maxAutoImportsPerRun"` `min={1} max={20} step={1}` · «Máximo por ejecución» · «De 1 a 20. Por defecto, 5.»
5. **«Nunca se importa automáticamente»**, caja `rounded-lg border border-slate-200/70 bg-slate-50 p-3`, título `text-[13px]/5 font-semibold text-slate-900` y lista con punto ámbar (patrón de listas de comprobación de `DESIGN.md`), `text-[13px]/5 text-slate-700`:
   - un candidato con margen desconocido o que no sea positivo;
   - un candidato con algún riesgo de severidad alta, o con riesgo de salud o INVIMA, de marca o réplica o de prohibido en anuncios, de cualquier severidad;
   - un candidato real analizado con la IA simulada;
   - un candidato que no se analizó en esa misma ejecución, o que ya está descartado o importado.

`FormActions hint="Los cambios quedan registrados en la auditoría."` con `SubmitButton` «Guardar ajustes» (primario si hay conexión; si no, secundario, porque «Conectar» ya es el primario de la página). Mensaje correcto: «Ajustes guardados.» Errores de campo: «La puntuación mínima debe estar entre 0 y 100.» y «El máximo por ejecución debe estar entre 1 y 20.» (CA-37), enfocados por `ActionForm`.

### 7.4 Ajustes en solo lectura (MEMBER, VIEWER; CA-52)

En lugar del formulario, la misma tarjeta con dos `DescriptionList columns={2}` y el aviso de miembros:

| Término | Valor |
|---|---|
| Envío por pedido | `formatMoney` + `AssumptionTag`, o `UnknownValue` |
| Tasa de devolución | «{x} %» + `AssumptionTag`, o `UnknownValue` |
| Costo por devolución | igual que el envío |
| Importar automáticamente los ganadores | `Badge dot tone="green"` «Activado» / `Badge dot tone="gray"` «Desactivado» |
| Lanzar «Crear embudo con IA» tras importar | igual |
| Puntuación mínima | número |
| Máximo por ejecución | número |

Pie: `text-[13px]/5 text-slate-500` «Solo un propietario o administrador puede cambiar estos ajustes.»

### 7.5 Tarjeta «Programar»

`Card title="Programar" icon={CalendarClock}` con `description="Trae candidatos de Dropi cada semana desde Tareas. La programación usa la fuente Dropi y los filtros por defecto."` y `LinkButton variant="secondary" href="/tareas"` «Ir a Tareas». Solo con `jobs:manage`; sin ese permiso, no se pinta.

---

## 8. `/productos/descubrir/[id]` (detalle)

### 8.1 Anatomía (1440 px)

```
‹ Descubrir
[img] Nombre del candidato
      [● Ganador] 72/100 · [Simulado] [IA simulada] · Sincronizado el —
                                     [✦ Volver a analizar] [✕ Descartar] [Importar como producto]

[Notice: importado / importado automáticamente / descartado]   (si aplica)

┌ Franja de cifras ─────────────────────────────────────────────────────────┐
│ Puntuación   │ Margen estimado  │ Costo proveedor │ Precio sugerido │ Stock │
│ 72 / 100     │ $ —  [Supuesto]  │ $ —             │ desconocido (?) │ —     │
│ Ganador      │ —% del precio    │ Dropi           │ Dropi           │ Dropi │
└───────────────────────────────────────────────────────────────────────────┘

┌ col-span-2 ───────────────────────────────┐  ┌ columna lateral ─────────────┐
│ Desglose de la puntuación                  │  │ Importar como producto (#)   │
│ Margen estimado (con supuestos)            │  │ Datos que faltan             │
│ Riesgos                                    │  │ Imágenes                     │
│ Resumen de la IA                           │  │ Datos del catálogo           │
│ Descripción                                │  │                              │
└────────────────────────────────────────────┘  └──────────────────────────────┘
```

Rejilla: `grid grid-cols-1 gap-6 xl:grid-cols-3`, con la columna principal `xl:col-span-2` y la lateral `flex flex-col gap-6`. En pantallas de menos de `xl`, el orden del DOM decide: principal → lateral. Para que «Importar» no quede al final en móvil, la cabecera lleva el botón con ancla `#importar` (§8.2).

### 8.2 Cabecera

- `back={{ href: "/productos/descubrir", label: "Descubrir" }}`.
- `media={<Thumbnail src={imageUrls[0] ?? null} alt="" size="lg" />}`.
- `meta`: `VerdictBadge` · puntuación `font-semibold tabular-nums` «72/100» (o «Sin analizar») · `CandidateOriginBadge` · `SimulatedBadge` (análisis) · estado si no es NEW ni ANALYZED (`Badge dot tone="gray"` «Descartado» / `Badge dot tone="green"` «Importado») · «Sincronizado el {formatDate}». Separador `·` en `text-slate-300` con `aria-hidden`.
- `actions` según el estado:

| Estado | Acciones |
|---|---|
| NEW | «Analizar con IA» (**primario**, `Sparkles`) · «Descartar» (secundario `destructive`, `X`) |
| ANALYZED | «Volver a analizar» (secundario) · «Descartar» (secundario `destructive`) · «Importar como producto» (**primario**, `LinkButton href="#importar"`, `PackagePlus`) |
| ANALYZED, DESCARTAR | igual, pero «Importar como producto» pasa a **secundario**: la recomendación es no importarlo, aunque la persona puede hacerlo |
| DISCARDED | ninguna |
| IMPORTED | «Ver producto» (**primario**, `LinkButton` → `/productos/{productId}`) |

- «Descartar»: `confirm="«{nombre}» dejará de aparecer en Por revisar. No se puede deshacer."`, `confirmLabel="Descartar"`.
- «Analizar con IA»: mensaje correcto «Análisis en cola. Actualiza en unos minutos para ver la puntuación.»; y la franja de §6.5 aparece también aquí, limitada a este candidato si el trabajo lo incluye.
- Sin permisos: se ocultan las acciones (CA-28).

### 8.3 Avisos de estado

| Condición | Notice |
|---|---|
| Importado a mano | `tone="green"` · título «Importado como producto» · «Se creó el producto en borrador el {formatDate}. [Ver producto]» |
| **Importado automáticamente** (`importInfo.auto`, D-10) | `tone="blue"` · título «Importado automáticamente» · «Lo importó la tarea de análisis en modo dueño único (regla sole-owner:v1), porque era Ganador con {score} puntos y el mínimo era {minScore}. Sigue en borrador: revísalo antes de crear la oferta. [Ver producto]». Si hay un flujo activo del producto (`findActiveSalesPageFlow`), se añade «Se lanzó «Crear embudo con IA»: [ver el flujo]». |
| Importado, producto borrado (`importedProductId` null y estado IMPORTED) | `tone="yellow"` · «Se importó, pero el producto ya no existe. Este candidato no se puede volver a importar.» |
| Descartado | `tone="blue"` · «Descartado el {formatDate}. No se volverá a analizar ni importar.» |
| Supuestos distintos de los del análisis | `tone="yellow"` · «Los supuestos cambiaron desde el análisis. La puntuación usa los del {formatDate(analyzedAt)}; el margen de abajo usa los vigentes. [Volver a analizar]» |

### 8.4 Franja de cifras

Mismo patrón que `KeyFigure` de la ficha de producto: `<section aria-label="Cifras del candidato" className="surface mb-6"><dl className="grid grid-cols-2 lg:grid-cols-[1.25fr_repeat(4,minmax(0,1fr))]">`.

| Cifra | Valor | Nota (`text-xs/5 text-slate-500`) |
|---|---|---|
| Puntuación (principal, `col-span-2 lg:col-span-1`) | «72 / 100» o `UnknownValue reason="Sin analizar"` | `VerdictBadge` |
| Margen estimado | importe o `UnknownValue` + `AssumptionTag` | «{x} % del precio» o «Faltan: envío y tasa de devolución» |
| Costo del proveedor | importe o `UnknownValue reason="Dropi no trae este dato"` | «Dropi» o «Catálogo simulado» |
| Precio sugerido | igual | igual |
| Stock | número o `UnknownValue`; 0 → `text-red-700` «0» + «Sin stock» | igual |

Margen negativo: `danger` (icono `CircleAlert` + `text-red-700`) y nota «(pérdida)».

### 8.5 Tarjeta «Desglose de la puntuación»

`Card title="Desglose de la puntuación" icon={ListChecks}` · `description="El código calcula el margen, el stock, la demanda, el total y la clasificación. La IA solo valora el encaje PAS, la demostración visual y los riesgos."`

Dos grupos con subtítulo `text-xs/5 font-medium text-slate-500 mb-2` y una lista `<ul className="divide-y divide-slate-200/80">`:

```
Calculado por el código
  Margen unitario   [Código]   22 / 30  ▰▰▰▰▰▱▱   Margen del —% con supuestos (umbral: 30–40 %).
  Stock             [Código]    6 / 10  ▰▰▰▱▱      — unidades.
  Demanda           [Código]   (?) desconocido · 0 / 10  ┄┄┄  Sin fuente de demanda en esta fase.

Valorado por la IA
  Encaje PAS        [IA]       — / 20  ▰▰▰▰▱       Problema: «—». Justificación de la IA.
  Demostración      [IA]       — / 15  ▰▰▰▱        Justificación de la IA.
  Riesgos           [IA + código] — / 15 ▰▰▱       15 − penalizaciones (ver Riesgos).

Total                          — / 100  → [● Ganador]
Regla: Ganador si suma 70 o más y el margen es positivo y conocido.
```

Fila (`li`): `grid grid-cols-1 gap-x-4 gap-y-1 py-3 sm:grid-cols-[10rem_auto_minmax(0,1fr)] sm:items-start`.
- Columna 1: nombre del criterio `text-sm/5 font-medium text-slate-900` + `SourceTag` debajo.
- Columna 2: `ScoreMeter`.
- Columna 3: justificación `text-[13px]/5 text-pretty text-slate-600`. Las de la IA van entre comillas tipográficas y llevan `<span className="sr-only">Texto de la IA: </span>`.

Fila de total: `border-t-2 border-slate-200 pt-3 mt-1`, «Total» `font-semibold`, cifra `text-xl/7 font-semibold tabular-nums`, `VerdictBadge` y la regla aplicada en `text-xs/5 text-slate-500`, elegida según el caso:

| Clasificación | Texto de la regla |
|---|---|
| Ganador | «Ganador: suma 70 o más y el margen es positivo y conocido.» |
| Prometedor con 70 o más | «Prometedor: suma 70 o más, pero el margen es desconocido.» |
| Prometedor | «Prometedor: suma entre 45 y 69.» |
| Descartar por margen | «Descartar: el margen estimado es negativo.» |
| Descartar por stock | «Descartar: no hay stock.» |
| Descartar por riesgo | «Descartar: tiene un riesgo alto de {prohibido en anuncios / marca o réplica}.» |
| Descartar por total | «Descartar: suma menos de 45.» |

**Estados:** sin analizar → `EmptyState bare icon={Sparkles}` «Sin analizar» · «Pulsa «Analizar con IA» para puntuar este candidato.» (con la acción si hay `ai:run`). Desglose ilegible (`safeParse` falla) → `Notice tone="yellow"` «No se pudo leer el desglose guardado: la puntuación es «desconocido». Vuelve a analizar.»

### 8.6 Tarjeta «Margen estimado (con supuestos)»

`Card title="Margen estimado" icon={Calculator}` · `description="Estimación con supuestos: no es un resultado."`

Tabla de liquidación (`<dl>` en filas `flex justify-between gap-4 py-2 text-sm/6`, importes `tabular-nums text-right`):

```
Precio sugerido                     Dropi        $ —
− Costo del proveedor               Dropi        $ —
− Envío                             [Supuesto]   $ —
− Devolución esperada               [Supuesto]   —% × $ — = $ —
─────────────────────────────────────────────────────
= Margen unitario estimado                       $ —   (—% del precio)
```

- Línea de total con `border-t border-slate-200 pt-2 font-semibold text-slate-900`.
- Cualquier término desconocido → `UnknownValue` en su fila y el total también `UnknownValue reason="Falta {lista}"`; con `settings:manage`, enlace «Indicar en ajustes» → `/productos/descubrir/ajustes#supuestos`.
- Negativo → total en `text-red-700` + `CircleAlert` + «(pérdida)».
- Pie con `Info` (`text-xs/5 text-slate-500`): «Simplificación de planificación. No incluye publicidad, comisiones de pasarela ni costos fijos.»

### 8.7 Tarjeta «Riesgos»

`Card title="Riesgos" icon={TriangleAlert}` · `description="Detectados por la IA en los datos del catálogo. Cada riesgo resta puntos según su severidad."`

Cada riesgo (`li`, `flex gap-3 py-3`, `divide-y`):
- Icono según severidad, con texto siempre presente: ALTA `CircleAlert text-red-600`, MEDIA `TriangleAlert text-amber-600`, BAJA `Info text-slate-400`.
- Título `text-sm/5 font-medium text-slate-900`: «Salud o INVIMA», «Frágil», «Tallas», «Marca o réplica», «Prohibido en anuncios», «Otro».
- `Badge`: «Severidad alta» (red), «Severidad media» (yellow), «Severidad baja» (gray), y `text-xs/5 text-slate-500 tabular-nums` «−10 puntos», «−6 puntos», «−3 puntos».
- Evidencia: `text-[13px]/5 text-slate-600`, entre comillas tipográficas, con `sr-only` «Evidencia citada por la IA: ».
- Si el riesgo excluye la importación automática (S-11), etiqueta `text-xs/5 text-slate-500` «Impide la importación automática».

**Estados:** ningún riesgo → `<p className="flex items-center gap-2 text-sm/5 text-slate-700"><CircleCheck className="h-4 w-4 text-emerald-600" …/>La IA no detectó riesgos en los datos disponibles.</p>` (nunca «sin riesgos»). Sin analizar → «Los riesgos aparecen tras analizar el candidato.» Ilegible → `UnknownValue` + «No se pudieron leer los riesgos guardados.»

### 8.8 Tarjeta «Resumen de la IA»

`Card title="Resumen de la IA" icon={Sparkles} actions={<SimulatedBadge simulated={…} />}`. Texto `text-sm/6 text-pretty text-slate-700 max-w-prose whitespace-pre-line`. Pie `text-xs/5 text-slate-500`: «Texto generado por IA. Revísalo: no incluye ventas, tendencias ni métricas verificadas.» Si el análisis fue simulado: «Análisis hecho con la IA simulada (heurística por palabras clave). No sirve como evidencia.»

### 8.9 Tarjeta «Importar como producto» (`id="importar"`)

`<section id="importar" className="scroll-mt-6">` con `Card title="Importar como producto" icon={PackagePlus}` · `description="Crea un producto en borrador con Dropi como proveedor. Podrás editarlo antes de usarlo."` Solo con `data:write` y estado NEW o ANALYZED. Componente cliente `import-form.tsx` con `ActionForm action={importCandidateAction.bind(null, id)}` y `confirmMessage`.

Contenido:

1. `DescriptionList columns={1}` con lo que se creará:
   - Nombre: «{nombre}» o «{nombre} (simulado)» si es TEST;
   - Tipo y estado: «Físico · Borrador»;
   - Proveedor: «Dropi» o «Catálogo simulado»;
   - Costo: importe o `UnknownValue`;
   - Precio de venta: el sugerido, o el campo del punto 2;
   - Envío: el supuesto + `AssumptionTag`, o «0 (sin indicar)»;
   - Imágenes: «{n} de {total}» (máximo 10).
2. Si el precio sugerido es desconocido: `TextField type="number" name="price" required min={1} step={1} inputMode="numeric"` · «Precio de venta (COP)» · «Dropi no trae precio sugerido para este producto. Indica el tuyo.»
3. Avisos en línea (`Notice`, `mt-4`):
   - envío sin supuesto (S-9), `tone="yellow"`: «Envío sin indicar: se guardará en 0. Revísalo en la ficha.»;
   - candidato TEST, `tone="yellow"`: «Es un candidato del catálogo simulado: el producto llevará « (simulado)» en el nombre.»;
   - clasificación DESCARTAR, `tone="yellow"`: «La clasificación es «Descartar». Puedes importarlo igualmente si lo has revisado.»
4. Opcional (solo si la importación automática está activa): línea `text-xs/5 text-slate-500` con la elegibilidad calculada por la función pura `autoImportEligibility`: «Importación automática: sí cumpliría las reglas.» o «Importación automática: no, {motivo}.» (motivos de `labels.ts`: «no es Ganador», «puntuación bajo el mínimo», «margen desconocido», «margen no positivo», «tiene un riesgo alto», «riesgos ilegibles», «análisis con IA simulada de un candidato real»).
5. `SubmitButton` **primario**, ancho completo en la tarjeta lateral (`className="w-full"`): «Importar como producto», `pendingText="Importando…"`.
   - `confirmMessage`: «Se creará «{nombre}» como producto en borrador. No se hace ningún pedido en Dropi.»; `confirmLabel="Importar"`.
   - Al terminar, la acción redirige a `/productos/{productId}`.
   - Errores: «Este candidato ya se importó.» (`FormMessage` rojo, con enlace al producto si existe); en `price`, el error de validación de la arquitectura.

Sin permisos: la tarjeta no se pinta.

### 8.10 Tarjeta «Datos que faltan»

`Card title="Datos que faltan" icon={CircleHelp}`. Lista de comprobación de `DESIGN.md`: punto ámbar + texto `slate-700` + enlace donde se corrige.

| Clave | Texto | Enlace |
|---|---|---|
| precio sugerido | «Precio sugerido: Dropi no lo trae.» | «Indícalo al importar» → `#importar` |
| costo | «Costo del proveedor: Dropi no lo trae.» | — |
| stock | «Stock: Dropi no lo trae.» | — |
| envío / tasa / costo por devolución | «Supuesto de {nombre}: sin indicar.» | «Indicar» → ajustes (con `settings:manage`) |
| demanda | «Señales de demanda: sin fuente en esta fase.» | — |
| otras (del agente) | texto tal cual de `missingData` | — |

Sin datos que falten: `CircleCheck` verde «No falta ningún dato para la puntuación.» Sin analizar: solo lo que el código ya detecta (precio, costo, stock, supuestos), y una línea «Tras el análisis, la IA puede añadir más.»

### 8.11 Tarjeta «Imágenes»

`Card title="Imágenes" icon={Images}` · rejilla `grid grid-cols-3 gap-2` (en `xl`, dentro de la columna lateral); la primera, `col-span-3`. Cada imagen: `Thumbnail size="fill"` dentro de `aspect-square overflow-hidden rounded-lg`, con `alt="{nombre}, imagen {i} de {n}"`. Sin imágenes: `ImagePlaceholder size="fill"` («Sin imagen») en `aspect-square`. Si hay más de 10: «Se importarán las 10 primeras.»

### 8.12 Tarjeta «Datos del catálogo»

`Card title="Datos del catálogo" icon={Database}` · `DescriptionList columns={1}`: Fuente («Dropi» o «Catálogo simulado (TEST)»), Id externo (`font-mono text-[13px]`), Categoría, Proveedor o bodega, Moneda («COP»), Sincronizado («{formatDateTime}»), Analizado («{formatDateTime}» o «Sin analizar»). Los nulos se muestran con `UnknownValue`, nunca con «—» si el dato debería existir.

`Descripción` (de Dropi) va en la columna principal, en una `Card title="Descripción del proveedor"` con `TextBlock`, y el texto «Sin descripción» si falta.

---

## 9. Responsive

| Ancho | `/productos/descubrir` | `/productos/descubrir/[id]` | `/productos/descubrir/ajustes` |
|---|---|---|---|
| **390 px** | Cabecera apilada; las dos acciones en una fila con `flex-wrap`; si no caben, «Analizar nuevos con IA» ocupa la fila (`max-sm:w-full`). `TabNav` con desplazamiento y `fade`. Barra de filtros en rejilla de 2 columnas; «Filtrar» a todo el ancho. Tabla: Selección, Candidato (con clasificación, margen e insignias debajo), Puntuación y Acciones de icono de 40 × 40 px. Sin desplazamiento horizontal. | Cabecera apilada; las acciones a todo el ancho (`max-sm:[&>*]:w-full`), la principal la última. Franja de cifras en 2 columnas, la puntuación en toda la fila. Desglose: cada criterio en una columna (nombre + etiqueta, medidor, justificación). Tarjetas en una columna: Desglose → Margen → Riesgos → Resumen → Descripción → Importar → Datos que faltan → Imágenes → Datos del catálogo. | Una columna; `FormSection` sin columna lateral (la añade solo con `@3xl`). Botones de conexión a todo el ancho; `FormActions` fija abajo con el botón a todo el ancho (`max-sm:[&>.btn]:flex-1`). |
| **768 px** | Cabecera en fila (`sm:flex-row`). Barra de filtros en fila flexible. Tabla: añade Clasificación, Margen y Acciones con texto; se ocultan Costo, Precio sugerido y Stock hasta `md` (en 768 px ya se ven, porque `md` = 768). | Franja de cifras en 2 columnas. Tarjetas en una columna. Desglose en rejilla de 3 columnas. | Igual que en 390 px, con `FormSection` aún sin columna lateral si el contenedor mide menos de `@3xl`. |
| **1440 px** | Todas las columnas visibles (Categoría y Sincronizado desde `lg`). Tabla a ancho completo del contenido. | Franja en 5 columnas; rejilla `xl:grid-cols-3` con la tarjeta «Importar» arriba en la lateral, visible sin desplazar. | `max-w-3xl`; `FormSection` con columna lateral de título (14 rem). |

---

## 10. Accesibilidad

- **Contraste AA:** textos de contenido en `slate-500` o más oscuro (≥ 4,5:1 sobre blanco y sobre `bg-app`); insignias con texto 700/800 sobre fondo 50; enlaces `brand-700`. `slate-400` y `slate-300` solo en iconos decorativos y separadores. Revisar en oscuro: los tonos ya se invierten con `light-dark()`.
- **No depender del color:** la clasificación lleva texto; la severidad lleva texto y puntos; el margen negativo lleva icono y «(pérdida)»; «desconocido» lleva icono y palabra; «Supuesto» es texto con borde discontinuo; la conexión lleva texto además del punto.
- **Foco visible:** los botones, enlaces y campos usan los estilos existentes (`focus:ring-4 ring-brand-500/15` en campos; `outline` del navegador en botones y enlaces; `.disclosure > summary` con `focus-visible:outline-brand-500`). Ningún `outline-none` sin sustituto. Tras enviar, `ActionForm` enfoca el primer campo con error.
- **Objetivos táctiles de 40 px en móvil:** `.btn-sm` ya mide 40 px por debajo de `sm`; las casillas usan `RowCheckbox`/`SelectAllCheckbox` (40 × 40 px en móvil); los botones de icono llevan `max-sm:w-10 max-sm:px-0`; los enlaces sueltos de las tarjetas, `inline-flex min-h-10 items-center sm:min-h-0`.
- **`aria-*` y semántica:**
  - `TabNav` con `aria-label="Estado de los candidatos"` y `aria-current="page"` (ya lo hace el componente).
  - Barra de filtros `role="search"`; cada control con etiqueta visible o `aria-label`.
  - `ResultCount` y la franja de trabajo en curso con `aria-live="polite"` / `role="status"`.
  - Botones de icono con texto `sr-only` («Descartar {nombre}», «Analizar {nombre}», «Importar {nombre}») y `title`.
  - `RowCheckbox` con `label="Seleccionar {nombre}"`.
  - Franja de cifras como `<section aria-label="Cifras del candidato">` con `<dl>`.
  - Desglose como `<ul aria-label="Criterios de la puntuación">`; los medidores, `aria-hidden`, con el valor en texto («22 de 30 puntos» en `sr-only`).
  - Token: `autoComplete="off"`, sin `defaultValue`; el chip «····1234» con `aria-label` legible (§4.7).
  - Confirmaciones con el `<dialog>` modal de `ActionForm` (foco atrapado por el navegador, `autoFocus` en confirmar, Escape cancela).
  - Imágenes: `alt=""` en miniaturas junto al nombre (decorativas); `alt` descriptivo en la galería del detalle.
- **Movimiento:** los giros (`animate-spin`) y esqueletos (`animate-pulse`) llevan `motion-reduce:animate-none`.
- **Idioma:** los textos de la IA se marcan como tales (`sr-only` «Texto de la IA: »).

---

## 11. Antes / después

### `/productos` (cabecera)

```
ANTES                                            DESPUÉS
Productos                 [Nuevo producto]       Productos        [◎ Descubrir] [Nuevo producto]
Catálogo con costes…                             Catálogo con costes…
```

### `/productos/descubrir` (no existe → nueva), 1440 px

```
‹ Productos
Descubrir productos                                       [⚙ Ajustes] [✦ Analizar nuevos con IA (—)]
[● Conectado · ····—]  Probado el —
Candidatos del catálogo de Dropi. No son productos hasta que los importas.

[!] Faltan supuestos de margen. Sin el envío, la tasa…  Indicarlos en ajustes

+ Traer candidatos del catálogo

 Por revisar (—)   Descartados (—)   Importados (—)
 ─────────────
[Clasificación ▾][Puntuación mín. ▾][Margen mín. COP][Categoría ▾][Origen ▾][Filtrar]
— candidatos                                                    [Analizar seleccionados]
┌──┬──────────────────────────────┬─────────┬───────┬────────┬────────────┬───────┬───────┬─────────────┬───────────┬──────────────┐
│☐ │ Candidato                    │Categoría│ Costo │ Precio │ Margen est.│ Stock │ Punt. │Clasificación│Sincroniz. │              │
├──┼──────────────────────────────┼─────────┼───────┼────────┼────────────┼───────┼───────┼─────────────┼───────────┼──────────────┤
│☐ │[img] Nombre                  │ —       │ $ —   │ $ —    │ $ —        │ —     │ —/100 │ ● Ganador   │ —         │[Importar] ✕ │
│  │      — · Dropi               │         │       │        │ —% precio  │       │       │             │           │              │
│☐ │[img] Nombre  [Simulado]      │ —       │ $ —   │(?) desc│(?) desconoc│(?) des│Sin    │ ● Sin       │ —         │[✦ Analizar]✕│
│  │      — · Catálogo simulado   │         │       │        │            │       │analizar│  analizar  │           │              │
└──┴──────────────────────────────┴─────────┴───────┴────────┴────────────┴───────┴───────┴─────────────┴───────────┴──────────────┘
```

### `/productos/descubrir`, 390 px

```
‹ Productos
Descubrir productos
[● Sin conectar]
Candidatos del catálogo de Dropi…
[⚙ Ajustes] [✦ Analizar nuevos (—)]
[!] Dropi no está conectado …  Ir a ajustes
+ Traer candidatos del catálogo
Por revisar (—) Descartados (—) Impo›
[Clasificación ▾] [Puntuación ▾]
[Margen mín.    ] [Categoría  ▾]
[Origen ▾      ]
[        Filtrar                ]
┌──┬──────────────────────┬──────┬──────┐
│☐ │[img] Nombre          │ —/100│ [✦]  │
│  │ — · Dropi            │      │ [✕]  │
│  │ [Simulado]           │      │      │
│  │ [● Prometedor]       │      │      │
│  │ Margen: (?) descon.  │      │      │
└──┴──────────────────────┴──────┴──────┘
```

### `/productos/descubrir/[id]`, 1440 px

```
‹ Descubrir
[img] Nombre del candidato
      [● Ganador] —/100 · [Simulado] · Sincronizado el —
                               [✦ Volver a analizar] [✕ Descartar] [▣ Importar como producto]

┌──────────────┬────────────────┬────────────────┬─────────────────┬──────────┐
│ Puntuación   │ Margen estimado│ Costo proveedor│ Precio sugerido │ Stock    │
│ — / 100      │ $ — [Supuesto] │ $ —            │ (?) desconocido │ —        │
│ ● Ganador    │ —% del precio  │ Dropi          │ Dropi no lo trae│ Dropi    │
└──────────────┴────────────────┴────────────────┴─────────────────┴──────────┘
┌ Desglose de la puntuación ───────────────────┐ ┌ Importar como producto ────┐
│ Calculado por el código                       │ │ Nombre      —              │
│  Margen   [Código] —/30 ▰▰▰▱  …              │ │ Tipo        Físico · Borr. │
│  Stock    [Código] —/10 ▰▰▱   …              │ │ Proveedor   Dropi          │
│  Demanda  [Código] (?) desconocido 0/10 ┄┄   │ │ Precio (COP) [________] *  │
│ Valorado por la IA                            │ │ [!] Envío sin indicar…     │
│  Encaje PAS [IA] —/20 ▰▰▰▱ «…»               │ │ [ Importar como producto ] │
│  Demostración [IA] —/15 ▰▰▱ «…»              │ └────────────────────────────┘
│  Riesgos [IA + código] —/15 ▰▱               │ ┌ Datos que faltan ──────────┐
│ Total —/100 → ● Ganador                       │ │ • Precio sugerido: Dropi…  │
│ Ganador: suma 70 o más y el margen es…        │ │ • Señales de demanda: sin… │
└───────────────────────────────────────────────┘ └────────────────────────────┘
┌ Margen estimado ──────────────────────────────┐ ┌ Imágenes ──────────────────┐
│ Precio sugerido            Dropi        $ —   │ │ [         img         ]    │
│ − Costo del proveedor      Dropi        $ —   │ │ [img] [img] [img]          │
│ − Envío                    [Supuesto]   $ —   │ └────────────────────────────┘
│ − Devolución esperada      [Supuesto]   $ —   │ ┌ Datos del catálogo ────────┐
│ = Margen unitario estimado              $ —   │ │ Fuente  Dropi · Id —       │
└───────────────────────────────────────────────┘ └────────────────────────────┘
┌ Riesgos ──────────────────────────────────────┐
│ (!) Salud o INVIMA [Severidad alta] −10 puntos│
│     «…»  Impide la importación automática     │
└───────────────────────────────────────────────┘
```

### `/productos/descubrir/ajustes`, 1440 px

```
‹ Descubrir
Ajustes de Descubrir
Conexión con Dropi, supuestos de margen e importación automática.

┌ Conexión con Dropi ─────────────────────────────────────────┐
│ Solo lectura del catálogo con el token de integración…      │
│ [● Conectado · ····—]  Probado el —                         │
│ Cabecera: dropi-integration-key                             │
│ [Probar conexión]  [Desconectar]                           │
│ + Reemplazar el token                                       │
│ ─────────────────────────────────────────────────────────── │
│ * Solo lectura: la app nunca crea pedidos, pagos ni cambios │
│ * El token se guarda cifrado. Si se pierde la clave…        │
└─────────────────────────────────────────────────────────────┘
┌ Análisis e importación ─────────────────────────────────────┐
│ Supuestos de margen      │ Margen estimado = precio − …     │
│ Valores de tu operación… │ Envío por pedido (COP) [______]  │
│ [Supuesto]               │ Tasa de devolución (%) [______]  │
│                          │ Costo por devolución   [______]  │
│ ─────────────────────────┼───────────────────────────────── │
│ Importación automática   │ [!] Tu organización tiene N      │
│ Solo con un único        │     miembros… está en pausa…     │
│ miembro. Todo queda en   │ (o) Importar automáticamente…    │
│ borrador.                │ (o) Lanzar “Crear embudo con IA”…│
│                          │ Puntuación mínima [70] Máx. [5]  │
│                          │ Nunca se importa automáticamente:│
│                          │ • margen desconocido o no posit. │
│                          │ • riesgo alto o de salud/INVIMA… │
│                          │ • real analizado con IA simulada │
│ Los cambios quedan registrados…           [Guardar ajustes] │
└─────────────────────────────────────────────────────────────┘
┌ Programar ──────────────────────────────── [Ir a Tareas] ───┐
└─────────────────────────────────────────────────────────────┘
```

(En los esquemas, «—» sustituye a cualquier cifra: no se inventan valores de ejemplo).

---

## 12. Dependencias y peticiones a Arquitectura

1. **D-10:** `getCandidate` debe devolver `importInfo: { at, auto, rule?, minScore?, score? } | null` para el aviso «Importado automáticamente».
2. **D-6:** un único `updateScoutSettingsAction` para los 7 campos (como ya está), y **un solo formulario** en la interfaz. Si se separan, el servicio debe distinguir «campo ausente» de «campo vacío».
3. Archivo nuevo de presentación `src/app/(app)/productos/descubrir/parts.tsx` (§4), sin cambios en `ui.tsx` ni `form.tsx`.
4. La lista usa `listJobs` (existente) para la franja de trabajo en curso y el resultado de la última importación automática (§6.5); el «en las últimas 24 h» se calcula en el servicio, no durante el renderizado (regla `react-hooks/purity`).
5. Descarte por fila dentro de la tabla con casillas: o el atributo `form=` en el botón, o `intent="descartar:{id}"` en la acción de lote (§6.6).
6. Opcional: la línea de elegibilidad de la importación automática en el detalle (§8.9, punto 4) llama a la función pura `autoImportEligibility`.
7. Mejora futura de `form.tsx` (fuera de esta fase): `revealLabel` para el ojo de los campos de contraseña (D-7) y `disabled` en `CheckboxField` y en las opciones de `RadioCardsField`.
8. Restaurar `.local/capturas/capturar.mjs` y revisar las tres pantallas a 390, 768 y 1440 px, en claro y en oscuro.
