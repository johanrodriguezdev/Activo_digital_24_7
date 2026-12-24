# Auditoría de diseño — noviembre de 2026

Revisión de la aplicación interna (`src/app/(app)/**` y acceso) con las skills `impeccable` (modo *Operate*), `ui-ux-pro-max` y la guía `DESIGN.md`. Capturas a 1440 px y 390 px con datos de demostración.

## Puntuación

| # | Dimensión | Antes | Después | Hallazgo principal |
|---|---|---|---|---|
| 1 | Accesibilidad | 3 | 3 | Buen foco visible, etiquetas y contraste AA. Sin cambios de fondo necesarios. |
| 2 | Rendimiento | 3 | 3 | Fuente local, sin animaciones costosas. |
| 3 | Tokens y tema | 2 | 3 | Los tokens existían, pero con valores copiados de Stripe; ahora son propios. |
| 4 | Responsive | 3 | 3 | Sin desbordes horizontales en móvil. |
| 5 | Identidad (integridad) | 1 | 3 | Aspecto intercambiable con cualquier SaaS «fintech»; ahora tiene un sistema propio. |
| | **Total** | **12/20** | **15/20** | |

## Veredicto

La app estaba **bien construida pero era genérica**: el detector automático no encontró fallos mecánicos, pero los valores base (índigo `#533afd`, fondo `#f6f9fc`, texto `#0d253d`, malla de degradados) eran los de Stripe. Además, cada pantalla repetía los mismos recursos de plantilla: casilla de icono con degradado junto a cada título, títulos en peso ligero, etiquetas en versalitas y degradados índigo→rubí como decoración.

## Hallazgos y qué se hizo

| Prioridad | Hallazgo | Corrección |
|---|---|---|
| P1 | Paleta y fondo copiados de Stripe: la app «se parece a otra». | Nueva paleta: papel cálido `#f7f6f3`, grafito cálido para textos y bordes, e índigo tinta `#4640a8`, menos eléctrico. El rubí se mantiene solo para «lo siguiente». |
| P1 | Casilla de icono con degradado junto a cada título de página (patrón de plantilla). | Eliminada en `PageHeader`: el título lleva el peso solo. |
| P1 | Títulos y cifras en peso ligero (300): poco firmes y difíciles de escanear. | Figtree en semibold con tracking ajustado para títulos y cifras. |
| P2 | Degradados decorativos: logotipo, avatar, organización, ruta del menú, estados vacíos y acceso. | Todos quitados. El logotipo pasa a grafito con el último peldaño en rubí, y el acceso a un panel grafito con los peldaños en grande. |
| P2 | Etiquetas en versalitas con espaciado (`GENERAL`, `VENTAS`…) que actúan como antetítulos. | Etiquetas en minúscula de frase, en menú, «Crear» y panel. |
| P2 | Dos botones primarios a la vez («Crear» global + acción de la página). | «Crear» pasa a secundario. |
| P2 | Etapas de prospectos con borde superior de color y ceros tan visibles como los valores reales. | Punto de color junto a la etiqueta; las cifras a 0 se muestran atenuadas (también en el panel). |
| P2 | Los selectores salían con fondo gris (Chrome los considera `:read-only`). | Corregido en `globals.css`. |
| P3 | Casillas de icono teñidas de índigo como decoración (atajos, agentes, formularios). | Pasan a gris: el índigo queda para acciones y estado. |
| P3 | Sombras con tinte azul en todas las tarjetas. | La elevación la da el borde; la sombra solo aparece al pasar el ratón sobre tarjetas que son enlaces. |

## Qué se mantiene (funcionaba bien)

- La «ruta a tu primera venta» como motivo propio (logotipo, menú y `RouteSteps`).
- Textos honestos («desconocido», «sin datos»), insignias REAL/TEST/DEMO e «IA simulada».
- Formularios largos con índice lateral y revelación progresiva.
- Foco visible, objetivos táctiles de 40 px y tablas que se adaptan al móvil.

## Segunda ronda (hecha)

1. **Panel (`/dashboard`)**: solo los pendientes con valor ocupan tarjeta; los que están a 0 se resumen en «Al día: …», y si todo está a 0 queda una línea «Nada urgente ahora mismo».
2. **Agentes (`/agentes`)**: la cuadrícula de once tarjetas pasa a una lista agrupada por tramo, con el título del tramo a la izquierda.
3. **Filtros de prospectos**: buscador, etapa y orden a la vista; responsable, temperatura y «vencida» plegados en «Más filtros» con contador de filtros activos.
4. **Azul cobalto** (`#2159d4`) en lugar del índigo para botones y enlaces, a petición del usuario.
5. **Modo oscuro** completo con botón luna/sol; ver «Modo oscuro» en `DESIGN.md`.

## Pendiente

1. **`PRODUCT.md`**: definir con el equipo el público y el tono (`impeccable init`) para que las próximas decisiones de diseño partan de ahí.
2. **Páginas públicas de venta (`/p/…`)**: no se han tocado; tienen sus propios temas y merecen una revisión aparte con `design-taste-frontend`.
