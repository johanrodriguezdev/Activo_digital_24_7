"use server";

import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { deleteModelRoute, saveModelRoute } from "@/server/modules/admin/model-routes";
import { saveMediaModel } from "@/server/modules/media/service";
import { deleteModelPricing, saveModelPricing } from "@/server/modules/admin/pricing";
import { addMemberByEmail, changeMemberRole, removeMember, updateOrganizationSettings, updateSoleOwnerSettings } from "@/server/modules/organizations/service";
import { requireTenant } from "@/server/tenancy";

export async function updateSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateOrganizationSettings(tenant, formToObject(formData));
    revalidatePath("/", "layout");
    return "Configuración guardada.";
  });
}

export async function updateSoleOwnerSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateSoleOwnerSettings(tenant, formToObject(formData));
    revalidatePath("/", "layout");
    return "Modo dueño único guardado.";
  });
}

export async function addMemberAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await addMemberByEmail(tenant, formToObject(formData));
    revalidatePath("/admin/miembros");
    return "Miembro añadido.";
  });
}

export async function changeRoleAction(membershipId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await changeMemberRole(tenant, membershipId, String(formData.get("role") ?? ""));
    revalidatePath("/admin/miembros");
    return "Rol actualizado.";
  });
}

export async function removeMemberAction(membershipId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await removeMember(tenant, membershipId);
    revalidatePath("/admin/miembros");
    return "Miembro retirado.";
  });
}

export async function saveModelRouteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await saveModelRoute(tenant, formToObject(formData));
    revalidatePath("/", "layout");
    return "Ruta guardada.";
  });
}

export async function saveMediaModelAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await saveMediaModel(tenant, formToObject(formData));
    revalidatePath("/", "layout");
    return "Modelo guardado.";
  });
}

export async function deleteModelRouteAction(routeId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await deleteModelRoute(tenant, routeId);
    revalidatePath("/", "layout");
    return "Ruta eliminada.";
  });
}

export async function savePricingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await saveModelPricing(tenant, formToObject(formData));
    revalidatePath("/admin/precios");
    revalidatePath("/agentes");
    return "Tarifa guardada.";
  });
}

export async function deletePricingAction(pricingId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await deleteModelPricing(tenant, pricingId);
    revalidatePath("/admin/precios");
    return "Tarifa eliminada.";
  });
}
