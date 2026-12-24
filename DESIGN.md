# Diseño de AI Revenue OS

Guía corta del sistema visual de la aplicación interna (`src/app/(app)/**`). Las páginas públicas de venta (`/p/…`) tienen sus propios temas en `src/server/modules/sales-pages/design.ts` y no siguen esta guía.

## Idea central: la ruta a la venta

La app acompaña a una persona desde el producto hasta la primera venta real. Ese recorrido es el motivo visual propio:

- **Logotipo de barras ascendentes** (`src/components/shell/brand-mark.tsx`): cuadro grafito con tres peldaños; el último, en rubí, es la venta. La pantalla de acceso repite los peldaños en grande sobre grafito.
- **«Ruta a tu primera venta»** en el menú lateral: los pasos hechos van en índigo y el siguiente en rubí.
- **`RouteSteps`** (`src/components/ui.tsx`) repite el mismo código en las fichas con un proceso:
  - el embudo («Ruta del embudo»);
  - la campaña («Ruta de la campaña»);
  - el flujo de página con IA.
- Los pasos hechos llevan un círculo índigo relleno con un ✓, y el siguiente un anillo rubí. Los pendientes llevan un anillo índigo claro.
- La ruta va en vertical en móvil y en fila desde `sm`.

Regla: el rubí (`acento`) solo marca **«lo siguiente que tienes que hacer»** o la venta. No lo uses como decoración ni para errores; los errores van en rojo.

## Color

Paleta propia, sin degradados: gris frío neutro, carbón y azul cobalto. El color se reserva para acciones y estados; la decoración es neutra.

| Token | Uso |
|---|---|
| `bg-app` `#fafafa` (oscuro `#09090b`) | Fondo de la app y de la barra lateral (gris frío neutro; carbón casi negro en oscuro) |
| `bg-white` `#ffffff` (oscuro `#121214`) | Superficie de tarjetas y contenido |
| `slate-*` (gris frío neutro, escala zinc, solo dentro de `.app-theme`) | Texto (900 títulos, 700 cuerpo, 500 secundario), bordes y casillas de icono (`bg-slate-100 text-slate-600`) |
| `brand-600` `#2159d4` (azul cobalto) | Acción principal, pasos hechos, enlaces (`brand-700`), icono del elemento activo del menú |
| `acento-500` `#d23c52` | Paso siguiente de una ruta |
| verde / ámbar / rojo | Solo estados: hecho, pendiente o aviso, error o destructivo |

- Nada de degradados ni casillas de icono teñidas de azul: los iconos decorativos van en gris.
- Las cifras a 0 se muestran en `slate-300`, para que destaque lo que sí tiene valor.
- Los datos REAL, TEST y DEMO se distinguen con insignias y nunca se mezclan en una misma cifra.

## Modo oscuro

- Botón luna/sol en la barra superior (`src/components/shell/theme-toggle.tsx`). La elección se guarda en la cookie `aros-theme` y los layouts la pintan como `data-theme` en `.app-theme`; sin elección, se sigue al sistema.
- Cada token tiene su versión clara y oscura con `light-dark()` y se declara **en `.app-theme`**, no en `@theme`: Tailwind compila `light-dark()` con un polyfill que resuelve la variable en el elemento donde se declara. `@theme` solo guarda los valores claros, que usan también las páginas públicas.
- En oscuro, `white` es la superficie de las tarjetas, así `bg-white` sirve en ambos temas. Para texto blanco sobre un color usa `text-on-accent`, y para el grafito fijo (logotipo, panel de acceso), `bg-ink`.
- Los colores de estado (verde, ámbar, rojo, azul, violeta…) invierten su escala en oscuro: fondos profundos y textos claros.
- Lo que debe verse siempre en claro (la vista previa de una página de venta) va dentro de `.theme-light`.
- Para capas de fondo de diálogos usa `bg-black/50`, no un `slate` oscuro, porque `slate` se invierte.

## Tipografía

- Interfaz en Figtree (`--font-figtree`, servida desde `src/app/_fonts`), una sola familia.
- Títulos de página: `text-[1.625rem]/8 font-semibold tracking-[-0.025em]` (28 px desde `sm`). Nada de pesos ligeros en títulos ni cifras.
- Cuerpo a 14 px (`text-sm/6`); títulos de tarjeta `text-[15px]/6 font-semibold`.
- Etiquetas de datos: `text-xs/5` o `text-[13px]/5 text-slate-500`, siempre en minúscula de frase: **nunca** versalitas con espaciado (`uppercase tracking-…`).
- Cifras con `tabular-nums` y `font-semibold`.
- Textos largos con `text-pretty` y `max-w-prose`.

