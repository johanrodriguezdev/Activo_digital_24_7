# Especificación: modo dueño único en toda la app

Fecha: 2026-11-08 · Carpeta: `docs/specs/2026-11-08-modo-dueno-unico/` · Paso 1 (análisis)

## 1. Requerimiento original

Texto literal en [`00-requerimiento.md`](./00-requerimiento.md). Esta es la parte operativa:

> 1. **Ajuste de organización «Modo dueño único»** (migración solo aditiva). Por defecto está activo si la organización tiene exactamente 1 miembro activo. Se ve y se cambia en Ajustes o Cuenta. Si la organización pasa a tener más de un miembro activo, el modo deja de aplicarse en tiempo de ejecución, aunque el ajuste siga marcado, y la interfaz lo explica.
> 2. **Aprobación automática en nombre del dueño.** Con el modo activo y un solo miembro, toda solicitud de aprobación del módulo `src/server/modules/approvals` (ofertas, páginas, contenidos, campañas, pasos de flujos…) se resuelve automáticamente como APROBADA en nombre del dueño, en la misma transacción. Se audita con `metadata.autoApproved = true`, la regla aplicada y el `riskLevel`. La bandeja de Aprobaciones muestra un historial «Aprobado automáticamente» y no deja nada pendiente.
> 3. **Controles por tipo de acción de riesgo 3.** Son interruptores dentro del modo dueño único, todos desactivados por defecto salvo el primero: aprobar ofertas y borradores de contenido automáticamente (activado por defecto); publicar páginas automáticamente; enviar mensajes (email o WhatsApp) automáticamente, solo a contactos con consentimiento registrado; gastar dinero (presupuesto de IA y de anuncios), solo hasta un **tope mensual configurable en COP**, con `Decimal`. Sin tope definido, no hay gasto automático. Por encima del tope, la acción queda pendiente de aprobación manual. Si un interruptor está desactivado, esa acción sigue pidiendo aprobación manual como hoy.
> 4. **Agentes.** Los agentes siguen sin poder aprobar por sí mismos. La aprobación automática la concede la regla del dueño, registrada como actor del sistema en nombre del dueño, nunca el modelo. Mantén las comprobaciones de `assertAgentMayPerform` y `guards`, adaptadas a esta regla.
> 5. **Actualizar AGENTS.md** […]
> 6. **Pruebas** […]
>
> Fuera de alcance: roles nuevos, facturación, cambios en el proveedor de pagos. Restricciones: migración solo aditiva, no se lee `.env`, textos en español.

## 2. Interpretación

**Problema.** Quien opera la app en solitario (OWNER y único miembro) tiene que pulsar «Aprobar» en `/aprobaciones` para solicitudes que él mismo originó. Esa decisión no aporta un segundo par de ojos y frena la automatización (flujos con IA, Descubrir, publicación). **Usuario:** el dueño único de una organización. En organizaciones con varios miembros nada cambia.

**Solución.** Se añade una *política de aprobación del dueño* (`sole-owner:v1`, ya definida en `SOLE_OWNER_RULE`). Cuando se cumplen sus condiciones, el propio servicio de aprobaciones resuelve la solicitud como `APPROVED` en la misma transacción en que se crea. La política se gobierna con un ajuste de organización y con interruptores por tipo de acción.

### Supuestos

