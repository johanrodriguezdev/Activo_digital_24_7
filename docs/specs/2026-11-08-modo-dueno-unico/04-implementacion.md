# Implementación: modo dueño único en toda la app

Fecha: 2026-11-08/09 · Paso 4 (implementación) · Entradas: [`01-especificacion.md`](./01-especificacion.md), [`02-arquitectura.md`](./02-arquitectura.md) y [`03-diseno-ux.md`](./03-diseno-ux.md). No había `05-qa.md`.

## 1. Archivos

### Datos
| Archivo | Cambio |
|---|---|
| `prisma/schema.prisma` | 6 columnas en `Organization` (`soleOwnerMode`, `soleOwnerAutoApproveOffers`, `soleOwnerAutoPublish`, `soleOwnerAutoSend`, `soleOwnerAutoSpend`, `soleOwnerSpendCapCop Decimal(14,2)?`) y 4 en `Approval` (`autoApproved`, `autoApprovalRule`, `amount Decimal(14,2)?`, `currency VarChar(3)?`). `prisma format` volvió a alinear las columnas del bloque `Organization` (solo espacios). |
| `prisma/migrations/20261108130000_sole_owner_mode/migration.sql` | **Nuevo.** Generado con `prisma migrate diff --from-config-datasource --to-schema` contra la BD de **pruebas** (con todas las migraciones aplicadas). Solo `ALTER TABLE … ADD COLUMN`; sin `DROP`, `RENAME`, `ALTER COLUMN … TYPE` ni `UPDATE` (comprobado con `grep`). **No aplicado en desarrollo** (lo aplica el coordinador). |

Comprobación de drift previa: el mismo `migrate diff` con el esquema anterior devolvió `-- This is an empty migration.` (migraciones y esquema coinciden).

### Servidor
| Archivo | Cambio |
|---|---|
| `src/server/permissions.ts` | `roleHas(role, permission)`. Comentario en `assertAgentMayPerform` (no cambia su lógica). |
| `src/server/modules/organizations/sole-owner-policy.ts` | **Nuevo, puro.** Tabla de interruptores (`switchForAction`), `evaluateAutoApproval` y tipos. |
| `src/server/modules/organizations/sole-owner.ts` | `getSoleOwnerStatus` devuelve además `ownerUserId` y `ownerRole` (leído de la BD). Nuevo `getSoleOwnerMode(ctx, client, { lock })`. Sigue siendo la única consulta de número de miembros (CA-23). |
| `src/server/modules/approvals/resolve.ts` | **Nuevo.** `DecisionHandler` y `resolvePendingApproval` (updateMany atómico → manejador → auditoría). |
| `src/server/modules/approvals/requests.ts` | `requestApproval(ctx, input, tx, { handler })` con `amount`, `currency`, `consentRecorded`; aplica la regla; audita `approval.auto_skipped`. `spentThisMonthCop` exportada. |
| `src/server/modules/approvals/service.ts` | `decideApproval` usa `resolvePendingApproval` (mismo comportamiento). `listApprovals` admite `status: "AUTO"`. `requesterNames` incluye también a quien decidió (el dueño en las automáticas). |
| `src/server/modules/offers/service.ts` | `submitOfferForApproval`: `PENDING_APPROVAL` antes de solicitar y `handler: applyOfferVersionDecision`. |
| `src/server/modules/sales-pages/service.ts` | `requestPublish`: `PENDING_APPROVAL` antes de solicitar, `handler: applySalesPageDecision`, devuelve `published: true` si se autoaprueba; tipo de retorno explícito. |
| `src/server/modules/sales-pages/publish.ts` | Solo comentario. |
| `src/server/modules/sales-page-flow/service.ts` | `runApprovalStep`: rama nueva para la aprobación automática; **eliminado** el `decideApproval` con un ctx `USER` simulado para la regla (ahora `WAITING` con mensaje). `startSalesPageFlow(autoLaunch)` exige `getSoleOwnerMode(...).effective`. |
| `src/server/modules/organizations/service.ts` | `soleOwnerSettingsSchema`, `updateSoleOwnerSettings` (riesgo 3, antes/después), `getSoleOwnerSettings` (incluye `spentThisMonthCop: Decimal \| null`). |
| `src/server/modules/agents/guards.ts` | Solo comentario; `SAFETY_RULES` intacto. |
| `src/lib/labels.ts` | Grupos `soleOwnerSwitch` y `autoSkipReason`. |

