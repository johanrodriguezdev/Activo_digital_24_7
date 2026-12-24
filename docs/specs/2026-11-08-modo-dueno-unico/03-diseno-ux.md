# Diseño UX/UI: modo dueño único

Fecha: 2026-11-08 · Paso 3 (diseño visual) · Entrada: [`01-especificacion.md`](./01-especificacion.md) (§4.6, CA-18 a CA-20) y [`02-arquitectura.md`](./02-arquitectura.md) (§6) · Sistema visual: [`DESIGN.md`](../../../DESIGN.md) · Referencia de formato: [`../2026-11-07-dropi-descubrir-productos/03-diseno-ux.md`](../2026-11-07-dropi-descubrir-productos/03-diseno-ux.md)

Pantallas: `/admin` (tarjeta nueva), `/aprobaciones` (insignia, pestaña, estado vacío), `/cuenta` (dos filas) y, como opción, el selector de organización de la barra lateral.

---

## 0. Método y límites

- **No se tomaron capturas.** `.local/capturas/capturar.mjs` no existe en el repositorio (igual que en la spec de Dropi, §0). El diagnóstico se basa en el código de `src/app/(app)/admin/page.tsx`, `aprobaciones/page.tsx`, `src/components/ui.tsx`, `form.tsx`, `shell/sidebar.tsx` y `shell/topbar.tsx`.
- **Pendiente para la implementación:** revisar `/admin` y `/aprobaciones` a 390, 768 y 1440 px, en claro y en oscuro, con 1 y con 2 miembros (§8).
- Sin componentes compartidos nuevos ni colores nuevos (arquitectura §1: no se tocan `ui.tsx`, `form.tsx` ni `globals.css`).

---

## 1. Diagnóstico

| # | Problema | Dónde | Decisión |
|---|---|---|---|
| D-1 | `CheckboxField` no admite `disabled`. Con el interruptor principal apagado, los cuatro de abajo parecerían activos. | `form.tsx` l. 373 | No se deshabilitan (se perdería el envío del campo oculto). Se **atenúan con CSS** cuando el principal está apagado (`group-has-*`, §4.1) y su texto lo dice. |
| D-2 | El estado del modo tiene **cuatro** casos (activo, desactivado, sin efecto por N miembros, sin efecto por rol) y solo se comunicaban con avisos sueltos. | arquitectura §6 | Una **línea de estado** fija en la cabecera de la tarjeta: insignia + frase (§4.1). Los `Notice` solo explican el porqué. |
| D-3 | El encargo pide el tope **«con lo gastado este mes»**, pero `getSoleOwnerSettings` devuelve `SoleOwnerMode`, sin el acumulado. | arquitectura §3.7 y §5 paso 5 | **Dependencia para Arquitectura:** `getSoleOwnerSettings` añade `spentThisMonthCop: Decimal`, calculado con la misma función interna `spentThisMonthCop` (sin duplicarla). |
| D-4 | En `/aprobaciones` una autoaprobada mostraría dos insignias de estado («Aprobada» y «Aprobado automáticamente»). | `aprobaciones/page.tsx` l. 63 | La insignia de estado **se sustituye** por «Aprobado automáticamente» cuando `autoApproved`. |
| D-5 | El texto «Solicitada … por X · Decidida …» no dice quién decidió. En una autoaprobada hay que dejar claro que fue la regla y no un agente. | l. 64–67 | Línea de metadatos: «Decidida {fecha} por la regla del dueño (sole-owner:v1), en nombre de {dueño}». |
| D-6 | Con el modo activo puede haber pendientes (interruptor apagado, tope superado, `refund.issue`…). Sin explicación, parece un fallo del modo. | pestaña Pendientes | `Notice` azul encima de la lista (§5.3). |
| D-7 | La barra superior ya tiene campana, crear, tema y cuenta. Otra insignia ahí compite con la acción de la página. | `topbar.tsx` | Indicador **solo de texto** en el subtítulo del selector de organización (§6). No usa el rubí (`DESIGN.md` l. 18). |

---

## 2. Principios

