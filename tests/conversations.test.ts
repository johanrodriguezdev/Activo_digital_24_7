import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError, ValidationError } from "@/server/errors";
import { AiProviderError, type AiProvider, type GenerateRequest } from "@/server/ai/types";
import { decideApproval } from "@/server/modules/approvals/service";
import { ESCALATION_REPLY } from "@/server/modules/agents/definitions/sales";
import {
  getConversation,
  listConversations,
  MAX_CUSTOMER_MESSAGES,
  sendCustomerMessage,
  sendHumanReply,
  setConversationStatus,
  startConversation,
} from "@/server/modules/conversations/service";
import { createContact } from "@/server/modules/crm/contacts";
import { createLead } from "@/server/modules/crm/leads";
import { createOffer, submitOfferForApproval } from "@/server/modules/offers/service";
import { createProduct } from "@/server/modules/products/service";
import { createSalesPage, getSalesPage, updateSection } from "@/server/modules/sales-pages/service";
import type { TenantContext } from "@/server/permissions";
import { createTestTenant } from "./helpers";

const PAID_ENV = { AI_DEFAULT_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "clave-de-prueba" };
const noSleep = async () => undefined;

function fakeProvider(respond: (req: GenerateRequest<unknown>) => unknown): AiProvider {
  return {
    id: "anthropic",
    async generate<T>(req: GenerateRequest<T>) {
      const output = respond(req as GenerateRequest<unknown>);
      return { output: output as T, provider: "anthropic", model: req.model, inputTokens: 100, outputTokens: 50, tokensEstimated: false, simulated: false };
    },
  };
}

async function setup({ approve = true } = {}) {
  // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
  const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
  const product = await createProduct(owner, { name: "Curso de café", type: "DIGITAL", currency: "COP", price: "200000", unitCost: "20000" });
  const offer = await createOffer(owner, { name: "Lanzamiento", productId: product.id, valueProposition: "Aprende a preparar café", customerSegment: "Aficionados", price: "180000", currency: "COP" });
  if (approve) {
    const approval = await submitOfferForApproval(owner, offer.id);
    await decideApproval(owner, approval.id, { decision: "APPROVED" });
  }
  return { owner, product, offer };
}