- **S-1. «Miembro activo».** `Membership` no tiene estado: cada fila es un miembro activo y las invitaciones pendientes no cuentan (igual que S-10 de la spec de Dropi). Se reutiliza tal cual `getSoleOwnerStatus` de `src/server/modules/organizations/sole-owner.ts`. Esa función exige además que `ctx.userId` sea el único miembro.
- **S-2. «Por defecto activo si hay 1 miembro».** Se guarda como una columna booleana con valor por defecto `true`. El modo *efectivo* es `ajuste activo ∧ soleOwner`. Por eso, en una organización con 2 o más miembros el ajuste por defecto no tiene efecto. Consecuencia que hay que comunicar en el CHANGELOG: tras la migración, las organizaciones existentes con un solo miembro pasan a autoaprobar ofertas (el único interruptor activado por defecto). Aceptado por el usuario (ver R-1).
- **S-3. El nombre de los interruptores no coincide con el nivel de riesgo real del código.** En `ACTION_RISK` (`src/server/permissions.ts`), `content.publish` es nivel 2 y `offer.approve` es nivel 3. Los interruptores se asignan por *acción* y no por nivel. La tabla de §4.3 es la fuente de verdad.
- **S-4. Mensajes y gasto todavía no generan solicitudes de aprobación** (ver §3.3). En esta iteración se implementan su ajuste, su lógica de decisión en la política y sus pruebas. Las acciones `followup.send` y `ads.spend` quedan preparadas para cuando un servicio las solicite. No se conecta ningún envío real ni ningún gasto real.
- **S-5. Tope de gasto en COP.** El presupuesto de IA está en USD (`Organization.aiMonthlyBudgetUsd`) y ya se controla en `agents/runner.ts` sin aprobaciones. No se convierte entre USD y COP porque no hay tasa registrada y no se inventa. La política de gasto solo aprueba de forma automática solicitudes con importe en `COP`. Una solicitud de gasto en otra moneda, o sin importe, queda pendiente. El presupuesto de IA en USD sigue igual.
- **S-6. Pantalla de ajustes.** El ajuste se edita en `/admin` (Administración, donde ya está «Aprobación para publicar») y se resume en `/cuenta`, en la tarjeta «Configuración de la organización». Solo puede editarlo una persona con `settings:manage`.
- **S-7. «Borradores de contenido».** Hoy, aprobar variantes de contenido (`setVariantStatus`, en `campaigns/service.ts`) es un cambio de estado directo de una persona (`assertHuman`) y no pasa por `approvals`. No se convierte en solicitud en esta iteración (ver Fuera de alcance). El interruptor «ofertas y borradores de contenido» cubre `offer.approve` y, en el futuro, `content.draft` si llega a solicitarse.

## 3. Estado actual (comprobado en el código)

### 3.1 Módulo de aprobaciones

- `src/server/modules/approvals/requests.ts`:
  - `requestApproval(ctx, {entityType, entityId, action, summary}, tx)` crea un `Approval` en estado `PENDING`, con `riskLevel = riskOf(action)`, o devuelve el pendiente que ya exista. Audita `approval.request`.
  - `cancelPendingApprovals` cancela solicitudes en bloque.
- `src/server/modules/approvals/service.ts`:
  - `HANDLERS`: solo hay dos efectos registrados, `"OfferVersion:offer.approve" → applyOfferVersionDecision` y `"SalesPage:content.publish" → applySalesPageDecision`. Existe `registerApprovalHandler`, pero nadie más lo usa.
  - `decideApproval` exige `approvals:decide` y `actorType === "USER"`. Usa `updateMany` atómico sobre `PENDING`, ejecuta el manejador y audita `approval.approve` o `approval.reject`.
  - `isApproved`, `listApprovals` (filtra por estado; por defecto `PENDING`), `countPendingApprovals`, `cancelApproval`, `approvalTargets`.
- Ciclo de importación: `requests.ts` no importa `service.ts`. `service.ts` importa offers y sales-pages, y estos importan `requests.ts`. Resolver la aprobación automática dentro de `requests.ts` llamando a `HANDLERS` crearía un ciclo. Ver §7, R-3.
- Modelo `Approval` (`prisma/schema.prisma`): no tiene columnas para importe, moneda ni marca de «automática».

### 3.2 Permisos, agentes y dueño único

- `src/server/permissions.ts`:
  - `ACTION_RISK` define `offer.approve`, `price.changePublished`, `ads.spend`, `refund.issue` y `terms.change` con nivel 3; `content.publish`, `followup.send`, `offer.publish` y `catalog.import` con nivel 2.
  - `assertAgentMayPerform` bloquea a los agentes en acciones de nivel 2 o más.
  - `AGENT_PERMISSIONS` = `data:read`, `data:write`; los agentes nunca tienen `approvals:decide`.
