# Implementación: mejora del diseño visual (iteración 1)

Fecha: 2026-10-24. Basado en 01-especificacion.md, 02-arquitectura.md y 03-diseno-ux.md. Cuando 02 y 03 diferían, se siguió 03.

## Archivos cambiados y motivo

### Base visual
- `src/app/_fonts/inter-latin-wght-normal.woff2` (nuevo): Inter variable, subconjunto latino, pesos 100–900. Viene de `@fontsource-variable/inter@5.3.0` (obtenido con `npm pack`, sin instalar el paquete ni tocar `package.json`). Ocupa 48 256 bytes; sha256 `3100e775…6c62`.
- `src/app/_fonts/OFL.txt` (nuevo): licencia SIL OFL 1.1 del paquete.
- `src/app/_fonts/inter.ts` (nuevo): `next/font/local` con `variable: "--font-inter"`, `display: "swap"` y `adjustFontFallback: "Arial"`. No hace peticiones a Google (CA-1).
- `src/app/(app)/layout.tsx` y `src/app/(auth)/layout.tsx`: aplican `inter.variable` y `font-ui` solo en la app y en el acceso. `--font-sans` no cambia, así que `/p/**` conserva su fuente (CA-2).
- `src/app/globals.css`:
  - Tokens en `@theme`: `--color-app`, `--color-line`, `--radius-card`, `--shadow-card` y `--shadow-card-hover`.
  - `--font-ui` en `@theme inline`.
  - Clase `.surface`.
  - Controles de 40 px, `.btn` con borde transparente y `.btn-sm` (32 px en escritorio, 40 px en móvil).
  - `.filter-bar` en rejilla de 2 columnas en móvil y fila flexible desde `sm`.
  - Sombras de desplazamiento `.table-scroll`, solo con CSS.
  - `:focus-visible` y `::selection` pasan a `@layer base`.
  - Botón ocupado (`aria-busy`) con opacidad 0,8.

### Componentes compartidos
- `src/components/ui.tsx`:
  - `ICON_STROKE`.
  - `Button` y `LinkButton` aceptan `size`.
  - `PageHeader` acepta `meta` y `tabs`, con icono visible también en móvil.
  - `TabNav` nuevo.
  - `Card` acepta `description`, `icon` y `stretch`. Por defecto usa `h-fit` y deja de estirarse.
  - `Badge` acepta `dot`. Sin esa prop, el marcado no cambia.
  - `Notice` muestra un icono por tono y conserva los roles.
  - `Table` usa `.table-scroll`. `Th` y `Td` aceptan `hideBelow`.
  - `TableLink` nuevo.
  - `Stat`: franja e icono en `warning` y `danger`, texto para lector de pantalla y etiqueta sin mayúsculas.
  - `DescriptionList` con nuevo espaciado.
  - Todas las props nuevas son opcionales (CA-8).
- `src/components/form.tsx`:
  - Iconos CircleAlert y CircleCheck.
  - `FormMessage` con el estilo de `Notice`.
  - `FieldShell`, `FormSection` y `FormActions` reestilizados según 03. `FormActions` reparte el ancho de los botones en móvil.
  - `SubmitButton` acepta `size`.
  - No se tocaron `id`, `htmlFor` ni `aria-*` (CA-19).

### Pantallas
- Administración:
  - `src/app/(app)/admin/admin-tabs.tsx` (nuevo, cliente): pestañas de Administración que marcan la sección activa y la desplazan a la vista en móvil.
  - `src/app/(app)/admin/layout.tsx`: ya no pinta pestañas, solo devuelve `children`.
  - `admin/page.tsx`, `miembros`, `precios`, `integraciones` (2 cabeceras) y `auditoria` (2 cabeceras): `tabs={<AdminTabs />}` en el `PageHeader`. Además, la tarjeta «Organización y límites» lleva el icono `Building2`.
- `src/app/(app)/agentes/ai-status.tsx`: la tarjeta lleva el icono `Cpu`, y las cifras van en rejilla con `@container` (2 columnas, y 4 desde `@xl`) (CA-10).
- `src/app/(app)/productos/[id]/page.tsx`:
  - El tipo y el estado (con `Badge dot`) van en `meta`.
  - Las `Stat` van justo después de la cabecera.
  - «Embudos de este producto» pasa a la columna lateral, encima de «Estado», como lista compacta.
  - El botón de borrar variante usa `size="sm"` (CA-6, CA-16).
- `src/app/(app)/productos/page.tsx`:
  - El nombre usa `TableLink`.
  - Columnas ocultas por anchura: Tipo y Estado bajo `sm`, Precio bajo `md`.
  - En móvil, el estado se muestra bajo el nombre.
  - Las cifras usan `tabular-nums` (CA-13, CA-14).
