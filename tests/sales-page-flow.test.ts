import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError, ValidationError } from "@/server/errors";
import { mockProvider } from "@/server/ai/providers/mock";
import { AiProviderError, type AiProvider } from "@/server/ai/types";
import { decideApproval } from "@/server/modules/approvals/service";
import { getFunnel, pendingEstimates, setFunnelCheckoutUrl } from "@/server/modules/funnels/service";
import { createOffer, submitOfferForApproval } from "@/server/modules/offers/service";
import { createProduct } from "@/server/modules/products/service";
import { agentFailureMessage, TIMEOUT_MESSAGE } from "@/server/modules/sales-page-flow/messages";
import {
  approveFlowOffer,
  cancelSalesPageFlow,
  findActiveSalesPageFlow,
  getSalesPageFlow,
  mergeWarnings,
  resumeSalesPageFlow,
  runSalesPageFlowStep,
  startSalesPageFlow,
} from "@/server/modules/sales-page-flow/service";
import { initialSteps, LEGACY_CAMPAIGN_MESSAGE, LEGACY_FUNNEL_MESSAGE, LEGACY_SEQUENCE_MESSAGE, nextPendingStep, readSteps, setStep } from "@/server/modules/sales-page-flow/steps";
import { agentWorstCaseMs, RELAY_MARGIN_MS, SALES_PAGE_FLOW_TIMEOUT_MS, shouldRelay, stepWorstCaseMs } from "@/server/modules/sales-page-flow/budget";
import { COPY_SECTION_TYPES, hasPlaceholder, isEstimateWarning } from "@/server/modules/sales-pages/content";
import { FUNNEL_TEMPLATES, MAX_FUNNEL_STEPS } from "@/server/modules/sales-pages/templates";
import { getSalesPage } from "@/server/modules/sales-pages/service";
import type { TenantContext } from "@/server/permissions";
import { autoImportWinners } from "@/server/modules/catalog/auto-import";
import { scoutCandidate } from "@/server/modules/catalog/service";
import { updateScoutSettings } from "@/server/modules/catalog/settings";
import { syncCatalog } from "@/server/modules/catalog/sync";
import { addMember, createTestTenant } from "./helpers";
import { getCampaign } from "@/server/modules/campaigns/service";
import { getSequence } from "@/server/modules/followup-sequences/service";
import { ACCESS_MARKER } from "@/server/modules/followup-sequences/schema";

const PAID_ENV = { AI_DEFAULT_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "clave-de-prueba" };
const noSleep = async () => undefined;

/** Proveedor de pago falso que siempre falla con un error de autenticación (nunca llama a la red). */
const failingProvider: AiProvider = {
  id: "anthropic",
  async generate() {
    throw new AiProviderError("AUTH", "401 detalle interno");
  },
};

const signal = () => new AbortController().signal;

async function setupProduct(owner: TenantContext, overrides: Record<string, string> = {}) {
  return createProduct(owner, { name: "Curso de café", type: "DIGITAL", currency: "COP", price: "200000", unitCost: "20000", benefits: "Preparar café en casa", ...overrides });
}

async function approvedOffer(owner: TenantContext, productId: string) {
  const offer = await createOffer(owner, { name: "Lanzamiento", productId, valueProposition: "Aprende a preparar café", customerSegment: "Aficionados", price: "180000", currency: "COP" });
  const approval = await submitOfferForApproval(owner, offer.id);
  await decideApproval(owner, approval.id, { decision: "APPROVED" });
  return offer;
}

describe("pasos del flujo (funciones puras)", () => {
  it("valida, actualiza y encuentra el siguiente paso", () => {
    const steps = initialSteps();
    expect(steps.map((s) => s.key)).toEqual(["offer", "approval", "funnel", "design", "copy", "review", "campaign", "sequence", "extras"]);
    expect(nextPendingStep(steps)?.key).toBe("offer");
    const failed = setStep(steps, "offer", { status: "FAILED", error: "x" });
    expect(nextPendingStep(failed)?.key).toBe("offer");
    // Un valor `undefined` borra el campo.
    expect(setStep(failed, "offer", { status: "SKIPPED", error: undefined })[0]).toEqual({ key: "offer", status: "SKIPPED", simulated: false });
    const done = steps.map((s) => ({ ...s, status: "SUCCEEDED" as const }));
    expect(nextPendingStep(done)).toBeNull();
    // JSON dañado o en otro orden: se vuelve a los pasos iniciales.
    expect(readSteps([{ key: "copy", status: "PENDING" }])).toEqual(initialSteps());
    expect(readSteps(null)).toEqual(initialSteps());
  });

  it("lee los flujos anteriores al paso «Embudo» con ese paso omitido", () => {
    const legacy = ["offer", "approval", "design", "copy", "review"].map((key) => ({ key, status: key === "design" ? "FAILED" : "SUCCEEDED", simulated: true }));
    const steps = readSteps(legacy);
    expect(steps.map((s) => s.key)).toEqual(["offer", "approval", "funnel", "design", "copy", "review", "campaign", "sequence", "extras"]);
    expect(steps[2]).toEqual({ key: "funnel", status: "SKIPPED", simulated: false, message: LEGACY_FUNNEL_MESSAGE });
    // La revisión ya había terminado: no se añade una campaña a un flujo antiguo.
    expect(steps[6]).toEqual({ key: "campaign", status: "SKIPPED", simulated: false, message: LEGACY_CAMPAIGN_MESSAGE });
    expect(nextPendingStep(steps)?.key).toBe("design");
  });

  it("lee los flujos anteriores al paso «Campaña»: omitido si ya terminaron, pendiente si no", () => {
    const keys = ["offer", "approval", "funnel", "design", "copy", "review"];
    const finished = readSteps(keys.map((key) => ({ key, status: "SUCCEEDED", simulated: true })));
    expect(finished.map((s) => s.key)).toEqual([...keys, "campaign", "sequence", "extras"]);
    expect(finished[6]).toMatchObject({ status: "SKIPPED", message: LEGACY_CAMPAIGN_MESSAGE });
    expect(nextPendingStep(finished)).toBeNull();
    const ongoing = readSteps(keys.map((key) => ({ key, status: key === "review" ? "PENDING" : "SUCCEEDED", simulated: true })));
    expect(ongoing[6]).toEqual({ key: "campaign", status: "PENDING", simulated: false });
    expect(nextPendingStep(ongoing)?.key).toBe("review");
  });

  it("traduce los fallos de agentes sin trazas internas", () => {
    expect(agentFailureMessage("TIMED_OUT", null)).toContain("Reanudar");
    expect(agentFailureMessage("BUDGET_EXCEEDED", "Presupuesto mensual agotado.")).toContain("Detalle: Presupuesto mensual agotado.");
    expect(agentFailureMessage("REJECTED_POLICY", "TypeError: x\n    at foo (bar.ts:1:1)")).not.toContain("TypeError");
    expect(agentFailureMessage("FAILED", "401 secreto")).not.toContain("secreto");
  });

  it("une los avisos del modelo y los deterministas sin duplicados ni exceso", () => {
    const sections = [
      { id: "a", type: "HERO" as const, title: "T", body: null, items: [], ctaLabel: null },
      { id: "b", type: "FAQ" as const, title: null, body: "B", items: [], ctaLabel: null },
    ];
    const w = { excerpt: "Garantía total", reason: "No registrada." };
    const many = Array.from({ length: 15 }, (_, i) => ({ sectionType: "FAQ", excerpt: `x${i}`, reason: "r" }));
    const merged = mergeWarnings(sections, [{ sectionType: "HERO", ...w }, ...many, { sectionType: "PRICING", ...w }], new Map([["a", [w]]]));
    expect(merged.get("a")).toEqual(["«Garantía total»: No registrada."]);
    expect(merged.get("b")).toHaveLength(10);
    expect(merged.has("PRICING")).toBe(false);
  });
});

