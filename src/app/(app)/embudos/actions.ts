"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { bulkInput, bulkMessage, formToObject, runAction, type ActionState } from "@/server/actions";
import {
  addFunnelStep,
  bulkFunnels,
  deleteFunnel,
  moveFunnelStep,
  removeFunnelStep,
  setFunnelArchived,
  setFunnelCheckoutUrl,
  updateFunnel,
} from "@/server/modules/funnels/service";
import { enqueueJob } from "@/server/modules/jobs/service";
import { cloneAndLaunch, launchFunnel } from "@/server/modules/launch/service";
import { publishFunnelPages } from "@/server/modules/sales-pages/publish";
import { requireTenant } from "@/server/tenancy";

function refresh(funnelId: string) {
  revalidatePath(`/embudos/${funnelId}`);
  revalidatePath("/embudos");
  revalidatePath("/paginas");
}

export async function createFunnelAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let target: string | undefined;
  const state = await runAction(formData, async () => {
    const result = await launchFunnel(tenant, formToObject(formData));
    revalidatePath("/embudos");
    revalidatePath("/paginas");
    if (result.campaignId) revalidatePath("/campanas");
    if (result.jobId) revalidatePath("/tareas");
    const flags = [result.campaignId ? "campana=1" : "", result.jobId ? "redaccion=1" : ""].filter(Boolean);
    target = `/embudos/${result.funnelId}?creado=1${flags.length ? `&${flags.join("&")}` : ""}`;
  });
  if (state?.ok && target) redirect(target);
  return state;
}

export async function cloneFunnelAction(funnelId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let target: string | undefined;
  const state = await runAction(formData, async () => {
    const result = await cloneAndLaunch(tenant, funnelId, formToObject(formData));
    revalidatePath("/embudos");
    revalidatePath("/paginas");
    if (result.jobId) revalidatePath("/tareas");
    const flags = [result.otherProduct ? "otro=1" : "", result.jobId ? "redaccion=1" : ""].filter(Boolean);
    target = `/embudos/${result.funnelId}?duplicado=1${flags.length ? `&${flags.join("&")}` : ""}`;
  });
  if (state?.ok && target) redirect(target);
  return state;
}

export async function updateFunnelAction(funnelId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateFunnel(tenant, funnelId, formToObject(formData));
    refresh(funnelId);
    return "Embudo actualizado.";
  });
}

export async function setFunnelArchivedAction(funnelId: string, archived: boolean, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await setFunnelArchived(tenant, funnelId, archived);
    refresh(funnelId);
    return archived ? "Embudo archivado." : "Embudo restaurado.";
  });
}

export async function deleteFunnelAction(funnelId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  const state = await runAction(formData, async () => {
    await deleteFunnel(tenant, funnelId);
    revalidatePath("/embudos");
    revalidatePath("/paginas");
  });
  if (state?.ok) redirect("/embudos");
  return state;
}

/** Archivar, restaurar o eliminar desde la lista: una fila o las marcadas. */
export async function bulkFunnelsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const result = await bulkFunnels(tenant, bulkInput(formData));
    revalidatePath("/embudos");
    revalidatePath("/paginas");
    const verb = { archive: ["archivado", "archivados"], restore: ["restaurado", "restaurados"], delete: ["eliminado", "eliminados"] }[result.intent] as [string, string];
    return bulkMessage(result, ["embudo", "embudos"], verb);
  });
}

export async function addFunnelStepAction(funnelId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await addFunnelStep(tenant, funnelId, formToObject(formData));
    refresh(funnelId);
    return "Paso añadido al final.";
  });
}

export async function removeFunnelStepAction(funnelId: string, pageId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await removeFunnelStep(tenant, funnelId, pageId);
    refresh(funnelId);
    revalidatePath(`/paginas/${pageId}`);
    return "Paso quitado del embudo (la página se conserva).";
  });
}

export async function moveFunnelStepAction(funnelId: string, pageId: string, direction: "up" | "down", _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await moveFunnelStep(tenant, funnelId, pageId, direction);
    refresh(funnelId);
  });
}

export async function copywriteFunnelAction(funnelId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const { deduplicated } = await enqueueJob(tenant, "funnel.copywrite", { ...formToObject(formData), funnelId });
    revalidatePath("/tareas");
    return deduplicated
      ? "Ya hay una redacción de este embudo pendiente."
      : "Redacción en cola. La ejecuta el proceso de trabajo (npm run worker); sigue su estado en Tareas y revisa cada página antes de publicarla.";
  });
}

export async function setFunnelCheckoutUrlAction(funnelId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const { updated, skipped } = await setFunnelCheckoutUrl(tenant, funnelId, formToObject(formData));
    refresh(funnelId);
    const note = skipped ? ` ${skipped === 1 ? "1 página no estaba en borrador y no se cambió" : `${skipped} páginas no estaban en borrador y no se cambiaron`}.` : "";
    return `Enlace de pago puesto en ${updated === 1 ? "1 página de venta" : `${updated} páginas de venta`}.${note}`;
  });
}

export async function requestFunnelPublishAction(funnelId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const r = await publishFunnelPages(tenant, funnelId);
    refresh(funnelId);
    revalidatePath("/aprobaciones");
    const parts = [
      r.published ? `${r.published} publicada(s)` : "",
      r.pending ? `${r.pending} pendiente(s) de aprobación` : "",
      r.blocked ? `${r.blocked} con cambios pendientes` : "",
    ].filter(Boolean);
    return parts.length ? `Listo: ${parts.join(", ")}.` : "No hay páginas en borrador.";
  });
}
