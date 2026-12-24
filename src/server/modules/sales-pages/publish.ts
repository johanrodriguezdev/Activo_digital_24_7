import "server-only";
import { decideApproval } from "@/server/modules/approvals/service";
import { funnelReadiness } from "@/server/modules/funnels/service";
import { can, type TenantContext } from "@/server/permissions";
import { requestPublish } from "./service";

/**
 * Publicación en un clic. Quien puede aprobar no tiene que pedirse permiso a sí mismo: si la
 * organización exige aprobación, se crea la solicitud y la aprueba a su nombre en el mismo paso
 * (queda en Aprobaciones y en la auditoría). Quien no puede aprobar solo deja la solicitud pendiente.
 * Las reglas de publicación (oferta aprobada, sin texto simulado…) se comprueban igual en ambos casos.
 * Si la regla del dueño único ya la aprobó dentro de `requestPublish`, llega publicada y sale aquí.
 */
export async function publishSalesPage(ctx: TenantContext, pageId: string) {
  const result = await requestPublish(ctx, pageId);
  if (result.published || !result.approval || !selfApproves(ctx)) return result;
  await decideApproval(ctx, result.approval.id, { decision: "APPROVED", note: "Publicada directamente por una persona que puede aprobar." });
  return { published: true as const, approval: result.approval };
}

/** Publica (o solicita publicar) todas las páginas en borrador del embudo que ya cumplen las reglas. */
export async function publishFunnelPages(ctx: TenantContext, funnelId: string) {
  const { pages } = await funnelReadiness(ctx, funnelId);
  const outcome = { published: 0, pending: 0, blocked: 0 };
  for (const page of pages) {
    if (page.status !== "DRAFT") continue;
    if (page.problems.length) {
      outcome.blocked += 1;
      continue;
    }
    const result = await publishSalesPage(ctx, page.id);
    if (result.published) outcome.published += 1;
    else outcome.pending += 1;
  }
  return outcome;
}

/** Solo una persona con permiso de aprobación publica sin esperar a otra. */
export function selfApproves(ctx: TenantContext) {
  return ctx.actorType === "USER" && can(ctx, "approvals:decide");
}
