# Especificación: mejora del diseño visual (iteración 1, sistema visual compartido)

Fecha: 2026-10-24 · Carpeta: `docs/specs/2026-10-24-diseno-visual/`

## Requerimiento original

> «Bueno sigue mejorando las opciones la interfaz falta mejorar mucho el diseño visualmente»

## Interpretación

El usuario, que es dueño y operador de la cuenta, siente que las pantallas internas de AI Revenue OS (listados, formularios, tarjetas, fichas de detalle y paneles) aún no parecen las de un producto SaaS profesional. El menú lateral se rediseñó hace poco y le gusta, así que no es el foco.

El requerimiento abarca toda la app (más de 45 páginas). Esta iteración se centra en el **sistema visual compartido**: `src/components/ui.tsx`, `src/components/form.tsx` y `src/app/globals.css`. Con eso la mejora llega a todas las pantallas a la vez. Además, se corrigen las pantallas que peor salen en las capturas.

- **Supuesto 1:** «mejorar las opciones» se entiende como mejorar la presentación de los controles (filtros, selectores, botones y acciones), no como añadir funciones nuevas.
- **Supuesto 2:** no hay un manual de marca. Se mantienen el color de marca actual (índigo `brand-*`) y la paleta `slate`. El objetivo es dar consistencia, jerarquía y acabado, no cambiar la identidad.
- **Supuesto 3:** la fuente del sistema (Segoe UI en Windows) hace que la app se vea genérica. Se adopta una fuente de interfaz alojada por la propia app: Inter o equivalente. Ver CA-1.

## Estado actual

Las capturas de escritorio (1440 px) y móvil (390 px) están en `capturas-antes/`. Se tomaron con la cuenta demo: `/dashboard`, `/productos`, `/productos/nuevo`, `/productos/cmvg3dnuu009jlwhx73z2sgq7`, `/embudos`, `/prospectos`, `/pedidos`, `/analitica` y `/admin`.

Nota: `/rentabilidad` y `/configuracion` no existen. Las pantallas equivalentes son `/analitica` («Rentabilidad» en el menú) y `/admin` («Administración»).

### Base compartida

- `src/app/globals.css`:
  - Fondo `#f8fafc`.
  - Fuente del sistema (`--font-sans: ui-sans-serif, system-ui…`).
  - Clases `.field-control`, `.filter-bar`, `.btn-*` y `.disclosure`.
  - No hay tokens de sombra, radio ni superficie: cada componente y cada página escribe sus propias clases (`rounded-xl border border-slate-200 bg-white shadow-xs`), repetidas en al menos 11 páginas.
- `src/components/ui.tsx` contiene `PageHeader`, `Card`, `Badge`, `Notice`, `EmptyState`, `Table/Th/Td`, `Stat`, `DescriptionList` y `ResultCount`. Uso en `src/app`: `Card` ×113, `PageHeader` ×52, `Badge` ×49, `Notice` ×47, `EmptyState` ×30, `Table` ×27, `Stat` ×26, `DescriptionList` ×12.
- `src/components/form.tsx` contiene `ActionForm`, los campos, `FormSection` (×39) y `FormActions` (×16, una barra fija al pie).

### Problemas observados en las capturas