1. **El estado se lee en una línea.** Antes de cualquier interruptor, la tarjeta dice si el modo está aplicándose ahora mismo y por qué no.
2. **Quién decidió, siempre visible.** Toda aprobación automática nombra la regla (`sole-owner:v1`) y al dueño. Nunca a un agente.
3. **Sin promesas.** No se habla de ahorro de tiempo ni de resultados. Envío y gasto se presentan como «preparado, sin envío ni gasto real conectados» (R-9).
4. **Verde = aprobado, sin acento nuevo.** Se reutilizan `Badge` green/yellow/gray y `Notice`. El rubí no aparece.
5. **Lo mismo que «Publicación».** Mismo `FormSection`, `CheckboxField` y `TextField` que la tarjeta vecina de `/admin`.

---

## 3. Tokens (existentes)

| Uso | Clases |
|---|---|
| Tarjeta | `Card` (`.surface`), icono `UserCheck` |
| Texto título / cuerpo / ayuda | `text-slate-900` / `text-slate-700` / `text-xs/5 text-slate-500` |
| Estado activo | `Badge tone="green" dot` |
| Activado sin efecto | `Badge tone="yellow" dot` |
| Desactivado | `Badge tone="gray" dot` |
| Barra de consumo del tope | pista `h-1.5 rounded-full bg-slate-100`; relleno `bg-brand-600` (< 80 %), `bg-amber-500` (≥ 80 %), `bg-red-600` (100 %) |
| Separación interna | `gap-6` entre secciones (igual que el formulario vecino), `gap-4` entre interruptores |
| Importes | `tabular-nums`, `formatMoney(x, "COP")`. **Nunca** se pasa `null` a `formatMoney` (D-1 de Dropi): sin tope se escribe «Sin tope». |

---

## 4. `/admin`: tarjeta «Modo dueño único»

### 4.1 Anatomía (con `settings:manage`)

```
┌ [UserCheck] Modo dueño único ─────────────────────────────────┐
│ ● Activo   La regla del dueño aprueba en tu nombre lo que     │  ← línea de estado
│            actives abajo.                                     │
│ [Notice amarillo: solo si memberCount > 1]                    │
│ [Notice azul: solo si el miembro único no es OWNER/ADMIN]     │
│                                                               │
│ (●) Activar modo dueño único                                  │
│     Si eres el único miembro, la regla del dueño …            │
│ ── Qué se aprueba automáticamente ──────────────────────────  │
│ (●) Ofertas y borradores de contenido                         │
│ ( ) Publicar páginas                                          │
│ ( ) Enviar mensajes (email o WhatsApp)                        │
│ ( ) Gastar dinero (anuncios)                                  │
│ [Tope de gasto automático al mes (COP)   ______ ]             │
│ Gastado este mes: $ 0 de $ 500.000   ▓░░░░░░░░░               │
│ [Notice azul: envío y gasto aún no conectados]                │
│                                         [Guardar modo]        │
└───────────────────────────────────────────────────────────────┘
```

- `ActionForm action={updateSoleOwnerSettingsAction} className="group/som flex flex-col gap-6"`.
- Línea de estado: `<div className="flex flex-wrap items-start gap-x-3 gap-y-1" role="status">` con `Badge` + `<p className="text-sm/5 text-slate-700">`.
- Sección dependiente: envolver el `FormSection` «Qué se aprueba automáticamente» en  
  `<div className="transition-opacity group-has-[input[name=soleOwnerMode][type=checkbox]:not(:checked)]/som:opacity-50">`. Solo atenúa; los campos siguen enviándose.
- Botón: `SubmitButton` «Guardar modo», `pendingText="Guardando…"`, dentro de `FormActions`. Es la única acción principal de la tarjeta, pero `/admin` ya tiene «Guardar configuración»: ambos `btn-primary` están en tarjetas distintas, lo que es aceptable porque cada formulario es independiente (arquitectura §1). No se unifican.

### 4.2 Textos exactos

**Línea de estado** (calculada con `mode.enabled`, `mode.effective`, `memberCount` y `ownerRole`):

| Caso | Insignia | Frase |
|---|---|---|
| `effective` | «Activo» (green) | «La regla del dueño aprueba en tu nombre lo que actives abajo.» |
| `enabled` y `memberCount > 1` | «Sin efecto» (yellow) | «Activado, pero la organización tiene {N} miembros.» |
| `enabled`, 1 miembro, rol sin `approvals:decide` | «Sin efecto» (yellow) | «Activado, pero tu rol no puede aprobar.» |
| `!enabled` | «Desactivado» (gray) | «Todas las aprobaciones las decide una persona.» |

