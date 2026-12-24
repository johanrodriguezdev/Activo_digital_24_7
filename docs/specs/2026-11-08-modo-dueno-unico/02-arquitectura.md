# Arquitectura: modo dueño único en toda la app

Fecha: 2026-11-08 · Paso 2 (arquitectura) · Entrada: [`01-especificacion.md`](./01-especificacion.md) (CA-1 a CA-23, R-1 resuelta)

## 1. Decisión

**Enfoque elegido: la política del dueño vive en `organizations/sole-owner*.ts` y se aplica dentro de `approvals/requests.ts`. El efecto de cada aprobación se inyecta en la llamada (`requestApproval(..., { handler })`), y el núcleo de la decisión se comparte en un archivo nuevo sin dependencias, `approvals/resolve.ts`.**

- `sole-owner.ts` sigue siendo la única comprobación de miembros (CA-23). Se amplía para devolver también el rol del miembro único y el modo completo (`getSoleOwnerMode`).
- `sole-owner-policy.ts` (nuevo) es **puro**: no importa `db` ni `server-only`. Contiene la tabla de interruptores (§4.3 de 01) y `evaluateAutoApproval`. Se prueba sin base de datos.
- `approvals/resolve.ts` (nuevo) contiene `resolvePendingApproval`, la única implementación de «`updateMany` atómico sobre `PENDING` → manejador → auditoría». La usan `decideApproval` (persona) y la resolución automática (regla). Así no se duplica la lógica de decisión.
- `requestApproval` recibe el manejador del módulo que lo llama: `offers` pasa `applyOfferVersionDecision` y `sales-pages` pasa `applySalesPageDecision`, que están en su propio archivo. Sin manejador no hay resolución automática y la solicitud queda `PENDING`. **No hay ciclo:**
  - `requests.ts` importa `resolve.ts`, `sole-owner.ts` y `sole-owner-policy.ts`;
  - ninguno de esos tres importa `offers`, `sales-pages` ni `approvals/service.ts`.
- Bloqueo: dentro de la `tx`, `getSoleOwnerMode(ctx, tx, { lock: true })` hace `SELECT … FROM "Organization" … FOR UPDATE` antes de contar miembros y sumar el gasto. Este bloqueo entra en conflicto con el `FOR KEY SHARE` que toma el `INSERT` de `Membership` por la clave foránea, y con el `lockOrganization` que ya usan los cambios de rol. Así se serializan las solicitudes concurrentes de gasto (el tope no se puede superar en paralelo) y las altas de miembros simultáneas (R-2).
- Los ajustes se guardan con una **función nueva, `updateSoleOwnerSettings`**, y un formulario propio en `/admin`. No se amplía `updateOrganizationSettings`: sus casillas usan `boolFromForm`, donde una casilla ausente vale `false`, así que cualquier llamada existente sin los campos nuevos (por ejemplo, `tests/admin.test.ts`, o el formulario actual si se separa) **desactivaría el modo sin querer**. Es una desviación consciente del texto de 01 §4.6.9 y de CA-17: CA-17 se verifica sobre `updateSoleOwnerSettings`.

**Alternativas descartadas**
- Registro global de manejadores con autorregistro (`registerApprovalHandler` desde `offers` y `sales-pages`): depende del orden de carga de los módulos y falla en silencio si un módulo no se ha importado.
- Importación dinámica de `approvals/service.ts` desde `requests.ts`: oculta el ciclo y la spec la prohíbe (R-3).
- Autoaprobar fuera de la `tx`, llamando a `decideApproval` tras confirmar (como hoy en `runApprovalStep`): no cumple «en la misma transacción», y además falsifica `actorType: "USER"`.
- Guardar los interruptores en una tabla nueva `OrganizationPolicy`: añade un *join* sin ganar nada; seis columnas en `Organization` siguen el patrón de `requireApprovalToPublish`.
- Hacer que `createTestTenant` cree por defecto el modo desactivado: oculta en todo el conjunto de pruebas el comportamiento real de producción. Se prefiere fijarlo explícitamente en cada archivo afectado (§7).

## 2. Mapa de cambios

No afecta a los componentes compartidos de interfaz (`ui.tsx`, `form.tsx`, `globals.css`, `shell/*`): se reutilizan `Card`, `FormSection`, `CheckboxField`, `TextField`, `Notice`, `Badge`, `TabNav`, `EmptyState` y `DescriptionList`, sin cambiar sus contratos.

