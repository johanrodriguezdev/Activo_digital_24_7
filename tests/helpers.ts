import { randomUUID } from "node:crypto";
import type { MemberRole } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import type { TenantContext } from "@/server/permissions";

let counter = 0;

/** Ajustes opcionales del modo dueño único. Sin ellos se usan los valores por defecto de la BD (como en producción). */
export interface TestTenantOptions {
  soleOwnerMode?: boolean;
  soleOwnerAutoApproveOffers?: boolean;
  soleOwnerAutoPublish?: boolean;
  soleOwnerAutoSend?: boolean;
  soleOwnerAutoSpend?: boolean;
  soleOwnerSpendCapCop?: string | null;
}

/** Crea un usuario, una organización y una membresía directamente en la BD de pruebas. */
export async function createTestTenant(role: MemberRole = "OWNER", opts: TestTenantOptions = {}): Promise<TenantContext & { userId: string }> {
  counter += 1;
  const suffix = `${Date.now()}-${counter}-${Math.random().toString(36).slice(2, 7)}`;
  const user = await db.user.create({
    data: { id: randomUUID(), name: `Usuario ${suffix}`, email: `user-${suffix}@test.local` },
  });
  const org = await db.organization.create({
    data: {
      name: `Org ${suffix}`,
      slug: `org-${suffix}`,
      ...opts,
      memberships: { create: { userId: user.id, role } },
    },
  });
  return {
    organizationId: org.id,
    userId: user.id,
    role,
    actorType: "USER",
    correlationId: randomUUID(),
  };
}

/** Añade otro usuario con el rol indicado a la organización de `ctx`. */
export async function addMember(ctx: TenantContext, role: MemberRole): Promise<TenantContext & { userId: string }> {
  counter += 1;
  const suffix = `${Date.now()}-${counter}`;
  const user = await db.user.create({
    data: { id: randomUUID(), name: `Miembro ${suffix}`, email: `member-${suffix}@test.local` },
  });
  await db.membership.create({ data: { organizationId: ctx.organizationId, userId: user.id, role } });
  return { ...ctx, userId: user.id, role, correlationId: randomUUID() };
}
