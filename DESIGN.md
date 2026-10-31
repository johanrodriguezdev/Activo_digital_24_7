# Diseño de AI Revenue OS

Guía corta del sistema visual de la aplicación interna (`src/app/(app)/**`). Las páginas públicas de venta (`/p/…`) tienen sus propios temas en `src/server/modules/sales-pages/design.ts` y no siguen esta guía.

## Idea central: la ruta a la venta

La app acompaña a una persona desde el producto hasta la primera venta real. Ese recorrido es el motivo visual propio:

- **Logotipo de barras ascendentes** (`src/components/shell/brand-mark.tsx`): cada barra es un paso; la última, en rubí, es la venta.
- **«Ruta a tu primera venta»** en el menú lateral: los pasos hechos van en índigo y el siguiente en rubí.
- **`RouteSteps`** (`src/components/ui.tsx`) repite el mismo código en las fichas con un proceso:
  - el embudo («Ruta del embudo»);
  - la campaña («Ruta de la campaña»);
  - el flujo de página con IA.
- Los pasos hechos llevan un círculo índigo relleno con un ✓, y el siguiente un anillo rubí. Los pendientes llevan un anillo índigo claro.
- La ruta va en vertical en móvil y en fila desde `sm`.

Regla: el rubí (`acento`) solo marca **«lo siguiente que tienes que hacer»** o la venta. No lo uses como decoración ni para errores; los errores van en rojo.

## Color

| Token | Uso |
|---|---|
| `brand-600` `#533afd` | Acción principal, pasos hechos, enlaces (`brand-700`) |
| `brand-50/100/200` | Fondos de icono, plegables, anillos suaves |
| `acento-500` `#ea2261` | Paso actual de una ruta y la última barra del logotipo |
| `slate-*` | Texto (900 títulos, 700 cuerpo, 500 secundario) y bordes |
| verde / ámbar / rojo | Solo estados: hecho, pendiente o aviso, error o destructivo |

Los datos REAL, TEST y DEMO se distinguen con insignias y nunca se mezclan en una misma cifra.

## Tipografía

- Interfaz en Inter (`--font-ui`), con un peso ligero en los títulos de página y el cuerpo a 14 px (`text-sm/6`).
- Títulos de tarjeta: `text-[15px]/6 font-medium`.
- Etiquetas de datos: `text-xs/5 text-slate-500`.
- Cifras con `tabular-nums`.
- Textos largos con `text-pretty` y `max-w-prose`.

## Superficies y forma

- `.surface`: tarjeta blanca con borde fino y sombra casi plana. Todas las tarjetas, cifras y tablas la usan.
- `Card` lleva un icono opcional en una casilla `brand-50`, el título y la descripción en la cabecera (sin línea divisoria) y el cuerpo con `p-5`.
- Las fichas y altas heredan en `PageHeader` el icono de su sección del menú a partir del enlace «volver». No repitas el icono a mano.
- Radios: los controles usan `rounded-md`; los bloques internos, `rounded-lg` o `rounded-xl`; las tarjetas, `rounded-card`.

## Botones

Todos los botones tienen esquinas suaves, no redondas: `rounded-lg` (8 px) en `.btn` y `rounded-md` (6 px) en `.btn-sm` y en los selectores segmentados. Miden 40 px, la misma altura que los campos. No uses `rounded-full` en botones: queda para insignias, puntos y avatares.

- `btn-primary`: una sola acción principal por zona.
- `btn-secondary`: el resto de acciones.
- **Eliminar**: usa `variant="secondary" destructive`, que da texto rojo sobre un botón secundario. La confirmación mantiene el tono de peligro. `btn-danger` (fondo rojo) queda para la confirmación final.
- `btn-ghost`: acciones de poco peso, como «Archivar» una variante.

## Revelación progresiva

Los formularios secundarios o de uso ocasional van plegados con `.disclosure` (`<details>` nativo) o con `Disclosure`:

- editar los datos de una ficha;
- el diseño de una página;
- crear una versión nueva de una oferta o de unas instrucciones.

El plegable cerrado tiene borde discontinuo índigo; al abrirse pasa a borde sólido gris. Se abre por defecto solo si aún no hay nada creado.

En el editor de páginas, el contenido (las secciones) va antes que los ajustes (datos y diseño).

## Listas de comprobación

- Los problemas pendientes llevan un punto ámbar y el texto en `slate-700`, no una lista en color de aviso.
- Cuando todo está bien, se muestra un `CircleCheck` verde.
- Cada problema enlaza al lugar donde se corrige.

## Qué se tomó de las referencias y qué es propio

Se tomaron como referencia productos de pagos y SaaS bien resueltos, adaptados en lugar de copiados:

- **Adaptado:** jerarquía tipográfica fina, sombras suaves con tinte índigo, botones de esquinas suaves, tarjetas aireadas sin separadores y cifras grandes.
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
