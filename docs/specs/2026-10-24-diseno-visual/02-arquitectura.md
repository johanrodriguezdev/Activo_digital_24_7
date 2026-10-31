# Arquitectura: mejora del diseño visual (iteración 1, sistema visual compartido)

Fecha: 2026-10-24 · Entrada: `01-especificacion.md` · Autor: arquitecto

## 1. Decisión

La mejora se hace **solo en la capa de presentación**. Se trabaja de dentro afuera: primero tokens y clases base (`globals.css`), después los componentes compartidos (`ui.tsx`, `form.tsx`) y al final las cuatro pantallas concretas. Todas las props nuevas son **opcionales** y las firmas actuales se mantienen. No hay cambios de servicios, datos, permisos ni de la página pública.

### 1.1 Fuente: `next/font/local` con Inter variable incluida en el repositorio (sin dependencia nueva)

- **Elegida:** `localFont` de `next/font/local` (documentado en `node_modules/next/dist/docs/01-app/01-getting-started/13-fonts.md` y `03-api-reference/02-components/font.md`). El archivo `inter-latin-wght-normal.woff2` (Inter variable, pesos 100–900, subconjunto latino, unos 48 KB, licencia SIL OFL 1.1) se guarda en `src/app/_fonts/` junto a su licencia.
  - No hace falta red al compilar: `next build` funciona sin conexión.
  - Next sirve el archivo desde `/_next/static/media/…`, el mismo origen. Encaja con la CSP actual (`font-src 'self'`), así que `next.config.ts` no se toca.
  - Precarga automática, `display: swap` y `adjustFontFallback: "Arial"`, que genera una fuente de respaldo con métricas ajustadas y reduce el salto de diseño al cargar.
  - No añade ninguna dependencia a `package.json`.
- **Cómo se consigue el archivo (una sola vez, con red):** `npm pack @fontsource-variable/inter@<versión exacta>` en el directorio temporal. Del paquete se copian `files/inter-latin-wght-normal.woff2` y `LICENSE`, este último como `src/app/_fonts/OFL.txt`. El paquete **no** se instala. Si en la máquina de implementación no hay red, el implementador **se detiene e informa**: no inventa ni sustituye la fuente, y CA-1 queda pendiente.
- **Ámbito:** la fuente se aplica al contenedor raíz de `(app)/layout.tsx` y de `(auth)/layout.tsx`, **no** al `<body>` del layout raíz. El token `--font-sans` **no cambia**:
  - La página pública (`/p/...`) y la vista previa del editor usan `FONTS.sans → font-sans` y `FONTS.serif → font-serif`, así que conservan su fuente sin tocar `sales-page-view.tsx` (CA-2).
  - Los visitantes de la página de venta no descargan ni precargan Inter.
  - **Ajuste de CA-1 para QA:** la fuente computada se mide en `main` (o en el `h1`) de una ruta de `(app)`, no en `body`, porque `body` es compartido con `/p`. La segunda mitad de CA-1 (ninguna petición a Google) se mantiene igual.
- **Descartadas:**
  - `next/font/google`: descarga la fuente al compilar, y sin red el build falla.
  - Instalar `@fontsource-variable/inter` como dependencia: añade una dependencia para un solo archivo estático. Además, su CSS no da precarga ni respaldo ajustado, y la ruta a `node_modules` desde `localFont` es frágil.
  - Fuente en `<body>` global: cambiaría la fuente de lo que en `/p` está fuera de `SalesPageView` y obligaría a precargar Inter en las páginas públicas.

### 1.2 Tokens en `@theme` y `@theme inline`

- **`@theme`**: tokens estáticos, como radio, sombras y colores de superficie. Generan utilidades (`rounded-card`, `shadow-card`, `bg-app`, `border-line`).
- **`@theme inline`**: solo para `--font-ui`. Su valor referencia `var(--font-inter)`, que `next/font` define en el contenedor de la app y no en `:root`. Con `@theme` normal, la variable se resolvería en `:root`, donde `--font-inter` no existe, y la fuente quedaría inválida. Con `inline`, la utilidad `font-ui` escribe `font-family: var(--font-inter), …` directamente en el elemento.

