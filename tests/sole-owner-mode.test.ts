import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, PolicyError, ValidationError } from "@/server/errors";
import { Decimal, dec } from "@/lib/money";
import { requestApproval } from "@/server/modules/approvals/requests";
import type { DecisionHandler } from "@/server/modules/approvals/resolve";
import { decideApproval, listApprovals } from "@/server/modules/approvals/service";
import { createOffer, submitOfferForApproval } from "@/server/modules/offers/service";
import { createPersonalOrganization, getSoleOwnerSettings, updateOrganizationSettings, updateSoleOwnerSettings } from "@/server/modules/organizations/service";
import { getSoleOwnerMode, getSoleOwnerStatus } from "@/server/modules/organizations/sole-owner";
import { evaluateAutoApproval, switchForAction, type SoleOwnerPolicyInput } from "@/server/modules/organizations/sole-owner-policy";
import { createProduct } from "@/server/modules/products/service";
import { addSection, createSalesPage, getSalesPage, requestPublish, updateSection } from "@/server/modules/sales-pages/service";
import { ACTION_RISK, can, type RiskAction, type TenantContext } from "@/server/permissions";
import { addMember, createTestTenant } from "./helpers";

const RULE = "sole-owner:v1";

/** Producto + oferta con una versión sin aprobar. */
async function offerFor(ctx: TenantContext) {
  const product = await createProduct(ctx, { name: "Curso de café", type: "DIGITAL", currency: "COP", price: "200000", unitCost: "20000", benefits: "Preparar café en casa" });
  const offer = await createOffer(ctx, { name: "Lanzamiento", productId: product.id, valueProposition: "Aprende a preparar café", customerSegment: "Aficionados", price: "180000", currency: "COP" });
  return { product, offer };
}

/** Página con la oferta aprobada y las secciones mínimas rellenas para poder publicarse. */
async function publishablePage(ctx: TenantContext) {
  const { product, offer } = await offerFor(ctx);
  const approval = await submitOfferForApproval(ctx, offer.id);
  if (approval.status === "PENDING") await decideApproval(ctx, approval.id, { decision: "APPROVED" });
  const page = await createSalesPage(ctx, { title: "Página curso", slug: `curso-${randomUUID().slice(0, 8)}`, productId: product.id, offerId: offer.id });
  const detail = await getSalesPage(ctx, page.id);
  const text: Record<string, Record<string, string>> = {
    HERO: { title: "Prepara café de especialidad en casa", body: "Un curso práctico." },
    VALUE_PROPOSITION: { title: "Por qué este curso", body: "Lecciones cortas y prácticas." },
    BENEFITS: { title: "Beneficios", items: "Mejor café cada mañana\nAhorra en cafeterías" },
    PRICING: { title: "Precio", body: "Pago único de 180.000 COP." },
    CTA: { title: "Empieza hoy", ctaLabel: "Comprar", ctaUrl: "https://example.com/checkout" },
  };
  for (const s of detail.sections) {
    const fields = text[s.type];
    if (fields) await updateSection(ctx, page.id, s.id, { enabled: "true", ...fields });
  }
  return page;
}

/** Manejador de prueba para solicitudes sin efecto de dominio (gasto, mensajes). */
const noopHandler: DecisionHandler = async () => undefined;

async function requestSpend(ctx: TenantContext, amount: string | null, currency: string | null = "COP") {
  return db.$transaction((tx) => requestApproval(ctx, {
    entityType: "Test",
    entityId: randomUUID(),
    action: "ads.spend",
    summary: "Gasto de prueba en anuncios",
    amount,
    currency,
  }, tx, { handler: noopHandler }));
}

async function lastSkip(ctx: TenantContext) {
  return db.auditLog.findFirst({ where: { organizationId: ctx.organizationId, action: "approval.auto_skipped" }, orderBy: { createdAt: "desc" } });
}