- `src/server/modules/agents/guards.ts` contiene las reglas de prompt y la detección de afirmaciones prohibidas. No tiene lógica de aprobación. `agents/runner.ts` controla el presupuesto de IA en USD (`evaluateBudget`) y no tiene lógica de aprobación.
- `src/server/modules/organizations/sole-owner.ts`: `SOLE_OWNER_RULE = "sole-owner:v1"`, `getSoleOwnerStatus(ctx, client)` → `{memberCount, soleOwner}` y `soleOwnerPausedNotice`. Lo usan:
  - `catalog/auto-import.ts` y `catalog/settings.ts`, para la importación automática en Descubrir;
  - `sales-page-flow/service.ts`:
    - `startSalesPageFlow(…, opts.autoLaunch)` solo admite `SYSTEM` con `approvals:decide` y `soleOwner`;
    - `runApprovalStep`, en la línea 559 aprox., llama a `submitOfferForApproval` y, si la oferta estaba preaprobada (`AUTO_APPROVAL` y `autoApproveRule === SOLE_OWNER_RULE`), vuelve a comprobar `soleOwner` y llama a `decideApproval` con un ctx `actorType: "USER"` y una nota «Aprobada automáticamente en modo dueño único…».
- `Organization` ya tiene `requireApprovalToPublish` (por defecto `true`). Si vale `false`, `requestPublish` publica sin solicitud.

### 3.3 Acciones de riesgo 3 y solicitudes de aprobación que existen hoy

| Acción (`ACTION_RISK`) | Nivel | ¿Se solicita aprobación hoy? | Dónde |
|---|---|---|---|
| `offer.approve` | 3 | **Sí** | `offers/service.ts` → `submitOfferForApproval` (`requestApproval` con `entityType "OfferVersion"`). Lo llaman la acción de Ofertas y `runApprovalStep` del flujo. |
| `price.changePublished` | 3 | No. El cambio de precio de una oferta publicada va dentro del resumen de `offer.approve`. | `offers/service.ts` |
| `ads.spend` | 3 | No. Declarado, pero sin uso. Activar campañas o cambiar el presupuesto de una campaña activa exige una persona (`assertHuman`) y no pasa por aprobación. | `campaigns/service.ts` (`changeCampaignStatus`, `updateCampaign`) |
| `refund.issue` | 3 | No. `finance/orders.ts` crea `Refund` y lo audita con `refund.create` (nivel 2), sin aprobación. | `finance/orders.ts` |
| `terms.change` | 3 | No. Declarado, sin uso. | — |
| `content.publish` | 2 | **Sí**, si `requireApprovalToPublish`. | `sales-pages/service.ts` → `requestPublish` (`entityType "SalesPage"`) |
| `followup.send` | 2 | No. No hay envío real: `EmailSender` y `MessagingChannel` constan como `implemented: false` en `src/server/integrations/catalog.ts`. `sendHumanReply` solo guarda el mensaje. | — |

**Conclusión:** hoy solo hay **dos** tipos de solicitud reales, `OfferVersion:offer.approve` y `SalesPage:content.publish`. «Campañas, contenidos y mensajes» no generan solicitudes.

### 3.4 Pantallas

- `src/app/(app)/aprobaciones/page.tsx` muestra pestañas por estado (Pendientes, Aprobadas, Rechazadas, Canceladas), insignia de riesgo, quién la solicitó, fecha de decisión y nota. La descripción dice «requieren la decisión explícita… Los agentes nunca aprueban». En `actions.ts`: `decideApproval` y luego `afterApprovalDecision`, que reanuda los flujos.
- `src/app/(app)/admin/page.tsx` contiene un formulario con «Organización», «Límites de IA» y «Publicación» (`requireApprovalToPublish`), y guarda con `updateOrganizationSettings` (`organizations/service.ts`).
- `src/app/(app)/cuenta/page.tsx` tiene una tarjeta de solo lectura, «Configuración de la organización», con Miembros, Presupuesto de IA y Aprobación para publicar, más un enlace a `/admin`.

### 3.5 Pruebas que asumen aprobación manual

Usan `submitOfferForApproval`, `requestPublish`, `decideApproval` o `PENDING_APPROVAL`: `tests/offers.test.ts`, `sales-pages.test.ts`, `sales-page-flow.test.ts`, `campaigns.test.ts`, `conversations.test.ts`, `finance.test.ts`, `funnels.test.ts`, `product-sales-path.test.ts`, `sales-page-images.test.ts` y `delete-pages-funnels.test.ts`. La mayoría crea organizaciones con un solo miembro, así que con el valor por defecto (S-2) empezarían a autoaprobar ofertas.

