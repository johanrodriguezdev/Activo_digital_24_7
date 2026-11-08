"use server";

import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import {
  cancelJob,
  createScheduledTask,
  deleteScheduledTask,
  enqueueJob,
  retryJob,
  runScheduledTaskNow,
  setScheduledTaskEnabled,
} from "@/server/modules/jobs/service";
import { requireTenant } from "@/server/tenancy";

export async function enqueueFollowupsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const { deduplicated } = await enqueueJob(tenant, "crm.suggest-followups", formToObject(formData), { priority: 5 });
    revalidatePath("/tareas");
    return deduplicated ? "Ya hay una tarea igual pendiente." : "Tarea en cola. La ejecuta el proceso de trabajo (npm run worker).";
  });
}

export async function enqueueSalesAgentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const { deduplicated } = await enqueueJob(tenant, "crm.qualify-leads", formToObject(formData), { priority: 3 });
    revalidatePath("/tareas");
    return deduplicated ? "El agente comercial ya tiene una ejecución pendiente." : "Agente comercial en cola. Lo ejecuta el proceso de trabajo (npm run worker).";
  });
}

export async function cancelJobAction(jobId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await cancelJob(tenant, jobId);
    revalidatePath("/tareas");
    return "Tarea cancelada.";
  });
}

export async function retryJobAction(jobId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await retryJob(tenant, jobId);
    revalidatePath("/tareas");
    return "Tarea en cola de nuevo.";
  });
}

export async function createScheduleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await createScheduledTask(tenant, formToObject(formData));
    revalidatePath("/tareas");
    return "Programación creada.";
  });
}

export async function toggleScheduleAction(taskId: string, enabled: boolean, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await setScheduledTaskEnabled(tenant, taskId, enabled);
    revalidatePath("/tareas");
    return enabled ? "Programación activada." : "Programación pausada.";
  });
}

export async function runScheduleNowAction(taskId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const { deduplicated } = await runScheduledTaskNow(tenant, taskId);
    revalidatePath("/tareas");
    return deduplicated ? "Ya hay una ejecución pendiente." : "Tarea en cola.";
  });
}

export async function deleteScheduleAction(taskId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await deleteScheduledTask(tenant, taskId);
    revalidatePath("/tareas");
    return "Programación eliminada.";
  });
}