| Archivo | Tipo | Qué cambia |
|---|---|---|
| `prisma/schema.prisma` | modificado | Seis columnas en `Organization` y cuatro en `Approval` (§4.1 de 01). Sin índices nuevos (R-8). |
| `prisma/migrations/20261108130000_sole_owner_mode/migration.sql` | nuevo | Solo `ALTER TABLE … ADD COLUMN` (§4). |
| `src/server/permissions.ts` | modificado | Nueva función `roleHas(role, permission)`, que comprueba el rol sin tipo de actor. Comentario en `assertAgentMayPerform`. `ACTION_RISK`, `AGENT_PERMISSIONS` y `can` no cambian. |
| `src/server/modules/organizations/sole-owner.ts` | modificado | `getSoleOwnerStatus` también devuelve `ownerUserId` y `ownerRole` (aditivo). Nuevo `getSoleOwnerMode`. |
| `src/server/modules/organizations/sole-owner-policy.ts` | nuevo | Puro: `SOLE_OWNER_SWITCHES`, `switchForAction`, `evaluateAutoApproval` y los tipos. |
| `src/server/modules/organizations/service.ts` | modificado | Nuevos `soleOwnerSettingsSchema`, `updateSoleOwnerSettings` y `getSoleOwnerSettings` (lectura para la interfaz, con `data:read`). |
| `src/server/modules/approvals/resolve.ts` | nuevo | `DecisionHandler` (se mueve aquí) y `resolvePendingApproval`. |
| `src/server/modules/approvals/requests.ts` | modificado | `requestApproval` admite `amount`, `currency`, `consentRecorded` y `opts.handler`, y aplica la política (§5). Función interna `spentThisMonthCop`. |
| `src/server/modules/approvals/service.ts` | modificado | `decideApproval` usa `resolvePendingApproval` (mismo comportamiento). `listApprovals` acepta `status: "AUTO"`. Reexporta el tipo `DecisionHandler`. |
| `src/server/modules/offers/service.ts` | modificado | `submitOfferForApproval`: pone `PENDING_APPROVAL` **antes** de pedir la aprobación y pasa `handler: applyOfferVersionDecision`. |
| `src/server/modules/sales-pages/service.ts` | modificado | `requestPublish`: nuevo orden (§5.2) y `handler: applySalesPageDecision`. Devuelve `published: true` si se autoaprueba. |
| `src/server/modules/sales-pages/publish.ts` | sin cambios de código | `publishSalesPage` ya sale antes si `result.published`. Se revisa el comentario. |
| `src/server/modules/sales-page-flow/service.ts` | modificado | `runApprovalStep` (§5.3) y `startSalesPageFlow(autoLaunch)` exige `getSoleOwnerMode(...).effective`. |
| `src/server/modules/agents/guards.ts` | modificado | Solo un comentario (la autoaprobación es de la regla, no del agente). `SAFETY_RULES` no cambia. |
| `src/lib/labels.ts` | modificado | Mapas `soleOwnerSwitch` y `autoSkipReason`. |
| `src/app/(app)/admin/actions.ts` | modificado | Nueva `updateSoleOwnerSettingsAction` → `revalidatePath("/", "layout")`. |
| `src/app/(app)/admin/page.tsx` | modificado | Nueva `Card` «Modo dueño único», con formulario propio, avisos y modo de solo lectura para quien no tiene `settings:manage`. |
| `src/app/(app)/cuenta/page.tsx` | modificado | Dos filas nuevas en «Configuración de la organización». |
| `src/app/(app)/aprobaciones/page.tsx` | modificado | Pestaña «Automáticas» (`?status=AUTO`), insignia, descripción y estado vacío. |
| `src/app/(app)/ofertas/actions.ts` | modificado | Mensaje de resultado según `approval.autoApproved`. |
| `tests/helpers.ts` | modificado | `createTestTenant(role, opts?)` con `soleOwnerMode` y los interruptores opcionales. Sin opciones, se mantiene el valor por defecto de la BD. |
| `tests/sole-owner-mode.test.ts` | nuevo | CA-2 a CA-17 y CA-20 (servicio). |
| Pruebas de §3.5 de 01 y `admin.test.ts` | modificado | Solo la fixture (§7.2). |
| `AGENTS.md` | modificado | Regla de riesgo 3 (§9). |
| `docs/SECURITY_MODEL.md`, `docs/CHANGELOG.md`, `docs/ARCHITECTURE.md` | modificado | Regla `sole-owner:v1`, cambio por defecto (R-1) y flujo de aprobaciones. |

## 3. Contratos

### 3.1 `permissions.ts`

```ts
/** Permiso del rol, sin tener en cuenta el tipo de actor (para la regla del dueño). */
export function roleHas(role: MemberRole, permission: Permission): boolean;
```
Es aditivo y no rompe nada.

### 3.2 `organizations/sole-owner.ts`

```ts
export interface SoleOwnerStatus {
  memberCount: number;
  soleOwner: boolean;
  ownerUserId: string | null;   // nuevo: solo si soleOwner
  ownerRole: MemberRole | null; // nuevo: rol actual de la membresía (leído de la BD, no de ctx)
}
export async function getSoleOwnerStatus(ctx: TenantContext, client?: Tx): Promise<SoleOwnerStatus>;
// El findMany pasa a seleccionar { userId, role }. Sigue siendo la única consulta de miembros.

export interface SoleOwnerMode extends SoleOwnerStatus {
  enabled: boolean;              // Organization.soleOwnerMode
  effective: boolean;            // enabled && soleOwner && roleHas(ownerRole, "approvals:decide")
  switches: SoleOwnerSwitches;   // de sole-owner-policy.ts
  timezone: string;              // para el mes natural del gasto
}
export async function getSoleOwnerMode(ctx: TenantContext, client?: Tx, opts?: { lock?: boolean }): Promise<SoleOwnerMode>;
```
- **Compatibilidad:** `getSoleOwnerStatus` solo añade campos, así que `catalog/*` y `sales-page-flow` siguen compilando.
- Como antes, `getSoleOwnerMode` no comprueba permisos: lo llaman servicios que ya los comprobaron.
- `lock: true` exige que `client` sea una `tx`.