## 4. Alcance

### 4.1 Datos (migración solo aditiva)

1. Nueva migración `prisma/migrations/<fecha>_sole_owner_mode/`, solo con `ADD COLUMN`:
   - En `Organization`:
     - `soleOwnerMode Boolean @default(true)`;
     - `soleOwnerAutoApproveOffers Boolean @default(true)`;
     - `soleOwnerAutoPublish Boolean @default(false)`;
     - `soleOwnerAutoSend Boolean @default(false)`;
     - `soleOwnerAutoSpend Boolean @default(false)`;
     - `soleOwnerSpendCapCop Decimal? @db.Decimal(14, 2)` (`null` = sin tope = sin gasto automático).
   - En `Approval`:
     - `autoApproved Boolean @default(false)`;
     - `autoApprovalRule String?`;
     - `amount Decimal? @db.Decimal(14, 2)`;
     - `currency String? @db.VarChar(3)`.

   No se borra, renombra ni cambia de tipo ninguna columna.

### 4.2 Servicio de política (sin duplicar la comprobación)

2. Ampliar `src/server/modules/organizations/sole-owner.ts` (no crear otra comprobación) con:
   - `getSoleOwnerMode(ctx, client)` → `{ enabled, effective, memberCount, soleOwner, switches }`. Lee los ajustes de `Organization` y llama a `getSoleOwnerStatus`. Se cumple `effective = enabled && soleOwner`.
   - `evaluateAutoApproval(mode, { action, amount?, currency?, spentThisMonthCop })`, una función pura → `{ autoApprove: boolean, reason }`. Aplica la tabla de §4.3.
3. Gasto acumulado del mes: es la suma, con `Decimal`, de `Approval.amount` de las solicitudes `ads.spend` con `autoApproved = true`, `currency = "COP"` y `decidedAt` dentro del mes natural en la zona horaria de la organización. La hora se calcula en el servicio, no en el render. Se aprueba si `acumulado + amount ≤ tope`.

### 4.3 Tabla de interruptores (fuente de verdad)

| Interruptor | Acciones que cubre | Por defecto | Condición adicional |
|---|---|---|---|
| Aprobar ofertas y borradores de contenido | `offer.approve`, `price.changePublished`, `content.draft` | Activado | — |
| Publicar páginas | `content.publish`, `offer.publish` | Desactivado | Se mantienen `assertPublishable` (política de privacidad con formularios, etc.) |
| Enviar mensajes | `followup.send` | Desactivado | La solicitud debe indicar que el contacto tiene consentimiento registrado para el canal. Si no lo indica, queda pendiente. |
| Gastar dinero | `ads.spend` | Desactivado | `currency = "COP"`, `amount` informado, tope no nulo y `acumulado + amount ≤ tope` |
| (ninguno) | `refund.issue`, `terms.change`, cualquier acción no listada | — | **Nunca** se autoaprueban: quedan pendientes |

### 4.4 Resolución automática en el módulo de aprobaciones

4. `requestApproval` acepta, de forma opcional, `amount`, `currency` y `consentRecorded` en su entrada, y los guarda. Después de crear la solicitud `PENDING`, y en la misma `tx`:
   1. obtiene el modo con `getSoleOwnerMode(ctx, tx)`;
   2. si `effective` y `evaluateAutoApproval` lo permite, y existe un manejador para `entityType:action`, ejecuta la resolución automática;
   3. si no, la deja `PENDING` como hoy.

   La resolución automática es una función interna nueva del módulo de aprobaciones, `autoResolveApproval(ctx, approval, tx)`, que reutiliza el mismo `updateMany` atómico sobre `PENDING` y el mismo manejador que `decideApproval`. Para evitar el ciclo de importación (R-3), la implementación puede mover `HANDLERS` a un registro sin dependencias, de modo que `offers` y `sales-pages` registren sus manejadores, o puede hacer que `requestApproval` reciba el resolutor. La elección es de diseño, pero sin duplicar la lógica de decisión.
