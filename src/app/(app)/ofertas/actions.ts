"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { PolicyError } from "@/server/errors";
import { requireTenant } from "@/server/tenancy";
import {
  addOfferExperiment,
  changeOfferStatus,
  createOffer,
  createOfferVersion,
  draftOfferVersionWithAgent,
  recordOfferExperimentResult,
  renameOffer,
  submitOfferForApproval,
} from "@/server/modules/offers/service";
import { archiveComplementaryOffer, submitComplementaryOffer, updateComplementaryOffer } from "@/server/modules/offers/complementary";

export async function createOfferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let createdId: string | undefined;
  const state = await runAction(formData, async () => {
    createdId = (await createOffer(tenant, formToObject(formData))).id;
  });
  if (state?.ok && createdId) redirect(`/ofertas/${createdId}`);
  return state;
}

export async function renameOfferAction(offerId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await renameOffer(tenant, offerId, formData.get("name"));
    revalidatePath(`/ofertas/${offerId}`);
    return "Nombre actualizado.";
  });
}

export async function createOfferVersionAction(offerId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const version = await createOfferVersion(tenant, offerId, formToObject(formData));
    revalidatePath(`/ofertas/${offerId}`);
    return `Versión ${version.versionNumber} creada. Solicita su aprobación para que entre en vigor.`;
  });
}

export async function submitOfferAction(offerId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const approval = await submitOfferForApproval(tenant, offerId);
    revalidatePath(`/ofertas/${offerId}`);
    revalidatePath("/aprobaciones");
    return approval.autoApproved
      ? "Versión aprobada automáticamente en modo dueño único. Queda registrada en Aprobaciones."
      : "Solicitud de aprobación enviada.";
  });
}

export async function changeOfferStatusAction(offerId: string, transition: "publish" | "unpublish" | "archive" | "restore", _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await changeOfferStatus(tenant, offerId, transition);
    revalidatePath(`/ofertas/${offerId}`);
    revalidatePath("/ofertas");
    return "Estado actualizado.";
  });
}

export async function draftWithAgentAction(offerId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const result = await draftOfferVersionWithAgent(tenant, offerId);
    if (result.status !== "SUCCEEDED") throw new PolicyError(result.error ?? "El agente no pudo completar la propuesta. Consulta el detalle en Agentes.");
    revalidatePath(`/ofertas/${offerId}`);
    return `Nueva versión en borrador creada por el estratega${result.simulated ? " (simulada: contenido de ejemplo)" : ""}. Revísala antes de solicitar aprobación.`;
  });
}

export async function addOfferExperimentAction(offerId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await addOfferExperiment(tenant, offerId, formToObject(formData));
    revalidatePath(`/ofertas/${offerId}`);
    return "Experimento registrado.";
  });
}

// --- Ofertas complementarias (order bump, upsell y downsell) ---

export async function updateComplementAction(complementId: string, offerId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const values = formToObject(formData);
    const result = await updateComplementaryOffer(tenant, complementId, values);
    revalidatePath(`/ofertas/${offerId}`);
    revalidatePath("/aprobaciones");
    if (values.intent === "link") {
      return result.pageUpdated === false
        ? "Enlace guardado. La página está publicada: despublícala y vuelve a solicitar su publicación para usar el enlace nuevo."
        : "Enlace guardado.";
    }
    return result.reopened ? "Cambios guardados. Vuelve a estar en borrador: pide de nuevo su aprobación." : "Cambios guardados.";
  });
}

export async function submitComplementAction(complementId: string, offerId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const approval = await submitComplementaryOffer(tenant, complementId);
    revalidatePath(`/ofertas/${offerId}`);
    revalidatePath("/aprobaciones");
    return approval.autoApproved
      ? "Aprobada automáticamente en modo dueño único. Queda registrada en Aprobaciones."
      : "Solicitud de aprobación enviada.";
  });
}

export async function archiveComplementAction(complementId: string, offerId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await archiveComplementaryOffer(tenant, complementId);
    revalidatePath(`/ofertas/${offerId}`);
    revalidatePath("/aprobaciones");
    return "Oferta complementaria archivada.";
  });
}

export async function recordOfferExperimentAction(experimentId: string, offerId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await recordOfferExperimentResult(tenant, experimentId, formToObject(formData));
    revalidatePath(`/ofertas/${offerId}`);
    return "Resultado guardado.";
  });
}
