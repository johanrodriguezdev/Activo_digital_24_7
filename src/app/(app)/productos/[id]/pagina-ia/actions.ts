"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { approveFlowOffer, cancelSalesPageFlow, resumeSalesPageFlow, startSalesPageFlow } from "@/server/modules/sales-page-flow/service";
import { requireTenant } from "@/server/tenancy";

/** Campo de formulario como texto (los identificadores los valida el servicio). */
function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function revalidateFlow(productId: string, flowId: string) {
  revalidatePath(`/productos/${productId}/pagina-ia/${flowId}`);
  revalidatePath(`/productos/${productId}`);
  revalidatePath("/aprobaciones");
  revalidatePath("/tareas");
}

/**
 * Inicia el flujo (o abre el que ya está en curso) y lleva a su pantalla. Lo usan la ficha del producto,
 * la del embudo y «Lanzar embudo» (con el tipo elegido en `funnelTemplate`; vacío = lo recomienda la IA).
 */
export async function startSalesPageFlowAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let target: string | undefined;
  const state = await runAction(formData, async () => {
    const input = formToObject(formData);
    const { flowId, existing, productId } = await startSalesPageFlow(tenant, input);
    revalidatePath(`/productos/${productId}`);
    revalidatePath("/embudos");
    revalidatePath("/tareas");
    target = `/productos/${productId}/pagina-ia/${flowId}${existing ? "?existente=1" : ""}`;
  });
  if (state?.ok && target) redirect(target);
  return state;
}

export async function approveFlowOfferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const flowId = field(formData, "flowId");
    await approveFlowOffer(tenant, flowId);
    revalidateFlow(field(formData, "productId"), flowId);
    revalidatePath("/ofertas", "layout");
    return "Oferta aprobada. El flujo continúa en segundo plano.";
  });
}

export async function resumeSalesPageFlowAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const flowId = field(formData, "flowId");
    await resumeSalesPageFlow(tenant, flowId);
    revalidateFlow(field(formData, "productId"), flowId);
    return "Flujo en cola de nuevo.";
  });
}

export async function cancelSalesPageFlowAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const flowId = field(formData, "flowId");
    await cancelSalesPageFlow(tenant, flowId);
    revalidateFlow(field(formData, "productId"), flowId);
    return "Flujo cancelado.";
  });
}