- `src/app/(app)/embudos/page.tsx`:
  - «Activos / Archivados» pasa a pestañas `TabNav` en la cabecera, con `?archivados=1`. Ya no queda el párrafo suelto (CA-17).
  - El nombre usa `TableLink`.
  - Columnas ocultas por anchura: Pasos bajo `md`, Actualizado bajo `sm`.
- `src/app/(app)/dashboard/page.tsx` y `cuenta/page.tsx`: los botones secundarios pasan a `size="sm"` o `btn-sm`.
- `src/app/(app)/contactos/page.tsx`: el buscador cabe a 390 px (`max-w-full sm:w-72`).

No se tocaron:
- `src/components/shell/*`
- `src/components/sales-page-view.tsx`
- `src/app/p/**`
- `src/server/**`
- `prisma/**`
- `next.config.ts`
- `package.json`

## Desviaciones respecto al diseño

1. **`admin/layout.tsx` se conserva**, aunque solo devuelve `children`. Borrarlo sería un cambio destructivo y 02 lo permite.
2. **`.filter-bar` usa `items-end` también en la rejilla móvil.** Así cuadran los controles con etiqueta y sin ella.
3. **Enlace «volver» con `-mt-2 mb-1 py-2`.** Da un área táctil de 36 px sin desplazar el título.
4. **Iconos añadidos que 03 no detallaba:**
   - `Package` en la cabecera de la ficha de producto;
   - `Building2` en «Organización y límites»;
   - `Cpu` en «Proveedor de IA».
5. **`Badge dot` en la columna «Publicadas» de embudos**, por coherencia con productos.
6. **La fuente es de `@fontsource-variable/inter@5.3.0`**, la última versión publicada hace más de dos semanas.
7. **No se ha ejecutado `npm run build`**, por instrucción expresa. CA-22 queda pendiente de esa parte.
8. **El repositorio no tiene commits.** `git diff` no sirve de referencia para CA-20. Los originales se compararon con una copia de seguridad tomada antes de editar, y los archivos prohibidos no tienen fecha de modificación de esta sesión.

## Incidencia durante la verificación

Tras reescribir `globals.css`, el servidor de desarrollo siguió sirviendo el CSS anterior y las tarjetas se veían sin fondo ni borde. Un `touch` del archivo no bastó; un cambio real de contenido sí forzó la recompilación. El CSS compilado de forma aislada con `@tailwindcss/node` ya generaba `.surface` y `.table-scroll` correctamente, así que el código no tenía errores. Las capturas de `capturas-dev/` se rehicieron después de corregirlo.

## Comprobaciones (salida real, resumida)

- `npm run typecheck`: código de salida 0 («✓ Types generated successfully», sin errores de `tsc`).
- `npx eslint src tests scripts prisma`: sin salida, código de salida 0.
- `npx vitest run`: `Test Files 18 passed (18)`, `Tests 150 passed (150)`.
- Capturas en `capturas-dev/`, en escritorio (1440 px) y móvil (390 px). Rutas:
  - `/dashboard`, `/productos`, `/productos/nuevo`, ficha de producto;
  - `/embudos`, `/prospectos`, `/pedidos`, `/analitica`;
  - `/admin`, `/admin/miembros`, `/contactos`, `/agentes`, `/login`.

  La herramienta imprimió «sin errores» en las dos tandas (CA-21).
- `npm run build`: **no ejecutado**, por instrucción.

## Qué debe revisar QA con más cuidado

1. **CA-1 y CA-2:** fuente computada en la app (Inter) y en `/p/<org>/<slug>`, que debe ser la misma que antes. Comprobar también que no hay peticiones a Google Fonts.
2. **CA-4:** alturas de los controles y botones en `/analitica`, en la tarjeta «Estado» de la ficha y en `.filter-bar` de `/productos`.
3. **CA-5 y CA-13 a 390 px:**
   - la rejilla de filtros;
   - que no haya columnas cortadas;
   - la sombra lateral de `.table-scroll` en tablas que sí desplazan.
4. **CA-9 y CA-10 en `/admin`:** que «Proveedor de IA» no se estire y que las etiquetas de `Stat` ocupen como mucho 2 líneas. En la captura de página completa, la barra fija de `FormActions` aparece a media página con contenido difuminado detrás. Es un efecto de la captura con `sticky`: conviene confirmarlo navegando.
5. **CA-18:** pestañas de Administración, con la activa correcta en subrutas (`/admin/integraciones/...`, `/admin/auditoria/...`) y visible en móvil.
6. **CA-19:** al enviar `/productos/nuevo` vacío, el error de «Nombre» y el foco en ese campo.
7. **Regresiones visuales en pantallas no capturadas** que usan `Card`:
   - `Card` ahora usa `h-fit` por defecto y solo se estira con `stretch`;
   - revisar sobre todo rejillas con tarjetas vecinas de distinta altura.
8. **CA-22:** ejecutar `npm run build`.