### 3.3 `organizations/sole-owner-policy.ts` (puro)

```ts
export type SoleOwnerSwitchKey = "offers" | "publish" | "send" | "spend";
export interface SoleOwnerSwitches {
  autoApproveOffers: boolean; autoPublish: boolean; autoSend: boolean; autoSpend: boolean;
  spendCapCop: Decimal | null;
}
export function switchForAction(action: RiskAction): SoleOwnerSwitchKey | null;
// offer.approve, price.changePublished, content.draft → "offers"; content.publish, offer.publish → "publish";
// followup.send → "send"; ads.spend → "spend"; cualquier otra acción → null.

export type AutoSkipReason =
  | "MODE_DISABLED" | "NOT_SOLE_OWNER" | "ROLE_CANNOT_DECIDE" | "NOT_COVERED" | "SWITCH_OFF"
  | "NO_CONSENT" | "CURRENCY_NOT_COP" | "AMOUNT_MISSING" | "NO_CAP" | "CAP_EXCEEDED" | "NO_HANDLER";

export type AutoApprovalVerdict =
  | { autoApprove: true; switch: SoleOwnerSwitchKey }
  | { autoApprove: false; switch: SoleOwnerSwitchKey | null; reason: AutoSkipReason };

export function evaluateAutoApproval(
  mode: Pick<SoleOwnerMode, "enabled" | "effective" | "soleOwner" | "ownerRole" | "switches">,
  req: { action: RiskAction; amount?: Decimal | null; currency?: string | null; consentRecorded?: boolean; spentThisMonthCop: Decimal },
): AutoApprovalVerdict;
```
- Evalúa en este orden: modo → miembro único → rol → acción cubierta → interruptor → condición adicional.
- Gasto: `currency === "COP"`, `amount` presente y mayor que 0, `spendCapCop !== null` y `spentThisMonthCop.plus(amount).lte(spendCapCop)`. Todo con `Decimal` (`dec` y `sum` de `@/lib/money`).

### 3.4 `approvals/resolve.ts`

```ts
export type DecisionHandler = (ctx: TenantContext, approval: Approval, decision: "APPROVED" | "REJECTED", tx: Tx) => Promise<void>;

export async function resolvePendingApproval(
  ctx: TenantContext, approval: Approval, decision: "APPROVED" | "REJECTED", handler: DecisionHandler,
  extra: { note: string | null; autoApprovalRule?: string; auditMetadata?: Record<string, Prisma.InputJsonValue> },
  tx: Tx,
): Promise<Approval>;
```
Hace `updateMany` sobre `{ id, organizationId, status: "PENDING" }`, con `decidedByUserId = ctx.userId`, `decidedAt = new Date()`, la nota, `autoApproved = Boolean(extra.autoApprovalRule)` y la regla. Si `count === 0`, lanza `PolicyError("Esta solicitud ya no está pendiente.")`. Después ejecuta `handler(ctx, …)`, audita `approval.approve` o `approval.reject` con `{ target, targetId, action, ...auditMetadata }` y devuelve la fila releída.

### 3.5 `approvals/requests.ts`

```ts
export interface ApprovalRequestInput {
  entityType: string; entityId: string; action: RiskAction; summary: string;
  amount?: Decimal | string | null;   // nuevo, se guarda
  currency?: string | null;           // nuevo, se guarda (ISO-3, mayúsculas)
  consentRecorded?: boolean;          // nuevo, no se guarda en Approval; va en la auditoría
}
export async function requestApproval(
  ctx: TenantContext, input: ApprovalRequestInput, tx: Tx,
  opts?: { handler?: DecisionHandler },
): Promise<Approval>;   // puede volver APPROVED (autoApproved = true)
```
- **Compatibilidad:** todos los parámetros nuevos son opcionales. Los llamantes que no pasan `handler` se comportan exactamente como hoy (`PENDING`). Hoy los únicos llamantes son `offers/service.ts` y `sales-pages/service.ts`, y ambos se adaptan.
- **Contrato para llamantes futuros:** `consentRecorded` debe calcularlo **el servicio** a partir del `Contact` (consentimiento del canal) y nunca de la salida de un modelo. `amount` y `currency` salen de datos persistidos.

### 3.6 `approvals/service.ts`

- `listApprovals(ctx, { status })`: `"AUTO"` se traduce a `{ status: "APPROVED", autoApproved: true }`; el resto de valores no cambia.
- `decideApproval`: misma firma y mismo resultado. Internamente pasa a usar `resolvePendingApproval`. `HANDLERS` y `registerApprovalHandler` se mantienen, tipados con el `DecisionHandler` de `resolve.ts`.

