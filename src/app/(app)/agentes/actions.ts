"use server";

import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { activatePromptVersion, createPromptVersion, importCodePromptVersion } from "@/server/modules/agents/service";
import { requireTenant } from "@/server/tenancy";

export async function createPromptVersionAction(agentKey: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const version = await createPromptVersion(tenant, agentKey, formToObject(formData));
    revalidatePath(`/agentes/${agentKey}`);
    return `Versión ${version.version} creada. Actívala para empezar a usarla.`;
  });
}

export async function activatePromptVersionAction(versionId: string, agentKey: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await activatePromptVersion(tenant, versionId);
    revalidatePath(`/agentes/${agentKey}`);
    return "Versión activada.";
  });
}

export async function importCodePromptVersionAction(agentKey: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const version = await importCodePromptVersion(tenant, agentKey);
    revalidatePath(`/agentes/${agentKey}`);
    return `Instrucciones del código copiadas como versión ${version.version}. Revísalas y actívalas cuando quieras.`;
  });
}
