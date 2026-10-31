# Diseño UX/UI: «Lanzar embudo» automático con agentes

Carpeta: `docs/specs/2026-10-25-embudo-automatico/` · Fecha: 2026-10-25 · Entradas: `01-especificacion.md`, `02-arquitectura.md`

Este documento diseña tres pantallas, siempre sobre los componentes que ya existen:

1. El formulario «Lanzar embudo» (`/embudos/nuevo?producto=<id>`), con los dos caminos.
2. La pantalla de progreso del flujo (`/productos/[id]/pagina-ia/[flowId]`).
3. El estado final de esa misma pantalla, con la lista de páginas creadas.

No hacen falta componentes compartidos nuevos ni librerías nuevas. Todo se resuelve con `PageHeader`, `TabNav`, `Card`, `FormSection`, `RadioCardsField`, `FormActions`, `SubmitButton`, `Notice`, `StepList`, `Badge`, `SimulatedBadge` y `LinkButton`, con Tailwind 4 y lucide-react, tal como fija la arquitectura (§2).

---

## 1. Diagnóstico

Capturas revisadas:
- `capturas-antes/`: ficha del producto, formulario actual y listado de embudos.
- `capturas-ux/` (de esta revisión):
  - `escritorio_…pagina_ia_cmvo27pfu…png`: flujo terminado;
  - `escritorio_…pagina_ia_cmvo27p4q…png`: flujo esperando aprobación;
  - `movil_…pagina_ia_cmvo27pfu…png`: flujo terminado, a 390 px;
  - `escritorio_/movil_embudos_nuevo_producto_…png`: formulario actual.

| # | Dónde | Problema observado | Consecuencia |
|---|---|---|---|
| D-1 | `/embudos/nuevo?producto=…`, escritorio y móvil | La IA está al final del formulario, en «Redacción con IA (opcional)», con el interruptor apagado. Lo primero que se ve son 6 tarjetas, y después nombre, direcciones, oferta, enlace de pago, campaña y tono. | El camino que la persona espera (que los agentes lo hagan) es el último y el menos visible. El formulario invita a escribir a mano. |
| D-2 | Mismo formulario, tarjetas de plantilla | Cada tarjeta lleva una tercera línea `text-xs` con todas las direcciones (`Captación (Captación, /guia-de-cafe-…-registro) → …`), de 2 a 4 líneas. El tipo de página se repite («Captación (Captación, …)»). | Mucha densidad y ruido. En el camino automático las direcciones las genera `freeSlug`, así que esa información no ayuda a decidir. |
| D-3 | Mismo formulario, tarjeta «Captación → Venta → Gracias» | La insignia «Recomendada para digital» salta a una segunda línea solo en esta tarjeta, porque el título es más largo. En las demás queda junto al título. | La alineación cambia entre tarjetas vecinas de la misma fila. |
| D-4 | Formulario a 390 px (`movil_embudos_nuevo…`) | La página mide unos 3.160 px de alto. Las seis tarjetas, con las direcciones partidas en 4 líneas, ocupan más de dos pantallas antes del primer campo. | Mucho desplazamiento para una decisión que, en el camino automático, es una sola: el tipo de embudo. |
| D-5 | Flujo terminado (`escritorio_…cmvo27pfu…`) | El aviso verde solo ofrece «Abrir la página en el editor» y «Vista completa». En un embudo de 3 páginas no hay forma de llegar desde aquí a la captación ni a la de gracias. | Falta el resultado principal: qué se creó y dónde editarlo. |
| D-6 | Cabecera del flujo | El título es siempre «Embudo con IA», aunque el flujo haya creado una sola página (flujos antiguos). En ningún sitio se ve el tipo de embudo ni quién lo eligió. | Sin contexto: la persona no puede comprobar que se respetó su elección. |
| D-7 | Flujo en móvil (`movil_…cmvo27pfu…`) | En `StepList`, el enlace «Ver ejecución» pasa a una línea propia (`max-sm:basis-full`), entre las insignias y el mensaje, y el mensaje queda separado de su título. | Se lee peor y el orden visual no es el lógico (título → mensaje → enlace). |
| D-8 | Flujo esperando aprobación (`escritorio_…cmvo27p4q…`) | La línea que une los pasos es verde de «Embudo» (Omitido) a «Diseño» (Pendiente), aunque la aprobación anterior aún está en espera. | Da a entender que el flujo avanzó más de lo real. Es menor y está en un componente compartido (ver §5.4). |
| D-9 | Ficha del producto (`capturas-antes/escritorio_productos_…`) | Hay dos botones que compiten: «Crear embudo con IA» (secundario) y «Lanzar embudo» (principal). El principal no usa IA. | Es la causa de la queja. La unificación queda fuera de alcance (especificación §5), pero este diseño hace que «Lanzar embudo» lleve a la IA por defecto. |

Nota sobre las capturas de página completa: la barra `FormActions` («Todo se crea en borrador» + «Crear embudo») aparece a media altura, y el menú lateral se corta a 900 px. **Ocurre por la captura** (`sticky` respecto a la ventana de 900 px), no es un fallo de la interfaz. En el navegador la barra queda fija abajo.

