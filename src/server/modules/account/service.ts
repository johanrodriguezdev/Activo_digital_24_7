import "server-only";
import { z } from "zod";
import { isAPIError } from "better-auth/api";
import { audit } from "@/server/audit";
import { auth, PASSWORD_MIN_LENGTH } from "@/server/auth";
import { db } from "@/server/db";
import { ForbiddenError, parseInput, ValidationError } from "@/server/errors";
import type { TenantContext } from "@/server/permissions";

// Cuenta de la persona que ha iniciado sesión: perfil, contraseña y organización activa.
// No se exige un permiso de rol: cada persona gestiona solo su propia cuenta (ctx.userId).

function requireUser(ctx: TenantContext): string {
  if (!ctx.userId || ctx.actorType !== "USER") throw new ForbiddenError("Solo una persona puede cambiar su cuenta.");
  return ctx.userId;
}

export const profileSchema = z.object({
  name: z.string({ error: "Escribe tu nombre." }).trim().min(2, "Escribe tu nombre.").max(80, "Máximo 80 caracteres."),
});

export async function getAccount(ctx: TenantContext) {
  const userId = requireUser(ctx);
  const [user, memberships] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, name: true, email: true, createdAt: true } }),
    db.membership.findMany({
      where: { userId },
      include: { organization: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  return { user, memberships };
}

export async function updateProfile(ctx: TenantContext, raw: unknown) {
  const userId = requireUser(ctx);
  const data = parseInput(profileSchema, raw);
  return db.$transaction(async (tx) => {
    const before = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } });
    const user = await tx.user.update({ where: { id: userId }, data: { name: data.name }, select: { id: true, name: true } });
    await audit(ctx, { action: "account.updateProfile", entityType: "User", entityId: userId, metadata: { before: before.name, after: user.name } }, tx);
    return user;
  });
}

export const passwordSchema = z
  .object({
    currentPassword: z.string({ error: "Escribe tu contraseña actual." }).min(1, "Escribe tu contraseña actual.").max(128),
    newPassword: z
      .string({ error: `Mínimo ${PASSWORD_MIN_LENGTH} caracteres.` })
      .min(PASSWORD_MIN_LENGTH, `Mínimo ${PASSWORD_MIN_LENGTH} caracteres.`)
      .max(128, "La contraseña es demasiado larga."),
    confirmPassword: z.string({ error: "Repite la contraseña nueva." }).min(1, "Repite la contraseña nueva."),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: "Las contraseñas no coinciden." })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ["newPassword"], message: "Usa una contraseña distinta de la actual." });

/**
 * Cambia la contraseña con Better Auth (verifica la actual y guarda solo el hash).
 * Cierra las demás sesiones abiertas. Necesita las cabeceras de la petición con la sesión.
 */
export async function changePassword(ctx: TenantContext, raw: unknown, requestHeaders: Headers) {
  const userId = requireUser(ctx);
  const data = parseInput(passwordSchema, raw);
  try {
    await auth.api.changePassword({
      body: { currentPassword: data.currentPassword, newPassword: data.newPassword, revokeOtherSessions: true },
      headers: requestHeaders,
    });
  } catch (error) {
    if (isAPIError(error)) {
      if (error.statusCode === 429) throw new ValidationError("Demasiados intentos. Espera un minuto.");
      throw new ValidationError("Revisa la contraseña actual.", { currentPassword: ["La contraseña actual no es correcta."] });
    }
    throw error;
  }
  // Nunca se registran las contraseñas, solo el hecho.
  await audit(ctx, { action: "account.changePassword", entityType: "User", entityId: userId, riskLevel: 2 });
}

/** Comprueba que la persona pertenece a la organización a la que quiere cambiar. */
export async function assertCanSwitchOrganization(ctx: TenantContext, organizationId: string) {
  const userId = requireUser(ctx);
  const membership = await db.membership.findFirst({ where: { userId, organizationId }, select: { id: true } });
  if (!membership) throw new ForbiddenError("No perteneces a esa organización.");
}