### 3.7 `organizations/service.ts`

```ts
export const soleOwnerSettingsSchema = z.object({
  soleOwnerMode: boolFromForm,
  soleOwnerAutoApproveOffers: boolFromForm,
  soleOwnerAutoPublish: boolFromForm,
  soleOwnerAutoSend: boolFromForm,
  soleOwnerAutoSpend: boolFromForm,
  soleOwnerSpendCapCop: optionalMoney("Escribe un tope en COP válido (ej. 200000)."), // ≥ 0 por regex; "" → null
});
export async function updateSoleOwnerSettings(ctx: TenantContext, raw: unknown): Promise<Organization>;
export async function getSoleOwnerSettings(ctx: TenantContext): Promise<SoleOwnerMode>; // assertCan data:read
```
- `updateSoleOwnerSettings` hace, en este orden:
  1. `assertCan(ctx, "settings:manage")`;
  2. `ctx.actorType !== "USER"` → `ForbiddenError`;
  3. `parseInput`;
  4. `db.$transaction`: lee el antes, actualiza y llama a `audit(ctx, { action: "organization.soleOwner.update", riskLevel: 3, metadata: { before, after } }, tx)`, con los importes como `toString()`.

  El nivel de riesgo es 3 porque el cambio habilita aprobaciones de riesgo 3.
- **Compatibilidad:** `updateOrganizationSettings` no cambia.

### 3.8 Interfaz

- `updateSoleOwnerSettingsAction(_prev, formData)`: `requireTenant()` → `runAction` → `formToObject` → `revalidatePath("/", "layout")`.
- `/aprobaciones`: `searchParams` sigue siendo una `Promise` (sin cambios de patrón). La hora no se calcula en el render.

## 4. Datos y seguridad

### 4.1 Migración (solo aditiva, confirmado)

```sql
ALTER TABLE "Organization"
  ADD COLUMN "soleOwnerMode" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "soleOwnerAutoApproveOffers" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "soleOwnerAutoPublish" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "soleOwnerAutoSend" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "soleOwnerAutoSpend" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "soleOwnerSpendCapCop" DECIMAL(14,2);
ALTER TABLE "Approval"
  ADD COLUMN "autoApproved" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "autoApprovalRule" TEXT,
  ADD COLUMN "amount" DECIMAL(14,2),
  ADD COLUMN "currency" VARCHAR(3);
```
- No hay `DROP`, `RENAME`, `ALTER COLUMN … TYPE` ni `UPDATE` (CA-1). Siguiendo R-1, las filas existentes toman los valores por defecto: modo activo y ofertas activadas; publicar, enviar y gastar desactivados; sin tope.
- Se genera con `npx prisma migrate dev --create-only --name sole_owner_mode` contra el clúster del proyecto (puerto 5433, `npm run db:*`) y se revisa a mano antes de aplicarla.
- **Reversible:** la vuelta atrás manual sería un `DROP COLUMN` de las diez columnas. Es destructiva para las columnas nuevas, así que **no se planifica**: si hiciera falta, REQUIERE AUTORIZACIÓN.

### 4.2 Permisos

| Operación | Comprobación |
|---|---|
| Solicitar | Lo que ya exige cada llamante: `data:write`, y `assertAgentMayPerform` en `requestPublish`. |
| Autoaprobar | No usa `can(ctx)`: un ctx `SYSTEM` o `AGENT` no tiene por qué tener `approvals:decide`. Exige `roleHas(ownerRole, "approvals:decide")` sobre el rol **leído de la BD** del miembro único, y que `ctx.userId === ownerUserId`. |
| Decidir a mano | Sin cambios: `approvals:decide` y `USER`. |
| Ajustes | `settings:manage`, solo `USER`. Un agente ya falla en `can`, porque `AGENT_PERMISSIONS` no incluye `settings:manage`. |

### 4.3 Actor y auditoría de la regla

- `ruleCtx = { organizationId, userId: ownerUserId, role: ownerRole, actorType: "SYSTEM", correlationId: ctx.correlationId }`, **sin `agentRunId`**. Con él se ejecutan `resolvePendingApproval` y el manejador. Por eso `sales_page.publish` también queda como `SYSTEM` en nombre del dueño.
- La auditoría de `approval.request` sigue con el ctx original (quien solicitó, incluido `agentRunId` si fue un agente).
- `approval.approve`:

  ```
  metadata = { autoApproved: true, rule: "sole-owner:v1", switch, riskLevel, target, targetId, action,
               amount?, currency?, spentThisMonthCop?, consentRecorded? }
  ```
- `approval.auto_skipped` (riesgo 1) se registra con el ctx original y `metadata { rule, reason, switch, action, target, targetId }` **solo si `enabled` es verdadero**. Con el modo desactivado no se registra, para no llenar la auditoría de organizaciones que lo apagaron.

### 4.4 Otros aspectos