**Avisos:**
- `Notice tone="yellow" title="El modo dueño único no se aplica"`: «La organización tiene {N} miembros. Todas las aprobaciones las decide una persona. Si vuelve a quedar un solo miembro, el ajuste se aplicará de nuevo.»
- `Notice tone="blue"`: «Tu rol no puede aprobar; el modo no tiene efecto.»
- `Notice tone="blue"` fijo, al final: «Envío de mensajes y gasto en anuncios: la regla está preparada, pero aún no hay envío ni gasto real conectados.»

**Interruptores** (`CheckboxField`, en este orden):

| `name` | Etiqueta | Ayuda |
|---|---|---|
| `soleOwnerMode` | Activar modo dueño único | Si eres el único miembro, la regla del dueño (sole-owner:v1) aprueba en tu nombre las acciones que actives abajo. Todo queda en Aprobaciones y en la auditoría. Los agentes nunca aprueban. |
| `soleOwnerAutoApproveOffers` | Ofertas y borradores de contenido | Aprobar ofertas y cambios de precio de ofertas publicadas. |
| `soleOwnerAutoPublish` | Publicar páginas | Solo actúa si «Exigir aprobación para publicar» está activado; si no, ya se publica directamente. Se siguen comprobando las reglas de publicación (política de privacidad, etc.). |
| `soleOwnerAutoSend` | Enviar mensajes (email o WhatsApp) | Solo a contactos con consentimiento registrado. |
| `soleOwnerAutoSpend` | Gastar dinero (anuncios) | Solo en COP y hasta el tope mensual. Sin tope, no se gasta nada automáticamente. |

`FormSection title="Qué se aprueba automáticamente" description="Lo que dejes apagado sigue pidiendo tu aprobación en Aprobaciones. Reembolsos y cambios de condiciones nunca se aprueban solos." columns={1}`.

**Tope:** `TextField name="soleOwnerSpendCapCop" label="Tope de gasto automático al mes (COP)" type="number" step="0.01" min={0} inputMode="decimal"`, ayuda: «Vacío = sin tope = sin gasto automático. Por encima del tope, la solicitud queda pendiente. El presupuesto de IA en USD se controla aparte, en Límites de IA.»

**Gastado este mes** (debajo del campo; usa el valor guardado, no el escrito):
- Con tope: `<p className="text-xs/5 text-slate-600 tabular-nums">Gastado este mes con aprobación automática: <strong className="font-medium text-slate-900">{gastado}</strong> de {tope}</p>` y la barra (§3) con `role="meter" aria-valuemin={0} aria-valuemax={tope} aria-valuenow={gastado} aria-label="Gasto automático del mes"`.
- Sin tope: «Gastado este mes con aprobación automática: {gastado}. Sin tope: no se aprueba ningún gasto automáticamente.» Sin barra.
- Si el servicio no devuelve el dato (D-3 no resuelto): «Gastado este mes: desconocido.» Nunca «$ 0» inventado.

### 4.3 Estados

| Estado | Comportamiento |
|---|---|
| Normal / hover / foco | Los de `CheckboxField` y `TextField` (anillo `ring-brand-500` con `ring-offset-2` en el interruptor). |
| Principal apagado | Línea «Desactivado»; sección dependiente al 50 % de opacidad, editable. |
| Guardando | `SubmitButton` con «Guardando…» y deshabilitado (comportamiento existente de `ActionForm`). |
| Error de validación (tope < 0, no numérico) | Mensaje de campo de `ActionForm` bajo el tope: «El tope debe ser un importe igual o mayor que 0.»; los interruptores conservan lo marcado (`state.values`). |
| Guardado | Aviso de éxito existente de `ActionForm`: «Modo dueño único guardado.» |
| Sin `settings:manage` | `Notice` «Solo propietarios y administradores pueden cambiar esta configuración.» + línea de estado + `DescriptionList`: Modo dueño único (Activo / Activado, sin efecto ({N} miembros) / Desactivado), Ofertas y borradores (Sí/No), Publicar páginas, Enviar mensajes, Gastar dinero, Tope de gasto automático (importe o «Sin tope (sin gasto automático)»), Gastado este mes. |

