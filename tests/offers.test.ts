import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError } from "@/server/errors";
import { cancelApproval, decideApproval, listApprovals } from "@/server/modules/approvals/service";
import {
  changeOfferStatus,
  createOffer,
  createOfferVersion,
  draftOfferVersionWithAgent,
  getOffer,
  submitOfferForApproval,
} from "@/server/modules/offers/service";
import { createProduct } from "@/server/modules/products/service";
import type { TenantContext } from "@/server/permissions";
import { addMember, createTestTenant } from "./helpers";

async function setup() {
  // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
  const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
  const product = await createProduct(owner, {
    name: "Curso de café", type: "DIGITAL", currency: "COP", price: "200000", unitCost: "20000",
    features: "10 lecciones en video", benefits: "Preparar café de especialidad en casa",
  });
  const offer = await createOffer(owner, {
    name: "Lanzamiento", productId: product.id, valueProposition: "Aprende a preparar café", customerSegment: "Aficionados", price: "180000", currency: "COP",
  });
  return { owner, product, offer };
}

const version = { valueProposition: "Nueva propuesta", customerSegment: "Aficionados", price: "190000", currency: "COP" };

describe("ofertas y aprobaciones", () => {
  it("recorre borrador → pendiente → aprobada → publicada con decisión humana", async () => {
    const { owner, offer } = await setup();
    await expect(changeOfferStatus(owner, offer.id, "publish")).rejects.toBeInstanceOf(PolicyError);

    const approval = await submitOfferForApproval(owner, offer.id);
    expect(approval).toMatchObject({ status: "PENDING", riskLevel: 3, action: "offer.approve" });
    expect((await getOffer(owner, offer.id)).status).toBe("PENDING_APPROVAL");
    // Solicitarla de nuevo no duplica.
    expect((await submitOfferForApproval(owner, offer.id)).id).toBe(approval.id);

    const member = await addMember(owner, "MEMBER");
    await expect(decideApproval(member, approval.id, { decision: "APPROVED" })).rejects.toBeInstanceOf(ForbiddenError);
    const agentCtx: TenantContext = { ...owner, actorType: "AGENT" };
    await expect(decideApproval(agentCtx, approval.id, { decision: "APPROVED" })).rejects.toBeInstanceOf(ForbiddenError);

    await decideApproval(owner, approval.id, { decision: "APPROVED", note: "Ok" });
    await expect(decideApproval(owner, approval.id, { decision: "REJECTED" })).rejects.toBeInstanceOf(PolicyError);
    let detail = await getOffer(owner, offer.id);
    expect(detail.status).toBe("APPROVED");
    expect(detail.currentVersion?.versionNumber).toBe(1);

    await changeOfferStatus(owner, offer.id, "publish");
    expect((await getOffer(owner, offer.id)).status).toBe("PUBLISHED");

    // Un cambio de precio en una oferta publicada no afecta a lo publicado hasta aprobarse.
    await createOfferVersion(owner, offer.id, version);
    detail = await getOffer(owner, offer.id);
    expect(detail).toMatchObject({ status: "PUBLISHED" });
    expect(detail.currentVersion?.versionNumber).toBe(1);
    const priceApproval = await submitOfferForApproval(owner, offer.id);
    expect(priceApproval.summary).toContain("Cambia el precio");
    await decideApproval(owner, priceApproval.id, { decision: "APPROVED" });
    detail = await getOffer(owner, offer.id);
    expect(detail).toMatchObject({ status: "PUBLISHED" });
    expect(detail.currentVersion?.price.toString()).toBe("190000");

    const actions = (await db.auditLog.findMany({ where: { organizationId: owner.organizationId }, select: { action: true } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["offer.create", "approval.request", "approval.approve", "offer.publish"]));
  });

  it("rechazar o retirar devuelve la oferta a borrador; una versión nueva cancela la solicitud anterior", async () => {
    const { owner, offer } = await setup();
    const first = await submitOfferForApproval(owner, offer.id);
    await decideApproval(owner, first.id, { decision: "REJECTED", note: "Revisar precio" });
    expect((await getOffer(owner, offer.id)).status).toBe("DRAFT");

    const second = await submitOfferForApproval(owner, offer.id);
    await createOfferVersion(owner, offer.id, version);
    expect((await db.approval.findUniqueOrThrow({ where: { id: second.id } })).status).toBe("CANCELLED");
    expect((await getOffer(owner, offer.id)).status).toBe("DRAFT");

    const third = await submitOfferForApproval(owner, offer.id);
    await cancelApproval(owner, third.id);
    expect((await getOffer(owner, offer.id)).status).toBe("DRAFT");
    expect(await listApprovals(owner)).toHaveLength(0);
  });

  it("un agente no puede registrar garantías ni publicar", async () => {
    const { owner, offer } = await setup();
    const agentCtx: TenantContext = { ...owner, actorType: "AGENT" };
    await expect(createOfferVersion(agentCtx, offer.id, { ...version, guarantee: "30 días" })).rejects.toBeInstanceOf(ForbiddenError);
    const approval = await submitOfferForApproval(owner, offer.id);
    await decideApproval(owner, approval.id, { decision: "APPROVED" });
    await expect(changeOfferStatus(agentCtx, offer.id, "publish")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("el estratega crea una versión nueva sin cambiar el precio", async () => {
    const { owner, offer } = await setup();
    const result = await draftOfferVersionWithAgent(owner, offer.id);
    expect(result.status).toBe("SUCCEEDED");
    const detail = await getOffer(owner, offer.id);
    expect(detail.versions).toHaveLength(2);
    expect(detail.versions[0]).toMatchObject({ versionNumber: 2, simulated: true, agentRunId: result.runId, guarantee: null });
    expect(detail.versions[0].price.toString()).toBe("180000");
  });

  it("aísla ofertas y aprobaciones por organización", async () => {
    const { owner, offer } = await setup();
    const other = await createTestTenant();
    const approval = await submitOfferForApproval(owner, offer.id);
    await expect(getOffer(other, offer.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(decideApproval(other, approval.id, { decision: "APPROVED" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(createOfferVersion(other, offer.id, version)).rejects.toBeInstanceOf(NotFoundError);
    expect(await listApprovals(other)).toHaveLength(0);
  });
});
