"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { assertCanSwitchOrganization, changePassword, updateProfile } from "@/server/modules/account/service";
import { ACTIVE_ORG_COOKIE, requireTenant } from "@/server/tenancy";

export async function updateProfileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateProfile(tenant, formToObject(formData));
    revalidatePath("/", "layout");
    return "Perfil actualizado.";
  });
}

export async function changePasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  // Las contraseñas nunca se devuelven al formulario (runAction devolvería los valores si hay error).
  const result = await runAction(null, async () => {
    await changePassword(tenant, formToObject(formData), await headers());
    return "Contraseña cambiada. Se cerraron tus otras sesiones.";
  });
  return result;
}

/** Cambia la organización activa (solo si la persona es miembro) y vuelve al panel. */
export async function switchOrganizationAction(organizationId: string): Promise<void> {
  const tenant = await requireTenant();
  await assertCanSwitchOrganization(tenant, organizationId);
  (await cookies()).set(ACTIVE_ORG_COOKIE, organizationId, { path: "/", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
  redirect("/dashboard");
}