5. Campos al autoaprobar:
   - `status = APPROVED`;
   - `decidedByUserId` = id del dueño único;
   - `decidedAt` = ahora;
   - `autoApproved = true`, `autoApprovalRule = "sole-owner:v1"`;
   - `decisionNote = "Aprobada automáticamente en modo dueño único (regla sole-owner:v1)."`
6. Auditoría (misma `tx`) con `action: "approval.approve"`, `actorType: SYSTEM` y `actorUserId` = dueño. El resto de campos:
   - `riskLevel` de la solicitud;
   - `metadata`: `{ autoApproved: true, rule: "sole-owner:v1", switch: "<nombre>", riskLevel, target, targetId, action }`, más `amount`, `currency` y `spentThisMonthCop` cuando haya gasto.

   Cuando la política deja pendiente una acción que podría cubrir, se audita `approval.auto_skipped` (riesgo 1) con el motivo: interruptor apagado, tope superado, más de un miembro, sin consentimiento o moneda distinta de COP.
7. Adaptar a los llamantes que suponen `PENDING`:
   - `offers/service.ts` → `submitOfferForApproval`: si la solicitud vuelve `APPROVED`, no pone la oferta en `PENDING_APPROVAL`. El manejador ya fijó `currentVersionId` y el estado.
   - `sales-pages/service.ts` → `requestPublish`: si la solicitud se autoaprueba, la página queda publicada mediante `applySalesPageDecision`. Antes hay que poner la página en `PENDING_APPROVAL` dentro de la `tx` o reordenar el código para que el manejador encuentre el estado que espera. Devuelve `{ published: true, approval }`.
   - `sales-page-flow/service.ts` → `runApprovalStep`: si `submitOfferForApproval` devuelve una solicitud `APPROVED`, el paso termina en `SUCCEEDED` con el mensaje «Oferta aprobada automáticamente en modo dueño único.» y no llama a `decideApproval`. Se conserva la rama de preaprobación actual para organizaciones con el modo desactivado.
   - Reanudación de flujos: en las aprobaciones automáticas no se llama a `afterApprovalDecision` dentro de la transacción. El flujo continúa en el propio paso o, si la oferta se autoaprobó desde `/ofertas`, el siguiente `runApprovalStep` la encuentra aprobada (rama «La oferta ya tiene una versión aprobada»).
   - `startSalesPageFlow(..., autoLaunch)` exige `getSoleOwnerMode(...).effective`, además de lo que ya comprueba. Con el modo desactivado, el lanzamiento automático falla con el `PolicyError` actual.

### 4.5 Agentes

8. Los agentes no deciden aprobaciones:
   - `decideApproval` sigue exigiendo `actorType === "USER"`;
   - `assertAgentMayPerform` sigue igual: un agente no puede solicitar `content.publish` ni otras acciones de nivel 2 o más;
   - `AGENT_PERMISSIONS` no cambia.

   Si una solicitud la origina un ctx `AGENT` o `SYSTEM`, la regla la resuelve igualmente, porque la decide la política y no el modelo. Se audita como `SYSTEM` en nombre del dueño (`actorUserId` = dueño), nunca con `agentRunId` como decisor. Se añade un comentario en `assertAgentMayPerform` y en `guards.ts` (`SAFETY_RULES` no cambia) que recuerda que la autoaprobación es de la regla y no del agente.

### 4.6 Interfaz

9. `/admin`: nueva sección del formulario, «Modo dueño único», con:
   - casilla principal y los cuatro interruptores (§4.3) con texto de ayuda;
   - campo «Tope de gasto automático al mes (COP)», numérico, ≥ 0, vacío = sin tope;
   - aviso si `memberCount > 1`: «El modo dueño único no se aplica: la organización tiene N miembros. Todas las aprobaciones las decide una persona.»;
   - aviso fijo de que los mensajes y el gasto aún no tienen envío ni gasto real conectados (S-4).

   Lo guarda `updateOrganizationSettings`, con Zod, `settings:manage` y solo `USER`. La auditoría `organization.settings.update` incluye el antes y el después de los campos nuevos.