### 1.3 Compatibilidad hacia atrás

Todas las props nuevas son opcionales, y por eso las 52 llamadas a `PageHeader`, las 113 a `Card`, las 49 a `Badge`, las 47 a `Notice`, las 27 a `Table` y las 26 a `Stat` compilan sin cambios (CA-8). `buttonClass(variant, className)` conserva sus dos primeros parámetros posicionales y añade `size` como tercero, también opcional.

Hay **cambios visuales sin cambio de API** que sí obligan a adaptar algún archivo:
- Altura mínima de `.btn`: 4 llamadas reducían el botón con `py-1 text-xs` (sección 3.1).
- `Card` deja de estirarse en altura: hay que revisar el panel.

### 1.4 Pestañas (`/admin`) y alternancia (`/embudos`)

- Nuevo componente presentacional `TabNav` en `ui.tsx`. Se puede usar desde el servidor: recibe `current` ya calculado.
- Nueva prop `tabs` en `PageHeader`: coloca las pestañas **dentro de la cabecera, debajo del título**. Así se cumplen CA-17 y CA-18 sin reordenar con CSS, que haría que el orden del foco no coincidiera con el visual.
- `/admin`: un componente cliente mínimo (`AdminTabs`, con `usePathname`) calcula la pestaña activa. Es la opción que la especificación da por válida y no usa `Date.now()`.
- `/embudos`: calcula `current` en el servidor a partir de `searchParams` (`?archivados=1`).
- Descartadas:
  - Dejar el `<nav>` en `admin/layout.tsx` y moverlo con `order`: el foco quedaría desordenado.
  - Pasar la ruta desde cada página a una prop: es más frágil que `usePathname`.

### 1.5 Indicador de desplazamiento en tablas

Se usa **CSS puro**, con la técnica de «sombras de desplazamiento» (`background-attachment: local, scroll`), en una clase `.table-scroll`. No necesita JavaScript, funciona en Server Components y la sombra solo aparece cuando hay contenido oculto. Se descarta un componente cliente con `ResizeObserver`: añade hidratación a 27 tablas para un detalle visual.

### 1.6 Enlace principal de la tabla

Nuevo componente `TableLink` en lugar de una regla CSS que repinte cualquier `a` de la primera columna.
- Hay 20 enlaces con `font-medium text-brand-700 hover:underline` repartidos en 16 archivos. Algunos no son el nombre de la fila, así que una regla global tendría efectos colaterales.
- En esta iteración se migran solo `/productos` y `/embudos` (CA-14). El resto, en la iteración 3.

