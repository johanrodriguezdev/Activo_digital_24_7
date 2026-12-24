"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { bulkInput, bulkMessage, formToObject, runAction, type ActionState } from "@/server/actions";
import { PolicyError, ValidationError } from "@/server/errors";
import { publishSalesPage } from "@/server/modules/sales-pages/publish";
import { requireTenant } from "@/server/tenancy";
import {
  addSection,
  bulkSalesPages,
  changeSalesPageStatus,
  createSalesPage,
  deleteSalesPage,
  duplicatePage,
  duplicateSection,
  generateWithCopywriter,
  moveSection,
  removeSection,
  updatePageDesign,
  updateSalesPage,
  updateSection,
  type PageTransition,
} from "@/server/modules/sales-pages/service";

export async function createSalesPageAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let createdId: string | undefined;
  const state = await runAction(formData, async () => {
    createdId = (await createSalesPage(tenant, formToObject(formData))).id;
  });
  if (state?.ok && createdId) redirect(`/paginas/${createdId}`);
  return state;
}

export async function updateSalesPageAction(pageId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateSalesPage(tenant, pageId, formToObject(formData));
    revalidatePath(`/paginas/${pageId}`);
    return "Página actualizada.";
  });
}

/** Selector de imagen del editor: «otra» usa la URL escrita; el resto, la imagen elegida (o ninguna). */
function withImageChoice(data: Record<string, unknown>): Record<string, unknown> {
  if (!("mediaChoice" in data)) return data;
  const { mediaChoice, mediaUrlCustom, ...rest } = data;
  return { ...rest, mediaUrl: mediaChoice === "otra" ? mediaUrlCustom : mediaChoice };
}

export async function updateSectionAction(pageId: string, sectionId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const data = formToObject(formData);
    try {
      await updateSection(tenant, pageId, sectionId, withImageChoice(data));
    } catch (error) {
      // Con el selector de imagen, el error de la imagen se marca en el campo «URL de otra imagen».
      if (error instanceof ValidationError && error.fieldErrors?.mediaUrl && "mediaChoice" in data) {
        throw new ValidationError(error.message, { ...error.fieldErrors, mediaUrlCustom: error.fieldErrors.mediaUrl });
      }
      throw error;
    }
    revalidatePath(`/paginas/${pageId}`);
    return "Sección guardada.";
  });
}

export async function moveSectionAction(pageId: string, sectionId: string, direction: "up" | "down", _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await moveSection(tenant, pageId, sectionId, direction);
    revalidatePath(`/paginas/${pageId}`);
  });
}

export async function generateCopyAction(pageId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const tone = formData.get("tone");
    const result = await generateWithCopywriter(tenant, pageId, { tone: typeof tone === "string" && tone.trim() ? tone.trim().slice(0, 200) : null });
    if (result.status !== "SUCCEEDED") throw new PolicyError(`El copywriter no pudo completar la redacción: ${result.error ?? "error desconocido"}.`);
    revalidatePath(`/paginas/${pageId}`);
    const urgency = result.urgencyDisabled ? " La urgencia se desactivó: actívala solo si tienes una urgencia real." : "";
    return (result.simulated
      ? "Texto generado con el proveedor simulado (no publicable): revísalo y reescríbelo, o configura un proveedor real."
      : "Texto generado. Revísalo antes de solicitar la publicación.") + urgency;
  });
}

export async function requestPublishAction(pageId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const result = await publishSalesPage(tenant, pageId);
    revalidatePath(`/paginas/${pageId}`);
    revalidatePath("/aprobaciones");
    return result.published ? "Página publicada." : "Solicitud de publicación enviada a Aprobaciones.";
  });
}

export async function changeSalesPageStatusAction(pageId: string, transition: PageTransition, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await changeSalesPageStatus(tenant, pageId, transition);
    revalidatePath(`/paginas/${pageId}`);
    revalidatePath("/paginas");
    return { unpublish: "Página despublicada.", archive: "Página archivada.", restore: "Página restaurada como borrador." }[transition];
  });
}

export async function deleteSalesPageAction(pageId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let funnelId: string | null | undefined;
  const state = await runAction(formData, async () => {
    funnelId = (await deleteSalesPage(tenant, pageId)).funnelId;
    revalidatePath("/paginas");
    revalidatePath("/embudos");
    if (funnelId) revalidatePath(`/embudos/${funnelId}`);
  });
  if (state?.ok) redirect(funnelId ? `/embudos/${funnelId}` : "/paginas");
  return state;
}

/** Archivar, restaurar o eliminar desde la lista: una fila o las marcadas. */
export async function bulkSalesPagesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const result = await bulkSalesPages(tenant, bulkInput(formData));
    revalidatePath("/paginas");
    revalidatePath("/embudos");
    const verb: Record<typeof result.intent, [string, string]> = {
      archive: ["archivada", "archivadas"],
      restore: ["restaurada como borrador", "restauradas como borrador"],
      delete: ["eliminada", "eliminadas"],
      unpublish: ["despublicada", "despublicadas"],
    };
    return bulkMessage(result, ["página", "páginas"], verb[result.intent]);
  });
}

export async function updatePageDesignAction(pageId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updatePageDesign(tenant, pageId, formToObject(formData));
    revalidatePath(`/paginas/${pageId}`);
    return "Diseño guardado.";
  });
}

export async function addSectionAction(pageId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await addSection(tenant, pageId, formToObject(formData));
    revalidatePath(`/paginas/${pageId}`);
    return "Sección añadida al final.";
  });
}

export async function duplicateSectionAction(pageId: string, sectionId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await duplicateSection(tenant, pageId, sectionId);
    revalidatePath(`/paginas/${pageId}`);
    return "Sección duplicada.";
  });
}

export async function removeSectionAction(pageId: string, sectionId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await removeSection(tenant, pageId, sectionId);
    revalidatePath(`/paginas/${pageId}`);
    return "Sección eliminada.";
  });
}

export async function duplicatePageAction(pageId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let createdId: string | undefined;
  const state = await runAction(formData, async () => {
    createdId = (await duplicatePage(tenant, pageId)).id;
    revalidatePath("/paginas");
  });
  if (state?.ok && createdId) redirect(`/paginas/${createdId}`);
  return state;
}