10. `/cuenta`: la tarjeta «Configuración de la organización» añade la fila «Modo dueño único» con valor «Activo», «Activado, sin efecto (N miembros)» o «Desactivado», y la fila «Tope de gasto automático» con el importe en COP o «Sin tope (sin gasto automático)».
11. `/aprobaciones`:
    - las solicitudes con `autoApproved` muestran una insignia «Aprobado automáticamente» y la nota de la regla, en la pestaña «Aprobadas»;
    - nuevo filtro o pestaña «Automáticas» (`?status=AUTO` → `APPROVED` y `autoApproved = true`);
    - se ajusta la descripción de la cabecera: «…requieren la decisión de un propietario o administrador, salvo en modo dueño único, donde la regla del dueño las aprueba según tus ajustes. Los agentes nunca aprueban.»;
    - con el modo efectivo y nada pendiente, el estado vacío lo dice y enlaza a `/admin`.
12. `src/lib/labels.ts`: nuevas etiquetas en español de los interruptores y del motivo de omisión.

### 4.7 Documentación

13. `AGENTS.md`: sustituir «Las acciones de riesgo 3 exigen aprobación humana.» por esta redacción: «Las acciones de riesgo 3 exigen aprobación humana, salvo en una organización con un solo miembro y el modo dueño único activo: ahí la aprobación la concede la regla del dueño (`sole-owner:v1`), auditada, según los interruptores por tipo de acción y el tope mensual de gasto en COP. Con más de un miembro, la aprobación sigue siendo humana. Los agentes nunca aprueban, publican, envían ni gastan por iniciativa propia.» Hay que conservar el bloque autogenerado de Next al principio del archivo.
14. `docs/SECURITY_MODEL.md` (sección de aprobaciones/riesgo) y `docs/CHANGELOG.md`: describir la regla y el cambio de comportamiento por defecto (S-2).

### 4.8 Pruebas (nuevo `tests/sole-owner-mode.test.ts` y adaptaciones)

15. Pruebas nuevas, que se corresponden con los criterios de aceptación de §6.
16. Adaptar las pruebas existentes de §3.5 que esperan `PENDING` o `PENDING_APPROVAL`. En sus fixtures se pone `soleOwnerMode = false` o se añade un segundo miembro. No se elimina ni se omite (`skip`) ninguna prueba.

## 5. Fuera de alcance (siguientes iteraciones)

- Roles nuevos, facturación y cambios en el proveedor de pagos (lo excluye el requerimiento).
- Conectar envíos reales de email o WhatsApp, o gasto real en plataformas de anuncios. No existen integraciones implementadas (`implemented: false`).
- Convertir en solicitudes de aprobación acciones que hoy no lo son: activar o cambiar el presupuesto de campañas (`assertHuman`), aprobar variantes de contenido (`setVariantStatus`), reembolsos (`refund.create`) y `terms.change`. Requieren rediseñar esos flujos. La política ya las cubriría (o las excluiría, en el caso de reembolsos y condiciones).
- Presupuesto de IA en USD gestionado por aprobaciones o convertido a COP (S-5). Sigue el control actual del runner.
- Resolver automáticamente, de forma retroactiva, las solicitudes `PENDING` que existían antes de activar el modo. Solo se resuelven las nuevas.
- Unificar `requireApprovalToPublish` con el interruptor de publicar: ambos conviven (§7, R-6).

## 6. Criterios de aceptación

Cada criterio es verificable con sí o no, mediante prueba automática (P) o revisión (R).