### Interfaz
| Archivo | Cambio |
|---|---|
| `src/app/(app)/admin/sole-owner-card.tsx` | **Nuevo.** Tarjeta «Modo dueño único» (línea de estado, avisos, interruptores, tope, gastado del mes con barra `role="meter"`, modo de solo lectura). |
| `src/app/(app)/admin/sole-owner-state.ts` | **Nuevo.** `soleOwnerState()` (insignia/frase/texto corto), compartido por `/admin` y `/cuenta`. |
| `src/app/(app)/admin/page.tsx` y `actions.ts` | Tarjeta en la rejilla (Organización → Modo dueño único → Estado IA) y `updateSoleOwnerSettingsAction`. |
| `src/app/(app)/aprobaciones/page.tsx` | Pestaña «Automáticas», insignia, metadatos «por la regla del dueño (…), en nombre de …», importe, aviso azul y estados vacíos. |
| `src/app/(app)/cuenta/page.tsx` | Filas «Modo dueño único» y «Tope de gasto automático». |
| `src/app/(app)/ofertas/actions.ts` | Mensaje distinto si la versión se aprobó sola. |
| `src/app/(app)/layout.tsx` | Indicador «· Dueño único» (ver §2, D-2). |

### Pruebas y documentación
| Archivo | Cambio |
|---|---|
| `tests/sole-owner-mode.test.ts` | **Nuevo**, 20 pruebas. |
| `tests/sales-page-flow.test.ts` | 3 pruebas nuevas (CA-15, autoLaunch con modo apagado / interruptor apagado, Descubrir con el modo apagado) y fixtures. |
| `tests/helpers.ts` | `createTestTenant(role, opts)`; sin opciones, valores por defecto de la BD. |
| Fixtures (solo la llamada a `createTestTenant`, con el comentario «Aprobación manual…») | `offers`, `sales-pages`, `sales-page-images`, `product-sales-path`, `campaigns`, `conversations`, `finance`, `funnels`, `delete-pages-funnels` (función `setup`), `jobs` (1 prueba) y `sales-page-flow` (18 pruebas). Ninguna aserción cambiada. |
| `AGENTS.md` | Texto exacto de 02 §9 (regla de riesgo 3 + línea de arquitectura). Bloque de Next intacto. |
| `docs/SECURITY_MODEL.md`, `docs/ARCHITECTURE.md` (ADR-011), `docs/CHANGELOG.md` | Regla, cambio por defecto (R-1) y migración pendiente. |

## 2. Desviaciones

- **D-1. Bloqueo antes del INSERT.** 02 §1/§10 decía tomar el `FOR UPDATE` de `Organization` después de escribir la entidad. El `INSERT` de `Approval` (y el de `AuditLog`) toma `FOR KEY SHARE` sobre `Organization` por la clave foránea, que choca con `FOR UPDATE`: dos solicitudes simultáneas se bloquearían mutuamente. `requestApproval` toma el bloqueo **al principio** (solo si hay `handler`). La prueba de concurrencia (dos gastos de 60000 con tope 100000 → uno aprobado, uno pendiente) pasa.
- **D-2. Indicador de la barra lateral sin tocar `shell/*`.** En vez de añadir una prop `soleOwnerActive`, el layout pasa `roleLabel = "Propietario · Dueño único"` cuando `mode.effective`. `Sidebar` (subtítulo y `title` plegado) y `TopbarActions` (línea organización · rol) ya muestran `roleLabel`, así que `src/components/shell/*` queda **sin cambios** (sus cambios del usuario sin commitear no se tocaron). La lista de organizaciones del selector no lleva el indicador.
- **D-3. Motivo nuevo `SPEND_UNKNOWN`.** Si el inicio del mes no se puede calcular (zona horaria no válida), `spentThisMonthCop` devuelve `null`: la interfaz muestra «desconocido» y la regla no aprueba gasto a ciegas. Antes se habría sumado todo el histórico.
- **D-4. Error del tope**: «El tope debe ser un importe igual o mayor que 0 (ej. 200000).» (mezcla de 02 y 03).
- **D-5. `soleOwnerState` en archivo propio** (`sole-owner-state.ts`) para que `/cuenta` no importe la tarjeta ni las Server Actions de `/admin`.
- **D-6. Insignia sin icono**, como indica 03 §5.2.
- **D-7. Caso «rol sin permiso»**: el aviso azul se muestra si `enabled && memberCount === 1 && soleOwner && !effective`.
- **D-8. Capturas no realizadas**: `.local/capturas/capturar.mjs` no existe en el repositorio (igual que en 03 §0). No hay comprobación visual. Sí se comprobó que Tailwind 4.3.3 genera la variante `group-has-[input[name=soleOwnerMode][type=checkbox]:not(:checked)]/som:opacity-50` (compilada con la API de `tailwindcss`).

## 3. Cobertura de los criterios