describe("simulador de conversaciones", () => {
  it("exige oferta aprobada y valida pertenencia de contacto y prospecto", async () => {
    const { owner, offer } = await setup({ approve: false });
    await expect(startConversation(owner, { offerId: offer.id })).rejects.toThrow(ValidationError);
    const ok = await setup();
    const c1 = await createContact(ok.owner, { firstName: "Ana" });
    const c2 = await createContact(ok.owner, { firstName: "Luis" });
    const lead = await createLead(ok.owner, { title: "x", contactId: c1.id });
    await expect(startConversation(ok.owner, { offerId: ok.offer.id, contactId: c2.id, leadId: lead.id })).rejects.toBeInstanceOf(ValidationError);
    const conv = await startConversation(ok.owner, { offerId: ok.offer.id, leadId: lead.id });
    expect(conv).toMatchObject({ contactId: c1.id, channel: "SIMULATOR", dataOrigin: "TEST", status: "OPEN" });
  });

  it("responde con el precio aprobado y usa las preguntas frecuentes humanas de la página", async () => {
    const { owner, product, offer } = await setup();
    const page = await createSalesPage(owner, { title: "P", slug: `p-${Date.now()}`, productId: product.id, offerId: offer.id });
    const faq = (await getSalesPage(owner, page.id)).sections.find((s) => s.type === "FAQ")!;
    await updateSection(owner, page.id, faq.id, { enabled: "true", items: "¿Cuánto dura el acceso? | Acceso de por vida." });

    const conv = await startConversation(owner, { offerId: offer.id });
    const r1 = await sendCustomerMessage(owner, conv.id, { content: "Hola, ¿cuánto cuesta?" });
    expect(r1).toMatchObject({ replied: true, escalated: false });
    expect(r1.run?.simulated).toBe(true);
    await sendCustomerMessage(owner, conv.id, { content: "¿Cuánto dura el acceso? gracias" });

    const detail = await getConversation(owner, conv.id);
    const assistant = detail.messages.filter((m) => m.role === "ASSISTANT");
    expect(assistant[0]).toMatchObject({ simulated: true });
    expect(assistant[0]?.content).toMatch(/180000/);
    expect(assistant[1]?.content).toBe("Acceso de por vida.");
    expect(detail.messages.map((m) => m.role)).toEqual(["SYSTEM", "CUSTOMER", "ASSISTANT", "CUSTOMER", "ASSISTANT"]);
  });

  it("escala temas sensibles; después el asistente deja de responder y responde una persona", async () => {
    const { owner, offer } = await setup();
    const contact = await createContact(owner, { firstName: "Eva" });
    const conv = await startConversation(owner, { offerId: offer.id, contactId: contact.id });
    const r = await sendCustomerMessage(owner, conv.id, { content: "Quiero un reembolso de mi compra" });
    expect(r.escalated).toBe(true);
    let detail = await getConversation(owner, conv.id);
    expect(detail.status).toBe("ESCALATED");
    expect(detail.escalationNote).toBeTruthy();
    expect(detail.messages.find((m) => m.role === "ASSISTANT")?.content).toBe(ESCALATION_REPLY);
    expect(await db.interaction.count({ where: { conversationId: conv.id, type: "CHAT" } })).toBe(1);

    const after = await sendCustomerMessage(owner, conv.id, { content: "¿Hola?" });
    expect(after).toMatchObject({ replied: false, escalated: true });
    await expect(sendHumanReply({ ...owner, actorType: "AGENT" }, conv.id, { content: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await sendHumanReply(owner, conv.id, { content: "Hola Eva, reviso tu caso." });
    detail = await getConversation(owner, conv.id);
    expect(detail.messages.filter((m) => m.role === "ASSISTANT")).toHaveLength(1);
    expect(detail.messages.at(-1)).toMatchObject({ role: "HUMAN_AGENT" });

    await setConversationStatus(owner, conv.id, "CLOSED");
    await expect(sendCustomerMessage(owner, conv.id, { content: "x" })).rejects.toBeInstanceOf(PolicyError);
    expect((await listConversations(owner, { status: "CLOSED" })).map((c) => c.id)).toEqual([conv.id]);
  });

  it("si el agente falla o inventa una garantía, escala en lugar de responder", async () => {
    const { owner, offer } = await setup();
    await db.modelPricing.create({
      data: { organizationId: owner.organizationId, provider: "anthropic", model: "claude-opus-5-5", inputPerMillionUsd: "4", outputPerMillionUsd: "20", verifiedAt: new Date() },
    });
    const conv = await startConversation(owner, { offerId: offer.id });
    const failing = fakeProvider(() => { throw new AiProviderError("AUTH", "401"); });
    const r = await sendCustomerMessage(owner, conv.id, { content: "¿Qué incluye?" }, { deps: { env: PAID_ENV, provider: failing, sleep: noSleep } });
    expect(r.run?.status).toBe("FAILED");
    expect(r.escalated).toBe(true);
    expect((await getConversation(owner, conv.id)).status).toBe("ESCALATED");

    const conv2 = await startConversation(owner, { offerId: offer.id });
    const liar = fakeProvider(() => ({ reply: "Tiene garantía de devolución de 90 días.", intent: "QUESTION", shouldEscalate: false, escalationReason: null, suggestedStage: null }));
    const r2 = await sendCustomerMessage(owner, conv2.id, { content: "¿Tiene garantía?" }, { deps: { env: PAID_ENV, provider: liar, sleep: noSleep } });
    expect(r2.run?.status).not.toBe("SUCCEEDED");
    const detail = await getConversation(owner, conv2.id);
    expect(detail.status).toBe("ESCALATED");
    expect(detail.messages.some((m) => /90 días/.test(m.content))).toBe(false);
  });

  it("sugiere etapa sin cambiarla y limita los mensajes por simulación", async () => {
    const { owner, offer } = await setup();
    const contact = await createContact(owner, { firstName: "Ana" });
    const lead = await createLead(owner, { title: "x", contactId: contact.id });
    const conv = await startConversation(owner, { offerId: offer.id, leadId: lead.id });
    await sendCustomerMessage(owner, conv.id, { content: "¿Cuál es el precio?" });
    const detail = await getConversation(owner, conv.id);
    expect(detail.messages.some((m) => m.role === "SYSTEM" && /Calificado/.test(m.content))).toBe(true);
    expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).stage).toBe("NEW");

    await db.message.createMany({
      data: Array.from({ length: MAX_CUSTOMER_MESSAGES }, (_, i) => ({ organizationId: owner.organizationId, conversationId: conv.id, role: "CUSTOMER" as const, content: `m${i}` })),
    });
    await expect(sendCustomerMessage(owner, conv.id, { content: "uno más" })).rejects.toBeInstanceOf(PolicyError);
  });

  it("aísla organizaciones", async () => {
    const { owner, offer } = await setup();
    const conv = await startConversation(owner, { offerId: offer.id });
    const stranger: TenantContext = await createTestTenant();
    await expect(getConversation(stranger, conv.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(sendCustomerMessage(stranger, conv.id, { content: "x" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(startConversation(stranger, { offerId: offer.id })).rejects.toBeInstanceOf(ValidationError);
  });
});