1. **Tipografía y jerarquía planas.** La fuente es la del sistema. Títulos de página, títulos de tarjeta y etiquetas tienen poco contraste de tamaño y peso entre sí. Ejemplos: «Organización y límites» frente a «Organización» dentro de la misma tarjeta (`escritorio_admin.png`), o «Editar producto» frente a «Datos básicos» (`escritorio_productos_cmvg….png`).
2. **`Stat` (cifras).** La etiqueta en MAYÚSCULAS se parte en 2 o 3 líneas cuando la tarjeta es estrecha: «LLAMADAS SIN COSTE CONOCIDO», «GASTO DEL MES» (`escritorio_admin.png`). No lleva icono ni acento. La cifra es pequeña (`text-xl`) para ser el dato principal.
3. **`Table` en móvil.** Todas las columnas se mantienen. El nombre se parte palabra a palabra y las columnas de la derecha quedan cortadas, sin indicar que la tabla se desplaza: «MARGEN UNITARIO» en `movil_productos.png`, «ACTUALIZADO» en `movil_embudos.png`. En escritorio, el nombre de la primera columna sale en azul de marca, igual que un enlace secundario, y compite con el resto.
4. **`.filter-bar` en móvil.** Los selectores se apilan con anchuras desiguales y el botón «Filtrar» queda suelto (`movil_productos.png`, `movil_prospectos.png`). En escritorio, los campos de fecha con etiqueta («Desde» y «Hasta» en `escritorio_pedidos.png`) rompen la alineación con los que no la tienen.
5. **`PageHeader`.** En la ficha de producto, el estado se mete dentro de la descripción: «Digital · [Borrador]» en tamaño pequeño (`escritorio_productos_cmvg….png`). No hay un sitio para los metadatos. El icono desaparece en móvil y el título pierde ancla visual.
6. **`Notice`.** Es una caja plana sin icono y cuesta distinguir un aviso informativo de una advertencia: el aviso azul de `/analitica` y `/dashboard` frente al amarillo de la ficha de producto.
7. **`Card`.** Solo admite título y acciones, sin descripción ni icono. En rejillas de dos columnas se estira hasta la altura de la vecina y deja un gran bloque blanco vacío: «Proveedor de IA y consumo del mes» en `escritorio_admin.png`.
8. **Subnavegación de `/admin`** (`src/app/(app)/admin/layout.tsx`):
   - Las pestañas aparecen encima del título de la página.
   - No marcan cuál está activa (todas en gris).
   - En móvil saltan a dos líneas (`movil_admin.png`).
9. **Ficha de producto** (`src/app/(app)/productos/[id]/page.tsx`):
   - La tarjeta «Embudos de este producto» ocupa todo el ancho con una sola línea de texto y empuja las cifras hacia abajo.
   - El formulario de edición, muy largo, convive con una columna lateral casi vacía.
10. **`/embudos`:** el enlace «Ver archivados» flota suelto entre la cabecera y la tabla (`src/app/(app)/embudos/page.tsx`, línea 28).
11. **Controles de formulario de alturas distintas.** En la misma fila, un `select` y un botón tienen alturas distintas: «COP» + «Analizar el periodo» en `escritorio_analitica.png` y «Borrador» + «Aplicar» en la ficha de producto.

### Lo que ya funciona bien y se conserva

- El menú lateral (`src/components/shell/sidebar.tsx`, `nav.ts`).
- La cabecera de bienvenida y las tarjetas de atención del panel.
- `EmptyState`.
- `RadioCardsField`.
- El diálogo de confirmación de `ActionForm`.
- La barra fija `FormActions`.

## Alcance

### A. Base visual (`src/app/globals.css` y `src/app/(app)/layout.tsx` o `src/app/layout.tsx`)

1. **Fuente de interfaz alojada por la app.** Inter (o una sans-serif equivalente) servida desde el propio dominio, con `next/font` o con un paquete local. No se pide nada a servidores de fuentes de terceros en tiempo de ejecución. Las cifras de tablas y estadísticas usan números tabulares. Las páginas públicas de venta (`/p/[orgSlug]/[pageSlug]`) siguen usando su propia fuente de diseño (`FONTS` en `sales-pages/design`).
2. **Tokens de diseño en `@theme`.** Se definen tokens para radio de tarjeta, sombra de tarjeta (reposo y al pasar el ratón), borde de superficie y fondo de la app. Los componentes del alcance B los usan en lugar de clases sueltas.
3. **Altura uniforme de controles.** `.field-control` (input y select) y `.btn` miden lo mismo en tamaño normal (2.5 rem). Los textareas no tienen altura fija. Se añade una variante de botón pequeño (`size="sm"`) para acciones de tabla.
4. **`.filter-bar` adaptable:**
   - Por debajo de 640 px: el buscador ocupa toda la fila, los selectores se reparten en una rejilla de 2 columnas de igual anchura y el botón «Filtrar» ocupa toda la fila.
   - En escritorio, los controles sin etiqueta quedan alineados por abajo con los que la tienen (`.filter-label`).

### B. Componentes compartidos (`src/components/ui.tsx`)

5. **`PageHeader`:**
   - Nueva prop opcional `meta` (insignias o datos breves) que se muestra en una línea propia bajo el título, separada de la descripción.
   - Título de mayor jerarquía (≥ 1.5 rem, peso semibold, `tracking-tight`).
   - El icono de sección también se ve en móvil, en tamaño reducido.
   - La API actual sigue siendo compatible: las 52 llamadas existentes funcionan sin cambios.