function policy(overrides: Partial<SoleOwnerPolicyInput["switches"]> = {}, base: Partial<SoleOwnerPolicyInput> = {}): SoleOwnerPolicyInput {
  return {
    enabled: true,
    soleOwner: true,
    ownerRole: "OWNER",
    switches: { autoApproveOffers: true, autoPublish: true, autoSend: true, autoSpend: true, spendCapCop: dec("100000"), ...overrides },
    ...base,
  };
}

describe("política del dueño único (pura)", () => {
  it("CA-10: mensajes solo con el interruptor y consentimiento registrado", () => {
    const spent = dec(0);
    expect(evaluateAutoApproval(policy({ autoSend: false }), { action: "followup.send", consentRecorded: true, spentThisMonthCop: spent }))
      .toEqual({ autoApprove: false, switch: "send", reason: "SWITCH_OFF" });
    expect(evaluateAutoApproval(policy(), { action: "followup.send", spentThisMonthCop: spent }))
      .toEqual({ autoApprove: false, switch: "send", reason: "NO_CONSENT" });
    expect(evaluateAutoApproval(policy(), { action: "followup.send", consentRecorded: false, spentThisMonthCop: spent }))
      .toMatchObject({ autoApprove: false, reason: "NO_CONSENT" });
    expect(evaluateAutoApproval(policy(), { action: "followup.send", consentRecorded: true, spentThisMonthCop: spent }))
      .toEqual({ autoApprove: true, switch: "send" });
  });

  it("CA-13: reembolsos, condiciones y acciones no listadas nunca se aprueban solos", () => {
    const all = policy();
    const covered = new Set<RiskAction>(["offer.approve", "price.changePublished", "content.draft", "content.publish", "offer.publish", "followup.send", "ads.spend"]);
    for (const action of Object.keys(ACTION_RISK) as RiskAction[]) {
      if (covered.has(action)) continue;
      expect(switchForAction(action)).toBeNull();
      expect(evaluateAutoApproval(all, { action, amount: "1", currency: "COP", consentRecorded: true, spentThisMonthCop: dec(0) }))
        .toMatchObject({ autoApprove: false, reason: "NOT_COVERED" });
    }
    expect(switchForAction("refund.issue")).toBeNull();
    expect(switchForAction("terms.change")).toBeNull();
  });

  it("cada interruptor apagado deja su acción pendiente; encendido la aprueba", () => {
    const cases: [RiskAction, keyof SoleOwnerPolicyInput["switches"]][] = [
      ["offer.approve", "autoApproveOffers"], ["price.changePublished", "autoApproveOffers"], ["content.draft", "autoApproveOffers"],
      ["content.publish", "autoPublish"], ["offer.publish", "autoPublish"], ["followup.send", "autoSend"], ["ads.spend", "autoSpend"],
    ];
    for (const [action, key] of cases) {
      const req = { action, amount: "1000", currency: "COP", consentRecorded: true, spentThisMonthCop: dec(0) };
      expect(evaluateAutoApproval(policy({ [key]: false }), req)).toMatchObject({ autoApprove: false, reason: "SWITCH_OFF" });
      expect(evaluateAutoApproval(policy(), req)).toMatchObject({ autoApprove: true });
    }
  });

  it("orden de comprobación: modo, miembro único y rol antes que el interruptor", () => {
    const req = { action: "offer.approve" as const, spentThisMonthCop: dec(0) };
    expect(evaluateAutoApproval(policy({}, { enabled: false }), req)).toMatchObject({ reason: "MODE_DISABLED" });
    expect(evaluateAutoApproval(policy({}, { soleOwner: false }), req)).toMatchObject({ reason: "NOT_SOLE_OWNER" });
    expect(evaluateAutoApproval(policy({}, { ownerRole: "MEMBER" }), req)).toMatchObject({ reason: "ROLE_CANNOT_DECIDE" });
    expect(evaluateAutoApproval(policy({}, { ownerRole: "ADMIN" }), req)).toMatchObject({ autoApprove: true });
  });

  it("gasto: COP, importe, tope y límite exacto con Decimal; gasto desconocido no se aprueba", () => {
    const at = (amount: string | null, spent: string | null, currency = "COP", cap: string | null = "100000") =>
      evaluateAutoApproval(policy({ spendCapCop: cap === null ? null : dec(cap) }), { action: "ads.spend", amount, currency, spentThisMonthCop: spent === null ? null : dec(spent) });
    expect(at("60000", "0")).toMatchObject({ autoApprove: true });
    expect(at("40000", "60000")).toMatchObject({ autoApprove: true }); // exactamente 100000
    expect(at("40000.01", "60000")).toMatchObject({ reason: "CAP_EXCEEDED" });
    expect(at("60000", "0", "USD")).toMatchObject({ reason: "CURRENCY_NOT_COP" });
    expect(at(null, "0")).toMatchObject({ reason: "AMOUNT_MISSING" });
    expect(at("0", "0")).toMatchObject({ reason: "AMOUNT_MISSING" });
    expect(at("1", "0", "COP", null)).toMatchObject({ reason: "NO_CAP" });
    expect(at("1", null)).toMatchObject({ reason: "SPEND_UNKNOWN" });
  });
});