## 2. Mapa de cambios

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `src/app/_fonts/inter-latin-wght-normal.woff2` | nuevo (binario) | Inter variable, subconjunto latino. Las letras del español (á, ñ, ¿, ¡, ü) y € están incluidas. «→» (U+2192) no lo está y cae a la fuente de respaldo, sin problema. |
| `src/app/_fonts/OFL.txt` | nuevo | Licencia SIL OFL 1.1 de Inter, copiada sin cambios. |
| `src/app/_fonts/inter.ts` | nuevo | `export const inter = localFont({...})` (contrato en la sección 3.8). La carpeta `_fonts` es privada y no crea ruta. |
| `src/app/globals.css` | modificado | Tokens; `--font-ui` en `@theme inline`; `body` usa `var(--color-app)`. `.field-control` (input y select) a `h-10`. `.btn` con `min-h-10` y borde transparente; nueva `.btn-sm`. `.filter-bar` adaptable; nuevas `.surface` y `.table-scroll`. `--font-sans` **no cambia**. |
| `src/app/(app)/layout.tsx` | modificado | Contenedor raíz: `className={cx(inter.variable, "font-ui min-h-screen lg:flex")}`. Sin otros cambios (el `Sidebar` no se toca: solo hereda la fuente). |
| `src/app/(auth)/layout.tsx` | modificado | `main` con `inter.variable font-ui`, para que el inicio de sesión no use otra fuente que la app. Solo cambia la fuente; el rediseño de acceso es de la iteración 7. |
| `src/components/ui.tsx` | modificado | `buttonClass`, `Button` y `LinkButton` con `size`. `PageHeader` con `meta`, `tabs` e icono también en móvil. `Card` con `description`, `icon` y `stretch`, y tokens. `Badge` con `dot`. `Notice` con icono por tono. `Table`, `Th` y `Td` con `hideBelow` y `.table-scroll`. `Stat` con `icon` y acento de tono. Estilos de `DescriptionList` y `EmptyState`. Nuevos `TableLink` y `TabNav`. |
| `src/components/form.tsx` | modificado | `SubmitButton` con `size`. `FormSection` y `FieldShell`: solo estilos, sin tocar `id`, `htmlFor` ni `aria-*`. `FormActions`: `rounded-b-card` (debe seguir el radio de `Card`) y los mismos márgenes negativos que el relleno de `Card`. |
| `src/app/(app)/admin/admin-tabs.tsx` | nuevo (`"use client"`) | Contiene `SECTIONS` (movido desde el layout) y `usePathname`, y pinta `TabNav`. |
| `src/app/(app)/admin/layout.tsx` | eliminado | Su `<nav>` pasa a `AdminTabs`, dentro de `PageHeader`. Si se prefiere no borrarlo, puede quedar devolviendo `children`. |
| `src/app/(app)/admin/page.tsx`, `miembros/page.tsx`, `precios/page.tsx`, `integraciones/page.tsx`, `auditoria/page.tsx` | modificado | `tabs={<AdminTabs />}` en sus 7 `PageHeader`: `integraciones` y `auditoria` tienen dos (rama sin permiso y rama normal). |
| `src/app/(app)/agentes/ai-status.tsx` | modificado | La rejilla de `Stat` pasa a depender del ancho de la tarjeta (`@container` → `grid-cols-2 @xl:grid-cols-4`), no de la ventana. Así no hay etiquetas en tres líneas en media columna (CA-10). |
| `src/app/(app)/productos/[id]/page.tsx` | modificado | Tipo y estado pasan a `meta` (estado con `Badge dot`). `Stat` justo bajo la cabecera y avisos después. En la columna lateral: «Embudos de este producto» (lista compacta), luego «Estado» y luego «Variantes». Las condiciones `canWrite` y `can(...)` siguen igual. |
| `src/app/(app)/productos/page.tsx` | modificado | `TableLink`; `hideBelow` en Tipo, Estado y Precio; en móvil el estado se muestra bajo el nombre (`sm:hidden`) para no perder información; `min-w-40` en la primera celda. |
| `src/app/(app)/embudos/page.tsx` | modificado | `TableLink`; `hideBelow` en Pasos (`md`) y Actualizado (`sm`). Se elimina el `<p>` de «Ver archivados» y en su lugar va `tabs={<TabNav items=[Activos, Archivados]/>}` con los enlaces `/embudos` y `/embudos?archivados=1`. |
| `src/app/(app)/dashboard/page.tsx` | modificado (mínimo) | 3 `LinkButton` con `className="px-2.5 py-1(.5) text-xs"` pasan a `size="sm"` (líneas 203, 227 y 228). |
| `src/app/(app)/cuenta/page.tsx` | modificado (mínimo) | El botón `btn btn-secondary px-2.5 py-1 text-xs` (línea 88) pasa a `btn btn-secondary btn-sm`. Opcionalmente, los 3 `Card` con el icono metido a mano en `title` pueden pasar a la prop `icon`. |
| `src/app/(app)/contactos/page.tsx` | modificado (mínimo) | El buscador lleva `w-72 max-w-full`, que en móvil impide ocupar toda la fila. Pasa a `sm:w-72`. |

**No se tocan** (CA-20): `src/components/shell/sidebar.tsx`, `src/components/shell/nav.ts`, `src/components/sales-page-view.tsx`, `src/app/p/**`, `src/server/**`, `prisma/**`, `next.config.ts` ni `package.json`. La página pública no usa `.btn`, `.field-control`, `.filter-bar` ni `ui.tsx` (comprobado con grep), así que los cambios de `globals.css` no la alcanzan.

## 3. Contratos