describe("flujo «Crear embudo con IA»", () => {
  it("un solo flujo activo por producto y nada sobre productos archivados", async () => {
    const owner = await createTestTenant();
    const product = await setupProduct(owner);
    const first = await startSalesPageFlow(owner, { productId: product.id });
    const second = await startSalesPageFlow(owner, { productId: product.id });
    expect(second).toEqual({ flowId: first.flowId, existing: true, productId: product.id });
    expect(await findActiveSalesPageFlow(owner, product.id)).toMatchObject({ id: first.flowId, status: "QUEUED" });
    expect(await db.job.count({ where: { organizationId: owner.organizationId, type: "sales-page.flow" } })).toBe(1);

    const viewer = await addMember(owner, "VIEWER");
    await expect(startSalesPageFlow(viewer, { productId: product.id })).rejects.toBeInstanceOf(ForbiddenError);
    await db.product.update({ where: { id: product.id }, data: { status: "ARCHIVED" } });
    await cancelSalesPageFlow(owner, first.flowId);
    await expect(startSalesPageFlow(owner, { productId: product.id })).rejects.toBeInstanceOf(ValidationError);
  });

  it("aísla los flujos entre organizaciones (CA-22)", async () => {
    const owner = await createTestTenant();
    const product = await setupProduct(owner);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    const intruder = await createTestTenant();
    await expect(getSalesPageFlow(intruder, flowId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(approveFlowOffer(intruder, flowId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(resumeSalesPageFlow(intruder, flowId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(cancelSalesPageFlow(intruder, flowId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(runSalesPageFlowStep(intruder, flowId, signal())).rejects.toBeInstanceOf(NotFoundError);
    await expect(startSalesPageFlow(intruder, { productId: product.id })).rejects.toBeInstanceOf(NotFoundError);
    expect((await getSalesPageFlow(owner, flowId)).status).toBe("QUEUED");
  });

  it("usa la oferta ya aprobada sin pasar por el estratega (CA-5)", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    const offer = await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    const result = await runSalesPageFlowStep(owner, flowId, signal());
    expect(result).toMatchObject({ flowId, productId: product.id, status: "SUCCEEDED" });
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow.offerId).toBe(offer.id);
    expect(flow.steps.slice(0, 2).map((s) => s.status)).toEqual(["SKIPPED", "SKIPPED"]);
    expect(flow.steps[0]!.message).toContain("Lanzamiento");
    expect(await db.agentRun.count({ where: { organizationId: owner.organizationId, agentKey: "offer-strategist" } })).toBe(0);
    const page = await getSalesPage(owner, flow.salesPageId!);
    expect(page).toMatchObject({ offerId: offer.id, status: "DRAFT" });
  });

  it("un agente que falla detiene el flujo con un mensaje legible y se puede reanudar (CA-20)", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    await approvedOffer(owner, product.id);
    await db.modelPricing.create({
      data: { organizationId: owner.organizationId, provider: "anthropic", model: "claude-opus-5-5", inputPerMillionUsd: "4", outputPerMillionUsd: "20", verifiedAt: new Date() },
    });
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    const failed = await runSalesPageFlowStep(owner, flowId, signal(), { env: PAID_ENV, provider: failingProvider, sleep: noSleep });
    expect(failed.status).toBe("FAILED");
    let flow = await getSalesPageFlow(owner, flowId);
    // Falla el primer agente después de la aprobación: el recomendador de embudo.
    expect(flow.steps.map((s) => s.status)).toEqual(["SKIPPED", "SKIPPED", "FAILED", "PENDING", "PENDING", "PENDING", "PENDING", "PENDING", "PENDING"]);
    expect(flow.error).toContain("Reanudar");
    expect(flow.error).not.toContain("401");
    expect(flow.steps[2]!.agentRunId).toBeTruthy();
    expect(flow.salesPageId).toBeNull();
    expect(flow.canResume).toBe(true);

    await resumeSalesPageFlow(owner, flowId);
    flow = await getSalesPageFlow(owner, flowId);
    expect(flow).toMatchObject({ status: "QUEUED", error: null });
    expect(flow.steps[2]).toMatchObject({ status: "PENDING" });
    expect(flow.steps[2]!.error).toBeUndefined();
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");
    // Producto digital: embudo captación → venta → upsell → downsell → gracias, un solo embudo.
    expect(await db.funnel.count({ where: { organizationId: owner.organizationId } })).toBe(1);
    expect(await db.salesPage.count({ where: { organizationId: owner.organizationId } })).toBe(5);
    await expect(resumeSalesPageFlow(owner, flowId)).rejects.toBeInstanceOf(PolicyError);
  });

  it("producto físico: recomienda el embudo, crea sus páginas redactadas y revisadas en borrador", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner, { name: "Molinillo de café", type: "PHYSICAL" });
    await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps.map((s) => s.status)).toEqual(["SKIPPED", "SKIPPED", "SUCCEEDED", "SUCCEEDED", "SUCCEEDED", "SUCCEEDED", "SUCCEEDED", "SUCCEEDED", "SUCCEEDED"]);
    expect(flow.funnelTemplate).toBe("producto-fisico-gracias");
    expect(flow.steps[2]!.message).toContain("→");
    expect(flow.funnelId).toBeTruthy();

    const funnel = await getFunnel(owner, flow.funnelId!);
    expect(funnel.pages.map((p) => [p.kind, p.status])).toEqual([["SALES", "DRAFT"], ["UPSELL", "DRAFT"], ["DOWNSELL", "DRAFT"], ["THANK_YOU", "DRAFT"]]);
    expect(funnel.pages[0]!.id).toBe(flow.salesPageId);
    for (const p of funnel.pages) {
      const page = await getSalesPage(owner, p.id);
      // A-3 de la fase 4: upsell y downsell no usan la oferta principal (su precio es el de su oferta complementaria).
      if (p.kind === "UPSELL" || p.kind === "DOWNSELL") expect(page.offerId).toBeNull();
      else expect(page.offerId).toBe(flow.offerId);
      expect(page.sections.filter((s) => s.enabled && s.content.agentRunId).length).toBeGreaterThan(0);
    }
    expect(await db.agentRun.count({ where: { organizationId: owner.organizationId, agentKey: "copywriter" } })).toBe(2);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "funnel.create" } })).toBe(1);

    // Sin plazos registrados, el copywriter simulado estima uno en las preguntas frecuentes; el aviso sobrevive a la revisión.
    const main = await getSalesPage(owner, flow.salesPageId!);
    const faq = main.sections.find((s) => s.type === "FAQ" && s.enabled);
    expect(faq?.content.reviewWarnings.filter(isEstimateWarning)).toHaveLength(1);
    expect(pendingEstimates(funnel)).toBe(1);
    expect(flow.steps[4]!.message).toContain("1 valor estimado");
  });

  it("servicio: el embudo empieza por una página de solicitud con formulario", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner, { name: "Asesoría de café", type: "SERVICE" });
    await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow.funnelTemplate).toBe("servicio-solicitud-gracias");
    const main = await getSalesPage(owner, flow.salesPageId!);
    expect(main.kind).toBe("OPTIN");
    expect(main.sections.find((s) => s.type === "LEAD_FORM")?.enabled).toBe(true);
    // El enlace de pago solo se usa en páginas de venta: este embudo no tiene.
    await expect(setFunnelCheckoutUrl(owner, flow.funnelId!, { checkoutUrl: "https://pagos.example/servicio" })).rejects.toBeInstanceOf(PolicyError);
  });

  it("una persona pone el enlace de pago en los botones de compra de las páginas en borrador", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner, { name: "Prensa francesa", type: "PHYSICAL" });
    await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    await runSalesPageFlowStep(owner, flowId, signal());
    const { funnelId, salesPageId } = await getSalesPageFlow(owner, flowId);

    await expect(setFunnelCheckoutUrl(owner, funnelId!, { checkoutUrl: "http://inseguro.example" })).rejects.toBeInstanceOf(ValidationError);
    const viewer = await addMember(owner, "VIEWER");
    await expect(setFunnelCheckoutUrl(viewer, funnelId!, { checkoutUrl: "https://pagos.example/x" })).rejects.toBeInstanceOf(ForbiddenError);
    const intruder = await createTestTenant();
    await expect(setFunnelCheckoutUrl(intruder, funnelId!, { checkoutUrl: "https://pagos.example/x" })).rejects.toBeInstanceOf(NotFoundError);

    expect(await setFunnelCheckoutUrl(owner, funnelId!, { checkoutUrl: "https://pagos.example/x" })).toEqual({ updated: 1, skipped: 0 });
    const page = await getSalesPage(owner, salesPageId!);
    const cta = page.sections.find((s) => s.type === "CTA");
    if (cta) expect(cta.content.ctaUrl).toBe("https://pagos.example/x");
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "funnel.checkout_url" } })).toBe(1);
  });

  it("solo una persona con permiso aprueba; rechazar y volver a pedir la aprobación funciona (CA-8, CA-9)", async () => {
    const owner = await createTestTenant();
    const member = await addMember(owner, "MEMBER");
    const product = await setupProduct(owner);
    const { flowId } = await startSalesPageFlow(member, { productId: product.id });
    expect((await runSalesPageFlowStep(member, flowId, signal())).status).toBe("WAITING_APPROVAL");

    await expect(approveFlowOffer(member, flowId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(approveFlowOffer({ ...owner, actorType: "SYSTEM" }, flowId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(approveFlowOffer({ ...owner, actorType: "AGENT" }, flowId)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await getSalesPageFlow(member, flowId)).canApprove).toBe(false);

    let flow = await getSalesPageFlow(owner, flowId);
    expect(flow.canApprove).toBe(true);
    await decideApproval(owner, flow.pendingApprovalId!, { decision: "REJECTED", note: "Ajusta el segmento" });
    flow = await getSalesPageFlow(owner, flowId);
    expect(flow).toMatchObject({ status: "WAITING_APPROVAL", canApprove: false, canResume: false, lastRejectionNote: "Ajusta el segmento" });
    await expect(approveFlowOffer(owner, flowId)).rejects.toBeInstanceOf(PolicyError);
    await expect(resumeSalesPageFlow(owner, flowId)).rejects.toBeInstanceOf(PolicyError);

    await submitOfferForApproval(owner, flow.offerId!);
    await approveFlowOffer(owner, flowId);
    expect((await runSalesPageFlowStep(member, flowId, signal())).status).toBe("SUCCEEDED");
  });

  it("quien puede aprobar deja la oferta aprobada al lanzar: el flujo no se detiene y la decisión queda a su nombre", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    expect((await getSalesPageFlow(owner, flowId)).steps[1]).toMatchObject({ status: "PENDING", value: "auto", requestedBy: "user" });
    // El job corre como SYSTEM: aplica la decisión de la persona que lanzó el flujo, no una propia.
    expect((await runSalesPageFlowStep({ ...owner, actorType: "SYSTEM" }, flowId, signal())).status).toBe("SUCCEEDED");
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps[1]).toMatchObject({ status: "SUCCEEDED", message: expect.stringContaining("por adelantado") });
    expect(flow.salesPageId).not.toBeNull();
    const approval = await db.approval.findFirstOrThrow({ where: { organizationId: owner.organizationId, entityType: "OfferVersion" } });
    expect(approval).toMatchObject({ status: "APPROVED", decidedByUserId: owner.userId, decisionNote: expect.stringContaining("por adelantado") });
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "approval.approve", actorUserId: owner.userId } })).toBe(1);
    expect(await db.salesPage.count({ where: { organizationId: owner.organizationId, status: "PUBLISHED" } })).toBe(0);
  });

  it("la aprobación por adelantado no vale si quien lanzó el flujo ya no puede aprobar", async () => {
    const owner = await createTestTenant();
    const admin = await addMember(owner, "ADMIN");
    const product = await setupProduct(owner);
    const { flowId } = await startSalesPageFlow(admin, { productId: product.id });
    await db.membership.updateMany({ where: { organizationId: owner.organizationId, userId: admin.userId }, data: { role: "MEMBER" } });
    expect((await runSalesPageFlowStep({ ...admin, role: "MEMBER", actorType: "SYSTEM" }, flowId, signal())).status).toBe("WAITING_APPROVAL");
    expect(await db.approval.count({ where: { organizationId: owner.organizationId, status: "PENDING" } })).toBe(1);
  });

  it("si la última versión tiene garantía registrada por una persona, no ejecuta el estratega", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    await createOffer(owner, { name: "Con garantía", productId: product.id, valueProposition: "Aprende", customerSegment: "Aficionados", price: "180000", currency: "COP", guarantee: "30 días de devolución" });
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id, reviewOffer: "on" });
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("WAITING_APPROVAL");
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps[0]).toMatchObject({ status: "SKIPPED", simulated: false });
    expect(await db.agentRun.count({ where: { organizationId: owner.organizationId, agentKey: "offer-strategist" } })).toBe(0);
  });

  it("cancelar detiene el flujo sin borrar la solicitud de aprobación", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id, reviewOffer: "on" });
    await runSalesPageFlowStep(owner, flowId, signal());
    await cancelSalesPageFlow(owner, flowId);
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow).toMatchObject({ status: "CANCELLED", canCancel: false, canApprove: false });
    expect(await db.approval.count({ where: { organizationId: owner.organizationId, status: "PENDING" } })).toBe(1);
    await expect(cancelSalesPageFlow(owner, flowId)).rejects.toBeInstanceOf(PolicyError);

    // Un flujo en cola cancelado: su tarea se cancela y, si llegara a ejecutarse, no hace nada.
    const other = await setupProduct(owner, { name: "Otro" });
    const queued = await startSalesPageFlow(owner, { productId: other.id });
    await cancelSalesPageFlow(owner, queued.flowId);
    expect(await db.job.findFirst({ where: { organizationId: owner.organizationId, payload: { path: ["flowId"], equals: queued.flowId } } })).toMatchObject({ status: "CANCELLED" });
    const result = await runSalesPageFlowStep(owner, queued.flowId, signal());
    expect(result.status).toBe("CANCELLED");
    expect(result.notes[0]).toContain("no se repite");
  });

  describe("cancelar mientras un paso está en curso (D-1 de QA)", () => {
    /** Proveedor que cancela el flujo a mitad de la generación y luego responde como el simulado o falla. */
    const cancellingProvider = (owner: TenantContext, flowId: () => string, then: "mock" | "fail"): AiProvider => ({
      id: then === "mock" ? "mock" : "anthropic",
      async generate(request) {
        await cancelSalesPageFlow(owner, flowId());
        if (then === "fail") throw new AiProviderError("AUTH", "401");
        return mockProvider.generate(request);
      },
    });

    it("un paso que falla después de cancelar no sobrescribe CANCELLED", async () => {
      // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
      const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
      const product = await setupProduct(owner);
      await approvedOffer(owner, product.id);
      await db.modelPricing.create({
        data: { organizationId: owner.organizationId, provider: "anthropic", model: "claude-opus-5-5", inputPerMillionUsd: "4", outputPerMillionUsd: "20", verifiedAt: new Date() },
      });
      const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
      const result = await runSalesPageFlowStep(owner, flowId, signal(), { env: PAID_ENV, provider: cancellingProvider(owner, () => flowId, "fail"), sleep: noSleep });
      expect(result.status).toBe("CANCELLED");
      const flow = await getSalesPageFlow(owner, flowId);
      expect(flow.status).toBe("CANCELLED");
      expect(flow.error).toBeNull();
      expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "sales_page_flow.fail" } })).toBe(0);
    });

    it("si el diseñador termina bien después de cancelar, no se crea la página", async () => {
      // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
      const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
      const product = await setupProduct(owner);
      await approvedOffer(owner, product.id);
      const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
      const result = await runSalesPageFlowStep(owner, flowId, signal(), { provider: cancellingProvider(owner, () => flowId, "mock") });
      expect(result.status).toBe("CANCELLED");
      const flow = await getSalesPageFlow(owner, flowId);
      expect(flow).toMatchObject({ status: "CANCELLED", salesPageId: null });
      expect(await db.salesPage.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    });

    it("si el estratega termina después de cancelar, no se ejecutan más pasos ni se pide aprobación", async () => {
      const owner = await createTestTenant();
      const product = await setupProduct(owner);
      const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
      const result = await runSalesPageFlowStep(owner, flowId, signal(), { provider: cancellingProvider(owner, () => flowId, "mock") });
      expect(result.status).toBe("CANCELLED");
      expect((await getSalesPageFlow(owner, flowId)).status).toBe("CANCELLED");
      expect(await db.approval.count({ where: { organizationId: owner.organizationId, status: "PENDING" } })).toBe(0);
    });
  });

  it("con la tarea abortada por tiempo, el flujo falla con un mensaje claro", async () => {
    const owner = await createTestTenant();
    const product = await setupProduct(owner);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    const controller = new AbortController();
    controller.abort();
    const result = await runSalesPageFlowStep(owner, flowId, controller.signal);
    expect(result.status).toBe("FAILED");
    expect((await getSalesPageFlow(owner, flowId)).error).toBe(TIMEOUT_MESSAGE);
  });
});

