"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { createExpense, deleteExpense, updateExpense } from "@/server/modules/finance/expenses";
import { requireTenant } from "@/server/tenancy";

export async function createExpenseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await createExpense(tenant, formToObject(formData));
    revalidatePath("/gastos");
    return "Gasto registrado.";
  });
}

export async function updateExpenseAction(expenseId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateExpense(tenant, expenseId, formToObject(formData));
    revalidatePath("/gastos");
    revalidatePath(`/gastos/${expenseId}`);
    return "Gasto actualizado.";
  });
}

export async function deleteExpenseAction(expenseId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  const state = await runAction(formData, async () => {
    await deleteExpense(tenant, expenseId);
    revalidatePath("/gastos");
  });
  if (state?.ok) redirect("/gastos");
  return state;
}