### 3.1 Tokens y clases (`globals.css`)

```css
@theme {
  --font-sans: /* SIN CAMBIOS */;
  --color-app: #f8fafc;            /* bg-app: fondo de la app (mismo valor que hoy) */
  --color-line: #e2e8f0;           /* border-line: borde de superficie (slate-200) */
  --radius-card: 0.875rem;         /* rounded-card, rounded-b-card */
  --shadow-card: 0 1px 2px rgb(15 23 42 / 0.04), 0 1px 3px rgb(15 23 42 / 0.06);
  --shadow-card-hover: 0 2px 4px rgb(15 23 42 / 0.05), 0 6px 16px rgb(15 23 42 / 0.08);
}
@theme inline {
  --font-ui: var(--font-inter), ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
}
```

El diseñador UX puede ajustar los valores; los nombres de los tokens son el contrato (CA-3).

- `.surface` = `rounded-card border border-line bg-white shadow-card`. La usan `Card`, `Stat` y `Table`. `Notice` usa `rounded-card` con su borde tintado y `EmptyState` usa `rounded-card` con borde discontinuo.
- `input.field-control, select.field-control` → `h-10`. `textarea` no lleva altura fija. `input[type=color]` sigue en `h-10`.
- `.btn` → `min-h-10 border border-transparent py-1.5 …`. Con el borde transparente, el primario mide lo mismo que el secundario (hoy 36 px frente a 38 px: es la causa del problema 11). Se usa `min-h` y no `h` para que una etiqueta larga pueda pasar a dos líneas en móvil sin desbordarse.
- `.btn-sm` → `min-h-8 px-2.5 py-1 text-xs gap-1.5`. Se declara después de `.btn` para que gane en la cascada.
- **Efecto en sobrescrituras existentes:** en Tailwind 4 las utilidades ganan a `@layer components`, pero `py-1` no anula `min-h-10`. Las 4 llamadas con `px-2.5 py-1(.5) text-xs` mencionadas en la sección 2 crecerían a 40 px y se migran a `size="sm"`. Los `SubmitButton` de `/login` y `/registro` (`py-2.5`) siguen bien con 40 px.
- `.filter-bar`:
  - Por debajo de `sm`: `grid grid-cols-2 gap-2`. Hijos con `w-full min-w-0`. `input[type=search]`, `.btn` y `button` ocupan `col-span-2`.
  - Desde `sm`: `flex flex-wrap items-end`, con los `min-w-40` y `min-w-56` actuales, ahora prefijados con `sm:`.
  - Los `type=hidden` no ocupan celda.
  - Los `<label class="filter-label">` son hijos directos y caen en una celda cada uno; `Desde` y `Hasta` quedan emparejados.
  - `items-end` más la altura fija de los controles alinea por abajo los campos con etiqueta y sin ella (problema 4).
- `.table-scroll`: contenedor `overflow-x-auto`, con fondo de sombras laterales (`background-attachment: local, local, scroll, scroll`) sobre `bg-white`.

### 3.2 Botones

```ts
export type ButtonSize = "md" | "sm";
export function buttonClass(variant: ButtonVariant = "primary", className?: string, size: ButtonSize = "md"): string;
Button:       ComponentProps<"button"> & { variant?: ButtonVariant; size?: ButtonSize }
LinkButton:   ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: ButtonSize }
SubmitButton: { children; variant?; pendingText?; className?; size?: ButtonSize }   // form.tsx
```

Son compatibles: `size` es opcional y va al final. Uso recomendado: `size="sm"` en acciones de tabla y de cabecera de tarjeta.

### 3.3 `PageHeader`

```ts
{
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: LucideIcon;
  back?: { href: string; label: string };
  /** NUEVO. Insignias o datos breves en una línea propia bajo el título (flex-wrap, gap-2). */
  meta?: ReactNode;
  /** NUEVO. Navegación de pestañas a todo el ancho, al pie de la cabecera (normalmente <TabNav/>). */
  tabs?: ReactNode;
}
```