describe("«Lanzar embudo» con el tipo elegido por una persona", () => {
  const CHOSEN = "captacion-venta-gracias";
  /** ¿Es la llamada del diseñador para la página de venta (segunda del embudo elegido)? */
  // Desde «Venta PAS», el paso de venta de captacion-venta-gracias usa venta-pas (S-5).
  const isSalesDesign = (content: string) => /"allowedTemplates": \[\s*"venta-pas"/.test(content);
  /** Envoltorio del simulado que ejecuta `before` antes de cada generación. */
  const wrapped = (before: (content: string) => Promise<void>): AiProvider => ({
    id: "mock",
    async generate(request) {
      await before(request.messages.map((m) => m.content).join("\n"));
      return mockProvider.generate(request);
    },
  });

  async function designerRuns(owner: TenantContext) {
    return db.agentRun.findMany({ where: { organizationId: owner.organizationId, agentKey: "page-designer" }, orderBy: { startedAt: "asc" } });
  }

  it("guarda el tipo elegido, espera la aprobación y crea las tres páginas en borrador (CA-3, CA-6 a CA-10, CA-16 a CA-18)", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    const { flowId, existing, productId } = await startSalesPageFlow(owner, { productId: product.id, funnelTemplate: CHOSEN, reviewOffer: "on" });
    expect({ existing, productId }).toEqual({ existing: false, productId: product.id });
    let flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps[2]).toMatchObject({ key: "funnel", status: "PENDING", value: CHOSEN, requestedBy: "user" });
    expect(flow).toMatchObject({ funnelTemplate: CHOSEN, funnelTemplateName: "Captación → Venta → Gracias", funnelTemplateSource: "user", pages: [] });
    const start = await db.auditLog.findFirst({ where: { organizationId: owner.organizationId, action: "sales_page_flow.start" } });
    expect(start?.metadata).toMatchObject({ funnelTemplate: CHOSEN, requestedBy: "user" });

    // Sin oferta aprobada: el flujo se detiene antes de crear nada.
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("WAITING_APPROVAL");
    expect(await db.funnel.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    expect(await db.salesPage.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    await approveFlowOffer(owner, flowId);
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");

    flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps[2]).toMatchObject({ status: "SUCCEEDED", value: CHOSEN, requestedBy: "user" });
    expect(flow.steps[2]!.message).toContain("(elegido por ti)");
    expect(flow.steps[2]!.message).not.toContain("No es el tipo recomendado");
    expect(flow.funnelTemplateSource).toBe("user");
    expect(flow.pages.map((p) => [p.kind, p.funnelStep, p.status, p.simulated])).toEqual([
      ["OPTIN", 0, "DRAFT", true], ["SALES", 1, "DRAFT", true], ["UPSELL", 2, "DRAFT", true], ["DOWNSELL", 3, "DRAFT", true], ["THANK_YOU", 4, "DRAFT", true],
    ]);
    expect(flow.simulated).toBe(true);
    expect(flow.steps.filter((s) => s.agentRunId).every((s) => s.simulated)).toBe(true);
    expect(flow.steps[3]!.message).toMatch(/^3 páginas creadas en borrador/);

    // Un diseño por página, cada uno limitado a su plantilla.
    const runs = await designerRuns(owner);
    expect(runs.map((r) => (r.input as { allowedTemplates: string[] }).allowedTemplates)).toEqual([["captacion"], ["venta-pas"], ["gracias"]]);
    expect(new Set(runs.map((r) => r.correlationId)).size).toBe(1);

    for (const p of flow.pages) {
      const page = await getSalesPage(owner, p.id);
      // A-3 de la fase 4: upsell y downsell no usan la oferta principal (su precio es el de su oferta complementaria).
      if (p.kind === "UPSELL" || p.kind === "DOWNSELL") expect(page.offerId).toBeNull();
      else expect(page.offerId).toBe(flow.offerId);
      const active = page.sections.filter((s) => s.enabled);
      if (p.kind === "THANK_YOU") expect(active.some((s) => s.type === "LEAD_FORM" || s.type === "PRICING")).toBe(false);
      // CA-10: ninguna sección activa con texto conserva los corchetes de la plantilla.
      for (const s of active.filter((x) => COPY_SECTION_TYPES.includes(x.type))) {
        expect([s.content.title, s.content.body, s.content.ctaLabel, ...s.content.items].some((t) => hasPlaceholder(t)), `${p.kind}/${s.type}`).toBe(false);
        // En upsell y downsell, el precio y «Sí, lo quiero» los fija el código (no la IA): el agente redacta el resto.
        if ((p.kind === "UPSELL" || p.kind === "DOWNSELL") && s.type === "PRICING") expect(s.content.agentRunId).toBeNull();
        else expect(s.content.agentRunId).toBeTruthy();
      }
      // CA-18: nada lleva a un pago real ni se publica.
      expect(active.some((s) => s.content.ctaUrl?.startsWith("http"))).toBe(false);
    }

    // Paso «Campaña»: una campaña en BORRADOR, sin presupuesto, que lleva a la página de captación.
    const campaigns = await db.campaign.findMany({ where: { organizationId: owner.organizationId }, include: { variants: true } });
    expect(campaigns).toHaveLength(1);
    const campaign = campaigns[0]!;
    expect(flow.campaign).toMatchObject({ id: campaign.id, status: "DRAFT", variants: 6 });
    expect(flow.steps[6]).toMatchObject({ status: "SUCCEEDED", value: campaign.id, simulated: true });
    expect(campaign).toMatchObject({ status: "DRAFT", budget: null, startAt: null, channel: "META", offerId: flow.offerId, productId: flow.productId, salesPageId: flow.pages[0]!.id });
    expect(campaign.objective).toContain("Captar contactos");
    for (const utm of [campaign.utmSource, campaign.utmMedium, campaign.utmCampaign]) expect(utm).toMatch(/^[a-z0-9._-]{1,100}$/);
    expect(campaign.variants.map((v) => v.kind).sort()).toEqual(["AD", "AD", "EMAIL", "EMAIL", "SOCIAL_POST", "SOCIAL_POST"]);
    expect(campaign.variants.every((v) => v.status === "DRAFT" && v.simulated && v.agentRunId && v.offerId === flow.offerId)).toBe(true);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: { in: ["campaign.create", "content.generate"] } } })).toBe(2);

    // Volver a ejecutar un flujo terminado no duplica la campaña.
    await runSalesPageFlowStep(owner, flowId, signal());
    expect(await db.campaign.count({ where: { organizationId: owner.organizationId } })).toBe(1);
  });

  it("rechaza un tipo inexistente, a un lector y no cambia el tipo de un flujo en curso (CA-2, CA-4, CA-5)", async () => {
    const owner = await createTestTenant();
    const product = await setupProduct(owner);
    const invalid = await startSalesPageFlow(owner, { productId: product.id, funnelTemplate: "upsell" }).catch((e: unknown) => e);
    expect(invalid).toBeInstanceOf(ValidationError);
    expect((invalid as ValidationError).fieldErrors?.funnelTemplate).toBeTruthy();
    const viewer = await addMember(owner, "VIEWER");
    await expect(startSalesPageFlow(viewer, { productId: product.id, funnelTemplate: CHOSEN })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.salesPageFlow.count({ where: { organizationId: owner.organizationId } })).toBe(0);

    const first = await startSalesPageFlow(owner, { productId: product.id, funnelTemplate: CHOSEN });
    const second = await startSalesPageFlow(owner, { productId: product.id, funnelTemplate: "venta-gracias" });
    expect(second).toEqual({ flowId: first.flowId, existing: true, productId: product.id });
    expect((await getSalesPageFlow(owner, first.flowId)).funnelTemplate).toBe(CHOSEN);
  });

  it("acepta un tipo no recomendado y lo explica (CA-11)", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id, funnelTemplate: "producto-fisico-gracias" });
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow.funnelTemplate).toBe("producto-fisico-gracias");
    expect(flow.steps[2]!.message).toContain("No es el tipo recomendado para un producto digital");
    expect(flow.pages.map((p) => p.kind)).toEqual(["SALES", "UPSELL", "DOWNSELL", "THANK_YOU"]);
  });

  it("sin tipo elegido, lo recomienda la IA (regresión)", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    expect((await getSalesPageFlow(owner, flowId)).steps[2]).toEqual({ key: "funnel", status: "PENDING", simulated: false });
    await runSalesPageFlowStep(owner, flowId, signal());
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow).toMatchObject({ status: "SUCCEEDED", funnelTemplate: CHOSEN, funnelTemplateSource: "agent" });
    expect(flow.steps[2]!.requestedBy).toBeUndefined();
    expect(await designerRuns(owner)).toHaveLength(3);
  });

  it("si falla el diseño de la segunda página no se crea nada y al reanudar se conserva el tipo (CA-14)", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id, funnelTemplate: CHOSEN });
    const provider = wrapped(async (content) => {
      if (isSalesDesign(content)) throw new AiProviderError("AUTH", "401 detalle interno");
    });
    expect((await runSalesPageFlowStep(owner, flowId, signal(), { provider, sleep: noSleep })).status).toBe("FAILED");
    let flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps[3]).toMatchObject({ key: "design", status: "FAILED" });
    expect(flow.error).toMatch(/^Venta: /);
    expect(flow.error).not.toContain("401");
    expect(await db.funnel.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    expect(await db.salesPage.count({ where: { organizationId: owner.organizationId } })).toBe(0);

    await resumeSalesPageFlow(owner, flowId);
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");
    flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps[2]).toMatchObject({ value: CHOSEN, requestedBy: "user" });
    // Las 3 páginas del tipo elegido, más el upsell y el downsell del paso «Ofertas complementarias».
    expect(flow.pages).toHaveLength(5);
    expect(await db.funnel.count({ where: { organizationId: owner.organizationId } })).toBe(1);
  });

  it("con el límite de ejecuciones por hora agotado a mitad del diseño, no se crea ninguna página (R-3)", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    await approvedOffer(owner, product.id);
    // Recomendador + 2 páginas: la tercera supera el límite.
    await db.organization.update({ where: { id: owner.organizationId }, data: { aiRunsPerUserPerHour: 3 } });
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id, funnelTemplate: CHOSEN });
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("FAILED");
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps[3]!.status).toBe("FAILED");
    expect(flow.error).toMatch(/^Gracias: /);
    expect(await db.salesPage.count({ where: { organizationId: owner.organizationId } })).toBe(0);
  });

  it("informa «Página N de M» mientras diseña, redacta y revisa (CA-15)", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id, funnelTemplate: CHOSEN });
    const seen: { key: string; message: string | undefined }[] = [];
    const provider = wrapped(async () => {
      const running = (await getSalesPageFlow(owner, flowId)).steps.find((s) => s.status === "RUNNING");
      if (running) seen.push({ key: running.key, message: running.message });
    });
    expect((await runSalesPageFlowStep(owner, flowId, signal(), { provider })).status).toBe("SUCCEEDED");
    for (const key of ["design", "copy", "review"]) {
      expect(seen.filter((s) => s.key === key).map((s) => s.message), key).toEqual([
        expect.stringMatching(/^Página 1 de 3: «.+»…$/),
        expect.stringMatching(/^Página 2 de 3: «.+»…$/),
        expect.stringMatching(/^Página 3 de 3: «.+»…$/),
      ]);
    }
  });

  it("cancelar durante el diseño de la segunda página no crea páginas ni sobrescribe la cancelación", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id, funnelTemplate: CHOSEN });
    const provider = wrapped(async (content) => {
      if (isSalesDesign(content)) await cancelSalesPageFlow(owner, flowId);
    });
    expect((await runSalesPageFlowStep(owner, flowId, signal(), { provider })).status).toBe("CANCELLED");
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow).toMatchObject({ status: "CANCELLED", error: null, salesPageId: null });
    expect(await db.salesPage.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "sales_page_flow.fail" } })).toBe(0);
  });

  it("pasa el paso siguiente a otra tarea si no cabe en el tiempo que queda (R-6)", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id, funnelTemplate: CHOSEN });
    const startedAt = new Date();
    // El reloj salta 800 s en cuanto termina el recomendador: el diseño (peor caso 361,5 s) ya no cabe.
    let plannerDone = false;
    const provider: AiProvider = {
      id: "mock",
      async generate(request) {
        const result = await mockProvider.generate(request);
        if (request.messages.some((m) => m.content.includes("\"requestedTemplate\""))) plannerDone = true;
        return result;
      },
    };
    const clock = () => new Date(startedAt.getTime() + (plannerDone ? 800_000 : 0));
    const result = await runSalesPageFlowStep(owner, flowId, signal(), { provider }, { startedAt, timeoutMs: SALES_PAGE_FLOW_TIMEOUT_MS, clock });
    expect(result.status).toBe("QUEUED");
    expect(result.notes.at(-1)).toContain("otra tarea");
    let flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps.map((s) => s.status)).toEqual(["SKIPPED", "SKIPPED", "SUCCEEDED", "PENDING", "PENDING", "PENDING", "PENDING", "PENDING", "PENDING"]);
    expect(flow.relayed).toBe(true);
    const relay = await db.job.findFirst({ where: { organizationId: owner.organizationId, idempotencyKey: { contains: "relay:design:" } } });
    expect(relay?.status).toBe("PENDING");
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "sales_page_flow.relay" } })).toBe(1);

    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");
    flow = await getSalesPageFlow(owner, flowId);
    expect(flow.relayed).toBe(false);
    expect(flow.steps[3]!.message).not.toContain("otra tarea");
    expect(flow.pages).toHaveLength(5);
  });
});