6. **`Card`:**
   - Nuevas props opcionales `description` (texto bajo el título) e `icon` (icono lucide en la cabecera).
   - Cabecera con título de mayor jerarquía que los subtítulos internos de `FormSection`.
   - La tarjeta no se estira para igualar la altura de su vecina en la rejilla (alineación al inicio), salvo que la página lo pida con `className`.
   - Usa los tokens del punto 2.
7. **`Stat`:**
   - Etiqueta en mayúscula inicial, sin MAYÚSCULAS completas, que no se parte a mitad de palabra.
   - Cifra a `text-2xl` o más con números tabulares.
   - Nueva prop opcional `icon`.
   - Los tonos `warning` y `danger` se marcan con un acento visible (borde o franja de color e icono), además del borde.
   - Las tarjetas de una misma fila tienen la misma altura.
8. **`Table`, `Th` y `Td`:**
   - Nueva prop opcional en `Th` y `Td` para ocultar columnas secundarias por debajo de un punto de ruptura (p. ej. `hideBelow="sm" | "md"`).
   - Cuando la tabla se desborda en horizontal, se indica visualmente que se puede desplazar (sombra o degradado en el borde).
   - El enlace principal de la primera columna se muestra en el color de texto principal (`slate-900`, peso medio) y pasa al color de marca al pasar el ratón.
   - El encabezado se mantiene compacto y de menor contraste que el contenido.
9. **`Badge`:** nueva prop opcional `dot` que antepone un punto del color del tono. Sirve para los estados (Borrador, Activo, Publicado…). El aspecto actual sin `dot` no cambia.
10. **`Notice`:**
    - Cada tono lleva su icono lucide (informativo, advertencia, error, éxito), alineado con el título o con la primera línea.
    - Radio y borde coherentes con `Card`.
    - Se mantienen los `role` actuales (`alert` para rojo y `status` para el resto).
11. **`DescriptionList`:** términos en mayúscula inicial (sin MAYÚSCULAS completas) con color de menor contraste, coherentes con `Stat`.

### C. Formularios (`src/components/form.tsx`)

12. **`FormSection`:** el título de la sección tiene una jerarquía clara frente a las etiquetas de los campos y por debajo del título de la `Card` que la contiene. La separación entre secciones (borde y espacio) es uniforme.
13. **`FieldShell`:** etiquetas, ayudas y errores mantienen su orden y sus `id` de accesibilidad (`aria-describedby`). Solo cambia el estilo: espaciado y color coherentes con los tokens.

### D. Pantallas con más necesidad (según las capturas)

14. **Ficha de producto** (`src/app/(app)/productos/[id]/page.tsx`):
    - Tipo y estado pasan a `meta` del `PageHeader`, con `Badge dot`.
    - Las cuatro `Stat` quedan justo bajo la cabecera.
    - «Embudos de este producto» pasa a la columna lateral, encima de «Estado», en formato de lista compacta.
    - El selector y el botón «Aplicar» de «Estado» quedan alineados a la misma altura.
15. **Listado de productos** (`src/app/(app)/productos/page.tsx`): en 390 px no hay columnas cortadas. Las columnas secundarias se ocultan en móvil con la prop del punto 8 y el nombre no se parte palabra a palabra.
16. **Listado de embudos** (`src/app/(app)/embudos/page.tsx`):
    - Igual que el punto 15 en móvil.
    - «Ver archivados» / «Ver embudos activos» pasa a ser un control integrado: una acción secundaria en la cabecera o un selector de vista junto al recuento, no un enlace suelto.
17. **Administración** (`src/app/(app)/admin/layout.tsx` y `page.tsx`):
    - Las pestañas se presentan como pestañas, con la activa marcada visualmente y con `aria-current="page"`.
    - En móvil se desplazan en horizontal en una sola línea, sin saltar a dos.
    - La tarjeta «Proveedor de IA y consumo del mes» no se estira en altura.
    - Las `Stat` de consumo no parten sus etiquetas en tres líneas.

## Fuera de alcance

- El menú lateral (`src/components/shell/sidebar.tsx`, `nav.ts`): no se modifica. Solo hereda la fuente nueva.
- Las páginas públicas de venta y su editor de diseño (`sales-page-view.tsx`, `/p/...`).
- El modo oscuro.
- Cambios de lógica, servicios, permisos, datos, validaciones o textos de negocio.
- Gráficos nuevos en `/analitica` o en el panel.
- Rediseñar el panel (`/dashboard`): ya está bien valorado. Solo hereda los cambios de los componentes.

### Siguientes iteraciones