- **Multi-tenant.** Todas las consultas nuevas filtran por `ctx.organizationId`:
  - el modo lee `Organization` por `id = ctx.organizationId`;
  - el acumulado de gasto: `approval.aggregate({ where: { organizationId, action: "ads.spend", autoApproved: true, currency: "COP", decidedAt: { gte: monthStart } }, _sum: { amount } })`.
- **Mes natural.** `monthStart = zonedDayStart(currentMonth(now, mode.timezone).fromYmd, mode.timezone)` (`@/lib/dates`). `now = new Date()` dentro del servicio, nunca en el render.
- **REAL/TEST/DEMO.** `Approval` no tiene `dataOrigin` y no se le añade. La regla se aplica igual a todos los orígenes (R-7). Los scripts manuales solo usan datos TEST.
- **Dinero.** `Decimal` en todo el cálculo. No hay conversión USD→COP. El presupuesto de IA en USD del runner no cambia.

## 5. Flujos detallados

### 5.1 `requestApproval` (todo dentro de la `tx` del llamante)

1. Si ya existe una solicitud `PENDING` para la misma entidad y acción, se devuelve sin evaluar (no hay resolución retroactiva, 01 §5).
2. Crea la solicitud `PENDING` con `amount` y `currency`, y audita `approval.request` (como hoy).
3. Sin `opts.handler` → devuelve la solicitud `PENDING`.
4. Si hay manejador, `mode = getSoleOwnerMode(ctx, tx, { lock: true })`.
5. Solo si `action === "ads.spend"` y la moneda es `COP`: `spent = spentThisMonthCop(ctx, tx, mode.timezone)`. En otro caso, `spent = dec(0)`.
6. `verdict = evaluateAutoApproval(mode, { …input, spentThisMonthCop: spent })`.
7. Si no aprueba: si `mode.enabled`, audita `approval.auto_skipped`. Devuelve `PENDING`.
8. Si aprueba: `resolvePendingApproval(ruleCtx, approval, "APPROVED", opts.handler, { note: "Aprobada automáticamente en modo dueño único (regla sole-owner:v1).", autoApprovalRule: SOLE_OWNER_RULE, auditMetadata }, tx)`. Devuelve la fila `APPROVED`.

Si el manejador lanza un error, se revierte toda la `tx` del llamante, igual que en una decisión manual. No hay rama de «si falla, dejarla pendiente», porque en PostgreSQL una `tx` con error no puede continuar.

### 5.2 Orden dentro de `requestPublish`

1. `assertCan(data:write)` y `assertAgentMayPerform("content.publish")`, antes de la `tx`, como hoy (CA-14).
2. `loadForPublish`, comprobar que está en `DRAFT` y `assertPublishable(page)`. Sigue fallando por la política de privacidad (CA-9).
3. Si `!org.requireApprovalToPublish` → `publishNow`, devuelve `{ published: true, approval: null }` (R-6: el interruptor no interviene).
4. **Primero** `salesPage.update({ status: "PENDING_APPROVAL" })` (antes iba después).
5. `approval = requestApproval(ctx, {…, action: "content.publish"}, tx, { handler: applySalesPageDecision })`. Si se autoaprueba, el manejador encuentra la página en `PENDING_APPROVAL`, vuelve a ejecutar `assertPublishable` y la publica.
6. Devuelve `{ published: approval.status === "APPROVED", approval }`.

Tipo de retorno: `{ published: true; approval: Approval | null } | { published: false; approval: Approval }`. Sus llamantes (`publish.ts`, `funnels/service.ts`) ya ramifican por `published` y no necesitan cambios.

**`submitOfferForApproval`**, con el mismo criterio:
1. Si la oferta está en `DRAFT`, `offer.update({ status: "PENDING_APPROVAL" })` **antes** de `requestApproval`.
2. Después, `requestApproval(..., { handler: applyOfferVersionDecision })`. Si se autoaprueba, el manejador fija `currentVersionId` y `APPROVED` (o mantiene `PUBLISHED`).

Así se elimina el problema del valor obsoleto de `offer.status` en la línea 270 actual.

### 5.3 `runApprovalStep` (sales-page-flow)

1. Sin cambios hasta la rama «La oferta ya tiene una versión aprobada».
2. `approval = submitOfferForApproval(ctx, offerId)`. La regla actúa aquí, dentro de su `tx`.
3. **Nuevo:** si `approval.status === "APPROVED" && approval.autoApproved`, devuelve `SUCCEEDED` con «Oferta aprobada automáticamente en modo dueño único.» (CA-15). No llama a `decideApproval` ni a `afterApprovalDecision`: el ejecutor pasa al paso del embudo.
4. **Cambio de seguridad:** si `approvalStep.autoApproveRule === SOLE_OWNER_RULE` y llegamos aquí, la regla **no** aprobó: más de un miembro, modo desactivado o interruptor de ofertas apagado. Se devuelve `WAITING` y **se elimina** la llamada a `decideApproval` con un ctx `USER` simulado:
   - si `!soleOwner`: el texto actual de CA-51, «Esperando la aprobación de una persona: la organización ya no tiene un único miembro.»;
   - si no: «Esperando la aprobación de una persona: el modo dueño único o su interruptor de ofertas está desactivado en Administración.».
