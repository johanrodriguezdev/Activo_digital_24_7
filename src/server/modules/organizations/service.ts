import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db, type Tx } from "@/server/db";
import { audit } from "@/server/audit";
import { MemberRole } from "@/generated/prisma/enums";
import { ForbiddenError, NotFoundError, parseInput, PolicyError, ValidationError } from "@/server/errors";
import type { Decimal } from "@/lib/money";
import { spentThisMonthCop } from "@/server/modules/approvals/requests";
import { assertCan, type TenantContext } from "@/server/permissions";
import { boolFromForm, optionalMoney, optionalText } from "@/server/validation";
import { getSoleOwnerMode, type SoleOwnerMode } from "./sole-owner";

export function slugify(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Crea la organización inicial de un usuario recién registrado (idempotente). */
export async function createPersonalOrganization(userId: string, userName: string) {
  const existing = await db.membership.findFirst({ where: { userId } });
  if (existing) return existing.organizationId;

  const name = `Negocio de ${userName}`.slice(0, 80);
  const slug = `${slugify(userName) || "negocio"}-${randomBytes(3).toString("hex")}`;
  const org = await db.organization.create({
    data: {
      name,
      slug,
      memberships: { create: { userId, role: "OWNER" } },
    },
  });
  await db.auditLog.create({
    data: {
      organizationId: org.id,
      actorType: "SYSTEM",
      actorUserId: userId,
      action: "organization.create",
      entityType: "Organization",
      entityId: org.id,
    },
  });
  return org.id;
}

export async function listMembershipsForUser(userId: string) {
  return db.membership.findMany({
    where: { userId },
    include: { organization: { select: { id: true, name: true, slug: true } } },
    orderBy: { createdAt: "asc" },
  });
}

export async function getOrganization(ctx: TenantContext) {
  const org = await db.organization.findUnique({ where: { id: ctx.organizationId } });
  if (!org) throw new NotFoundError("La organización");
  return org;
}

function isValidTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("es", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const organizationSettingsSchema = z.object({
  name: z.string().trim().min(2, "Mínimo 2 caracteres").max(80),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Código ISO de 3 letras, p. ej. COP"),
  timezone: z.string().trim().min(3).max(60).refine(isValidTimeZone, "Zona horaria no reconocida (p. ej. America/Bogota)."),
  aiMonthlyBudgetUsd: z.coerce.number().min(0, "No puede ser negativo").max(100000),
  aiMaxCostPerRunUsd: z.coerce.number().min(0).max(1000),
  aiRunsPerUserPerHour: z.coerce.number().int().min(0).max(10000),
  aiAlertThresholdPct: z.coerce.number().int().min(1).max(100),
  // Una casilla sin marcar no se envía: ausente = false. (z.coerce.boolean convertiría "false" en true.)
  requireApprovalToPublish: boolFromForm,
  // Se enlaza en los formularios públicos de captación. Solo https y sin espacios.
  // Contacto de la política básica que aloja la aplicación cuando no hay una propia.
  privacyContactEmail: optionalText(320).refine((v) => v === null || z.email().safeParse(v).success, "Escribe un correo válido."),
  privacyContactAddress: optionalText(300),
  privacyPolicyUrl: z.string().trim().max(2000).optional().nullable().transform((v) => (v ? v : null))
    .refine((v) => v === null || /^https:\/\/[^\s"'<>]+$/i.test(v), "Usa una URL https:// de tu política de privacidad."),
});

export async function updateOrganizationSettings(ctx: TenantContext, input: unknown) {
  assertCan(ctx, "settings:manage");
  const data = parseInput(organizationSettingsSchema, input);
  const before = await getOrganization(ctx);
  const org = await db.organization.update({ where: { id: ctx.organizationId }, data });
  await audit(ctx, {
    action: "organization.updateSettings",
    entityType: "Organization",
    entityId: org.id,
    riskLevel: 2,
    metadata: {
      before: {
        aiMonthlyBudgetUsd: before.aiMonthlyBudgetUsd.toString(),
        aiMaxCostPerRunUsd: before.aiMaxCostPerRunUsd.toString(),
        requireApprovalToPublish: before.requireApprovalToPublish,
        privacyPolicyUrl: before.privacyPolicyUrl,
      },
      after: {
        aiMonthlyBudgetUsd: org.aiMonthlyBudgetUsd.toString(),
        aiMaxCostPerRunUsd: org.aiMaxCostPerRunUsd.toString(),
        requireApprovalToPublish: org.requireApprovalToPublish,
        privacyPolicyUrl: org.privacyPolicyUrl,
      },
    },
  });
  return org;
}

/** Guarda solo la política de privacidad (lo pide el Centro de mando al publicar). */
export async function setPrivacyPolicyUrl(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "settings:manage");
  const { privacyPolicyUrl } = parseInput(organizationSettingsSchema.pick({ privacyPolicyUrl: true }), raw);
  await db.$transaction(async (tx) => {
    const before = await tx.organization.findUniqueOrThrow({ where: { id: ctx.organizationId }, select: { privacyPolicyUrl: true } });
    await tx.organization.update({ where: { id: ctx.organizationId }, data: { privacyPolicyUrl } });
    await audit(ctx, { action: "organization.updateSettings", entityType: "Organization", entityId: ctx.organizationId, riskLevel: 2, metadata: { before, after: { privacyPolicyUrl } } }, tx);
  });
}

/** Contacto de la política básica: lo escribe una persona, nunca se toma de su cuenta. */
export async function setPrivacyContact(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "settings:manage");
  const data = parseInput(organizationSettingsSchema.pick({ privacyContactEmail: true, privacyContactAddress: true }), raw);
  await db.$transaction(async (tx) => {
    await tx.organization.update({ where: { id: ctx.organizationId }, data });
    await audit(ctx, { action: "organization.updateSettings", entityType: "Organization", entityId: ctx.organizationId, riskLevel: 2, metadata: { after: { privacyContact: Boolean(data.privacyContactEmail) } } }, tx);
  });
}

/** Lectura pública (sin sesión) del responsable de los datos, o null si no usa la política básica. */
export async function getPublicPrivacyContact(slug: string) {
  if (!/^[a-z0-9-]{1,100}$/.test(slug)) return null;
  const org = await db.organization.findUnique({ where: { slug }, select: { name: true, privacyContactEmail: true, privacyContactAddress: true } });
  return org?.privacyContactEmail ? { name: org.name, email: org.privacyContactEmail, address: org.privacyContactAddress } : null;
}

// --- Modo dueño único ---

// Formulario propio (no se amplía updateOrganizationSettings): una casilla ausente vale false y
// cualquier envío del formulario general sin estos campos apagaría el modo sin querer.
export const soleOwnerSettingsSchema = z.object({
  soleOwnerMode: boolFromForm,
  soleOwnerAutoApproveOffers: boolFromForm,
  soleOwnerAutoPublish: boolFromForm,
  soleOwnerAutoSend: boolFromForm,
  soleOwnerAutoSpend: boolFromForm,
  // Vacío = sin tope = sin gasto automático.
  soleOwnerSpendCapCop: optionalMoney("El tope debe ser un importe igual o mayor que 0 (ej. 200000)."),
});

function soleOwnerSnapshot(org: { soleOwnerMode: boolean; soleOwnerAutoApproveOffers: boolean; soleOwnerAutoPublish: boolean; soleOwnerAutoSend: boolean; soleOwnerAutoSpend: boolean; soleOwnerSpendCapCop: Decimal | null }) {
  return {
    soleOwnerMode: org.soleOwnerMode,
    soleOwnerAutoApproveOffers: org.soleOwnerAutoApproveOffers,
    soleOwnerAutoPublish: org.soleOwnerAutoPublish,
    soleOwnerAutoSend: org.soleOwnerAutoSend,
    soleOwnerAutoSpend: org.soleOwnerAutoSpend,
    soleOwnerSpendCapCop: org.soleOwnerSpendCapCop?.toString() ?? null,
  };
}

/** Guarda el modo dueño único y sus interruptores. Solo una persona con `settings:manage`. */
export async function updateSoleOwnerSettings(ctx: TenantContext, raw: unknown) {
  assertCan(ctx, "settings:manage");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede cambiar el modo dueño único.");
  const data = parseInput(soleOwnerSettingsSchema, raw);
  return db.$transaction(async (tx) => {
    const before = await tx.organization.findUnique({ where: { id: ctx.organizationId } });
    if (!before) throw new NotFoundError("La organización");
    const org = await tx.organization.update({ where: { id: ctx.organizationId }, data });
    // Riesgo 3: el cambio habilita aprobaciones automáticas de acciones de riesgo 3.
    await audit(ctx, {
      action: "organization.soleOwner.update",
      entityType: "Organization",
      entityId: org.id,
      riskLevel: 3,
      metadata: { before: soleOwnerSnapshot(before), after: soleOwnerSnapshot(org) },
    }, tx);
    return org;
  });
}

export interface SoleOwnerSettings extends SoleOwnerMode {
  /** Gasto aprobado automáticamente este mes en COP; null si no se pudo calcular («desconocido»). */
  spentThisMonthCop: Decimal | null;
}

/** Estado del modo dueño único para la interfaz (Administración, Cuenta, Aprobaciones). */
export async function getSoleOwnerSettings(ctx: TenantContext): Promise<SoleOwnerSettings> {
  assertCan(ctx, "data:read");
  const mode = await getSoleOwnerMode(ctx);
  return { ...mode, spentThisMonthCop: await spentThisMonthCop(ctx, db, mode.timezone) };
}

export async function listMembers(ctx: TenantContext) {
  assertCan(ctx, "data:read");
  return db.membership.findMany({
    where: { organizationId: ctx.organizationId },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
}

// --- Miembros ---

function assertHumanAdmin(ctx: TenantContext) {
  assertCan(ctx, "members:manage");
  if (ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede gestionar miembros.");
}

/** Bloquea la organización para que dos cambios simultáneos no la dejen sin propietarios. */
async function lockOrganization(tx: Tx, organizationId: string) {
  await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${organizationId} FOR UPDATE`;
}

async function assertKeepsAnOwner(tx: Tx, organizationId: string, membershipId: string) {
  const owners = await tx.membership.count({ where: { organizationId, role: "OWNER", id: { not: membershipId } } });
  if (owners === 0) throw new PolicyError("La organización debe tener al menos un propietario.");
}

export const addMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email no válido.").max(200),
  role: z.enum(MemberRole, { error: "Elige un rol." }),
});

/** Añade a una persona que ya tiene cuenta. (No hay invitaciones por email en esta etapa.) */
export async function addMemberByEmail(ctx: TenantContext, raw: unknown) {
  assertHumanAdmin(ctx);
  const input = parseInput(addMemberSchema, raw);
  const user = await db.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (!user) throw new ValidationError("Revisa los campos marcados.", { email: ["No hay ninguna cuenta con ese email. Pídele que se registre primero."] });
  return db.$transaction(async (tx) => {
    const existing = await tx.membership.findUnique({ where: { organizationId_userId: { organizationId: ctx.organizationId, userId: user.id } } });
    if (existing) throw new ValidationError("Revisa los campos marcados.", { email: ["Ya es miembro de la organización."] });
    const membership = await tx.membership.create({ data: { organizationId: ctx.organizationId, userId: user.id, role: input.role } });
    await audit(ctx, { action: "member.add", entityType: "Membership", entityId: membership.id, riskLevel: 2, metadata: { role: input.role } }, tx);
    return membership;
  });
}

export async function changeMemberRole(ctx: TenantContext, membershipId: string, role: string) {
  assertHumanAdmin(ctx);
  const target = z.enum(MemberRole).parse(role);
  await db.$transaction(async (tx) => {
    await lockOrganization(tx, ctx.organizationId);
    const membership = await tx.membership.findFirst({ where: { id: membershipId, organizationId: ctx.organizationId } });
    if (!membership) throw new NotFoundError("El miembro");
    if (membership.role === target) return;
    if (membership.role === "OWNER") await assertKeepsAnOwner(tx, ctx.organizationId, membershipId);
    await tx.membership.update({ where: { id: membershipId }, data: { role: target } });
    await audit(ctx, { action: "member.role", entityType: "Membership", entityId: membershipId, riskLevel: 2, metadata: { from: membership.role, to: target } }, tx);
  });
}

export async function removeMember(ctx: TenantContext, membershipId: string) {
  assertHumanAdmin(ctx);
  await db.$transaction(async (tx) => {
    await lockOrganization(tx, ctx.organizationId);
    const membership = await tx.membership.findFirst({ where: { id: membershipId, organizationId: ctx.organizationId } });
    if (!membership) throw new NotFoundError("El miembro");
    if (membership.role === "OWNER") await assertKeepsAnOwner(tx, ctx.organizationId, membershipId);
    await tx.membership.delete({ where: { id: membershipId } });
    await audit(ctx, { action: "member.remove", entityType: "Membership", entityId: membershipId, riskLevel: 2, metadata: { role: membership.role } }, tx);
  });
}