- **Iteración 2.** Listados con contadores por etapa y vistas tipo tablero:
  - `/prospectos`: el contador de 7 etapas deja «Perdido» huérfano en móvil; se valora una tira desplazable o un tablero kanban.
  - `/conversaciones` y `/prospectos/tareas`.
- **Iteración 3.** Fichas de detalle restantes, con un patrón común de cabecera, cifras, contenido principal y columna lateral:
  - contactos, prospectos, pedidos, gastos, ofertas, campañas, investigaciones y embudos (`[id]`);
  - ejecución de agentes (`/agentes/ejecuciones/[id]`).
- **Iteración 4.** Formularios de creación (`/nuevo`, `/nueva`): agrupar mejor las secciones largas, con pasos o índice lateral en el producto.
- **Iteración 5.** `/analitica`: cuando haya datos, visualizaciones de ingresos, costes y margen. Sin datos, mantener el aviso de «sin datos», sin cifras inventadas.
- **Iteración 6.** `/agentes`, `/aprobaciones`, `/tareas` y las subpáginas de `/admin` (miembros, tarifas, integraciones, auditoría).
- **Iteración 7.** Pantallas de acceso (`/login`, `/registro`) y página de inicio (`/`).
- Modo oscuro, si el usuario lo pide.

## Criterios de aceptación

Las comprobaciones visuales se hacen con `node .local/capturas/capturar.mjs docs/specs/2026-10-24-diseno-visual/capturas-despues [--movil] <rutas>` sobre las mismas rutas del «Estado actual» y se comparan con `capturas-antes/`.

- **CA-1.** La fuente de interfaz computada en `body` dentro de la app es Inter (o la elegida y documentada en el diseño), no `system-ui` ni Segoe UI. Durante la navegación, ninguna petición de red va a `fonts.googleapis.com` ni a `fonts.gstatic.com`.
- **CA-2.** La página pública `/p/<org>/<slug>` de un embudo publicado de la cuenta demo conserva la fuente de su diseño (`FONTS`): misma `font-family` computada antes y después.
- **CA-3.** `src/app/globals.css` define en `@theme` tokens de radio de tarjeta, sombra de tarjeta y fondo de la app, y `Card`, `Stat`, `Table`, `Notice` y `EmptyState` los usan (comprobable con grep).
- **CA-4.** En `/analitica` (escritorio), el selector «Moneda» y el botón «Analizar el periodo» tienen la misma altura renderizada (±1 px). Lo mismo para el selector y «Aplicar» de la tarjeta «Estado» de la ficha de producto, y para los controles y el botón «Filtrar» de `.filter-bar` en `/productos`.
- **CA-5.** A 390 px, en `/productos` y `/prospectos`:
  - el buscador de `.filter-bar` ocupa todo el ancho de la barra;
  - los selectores tienen igual anchura entre sí;
  - el botón «Filtrar» ocupa todo el ancho.
- **CA-6.** `PageHeader` acepta la prop `meta`. En la ficha de producto, el tipo y el estado se muestran en una línea propia bajo el título, y el estado usa `Badge` con `dot`.
- **CA-7.** A 390 px, el icono de sección de `PageHeader` es visible en `/productos`, `/embudos` y `/pedidos`.
- **CA-8.** Las 52 llamadas existentes a `PageHeader`, las 113 a `Card` y las demás de los componentes modificados compilan sin cambios obligatorios: `npm run typecheck` pasa y las props nuevas son opcionales.
- **CA-9.** `Card` acepta `description` e `icon` opcionales. En `/admin` (escritorio, 1440 px), la tarjeta «Proveedor de IA y consumo del mes» acaba como mucho 48 px por debajo de su último contenido (no se estira hasta la altura de la tarjeta vecina).
- **CA-10.** En `/admin` (escritorio, 1440 px), ninguna etiqueta de `Stat` ocupa más de 2 líneas y ninguna se muestra en mayúsculas completas (`text-transform` distinto de `uppercase`).
- **CA-11.** Los tonos `warning` y `danger` de `Stat` muestran un icono o una franja de color, además del borde.
- **CA-12.** `Notice` muestra un icono distinto para cada tono (blue, yellow, red, green) y conserva `role="alert"` en rojo y `role="status"` en los demás.
- **CA-13.** A 390 px, en `/productos` y en `/embudos`:
  - la tabla no deja columnas cortadas por el borde derecho, porque el ancho de desplazamiento de su contenedor es igual a su ancho visible (o hay un indicador visual de desplazamiento y las columnas ocultas lo están por diseño);
  - el nombre del producto o embudo no se parte en más de 2 líneas.
