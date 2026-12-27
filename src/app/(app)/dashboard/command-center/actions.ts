"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { answerLaunchQuestions, approveLaunch, confirmLaunchEstimates, sendMessage, setAutopilot, startLaunch } from "@/server/modules/command-center/service";
import { requestMedia } from "@/server/modules/media/service";
import { cancelWorkflow, requestAdjustments, retryWorkflow } from "@/server/modules/workflows/engine";
import { requireTenant } from "@/server/tenancy";

const PATH = "/dashboard/command-center";

export async function sendMessageAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const { workflowId } = await sendMessage(tenant, formToObject(formData));
    revalidatePath(PATH);
    redirect(`${PATH}?id=${workflowId}`);
  });
}

export async function startLaunchAction(workflowId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await startLaunch(tenant, workflowId, formToObject(formData));
    revalidatePath(PATH);
    return "En marcha.";
  });
}

export async function approveLaunchAction(workflowId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const message = await approveLaunch(tenant, workflowId, formToObject(formData));
    revalidatePath("/", "layout");
    return message;
  });
}

export async function answerQuestionsAction(workflowId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await answerLaunchQuestions(tenant, workflowId, formToObject(formData));
    revalidatePath(PATH);
    return "Guardado. Los agentes están mejorando la página con tus respuestas.";
  });
}

export async function confirmEstimatesAction(workflowId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await confirmLaunchEstimates(tenant, workflowId);
    revalidatePath(PATH);
    return "Confirmado.";
  });
}

export async function requestAdjustmentsAction(workflowId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await requestAdjustments(tenant, workflowId, formToObject(formData));
    revalidatePath(PATH);
    return "Los agentes ya están con tus ajustes.";
  });
}

export async function retryLaunchAction(workflowId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await retryWorkflow(tenant, workflowId, formToObject(formData));
    revalidatePath(PATH);
    return "Reintentando.";
  });
}

export async function cancelLaunchAction(workflowId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await cancelWorkflow(tenant, workflowId);
    revalidatePath(PATH);
    return "Cancelado.";
  });
}

export async function requestMediaAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const asset = await requestMedia(tenant, formToObject(formData));
    revalidatePath(PATH);
    return asset.simulated ? "Simulado: no se generó ningún archivo ni se gastó nada." : "Generando. Aparecerá aquí en cuanto esté.";
  });
}

export async function setAutopilotAction(enabled: boolean, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await setAutopilot(tenant, enabled);
    revalidatePath(PATH);
    return enabled ? "Activado." : "En pausa.";
  });
}