- **CA-1 (R).** La migración nueva solo contiene `ALTER TABLE … ADD COLUMN` (o `CREATE INDEX`), sin `DROP`, `RENAME` ni `ALTER COLUMN … TYPE`.
- **CA-2 (P).** Una organización recién creada tiene `soleOwnerMode = true`, `soleOwnerAutoApproveOffers = true`, `soleOwnerAutoPublish = false`, `soleOwnerAutoSend = false`, `soleOwnerAutoSpend = false` y `soleOwnerSpendCapCop = null`.
- **CA-3 (P).** Con 1 miembro (OWNER) y el modo activo, `submitOfferForApproval` deja el `Approval` en `APPROVED`, con `autoApproved = true`, `autoApprovalRule = "sole-owner:v1"` y `decidedByUserId` = dueño. La oferta tiene `currentVersionId` igual a la versión y estado `APPROVED`. No queda ningún `Approval` `PENDING` de esa organización.
- **CA-4 (P).** En el mismo escenario hay un `AuditLog` `approval.approve` con `actorType = SYSTEM`, `actorUserId` = dueño y `riskLevel = 3`, y con `metadata.autoApproved === true`, `metadata.rule === "sole-owner:v1"` y `metadata.riskLevel === 3`.
- **CA-5 (P).** Con 2 miembros y el ajuste activo, `submitOfferForApproval` deja el `Approval` en `PENDING` y la oferta en `PENDING_APPROVAL`, y `getSoleOwnerMode` devuelve `enabled = true` y `effective = false`.
- **CA-6 (P).** Con 1 miembro y `soleOwnerMode = false`, la solicitud de oferta queda `PENDING`.
- **CA-7 (P).** Con 1 miembro, el modo activo y `soleOwnerAutoApproveOffers = false`, la solicitud de oferta queda `PENDING` y se audita `approval.auto_skipped` con el motivo del interruptor.
- **CA-8 (P).** Con 1 miembro, el modo activo, `requireApprovalToPublish = true` y `soleOwnerAutoPublish = false`, `requestPublish` deja la página en `PENDING_APPROVAL` y el `Approval` en `PENDING`.
- **CA-9 (P).** Con `soleOwnerAutoPublish = true` en el mismo escenario, `requestPublish` publica la página (`PUBLISHED`), deja el `Approval` en `APPROVED` con `autoApproved = true` y devuelve `published: true`. Si la página tiene un formulario y la organización no tiene `privacyPolicyUrl`, falla como hoy y no publica.
- **CA-10 (P).** `evaluateAutoApproval` con `followup.send`:
  - con `soleOwnerAutoSend = false` → no aprueba;
  - con el interruptor activado, pero sin `consentRecorded`, → no aprueba;
  - con el interruptor activado y `consentRecorded = true` → aprueba.
- **CA-11 (P).** Si `requestApproval` solicita `ads.spend` con `soleOwnerAutoSpend = true`:
  - tope `null` → `PENDING`;
  - tope de 100000 COP y un importe de 60000 COP → `APPROVED` automático;
  - una segunda solicitud de 50000 COP en el mismo mes → `PENDING`, porque 110000 supera 100000;
  - una solicitud de 40000 COP → `APPROVED`, porque el total es exactamente 100000.

  Todos los cálculos usan `Decimal`.
- **CA-12 (P).** Una solicitud `ads.spend` en `USD`, o sin `amount`, queda `PENDING` aunque el interruptor y el tope estén configurados.
- **CA-13 (P).** `evaluateAutoApproval` nunca aprueba `refund.issue`, `terms.change` ni ninguna acción no listada en §4.3, sea cual sea el estado de los interruptores.
- **CA-14 (P).** Un ctx con `actorType = "AGENT"` sigue recibiendo `ForbiddenError` en `decideApproval` y en `requestPublish` (`assertAgentMayPerform`). `can(agentCtx, "approvals:decide")` es `false`.
- **CA-15 (P).** Una solicitud de oferta originada dentro del flujo (`runApprovalStep`), con 1 miembro y el modo activo, termina el paso en `SUCCEEDED` sin llamar a `decideApproval`, y el flujo continúa al paso del embudo. Con 2 miembros, el paso queda `WAITING`, como hoy (CA-51 de Dropi sigue pasando).
- **CA-16 (P).** Multi-tenant:
  - con la organización A en modo efectivo y la B con 2 miembros, una solicitud en B queda `PENDING`;
  - el acumulado de gasto de A no cuenta solicitudes de B;
  - `getSoleOwnerMode` de A no lee ajustes de B.
- **CA-17 (P).** `updateOrganizationSettings`:
  - guarda los seis campos nuevos y valida el tope como `Decimal ≥ 0` o vacío;
  - lo rechaza un MEMBER (`ForbiddenError`) y un ctx `AGENT`;
  - audita el antes y el después.