---

## 2. Principios de esta iteración

1. **Lo automático primero y una sola decisión.** En el camino de IA solo se pide el tipo de embudo. El resto lo deciden los agentes o se configura después, como indica S-7.
2. **Honestidad visible.** «IA simulada», «elegido por ti / recomendado por la IA», la pausa de aprobación y «Todo queda en borrador» se dicen siempre con texto, nunca solo con color. Cuando falta un dato, se muestra «—» o «desconocido».
3. **Misma gramática que el flujo actual.** Se reutilizan los mismos avisos (`Notice`), la misma lista de pasos (`StepList`), las mismas insignias y los mismos botones. No hay barras de progreso animadas, porcentajes, confeti ni iconos decorativos nuevos.
4. **Densidad cómoda y un solo acento.** Texto de 13–14 px, superficies blancas sobre `bg-app` y `brand-600` solo para la acción principal y la selección. Los estados usan los tonos que ya existen (azul, ámbar, verde, rojo y violeta para la IA simulada).
5. **El resultado es el protagonista al terminar.** La lista de páginas creadas, con «Editar» y «Vista completa», se muestra antes que el historial de pasos.

---

## 3. Tokens

No se crean tokens nuevos: todos los de esta tabla ya existen en `globals.css` y `ui.tsx`.

