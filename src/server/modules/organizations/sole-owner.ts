import "server-only";
import type { MemberRole } from "@/generated/prisma/enums";
import { db, type Tx } from "@/server/db";
import { roleHas, type TenantContext } from "@/server/permissions";
import type { SoleOwnerSwitches } from "./sole-owner-policy";

// Modo dueño único: la organización tiene exactamente un miembro y es quien origina la acción
// (`ctx.userId`). Las invitaciones pendientes no son miembros (S-10). Solo lectura: no exige permisos,
// los comprueba quien lo llama. Es la única comprobación del número de miembros (no duplicarla).

export const SOLE_OWNER_RULE = "sole-owner:v1" as const;

export interface SoleOwnerStatus {
  memberCount: number;
  soleOwner: boolean;
  /** Id del miembro único (solo si `soleOwner`). */
  ownerUserId: string | null;
  /** Rol actual de esa membresía, leído de la BD (no de `ctx`). Solo si `soleOwner`. */
  ownerRole: MemberRole | null;
}

export async function getSoleOwnerStatus(ctx: TenantContext, client: Tx = db): Promise<SoleOwnerStatus> {
  const members = await client.membership.findMany({ where: { organizationId: ctx.organizationId }, select: { userId: true, role: true }, take: 2 });
  if (members.length < 2) {
    const only = members[0];
    const soleOwner = only !== undefined && ctx.userId !== null && only.userId === ctx.userId;
    return { memberCount: members.length, soleOwner, ownerUserId: soleOwner ? only.userId : null, ownerRole: soleOwner ? only.role : null };
  }
  const memberCount = await client.membership.count({ where: { organizationId: ctx.organizationId } });
  return { memberCount, soleOwner: false, ownerUserId: null, ownerRole: null };
}

export interface SoleOwnerMode extends SoleOwnerStatus {
  /** Ajuste guardado (`Organization.soleOwnerMode`). */
  enabled: boolean;
  /** Se aplica ahora: ajuste activo, miembro único y su rol puede aprobar. */
  effective: boolean;
  switches: SoleOwnerSwitches;
  /** Zona horaria de la organización (mes natural del tope de gasto). */
  timezone: string;
}

/**
 * Modo dueño único completo. Con `lock: true` (dentro de una `tx`) bloquea la fila de la organización
 * antes de contar miembros: serializa las solicitudes de gasto concurrentes y las altas de miembros.
 */
export async function getSoleOwnerMode(ctx: TenantContext, client: Tx = db, opts: { lock?: boolean } = {}): Promise<SoleOwnerMode> {
  if (opts.lock) await client.$queryRaw`SELECT id FROM "Organization" WHERE id = ${ctx.organizationId} FOR UPDATE`;
  const org = await client.organization.findUniqueOrThrow({
    where: { id: ctx.organizationId },
    select: {
      timezone: true,
      soleOwnerMode: true,
      soleOwnerAutoApproveOffers: true,
      soleOwnerAutoPublish: true,
      soleOwnerAutoSend: true,
      soleOwnerAutoSpend: true,
      soleOwnerSpendCapCop: true,
    },
  });
  const status = await getSoleOwnerStatus(ctx, client);
  const canDecide = status.ownerRole !== null && roleHas(status.ownerRole, "approvals:decide");
  return {
    ...status,
    enabled: org.soleOwnerMode,
    effective: org.soleOwnerMode && status.soleOwner && canDecide,
    switches: {
      autoApproveOffers: org.soleOwnerAutoApproveOffers,
      autoPublish: org.soleOwnerAutoPublish,
      autoSend: org.soleOwnerAutoSend,
      autoSpend: org.soleOwnerAutoSpend,
      spendCapCop: org.soleOwnerSpendCapCop,
    },
    timezone: org.timezone,
  };
}

/** Texto del aviso de pausa (resultado de la tarea y ajustes). */
export function soleOwnerPausedNotice(memberCount: number): string {
  return `Importación automática en pausa: la organización tiene ${memberCount} miembros.`;
}

/** Texto del aviso de pausa cuando el ajuste del modo dueño único está apagado. */
export function soleOwnerDisabledNotice(): string {
  return "Importación automática en pausa: el modo dueño único está desactivado.";
}

/**
 * Ajuste guardado del modo dueño único (`Organization.soleOwnerMode`), sin bloquear la fila. Sirve para
 * decidir si hace falta el bloqueo de `getSoleOwnerMode(…, { lock: true })`: con el modo apagado no se
 * bloquea nada.
 */
export async function readSoleOwnerSetting(ctx: TenantContext, client: Tx = db): Promise<boolean> {
  const org = await client.organization.findUnique({ where: { id: ctx.organizationId }, select: { soleOwnerMode: true } });
  return org?.soleOwnerMode ?? false;
}
