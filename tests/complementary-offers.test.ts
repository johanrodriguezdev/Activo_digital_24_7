import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { SalesPageView, type ViewSection } from "@/components/sales-page-view";
import { formatMoney } from "@/lib/format";
import { label } from "@/lib/labels";
import { dec } from "@/lib/money";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError, ValidationError } from "@/server/errors";
import { mockProvider } from "@/server/ai/providers/mock";
import type { AiProvider } from "@/server/ai/types";
import { approvalTargets, cancelApproval, decideApproval } from "@/server/modules/approvals/service";
import { offerComplements, type OfferComplementsOutput } from "@/server/modules/agents/definitions/offer-complements";
import { copywriter } from "@/server/modules/agents/definitions/offers";
import { findUnsupportedClaims } from "@/server/modules/agents/guards";
import { DISCOUNT_PATTERN, findUrgency, findUrls, REWARD_PATTERN, stripKnownNames } from "@/server/modules/agents/honesty";
import { AGENTS } from "@/server/modules/agents/registry";
import { findSensitiveClaims } from "@/server/modules/agents/sensitive-claims";
import { timingLabel } from "@/server/modules/followup-sequences/schema";
import { getLatestSequence } from "@/server/modules/followup-sequences/service";
import { getFunnel } from "@/server/modules/funnels/service";
import {
  archiveComplementaryOffer,
  insertFlowComplements,
  listComplementaryOffers,
  submitComplementaryOffer,
  updateComplementaryOffer,
} from "@/server/modules/offers/complementary";
import {
  bumpPriceProblems,
  complementPriceFacts,
  declineLabelProblems,
  DEFAULT_DECLINE_LABEL,
  downsellDistinctProblems,
  downsellPriceProblems,
  orderBumpCopyText,
  roundProposedPrice,
  upsellPriceProblems,
} from "@/server/modules/offers/complementary-rules";
import { createOffer, submitOfferForApproval } from "@/server/modules/offers/service";
import { createProduct } from "@/server/modules/products/service";
import { agentWorstCaseMs, RELAY_MARGIN_MS, SALES_PAGE_FLOW_TIMEOUT_MS, stepWorstCaseMs } from "@/server/modules/sales-page-flow/budget";
import { cancelSalesPageFlow, getSalesPageFlow, runSalesPageFlowStep, startSalesPageFlow } from "@/server/modules/sales-page-flow/service";
import { FLOW_STEP_KEYS, initialSteps, LEGACY_EXTRAS_MESSAGE, readSteps, setStep } from "@/server/modules/sales-page-flow/steps";
import { NEXT_STEP_LINK, publishProblems } from "@/server/modules/sales-pages/content";
import { IMAGE_PROMPT_CLOSING, imagePromptProblems, mockImageScene, ratioPromptProblems, withImageClosing } from "@/server/modules/sales-pages/image-prompts";
import { getSalesPage, nextFunnelStep, pagePublishProblems, pageViewOffer, publishedNextFunnelStep } from "@/server/modules/sales-pages/service";
import { pageTemplate, templateSections, templateSectionTypes } from "@/server/modules/sales-pages/templates";
import type { TenantContext } from "@/server/permissions";
import { addMember, createTestTenant, type TestTenantOptions } from "./helpers";

const signal = () => new AbortController().signal;
const COP = (amount: string) => ({ amount, currency: "COP" });
/** Un mensaje en español (no una traza ni un mensaje en inglés). */
const spanish = (message: string) => /\b(el|la|los|las|de|del|no|un|una|en|que)\b/i.test(message) && !/\w+Error\b/.test(message);

async function setupProduct(owner: TenantContext, overrides: Record<string, string> = {}) {
  return createProduct(owner, { name: "Curso de café", type: "DIGITAL", currency: "COP", price: "200000", unitCost: "20000", benefits: "Preparar café en casa", ...overrides });
}

/** Oferta principal aprobada a 180 000 COP (por la regla del dueño único o por una persona). */
async function approvedOffer(owner: TenantContext, productId: string) {
  const offer = await createOffer(owner, { name: "Lanzamiento", productId, valueProposition: "Aprende a preparar café", customerSegment: "Aficionados", price: "180000", currency: "COP" });
  const approval = await submitOfferForApproval(owner, offer.id);
  if (approval.status === "PENDING") await decideApproval(owner, approval.id, { decision: "APPROVED" });
  return offer;
}

const agentInput = (type: "DIGITAL" | "PHYSICAL", purchaseConditions: string | null = null) => offerComplements.inputSchema.parse({
  product: { name: type === "PHYSICAL" ? "Molinillo de café" : "Curso de café", type, price: "200000", currency: "COP", features: ["10 lecciones"], benefits: ["Café en casa"] },
  offer: { name: "Lanzamiento", headline: "Lanzamiento", promise: "Aprende a preparar café", price: "180000", currency: "COP", purchaseConditions },
  accent: "#0f766e",
});

/** Salida del simulado ya normalizada, como la recibe `check` en el runner. */
function mockOutput(type: "DIGITAL" | "PHYSICAL" = "DIGITAL", purchaseConditions: string | null = null): OfferComplementsOutput {
  const input = agentInput(type, purchaseConditions);
  return offerComplements.normalize!(offerComplements.outputSchema.parse(offerComplements.mock(input)), input);
}

/** Producto, oferta aprobada, flujo y las 3 ofertas complementarias en borrador (sin páginas). */
async function draftComplements(opts: TestTenantOptions = {}) {
  const owner = await createTestTenant("OWNER", opts);
  const product = await setupProduct(owner);
  const offer = await approvedOffer(owner, product.id);
  const flow = await db.salesPageFlow.create({ data: { organizationId: owner.organizationId, productId: product.id, offerId: offer.id, steps: initialSteps(), createdById: owner.userId } });
  const rows = await db.$transaction((tx) => insertFlowComplements(owner, tx, {
    offerId: offer.id, productId: product.id, flowId: flow.id, currency: "COP", runId: "ejecucion-de-prueba", simulated: true, output: mockOutput(),
  }));
  return { owner, product, offer, flow, rows };
}

/** Flujo completo simulado con aprobación manual de la oferta (las complementarias quedan pendientes). */
async function finishedFlow(opts: { type?: "DIGITAL" | "PHYSICAL" | "SERVICE"; name?: string; funnelTemplate?: string; tenant?: TestTenantOptions } = {}) {
  const owner = await createTestTenant("OWNER", opts.tenant ?? { soleOwnerMode: false });
  const product = await setupProduct(owner, { ...(opts.type ? { type: opts.type } : {}), ...(opts.name ? { name: opts.name } : {}) });
  await approvedOffer(owner, product.id);
  const { flowId } = await startSalesPageFlow(owner, { productId: product.id, ...(opts.funnelTemplate ? { funnelTemplate: opts.funnelTemplate } : {}) });
  expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");
  return { owner, product, flowId, flow: await getSalesPageFlow(owner, flowId) };
}

