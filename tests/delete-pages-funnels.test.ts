import { describe, expect, it } from "vitest";
import { bulkInput, bulkMessage } from "@/server/actions";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError, ValidationError } from "@/server/errors";
import { decideApproval } from "@/server/modules/approvals/service";
import { bulkFunnels, createFunnel, deleteFunnel, getFunnel } from "@/server/modules/funnels/service";
import { createOffer, submitOfferForApproval } from "@/server/modules/offers/service";
import { createProduct } from "@/server/modules/products/service";
import { bulkSalesPages, changeSalesPageStatus, createSalesPage, deleteSalesPage } from "@/server/modules/sales-pages/service";
import { addMember, createTestTenant } from "./helpers";

async function setup() {
  // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
  const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
  const product = await createProduct(owner, { name: "Curso de café", type: "DIGITAL", currency: "COP", price: "200000", unitCost: "20000" });
  const offer = await createOffer(owner, { name: "Lanzamiento", productId: product.id, valueProposition: "Aprende café", customerSegment: "Aficionados", price: "180000", currency: "COP" });
  const approval = await submitOfferForApproval(owner, offer.id);
  await decideApproval(owner, approval.id, { decision: "APPROVED" });
  return { owner, product, offer };
}

const event = (organizationId: string, data: { salesPageId?: string; funnelId?: string; dataOrigin: "REAL" | "TEST" | "DEMO" }) =>
  db.analyticsEvent.create({ data: { organizationId, type: "page_view", ...data } });