5. Se mantiene la preaprobación **humana** (`AUTO_APPROVAL` sin regla, `preApproved && can(ctx, "approvals:decide")` → `decideApproval` con la nota «Aprobada por adelantado al lanzar el flujo con IA.»). Es la decisión que tomó una persona al lanzar el flujo, no la regla.
6. `WAITING`, como hoy.

En `startSalesPageFlow`, la condición de la línea 274 pasa a `!can(ctx, "approvals:decide") || !(await getSoleOwnerMode(ctx)).effective` → `PolicyError("Modo dueño único no activo.")`, con el mismo texto que hoy.

## 6. Pantalla de ajustes

**`/admin`:** segunda `Card` «Modo dueño único» (icono `UserCheck` de lucide), en la misma rejilla. Contenido:
- `Notice` de tono aviso si `memberCount > 1`: «El modo dueño único no se aplica: la organización tiene N miembros. Todas las aprobaciones las decide una persona.».
- `Notice` informativo si el miembro único no es OWNER o ADMIN: «Tu rol no puede aprobar; el modo no tiene efecto.».
- Formulario (`ActionForm` → `updateSoleOwnerSettingsAction`):
  - `CheckboxField soleOwnerMode`: «Activar modo dueño único». Ayuda: «Si eres el único miembro, la regla del dueño (sole-owner:v1) aprueba en tu nombre las acciones que actives abajo. Todo queda en Aprobaciones y en la auditoría. Los agentes nunca aprueban.».
  - `FormSection` «Qué se aprueba automáticamente» (`columns={1}`):
    - `soleOwnerAutoApproveOffers`: «Ofertas y borradores de contenido».
    - `soleOwnerAutoPublish`: «Publicar páginas». Ayuda: «Solo actúa si "Exigir aprobación para publicar" está activado; si no, ya se publica directamente. Se siguen comprobando las reglas de publicación (política de privacidad, etc.).».
    - `soleOwnerAutoSend`: «Enviar mensajes (email o WhatsApp)». Ayuda: «Solo a contactos con consentimiento registrado.».
    - `soleOwnerAutoSpend`: «Gastar dinero (anuncios)».
    - `TextField soleOwnerSpendCapCop`, `type="number"`, `step="0.01"`, `min={0}`: «Tope de gasto automático al mes (COP)». Ayuda: «Vacío = sin tope = sin gasto automático. Por encima del tope, la solicitud queda pendiente. El presupuesto de IA en USD se controla aparte, en Límites de IA.».
  - `Notice` fijo (R-9): «Envío de mensajes y gasto en anuncios: la regla está preparada, pero aún no hay envío ni gasto real conectados.».
- Sin `settings:manage`: `DescriptionList` de solo lectura.

**`/cuenta`:** filas nuevas:
- «Modo dueño único»: «Activo», «Activado, sin efecto (N miembros)» o «Desactivado».
- «Tope de gasto automático»: `formatMoney(cap, "COP")` o «Sin tope (sin gasto automático)».

**`/aprobaciones`:**
- Pestaña «Automáticas» después de «Aprobadas».
- `Badge tone="green"` «Aprobado automáticamente» cuando `a.autoApproved`.
- Nueva descripción de 01 §4.6.11.
- Con `?status` vacío o `PENDING`, sin nada pendiente y `mode.effective`, el `EmptyState` dice: «Modo dueño único activo: la regla del dueño aprueba según tus ajustes.», con un `LinkButton` a `/admin`.

## 7. Plan de pruebas

### 7.1 Nuevo `tests/sole-owner-mode.test.ts`

