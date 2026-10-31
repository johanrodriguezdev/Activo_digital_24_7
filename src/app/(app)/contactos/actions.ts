"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { ValidationError } from "@/server/errors";
import { createContact, mergeContacts, recordConsent, updateContact } from "@/server/modules/crm/contacts";
import { addInteraction, createTask } from "@/server/modules/crm/leads";
import { requireTenant } from "@/server/tenancy";

export async function createContactAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let createdId: string | undefined;
  const state = await runAction(formData, async () => {
    createdId = (await createContact(tenant, formToObject(formData))).id;
  });
  if (state?.ok && createdId) redirect(`/contactos/${createdId}`);
  return state;
}

export async function updateContactAction(contactId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateContact(tenant, contactId, formToObject(formData));
    revalidatePath(`/contactos/${contactId}`);
    return "Contacto actualizado.";
  });
}

export async function recordConsentAction(contactId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await recordConsent(tenant, contactId, formToObject(formData));
    revalidatePath(`/contactos/${contactId}`);
    return "Consentimiento registrado.";
  });
}

export async function addInteractionAction(contactId: string, returnPath: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await addInteraction(tenant, contactId, formToObject(formData));
    revalidatePath(returnPath);
    return "Interacción registrada.";
  });
}

export async function createContactTaskAction(contactId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await createTask(tenant, { ...formToObject(formData), contactId });
    revalidatePath(`/contactos/${contactId}`);
    return "Tarea creada.";
  });
}

export async function mergeContactAction(keepId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const dropId = formData.get("dropId");
    if (typeof dropId !== "string" || !dropId) throw new ValidationError("Revisa los campos marcados.", { dropId: ["Elige el contacto duplicado."] });
    await mergeContacts(tenant, keepId, dropId);
    revalidatePath(`/contactos/${keepId}`);
    revalidatePath("/contactos");
    return "Contactos fusionados.";
  });
}