- **CA-18 (R/P).** `/admin` muestra la sección «Modo dueño único». Con 2 miembros muestra el aviso «El modo dueño único no se aplica: la organización tiene 2 miembros…».
- **CA-19 (R).** `/cuenta` muestra las filas «Modo dueño único» y «Tope de gasto automático» con los valores de §4.6.
- **CA-20 (R/P).** En `/aprobaciones?status=APPROVED`, una solicitud autoaprobada muestra la insignia «Aprobado automáticamente». `/aprobaciones?status=AUTO` lista solo las autoaprobadas de la organización.
- **CA-21 (R).** `AGENTS.md` contiene la nueva redacción de §4.7 y ya no contiene la frase «Las acciones de riesgo 3 exigen aprobación humana.» como regla absoluta. El bloque autogenerado de Next sigue intacto.
- **CA-22 (P).** Ninguna prueba existente se ha eliminado ni marcado como `skip` o `todo`, y `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run` termina sin errores.
- **CA-23 (R).** `getSoleOwnerStatus` sigue siendo la única comprobación del número de miembros, y no aparece otra consulta `membership.count` o `membership.findMany` con ese fin fuera de `sole-owner.ts`.

## 7. Riesgos y restricciones

- **R-1. Cambio de comportamiento por defecto. — DECISIÓN RESUELTA (usuario, 2026-11-08).** Se **acepta** que las organizaciones existentes con un solo miembro activo empiecen, tras la migración, con el modo dueño único activo y la aprobación automática de ofertas y borradores encendida: es lo que pidió el usuario. Publicar, enviar y gastar quedan **desactivados** por defecto. Por tanto, la migración **no** incluye ningún `UPDATE` que ponga `soleOwnerMode = false` en las filas existentes: solo `ADD COLUMN` con los valores por defecto de §4.1. Se mantiene el aviso en CHANGELOG y en `/admin`, y el interruptor de ofertas se puede desactivar en cualquier momento.
- **R-2. Seguridad y permisos.** La autoaprobación solo procede si se cumplen todas estas condiciones:
  - `ctx.userId` es el único miembro (ya lo exige `getSoleOwnerStatus`);
  - el rol de su membresía tiene `approvals:decide`; con un único miembro VIEWER o MEMBER, no hay autoaprobación;
  - la acción está en la tabla de §4.3.

  Las condiciones se reevalúan dentro de la `tx`, para evitar carreras con invitaciones aceptadas a la vez. Una inyección de prompt no puede activar la regla, porque la decide código determinista y no la salida del modelo.
- **R-3. Ciclo de importación.** Este ciclo existe entre `approvals/service.ts`, `offers` y `sales-pages`, y `requests.ts`. Se resuelve con un registro de manejadores sin dependencias o con inyección. No vale una importación dinámica que oculte el ciclo.
- **R-4. Transacciones.** La autoaprobación ejecuta el manejador dentro de la `tx` del llamante. `applySalesPageDecision` exige que la página esté en `PENDING_APPROVAL`, así que importa el orden en `requestPublish`. `afterApprovalDecision` nunca se ejecuta dentro de una `tx`.
- **R-5. Dinero.** El tope y el acumulado se calculan con `Decimal` (`@/lib/money`), nunca con `number`. No se convierte entre monedas ni se inventan tasas.
- **R-6. Doble control de publicación.** Si `requireApprovalToPublish = false`, se publica sin solicitud, como hoy, y el interruptor no interviene. Si es `true`, decide el interruptor. Hay que explicarlo en el texto de ayuda.
- **R-7. Datos REAL/TEST/DEMO.** `Approval` no tiene `dataOrigin`. La regla se aplica igual a entidades TEST o DEMO. Los scripts manuales solo deben tocar datos TEST.
- **R-8. Rendimiento.** `getSoleOwnerStatus` hace como mucho dos consultas pequeñas (`take: 2` y un `count`). El acumulado de gasto es una agregación indexable por `organizationId` y `status`. No hace falta caché.
- **R-9. Sin datos inventados.** Los textos de interfaz no prometen ahorro de tiempo ni resultados. Mensajes y gasto se presentan como «preparado, sin envío ni gasto real conectados».
