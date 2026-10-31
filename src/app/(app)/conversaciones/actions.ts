"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { sendCustomerMessage, sendHumanReply, setConversationStatus, startConversation } from "@/server/modules/conversations/service";
import { requireTenant } from "@/server/tenancy";

export async function startConversationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let createdId: string | undefined;
  const state = await runAction(formData, async () => {
    createdId = (await startConversation(tenant, formToObject(formData))).id;
  });
  if (state?.ok && createdId) redirect(`/conversaciones/${createdId}`);
  return state;
}

export async function sendCustomerMessageAction(conversationId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const result = await sendCustomerMessage(tenant, conversationId, formToObject(formData));
    revalidatePath(`/conversaciones/${conversationId}`);
    revalidatePath("/conversaciones");
    if (result.escalated) return "La conversación está escalada: el asistente no responde y debe contestar una persona.";
    return result.run?.simulated ? "Respuesta generada con el proveedor simulado (no es un modelo real)." : undefined;
  });
}

export async function sendHumanReplyAction(conversationId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await sendHumanReply(tenant, conversationId, formToObject(formData));
    revalidatePath(`/conversaciones/${conversationId}`);
  });
}

export async function setConversationStatusAction(conversationId: string, status: "CLOSED" | "OPEN", _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await setConversationStatus(tenant, conversationId, status);
    revalidatePath(`/conversaciones/${conversationId}`);
    revalidatePath("/conversaciones");
    return status === "CLOSED" ? "Conversación cerrada." : "Conversación reabierta.";
  });
}
