"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { bulkInput, bulkMessage, formToObject, runAction, type ActionState } from "@/server/actions";
import { PolicyError } from "@/server/errors";
import {
  bulkCampaigns,
  changeCampaignStatus,
  createCampaign,
  createVariant,
  deleteCampaign,
  generateVariants,
  recordVariantResults,
  setVariantStatus,
  updateCampaign,
  updateVariant,
} from "@/server/modules/campaigns/service";
import { requireTenant } from "@/server/tenancy";

export async function createCampaignAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let createdId: string | undefined;
  const state = await runAction(formData, async () => {
    createdId = (await createCampaign(tenant, formToObject(formData))).id;
  });
  if (state?.ok && createdId) redirect(`/campanas/${createdId}`);
  return state;
}

export async function updateCampaignAction(campaignId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateCampaign(tenant, campaignId, formToObject(formData));
    revalidatePath(`/campanas/${campaignId}`);
    return "Campaña actualizada.";
  });
}

export async function changeCampaignStatusAction(campaignId: string, status: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await changeCampaignStatus(tenant, campaignId, status);
    revalidatePath(`/campanas/${campaignId}`);
    revalidatePath("/campanas");
    return status === "DRAFT" ? "Campaña restaurada como borrador." : status === "ARCHIVED" ? "Campaña archivada." : "Estado actualizado.";
  });
}

export async function deleteCampaignAction(campaignId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  const state = await runAction(formData, async () => {
    await deleteCampaign(tenant, campaignId);
    // Los pedidos y gastos de prueba quedan sin campaña y una página enlazada puede quedar libre para borrarse.
    for (const path of ["/campanas", "/pedidos", "/gastos", "/paginas"]) revalidatePath(path);
  });
  // redirect fuera de runAction: lanza una excepción que no debe capturarse.
  if (state?.ok) redirect("/campanas");
  return state;
}

/** Archivar, restaurar o eliminar desde la lista: una fila o las marcadas. */
export async function bulkCampaignsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const result = await bulkCampaigns(tenant, bulkInput(formData));
    revalidatePath("/campanas");
    if (result.intent === "delete") for (const path of ["/pedidos", "/gastos", "/paginas"]) revalidatePath(path);
    const verb: Record<typeof result.intent, [string, string]> = {
      archive: ["archivada", "archivadas"],
      restore: ["restaurada como borrador", "restauradas como borrador"],
      delete: ["eliminada", "eliminadas"],
    };
    return bulkMessage(result, ["campaña", "campañas"], verb[result.intent]);
  });
}

export async function createVariantAction(campaignId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await createVariant(tenant, campaignId, formToObject(formData));
    revalidatePath(`/campanas/${campaignId}`);
    return "Variante añadida en borrador.";
  });
}

export async function updateVariantAction(campaignId: string, variantId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateVariant(tenant, campaignId, variantId, formToObject(formData));
    revalidatePath(`/campanas/${campaignId}`);
    return "Variante guardada.";
  });
}

export async function setVariantStatusAction(campaignId: string, variantId: string, status: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await setVariantStatus(tenant, campaignId, variantId, status);
    revalidatePath(`/campanas/${campaignId}`);
    return status === "APPROVED" ? "Variante aprobada." : "Variante archivada.";
  });
}

export async function recordVariantResultsAction(campaignId: string, variantId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await recordVariantResults(tenant, campaignId, variantId, formToObject(formData));
    revalidatePath(`/campanas/${campaignId}`);
    return "Resultados guardados.";
  });
}

export async function generateVariantsAction(campaignId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const result = await generateVariants(tenant, campaignId, formToObject(formData));
    if (result.status !== "SUCCEEDED") throw new PolicyError(`El asistente de campañas no pudo completar la tarea: ${result.error ?? "error desconocido"}.`);
    revalidatePath(`/campanas/${campaignId}`);
    return result.simulated
      ? `${result.created} variante(s) simuladas (sin proveedor real): edítalas antes de aprobarlas.`
      : `${result.created} variante(s) en borrador. Revísalas antes de aprobarlas.`;
  });
}
