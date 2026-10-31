"use server";

import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { cancelApproval, decideApproval } from "@/server/modules/approvals/service";
import { afterApprovalDecision } from "@/server/modules/sales-page-flow/service";
import { requireTenant } from "@/server/tenancy";

export async function decideApprovalAction(approvalId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const input = formToObject(formData);
    const result = await decideApproval(tenant, approvalId, input);
    // La decisión ya está guardada: si reanudar el flujo de página falla, no se revierte; se avisa.
    const resumed = await afterApprovalDecision(tenant, result).catch((error: unknown) => {
      console.error("No se pudo reanudar el flujo de página tras la aprobación", error);
      return null;
    });
    revalidatePath("/aprobaciones");
    revalidatePath("/ofertas", "layout");
    revalidatePath("/productos", "layout");
    if (resumed === null) return "Aprobada. No se pudo reanudar el flujo de página de venta: ábrelo y pulsa «Reanudar».";
    if (resumed > 0) return "Aprobada. El flujo de página de venta continúa en segundo plano.";
    return input.decision === "APPROVED" ? "Aprobada." : "Rechazada.";
  });
}

export async function cancelApprovalAction(approvalId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await cancelApproval(tenant, approvalId);
    revalidatePath("/aprobaciones");
    revalidatePath("/ofertas", "layout");
    return "Solicitud retirada.";
  });
}