- **CA-14.** En `/productos` y `/embudos` (escritorio), el enlace del nombre en la primera columna tiene color de texto `slate-900` en reposo y color de marca al pasar el ratón.
- **CA-15.** `Badge` acepta `dot`. Sin esa prop, el HTML renderizado de `Badge` no cambia de estructura, porque las 49 llamadas actuales no la usan.
- **CA-16.** En la ficha de producto (escritorio), las cuatro `Stat` aparecen antes que cualquier `Card` en el orden visual. «Embudos de este producto» está en la columna lateral, encima de «Estado».
- **CA-17.** En `/embudos` no hay un párrafo suelto con «Ver archivados» entre la cabecera y la tabla. La alternancia entre activos y archivados sigue funcionando (`?archivados=1`) y se ve en la cabecera o junto al recuento.
- **CA-18.** En `/admin`, `/admin/miembros` y `/admin/precios`:
  - la pestaña de la página actual tiene `aria-current="page"` y un estilo distinto de las demás;
  - las pestañas aparecen después del título «Administración» o integradas con él, no encima;
  - a 390 px caben en una sola línea con desplazamiento horizontal.
- **CA-19.** `FormSection` y `FieldShell` mantienen los atributos de accesibilidad actuales (`aria-describedby`, `aria-invalid`, `htmlFor`). Enviar `/productos/nuevo` vacío sigue mostrando el error de «Nombre» y lleva el foco a ese campo.
- **CA-20.** `git diff` no modifica `src/components/shell/sidebar.tsx`, `src/components/shell/nav.ts`, `src/components/sales-page-view.tsx` ni ningún archivo de `src/server/**` o `prisma/**`.
- **CA-21.** Ninguna de las rutas capturadas muestra errores de JavaScript ni respuestas HTTP no correctas: la herramienta de capturas imprime «sin errores».
- **CA-22.** `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` y `npm run build` terminan sin errores y sin desactivar reglas ni eliminar pruebas.
- **CA-23.** Las capturas de `capturas-despues/` (escritorio y móvil) de las 9 rutas existen y, comparadas con `capturas-antes/`, los problemas 1 a 11 del «Estado actual» están resueltos o justificados por escrito en el informe de QA.

## Riesgos y restricciones

- **Alcance transversal.** `Card`, `PageHeader`, `Notice` y `Badge` se usan en decenas de páginas. Cualquier cambio de API debe ser aditivo y con props opcionales. Hay que revisar en las capturas que no se rompan pantallas fuera de la muestra; conviene una pasada rápida por al menos `/contactos`, `/ofertas`, `/agentes` y `/aprobaciones`.
- **Fuente.** `next/font/google` descarga la fuente al compilar: si la máquina no tiene red, la compilación falla. Un paquete local (p. ej. `@fontsource-variable/inter`) evita ese riesgo, pero añade una dependencia que el arquitecto debe justificar. Cambiar la fuente también afecta al menú lateral: hay que comprobar que no aparecen recortes nuevos (nombres de sección, correo del usuario).
- **Accesibilidad.** Los nuevos colores (texto `slate-500` sobre fondos tintados, enlaces `slate-900`) deben mantener un contraste mínimo de 4.5:1 en el texto normal. El foco visible (`:focus-visible`) no se elimina. Ocultar columnas en móvil no puede esconder información imprescindible sin ofrecer otra forma de verla (la ficha de detalle).
- **Datos REAL/TEST/DEMO.** `OriginBadge` y el selector Real/Prueba/Demostración deben seguir viéndose claramente diferenciados. No se fusionan ni se ocultan datos de orígenes distintos.
- **Veracidad.** Los rediseños no añaden cifras, porcentajes, tendencias ni ejemplos que no vengan de los servicios. Los estados vacíos siguen diciendo que no hay datos, sin rellenar con datos de muestra.
- **Next 16.** No usar `Date.now()` en el renderizado. Si las pestañas de `/admin` necesitan la ruta activa, hay que usar un componente cliente con `usePathname` o pasar la ruta desde cada página, sin romper el renderizado del servidor.
- **Rendimiento.** No se añaden librerías de componentes ni de animación. Las animaciones respetan `prefers-reduced-motion` (ya está en `globals.css`).
- **Permisos.** Mover tarjetas en la ficha de producto no cambia las condiciones `canWrite`/`can(...)` que deciden qué se muestra.