| CA | Prueba |
|---|---|
| CA-2 | `createPersonalOrganization` → leer `Organization`: seis valores por defecto. |
| CA-3 / CA-4 | Tenant con 1 OWNER → oferta + versión → `submitOfferForApproval`. Comprobar `Approval` (`APPROVED`, `autoApproved`, regla, `decidedByUserId`), `Offer` (`currentVersionId`, `APPROVED`), `count PENDING = 0` y `AuditLog approval.approve` (`SYSTEM`, `actorUserId`, `riskLevel 3`, `metadata`). |
| CA-5 | `addMember(ctx, "MEMBER")` → `PENDING` y `PENDING_APPROVAL`; `getSoleOwnerMode` → `enabled` verdadero, `effective` falso. También con un segundo OWNER. |
| CA-6 | `soleOwnerMode: false` → `PENDING`, sin `auto_skipped`. |
| CA-7 | Ofertas apagado → `PENDING` y `auto_skipped` con `reason: "SWITCH_OFF"`, `switch: "offers"`. |
| R-2 | Único miembro MEMBER → `PENDING` (`ROLE_CANNOT_DECIDE`). Ctx `SYSTEM` con `userId: null` → `PENDING`. |
| CA-8 / CA-9 | `requestPublish` con publicar apagado o encendido. En el caso de formulario sin `privacyPolicyUrl`: `PolicyError`, la página sigue en `DRAFT` y no hay `Approval` (se revirtió la `tx`). Con `requireApprovalToPublish = false`: publica sin `Approval` (R-6). |
| CA-10 / CA-13 | Pruebas puras de `evaluateAutoApproval`, en tabla, para cada acción × interruptor. |
| CA-11 / CA-12 | `requestApproval` directo dentro de `db.$transaction`, con `entityType: "Test"`, `action: "ads.spend"` y un `handler` de prueba que no hace nada. Secuencia: 60000 → `APPROVED`; 50000 → `PENDING` (`CAP_EXCEEDED`); 40000 → `APPROVED` (exactamente 100000). Con tope `null` → `NO_CAP`; con `USD` → `CURRENCY_NOT_COP`; sin importe → `AMOUNT_MISSING`. Comprobar el acumulado con `Decimal.equals`. |
| Concurrencia | Dos `requestApproval` de 60000 en paralelo con un tope de 100000 → exactamente uno `APPROVED` (gracias al bloqueo `FOR UPDATE`). |
| CA-14 | Ctx `AGENT` → `decideApproval` y `requestPublish` lanzan `ForbiddenError`; `can(agent, "approvals:decide") === false`. Una oferta solicitada con un ctx `AGENT` del dueño se autoaprueba y la auditoría tiene `actorType SYSTEM` y `agentRunId null`. |
| CA-15 | En `sales-page-flow.test.ts`: flujo con 1 miembro → paso `approval` en `SUCCEEDED` con el mensaje nuevo, sin llamar a `decideApproval` (espía sobre el módulo o auditoría sin `actorType USER`), y el paso siguiente es `funnel`. CA-51 de Dropi sin tocar. |
| CA-16 | Organización A efectiva y B con 2 miembros: la solicitud de B queda `PENDING`. El gasto de B (COP, `autoApproved` insertado a mano) no cuenta para A. Cambiar los interruptores de B no afecta a A. |
| CA-17 | `updateSoleOwnerSettings`: guarda los seis campos; `"-5"` y `"abc"` → `ValidationError`; `""` → `null`; MEMBER → `ForbiddenError`; `AGENT` → `ForbiddenError`; auditoría con `before` y `after`. Además, `updateOrganizationSettings` **no** cambia `soleOwnerMode` (protege la decisión de §1). |
| CA-20 | `listApprovals(ctx, { status: "AUTO" })` → solo `autoApproved` de su organización. |

### 7.2 Adaptación de las pruebas existentes (sin debilitarlas)

- `tests/helpers.ts`: `createTestTenant(role = "OWNER", opts: { soleOwnerMode?: boolean; switches?: Partial<…> } = {})`. Sin opciones, la organización usa los valores por defecto de la BD (igual que producción).
- En los archivos de §3.5 de 01 (`offers`, `sales-pages`, `sales-page-flow`, `campaigns`, `conversations`, `finance`, `funnels`, `product-sales-path`, `sales-page-images`, `delete-pages-funnels`), **solo** las llamadas a `createTestTenant` cuyas pruebas esperan `PENDING`, `PENDING_APPROVAL` o `WAITING`, o que llaman a `decideApproval` después de solicitar, pasan `{ soleOwnerMode: false }`, con el comentario `// Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts`. Donde la prueba ya añade un segundo miembro, no se toca.
- Las pruebas de Dropi y `autoLaunch` (`catalog`, `jobs`, `sales-page-flow`) se quedan con el valor por defecto (modo efectivo). Si alguna comprobaba la auditoría de la aprobación `USER` de la regla, se actualiza a la nueva expectativa, más estricta (`SYSTEM` + `metadata.autoApproved`). Esto se documenta en el commit.
- Prueba nueva en `sales-page-flow.test.ts`: `autoLaunch` con `soleOwnerMode = false` → `PolicyError`. Y con la regla, pero con el interruptor de ofertas apagado → `WAITING` y el mensaje nuevo.
- Procedimiento: primero se aplica el cambio de dominio, después se ejecuta `npx vitest run` y cada fallo se corrige **solo en la fixture**. Si una aserción tuviera que cambiar, se justifica en 03. Ninguna prueba con `skip` o `todo`, ninguna eliminada (CA-22).

## 8. Orden de implementación (la app compila tras cada paso)

