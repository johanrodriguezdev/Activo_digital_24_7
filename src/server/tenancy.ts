import "server-only";
import { randomUUID } from "node:crypto";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";
import { db } from "./db";
import type { TenantContext } from "./permissions";
import { createPersonalOrganization } from "./modules/organizations/service";

export const ACTIVE_ORG_COOKIE = "aros_org";

export const getSession = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});

export interface TenantSession extends TenantContext {
  userId: string;
  user: { id: string; name: string; email: string };
  organization: { id: string; name: string; slug: string; currency: string };
}

/**
 * Devuelve el contexto de organización del usuario autenticado, o null si no hay sesión
 * (para Route Handlers, que responden 401/404 en lugar de redirigir).
 * La organización activa (cookie) solo se acepta si el usuario es miembro; si no, se usa su primera membresía.
 */
export const getTenantOrNull = cache(async (): Promise<TenantSession | null> => {
  const session = await getSession();
  if (!session) return null;

  const userId = session.user.id;
  let memberships = await db.membership.findMany({
    where: { userId },
    include: { organization: { select: { id: true, name: true, slug: true, currency: true } } },
    orderBy: { createdAt: "asc" },
  });
  if (memberships.length === 0) {
    // Autorreparación: usuarios creados sin organización (p. ej. por un fallo del hook de registro).
    await createPersonalOrganization(userId, session.user.name);
    memberships = await db.membership.findMany({
      where: { userId },
      include: { organization: { select: { id: true, name: true, slug: true, currency: true } } },
      orderBy: { createdAt: "asc" },
    });
  }

  const preferred = (await cookies()).get(ACTIVE_ORG_COOKIE)?.value;
  const membership = memberships.find((m) => m.organizationId === preferred) ?? memberships[0];

  return {
    organizationId: membership.organizationId,
    userId,
    role: membership.role,
    actorType: "USER",
    correlationId: (await headers()).get("x-correlation-id") ?? randomUUID(),
    user: { id: session.user.id, name: session.user.name, email: session.user.email },
    organization: membership.organization,
  };
});

/** Igual que `getTenantOrNull`, pero sin sesión redirige a /login. */
export const requireTenant = cache(async (): Promise<TenantSession> => (await getTenantOrNull()) ?? redirect("/login"));