describe("modo dueño único (servicio)", () => {
  it("CA-2: una organización nueva tiene el modo activo y solo ofertas encendido", async () => {
    const user = await db.user.create({ data: { id: randomUUID(), name: "Dueña", email: `duena-${randomUUID()}@test.local` } });
    const orgId = await createPersonalOrganization(user.id, user.name);
    const org = await db.organization.findUniqueOrThrow({ where: { id: orgId } });
    expect(org).toMatchObject({
      soleOwnerMode: true,
      soleOwnerAutoApproveOffers: true,
      soleOwnerAutoPublish: false,
      soleOwnerAutoSend: false,
      soleOwnerAutoSpend: false,
      soleOwnerSpendCapCop: null,
    });
  });

  it("CA-3 y CA-4: con 1 miembro la oferta se aprueba sola, en nombre del dueño y auditada", async () => {
    const owner = await createTestTenant();
    const { offer } = await offerFor(owner);
    const approval = await submitOfferForApproval(owner, offer.id);
    expect(approval).toMatchObject({ status: "APPROVED", autoApproved: true, autoApprovalRule: RULE, decidedByUserId: owner.userId, riskLevel: 3 });
    expect(approval.decisionNote).toContain("modo dueño único");
    const saved = await db.offer.findUniqueOrThrow({ where: { id: offer.id } });
    expect(saved.status).toBe("APPROVED");
    expect(saved.currentVersionId).toBe(approval.entityId);
    expect(await db.approval.count({ where: { organizationId: owner.organizationId, status: "PENDING" } })).toBe(0);

    const log = await db.auditLog.findFirstOrThrow({ where: { organizationId: owner.organizationId, action: "approval.approve", entityId: approval.id } });
    expect(log).toMatchObject({ actorType: "SYSTEM", actorUserId: owner.userId, agentRunId: null, riskLevel: 3 });
    expect(log.metadata).toMatchObject({ autoApproved: true, rule: RULE, riskLevel: 3, switch: "offers", action: "offer.approve", target: "OfferVersion" });
    // Ninguna decisión de una persona simulada.
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "approval.approve", actorType: "USER" } })).toBe(0);
  });

  it("CA-5: con 2 miembros queda pendiente aunque el ajuste siga activo (también con un segundo OWNER)", async () => {
    for (const role of ["MEMBER", "OWNER"] as const) {
      const owner = await createTestTenant();
      await addMember(owner, role);
      const { offer } = await offerFor(owner);
      const approval = await submitOfferForApproval(owner, offer.id);
      expect(approval.status).toBe("PENDING");
      expect(approval.autoApproved).toBe(false);
      expect((await db.offer.findUniqueOrThrow({ where: { id: offer.id } })).status).toBe("PENDING_APPROVAL");
      const mode = await getSoleOwnerMode(owner);
      expect(mode).toMatchObject({ enabled: true, effective: false, soleOwner: false, memberCount: 2 });
      expect((await lastSkip(owner))?.metadata).toMatchObject({ rule: RULE, reason: "NOT_SOLE_OWNER", switch: "offers" });
    }
  });

  it("CA-6: con el modo desactivado queda pendiente y no se registra ninguna omisión", async () => {
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const { offer } = await offerFor(owner);
    expect((await submitOfferForApproval(owner, offer.id)).status).toBe("PENDING");
    expect(await lastSkip(owner)).toBeNull();
  });

  it("CA-7: con el interruptor de ofertas apagado queda pendiente y se audita el motivo", async () => {
    const owner = await createTestTenant("OWNER", { soleOwnerAutoApproveOffers: false });
    const { offer } = await offerFor(owner);
    const approval = await submitOfferForApproval(owner, offer.id);
    expect(approval.status).toBe("PENDING");
    const skip = await lastSkip(owner);
    expect(skip).toMatchObject({ riskLevel: 1, entityId: approval.id, actorType: "USER" });
    expect(skip?.metadata).toMatchObject({ rule: RULE, reason: "SWITCH_OFF", switch: "offers", action: "offer.approve" });
  });

  it("R-2: un único miembro sin permiso de aprobar o un SYSTEM sin usuario no autoaprueban", async () => {
    const member = await createTestTenant("MEMBER");
    const { offer } = await offerFor(member);
    expect((await submitOfferForApproval(member, offer.id)).status).toBe("PENDING");
    expect((await lastSkip(member))?.metadata).toMatchObject({ reason: "ROLE_CANNOT_DECIDE" });
    expect(await getSoleOwnerMode(member)).toMatchObject({ enabled: true, soleOwner: true, effective: false, ownerRole: "MEMBER" });

    const owner = await createTestTenant();
    const second = await offerFor(owner);
    const system: TenantContext = { ...owner, userId: null, actorType: "SYSTEM" };
    expect((await submitOfferForApproval(system, second.offer.id)).status).toBe("PENDING");
    expect((await lastSkip(owner))?.metadata).toMatchObject({ reason: "NOT_SOLE_OWNER" });
  });

  it("CA-8 y CA-9: publicar páginas sigue el interruptor y las reglas de publicación", async () => {
    // Interruptor apagado (por defecto): la página queda pendiente.
    const owner = await createTestTenant();
    const page = await publishablePage(owner);
    const pending = await requestPublish(owner, page.id);
    expect(pending.published).toBe(false);
    expect(pending.approval).toMatchObject({ status: "PENDING", action: "content.publish" });
    expect((await getSalesPage(owner, page.id)).status).toBe("PENDING_APPROVAL");
    expect((await lastSkip(owner))?.metadata).toMatchObject({ reason: "SWITCH_OFF", switch: "publish" });

    // Interruptor encendido: se publica en la misma transacción, en nombre del dueño.
    const auto = await createTestTenant("OWNER", { soleOwnerAutoPublish: true });
    const autoPage = await publishablePage(auto);
    const published = await requestPublish(auto, autoPage.id);
    expect(published.published).toBe(true);
    expect(published.approval).toMatchObject({ status: "APPROVED", autoApproved: true, autoApprovalRule: RULE, decidedByUserId: auto.userId });
    expect((await getSalesPage(auto, autoPage.id)).status).toBe("PUBLISHED");
    const publishLog = await db.auditLog.findFirstOrThrow({ where: { organizationId: auto.organizationId, action: "sales_page.publish" } });
    expect(publishLog).toMatchObject({ actorType: "SYSTEM", actorUserId: auto.userId });

    // Formulario sin política de privacidad: falla como hoy, no publica y no deja solicitud.
    const formPage = await publishablePage(auto);
    await addSection(auto, formPage.id, { type: "LEAD_FORM" });
    const before = await db.approval.count({ where: { organizationId: auto.organizationId, entityId: formPage.id } });
    await expect(requestPublish(auto, formPage.id)).rejects.toBeInstanceOf(PolicyError);
    expect((await getSalesPage(auto, formPage.id)).status).toBe("DRAFT");
    expect(await db.approval.count({ where: { organizationId: auto.organizationId, entityId: formPage.id } })).toBe(before);

    // R-6: sin exigir aprobación se publica directamente, sin solicitud.
    const direct = await createTestTenant("OWNER", { soleOwnerAutoPublish: true });
    await db.organization.update({ where: { id: direct.organizationId }, data: { requireApprovalToPublish: false } });
    const directPage = await publishablePage(direct);
    expect(await requestPublish(direct, directPage.id)).toEqual({ published: true, approval: null });
  });

  it("CA-11 y CA-12: el tope mensual de gasto en COP se respeta con Decimal", async () => {
    const noCap = await createTestTenant("OWNER", { soleOwnerAutoSpend: true });
    expect((await requestSpend(noCap, "1000")).status).toBe("PENDING");
    expect((await lastSkip(noCap))?.metadata).toMatchObject({ reason: "NO_CAP", switch: "spend" });

    const owner = await createTestTenant("OWNER", { soleOwnerAutoSpend: true, soleOwnerSpendCapCop: "100000" });
    const first = await requestSpend(owner, "60000");
    expect(first).toMatchObject({ status: "APPROVED", autoApproved: true, currency: "COP" });
    expect(first.amount?.equals(new Decimal("60000"))).toBe(true);
    const log = await db.auditLog.findFirstOrThrow({ where: { organizationId: owner.organizationId, action: "approval.approve", entityId: first.id } });
    expect(log.metadata).toMatchObject({ autoApproved: true, rule: RULE, riskLevel: 3, amount: "60000", currency: "COP", spentThisMonthCop: "0" });

    expect((await requestSpend(owner, "50000")).status).toBe("PENDING"); // 110000 > 100000
    expect((await lastSkip(owner))?.metadata).toMatchObject({ reason: "CAP_EXCEEDED" });
    expect((await requestSpend(owner, "40000")).status).toBe("APPROVED"); // exactamente 100000
    const settings = await getSoleOwnerSettings(owner);
    expect(settings.spentThisMonthCop?.equals(new Decimal("100000"))).toBe(true);
    expect((await requestSpend(owner, "0.01")).status).toBe("PENDING");

    // CA-12: otra moneda o sin importe → pendiente.
    expect((await requestSpend(owner, "10", "USD")).status).toBe("PENDING");
    expect((await lastSkip(owner))?.metadata).toMatchObject({ reason: "CURRENCY_NOT_COP" });
    const fresh = await createTestTenant("OWNER", { soleOwnerAutoSpend: true, soleOwnerSpendCapCop: "100000" });
    expect((await requestSpend(fresh, null)).status).toBe("PENDING");
    expect((await lastSkip(fresh))?.metadata).toMatchObject({ reason: "AMOUNT_MISSING" });
  });

  it("el gasto de meses anteriores no cuenta para el tope", async () => {
    const owner = await createTestTenant("OWNER", { soleOwnerAutoSpend: true, soleOwnerSpendCapCop: "100000" });
    const old = await requestSpend(owner, "90000");
    expect(old.status).toBe("APPROVED");
    // Se mueve la decisión a hace 40 días (fuera del mes natural actual).
    await db.approval.update({ where: { id: old.id }, data: { decidedAt: new Date(Date.now() - 40 * 24 * 3600 * 1000) } });
    expect((await requestSpend(owner, "90000")).status).toBe("APPROVED");
  });

  it("dos solicitudes de gasto simultáneas no superan el tope (bloqueo de la organización)", async () => {
    const owner = await createTestTenant("OWNER", { soleOwnerAutoSpend: true, soleOwnerSpendCapCop: "100000" });
    const results = await Promise.all([requestSpend(owner, "60000"), requestSpend(owner, "60000")]);
    expect(results.map((r) => r.status).sort()).toEqual(["APPROVED", "PENDING"]);
  });

  it("CA-14: los agentes no deciden; si un agente solicita, decide la regla como SYSTEM sin agentRunId", async () => {
    const owner = await createTestTenant("OWNER", { soleOwnerAutoPublish: true });
    const agent: TenantContext = { ...owner, actorType: "AGENT", agentRunId: undefined };
    expect(can(agent, "approvals:decide")).toBe(false);
    const page = await publishablePage(owner);
    await expect(requestPublish(agent, page.id)).rejects.toBeInstanceOf(ForbiddenError);

    const { offer } = await offerFor(owner);
    const approval = await submitOfferForApproval(agent, offer.id);
    expect(approval).toMatchObject({ status: "APPROVED", autoApproved: true, requestedByType: "AGENT" });
    const log = await db.auditLog.findFirstOrThrow({ where: { organizationId: owner.organizationId, action: "approval.approve", entityId: approval.id } });
    expect(log).toMatchObject({ actorType: "SYSTEM", actorUserId: owner.userId, agentRunId: null });

    const team = await createTestTenant();
    await addMember(team, "MEMBER");
    const teamOffer = await offerFor(team);
    const pending = await submitOfferForApproval(team, teamOffer.offer.id);
    await expect(decideApproval({ ...team, actorType: "AGENT" }, pending.id, { decision: "APPROVED" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("CA-16: aislamiento multi-tenant del modo, del gasto y de los ajustes", async () => {
    const a = await createTestTenant("OWNER", { soleOwnerAutoSpend: true, soleOwnerSpendCapCop: "100000" });
    const b = await createTestTenant("OWNER", { soleOwnerAutoSpend: true, soleOwnerSpendCapCop: "100000" });
    await addMember(b, "MEMBER");
    expect((await requestSpend(b, "1000")).status).toBe("PENDING");
    // Gasto automático de B insertado a mano: no cuenta para A.
    await db.approval.create({
      data: {
        organizationId: b.organizationId, entityType: "Test", entityId: randomUUID(), action: "ads.spend", riskLevel: 3, status: "APPROVED",
        summary: "Gasto de B", requestedByType: "USER", autoApproved: true, autoApprovalRule: RULE, amount: "90000", currency: "COP", decidedAt: new Date(),
      },
    });
    expect((await requestSpend(a, "100000")).status).toBe("APPROVED");
    expect((await getSoleOwnerSettings(a)).spentThisMonthCop?.equals(new Decimal("100000"))).toBe(true);

    // Cambiar los interruptores de B no afecta a A.
    await db.organization.update({ where: { id: b.organizationId }, data: { soleOwnerMode: false, soleOwnerAutoApproveOffers: false } });
    const modeA = await getSoleOwnerMode(a);
    expect(modeA).toMatchObject({ enabled: true, effective: true });
    expect(modeA.switches.autoApproveOffers).toBe(true);
    // La pestaña «Automáticas» solo lista las de su organización.
    const autoA = await listApprovals(a, { status: "AUTO" });
    expect(autoA.length).toBeGreaterThan(0);
    expect(autoA.every((x) => x.organizationId === a.organizationId && x.autoApproved && x.status === "APPROVED")).toBe(true);
    expect((await listApprovals(b, { status: "AUTO" })).map((x) => x.summary)).toEqual(["Gasto de B"]);
  });

  it("CA-17: updateSoleOwnerSettings valida, exige una persona con permiso y audita antes y después", async () => {
    const owner = await createTestTenant();
    const form = (overrides: Record<string, unknown> = {}) => ({
      soleOwnerMode: ["false", "true"], soleOwnerAutoApproveOffers: "false", soleOwnerAutoPublish: ["false", "true"],
      soleOwnerAutoSend: ["false", "true"], soleOwnerAutoSpend: ["false", "true"], soleOwnerSpendCapCop: "250000.50", ...overrides,
    });
    const org = await updateSoleOwnerSettings(owner, form());
    expect(org).toMatchObject({ soleOwnerMode: true, soleOwnerAutoApproveOffers: false, soleOwnerAutoPublish: true, soleOwnerAutoSend: true, soleOwnerAutoSpend: true });
    expect(org.soleOwnerSpendCapCop?.equals(new Decimal("250000.5"))).toBe(true);
    const log = await db.auditLog.findFirstOrThrow({ where: { organizationId: owner.organizationId, action: "organization.soleOwner.update" } });
    expect(log).toMatchObject({ riskLevel: 3, actorType: "USER" });
    expect(log.metadata).toMatchObject({
      before: { soleOwnerMode: true, soleOwnerAutoApproveOffers: true, soleOwnerSpendCapCop: null },
      after: { soleOwnerMode: true, soleOwnerAutoApproveOffers: false, soleOwnerSpendCapCop: "250000.5" },
    });

    await expect(updateSoleOwnerSettings(owner, form({ soleOwnerSpendCapCop: "-5" }))).rejects.toBeInstanceOf(ValidationError);
    await expect(updateSoleOwnerSettings(owner, form({ soleOwnerSpendCapCop: "abc" }))).rejects.toBeInstanceOf(ValidationError);
    expect((await updateSoleOwnerSettings(owner, form({ soleOwnerSpendCapCop: "" }))).soleOwnerSpendCapCop).toBeNull();

    const member = await addMember(owner, "MEMBER");
    await expect(updateSoleOwnerSettings(member, form())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateSoleOwnerSettings({ ...owner, actorType: "AGENT" }, form())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateSoleOwnerSettings({ ...owner, actorType: "SYSTEM" }, form())).rejects.toBeInstanceOf(ForbiddenError);

    // El formulario general de la organización no toca el modo (sus casillas ausentes valen false).
    await updateOrganizationSettings(owner, { name: "Org renombrada", currency: "COP", timezone: "America/Bogota", aiMonthlyBudgetUsd: "5", aiMaxCostPerRunUsd: "0.05", aiRunsPerUserPerHour: "30", aiAlertThresholdPct: "80" });
    expect((await db.organization.findUniqueOrThrow({ where: { id: owner.organizationId } })).soleOwnerMode).toBe(true);
  });

  it("CA-20: la pestaña AUTO solo lista aprobadas por la regla; APPROVED incluye ambas", async () => {
    const owner = await createTestTenant();
    const { offer } = await offerFor(owner);
    const auto = await submitOfferForApproval(owner, offer.id);
    const manual = await createTestTenant("OWNER", { soleOwnerMode: false });
    const manualOffer = await offerFor(manual);
    const pending = await submitOfferForApproval(manual, manualOffer.offer.id);
    await decideApproval(manual, pending.id, { decision: "APPROVED" });

    expect((await listApprovals(owner, { status: "AUTO" })).map((a) => a.id)).toEqual([auto.id]);
    expect((await listApprovals(owner, { status: "APPROVED" })).map((a) => a.id)).toEqual([auto.id]);
    expect(await listApprovals(manual, { status: "AUTO" })).toEqual([]);
    expect((await listApprovals(manual, { status: "APPROVED" }))[0]).toMatchObject({ id: pending.id, autoApproved: false });
  });

  it("CA-23: getSoleOwnerStatus devuelve el miembro único y su rol leído de la BD", async () => {
    const owner = await createTestTenant("ADMIN");
    expect(await getSoleOwnerStatus(owner)).toEqual({ memberCount: 1, soleOwner: true, ownerUserId: owner.userId, ownerRole: "ADMIN" });
    await addMember(owner, "VIEWER");
    expect(await getSoleOwnerStatus(owner)).toEqual({ memberCount: 2, soleOwner: false, ownerUserId: null, ownerRole: null });
  });
});
