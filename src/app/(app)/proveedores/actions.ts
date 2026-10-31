"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { requireTenant } from "@/server/tenancy";
import { createSupplier, deleteSupplier, updateSupplier } from "@/server/modules/suppliers/service";

export async function createSupplierAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let createdId: string | undefined;
  const state = await runAction(formData, async () => {
    createdId = (await createSupplier(tenant, formToObject(formData))).id;
    revalidatePath("/proveedores");
  });
  if (state?.ok && createdId) redirect(`/proveedores/${createdId}`);
  return state;
}

export async function updateSupplierAction(supplierId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateSupplier(tenant, supplierId, formToObject(formData));
    revalidatePath("/proveedores");
    revalidatePath(`/proveedores/${supplierId}`);
    return "Proveedor actualizado.";
  });
}

export async function deleteSupplierAction(supplierId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  const state = await runAction(formData, async () => {
    await deleteSupplier(tenant, supplierId);
    revalidatePath("/proveedores");
  });
  if (state?.ok) redirect("/proveedores");
  return state;
}