describe("presupuesto de tiempo del flujo (funciones puras)", () => {
  it("decide el relevo solo si ya avanzó algún paso y el siguiente no cabe", () => {
    const timeoutMs = SALES_PAGE_FLOW_TIMEOUT_MS;
    expect(shouldRelay({ elapsedMs: 800_000, stepWorstMs: 361_500, stepsDoneInJob: 0, timeoutMs })).toBe(false);
    expect(shouldRelay({ elapsedMs: 800_000, stepWorstMs: 361_500, stepsDoneInJob: 1, timeoutMs })).toBe(true);
    expect(shouldRelay({ elapsedMs: 0, stepWorstMs: 361_500, stepsDoneInJob: 3, timeoutMs })).toBe(false);
    expect(shouldRelay({ elapsedMs: 478_500, stepWorstMs: 361_500, stepsDoneInJob: 1, timeoutMs })).toBe(false);
    expect(shouldRelay({ elapsedMs: 478_501, stepWorstMs: 361_500, stepsDoneInJob: 1, timeoutMs })).toBe(true);
  });

  it("cada paso de cada plantilla de embudo cabe solo en una tarea", () => {
    for (const template of FUNNEL_TEMPLATES) {
      expect(template.steps.length, template.key).toBeLessThanOrEqual(MAX_FUNNEL_STEPS);
      for (const key of ["offer", "approval", "funnel", "design", "copy", "review", "campaign", "sequence", "extras"] as const) {
        expect(stepWorstCaseMs(key, template.steps.length), `${template.key}/${key}`).toBeLessThanOrEqual(SALES_PAGE_FLOW_TIMEOUT_MS - RELAY_MARGIN_MS);
      }
    }
  });
});