| Token | Valor / clase Tailwind 4 | Uso |
|---|---|---|
| Fondo de la app | `bg-app` (#f8fafc) | Página |
| Superficie | `.surface` = `rounded-card border border-line bg-white shadow-card` | `Card`, la tarjeta de páginas y `DecisionCard` |
| Acento | `brand-600` (botón principal y radio marcado), `brand-700` (enlaces), `brand-50/70` + `ring-brand-500` (tarjeta seleccionada) | Una sola acción principal por pantalla |
| Texto principal | `text-slate-900` | Títulos y valores |
| Texto secundario | `text-slate-600` (descripciones) y `text-slate-500` (meta, ayudas) | Contraste AA sobre blanco (slate-500 ≈ 4,8:1) |
| Bordes internos | `border-slate-200/80` | Separadores de cabecera y filas |
| Estados | `Badge` con `tone` `gray`, `blue`, `yellow`, `green`, `red` y `purple`, con `dot` para los estados | Pasos, páginas e IA simulada |
| Título de página | `text-2xl/8 font-semibold tracking-tight` (`PageHeader`) | — |
| Título de tarjeta | `text-base/6 font-semibold` (`Card`) | — |
| Título de sección o fila | `text-sm/5 font-semibold text-slate-900` | `FormSection` y filas de páginas |
| Cuerpo | `text-sm/6 text-slate-600` (descripción) y `text-[13px]/5` (mensajes) | — |
| Meta | `text-xs/5 text-slate-500` | Paso N, ayudas |
| Espaciado | `p-5` en las tarjetas; `gap-6` entre secciones del formulario; `gap-4` entre tarjetas; `gap-2.5` entre tarjetas de opción; `py-3.5` en las filas de lista | — |
| Radios | `rounded-card` (12 px) en las superficies; `rounded-xl` en las tarjetas de opción; `rounded-lg` en los controles; `rounded-full` en las insignias | — |
| Sombras | `shadow-card` en las superficies; `shadow-xs` en las tarjetas de opción | Sin sombras nuevas |
| Iconos | lucide, `strokeWidth={ICON_STROKE}` (1,75), `h-4 w-4`, `aria-hidden` | `Sparkles` solo en el botón «Lanzar con IA» y en la cabecera del flujo, como ya hace «Crear embudo con IA» |
| Alturas | `.btn` 40 px; `btn-sm` 32 px en escritorio y 40 px en móvil; `TabNav` `h-10` | Objetivos táctiles |

---

## 4. Formulario «Lanzar embudo» (`/embudos/nuevo?producto=<id>`)

### 4.1 Anatomía (camino de IA, por defecto)

```
PageHeader
  back: «Embudos»
  title: Lanzar «<producto>»
  description: (ver textos)
  actions: «Cambiar de producto» (enlace, como hoy)
  tabs: TabNav label="Cómo crear el embudo" fade
        [Crear con agentes de IA (recomendado)] [Crear páginas para completar a mano]
Card
  ActionForm → startSalesPageFlowAction
    FormSection «Tipo de embudo» (columns=1)
      RadioCardsField name="funnelTemplate"
    FormSection «Qué harán los agentes» (columns=1)
      Lista ordenada de 5 pasos + línea de la oferta + línea de coste
    FormActions hint="Todo queda en borrador. Nada se publica ni se envía."
      SubmitButton «Lanzar con IA»
```

**Textos**
- **Descripción del `PageHeader` en modo IA:** «Paso 2 de 2. Elige el tipo de embudo y los agentes preparan la oferta, el diseño y el texto de cada página. Una persona aprueba la oferta antes de escribir las páginas de venta.»
- **Descripción en modo manual:** la actual, sin cambios.

**Pestañas.** Se pasan por la prop `tabs` del `PageHeader`, que ya existe y sitúa la `TabNav` a todo el ancho con `mt-5`. Así el cambio de camino se lee como navegación de la página y no como un campo más del formulario. Las pestañas son enlaces (`?modo=manual`), como decide la arquitectura: funcionan sin JS y conservan el modo con «Atrás».

### 4.2 Tarjetas de tipo de embudo

```tsx
<FormSection title="Tipo de embudo" description="Define qué páginas se crean y en qué orden. Los agentes diseñan y redactan cada una." columns={1}>
  <RadioCardsField
    hideLegend
    name="funnelTemplate"
    legend="Tipo de embudo"
    defaultValue={templates[0]?.template.key}
    gridClassName="sm:grid-cols-2 sm:[&>label:last-child]:col-span-2"
    options={[...templates.map(...), aiOption]}
  />
</FormSection>
```

**Anatomía de cada opción** (`RadioCardOption`)
- **`title`:** solo `t.name` («Captación → Venta → Gracias»). La insignia **ya no va en el título**, lo que corrige D-3.
- **`description`:** `t.description`, el texto breve que ya existe, de una o dos líneas. Por ejemplo, «Recurso gratuito, después la oferta y una página de confirmación de compra.».
- **`meta`:** una fila con la insignia y el número de páginas, en lugar de las direcciones (corrige D-2):
  ```tsx
  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
    {recommended
      ? <Badge tone="green">Recomendado para {tipo}</Badge>
      : <span className="text-slate-500">No es el recomendado para un producto {tipo}</span>}
    <span aria-hidden className="text-slate-300">·</span>
    <span>{t.steps.length} {t.steps.length === 1 ? "página" : "páginas"}</span>
  </span>
  ```
  `{tipo}` es `label("productType", product.type).toLowerCase()`. «No es el recomendado» se escribe en texto gris, sin tono de alarma: elegirlo está permitido (CA-11).

**Opción final, «Que la IA recomiende el tipo»**
- Es la última opción y ocupa las dos columnas desde `sm`, gracias a `sm:[&>label:last-child]:col-span-2` en `gridClassName`, sin tocar el componente.
- `value: ""`.
- `title: "Que la IA recomiende el tipo"`.
- `description: "El recomendador elige según el tipo de producto y la oferta aprobada. Verás su justificación en el progreso."`.
- `meta`: `<Badge tone="gray">La IA elige</Badge>`.

**Orden y selección por defecto.** Primero las recomendadas y después las demás: es el orden que ya da `funnelTemplatesFor`. La opción de IA va al final. Por defecto queda marcada la primera recomendada, para que la elección sea explícita (CA-1).

**Estados de la tarjeta** (todos vienen de `RadioCardsField`; no se añade nada)

| Estado | Clases existentes |
|---|---|
| Normal | `rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs` |
| Hover | `hover:border-brand-300 hover:bg-brand-50/40` |
| Seleccionada | `has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50/70 has-[:checked]:ring-1 has-[:checked]:ring-brand-500`, más el punto blanco del radio relleno: **la forma cambia, no solo el color** |
| Foco visible | `has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500` |
| Error | Mensaje rojo bajo el grupo con `CircleAlert` (p. ej. «Elige un tipo de embudo de la lista.», CA-5). El valor elegido se conserva. |
| Deshabilitado | No aplica: sin permiso no se muestra el camino. |

### 4.3 Bloque «Qué harán los agentes»

Es información estática, sin estados de progreso, para no confundirlo con la pantalla del flujo.

```tsx
<FormSection title="Qué harán los agentes" description="Se ejecuta en segundo plano. Puedes cerrar la pantalla y volver cuando quieras." columns={1}>
  <ol className="flex flex-col divide-y divide-slate-200/80 rounded-xl border border-slate-200 text-[13px]/5">
    {PASOS.map((p, i) => (
      <li key={p.title} className="flex gap-3 px-3.5 py-2.5">
        <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs/5 font-medium text-slate-600 tabular-nums">{i + 1}</span>
        <p className="min-w-0 text-slate-600"><span className="font-medium text-slate-900">{p.title}.</span> {p.text}</p>
      </li>
    ))}
  </ol>
  {/* línea de la oferta y línea de coste */}
</FormSection>
```

Pasos (los textos salen de la especificación):
1. **Oferta.** «El estratega propone el ángulo de venta con los datos del producto: titular, promesa, público y objeciones.»
2. **Aprobación.** «Una persona propietaria o administradora aprueba la oferta. El flujo se detiene hasta entonces.»
3. **Embudo.** «El recomendador confirma el tipo elegido y explica para qué sirve cada paso.»
4. **Diseño.** «El diseñador elige la estructura de cada página. El estilo visual es común a todo el embudo.»
5. **Redacción y revisión.** «El copywriter escribe cada página y el revisor marca las afirmaciones sin respaldo.»

Debajo de la lista, dos líneas en `text-xs/5 text-slate-500`, cada una con un icono `Info` de `h-3.5 w-3.5` (`flex items-start gap-1.5`):
- **Oferta.**
  - Si existe `approved`: «Se usará la oferta aprobada «<nombre>»: no hará falta aprobar.»
  - Si no: «Este producto no tiene una oferta aprobada: el flujo se detendrá para que la apruebes.»

  Los datos ya los carga `listOfferOptions`.
- **Coste.** «Consume presupuesto de IA: como máximo 2 ejecuciones más 3 por página. El coste depende de tu proveedor y de su tarifa.»
  - La regla sale de §5 de la arquitectura: estratega + recomendador + (diseño + redacción + revisión) × páginas.
  - **No se muestran importes**: son desconocidos hasta ejecutar.

### 4.4 Barra de acciones

```tsx
<FormActions hint="Todo queda en borrador. Nada se publica ni se envía.">
  <SubmitButton pendingText="Lanzando…">
    <Sparkles aria-hidden className="h-4 w-4" strokeWidth={ICON_STROKE} />
    Lanzar con IA
  </SubmitButton>
</FormActions>
```

| Estado | Comportamiento |
|---|---|
| Normal | `btn btn-primary` (brand-600) |
| Hover / activo | Los de `.btn-primary` en `globals.css` |
| Foco visible | Contorno global de 2 px `brand-600`, con `outline-offset: 2px` |
| Cargando | `disabled` + `aria-busy`, `Loader2` girando y «Lanzando…». Evita el doble envío; además, el servicio ya es idempotente con el bloqueo por producto. |
| Error de acción | El mensaje global de `ActionForm` (p. ej. de permisos, CA-2) aparece sobre la barra, como en el resto de formularios. |
| Éxito | Redirige a la pantalla del flujo. |

### 4.5 Estado «flujo en curso» (CA-4)

Sustituye al formulario dentro del `Card`. Las pestañas siguen visibles, para poder ir al camino manual.

```tsx
<Notice tone="yellow" title="Ya hay un flujo en curso para este producto">
  Estado: {label("salesPageFlowStatus", activeFlow.status).toLowerCase()}. No se creará otro ni se cambiará su tipo de embudo.
  <div className="mt-3 flex flex-wrap gap-2 max-sm:[&_.btn]:w-full">
    <LinkButton href={`/productos/${product.id}/pagina-ia/${activeFlow.id}`} className="no-underline!">Ver el flujo en curso</LinkButton>
  </div>
</Notice>
```

El estado se escribe con palabras. El tono ámbar y el icono `TriangleAlert` lo refuerzan, pero no lo sustituyen.

### 4.6 Otros estados del formulario

| Caso | Qué se ve |
|---|---|
| Sin `ai:run` o sin `data:write` | No hay `TabNav`, solo el formulario manual de hoy. No se añade ningún aviso de bloqueo: la pantalla funciona igual que antes. |
| Producto archivado | No aparece el camino de IA (especificación §4.A.1). Encima del formulario manual va `Notice tone="blue"`: «Este producto está archivado: los agentes no pueden lanzar un embudo con él.» |
| Sin productos o sin producto elegido | Igual que hoy (`EmptyState` y el selector del paso 1). |
| Modo manual | El formulario actual, sin cambios. La ayuda de «Redactar todas las páginas con IA al crearlas» añade: «Para que los agentes creen también la oferta y el diseño, usa «Crear con agentes de IA».», con «Crear con agentes de IA» como enlace a `?producto=<id>`. |

### 4.7 Antes / después (escritorio, 1440 px)

```
ANTES                                                DESPUÉS (modo IA)
< Embudos                                            < Embudos
Lanzar «Guía de café…»          Cambiar de producto  Lanzar «Guía de café…»            Cambiar de producto
Paso 2 de 2. Se crean todas las páginas…             Paso 2 de 2. Elige el tipo y los agentes preparan…
┌───────────────────────────────────────────┐        Crear con agentes de IA (recomendado) │ Crear páginas para completar a mano
│Plantilla   (o) Captación → Gracias [Rec.] │        ══════════════════════════════════════
│            ( ) Captación → Venta → Gracias│        ┌──────────────────────────────────────────────┐
│                [Recomendada para digital] │        │Tipo de embudo  (o) Captación → Gracias        │
│            Captación (Captación, /guia-…  │        │                    Consigue contactos con…    │
│            -registro) → Venta (Venta, …   │        │                    [Recomendado p. digital]·2 │
│            … ×6 tarjetas con direcciones  │        │                ( ) Captación → Venta → Gracias│
│Datos del embudo  Nombre*  Base*           │        │                    Recurso gratuito, después… │
│                  Oferta   Enlace de pago  │        │                    [Recomendado p. digital]·3 │
│                  Descripción interna      │        │                …   ( ) Producto físico → Gracias
│Campaña (opc.)    Canal    Audiencia       │        │                    No es el recomendado… · 2  │
│Redacción con IA  [ ] Redactar con IA      │        │                ( ) Que la IA recomiende el tipo (2 col.)
│                  Tono                     │        │Qué harán       1 Oferta. El estratega…        │
│                                           │        │los agentes     2 Aprobación. Una persona…     │
│           Todo se crea en borrador. [Crear embudo]│                3 Embudo · 4 Diseño · 5 Redacción y revisión
└───────────────────────────────────────────┘        │                ⓘ Este producto no tiene oferta aprobada…
                                                     │                ⓘ Consume presupuesto de IA: como máximo…
                                                     │Todo queda en borrador…        [✦ Lanzar con IA] │
                                                     └──────────────────────────────────────────────┘
```

---

## 5. Pantalla de progreso del flujo (`/productos/[id]/pagina-ia/[flowId]`)

Se conserva la estructura de hoy: `PageHeader` → aviso de estado (`StatusPanel`) → rejilla `lg:grid-cols-[minmax(0,1fr)_20rem]` con «Progreso» y «Detalles». Solo se añade lo que pide la especificación.

### 5.1 Cabecera

- **Título.**
  - Con embudo, o con el paso `funnel` en uso: `Embudo con IA · <funnelName>`, igual que hoy.
  - Flujos antiguos de una sola página (paso `funnel` SKIPPED y sin `funnelId`): «Página de venta con IA». Corrige D-6.
- **Meta.** Sin cambios: estado con punto, «IA simulada», fechas y «Se actualiza solo».
- **Acción.** «Cancelar» (`ghost`, con confirmación), sin cambios.
- **Aviso `?existente=1`.** Va encima del `StatusPanel`, con `mb-4`:
  `Notice tone="blue"`: «Ya había un flujo en curso para este producto: no se creó otro ni se cambió su tipo de embudo.».

### 5.2 Aviso de estado (`StatusPanel`) por estado

| Estado | Componente | Título | Cuerpo y acción |
|---|---|---|---|
| QUEUED | `Notice blue` | «En cola» | Texto de hoy. Si es un relevo (hay pasos ya completados): «El flujo continúa en otra tarea para no superar el tiempo máximo. Necesita el proceso de trabajo en marcha.» |
| RUNNING | `Notice blue` | «Trabajando: <paso>» | Si el `message` del paso actual empieza por «Página », se muestra en una línea propia: **«Página 2 de 3: «Venta»…»** (`font-medium tabular-nums`). Debajo, «Puedes cerrar esta pantalla; el flujo sigue en segundo plano.» |
| WAITING_APPROVAL | `DecisionCard` | «Revisa y aprueba la oferta» | El subtítulo pasa a «Las páginas del embudo solo se diseñan y redactan con una oferta aprobada por una persona.» El resto no cambia: «Editar la oferta» y «Aprobar oferta y continuar». Quien no puede aprobar ve «Esperando la aprobación de un propietario o administrador.». |
| Oferta aprobada sin reanudar | `Notice green` dentro de `DecisionCard` | «Oferta aprobada» | Texto de hoy + **«Reanudar»** (primario). |
| Interrumpido | `Notice yellow` | «El flujo se interrumpió» | Texto de hoy + «Reanudar». |
| FAILED | `Notice red` (`role="alert"`) | «El flujo se detuvo en <paso>» | `flow.error` («Gracias: <motivo>»), o «desconocido» si falta, más una nota según el paso y «Reanudar» (ver abajo). |
| SUCCEEDED | Ver §6 | | |
| CANCELLED | `Notice blue` | «Flujo cancelado» | Sin cambios. |

**Nota de FAILED según el paso** (`text-[13px]/5`, en el mismo cuerpo, antes del botón). Explica qué repetirá «Reanudar» y se basa en el comportamiento descrito en la arquitectura (§5):
- `design`: «Al reanudar se repite el diseño de todas las páginas. No se creó ninguna página.»
- `copy`: «Al reanudar se continúa con las páginas que faltan por redactar.»
- Resto de pasos: sin nota.

### 5.3 Tarjeta «Progreso»

- Mismo `StepList`, con los 6 pasos.
- El mensaje de cada paso es el `message` del servicio, que ya trae:
  - «Tipo elegido por una persona: «…».» en PENDING;
  - «Embudo «…» (elegido por ti): Captación → Venta → Gracias. No es el tipo recomendado…» en `funnel`;
  - «Página N de M: «…»…» en RUNNING;
  - «3 páginas creadas en borrador: …» al terminar.
- Los errores por paso usan la caja roja que ya existe, con `CircleAlert` y el prefijo «Error:» solo para lectores de pantalla.
- «IA simulada» en cada paso ejecutado, como hoy.
- El texto «Página N de M» **no se acompaña de una barra de progreso**: un texto exacto es más honesto que una barra que avanzaría a saltos.

### 5.4 Tarjeta «Detalles»

Se añade una fila nueva **después de «Oferta»**:

```tsx
<Detail term="Tipo de embudo">
  {flow.funnelTemplateName ?? "—"}
  {flow.funnelTemplateSource ? (
    <span className="text-slate-500"> · {flow.funnelTemplateSource === "user" ? "elegido por ti" : "recomendado por la IA"}</span>
  ) : null}
</Detail>
```

- «Página principal» se conserva.
- «Proveedor de IA» sigue mostrando «Simulado», «Real» o «desconocido».

**Mejoras opcionales en componentes compartidos.** La arquitectura no las exige; se pueden dejar para otra iteración.
- **D-7.** En móvil, mover el enlace «Ver ejecución» de `StepList` debajo del mensaje: renderizarlo después del bloque `message` con `mt-1`, y no dentro de la fila del título cuando `max-sm`.
- **D-8.** Pintar en verde la línea de unión solo si **todos** los pasos anteriores, incluido el actual, están terminados.

### 5.5 Antes / después (esperando aprobación, escritorio)

```
ANTES                                               DESPUÉS
Embudo con IA                            Cancelar   Embudo con IA                                   Cancelar
[Esperando aprobación] [IA simulada] Iniciado …     [Esperando aprobación] [IA simulada] Iniciado …
┌ ⌛ Revisa y aprueba la oferta ─────────────────┐   ┌ ⌛ Revisa y aprueba la oferta ──────────────────┐
│ La página solo se redacta con una oferta…     │   │ Las páginas del embudo solo se diseñan y…      │
│ Propuesta de valor · Segmento · Precio        │   │ Propuesta de valor · Segmento · Precio         │
│              [Editar la oferta] [Aprobar…]    │   │              [Editar la oferta] [Aprobar…]     │
└───────────────────────────────────────────────┘   └────────────────────────────────────────────────┘
┌ Progreso ─────────────────┐ ┌ Detalles ──────┐    ┌ Progreso ──────────────────┐ ┌ Detalles ──────────┐
│ ✓ Oferta  [IA simulada]   │ │ Producto       │    │ ✓ Oferta [IA simulada]     │ │ Producto           │
│ ⌛ Aprobación              │ │ Oferta         │    │ ⌛ Aprobación               │ │ Oferta             │
│ – Embudo  Omitido         │ │ Página         │    │ ○ Embudo  Pendiente        │ │ Tipo de embudo     │
│ ○ Diseño                  │ │ Proveedor de IA│    │   Tipo elegido por una     │ │ Captación → Venta →│
│ ○ Redacción               │ │ …              │    │   persona: «Captación →…». │ │ Gracias · elegido  │
│ ○ Revisión                │ │                │    │ ○ Diseño ○ Redacción ○ Rev.│ │ por ti             │
└───────────────────────────┘ └────────────────┘    └────────────────────────────┘ └────────────────────┘
```

Con el flujo en marcha, el aviso azul dice:

```
ⓘ Trabajando: Diseño
  Página 2 de 3: «Venta»…
  Puedes cerrar esta pantalla; el flujo sigue en segundo plano.
```

---

## 6. Pantalla final: páginas creadas

### 6.1 Aviso de éxito (embudo)

- `Notice tone="green"`, título «Embudo creado en borrador · {N} páginas».
- Cuerpo: el texto de hoy («Sus páginas están redactadas y enlazadas. Antes de solicitar la publicación: pon el enlace de pago, confirma los valores estimados por la IA y revisa los avisos. Los agentes no publican.»).
- Acción: **una sola**, «Abrir el embudo» (primario). «Editar la página principal» y «Vista completa» pasan a la lista de páginas, para no duplicar acciones.
- En flujos de una sola página (sin `funnelId`), el aviso queda **exactamente como hoy**.

### 6.2 Tarjeta «Páginas del embudo» (nueva, a todo el ancho)

Va entre el aviso y la rejilla Progreso/Detalles, con `mb-4`. Se muestra con `flow.status === "SUCCEEDED" && flow.pages.length > 0`.

```tsx
<Card title="Páginas del embudo" description="En borrador. Edítalas en el editor; nada se publica sin tu solicitud.">
  <ol aria-label="Páginas del embudo" className="-mx-5 -my-5 divide-y divide-slate-200/80">
    {flow.pages.map((p, i) => (
      <li key={p.id} className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs/5 font-medium text-slate-600 tabular-nums ring-1 ring-slate-200 ring-inset">{i + 1}</span>
          <div className="min-w-0">
            <p className="truncate text-sm/5 font-semibold text-slate-900">
              <span className="sr-only">Paso {i + 1} de {flow.pages.length}: </span>{p.title}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <Badge tone="gray">{label("salesPageKind", p.kind)}</Badge>
              <Badge dot tone="gray">{label("salesPageStatus", p.status)}</Badge>
              <SimulatedBadge simulated={p.simulated} />
            </div>
          </div>
        </div>
        <div className="flex shrink-0 gap-2 max-sm:pl-9 max-sm:[&>.btn]:flex-1">
          <LinkButton size="sm" variant="secondary" href={`/paginas/${p.id}`} className="no-underline!">
            <Pencil aria-hidden className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} />
            Editar<span className="sr-only"> «{p.title}»</span>
          </LinkButton>
          <LinkButton size="sm" variant="ghost" href={`/vista-previa/paginas/${p.id}`} target="_blank" className="no-underline!">
            Vista completa ↗<span className="sr-only"> de «{p.title}» (se abre en otra pestaña)</span>
          </LinkButton>
        </div>
      </li>
    ))}
  </ol>
</Card>
```

**Notas**
- **«Vista completa».** No figura en la arquitectura, pero lo pide este encargo y reutiliza la ruta `/vista-previa/paginas/<id>` que la pantalla ya usa. Solo necesita el `id`, que `flow.pages` ya trae.
- **Etiqueta de estado.** Si `labels.ts` no tiene `salesPageStatus`, se usa la etiqueta del estado de página que ya muestre `/paginas` («Borrador»). No se inventa otro texto.
- **«IA simulada».** Por coherencia con toda la app, la insignia sigue diciendo «IA simulada» (`SimulatedBadge`). Es lo que la especificación llama «Simulado»: no conviene crear un segundo texto para lo mismo.
- **Márgenes.** `-mx-5 -my-5` hace que las filas lleguen al borde de la tarjeta. Es el mismo contrato de relleno `p-5` que ya usa `FormActions`.

**Estados**

| Estado | Comportamiento |
|---|---|
| Hover de fila | Sin efecto: la fila no es un enlace; solo lo son los botones. Así se evitan dos objetivos superpuestos. |
| Hover / foco de botones | Los de `.btn-secondary` y `.btn-ghost`, con contorno de foco global. |
| Vacío (SUCCEEDED con 0 páginas, no debería ocurrir) | La tarjeta no se muestra. En «Detalles», «Embudo» enlaza a la ficha del embudo. |
| Título largo | `truncate` en una línea, con el título completo en el `sr-only` del botón. En móvil se permite partir (`max-sm:whitespace-normal`). |
| FAILED o CANCELLED con páginas ya creadas | **Fuera del alcance de esta iteración.** Se recomienda valorar después mostrar la misma lista con el aviso «El flujo no terminó: algunas páginas pueden conservar texto de guía entre corchetes.». |

### 6.3 Antes / después (terminado, escritorio)

```
ANTES                                                  DESPUÉS
┌ ✓ Página creada en borrador ───────────────────┐     ┌ ✓ Embudo creado en borrador · 3 páginas ─────────────────┐
│ Revisa los avisos…                             │     │ Sus páginas están redactadas y enlazadas. Antes de…      │
│ [Abrir la página en el editor] [Vista completa]│     │ [Abrir el embudo]                                        │
└────────────────────────────────────────────────┘     └──────────────────────────────────────────────────────────┘
┌ Progreso ──────────────┐ ┌ Detalles ─┐               ┌ Páginas del embudo ──────────────────────────────────────┐
│ …                      │ │ …         │               │ En borrador. Edítalas en el editor; nada se publica…     │
                                                       ├──────────────────────────────────────────────────────────┤
                                                       │ (1) Guía de café — registro                              │
                                                       │     [Captación] [• Borrador] [IA simulada]  [✎ Editar] Vista completa ↗
                                                       │ (2) Guía de café — oferta                                │
                                                       │     [Venta] [• Borrador] [IA simulada]      [✎ Editar] Vista completa ↗
                                                       │ (3) Guía de café — gracias                               │
                                                       │     [Gracias] [• Borrador] [IA simulada]    [✎ Editar] Vista completa ↗
                                                       └──────────────────────────────────────────────────────────┘
                                                       ┌ Progreso ─────────────────────┐ ┌ Detalles ───────────────┐
                                                       │ ✓ Oferta … ✓ Revisión         │ │ Tipo de embudo: … · elegido por ti
```

Los títulos de este esquema son ilustrativos: los reales salen de cada `SalesPage.title`.

---

## 7. Responsive

| Ancho | Formulario | Flujo |
|---|---|---|
| **390 px** | `TabNav` en una línea con desplazamiento horizontal y `fade`; la segunda pestaña se ve cortada con degradado, lo que indica que hay más. Las tarjetas van en una columna (`grid-cols-1`) y la opción de IA también. `FormSection` apila el título sobre los campos (`@3xl` no se cumple). La lista de pasos ocupa el ancho completo. `FormActions` queda fija abajo, con el botón a todo el ancho (`max-sm:[&>.btn]:flex-1`) y el texto de ayuda encima. Altura estimada del camino de IA: unos 1.600 px, frente a los 3.160 px de hoy, por quitar las direcciones y los campos. | Cabecera con las fechas en dos líneas, como hoy. `DecisionCard` con los botones apilados a todo el ancho (`max-sm:flex-col-reverse`). «Páginas del embudo»: cada fila en columna, con los botones debajo del texto (`max-sm:pl-9` los alinea con el título) repartidos al 50 % (`flex-1`) y de 40 px de alto (`btn-sm` en móvil). «Detalles» va debajo de «Progreso». |
| **768 px** | Las tarjetas pasan a 2 columnas (`sm:grid-cols-2`), con la opción de IA a todo el ancho. `FormSection` sigue apilado mientras el contenedor no llegue a `@3xl` (48 rem). | La rejilla sigue en una columna (`lg` no se cumple). «Detalles» en 2 columnas (`md:max-lg:grid-cols-2`, ya existe). Filas de páginas en una línea (`sm:flex-row`). |
| **1440 px** | `FormSection` con la columna lateral de 14 rem y las tarjetas en 2 columnas. El contenido queda dentro del ancho actual del `Card`. | Rejilla `minmax(0,1fr) 20rem`. «Páginas del embudo» a todo el ancho, encima. |

Comprobación de desbordamiento a 390 px (R-11):
- `Notice` usa `min-w-0 flex-1`.
- Las insignias tienen `whitespace-nowrap`, pero van en contenedores `flex-wrap`.
- Los títulos de página usan `truncate` o se parten.
- Los nombres de embudo con flechas («Captación → Venta → Gracias») caben en 300 px a 14 px.

---

## 8. Accesibilidad

- **Contraste AA.**
  - Texto secundario `slate-500` sobre blanco: unos 4,8:1. `slate-600`: unos 7,5:1.
  - Insignias: `emerald-700/emerald-50`, `amber-800/amber-50`, `violet-700/violet-50` y `slate-700/slate-100`, todas por encima de 4,5:1.
  - Botón principal: blanco sobre `brand-600`, unos 6,3:1.
  - No se usa `slate-400` para texto (solo para iconos decorativos).
- **Foco visible.**
  - Contorno global de 2 px `brand-600`.
  - Tarjetas de opción: `ring-2 ring-brand-500` cuando el radio tiene el foco.
  - Pestañas: `focus-visible:outline-offset-[-2px]`.
  - El orden de tabulación sigue el orden visual: pestañas → tarjetas (con flechas dentro del grupo de radios nativos) → «Lanzar con IA».
- **Teclado.** Los dos caminos son enlaces de una `nav` con `aria-label="Cómo crear el embudo"` y `aria-current="page"` en el activo. Los tipos de embudo son radios nativos dentro de un `fieldset` con `legend` «Tipo de embudo» (oculta a la vista con `sr-only`).
- **Objetivos táctiles de 40 px en móvil.**
  - `.btn` y `btn-sm` miden 40 px en móvil, y las pestañas `h-10`.
  - Las tarjetas de opción miden más de 40 px, y toda la tarjeta es la etiqueta.
  - «Ver ejecución» ya tiene `min-h-10` en móvil.
- **`aria-*` necesarios.**
  - Región viva `aria-live="polite"` (ya existe). Su resumen debe incluir el progreso de página cuando lo hay, por ejemplo «Paso 4 de 6, Diseño: en ejecución. Página 2 de 3: «Venta».». Para no saturar al lector, solo cambia cuando cambia ese texto.
  - `StepList`: `aria-current="step"` en el paso actual (ya existe).
  - Lista de páginas: `<ol aria-label="Páginas del embudo">`, con «Paso N de M:» solo para lectores de pantalla.
  - Botones de fila con nombre único: «Editar «<título>»» y «Vista completa de «<título>» (se abre en otra pestaña)».
  - `Notice` roja con `role="alert"`; el resto con `role="status"` (ya existe).
  - `SubmitButton` con `aria-busy` mientras envía.
- **No depender solo del color.**
  - Los estados de paso combinan icono, forma y texto («Completado», «Fallido»…).
  - «Recomendado» y «No es el recomendado» se dicen con texto.
  - La tarjeta seleccionada cambia el borde y el punto del radio.
  - «IA simulada», «elegido por ti» y «recomendado por la IA» son texto.
  - Los errores llevan el prefijo «Error:» para lectores de pantalla.
- **Movimiento.** Solo el giro del indicador de paso en curso (ya existe) y el punto de «Se actualiza solo», con `motion-safe:`. Nada más se anima.

---

## 9. Resumen de cambios de interfaz (para implementar)

| Archivo | Cambio visual |
|---|---|
| `src/app/(app)/embudos/nuevo/page.tsx` | `tabs={<TabNav label="Cómo crear el embudo" fade items=[…] />}` en `PageHeader` cuando `canAgents`. Descripción por modo. Nota de enlace en la ayuda de «Redactar con IA». |
| `src/app/(app)/embudos/nuevo/agents-launch.tsx` (nuevo) | §4.2 a §4.5: tarjetas con insignia en `meta` y número de páginas, opción de IA a 2 columnas, bloque «Qué harán los agentes», línea de oferta y de coste, «Lanzar con IA» con `Sparkles`, aviso de flujo en curso. |
| `src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx` | Aviso `?existente=1`. Título de flujo de una sola página. «Página N de M» en el aviso RUNNING y en la región viva. Nota de «Reanudar» según el paso. Subtítulo de `DecisionCard`. Fila «Tipo de embudo». Aviso de éxito con una sola acción. Tarjeta «Páginas del embudo» con «Editar» y «Vista completa». |
| Componentes compartidos | Sin cambios obligatorios. Opcionales: D-7 y D-8 (§5.4). |