1. **Esquema y migración:** añadir las columnas, `--create-only`, revisar el SQL y aplicarlo en el puerto 5433. Después `typecheck`.
2. **`permissions.roleHas`**, **`sole-owner-policy.ts`** y sus pruebas puras (CA-10, CA-13).
3. **`sole-owner.ts`:** campos nuevos de `getSoleOwnerStatus` y `getSoleOwnerMode`. Pasan las pruebas de Dropi.
4. **`approvals/resolve.ts`**, y `decideApproval` refactorizado para usarlo. El conjunto de pruebas sigue en verde: el comportamiento no cambia.
5. **`requestApproval`** con los campos y `opts.handler`. Nadie pasa `handler` todavía, así que el comportamiento no cambia. Pruebas de gasto (CA-11, CA-12) con un manejador de prueba.
6. **`helpers.ts`** con `opts`, y `{ soleOwnerMode: false }` en las fixtures de §7.2. Sigue en verde, porque aún nadie autoaprueba.
7. **`submitOfferForApproval`** (reordenado + `handler`) y **`runApprovalStep` / `startSalesPageFlow`** en el mismo paso, para que no quede una ventana con dos aprobaciones. Pruebas CA-3 a CA-7, CA-15 y CA-16.
8. **`requestPublish`** (reordenado + `handler`). CA-8 y CA-9.
9. **`updateSoleOwnerSettings`** y `getSoleOwnerSettings`. CA-17.
10. **`listApprovals` AUTO**, `labels.ts`, `/aprobaciones`, `/admin`, `/cuenta` y el mensaje de `/ofertas`.
11. **Comentarios** en `assertAgentMayPerform` y `guards.ts`. **Documentación:** AGENTS.md (§9), SECURITY_MODEL, CHANGELOG (R-1 aceptada) y ARCHITECTURE.
12. `npm run typecheck && npx eslint src tests scripts prisma && npx vitest run`, después `npm run build`.

## 9. Edición exacta de AGENTS.md

El bloque autogenerado de Next (líneas 1-7) no se toca. En «Reglas innegociables», se sustituye la línea:

```
- Los agentes no aprueban, no publican, no envían mensajes y no gastan dinero. Las acciones de riesgo 3 exigen aprobación humana.
```

por:

```
- Los agentes no aprueban, no publican, no envían mensajes y no gastan dinero por iniciativa propia.
- Las acciones de riesgo 3 exigen aprobación humana, salvo en una organización con un solo miembro y el modo dueño único activo: ahí la aprobación la concede la regla del dueño (`sole-owner:v1`), auditada, según los interruptores por tipo de acción y el tope mensual de gasto en COP. Con más de un miembro, la aprobación sigue siendo humana. La regla es código determinista en `approvals/requests.ts`; nunca la decide un modelo.
```

En «Arquitectura en breve» se añade:

```
- Las solicitudes de aprobación se crean con `requestApproval(ctx, input, tx, { handler })`; la política del dueño único (`organizations/sole-owner-policy.ts`) decide si se resuelven en la misma transacción.
```

## 10. Riesgos y cómo probarlos

| Riesgo | Mitigación | Prueba |
|---|---|---|
| R-1. Las organizaciones existentes de un solo miembro autoaprueban ofertas al desplegar. | Aceptado por el usuario. Se anuncia en CHANGELOG y en `/admin`. Publicar, enviar y gastar quedan apagados. | CA-2; revisión del CHANGELOG. |
| Un formulario o una llamada sin los campos nuevos apaga el modo (`boolFromForm`). | Función y formulario separados (§1). | CA-17: `updateOrganizationSettings` no altera `soleOwnerMode`. |
| Ciclo de importación. | Inyección del manejador; `resolve.ts` sin dependencias de dominio. | `npm run build` y `typecheck`; revisión de que `requests.ts` y `resolve.ts` no importan `offers`, `sales-pages` ni `service.ts`. |
| El manejador encuentra un estado inesperado (`PENDING_APPROVAL`). | Reordenación de §5.2. | CA-3 y CA-9. |
| Carrera: alta de un miembro o gasto concurrente. | `FOR UPDATE` sobre `Organization` dentro de la `tx`. | Prueba de concurrencia de gasto (§7.1); prueba de `addMemberByEmail` en paralelo con una solicitud → el resultado es coherente con el orden. |
| Bloqueos mutuos por el `FOR UPDATE` de la organización. | Se toma siempre después de escribir la entidad propia y nunca hay dos organizaciones en la misma `tx`. Las operaciones de miembros solo bloquean la organización. | Conjunto de pruebas completo y `npm run worker -- --once` con un flujo. |
| La regla del flujo (Dropi) se salta el interruptor de ofertas. | Se elimina el `decideApproval` con un `USER` simulado (§5.3.4). | `autoLaunch` con el interruptor apagado → `WAITING`. |
| Descubrir con el modo desactivado: los flujos automáticos fallan (`flows.failed`). | Comportamiento esperado y explícito (`PolicyError`). El texto del resumen ya existe. | Prueba en `catalog.test.ts` con `soleOwnerMode: false` → `flows.failed = 1`. |
| Un agente induce una solicitud que se autoaprueba. | Solo acciones con interruptor; `assertAgentMayPerform` sigue bloqueando la publicación por agentes; la auditoría no lleva `agentRunId` como decisor. | CA-14. |
| Dinero o zona horaria mal calculados. | `Decimal` en todo el cálculo; mes con `currentMonth` y `zonedDayStart`. | CA-11 en el límite exacto; prueba con `timezone` distinto de UTC y `decidedAt` justo antes del inicio del mes local. |
| Pruebas existentes debilitadas. | Solo cambia la fixture. | CA-22: buscar con `rg "\.skip\|\.todo"` y comparar el número de pruebas antes y después. |