describe("lanzamiento automático desde Descubrir (modo dueño único, CA-49 a CA-51)", () => {
  const sys = (ctx: TenantContext): TenantContext => ({ ...ctx, actorType: "SYSTEM" });
  const autoLaunch = { trigger: "dropi.auto-import" as const, rule: "sole-owner:v1" as const, candidateId: "c-prueba" };

  /** Dueño único con los ganadores del catálogo simulado analizados (IA simulada). */
  async function winnersOrg(autoLaunchFunnel: boolean) {
    const owner = await createTestTenant();
    await updateScoutSettings(owner, { shippingCost: "5000", returnRatePct: "10", returnCost: "10000", autoImportWinners: "true", autoLaunchFunnel: String(autoLaunchFunnel) });
    await syncCatalog(owner, { source: "simulado" }, { signal: signal(), now: new Date() });
    const rows = await db.catalogCandidate.findMany({ where: { organizationId: owner.organizationId, externalId: { in: ["sim-001", "sim-004"] } } });
    const analyzed = [];
    for (const row of rows) {
      const r = await scoutCandidate(owner, row.id);
      analyzed.push({ id: row.id, simulated: r.simulated });
    }
    return { owner, analyzed };
  }

  it("CA-50: sin la opción nueva nada cambia; con ella, solo SYSTEM en modo dueño único", async () => {
    const owner = await createTestTenant();
    const product = await setupProduct(owner);
    const { flowId } = await startSalesPageFlow(sys(owner), { productId: product.id });
    expect((await getSalesPageFlow(owner, flowId)).steps[1]!.value).toBeUndefined();
    const other = await setupProduct(owner, { name: "Otro curso" });
    await expect(startSalesPageFlow(owner, { productId: other.id }, { autoLaunch })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(startSalesPageFlow({ ...owner, actorType: "AGENT" }, { productId: other.id }, { autoLaunch })).rejects.toBeInstanceOf(ForbiddenError);
    await addMember(owner, "MEMBER");
    await expect(startSalesPageFlow(sys(owner), { productId: other.id }, { autoLaunch })).rejects.toBeInstanceOf(PolicyError);
  });

  it("CA-49: con autoLaunchFunnel lanza un flujo por producto importado, con la aprobación anticipada auditada", async () => {
    const { owner, analyzed } = await winnersOrg(true);
    const summary = await autoImportWinners(sys(owner), analyzed, { signal: signal() });
    expect(summary.imported).toHaveLength(2);
    expect(summary.flows).toEqual({ started: 2, existing: 0, failed: 0 });
    const flows = await db.salesPageFlow.findMany({ where: { organizationId: owner.organizationId } });
    expect(flows.map((f) => f.productId).sort()).toEqual(summary.imported.map((i) => i.productId).sort());
    const audits = await db.auditLog.findMany({ where: { organizationId: owner.organizationId, action: "sales_page_flow.start" } });
    expect(audits).toHaveLength(2);
    for (const a of audits) {
      expect(a).toMatchObject({ actorType: "SYSTEM", metadata: { autoApproveOffer: true, autoLaunch: true, rule: "sole-owner:v1", trigger: "dropi.auto-import" } });
    }

    const off = await winnersOrg(false);
    const offSummary = await autoImportWinners(sys(off.owner), off.analyzed, { signal: signal() });
    expect(offSummary.imported).toHaveLength(2);
    expect(await db.salesPageFlow.count({ where: { organizationId: off.owner.organizationId } })).toBe(0);
  });

  it("CA-51: vuelve a comprobar el modo antes de aprobar; con 1 miembro termina en borrador sin publicar nada", async () => {
    const owner = await createTestTenant();
    const product = await setupProduct(owner, { name: "Organizador", type: "PHYSICAL" });
    const { flowId } = await startSalesPageFlow(sys(owner), { productId: product.id }, { autoLaunch });
    expect((await getSalesPageFlow(owner, flowId)).steps[1]).toMatchObject({ value: "auto", autoApproveRule: "sole-owner:v1" });
    expect((await runSalesPageFlowStep(sys(owner), flowId, signal())).status).toBe("SUCCEEDED");
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow.status).toBe("SUCCEEDED");
    expect(flow.steps[1]).toMatchObject({ status: "SUCCEEDED", message: expect.stringContaining("modo dueño único") });
    expect(await db.salesPage.count({ where: { organizationId: owner.organizationId, status: "PUBLISHED" } })).toBe(0);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: { contains: "publish" } } })).toBe(0);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: { contains: "send" } } })).toBe(0);
    expect((await db.product.findUniqueOrThrow({ where: { id: product.id } })).status).toBe("DRAFT");

    const team = await createTestTenant();
    const teamProduct = await setupProduct(team);
    const started = await startSalesPageFlow(sys(team), { productId: teamProduct.id }, { autoLaunch });
    await addMember(team, "MEMBER");
    expect((await runSalesPageFlowStep(sys(team), started.flowId, signal())).status).toBe("WAITING_APPROVAL");
    const waiting = await getSalesPageFlow(team, started.flowId);
    expect(waiting.steps[1]).toMatchObject({ status: "WAITING", message: expect.stringContaining("ya no tiene un único miembro") });
    expect(await db.approval.count({ where: { organizationId: team.organizationId, status: "APPROVED" } })).toBe(0);
  });

  it("CA-15 (modo dueño único): la regla aprueba la oferta en el paso, sin decisión de una persona, y el flujo sigue al embudo", async () => {
    const owner = await createTestTenant();
    const product = await setupProduct(owner, { name: "Organizador", type: "PHYSICAL" });
    // Sin aprobación por adelantado (revisar la oferta): solo la regla del dueño puede aprobarla.
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id, reviewOffer: "on" });
    expect((await runSalesPageFlowStep(sys(owner), flowId, signal())).status).toBe("SUCCEEDED");
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps[1]).toMatchObject({ status: "SUCCEEDED", message: "Oferta aprobada automáticamente en modo dueño único." });
    expect(flow.steps[2]!.status).toBe("SUCCEEDED");
    // La oferta y, en el paso «Ofertas complementarias», sus 3 ofertas complementarias: todas por la regla del dueño.
    const approvals = await db.approval.findMany({ where: { organizationId: owner.organizationId } });
    expect(approvals.map((a) => a.entityType).sort()).toEqual(["ComplementaryOffer", "ComplementaryOffer", "ComplementaryOffer", "OfferVersion"]);
    for (const approval of approvals) expect(approval).toMatchObject({ status: "APPROVED", autoApproved: true, autoApprovalRule: "sole-owner:v1" });
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "approval.approve", actorType: "USER" } })).toBe(0);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "approval.approve", actorType: "SYSTEM" } })).toBe(4);
  });

  it("lanzamiento automático: con el modo desactivado falla; con el interruptor de ofertas apagado espera a una persona", async () => {
    const off = await createTestTenant("OWNER", { soleOwnerMode: false });
    const offProduct = await setupProduct(off);
    await expect(startSalesPageFlow(sys(off), { productId: offProduct.id }, { autoLaunch })).rejects.toBeInstanceOf(PolicyError);

    const owner = await createTestTenant();
    const product = await setupProduct(owner);
    const { flowId } = await startSalesPageFlow(sys(owner), { productId: product.id }, { autoLaunch });
    await db.organization.update({ where: { id: owner.organizationId }, data: { soleOwnerAutoApproveOffers: false } });
    expect((await runSalesPageFlowStep(sys(owner), flowId, signal())).status).toBe("WAITING_APPROVAL");
    const waiting = await getSalesPageFlow(owner, flowId);
    expect(waiting.steps[1]).toMatchObject({ status: "WAITING", message: expect.stringContaining("interruptor de ofertas está desactivado") });
    // La regla ya no simula la decisión de una persona.
    expect(await db.approval.count({ where: { organizationId: owner.organizationId, status: "APPROVED" } })).toBe(0);
  });

  it("Descubrir con el modo dueño único desactivado: no importa solo, queda en pausa con aviso y lo audita (CA-29)", async () => {
    const { owner, analyzed } = await winnersOrg(true);
    await db.organization.update({ where: { id: owner.organizationId }, data: { soleOwnerMode: false } });
    const productsBefore = await db.product.count({ where: { organizationId: owner.organizationId } });
    const summary = await autoImportWinners(sys(owner), analyzed, { signal: signal() });
    expect(summary).toMatchObject({ mode: "paused", notice: "Importación automática en pausa: el modo dueño único está desactivado." });
    expect(summary.imported).toHaveLength(0);
    expect(summary.flows).toEqual({ started: 0, existing: 0, failed: 0 });
    expect(await db.product.count({ where: { organizationId: owner.organizationId } })).toBe(productsBefore);
    expect(await db.salesPageFlow.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    const blocked = await db.auditLog.findFirst({ where: { organizationId: owner.organizationId, action: "catalog.auto_import.blocked" } });
    expect(blocked?.metadata).toMatchObject({ reason: "MODO_DESACTIVADO", memberCount: 1 });
    // Con el modo activo y un solo miembro, importa como antes.
    await db.organization.update({ where: { id: owner.organizationId }, data: { soleOwnerMode: true } });
    const active = await autoImportWinners(sys(owner), analyzed, { signal: signal() });
    expect(active.mode).toBe("on");
    expect(active.imported).toHaveLength(2);
  });
});