- `h1`: `text-2xl font-semibold tracking-tight` (≥ 1.5 rem), sin cambios de tamaño.
- Icono visible en móvil: `flex h-9 w-9 sm:h-11 sm:w-11` en lugar de `hidden sm:flex` (CA-7).
- Orden en el DOM: `back` → [icono, título, `meta`, `description`] + `actions` → `tabs`.
- `description` sigue dentro de un `<p>`, así que no se le pasan bloques. Las 6 páginas que hoy meten insignias en `description` (ofertas, investigaciones, ejecuciones…) siguen funcionando y migran a `meta` en la iteración 3.

### 3.4 `Card`

```ts
{
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** NUEVO. Texto bajo el título, en la cabecera. */
  description?: ReactNode;
  /** NUEVO. Icono lucide a la izquierda del título. */
  icon?: LucideIcon;
  /** NUEVO. true = ocupa la altura de su celda (comportamiento anterior). Por defecto false. */
  stretch?: boolean;
}
```

- Raíz `<section className={cx("surface", stretch ? "h-full" : "h-fit", className)}>`. Debe seguir siendo un `<section>`: la regla `section .filter-bar` depende de ello.
  - Se usa `h-fit` y no `self-start` porque en un contenedor `flex-col` `self-start` encogería el ancho de la tarjeta. `h-fit` evita el estiramiento tanto en grid como en flex.
  - Que `h-fit` o `h-full` vengan de una prop, y no de `className`, evita que dos utilidades de altura choquen en la cascada.
- Cabecera: `h2` en `text-base font-semibold text-slate-900`, por encima del título de `FormSection` (`text-sm font-semibold`) y de las etiquetas (`text-sm font-medium text-slate-700`). Se pinta si hay `title`, `actions`, `icon` o `description`.
- El cuerpo **conserva `p-5`**, porque `FormActions` usa `-mx-5 -mb-5`. Si el diseñador cambia el relleno, debe cambiar los dos a la vez.

### 3.5 `Badge`, `Notice`, `Stat`, `DescriptionList`, `EmptyState`

```ts
Badge:  { tone?: Tone; children; title?: string; /** NUEVO */ dot?: boolean }
Notice: { tone?: "blue" | "yellow" | "red" | "green"; title?: string; children }   // sin cambios de props
Stat:   { label: string; value: ReactNode; hint?: ReactNode; tone?: "default" | "warning" | "danger"; /** NUEVO */ icon?: LucideIcon }
DescriptionList, EmptyState: sin cambios de props.
```

- **`Badge`.** Con `dot`, antepone `<span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />` y añade `gap-1.5`. **Sin `dot`, el marcado y las clases son idénticos a los actuales** (CA-15). La clase extra se añade solo con `dot`. `OriginBadge` no cambia, así que REAL/TEST/DEMO siguen diferenciados como hoy.
- **`Notice`.** Pasa a `flex gap-3`, con icono `aria-hidden` en `h-4 w-4 mt-0.5` y el contenido a la derecha. Iconos (comprobados en `lucide-react` 1.59): `blue` → `Info`, `yellow` → `TriangleAlert`, `red` → `CircleAlert`, `green` → `CircleCheck`. Los `role` se mantienen igual (CA-12). Usa `rounded-card`.
- **`Stat`.**
  - Raíz `.surface relative flex h-full flex-col p-4`. `h-full` iguala la altura dentro de la fila de la rejilla.
  - Etiqueta en `text-sm font-medium text-slate-600 text-pretty`, sin `uppercase` ni `tracking-wide` (CA-10).
  - Valor en `mt-1 text-2xl font-semibold tracking-tight tabular-nums`.
  - `warning` y `danger`: franja izquierda (`before:` absoluta de 3 px, `amber-500` o `red-500`) e icono de tono (`TriangleAlert` o `CircleAlert`) junto a la etiqueta cuando no se pasa `icon` (CA-11).
  - El contraste de `slate-600` sobre blanco es de unos 7.5:1.
- **`DescriptionList`.** `dt` en `text-xs font-medium text-slate-500`, sin `uppercase` ni `tracking-wide`.
- **`EmptyState`.** Solo cambia `rounded-xl` por `rounded-card`. Por lo demás se conserva tal como está.

### 3.6 `Table`, `Th`, `Td`, `TableLink`