describe("eliminar páginas", () => {
  it("borra un borrador con sus secciones y eventos de prueba, y lo audita", async () => {
    const { owner, product, offer } = await setup();
    const page = await createSalesPage(owner, { title: "Borrador", slug: `borrar-${Date.now()}`, productId: product.id, offerId: offer.id });
    await event(owner.organizationId, { salesPageId: page.id, dataOrigin: "TEST" });

    await deleteSalesPage(owner, page.id);
    expect(await db.salesPage.findUnique({ where: { id: page.id } })).toBeNull();
    expect(await db.salesPageSection.count({ where: { pageId: page.id } })).toBe(0);
    expect(await db.analyticsEvent.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    const log = await db.auditLog.findFirstOrThrow({ where: { organizationId: owner.organizationId, action: "sales_page.delete" } });
    expect(log.entityId).toBe(page.id);
  });

  it("no borra páginas con visitas reales ni de otra organización, ni la pide un agente o un lector", async () => {
    const { owner, product, offer } = await setup();
    const page = await createSalesPage(owner, { title: "Con visitas", slug: `visitas-${Date.now()}`, productId: product.id, offerId: offer.id });
    await event(owner.organizationId, { salesPageId: page.id, dataOrigin: "REAL" });

    await expect(deleteSalesPage(owner, page.id)).rejects.toThrow(/visitas o eventos reales/);
    await expect(deleteSalesPage({ ...owner, actorType: "AGENT" }, page.id)).rejects.toBeInstanceOf(ForbiddenError);
    const viewer = await addMember(owner, "VIEWER");
    await expect(deleteSalesPage(viewer, page.id)).rejects.toBeInstanceOf(ForbiddenError);
    const other = await createTestTenant();
    await expect(deleteSalesPage(other, page.id)).rejects.toBeInstanceOf(NotFoundError);
    // Archivada sigue sin poder borrarse: se conserva el historial.
    await changeSalesPageStatus(owner, page.id, "archive");
    await expect(deleteSalesPage(owner, page.id)).rejects.toBeInstanceOf(PolicyError);
    expect(await db.salesPage.count({ where: { id: page.id } })).toBe(1);
  });

  it("al borrar un paso del embudo, renumera los demás", async () => {
    const { owner, product, offer } = await setup();
    const funnel = await createFunnel(owner, { name: "Embudo", productId: product.id, offerId: offer.id, template: "captacion-gracias", slugBase: `renum-${Date.now()}` });
    const [first, second] = (await getFunnel(owner, funnel.id)).pages;
    const result = await deleteSalesPage(owner, first.id);
    expect(result.funnelId).toBe(funnel.id);
    const pages = (await getFunnel(owner, funnel.id)).pages;
    expect(pages.map((p) => [p.id, p.funnelStep])).toEqual([[second.id, 0]]);
  });
});

describe("eliminar embudos", () => {
  it("borra el embudo con sus páginas en borrador", async () => {
    const { owner, product, offer } = await setup();
    const funnel = await createFunnel(owner, { name: "Embudo", productId: product.id, offerId: offer.id, template: "captacion-gracias", slugBase: `todo-${Date.now()}` });
    const pageIds = (await getFunnel(owner, funnel.id)).pages.map((p) => p.id);
    await event(owner.organizationId, { funnelId: funnel.id, dataOrigin: "DEMO" });

    await deleteFunnel(owner, funnel.id);
    expect(await db.funnel.findUnique({ where: { id: funnel.id } })).toBeNull();
    expect(await db.salesPage.count({ where: { id: { in: pageIds } } })).toBe(0);
    expect(await db.analyticsEvent.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "funnel.delete" } })).toBe(1);
  });

  it("si una página no se puede borrar, no borra nada y explica el motivo", async () => {
    const { owner, product, offer } = await setup();
    const funnel = await createFunnel(owner, { name: "Embudo", productId: product.id, offerId: offer.id, template: "captacion-gracias", slugBase: `parcial-${Date.now()}` });
    const pages = (await getFunnel(owner, funnel.id)).pages;
    await event(owner.organizationId, { salesPageId: pages[1].id, funnelId: funnel.id, dataOrigin: "REAL" });

    await expect(deleteFunnel(owner, funnel.id)).rejects.toThrow(new RegExp(`«${pages[1].title}» tiene visitas`));
    expect(await db.salesPage.count({ where: { funnelId: funnel.id } })).toBe(2);
    await expect(deleteFunnel({ ...owner, actorType: "AGENT" }, funnel.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("acciones en bloque", () => {
  it("elimina las páginas que se pueden y explica por qué omite las demás", async () => {
    const { owner, product, offer } = await setup();
    const make = (title: string) => createSalesPage(owner, { title, slug: `bloque-${title.toLowerCase()}-${Date.now()}`, productId: product.id, offerId: offer.id });
    const a = await make("Uno");
    const b = await make("Dos");
    const c = await make("Tres");
    await event(owner.organizationId, { salesPageId: c.id, dataOrigin: "REAL" });

    const result = await bulkSalesPages(owner, { intent: "delete", ids: [a.id, b.id, c.id, a.id] });
    expect(result.done).toBe(2);
    expect(result.skipped).toEqual([expect.stringMatching(/«Tres» tiene visitas/)]);
    expect(await db.salesPage.count({ where: { id: { in: [a.id, b.id] } } })).toBe(0);
    expect(await db.salesPage.count({ where: { id: c.id } })).toBe(1);
  });

  it("archiva y restaura varias páginas; valida la acción y las casillas", async () => {
    const { owner, product, offer } = await setup();
    const a = await createSalesPage(owner, { title: "A", slug: `arch-a-${Date.now()}`, productId: product.id, offerId: offer.id });
    const b = await createSalesPage(owner, { title: "B", slug: `arch-b-${Date.now()}`, productId: product.id, offerId: offer.id });
    expect((await bulkSalesPages(owner, { intent: "archive", ids: [a.id, b.id] })).done).toBe(2);
    const again = await bulkSalesPages(owner, { intent: "archive", ids: a.id });
    expect(again).toMatchObject({ done: 0, skipped: ["«A»: La página ya está archivada."] });
    expect((await bulkSalesPages(owner, { intent: "restore", ids: [a.id, b.id] })).done).toBe(2);
    expect((await db.salesPage.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("DRAFT");

    await expect(bulkSalesPages(owner, { intent: "delete" })).rejects.toThrow("Marca al menos una página.");
    await expect(bulkSalesPages(owner, { intent: "publicar", ids: [a.id] })).rejects.toBeInstanceOf(ValidationError);
    await expect(bulkSalesPages({ ...owner, actorType: "AGENT" }, { intent: "delete", ids: [a.id] })).rejects.toBeInstanceOf(ForbiddenError);
    // Ids de otra organización se omiten sin tocarse.
    const other = await createTestTenant();
    expect(await bulkSalesPages(other, { intent: "delete", ids: [a.id] })).toMatchObject({ done: 0, skipped: ["Una página ya no existe."] });
    expect(await db.salesPage.count({ where: { id: a.id } })).toBe(1);
  });

  it("archiva y elimina varios embudos con sus páginas", async () => {
    const { owner, product, offer } = await setup();
    const create = (slugBase: string) => createFunnel(owner, { name: slugBase, productId: product.id, offerId: offer.id, template: "captacion-gracias", slugBase: `${slugBase}-${Date.now()}` });
    const f1 = await create("uno");
    const f2 = await create("dos");
    expect((await bulkFunnels(owner, { intent: "archive", ids: [f1.id, f2.id] })).done).toBe(2);
    expect(await db.funnel.count({ where: { id: { in: [f1.id, f2.id] }, archivedAt: { not: null } } })).toBe(2);
    const result = await bulkFunnels(owner, { intent: "delete", ids: [f1.id, f2.id] });
    expect(result).toMatchObject({ done: 2, skipped: [] });
    expect(await db.salesPage.count({ where: { productId: product.id } })).toBe(0);
  });
});

describe("mensajes de las acciones en bloque", () => {
  it("una fila envía solo su id; la barra, las casillas marcadas", () => {
    const row = new FormData();
    row.append("intent", "delete:clfila123");
    row.append("ids", "clotra456");
    expect(bulkInput(row)).toEqual({ intent: "delete", ids: ["clfila123"] });
    const bar = new FormData();
    bar.append("intent", "archive");
    bar.append("ids", "cla");
    bar.append("ids", "clb");
    expect(bulkInput(bar)).toEqual({ intent: "archive", ids: ["cla", "clb"] });
  });

  it("resume lo hecho y lo omitido; si no se hizo nada, es un error", () => {
    expect(bulkMessage({ done: 1, skipped: [] }, ["página", "páginas"], ["eliminada", "eliminadas"])).toBe("1 página eliminada.");
    expect(bulkMessage({ done: 2, skipped: ["«X»: motivo."] }, ["página", "páginas"], ["eliminada", "eliminadas"])).toBe("2 páginas eliminadas. No se aplicó a 1: «X»: motivo.");
    expect(() => bulkMessage({ done: 0, skipped: ["«X»: motivo."] }, ["página", "páginas"], ["eliminada", "eliminadas"])).toThrow(PolicyError);
  });
});
