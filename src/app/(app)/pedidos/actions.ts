"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { ValidationError } from "@/server/errors";
import { addPayment, addRefund, changeOrderStatus, createOrder, itemRowsFromForm, setPaymentStatus, updateOrderCosts } from "@/server/modules/finance/orders";
import { requireTenant } from "@/server/tenancy";

export async function createOrderAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let createdId: string | undefined;
  const state = await runAction(formData, async () => {
    const values = formToObject(formData);
    const items = itemRowsFromForm(values);
    if (items.length === 0) throw new ValidationError("Añade al menos una línea al pedido (producto, oferta o descripción con precio).");
    createdId = (await createOrder(tenant, { ...values, items })).id;
  });
  if (state?.ok && createdId) redirect(`/pedidos/${createdId}`);
  return state;
}

function revalidateOrder(orderId: string) {
  revalidatePath(`/pedidos/${orderId}`);
  revalidatePath("/pedidos");
}

export async function updateOrderCostsAction(orderId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateOrderCosts(tenant, orderId, formToObject(formData));
    revalidateOrder(orderId);
    return "Costes actualizados.";
  });
}

export async function changeOrderStatusAction(orderId: string, status: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await changeOrderStatus(tenant, orderId, status);
    revalidateOrder(orderId);
    return "Estado actualizado.";
  });
}

export async function addPaymentAction(orderId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await addPayment(tenant, orderId, formToObject(formData));
    revalidateOrder(orderId);
    return "Pago registrado.";
  });
}

export async function setPaymentStatusAction(orderId: string, paymentId: string, status: "CONFIRMED" | "FAILED", _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await setPaymentStatus(tenant, paymentId, status);
    revalidateOrder(orderId);
    return status === "CONFIRMED" ? "Pago confirmado." : "Pago marcado como fallido.";
  });
}

export async function addRefundAction(orderId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await addRefund(tenant, orderId, formToObject(formData));
    revalidateOrder(orderId);
    return "Devolución registrada.";
  });
}