```ts
type HideBelow = "sm" | "md" | "lg";
Table: { children }                                              // sin cambios
Th:    { children?; className?; /** NUEVO */ hideBelow?: HideBelow }
Td:    { children?; className?; /** NUEVO */ hideBelow?: HideBelow }
/** NUEVO. Enlace principal de la fila: slate-900 en reposo, color de marca al pasar el ratón. */
TableLink: ComponentProps<typeof Link>
```

- Correspondencia con clases literales, para que Tailwind las detecte: `{ sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell" }`.
- `Table` envuelve con `.surface .table-scroll`.
- `Td`: `px-3 py-3 sm:px-4`. En móvil cada columna gana 8 px.
- `Th`: compacto y de menor contraste que el contenido (`text-xs font-medium text-slate-500`). Si conserva o no las mayúsculas lo decide el diseñador UX.
- `TableLink`: `font-medium text-slate-900 hover:text-brand-700 hover:underline underline-offset-2`.
- La tabla `Variantes` de la ficha de producto, ahora en la columna lateral, puede usar `hideBelow` o mantenerse como está.

### 3.7 `TabNav` y `AdminTabs`

```ts
/** NUEVO (ui.tsx, sin "use client"). */
export function TabNav(props: { label: string; items: { href: string; label: string; current: boolean }[] }): JSX.Element;
```

- Pinta `<nav aria-label={label}>` con una fila `flex overflow-x-auto whitespace-nowrap` y la barra de desplazamiento oculta, con borde inferior.
- En móvil queda en una sola línea con desplazamiento horizontal (CA-18).
- El elemento activo lleva `aria-current="page"` y un subrayado `brand-600` de 2 px, con texto `slate-900`. Los demás van en `slate-600`.

```ts
// src/app/(app)/admin/admin-tabs.tsx
"use client";
export function AdminTabs(): JSX.Element;
```

Calcula la pestaña activa así: `/admin` coincide con la ruta exacta; el resto, cuando la ruta es igual al `href` o empieza por `href + "/"`.

### 3.8 Fuente

```ts
// src/app/_fonts/inter.ts
import localFont from "next/font/local";
export const inter = localFont({
  src: "./inter-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-inter",
  adjustFontFallback: "Arial",
});
```

Se aplica con `cx(inter.variable, "font-ui", …)` en el contenedor raíz de `(app)/layout.tsx` y en el `main` de `(auth)/layout.tsx`. `font-ui` resuelve `var(--font-inter)` en ese mismo elemento gracias a `@theme inline`. El `<dialog>` de `ActionForm` y el cajón móvil del menú están dentro de ese contenedor en el DOM, así que heredan la fuente. No hay `createPortal` en `src` (comprobado).

### 3.9 Servicios

No hay cambios. No se añaden ni se modifican funciones de `src/server/**`.

## 4. Datos y seguridad

- **Esquema:** sin cambios. No hay migraciones.
- **Permisos (`assertCan`, `can`):** sin cambios. En la ficha de producto, las tarjetas se mueven de sitio pero conservan exactamente las mismas condiciones (`canWrite`, `can(tenant, "data:write") && status !== "ARCHIVED"`). `AdminTabs` muestra los mismos 5 enlaces que hoy: cada subpágina ya aplica su comprobación de permisos.
- **Auditoría:** no hay escrituras nuevas.
- **REAL/TEST/DEMO:**
  - `OriginBadge` y los selectores de origen no cambian de marcado.
  - Ningún panel mezcla orígenes.
  - Ocultar columnas en móvil no oculta el origen en ningún listado. Los listados con columna de origen (contactos, pedidos, gastos) no se tocan en esta iteración.
- **CSP:** sin cambios. La fuente se sirve desde el mismo origen (`font-src 'self'`) y no hay peticiones a `fonts.googleapis.com` ni a `fonts.gstatic.com`.
- **Veracidad:** no se añaden cifras, contadores ni tendencias. `TabNav` no lleva recuentos.
- **Licencia:** Inter usa la OFL 1.1, que permite incluirla con la aplicación siempre que se adjunte la licencia (`OFL.txt`).