describe("anuncio gancho y paso «Seguimiento» (fase 3: CA-5, CA-16 a CA-21)", () => {
  const keys7 = ["offer", "approval", "funnel", "design", "copy", "review", "campaign"];

  it("CA-19: lee los flujos de 7 pasos con «Seguimiento» omitido si la campaña terminó y pendiente si no", () => {
    for (const status of ["SUCCEEDED", "SKIPPED"] as const) {
      const steps = readSteps(keys7.map((key) => ({ key, status: key === "campaign" ? status : "SUCCEEDED", simulated: true })));
      expect(steps.map((s) => s.key)).toEqual([...keys7, "sequence", "extras"]);
      expect(steps[7]).toEqual({ key: "sequence", status: "SKIPPED", simulated: false, message: LEGACY_SEQUENCE_MESSAGE });
      expect(nextPendingStep(steps)).toBeNull();
    }
    const pending = readSteps(keys7.map((key) => ({ key, status: key === "campaign" ? "PENDING" : "SUCCEEDED", simulated: true })));
    expect(pending[7]).toEqual({ key: "sequence", status: "PENDING", simulated: false });
    expect(nextPendingStep(pending)?.key).toBe("campaign");
    // Los de 5 y 6 pasos se encadenan: 9 pasos válidos.
    const six = readSteps(keys7.slice(0, 6).map((key) => ({ key, status: "SUCCEEDED", simulated: true })));
    expect(six.map((s) => [s.key, s.status]).slice(6)).toEqual([["campaign", "SKIPPED"], ["sequence", "SKIPPED"], ["extras", "SKIPPED"]]);
    const sixOngoing = readSteps(keys7.slice(0, 6).map((key) => ({ key, status: key === "review" ? "PENDING" : "SUCCEEDED", simulated: true })));
    expect(sixOngoing.map((s) => s.status).slice(6)).toEqual(["PENDING", "PENDING", "PENDING"]);
    const five = readSteps(["offer", "approval", "design", "copy", "review"].map((key) => ({ key, status: "SUCCEEDED", simulated: true })));
    expect(five).toHaveLength(9);
    expect(five[7]).toMatchObject({ key: "sequence", status: "SKIPPED" });
  });

  it("CA-20 y CA-21: el peor caso del paso nuevo es el del redactor y las constantes no cambian", () => {
    expect(SALES_PAGE_FLOW_TIMEOUT_MS).toBe(900_000);
    expect(RELAY_MARGIN_MS).toBe(60_000);
    for (const pages of [1, 2, 3]) expect(stepWorstCaseMs("sequence", pages)).toBe(agentWorstCaseMs("followup-sequence"));
    expect(agentWorstCaseMs("followup-sequence")).toBeLessThanOrEqual(840_000);
    expect(agentWorstCaseMs("campaign-assistant")).toBeLessThanOrEqual(840_000);
  });

  it.each([
    ["DIGITAL", { name: "Curso de café" }],
    ["PHYSICAL", { name: "Molinillo de café", type: "PHYSICAL", cashOnDelivery: "true" }],
  ] as const)("CA-5, CA-16 y CA-17: un flujo %s termina con el anuncio gancho y la secuencia, y reanudar no duplica", async (type, overrides) => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner, overrides);
    await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");
    const flow = await getSalesPageFlow(owner, flowId);
    expect(flow.steps.map((s) => s.key).slice(-3)).toEqual(["campaign", "sequence", "extras"]);
    expect(flow.steps.slice(2).every((s) => s.status === "SUCCEEDED")).toBe(true);

    // Anuncio gancho guardado con la campaña, en una sola ejecución del asistente.
    const campaign = await getCampaign(owner, flow.campaign!.id);
    expect(campaign.adKitView.status).toBe("ok");
    if (campaign.adKitView.status !== "ok") return;
    const { kit } = campaign.adKitView;
    expect(kit).toMatchObject({ version: 1, simulated: true, agentRunId: flow.steps[6]!.agentRunId, format: type === "PHYSICAL" ? "SHORT_VIDEO" : "IMAGE" });
    expect(kit.hooks).toHaveLength(3);
    expect(await db.agentRun.count({ where: { organizationId: owner.organizationId, agentKey: "campaign-assistant" } })).toBe(1);
    const created = await db.auditLog.findFirstOrThrow({ where: { organizationId: owner.organizationId, action: "campaign.create" } });
    expect(created.metadata).toMatchObject({ adKit: { format: kit.format, hooks: 3, simulated: true } });

    // Secuencia de 5 mensajes con su producto, su flujo y su oferta.
    const step = flow.steps[7]!;
    expect(step).toMatchObject({ key: "sequence", status: "SUCCEEDED", simulated: true });
    expect(step.message).toContain(type === "PHYSICAL" ? "canal preferido: WhatsApp" : "canal preferido: Email");
    expect(flow.sequence).toEqual({ id: step.value, messages: 5, simulated: true });
    const sequence = await getSequence(owner, step.value!);
    expect(sequence).toMatchObject({ productId: product.id, flowId, offerId: flow.offerId, status: "DRAFT", simulated: true, cashOnDelivery: type === "PHYSICAL", agentRunId: step.agentRunId });
    expect(sequence.messages).toHaveLength(5);
    if (type === "PHYSICAL") expect(sequence.messages![0]).toMatchObject({ purpose: "ORDER_CONFIRMATION", channel: "WHATSAPP" });
    else expect(sequence.messages![0]!.body).toContain(ACCESS_MARKER);
    const runInput = (await db.agentRun.findFirstOrThrow({ where: { id: step.agentRunId! } })).input as { cashOnDelivery: boolean };
    expect(runInput.cashOnDelivery).toBe(type === "PHYSICAL");

    // CA-17: reanudar el paso con su valor no crea otra secuencia.
    const steps = readSteps((await db.salesPageFlow.findUniqueOrThrow({ where: { id: flowId } })).steps);
    await db.salesPageFlow.update({ where: { id: flowId }, data: { status: "QUEUED", steps: setStep(steps, "sequence", { status: "PENDING" }) } });
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");
    expect(await db.followUpSequence.count({ where: { organizationId: owner.organizationId, flowId } })).toBe(1);
    expect(await db.agentRun.count({ where: { organizationId: owner.organizationId, agentKey: "followup-sequence" } })).toBe(1);
    expect((await getSalesPageFlow(owner, flowId)).steps[7]).toMatchObject({ status: "SUCCEEDED", value: step.value });
  });

  it("CA-18: cancelar durante el paso «Seguimiento» no guarda ninguna secuencia", async () => {
    // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    const provider: AiProvider = {
      id: "mock",
      async generate(request) {
        if (request.messages.some((m) => m.content.includes('"preferredChannel"'))) await cancelSalesPageFlow(owner, flowId);
        return mockProvider.generate(request);
      },
    };
    expect((await runSalesPageFlowStep(owner, flowId, signal(), { provider })).status).toBe("CANCELLED");
    expect(await db.followUpSequence.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "followup_sequence.create" } })).toBe(0);
    // La campaña del paso anterior sí quedó creada.
    expect(await db.campaign.count({ where: { organizationId: owner.organizationId } })).toBe(1);
  });
});