### 4.4 Colocación en la rejilla

`grid grid-cols-1 gap-6 xl:grid-cols-2`: orden **Organización y límites → Modo dueño único → Estado de la IA**. En 1440 px las dos primeras quedan lado a lado (ajustes con ajustes) y la de IA pasa abajo.

---

## 5. `/aprobaciones`

### 5.1 Cabecera y pestañas

- Descripción: «Acciones de riesgo alto (precios, condiciones comerciales, publicaciones) que requieren la decisión de un propietario o administrador, salvo en modo dueño único, donde la regla del dueño las aprueba según tus ajustes. Los agentes nunca aprueban.»
- `TabNav`: Pendientes · Aprobadas · **Automáticas** (`?status=AUTO`) · Rechazadas · Canceladas. «Automáticas» va justo después de «Aprobadas». Sin contador (no hay dato de recuento en el servicio).

### 5.2 Fila autoaprobada

```
┌──────────────────────────────────────────────────────────────┐
│ Aprobar oferta «…» v2                         [Ver oferta →] │
│ [Riesgo 3] [⚡ Aprobado automáticamente]                      │
│ Solicitada 08/11 10:02 por Agente · Decidida 08/11 10:02     │
│ por la regla del dueño (sole-owner:v1), en nombre de {dueño} │
│ Nota: Aprobada automáticamente en modo dueño único…          │
└──────────────────────────────────────────────────────────────┘
```

- Sustituye `<Badge dot tone=…>{estado}</Badge>` por `<Badge dot tone="green" title="Regla aplicada: sole-owner:v1">Aprobado automáticamente</Badge>` cuando `a.autoApproved`. El punto + texto evita depender solo del color. Sin icono dentro de `Badge` (no admite icono; el boceto es ilustrativo).
- Metadatos: añadir `· Decidida {formatDateTime(decidedAt)} por la regla del dueño ({a.autoApprovalRule}), en nombre de {nombre del dueño}`. Si falta el nombre: «en nombre del dueño».
- Si la solicitud lleva importe (`amount`, `currency`): `<span className="tabular-nums">· {formatMoney(amount, currency)}</span>` en la misma línea.
- Sin pie de acciones (no está `PENDING`).

### 5.3 Pendientes y estados vacíos

| Caso | Contenido |
|---|---|
| Pendientes, 0 filas, `mode.effective` | `EmptyState icon={BadgeCheck} title="Nada pendiente: el modo dueño único aprueba por ti" description="La regla del dueño aprueba según tus ajustes. Puedes revisar lo aprobado en Automáticas." action={<><LinkButton href="/aprobaciones?status=AUTO" variant="secondary">Ver automáticas</LinkButton><LinkButton href="/admin" variant="ghost">Ajustar el modo</LinkButton></>}` (el segundo solo con `settings:manage`). |
| Pendientes, 0 filas, modo no efectivo | Igual que hoy: «No hay nada pendiente de aprobar». |
| Pendientes, ≥ 1 fila, `mode.effective` | `Notice tone="blue"` encima de la lista: «El modo dueño único está activo. Estas solicitudes siguen pendientes porque su interruptor está apagado, superan el tope de gasto o su tipo nunca se aprueba solo (reembolsos, condiciones).» |
| Automáticas, 0 filas | `EmptyState` «Todavía no hay aprobaciones automáticas», descripción: «Aparecerán aquí cuando la regla del dueño apruebe algo en tu nombre.» |

---

## 6. Indicador del modo activo (opcional, encaja con `DESIGN.md`)

- **Dónde:** subtítulo del selector de organización de la barra lateral (`sidebar.tsx`, `OrganizationSwitcher`), que hoy muestra el rol: `{roleLabel} · Dueño único`. Mismas clases (`text-[11px] leading-4 text-slate-500`), sin color, sin insignia nueva. En el menú de cuenta de la barra superior, la línea `{organización} · {rol}` añade lo mismo.
- **Solo** con `mode.effective`. Con «Sin efecto» o «Desactivado» no se muestra nada.
- Con la barra plegada: se añade al `title` existente («{organización} · {rol} · Dueño único»).
- **Dependencia:** el layout `(app)` debe pasar un booleano `soleOwnerActive` al `Sidebar` y al `Topbar`. Toca `shell/*`, que la arquitectura dejaba fuera (§1). Si Arquitectura no lo acepta, se omite: la información ya está en `/admin`, `/cuenta` y `/aprobaciones`.