## 5. Orden de implementación

Cada paso deja `npm run typecheck` en verde y la app usable. Al terminar cada paso: `npm run typecheck && npx eslint src`.

1. **Fuente (archivo).** Obtener el `woff2` y `OFL.txt` como se explica en la sección 1.1 y crear `src/app/_fonts/inter.ts`. Todavía no se usa, así que nada cambia.
2. **Tokens.** En `globals.css`, añadir los tokens de `@theme`, `@theme inline { --font-ui }`, `.surface` y `body { background: var(--color-app) }`. Aún no hay cambios visuales.
3. **Aplicar la fuente.** Editar `(app)/layout.tsx` y `(auth)/layout.tsx`. Comprobar `/dashboard`, `/p/<org>/<slug>` (fuente sin cambios) y el menú lateral (sin recortes).
4. **Controles.**
   - En `globals.css`: `.field-control` a `h-10`, `.btn` con `min-h-10` y borde transparente, nueva `.btn-sm`.
   - En `ui.tsx` y `form.tsx`: añadir `size` a `buttonClass`, `Button`, `LinkButton` y `SubmitButton`.
   - Migrar las 4 sobrescrituras (`dashboard/page.tsx` ×3, `cuenta/page.tsx` ×1).
5. **Barra de filtros.** `.filter-bar` adaptable y `sm:w-72` en el buscador de `contactos/page.tsx`. Revisar los 15 usos a 390 px y a 1440 px.
6. **Componentes sin cambio de estructura de página.** `Badge` (`dot`), `Notice` (iconos), `Stat` (`icon` y acento), `DescriptionList` y `EmptyState` (tokens). En `ai-status.tsx`, rejilla `@container`.
7. **`Card` y formularios.** Añadir `description`, `icon`, `stretch`, `.surface` y `h-fit` a `Card`. Ajustar `FormActions` (`rounded-b-card`) y los estilos de `FormSection` y `FieldShell`. Revisar `/dashboard` (tarjetas que antes se igualaban en altura) y `/productos/nuevo` (error de «Nombre» y foco, CA-19).
8. **Tablas.** Añadir `.table-scroll`, `hideBelow`, el relleno adaptable de `Td` y `TableLink`.
9. **Cabecera y pestañas.** Añadir `meta`, `tabs` e icono en móvil a `PageHeader`, y crear `TabNav`.
10. **Administración.** Crear `admin-tabs.tsx`, pasar `tabs={<AdminTabs />}` a los 7 `PageHeader` de admin y, **en el mismo paso**, eliminar `admin/layout.tsx` (o dejarlo sin `nav`) para que las pestañas no salgan dos veces.
11. **Ficha de producto.** Reordenar `productos/[id]/page.tsx` según la sección 2.
12. **Listados.** En `productos/page.tsx` y `embudos/page.tsx`: `TableLink`, `hideBelow`, el estado bajo el nombre en móvil y la `TabNav` de activos/archivados.
13. **Verificación final.**
    - `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` y `npm run build`.
    - Capturas de escritorio y móvil de las 9 rutas en `capturas-despues/`.
    - Pasada por `/contactos`, `/ofertas`, `/agentes`, `/aprobaciones`, `/login` y `/paginas/[id]` (vista previa).

## 6. Riesgos y cómo probarlos