## Superficies y forma

- `.surface`: tarjeta blanca sobre el papel, con borde fino. La elevación la da el borde; la sombra solo aparece al pasar el ratón en tarjetas que son enlaces (`hover:shadow-card-hover`).
- `Card` lleva un icono opcional pequeño y gris junto al título, la descripción en la cabecera (sin línea divisoria) y el cuerpo con `p-5`.
- `PageHeader` no lleva icono: el título habla solo. Solo admite una imagen real (`media`), como la foto de un producto.
- `EmptyState`: borde discontinuo, icono gris en un círculo y una acción clara.
- Barra lateral sobre el papel; el elemento activo es una «pestaña» blanca con borde fino y el icono en índigo.
- Radios: los controles usan `rounded-md`; los bloques internos, `rounded-lg` o `rounded-xl`; las tarjetas, `rounded-card`.

## Botones

Todos los botones tienen esquinas suaves, no redondas: `rounded-lg` (8 px) en `.btn` y `rounded-md` (6 px) en `.btn-sm` y en los selectores segmentados. Miden 40 px, la misma altura que los campos. No uses `rounded-full` en botones: queda para insignias, puntos y avatares.

- `btn-primary`: una sola acción principal por pantalla. El botón global «Crear» de la barra superior es secundario para no competir con la acción de la página.
- `btn-secondary`: el resto de acciones.
- **Eliminar**: usa `variant="secondary" destructive`, que da texto rojo sobre un botón secundario. La confirmación mantiene el tono de peligro. `btn-danger` (fondo rojo) queda para la confirmación final.
- `btn-ghost`: acciones de poco peso, como «Archivar» una variante.

## Revelación progresiva

Los formularios secundarios o de uso ocasional van plegados con `.disclosure` (`<details>` nativo) o con `Disclosure`:

- editar los datos de una ficha;
- el diseño de una página;
- crear una versión nueva de una oferta o de unas instrucciones.

El plegable cerrado tiene borde discontinuo gris y el «+» en índigo; al abrirse pasa a borde sólido sobre blanco. Se abre por defecto solo si aún no hay nada creado.

En el editor de páginas, el contenido (las secciones) va antes que los ajustes (datos y diseño).

## Listas de comprobación

- Los problemas pendientes llevan un punto ámbar y el texto en `slate-700`, no una lista en color de aviso.
- Cuando todo está bien, se muestra un `CircleCheck` verde.
- Cada problema enlaza al lugar donde se corrige.

## Qué se tomó de las referencias y qué es propio

Se tomaron como referencia productos de pagos y SaaS bien resueltos, adaptados en lugar de copiados:

- **Adaptado:** botones de esquinas suaves, tarjetas aireadas sin separadores y densidad de herramienta de trabajo.
- **Abandonado (noviembre de 2026):** los valores copiados de Stripe (índigo eléctrico `#533afd`, fondo azulado `#f6f9fc`, malla de degradados) y los títulos en peso ligero, que hacían la app genérica. Ver `docs/AUDITORIA_DISENO.md`.
- **Propio:** la ruta a la venta (logotipo, menú y `RouteSteps`), el rubí como «siguiente paso», las insignias REAL/TEST/DEMO e «IA simulada», y los textos que nunca inventan datos (si falta un dato, se muestra «desconocido» o «sin datos»).

## Listas y tablas

- El nombre de cada fila es un `TableLink`; la línea secundaria va debajo en `text-xs/5 text-slate-500`.
- Las columnas secundarias usan `hideBelow` (`sm`, `md`, `lg`). Lo esencial que se oculta en móvil (estado, fecha) se repite bajo el nombre con `sm:hidden`.
- Las cifras van con `tabular-nums` y, si son importes, alineadas a la derecha.
- Bajo los filtros, `ResultCount` indica cuántos hay y si se alcanzó el límite. Si los filtros no dan resultados, el estado vacío ofrece «Limpiar filtros».
- Los filtros por estado usan `TabNav`; un conmutador binario («Todas / Solo mías») usa `SegmentedNav`.
- Datos técnicos (JSON de auditoría) van plegados en «Ver detalle», nunca en bruto en la celda.
- Las pestañas de una misma sección (Administración) repiten el icono de la sección para que el título no salte.

## Comprobaciones visuales

- Capturas: `node .local/capturas/recorrido.mjs <carpeta> [--movil]`, o `capturar.mjs` para rutas sueltas.
- Revisa cada cambio en escritorio (1440 px) y en móvil (390 px), sin desplazamiento horizontal.
