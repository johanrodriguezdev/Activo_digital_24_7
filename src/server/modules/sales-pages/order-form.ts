import "server-only";
import { audit } from "@/server/audit";
import { db, type Tx } from "@/server/db";
import { PolicyError } from "@/server/errors";
import { assertCan, type TenantContext } from "@/server/permissions";
import { EMPTY_CONTENT, isCheckoutButton, ORDER_FORM_LINK, readContent, type SectionContent } from "./content";

/**
 * Pedido contra entrega: un formulario en la propia página de venta, sin enlace de pago. El texto es fijo (no
 * lo redacta la IA) porque describe lo que hace la aplicación: registrar el pedido para que una persona lo
 * confirme. Los botones de compra sin destino llevan al formulario; un enlace puesto por una persona se respeta.
 */
const ORDER_FORM_CONTENT: SectionContent = {
  ...EMPTY_CONTENT,
  orderForm: true,
  askPhone: true,
  title: "Haz tu pedido",
  body: "Déjanos tus datos de entrega y te contactamos para confirmar. Pagas en efectivo al recibirlo.",
  ctaLabel: "Confirmar mi pedido",
};

/** Añade el formulario tras el precio en las páginas de venta en borrador. Devuelve cuántas quedaron listas. */
export async function addOrderForms(ctx: TenantContext, pageIds: string[], tx: Tx): Promise<number> {
  const pages = await tx.salesPage.findMany({
    where: { id: { in: pageIds }, organizationId: ctx.organizationId, kind: "SALES", status: "DRAFT" },
    select: { id: true, sections: { orderBy: { position: "asc" } } },
  });
  for (const page of pages) {
    const sections = page.sections.map((s) => ({ ...s, content: readContent(s.content) }));
    const form = sections.find((s) => s.type === "LEAD_FORM" && s.content.orderForm);
    if (form) await tx.salesPageSection.update({ where: { id: form.id }, data: { enabled: true } });
    else {
      const after = sections.find((s) => s.type === "PRICING") ?? sections.at(-1);
      const position = (after?.position ?? 0) + 1;
      await tx.salesPageSection.updateMany({ where: { pageId: page.id, position: { gte: position } }, data: { position: { increment: 1 } } });
      await tx.salesPageSection.create({ data: { pageId: page.id, type: "LEAD_FORM", position, enabled: true, content: ORDER_FORM_CONTENT } });
    }
    for (const s of sections) {
      if (isCheckoutButton(s.type, s.content) && !s.content.ctaUrl) await tx.salesPageSection.update({ where: { id: s.id }, data: { content: { ...s.content, ctaUrl: ORDER_FORM_LINK } } });
    }
  }
  return pages.length;
}

/** Activa el pedido contra entrega en un embudo ya creado (lo decide una persona al publicar). */
export async function enableFunnelOrderForm(ctx: TenantContext, funnelId: string): Promise<void> {
  assertCan(ctx, "data:write");
  await db.$transaction(async (tx) => {
    const pages = await tx.salesPage.findMany({ where: { funnelId, organizationId: ctx.organizationId }, select: { id: true } });
    const ready = await addOrderForms(ctx, pages.map((p) => p.id), tx);
    if (!ready) throw new PolicyError("El embudo no tiene páginas de venta en borrador.");
    await audit(ctx, { action: "funnel.order_form", entityType: "Funnel", entityId: funnelId, riskLevel: 1, metadata: { pages: ready } }, tx);
  });
}
