"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { PolicyError } from "@/server/errors";
import { changeLeadStage, createLead, createTask, setTaskStatus, suggestFollowup, updateLead } from "@/server/modules/crm/leads";
import { requireTenant } from "@/server/tenancy";

export async function createLeadAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let createdId: string | undefined;
  const state = await runAction(formData, async () => {
    createdId = (await createLead(tenant, formToObject(formData))).id;
  });
  if (state?.ok && createdId) redirect(`/prospectos/${createdId}`);
  return state;
}

export async function updateLeadAction(leadId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateLead(tenant, leadId, formToObject(formData));
    revalidatePath(`/prospectos/${leadId}`);
    return "Prospecto actualizado.";
  });
}

export async function changeLeadStageAction(leadId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await changeLeadStage(tenant, leadId, formToObject(formData));
    revalidatePath(`/prospectos/${leadId}`);
    revalidatePath("/prospectos");
    return "Etapa actualizada.";
  });
}

export async function createLeadTaskAction(leadId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await createTask(tenant, { ...formToObject(formData), leadId });
    revalidatePath(`/prospectos/${leadId}`);
    return "Tarea creada.";
  });
}

export async function setTaskStatusAction(taskId: string, status: "DONE" | "CANCELLED" | "OPEN", returnPath: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await setTaskStatus(tenant, taskId, status);
    revalidatePath(returnPath);
    revalidatePath("/prospectos/tareas");
  });
}

export async function suggestFollowupAction(leadId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const { result, task } = await suggestFollowup(tenant, leadId);
    if (result.status !== "SUCCEEDED" || !task) throw new PolicyError(`El asistente de seguimiento no pudo completar la sugerencia: ${result.error ?? "error desconocido"}.`);
    revalidatePath(`/prospectos/${leadId}`);
    return result.simulated
      ? "Sugerencia creada como tarea con el proveedor simulado: el mensaje no es de un modelo real. No se envió nada."
      : "Sugerencia creada como tarea. No se envió nada: revisa el mensaje en la ejecución del agente.";
  });
}