describe("reglas de las ofertas complementarias (CA-2 a CA-7)", () => {
  it("CA-1: la migración es solo aditiva y los valores nuevos del enum van al final, sin uso", () => {
    const sql = readFileSync("prisma/migrations/20261109160000_complementary_offers/migration.sql", "utf8");
    const statements = sql.split(";").map((s) => s.replace(/--.*$/gm, "").trim()).filter(Boolean);
    for (const statement of statements) {
      expect(statement, statement).toMatch(/^(CREATE TYPE|CREATE TABLE|CREATE (UNIQUE )?INDEX|ALTER TABLE "ComplementaryOffer" ADD CONSTRAINT "[^"]+" FOREIGN KEY|ALTER TYPE "(SalesPageKind|SectionType)" ADD VALUE)/);
    }
    // Sin borrados, renombrados, cambios de columna ni datos (las FK solo llevan sus acciones ON DELETE/ON UPDATE).
    expect(sql.replace(/ON (DELETE|UPDATE) (CASCADE|SET NULL)/g, "")).not.toMatch(/\b(DROP|RENAME|ALTER COLUMN|UPDATE|DELETE|INSERT)\b/);
    const addValues = statements.filter((s) => s.startsWith("ALTER TYPE"));
    expect(addValues).toEqual([`ALTER TYPE "SalesPageKind" ADD VALUE 'UPSELL'`, `ALTER TYPE "SalesPageKind" ADD VALUE 'DOWNSELL'`, `ALTER TYPE "SectionType" ADD VALUE 'DECLINE'`]);
    // Van después de la tabla y nada más usa 'DECLINE' (ni DEFAULT, ni CHECK, ni índices).
    expect(sql.indexOf("ALTER TYPE")).toBeGreaterThan(sql.indexOf("CREATE TABLE"));
    expect(sql.match(/'DECLINE'/g)).toHaveLength(1);
  });

  it("CA-1: la base de pruebas tiene la tabla y los valores nuevos (migración aplicada)", async () => {
    const kinds = await db.$queryRaw<{ v: string }[]>`SELECT unnest(enum_range(NULL::"SalesPageKind"))::text AS v`;
    expect(kinds.map((k) => k.v)).toEqual(expect.arrayContaining(["UPSELL", "DOWNSELL"]));
    const sections = await db.$queryRaw<{ v: string }[]>`SELECT unnest(enum_range(NULL::"SectionType"))::text AS v`;
    expect(sections.map((k) => k.v)).toContain("DECLINE");
    expect(await db.complementaryOffer.count({ where: { organizationId: "nadie" } })).toBe(0);
  });

  it("CA-2: precios en Decimal(14,2) y ninguna regla calcula con números de coma flotante", () => {
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    const model = schema.slice(schema.indexOf("model ComplementaryOffer {"), schema.indexOf("}", schema.indexOf("model ComplementaryOffer {")));
    expect(model).toMatch(/price\s+Decimal\s+@db\.Decimal\(14, 2\)/);
    expect(model).toMatch(/approvedPrice\s+Decimal\?\s+@db\.Decimal\(14, 2\)/);
    for (const file of ["src/server/modules/offers/complementary-rules.ts", "src/server/modules/offers/complementary.ts", "src/server/modules/agents/definitions/offer-complements.ts"]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/Number\(|parseFloat|parseInt|toNumber\(/);
    }
  });

  it("CA-3: el order bump acepta exactamente el 10 % y el 30 % del precio principal", () => {
    const main = COP("100000");
    expect(bumpPriceProblems(main, COP("10000"))).toEqual([]);
    expect(bumpPriceProblems(main, COP("30000"))).toEqual([]);
    expect(bumpPriceProblems(main, COP("9999"))).toHaveLength(1);
    expect(bumpPriceProblems(main, COP("30001"))).toHaveLength(1);
    expect(bumpPriceProblems(main, { amount: "20000", currency: "USD" }).join()).toMatch(/moneda/);
  });

  it("CA-4: upsell mayor que el principal y downsell entre 0 y el upsell", () => {
    expect(upsellPriceProblems(COP("180000"), COP("180000"))).toHaveLength(1);
    expect(upsellPriceProblems(COP("180000"), COP("170000"))).toHaveLength(1);
    expect(upsellPriceProblems(COP("180000"), COP("180001"))).toEqual([]);
    expect(downsellPriceProblems(COP("450000"), COP("450000"))).toHaveLength(1);
    expect(downsellPriceProblems(COP("450000"), COP("500000"))).toHaveLength(1);
    expect(downsellPriceProblems(COP("450000"), COP("0"))).toHaveLength(1);
    expect(downsellPriceProblems(COP("450000"), COP("270000"))).toEqual([]);
  });

  it("CA-5: el downsell es distinto del upsell y nunca el mismo producto rebajado", () => {
    const up = { name: "Mentoría grupal", includes: "Sesiones en grupo" };
    expect(downsellDistinctProblems(up, { name: "mentoría  GRUPAL", includes: "Una guía" })).toHaveLength(1);
    expect(downsellDistinctProblems(up, { name: "Guía", includes: "sesiones en grupo." })).toHaveLength(1);
    expect(downsellDistinctProblems(up, { name: "Mentoría grupal básica", includes: "Una guía" })).toHaveLength(1);
    for (const text of ["La misma mentoría rebajada", "Con descuento", "Más barato que el upsell"]) {
      expect(downsellDistinctProblems(up, { name: "Guía rápida", includes: text }), text).toHaveLength(1);
    }
    expect(downsellDistinctProblems(up, { name: "Guía rápida de implementación", includes: "Una guía paso a paso", rationale: "Más simple" })).toEqual([]);
  });

  it("CA-6: el rechazo neutro por defecto pasa y los que avergüenzan no", () => {
    expect(DEFAULT_DECLINE_LABEL).toBe("No, gracias");
    expect(declineLabelProblems("No, gracias")).toEqual([]);
    expect(declineLabelProblems("No, prefiero seguir perdiendo dinero")).toHaveLength(1);
    expect(declineLabelProblems("No quiero mejorar")).toHaveLength(1);
    expect(declineLabelProblems("")).toHaveLength(1);
  });

  it("CA-7: el texto del checkout solo existe con la oferta aprobada y lleva el precio aprobado", () => {
    const base = { name: "Plantillas", approvedPrice: null, currency: "COP", bumpHeadline: "Añade las plantillas", bumpValueLine: "Aplica desde el primer día" };
    expect(orderBumpCopyText({ ...base, status: "DRAFT" })).toBeNull();
    expect(orderBumpCopyText({ ...base, status: "PENDING_APPROVAL" })).toBeNull();
    expect(orderBumpCopyText({ ...base, status: "DRAFT", approvedPrice: "39000" })).toBeNull();
    const text = orderBumpCopyText({ ...base, status: "APPROVED", approvedPrice: "39000" })!;
    expect(text).toContain(`Sí, añade Plantillas por ${formatMoney("39000", "COP")} COP`);
    expect(text).toContain("Añade las plantillas");
    expect(text).toContain("Aplica desde el primer día");
    expect(roundProposedPrice("36000.4", "COP").toString()).toBe("36000");
    expect(roundProposedPrice("9.985", "USD").toString()).toBe("9.99");
  });
});

describe("agente «Estratega de ofertas complementarias» (CA-8 a CA-11)", () => {
  it("CA-8: registrado con content.draft, aprobación, 120 s × 2 y sin campos de enlace ni garantía", () => {
    expect(AGENTS["offer-complements"]).toBe(offerComplements);
    expect(offerComplements).toMatchObject({ allowedActions: ["content.draft"], requiresApproval: true, limits: { timeoutMs: 120_000, maxAttempts: 2 } });
    const shape = JSON.stringify(z.toJSONSchema(offerComplements.outputSchema));
    expect(shape).not.toMatch(/"(url|link|links|checkoutUrl|guarantee|garantia|bonus|bonuses|discount)"/i);
  });

  it("CA-9: el simulado DIGITAL y PHYSICAL pasa su check y las reglas con el precio aprobado", () => {
    for (const type of ["DIGITAL", "PHYSICAL"] as const) {
      const input = agentInput(type);
      const output = mockOutput(type);
      expect(offerComplements.check!(output, input), type).toEqual([]);
      expect(bumpPriceProblems(COP("180000"), COP(output.orderBump.proposedPrice))).toEqual([]);
      expect(upsellPriceProblems(COP("180000"), COP(output.upsell.proposedPrice))).toEqual([]);
      expect(downsellPriceProblems(COP(output.upsell.proposedPrice), COP(output.downsell.proposedPrice))).toEqual([]);
      expect(downsellDistinctProblems(output.upsell, output.downsell)).toEqual([]);
      expect(JSON.stringify(output)).toContain("(simulado)");
    }
  });

  const cases: [string, (o: OfferComplementsOutput) => void][] = [
    ["bump fuera de rango", (o) => { o.orderBump.proposedPrice = "1000"; }],
    ["upsell no mayor que el principal", (o) => { o.upsell.proposedPrice = "180000"; }],
    ["downsell no menor que el upsell", (o) => { o.downsell.proposedPrice = o.upsell.proposedPrice; }],
    ["downsell igual al upsell", (o) => { o.downsell.name = o.upsell.name; o.downsell.includes = o.upsell.includes; }],
    ["un enlace", (o) => { o.upsell.page.whyNow += " Visita www.ejemplo.com"; }],
    ["«solo hoy»", (o) => { o.orderBump.valueLine = "Solo hoy lo añades al pedido"; }],
    ["«30 % de descuento»", (o) => { o.downsell.includes = "La guía con 30 % de descuento"; }],
    ["«bono»", (o) => { o.upsell.includes = "Incluye un bono de bienvenida"; }],
    ["«garantía»", (o) => { o.upsell.rationale += " Con garantía total."; }],
    ["un testimonio", (o) => { o.upsell.page.whyNow = "Testimonio: nuestros clientes satisfechos lo recomiendan."; }],
    ["un importe en el titular del bump", (o) => { o.orderBump.headline = "Añádelo por $ 20.000"; }],
    ["un importe en la página", (o) => { o.upsell.page.includesItems.push("Todo por 450000 COP"); }],
    ["pago en cuotas sin cuotas registradas", (o) => { o.downsell.includes = "La guía en 3 cuotas"; }],
    ["un prompt con «with the words»", (o) => { o.upsell.page.sections[0]!.imagePrompt = `Poster with the words SALE NOW on a desk, ${IMAGE_PROMPT_CLOSING} --ar 16:9`; }],
  ];

  it.each(cases)("CA-10: el check rechaza %s con mensajes en español", (_name, mutate) => {
    const output = structuredClone(mockOutput());
    mutate(output);
    const problems = offerComplements.check!(output, agentInput("DIGITAL"));
    expect(problems.length).toBeGreaterThan(0);
    for (const p of problems) expect(spanish(p), p).toBe(true);
  });

  it("CA-10: las cuotas se aceptan si las condiciones de compra ya las mencionan", () => {
    const output = structuredClone(mockOutput("DIGITAL", "Se puede pagar en 3 cuotas sin interés."));
    output.downsell.includes = "La guía básica, también en cuotas";
    expect(offerComplements.check!(output, agentInput("DIGITAL", "Se puede pagar en 3 cuotas sin interés."))).toEqual([]);
  });

  it("CA-11: el prompt de sistema recoge las reglas de la skill y las prohibiciones", () => {
    for (const text of ["10 %", "30 %", "se usa con el producto", "siguiente paso lógico", "solo si se rechaza el upsell", "nunca el mismo producto rebajado", "plantillas, audio, minicurso", "mentoría, comunidad o versión avanzada", "pack de 2 o 3 unidades o kit", "unidad sin accesorios", "descuentos", "bonos", "garantías", "urgencia", "testimonios", "segunda unidad con descuento"]) {
      expect(offerComplements.systemPrompt, text).toContain(text);
    }
  });
});

describe("aprobación y precio propuesto (CA-12 a CA-19)", () => {
  it("CA-12 y CA-16: el flujo deja precio propuesto, sin precio aprobado, creado por el agente y sin enlace", async () => {
    const { rows } = await draftComplements({ soleOwnerMode: false });
    for (const row of Object.values(rows)) {
      expect(row).toMatchObject({ status: "DRAFT", priceProposed: true, approvedPrice: null, createdByType: "AGENT", checkoutUrl: null, simulated: true });
    }
  });

  it("CA-14: dueño único con el interruptor de ofertas: queda aprobada por la regla, sin importe de gasto", async () => {
    const { owner, rows } = await draftComplements();
    const approval = await submitComplementaryOffer(owner, rows.UPSELL.id);
    expect(approval).toMatchObject({ status: "APPROVED", autoApproved: true, autoApprovalRule: "sole-owner:v1", entityType: "ComplementaryOffer", action: "offer.approve", amount: null });
    const row = await db.complementaryOffer.findUniqueOrThrow({ where: { id: rows.UPSELL.id } });
    expect(row.status).toBe("APPROVED");
    expect(row.approvedPrice?.toString()).toBe(row.price.toString());
    expect(row.approvedAt).not.toBeNull();
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "approval.approve", entityId: approval.id } })).toBe(1);
  });

  it("CA-15: con el interruptor apagado queda pendiente; una persona aprueba o rechaza", async () => {
    const { owner, rows } = await draftComplements({ soleOwnerAutoApproveOffers: false });
    const approval = await submitComplementaryOffer(owner, rows.ORDER_BUMP.id);
    expect(approval.status).toBe("PENDING");
    expect((await db.complementaryOffer.findUniqueOrThrow({ where: { id: rows.ORDER_BUMP.id } })).status).toBe("PENDING_APPROVAL");
    await decideApproval(owner, approval.id, { decision: "APPROVED" });
    const approved = await db.complementaryOffer.findUniqueOrThrow({ where: { id: rows.ORDER_BUMP.id } });
    expect(approved.status).toBe("APPROVED");
    expect(approved.approvedPrice?.toString()).toBe(approved.price.toString());

    const rejected = await submitComplementaryOffer(owner, rows.UPSELL.id);
    await decideApproval(owner, rejected.id, { decision: "REJECTED", note: "Prefiero otro precio." });
    expect(await db.complementaryOffer.findUniqueOrThrow({ where: { id: rows.UPSELL.id } })).toMatchObject({ status: "DRAFT", approvedPrice: null });
  });

  it("CA-15 y CA-16: con 2 miembros decide una persona; ni un agente ni un MEMBER pueden decidir", async () => {
    const { owner, rows } = await draftComplements();
    const member = await addMember(owner, "MEMBER");
    // Un MEMBER puede pedir la aprobación (data:write), pero no decidirla.
    const approval = await submitComplementaryOffer(member, rows.DOWNSELL.id);
    expect(approval.status).toBe("PENDING");
    await expect(decideApproval(member, approval.id, { decision: "APPROVED" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(decideApproval({ ...owner, actorType: "AGENT" }, approval.id, { decision: "APPROVED" })).rejects.toBeInstanceOf(ForbiddenError);
    await decideApproval(owner, approval.id, { decision: "APPROVED" });
    expect((await db.complementaryOffer.findUniqueOrThrow({ where: { id: rows.DOWNSELL.id } })).status).toBe("APPROVED");
    // El agente nuevo no aprueba ni escribe el precio aprobado ni el enlace (no está en su código).
    const source = readFileSync("src/server/modules/agents/definitions/offer-complements.ts", "utf8");
    expect(source).not.toMatch(/requestApproval|approvedPrice|checkoutUrl/);
  });

  it("CA-17: editar el precio de una oferta pendiente o aprobada la devuelve a borrador y lo audita", async () => {
    const { owner, rows } = await draftComplements({ soleOwnerAutoApproveOffers: false });
    const pending = await submitComplementaryOffer(owner, rows.UPSELL.id);
    const result = await updateComplementaryOffer(owner, rows.UPSELL.id, { intent: "price", price: "500000" });
    expect(result.reopened).toBe(true);
    expect(await db.complementaryOffer.findUniqueOrThrow({ where: { id: rows.UPSELL.id } })).toMatchObject({ status: "DRAFT", approvedPrice: null, priceProposed: false });
    expect((await db.approval.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe("CANCELLED");
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "complementary_offer.update", entityId: rows.UPSELL.id } })).toBe(1);

    const approval = await submitComplementaryOffer(owner, rows.UPSELL.id);
    await decideApproval(owner, approval.id, { decision: "APPROVED" });
    await updateComplementaryOffer(owner, rows.UPSELL.id, { intent: "texts", name: "Mentoría avanzada", includes: "Sesiones y revisión", rationale: "Siguiente paso" });
    expect(await db.complementaryOffer.findUniqueOrThrow({ where: { id: rows.UPSELL.id } })).toMatchObject({ status: "DRAFT", approvedPrice: null, name: "Mentoría avanzada" });
    // Reglas duras también al editar: el upsell no puede costar menos que la oferta principal.
    await expect(updateComplementaryOffer(owner, rows.UPSELL.id, { intent: "price", price: "100000" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateComplementaryOffer(owner, rows.UPSELL.id, { intent: "price", price: "0" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("CA-18: el enlace de pago solo admite https sin espacios y cambiarlo no reabre la aprobación", async () => {
    const { owner, rows } = await draftComplements();
    await submitComplementaryOffer(owner, rows.ORDER_BUMP.id);
    await expect(updateComplementaryOffer(owner, rows.ORDER_BUMP.id, { intent: "link", checkoutUrl: "http://pago.ejemplo.com" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateComplementaryOffer(owner, rows.ORDER_BUMP.id, { intent: "link", checkoutUrl: "https://pago.ejemplo.com/a b" })).rejects.toBeInstanceOf(ValidationError);
    await updateComplementaryOffer(owner, rows.ORDER_BUMP.id, { intent: "link", checkoutUrl: "https://pago.ejemplo.com/bump" });
    expect(await db.complementaryOffer.findUniqueOrThrow({ where: { id: rows.ORDER_BUMP.id } })).toMatchObject({ status: "APPROVED", checkoutUrl: "https://pago.ejemplo.com/bump" });
  });

  it("CA-19: retirar la solicitud la devuelve a borrador y el enlace de Aprobaciones lleva a #complementarias", async () => {
    const { owner, offer, rows } = await draftComplements({ soleOwnerAutoApproveOffers: false });
    const approval = await submitComplementaryOffer(owner, rows.UPSELL.id);
    const targets = await approvalTargets(owner, [approval]);
    expect(targets.get(rows.UPSELL.id)).toEqual({ href: `/ofertas/${offer.id}#complementarias`, label: `Upsell · ${rows.UPSELL.name}` });
    await cancelApproval(owner, approval.id);
    expect((await db.complementaryOffer.findUniqueOrThrow({ where: { id: rows.UPSELL.id } })).status).toBe("DRAFT");
  });

  it("archivar cancela la solicitud pendiente y no admite más cambios", async () => {
    const { owner, rows } = await draftComplements({ soleOwnerAutoApproveOffers: false });
    const approval = await submitComplementaryOffer(owner, rows.DOWNSELL.id);
    await archiveComplementaryOffer(owner, rows.DOWNSELL.id);
    expect((await db.approval.findUniqueOrThrow({ where: { id: approval.id } })).status).toBe("CANCELLED");
    await expect(updateComplementaryOffer(owner, rows.DOWNSELL.id, { intent: "price", price: "1000" })).rejects.toBeInstanceOf(PolicyError);
    const state = await listComplementaryOffers(owner, rows.DOWNSELL.offerId);
    expect(state.items.map((i) => i.kind)).toEqual(["ORDER_BUMP", "UPSELL"]);
    expect(state.archived.map((i) => i.kind)).toEqual(["DOWNSELL"]);
  });

  it("CA-31 (servicio): no se crean dos juegos de ofertas complementarias para la misma oferta", async () => {
    const { owner, product, offer, flow } = await draftComplements();
    await expect(db.$transaction((tx) => insertFlowComplements(owner, tx, {
      offerId: offer.id, productId: product.id, flowId: flow.id, currency: "COP", runId: "otra", simulated: true, output: mockOutput(),
    }))).rejects.toBeInstanceOf(PolicyError);
    expect(await db.complementaryOffer.count({ where: { organizationId: owner.organizationId } })).toBe(3);
  });
});

describe("páginas de upsell y downsell (CA-13, CA-20 a CA-25)", () => {
  const priced = (kind: "UPSELL" | "DOWNSELL") => {
    const complement = { status: "APPROVED" as const, name: "Mentoría", approvedPrice: "450000", currency: "COP" };
    const sections = templateSections(pageTemplate(kind === "UPSELL" ? "upsell" : "downsell"), { inFunnel: true, isLastStep: false, complementCheckoutUrl: "https://pago.ejemplo.com/upsell" })
      .map((s, i) => ({ ...s, id: `s${i}` }));
    const filled = sections.map((s) => ({
      ...s,
      content: s.type === "HERO" ? { ...s.content, title: "Avanza con acompañamiento", body: null }
        : s.type === "VALUE_PROPOSITION" ? { ...s.content, body: "Acabas de empezar." }
        : s.type === "FEATURES" ? { ...s.content, items: ["Sesiones de dudas", "Revisión de avances"] }
        : s.content,
    }));
    return { complement, sections: filled };
  };

  it("CA-20: tipos, plantillas y etiquetas nuevas", () => {
    for (const key of ["upsell", "downsell"]) {
      expect(pageTemplate(key).key).toBe(key);
      expect(templateSectionTypes(key)).toEqual(["HERO", "VALUE_PROPOSITION", "FEATURES", "PRICING", "DECLINE"]);
    }
    expect(pageTemplate("upsell").kind).toBe("UPSELL");
    expect(pageTemplate("downsell").kind).toBe("DOWNSELL");
    expect([label("salesPageKind", "UPSELL"), label("salesPageKind", "DOWNSELL"), label("sectionType", "DECLINE")]).toEqual(["Upsell", "Downsell", "Rechazo"]);
    const decline = templateSections(pageTemplate("upsell"), { inFunnel: false, isLastStep: true }).find((s) => s.type === "DECLINE")!;
    expect(decline.content).toMatchObject({ ctaLabel: "No, gracias", ctaUrl: NEXT_STEP_LINK });
  });

  it("CA-25: una página de upsell completa se puede publicar; las reglas fallan si falta algo", () => {
    const { complement, sections } = priced("UPSELL");
    const base = { kind: "UPSELL" as const, sections, offer: complementPriceFacts(complement), hasNextStep: true, complement: { approved: true, checkoutUrl: "https://pago.ejemplo.com/upsell", hardProblems: [] } };
    expect(publishProblems(base)).toEqual([]);
    expect(publishProblems({ ...base, hasNextStep: false }).join()).toMatch(/No, gracias/);
    expect(publishProblems({ ...base, complement: { ...base.complement, checkoutUrl: "https://otro.ejemplo.com" } }).join()).toMatch(/Sí, lo quiero/);
    const shaming = sections.map((s) => (s.type === "DECLINE" ? { ...s, content: { ...s.content, ctaLabel: "No, prefiero seguir perdiendo" } } : s));
    expect(publishProblems({ ...base, sections: shaming }).join()).toMatch(/neutro/);
    expect(publishProblems({ ...base, complement: { ...base.complement, hardProblems: ["El upsell debe costar más que la oferta principal."] } })).toEqual(["El upsell debe costar más que la oferta principal."]);
  });

  it("CA-13: sin precio aprobado, la página no muestra ningún precio y no se puede publicar", () => {
    const { sections } = priced("UPSELL");
    const problems = publishProblems({ kind: "UPSELL", sections, offer: complementPriceFacts({ status: "PENDING_APPROVAL", name: "Mentoría", approvedPrice: null, currency: "COP" }), hasNextStep: true, complement: { approved: false, checkoutUrl: "https://pago.ejemplo.com/upsell", hardProblems: [] } });
    expect(problems.join()).toMatch(/Aprueba la oferta complementaria/);
    const html = renderToStaticMarkup(createElement(SalesPageView, { title: "Upsell", offer: null, sections, kind: "UPSELL" }));
    expect(html).toContain("Precio pendiente de aprobación");
    expect(html).not.toMatch(/\$\s?[\d.]+/);
  });

  it("CA-24: «No, gracias» es un enlace de texto, sin estilo de botón ni barra fija de compra", () => {
    const { complement, sections } = priced("DOWNSELL");
    const html = renderToStaticMarkup(createElement(SalesPageView, {
      title: "Downsell", offer: complementPriceFacts(complement), sections, kind: "DOWNSELL", brand: "Café", stickyCta: true, resolveLink: (s: ViewSection) => s.content.ctaUrl,
    }));
    const decline = /<a [^>]*href="#siguiente"[^>]*>([^<]*)<\/a>/.exec(html);
    expect(decline?.[1]).toBe("No, gracias");
    expect(decline?.[0]).toMatch(/underline/);
    expect(decline?.[0]).not.toMatch(/bg-\[var\(--accent\)\]/);
    expect(html).toContain("Una opción más sencilla");
    expect(html).toContain(formatMoney("450000", "COP"));
    // Sin barra fija de compra (la decisión va en un solo bloque).
    expect(html).not.toContain("sticky bottom-0");
  });
});

describe("paso «Ofertas complementarias» del flujo (CA-21 a CA-23, CA-26 a CA-31, CA-34 a CA-36)", () => {
  it.each([
    ["DIGITAL", "captacion-venta-gracias", ["OPTIN", "SALES", "UPSELL", "DOWNSELL", "THANK_YOU"]],
    ["PHYSICAL", "producto-fisico-gracias", ["SALES", "UPSELL", "DOWNSELL", "THANK_YOU"]],
  ] as const)("CA-21, CA-22, CA-26 y CA-27: un flujo %s termina con 3 ofertas y el embudo venta → upsell → downsell → gracias", async (type, template, kinds) => {
    const { owner, flowId, flow } = await finishedFlow({ type, name: type === "PHYSICAL" ? "Molinillo de café" : "Curso de café" });
    expect(flow.funnelTemplate).toBe(template);
    expect(FLOW_STEP_KEYS.slice(-2)).toEqual(["sequence", "extras"]);
    expect(flow.steps.map((s) => s.key)).toEqual([...FLOW_STEP_KEYS]);
    expect(flow.steps.slice(2).every((s) => s.status === "SUCCEEDED")).toBe(true);
    const extras = flow.steps.at(-1)!;
    expect(extras).toMatchObject({ key: "extras", status: "SUCCEEDED", simulated: true, value: flow.offerId });
    expect(extras.message).toContain("3 ofertas complementarias y 2 páginas en borrador.");
    expect(extras.message).toContain("3 pendientes de aprobación");
    expect(flow.complements).toEqual({ offerId: flow.offerId, count: 3, approved: 0, pending: 3 });

    // CA-21: orden sin huecos ni duplicados.
    const funnel = await getFunnel(owner, flow.funnelId!);
    expect(funnel.pages.map((p) => p.kind)).toEqual(kinds);
    expect(funnel.pages.map((p) => p.funnelStep)).toEqual(kinds.map((_, i) => i));

    // CA-22: «No, gracias» del upsell lleva al downsell; el del downsell, a gracias; nadie más llega al downsell.
    const pages = await Promise.all(funnel.pages.map((p) => getSalesPage(owner, p.id)));
    const byKind = new Map(pages.map((p) => [p.kind, p]));
    const upsell = byKind.get("UPSELL")!;
    const downsell = byKind.get("DOWNSELL")!;
    expect(upsell.sections.find((s) => s.type === "DECLINE")!.content.ctaUrl).toBe(NEXT_STEP_LINK);
    expect(nextFunnelStep(upsell)?.id).toBe(downsell.id);
    expect(nextFunnelStep(downsell)?.kind).toBe("THANK_YOU");
    for (const page of pages.filter((p) => p.kind !== "UPSELL")) expect(nextFunnelStep(page)?.id, page.kind).not.toBe(downsell.id);
    expect(pages.flatMap((p) => p.sections).some((s) => s.content.ctaUrl?.includes(downsell.slug))).toBe(false);
    // A-3: las páginas nuevas no usan la oferta principal.
    expect([upsell.offerId, downsell.offerId]).toEqual([null, null]);
    expect(upsell.complementaryOffer?.kind).toBe("UPSELL");
    expect(downsell.complementaryOffer?.kind).toBe("DOWNSELL");

    // CA-23: imagen sugerida y prompt válido en cada sección con imagen y en el bump.
    for (const page of [upsell, downsell]) {
      for (const s of page.sections.filter((x) => ["HERO", "VALUE_PROPOSITION", "FEATURES"].includes(x.type))) {
        expect(s.content.imageBrief, `${page.kind}/${s.type}`).toBeTruthy();
        expect(s.content.imagePrompt, `${page.kind}/${s.type}`).toBeTruthy();
        expect(imagePromptProblems(s.type, s.content.imagePrompt!)).toEqual([]);
      }
    }
    const rows = await db.complementaryOffer.findMany({ where: { organizationId: owner.organizationId, flowId } });
    expect(rows.map((r) => r.kind).sort()).toEqual(["DOWNSELL", "ORDER_BUMP", "UPSELL"]);
    const bump = rows.find((r) => r.kind === "ORDER_BUMP")!;
    expect(bump.imageBrief).toBeTruthy();
    expect(ratioPromptProblems(bump.imagePrompt!, "1:1", "order bump")).toEqual([]);
    expect(rows.find((r) => r.kind === "UPSELL")!.salesPageId).toBe(upsell.id);

    // CA-12 y CA-13 en la página: precio propuesto, sin aprobar; la vista no muestra ningún precio y no se publica.
    expect(rows.every((r) => r.priceProposed && r.approvedPrice === null && r.createdByType === "AGENT")).toBe(true);
    expect(pageViewOffer(upsell)).toBeNull();
    expect(pagePublishProblems(upsell).join()).toMatch(/Aprueba la oferta complementaria/);
    const html = renderToStaticMarkup(createElement(SalesPageView, { title: upsell.title, offer: pageViewOffer(upsell), sections: upsell.sections, kind: "UPSELL" }));
    for (const r of rows) expect(html).not.toContain(formatMoney(r.price, "COP"));
    expect(html).not.toContain(formatMoney("180000", "COP"));

    // CA-27: una sola ejecución del agente; reanudar el paso no duplica ofertas ni páginas.
    expect(await db.agentRun.count({ where: { organizationId: owner.organizationId, agentKey: "offer-complements" } })).toBe(1);
    const steps = readSteps((await db.salesPageFlow.findUniqueOrThrow({ where: { id: flowId } })).steps);
    await db.salesPageFlow.update({ where: { id: flowId }, data: { status: "QUEUED", steps: setStep(steps, "extras", { status: "PENDING" }) } });
    expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");
    expect(await db.complementaryOffer.count({ where: { organizationId: owner.organizationId } })).toBe(3);
    expect(await db.salesPage.count({ where: { organizationId: owner.organizationId, kind: { in: ["UPSELL", "DOWNSELL"] } } })).toBe(2);
    expect(await db.agentRun.count({ where: { organizationId: owner.organizationId, agentKey: "offer-complements" } })).toBe(1);
    expect((await getSalesPageFlow(owner, flowId)).steps.at(-1)).toMatchObject({ status: "SUCCEEDED", message: "Las ofertas complementarias ya estaban creadas." });

    // CA-18: el enlace de pago de una persona pasa al «Sí, lo quiero» de la página en borrador.
    const upsellRow = rows.find((r) => r.kind === "UPSELL")!;
    await updateComplementaryOffer(owner, upsellRow.id, { intent: "link", checkoutUrl: "https://pago.ejemplo.com/upsell" });
    expect((await getSalesPage(owner, upsell.id)).sections.find((s) => s.type === "PRICING")!.content.ctaUrl).toBe("https://pago.ejemplo.com/upsell");
  });

  it("CA-36: los textos guardados por el flujo simulado no inventan urgencia, descuentos, bonos, garantías, testimonios ni enlaces", async () => {
    const { owner, flow } = await finishedFlow();
    const rows = await db.complementaryOffer.findMany({ where: { organizationId: owner.organizationId } });
    const pages = await Promise.all(flow.pages.filter((p) => p.kind === "UPSELL" || p.kind === "DOWNSELL").map((p) => getSalesPage(owner, p.id)));
    const texts = [
      ...rows.flatMap((r) => [r.name, r.includes, r.rationale, r.bumpHeadline ?? "", r.bumpValueLine ?? ""]),
      ...pages.flatMap((p) => p.sections.flatMap((s) => [s.content.title ?? "", s.content.body ?? "", s.content.ctaLabel ?? "", ...s.content.items])),
    ].map((t) => stripKnownNames(t, ["Curso de café"]));
    expect(findUrgency(texts)).toEqual([]);
    expect(findUrls(texts)).toEqual([]);
    expect(findUnsupportedClaims(texts, [])).toEqual([]);
    expect(findSensitiveClaims(texts)).toEqual([]);
    expect(texts.filter((t) => REWARD_PATTERN.test(t) || DISCOUNT_PATTERN.test(t) || /\bbonos?\b/i.test(t))).toEqual([]);
  });

  it("CA-14 en el flujo: en modo dueño único las 3 quedan aprobadas por la regla", async () => {
    const { owner, flow } = await finishedFlow({ tenant: {} });
    expect(flow.complements).toMatchObject({ count: 3, approved: 3, pending: 0 });
    expect(flow.steps.at(-1)!.message).toContain("3 aprobadas");
    const approvals = await db.approval.findMany({ where: { organizationId: owner.organizationId, entityType: "ComplementaryOffer" } });
    expect(approvals).toHaveLength(3);
    for (const a of approvals) expect(a).toMatchObject({ status: "APPROVED", autoApproved: true, autoApprovalRule: "sole-owner:v1", amount: null });
    // El texto del checkout ya está disponible con el precio aprobado.
    const state = await listComplementaryOffers(owner, flow.offerId!);
    expect(state.items.find((i) => i.kind === "ORDER_BUMP")!.copyText).toMatch(/^Sí, añade /);
  });

  it("CA-28: con un servicio o un embudo sin página de venta, el paso se omite y no crea nada", async () => {
    const service = await finishedFlow({ name: "Asesoría de café", type: "SERVICE" });
    expect(service.flow.steps.at(-1)).toMatchObject({ status: "SKIPPED", message: "La variante para servicios aún no está disponible." });
    const capture = await finishedFlow({ funnelTemplate: "captacion-gracias" });
    expect(capture.flow.steps.at(-1)).toMatchObject({ status: "SKIPPED", message: "Este tipo de embudo no tiene página de venta." });
    for (const { owner } of [service, capture]) {
      expect(await db.complementaryOffer.count({ where: { organizationId: owner.organizationId } })).toBe(0);
      expect(await db.salesPage.count({ where: { organizationId: owner.organizationId, kind: { in: ["UPSELL", "DOWNSELL"] } } })).toBe(0);
    }
  });

  it("CA-29: un flujo de 8 pasos se lee con «Ofertas complementarias» omitido si terminó y pendiente si no", () => {
    const keys8 = FLOW_STEP_KEYS.slice(0, 8);
    const done = readSteps(keys8.map((key) => ({ key, status: "SUCCEEDED", simulated: true })));
    expect(done).toHaveLength(9);
    expect(done[8]).toEqual({ key: "extras", status: "SKIPPED", simulated: false, message: LEGACY_EXTRAS_MESSAGE });
    const ongoing = readSteps(keys8.map((key) => ({ key, status: key === "sequence" ? "PENDING" : "SUCCEEDED", simulated: true })));
    expect(ongoing[8]).toEqual({ key: "extras", status: "PENDING", simulated: false });
  });

  it("CA-30: el peor caso del paso es una ejecución del estratega (240,5 s) y las constantes no cambian", () => {
    expect(SALES_PAGE_FLOW_TIMEOUT_MS).toBe(900_000);
    expect(RELAY_MARGIN_MS).toBe(60_000);
    expect(agentWorstCaseMs("offer-complements")).toBe(240_500);
    for (const pages of [1, 2, 3]) expect(stepWorstCaseMs("extras", pages)).toBe(240_500);
  });

  it("CA-31: si el flujo se cancela durante el paso, no queda ninguna oferta, página ni auditoría del intento", async () => {
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    await approvedOffer(owner, product.id);
    const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
    const provider: AiProvider = {
      id: "mock",
      async generate(request) {
        // La entrada del estratega de ofertas complementarias es la única con «purchaseConditions».
        if (request.messages.some((m) => m.content.includes('"purchaseConditions"'))) await cancelSalesPageFlow(owner, flowId);
        return mockProvider.generate(request);
      },
    };
    expect((await runSalesPageFlowStep(owner, flowId, signal(), { provider })).status).toBe("CANCELLED");
    expect(await db.complementaryOffer.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    expect(await db.salesPage.count({ where: { organizationId: owner.organizationId, kind: { in: ["UPSELL", "DOWNSELL"] } } })).toBe(0);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: { in: ["complementary_offer.create", "funnel.step.add"] } } })).toBe(0);
    // La secuencia del paso anterior sí quedó guardada.
    expect(await db.followUpSequence.count({ where: { organizationId: owner.organizationId } })).toBe(1);
  });

  it("CA-35: otra organización no lee ni modifica las ofertas complementarias", async () => {
    const { owner, offer, rows } = await draftComplements();
    const other = await createTestTenant();
    await expect(listComplementaryOffers(other, offer.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateComplementaryOffer(other, rows.UPSELL.id, { intent: "price", price: "500000" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(submitComplementaryOffer(other, rows.UPSELL.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(archiveComplementaryOffer(other, rows.UPSELL.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await listComplementaryOffers(owner, offer.id)).items).toHaveLength(3);
    // Un lector no escribe.
    const viewer = await addMember(owner, "VIEWER");
    await expect(updateComplementaryOffer(viewer, rows.UPSELL.id, { intent: "price", price: "500000" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(submitComplementaryOffer(viewer, rows.UPSELL.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("defectos de la fase 3 (CA-37 a CA-40)", () => {
  it("CA-37 (D-1): el momento de envío no repite «día N»", () => {
    expect(timingLabel("día 1", 1)).toBe("día 1");
    expect(timingLabel("Al día siguiente", 1)).toBe("Al día siguiente · día 1");
    expect(timingLabel("Día 3", 3)).toBe("Día 3");
    expect(timingLabel("dia 10", 1)).toBe("dia 10 · día 1");
    expect(timingLabel("", 0)).toBe("— · día 0");
    expect(readFileSync("src/app/(app)/productos/[id]/seguimiento/page.tsx", "utf8")).toContain("timingLabel(m.timing, m.dayOffset)");
  });

  it("CA-38 (D-2): «Revisar la secuencia» abre la de su flujo; de otra organización u otro producto, 404", async () => {
    const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
    const product = await setupProduct(owner);
    await approvedOffer(owner, product.id);
    const first = await startSalesPageFlow(owner, { productId: product.id });
    await runSalesPageFlowStep(owner, first.flowId, signal());
    const second = await startSalesPageFlow(owner, { productId: product.id });
    await runSalesPageFlowStep(owner, second.flowId, signal());
    const [a, b] = await Promise.all([getSalesPageFlow(owner, first.flowId), getSalesPageFlow(owner, second.flowId)]);
    expect(a.sequence!.id).not.toBe(b.sequence!.id);
    expect((await getLatestSequence(owner, product.id, { sequenceId: a.sequence!.id })).sequence!.id).toBe(a.sequence!.id);
    expect((await getLatestSequence(owner, product.id)).sequence!.id).toBe(b.sequence!.id);
    // El segundo flujo no duplica ofertas complementarias de la misma oferta.
    expect(b.steps.at(-1)).toMatchObject({ status: "SKIPPED", message: "La oferta ya tiene ofertas complementarias: revísalas en la ficha de la oferta." });

    const otherProduct = await setupProduct(owner, { name: "Otro curso" });
    await expect(getLatestSequence(owner, otherProduct.id, { sequenceId: a.sequence!.id })).rejects.toBeInstanceOf(NotFoundError);
    const other = await createTestTenant();
    const foreign = await setupProduct(other);
    await expect(getLatestSequence(other, foreign.id, { sequenceId: a.sequence!.id })).rejects.toBeInstanceOf(NotFoundError);
    await expect(getLatestSequence(owner, product.id, { sequenceId: "x".repeat(80) })).rejects.toBeInstanceOf(NotFoundError);
    const page = readFileSync("src/app/(app)/productos/[id]/pagina-ia/[flowId]/page.tsx", "utf8");
    expect(page.match(/seguimiento\?secuencia=\$\{flow\.sequence\.id\}/g)).toHaveLength(3);
  });

  it("CA-39 (D-3): se rechaza el texto pedido sin comillas y se acepta el espacio libre para el titular", () => {
    const end = `${IMAGE_PROMPT_CLOSING} --ar 4:5`;
    for (const scene of ["poster with the words SALE NOW", "a sign with text saying OPEN", "a bold headline over a desk", "a photo with a caption below", "a mug with the logo of a cafe"]) {
      expect(imagePromptProblems("BENEFITS", `${scene}, ${end}`).join(), scene).toMatch(/pide texto dentro de la imagen/);
      expect(ratioPromptProblems(`${scene}, ${end}`, "4:5", "anuncio").join(), scene).toMatch(/pide texto dentro de la imagen/);
    }
    expect(imagePromptProblems("BENEFITS", `Woman reading a book by the window, ${end}`)).toEqual([]);
    expect(imagePromptProblems("BENEFITS", end)).toEqual([]);
    for (const type of ["HERO", "VALUE_PROPOSITION", "FEATURES", "MECHANISM", "BENEFITS"] as const) {
      for (const productType of ["DIGITAL", "PHYSICAL"] as const) {
        expect(imagePromptProblems(type, withImageClosing(type, mockImageScene(type, productType))), `${type}/${productType}`).toEqual([]);
      }
    }
  });

  it("CA-40 (O-1): un producto con corchetes en el nombre termina la redacción; un marcador del modelo sigue rechazado", async () => {
    const { flow } = await finishedFlow({ name: "[TEST] Curso de café QA" });
    expect(flow.steps.find((s) => s.key === "copy")).toMatchObject({ status: "SUCCEEDED" });
    expect(flow.status).toBe("SUCCEEDED");
    const input = copywriter.inputSchema.parse({
      product: { name: "[TEST] Curso de café QA", type: "DIGITAL", price: "180000", currency: "COP" },
      offer: { headline: "[TEST] Curso de café QA", price: "180000", currency: "COP" },
      sections: ["HERO", "BENEFITS"],
    });
    const output = copywriter.normalize!(copywriter.outputSchema.parse(copywriter.mock(input)), input);
    expect(copywriter.check!(output, input)).toEqual([]);
    const marker = { ...output, sections: output.sections.map((s) => (s.type === "BENEFITS" ? { ...s, items: ["[Beneficio 1]"] } : s)) };
    expect(copywriter.check!(marker, input)).toContain("Hay texto entre corchetes fuera de la prueba social.");
  });
});

describe("vuelta 1 de corrección de la fase 4 (D-1 a D-3)", () => {
  type Kind = "SALES" | "UPSELL" | "DOWNSELL" | "THANK_YOU";
  type Status = "DRAFT" | "PUBLISHED" | "ARCHIVED";
  const ORDER: Kind[] = ["SALES", "UPSELL", "DOWNSELL", "THANK_YOU"];
  /** Embudo venta → upsell → downsell → gracias con el estado de cada paso (publicado por defecto). */
  const funnelOf = (statuses: Partial<Record<Kind, Status>>, archivedAt: Date | null = null) => {
    const pages = ORDER.map((kind, i) => ({ id: `p-${kind}`, slug: kind.toLowerCase(), title: kind, kind, status: statuses[kind] ?? "PUBLISHED", funnelStep: i }));
    const funnel = { id: "f1", name: "Embudo", archivedAt, pages };
    return (kind: Kind) => ({ id: `p-${kind}`, funnel });
  };

  it("D-1: con todo publicado, el upsell lleva al downsell, el downsell a gracias y la venta nunca al downsell", () => {
    const page = funnelOf({});
    expect(publishedNextFunnelStep(page("UPSELL"))?.kind).toBe("DOWNSELL");
    expect(publishedNextFunnelStep(page("DOWNSELL"))?.kind).toBe("THANK_YOU");
    expect(publishedNextFunnelStep(page("SALES"))?.kind).toBe("UPSELL");
  });

  it.each(["DRAFT", "ARCHIVED"] as const)("D-1: con el downsell en %s, «No, gracias» del upsell salta a gracias, nunca a sí mismo", (status) => {
    const page = funnelOf({ DOWNSELL: status });
    const next = publishedNextFunnelStep(page("UPSELL"));
    expect(next?.kind).toBe("THANK_YOU");
    expect(next?.id).not.toBe("p-UPSELL");
    // La regla de publicación (cualquier estado) sigue viendo el downsell como paso siguiente.
    expect(nextFunnelStep(page("UPSELL"))?.kind).toBe("DOWNSELL");
  });

  it("D-1: sin gracias publicada no hay paso siguiente (null), nunca la página actual", () => {
    for (const statuses of [{ DOWNSELL: "DRAFT", THANK_YOU: "DRAFT" }, { DOWNSELL: "ARCHIVED", THANK_YOU: "ARCHIVED" }] as const) {
      const page = funnelOf(statuses);
      expect(publishedNextFunnelStep(page("UPSELL"))).toBeNull();
      expect(publishedNextFunnelStep(page("DOWNSELL"))).toBeNull();
    }
    // Downsell publicado y gracias sin publicar: el upsell lleva al downsell; el downsell, a nada.
    const page = funnelOf({ THANK_YOU: "DRAFT" });
    expect(publishedNextFunnelStep(page("UPSELL"))?.kind).toBe("DOWNSELL");
    expect(publishedNextFunnelStep(page("DOWNSELL"))).toBeNull();
    // Embudo archivado y última página: sin paso siguiente.
    expect(publishedNextFunnelStep(funnelOf({}, new Date("2026-11-09T00:00:00Z"))("UPSELL"))).toBeNull();
    expect(publishedNextFunnelStep(funnelOf({})("THANK_YOU"))).toBeNull();
  });

  it("D-1: en cualquier combinación de estados, el paso siguiente está publicado y es posterior (sin bucles)", () => {
    const states: Status[] = ["DRAFT", "PUBLISHED", "ARCHIVED"];
    for (const up of states) for (const down of states) for (const thanks of states) {
      const page = funnelOf({ UPSELL: up, DOWNSELL: down, THANK_YOU: thanks });
      for (const kind of ORDER) {
        const next = publishedNextFunnelStep(page(kind));
        if (!next) continue;
        const where = `${kind} ${up}/${down}/${thanks}`;
        expect(next.status, where).toBe("PUBLISHED");
        expect(ORDER.indexOf(next.kind as Kind), where).toBeGreaterThan(ORDER.indexOf(kind));
        if (next.kind === "DOWNSELL") expect(kind, where).toBe("UPSELL");
      }
    }
  });

  it("D-1: sin paso siguiente la vista no pinta «No, gracias»; el «Sí, lo quiero» no cambia", () => {
    const complement = { status: "APPROVED" as const, name: "Mentoría", approvedPrice: "450000", currency: "COP" };
    const sections = templateSections(pageTemplate("upsell"), { inFunnel: true, isLastStep: false, complementCheckoutUrl: "https://pago.ejemplo.com/upsell" })
      .map((s, i) => ({ ...s, id: `s${i}` }));
    // Igual que la página pública: el enlace «siguiente» se oculta si no hay paso publicado.
    const render = (nextStepPath: string | null) => renderToStaticMarkup(createElement(SalesPageView, {
      title: "Upsell", offer: complementPriceFacts(complement), sections, kind: "UPSELL", brand: "Café",
      resolveLink: (s: ViewSection) => (s.content.ctaUrl === NEXT_STEP_LINK && !nextStepPath ? null : `/p/org/upsell/ir/${s.id}`),
    }));
    const declineId = sections.find((s) => s.type === "DECLINE")!.id;
    const pricing = sections.find((s) => s.type === "PRICING")!;
    const withNext = render("/p/org/gracias");
    const withoutNext = render(null);
    expect(withNext).toContain(`/p/org/upsell/ir/${declineId}"`);
    expect(withNext).toContain("No, gracias");
    expect(withoutNext).not.toContain(`/p/org/upsell/ir/${declineId}"`);
    expect(withoutNext).not.toContain("No, gracias");
    // El «Sí» va al checkout de la oferta complementaria y se pinta igual en los dos casos.
    expect(pricing.content.ctaUrl).toBe("https://pago.ejemplo.com/upsell");
    expect(withNext).toContain(`/p/org/upsell/ir/${pricing.id}"`);
    expect(withoutNext).toContain(`/p/org/upsell/ir/${pricing.id}"`);
  });

  it("D-1: la lectura pública usa el paso publicado y la página oculta el enlace sin paso siguiente", () => {
    const service = readFileSync("src/server/modules/sales-pages/service.ts", "utf8");
    expect(service).toMatch(/const next = publishedNextFunnelStep\(page\);/);
    expect(service).toMatch(/nextStepPath: next \? publicPagePath\(orgSlug, next\.slug\) : null/);
    const view = readFileSync("src/app/p/[orgSlug]/[pageSlug]/page.tsx", "utf8");
    expect(view).toMatch(/ctaUrl === NEXT_STEP_LINK && !page\.nextStepPath \? null/);
  });

  it("D-2: el espacio libre no deja colar texto pedido sin comillas; el de la skill sigue aceptado", () => {
    const end = `${IMAGE_PROMPT_CLOSING} --ar 4:5`;
    for (const scene of [
      "Desk with a laptop, negative space for the headline SALE NOW 50 OFF",
      "Desk with a laptop, empty space for headline: BUY TODAY",
      "Desk with a laptop, empty space for headline. The caption reads BUY TODAY",
      "Desk with a laptop, negative space for the headline BUY TODAY --ar 16:9",
      "Desk with a laptop, negative space for the headline and the words BIG SALE",
    ]) {
      expect(imagePromptProblems("FEATURES", `${scene}, ${end}`).join(), scene).toMatch(/pide texto dentro de la imagen/);
      expect(ratioPromptProblems(`${scene}, ${end}`, "4:5", "anuncio").join(), scene).toMatch(/pide texto dentro de la imagen/);
    }
    for (const scene of [
      "Woman at a desk, negative space on the right third for headline, calm mood",
      "Woman at a desk, negative space on the right third for headline. Soft daylight, calm mood",
      "Woman at a desk, negative space for the headline",
      "Woman at a desk, negative space on the right third for headline --ar 16:9",
      "Woman at a desk, copy space for text overlay, soft light",
    ]) {
      expect(imagePromptProblems("HERO", `${scene}, ${IMAGE_PROMPT_CLOSING} --ar 16:9`), scene).toEqual([]);
    }
  });

  it("D-3: el simulado PHYSICAL propone la unidad sin accesorios sin superar el precio principal ni el upsell", () => {
    const output = mockOutput("PHYSICAL");
    expect(offerComplements.check!(output, agentInput("PHYSICAL"))).toEqual([]);
    expect(output.downsell.name).toContain("Unidad sin accesorios");
    expect(output.downsell.proposedPrice).toBe("144000");
    expect(dec(output.downsell.proposedPrice).lte(dec("180000"))).toBe(true);
    expect(dec(output.downsell.proposedPrice).lt(dec(output.upsell.proposedPrice))).toBe(true);
    expect(downsellPriceProblems(COP(output.upsell.proposedPrice), COP(output.downsell.proposedPrice))).toEqual([]);
  });
});