---

## 7. `/cuenta`

Dos filas nuevas en «Configuración de la organización» (texto de arquitectura §6): «Modo dueño único» → «Activo» / «Activado, sin efecto ({N} miembros)» / «Desactivado»; «Tope de gasto automático» → importe COP o «Sin tope (sin gasto automático)».

---

## 8. Responsive

| Ancho | `/admin` | `/aprobaciones` |
|---|---|---|
| 390 px | Tarjetas en una columna. La línea de estado se parte (insignia arriba, frase debajo, `flex-wrap`). Interruptores a ancho completo; etiqueta y ayuda con salto de línea natural. Tope a ancho completo; botón «Guardar modo» a ancho completo (`FormActions` existente). | Pestañas con scroll horizontal (`TabNav` existente). Metadatos en varias líneas; el botón «Ver oferta» bajo el resumen (`flex-col` existente). Botones del estado vacío apilados (`flex-wrap`). |
| 768 px | Una columna, tarjeta a ancho completo; `FormSection` en una columna (`columns={1}`). | Igual que hoy: resumen y botón lado a lado (`sm:flex-row`). |
| 1440 px | Dos columnas: Organización y límites · Modo dueño único; Estado de la IA abajo. | Lista a ancho del contenedor; sin cambios. |

---

## 9. Accesibilidad

- **Contraste:** solo tonos existentes. Texto `slate-500` o más oscuro (≥ 4,5:1); `Badge` green/yellow/gray ya cumplen AA en claro y en oscuro.
- **No solo color:** cada estado lleva texto («Activo», «Sin efecto», «Desactivado», «Aprobado automáticamente»); la barra del tope va acompañada del importe en texto.
- **Interruptores:** `role="switch"` y `aria-describedby` hacia la ayuda (ya en `CheckboxField`). La atenuación por CSS no cambia el foco ni la navegación con teclado. El área táctil es la fila completa a través de la `<label>`; en móvil la fila mide ≥ 40 px con la ayuda.
- **Línea de estado:** `role="status"` para que el cambio tras guardar se anuncie. Los `Notice` ya llevan `role="status"`.
- **Barra del tope:** `role="meter"` con `aria-valuenow`, `aria-valuemax` y `aria-label`; texto visible equivalente.
- **Aprobaciones:** la insignia lleva `title` con la regla, pero la regla también está escrita en los metadatos (el `title` no es accesible en táctil). La pestaña activa usa el `aria-current` de `TabNav`.
- **Foco visible:** anillos existentes (`focus-visible:ring-2 ring-brand-500`) en botones, enlaces, campos e interruptores.

---

## 10. Antes / después

**`/admin` (1440 px)**

```
ANTES                                     DESPUÉS
┌ Organización y límites ┐┌ Estado IA ┐   ┌ Organización y límites ┐┌ Modo dueño único ─────┐
│ Organización           ││           │   │ Organización           ││ ● Activo  La regla…   │
│ Límites de IA          ││           │   │ Límites de IA          ││ (●) Activar modo …    │
│ Publicación            ││           │   │ Publicación            ││ Qué se aprueba …      │
│ [Guardar configuración]│└───────────┘   │ [Guardar configuración]││ (●)( )( )( )  Tope    │
└────────────────────────┘                └────────────────────────┘│ Gastado: — de —       │
                                                                    │        [Guardar modo] │
                                          ┌ Estado de la IA ┐       └───────────────────────┘
```

**`/aprobaciones`, pestaña Pendientes, 1 miembro y modo activo**

```
ANTES                                      DESPUÉS
[Pendientes][Aprobadas][Rechazadas]…       [Pendientes][Aprobadas][Automáticas][Rechazadas]…
┌ ✓ No hay nada pendiente de aprobar ┐     ┌ ✓ Nada pendiente: el modo dueño único aprueba por ti ┐
│ Cuando alguien solicite …          │     │ La regla del dueño aprueba según tus ajustes. …      │
└────────────────────────────────────┘     │ [Ver automáticas] [Ajustar el modo]                  │
                                           └──────────────────────────────────────────────────────┘
```