| Riesgo | Mitigación | Cómo probarlo |
|---|---|---|
| No hay red para obtener el `woff2`. | El implementador se detiene e informa; no se sustituye la fuente. | Que exista el archivo y que `next build` termine sin red. |
| La fuente se cuela en la página pública. | `--font-sans` no cambia y la fuente se aplica solo en los layouts de `(app)` y `(auth)`. | CA-2: `getComputedStyle` del contenedor de `SalesPageView` en `/p/...`, antes y después. En la pestaña Red, ninguna `.woff2` precargada en `/p`. |
| `--font-ui` inválida (variable resuelta en `:root`). | Se define en `@theme inline`. | `getComputedStyle(main).fontFamily` empieza por la familia generada por Next para Inter (CA-1, medido en `main`). |
| La fuente nueva recorta textos del menú lateral. | Inter es algo más ancha que Segoe UI. No se toca `sidebar.tsx`; si hay recortes, se informa. | Capturas del menú a 1440 px y 390 px, plegado y desplegado, con un nombre de organización y un correo largos. |
| Botones reducidos con `py-1` crecen a 40 px. | Se migran las 4 llamadas conocidas a `size="sm"`. | `grep -rnE 'className="[^"]*(py-1|text-xs)' src` junto a `btn` o `LinkButton`: sin resultados nuevos. Revisión visual de `/dashboard` y `/cuenta`. |
| Alturas desiguales en una misma fila. | `h-10` en los controles y `min-h-10` con borde en `.btn`. | CA-4: medir `getBoundingClientRect().height` en `/analitica`, en la ficha de producto y en `/productos` (±1 px). |
| `Card` con `h-fit` rompe una maqueta que dependía de igualar alturas. | Prop `stretch`. | Comparar las capturas de `/dashboard`, `/admin/integraciones` y `/cuenta`. Donde la igualdad era intencionada, añadir `stretch`. |
| `FormActions` desalineada con el radio o el relleno de `Card`. | El radio usa el token y el relleno `p-5` se mantiene. | Captura de `/productos/nuevo` y `/admin`, con la barra fija al pie. |
| `.filter-bar` en rejilla en móvil con un número impar de selectores o con etiquetas. | Las etiquetas ocupan una celda y el buscador y el botón ocupan toda la fila. | CA-5 en `/productos` y `/prospectos`. Revisión de `/pedidos` (Desde/Hasta), `/admin/auditoria` (input sin `type=search`) y `/analitica`. |
| Pérdida de información al ocultar columnas. | Solo se ocultan columnas secundarias; el estado se muestra bajo el nombre en móvil y todo sigue en la ficha. | Captura de `/productos` y `/embudos` a 390 px: `scrollWidth === clientWidth` en `.table-scroll` (CA-13). |
| Duplicar u olvidar las pestañas de admin. | Eliminar el `nav` del layout en el mismo paso; 7 llamadas listadas. | CA-18 en las 5 subpáginas, incluidas las ramas sin permiso (con un usuario `MEMBER` en datos TEST). |
| Accesibilidad. | `aria-current`; iconos `aria-hidden`; sin cambios en `id` ni `aria-describedby`; `:focus-visible` intacto. | CA-12, CA-19 y CA-18. Navegar con el tabulador por `/admin` y por `/productos/nuevo`. Contraste: `slate-500` y `slate-600` sobre blanco ≥ 4.5:1. |
| Efectos fuera de las 9 rutas capturadas. | Las API son aditivas. | Pasada por `/contactos`, `/ofertas`, `/agentes`, `/aprobaciones`, `/login` y `/paginas/[id]`, con la herramienta de capturas mostrando «sin errores» (CA-21). |
| Pruebas existentes. | No se tocan `src/server` ni `sales-page-view.tsx`; `tests/sales-page-view.test.ts` no se ve afectado. | `npx vitest run` en verde, sin eliminar ni desactivar pruebas. |

## Resumen

- Inter variable con `next/font/local` y el archivo dentro del repositorio: sin dependencia nueva, sin red al compilar, compatible con la CSP (`font-src 'self'`).
- La fuente se aplica solo en los layouts de `(app)` y `(auth)`, sin tocar `--font-sans`, para que la página pública conserve su fuente. CA-1 se mide en `main`, no en `body`.
- Tokens en `@theme` y `--font-ui` en `@theme inline`. Controles a 40 px de alto y botón pequeño `.btn-sm`.
- Todas las props nuevas son opcionales: `meta`, `tabs`, `description`, `icon`, `stretch`, `dot`, `hideBelow` y `size`. Nuevos `TableLink`, `TabNav` y `AdminTabs`. Solo hay que adaptar 4 botones reducidos y el buscador de contactos.
- No hay cambios en `src/server`, `prisma`, el menú lateral ni la página pública. Implementación en 13 pasos que mantienen la app compilando.

Archivo creado: `docs/specs/2026-10-24-diseno-visual/02-arquitectura.md`