| CA | Cómo | Dónde |
|---|---|---|
| CA-1 | Revisión: solo `ADD COLUMN` | `migration.sql` |
| CA-2 | P | `sole-owner-mode.test.ts` «CA-2» |
| CA-3, CA-4 | P (estado, oferta, 0 pendientes, auditoría SYSTEM/dueño/riesgo 3/metadata, ninguna aprobación USER) | «CA-3 y CA-4» |
| CA-5 | P (con MEMBER y con un segundo OWNER; `getSoleOwnerMode` enabled/!effective; motivo `NOT_SOLE_OWNER`) | «CA-5» |
| CA-6 | P (pendiente, sin `auto_skipped`) | «CA-6» |
| CA-7 | P (`SWITCH_OFF`, `switch: offers`) | «CA-7» |
| R-2 | P (miembro único MEMBER; SYSTEM sin usuario) | «R-2» |
| CA-8, CA-9 | P (apagado → pendiente; encendido → publicada en nombre del dueño; formulario sin privacidad → `PolicyError`, sigue en DRAFT, sin solicitud; R-6 sin solicitud) | «CA-8 y CA-9» |
| CA-10, CA-13 | P puras (y tabla de cada interruptor apagado/encendido) | «política del dueño único (pura)» |
| CA-11, CA-12 | P (sin tope, 60000 ✓, 50000 ✗, 40000 ✓ exacto, 0,01 ✗, USD, sin importe; auditoría con importe y acumulado) + mes anterior + concurrencia | «CA-11 y CA-12», «meses anteriores», «simultáneas» |
| CA-14 | P (`can` falso, `requestPublish` y `decideApproval` de AGENT → `ForbiddenError`; oferta pedida por AGENT → SYSTEM sin `agentRunId`) | «CA-14» |
| CA-15 | P (paso `SUCCEEDED` con el mensaje, siguiente paso hecho, 0 aprobaciones USER); CA-51 de Dropi sin tocar y en verde | `sales-page-flow.test.ts` |
| CA-16 | P (B con 2 miembros pendiente; gasto de B no cuenta para A; ajustes de B no afectan a A; AUTO aislado) | «CA-16» |
| CA-17 | P (sobre `updateSoleOwnerSettings`, ver 02 §1: guarda 6 campos, `-5`/`abc` → `ValidationError`, `""` → null, MEMBER/AGENT/SYSTEM → `ForbiddenError`, auditoría antes/después; `updateOrganizationSettings` no apaga el modo) | «CA-17» |
| CA-18 | R (sin capturas, D-8): tarjeta y aviso amarillo con «La organización tiene N miembros…» | `sole-owner-card.tsx` |
| CA-19 | R: dos filas | `cuenta/page.tsx` |
| CA-20 | P (`listApprovals` AUTO / APPROVED) + R (insignia) | «CA-20», `aprobaciones/page.tsx` |
| CA-21 | R | `AGENTS.md` |
| CA-22 | P: ningún `.skip/.todo/.only` en `tests/` (grep vacío); 387 pruebas antes → ver §4 | — |
| CA-23 | R + P: fuera de `sole-owner.ts`, los `membership.count/findMany` existentes son de otros fines (cuenta, listados, dueños, nombres) | «CA-23» |

## 4. Comprobaciones (salida real resumida)

- Antes de empezar: `npx vitest run` → **40 archivos, 387 pruebas, todas en verde**.
- `npm run typecheck` → `✓ Types generated successfully`, `tsc --noEmit` sin errores.
- `npx eslint src tests scripts prisma` → sin salida, código 0.
- `npx vitest run` → **41 archivos, 410 pruebas, todas en verde** (51,9 s). 387 anteriores + 20 de `sole-owner-mode.test.ts` + 3 nuevas en `sales-page-flow.test.ts`.
- Nota: una ejecución anterior marcó en rojo «el flujo de IA coloca las imágenes del producto» con una duración de 44 574 392 ms: el equipo entró en suspensión durante la prueba (cambió la fecha). Esa prueba pasó sola y toda la batería pasó en la ejecución siguiente, sin cambios de código entre ambas.

## 5. Qué revisar en QA con más cuidado

1. **Cambio por defecto (R-1)**: tras aplicar la migración, toda organización con un solo miembro autoaprueba ofertas (también las que se envíen desde `/ofertas`). Confirmar el mensaje «Versión aprobada automáticamente…».
2. **Bloqueo `FOR UPDATE`** al principio de `requestApproval` con `handler` (D-1): revisar que ningún llamante inserte filas que referencien `Organization` en la misma `tx` antes de llamar (hoy no lo hacen `submitOfferForApproval` ni `requestPublish`).
3. **Flujos de Descubrir**: con el modo o el interruptor de ofertas apagado, el lanzamiento automático falla (`PolicyError`) o el paso espera a una persona; ya no se simula un `USER`.
4. **`/admin`**: atenuación de la sección dependiente al apagar el principal, error del tope negativo, vista de solo lectura (MEMBER/VIEWER) y aviso con 2 miembros, en 390/768/1440 px y claro/oscuro (no se pudo capturar, D-8).
5. **`/aprobaciones?status=AUTO`** y la pestaña «Aprobadas» con una automática: insignia verde y texto «por la regla del dueño (sole-owner:v1), en nombre de …».
6. Barra lateral: «Propietario · Dueño único» solo con el modo efectivo (D-2).
7. Aplicar la migración en desarrollo (`npm run db:migrate`) antes de abrir la app: sin ella, las páginas fallarán al leer las columnas nuevas.
