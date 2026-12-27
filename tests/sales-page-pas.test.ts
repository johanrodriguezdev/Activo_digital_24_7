import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SectionType } from "@/generated/prisma/enums";
import { SalesPageView, type ViewSection } from "@/components/sales-page-view";
import { label, optionsOf } from "@/lib/labels";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/errors";
import { mockProvider } from "@/server/ai/providers/mock";
import type { AiProvider } from "@/server/ai/types";
import { requestApproval } from "@/server/modules/approvals/requests";
import { decideApproval } from "@/server/modules/approvals/service";
import type { DecisionHandler } from "@/server/modules/approvals/resolve";
import { deterministicReviewWarnings } from "@/server/modules/agents/definitions/claims-review";
import { findUnsupportedClaims } from "@/server/modules/agents/guards";
import { AGENTS, getAgent } from "@/server/modules/agents/registry";
import { findSensitiveClaims } from "@/server/modules/agents/sensitive-claims";
import { createOffer, submitOfferForApproval } from "@/server/modules/offers/service";
import { createProduct } from "@/server/modules/products/service";
import { startSalesPageFlow, runSalesPageFlowStep, getSalesPageFlow } from "@/server/modules/sales-page-flow/service";
import { agentWorstCaseMs } from "@/server/modules/sales-page-flow/budget";
import {
  COPY_SECTION_TYPES,
  EMPTY_CONTENT,
  hasPlaceholder,
  publishProblems,
  readContent,
  SOCIAL_PROOF_PLACEHOLDER,
  storedContentSchema,
  URGENCY_NOTE,
  type SectionContent,
} from "@/server/modules/sales-pages/content";
import { IMAGE_PROMPT_CLOSING, imagePromptProblems, withImageClosing } from "@/server/modules/sales-pages/image-prompts";
import {
  createSalesPage,
  duplicateSection,
  generateWithCopywriter,
  getPublishedPage,
  getSalesPage,
  requestPublish,
  updatePageDesign,
  updateSection,
} from "@/server/modules/sales-pages/service";
import { funnelTemplate, PAGE_TEMPLATES, pageTemplate, SALES_TEMPLATE_KEYS, templateSections, templateSectionTypes } from "@/server/modules/sales-pages/templates";
import type { TenantContext } from "@/server/permissions";
import { createTestTenant } from "./helpers";

const PAS_ORDER: SectionType[] = [
  "HERO", "VALUE_PROPOSITION", "AGITATION", "MECHANISM", "FEATURES", "IMAGE", "BENEFITS", "SOCIAL_PROOF",
  "PRICING", "BONUSES", "GUARANTEE", "TERMS", "URGENCY", "FAQ", "CTA",
];
const NEW_TYPES: SectionType[] = ["AGITATION", "MECHANISM", "SOCIAL_PROOF", "URGENCY"];
const offerFacts = { headline: "Café de especialidad en casa", price: "180000.00", currency: "COP", bonuses: [] as string[], guarantee: null, archived: false };
const content = (overrides: Partial<SectionContent> = {}): SectionContent => ({ ...EMPTY_CONTENT, ...overrides });
const signal = () => new AbortController().signal;

async function setupPas(type: "DIGITAL" | "PHYSICAL" = "DIGITAL") {
  // Aprobación manual: el modo dueño único se prueba en sole-owner-mode.test.ts
  const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
  const product = await createProduct(owner, {
    name: type === "PHYSICAL" ? "Molinillo de café" : "Curso de café", type, currency: "COP", price: "200000", unitCost: "20000",
    features: "10 lecciones en video", benefits: "Preparar café de especialidad en casa",
  });
  const offer = await createOffer(owner, { name: "Lanzamiento", productId: product.id, valueProposition: "Aprende a preparar café", customerSegment: "Aficionados", price: "180000", currency: "COP" });
  const approval = await submitOfferForApproval(owner, offer.id);
  await decideApproval(owner, approval.id, { decision: "APPROVED" });
  const page = await createSalesPage(owner, { title: "Página PAS", slug: `pas-${randomUUID().slice(0, 8)}`, productId: product.id, offerId: offer.id, template: "venta-pas" });
  return { owner, product, offer, page };
}

/** Proveedor simulado que guarda la entrada (bloque <datos>) de cada llamada. */
function spyProvider(inputs: unknown[]): AiProvider {
  return {
    id: "mock",
    async generate(request) {
      const text = request.messages.map((m) => m.content).join("\n");
      const json = /<datos>\n([\s\S]*)\n<\/datos>/.exec(text)?.[1];
      if (json) inputs.push(JSON.parse(json));
      return mockProvider.generate(request);
    },
  };
}

describe("contenido y etiquetas (CA-2, CA-3, CA-13)", () => {
  it("el contenido antiguo valida con la imagen sugerida a null; un prompt de 1501 caracteres no valida", () => {
    const old = readContent({ title: "Hola", body: "Texto", items: ["a"] });
    expect(old).toMatchObject({ title: "Hola", imageBrief: null, imagePrompt: null });
    expect(old).not.toBe(EMPTY_CONTENT);
    expect(storedContentSchema.safeParse({ imagePrompt: "x".repeat(1501) }).success).toBe(false);
    expect(storedContentSchema.safeParse({ imagePrompt: "x".repeat(1500), imageBrief: "y".repeat(500) }).success).toBe(true);
    expect(storedContentSchema.safeParse({ imageBrief: "y".repeat(501) }).success).toBe(false);
  });

  it("etiquetas en español para los tipos nuevos y disponibles en «Añadir sección»", () => {
    expect(NEW_TYPES.map((t) => label("sectionType", t))).toEqual(["Agitación", "Mecanismo único", "Prueba social", "Urgencia"]);
    const options = optionsOf("sectionType").map((o) => o.value);
    for (const t of NEW_TYPES) expect(options).toContain(t);
    for (const t of NEW_TYPES) expect(COPY_SECTION_TYPES).toContain(t);
  });
});

describe("plantilla «Venta PAS» (CA-4 a CA-7)", () => {
  it("es de venta, con los 15 tipos en el orden del método y las secciones de datos reales desactivadas", () => {
    const tpl = pageTemplate("venta-pas");
    expect(tpl.kind).toBe("SALES");
    expect(templateSectionTypes("venta-pas")).toEqual(PAS_ORDER);
    const off = tpl.sections.filter((s) => !s.enabled).map((s) => s.type);
    expect(off.sort()).toEqual(["BONUSES", "GUARANTEE", "IMAGE", "SOCIAL_PROOF", "TERMS", "URGENCY"]);
    expect(SALES_TEMPLATE_KEYS).toContain("venta-pas");
  });

  it("prueba social con marcadores de 160 caracteres como máximo y sin afirmaciones prohibidas; urgencia con la nota", () => {
    for (const productType of ["DIGITAL", "PHYSICAL"] as const) {
      const sections = templateSections(pageTemplate("venta-pas"), { inFunnel: false, isLastStep: true, productType });
      const proof = sections.find((s) => s.type === "SOCIAL_PROOF")!.content;
      const texts = [proof.title, proof.body, ...proof.items].filter((t): t is string => Boolean(t));
      expect(texts.length).toBeGreaterThan(2);
      for (const t of texts) {
        expect(hasPlaceholder(t), t).toBe(true);
        for (const m of t.matchAll(/\[([^\]]*)\]/g)) expect(m[1]!.length).toBeLessThanOrEqual(160);
      }
      expect(findUnsupportedClaims(texts)).toEqual([]);
      expect(proof.imageBrief).toContain("reales");
      expect(proof.imagePrompt).toBeNull();
      const urgency = sections.find((s) => s.type === "URGENCY")!.content;
      expect(urgency.body).toBe(URGENCY_NOTE);
      expect(URGENCY_NOTE).toContain("Activa esta sección solo si tienes una urgencia real");
      // Ningún texto de la plantilla (activo o no) contiene afirmaciones prohibidas.
      expect(findUnsupportedClaims(sections.filter((s) => s.enabled).flatMap((s) => [s.content.title, s.content.body, ...s.content.items].filter((t): t is string => Boolean(t))))).toEqual([]);
    }
  });

  it("variante física y digital: mismos tipos y orden, distinto texto guía", () => {
    const tpl = pageTemplate("venta-pas");
    const physical = templateSections(tpl, { inFunnel: false, isLastStep: true, productType: "PHYSICAL" });
    const digital = templateSections(tpl, { inFunnel: false, isLastStep: true, productType: "DIGITAL" });
    const service = templateSections(tpl, { inFunnel: false, isLastStep: true, productType: "SERVICE" });
    expect(physical.map((s) => s.type)).toEqual(digital.map((s) => s.type));
    expect(physical.map((s) => s.enabled)).toEqual(digital.map((s) => s.enabled));
    expect(service).toEqual(digital);
    const faq = (list: typeof physical) => list.find((s) => s.type === "FAQ")!.content.items.join(" ");
    expect(faq(physical)).toMatch(/envío/);
    expect(faq(digital)).not.toMatch(/envío/);
    expect(physical.find((s) => s.type === "IMAGE")!.content.title).toMatch(/foto real/);
    expect(physical.find((s) => s.type === "IMAGE")!.content.imageBrief).toMatch(/foto real/);
    expect(physical.find((s) => s.type === "HERO")!.content.imageBrief).toMatch(/foto real/);
    // Todas las plantillas con variantes conservan los tipos y el orden de `sections`.
    for (const t of PAGE_TEMPLATES) {
      for (const variant of Object.values(t.variants ?? {})) expect(variant.map((s) => s.type), t.key).toEqual(t.sections.map((s) => s.type));
    }
  });

  it("los embudos de venta digital y física usan «Venta PAS»; las plantillas antiguas se conservan", () => {
    expect(funnelTemplate("captacion-venta-gracias")!.steps.map((s) => s.template)).toEqual(["captacion", "venta-pas", "gracias"]);
    expect(funnelTemplate("producto-fisico-gracias")!.steps.map((s) => s.template)).toEqual(["venta-pas", "gracias"]);
    expect(funnelTemplate("venta-gracias")!.steps[0]!.template).toBe("venta-corta");
    expect(templateSectionTypes("venta-completa")).toEqual(["HERO", "VALUE_PROPOSITION", "BENEFITS", "STEPS", "VIDEO", "FEATURES", "BONUSES", "PRICING", "GUARANTEE", "FAQ", "TERMS", "CTA"]);
    expect(templateSectionTypes("venta-corta")).toEqual(["HERO", "BENEFITS", "FEATURES", "PRICING", "FAQ", "CTA"]);
    expect(templateSectionTypes("producto-fisico")).toEqual(["HERO", "IMAGE", "VALUE_PROPOSITION", "BENEFITS", "FEATURES", "STEPS", "PRICING", "TERMS", "GUARANTEE", "FAQ", "CTA"]);
  });
});

describe("render público de los tipos nuevos (CA-9)", () => {
  it("muestra títulos e items, nunca la imagen sugerida ni scripts", () => {
    const image = { imageBrief: "BRIEF-CENTINELA", imagePrompt: "PROMPT-CENTINELA no text, no letters, no logos, no watermark --ar 4:5" };
    const sections: ViewSection[] = [
      { id: "a", type: "AGITATION", content: content({ title: "Lo que cuesta seguir así", body: "Cada mañana pierdes tiempo.", items: ["Probaste cafeteras caras", "<script>alert(1)</script>"], ...image }) },
      { id: "m", type: "MECHANISM", content: content({ title: "Método de los 3 pasos", body: "Funciona porque…", items: ["Molienda: al momento", "Agua: a 92 grados"], ...image }) },
      { id: "s", type: "SOCIAL_PROOF", content: content({ title: "Lo que dicen quienes ya lo usan", items: ["Me cambió las mañanas | Ana"], ...image }) },
      { id: "u", type: "URGENCY", content: content({ title: "Cierre de inscripciones el viernes", body: "Quedan 20 cupos.", ctaLabel: "Reservar mi cupo", ctaUrl: "https://example.com/pago", ...image }) },
    ];
    const html = renderToStaticMarkup(createElement(SalesPageView, { title: "Curso", offer: null, sections }));
    for (const text of ["Lo que cuesta seguir así", "Probaste cafeteras caras", "Método de los 3 pasos", "Agua:", "Me cambió las mañanas", "— Ana", "Cierre de inscripciones el viernes", "Reservar mi cupo"]) {
      expect(html, text).toContain(text);
    }
    expect(html).not.toContain("CENTINELA");
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
    // Sin estrellas, contadores ni cuentas atrás: la urgencia no lleva JavaScript ni animación.
    expect(html).not.toMatch(/animate-|countdown/i);
  });
});

describe("copywriter v8 (CA-14 a CA-17, CA-20)", () => {
  const copywriter = AGENTS.copywriter;
  const pasTypes = templateSectionTypes("venta-pas").filter((t) => COPY_SECTION_TYPES.includes(t) && t !== "URGENCY");
  const input = (overrides: Record<string, unknown> = {}) => copywriter.inputSchema.parse({
    product: { name: "Curso de café", type: "DIGITAL", price: "180000", currency: "COP", features: ["10 lecciones"], benefits: ["Café de especialidad en casa"] },
    offer: { headline: "Café de especialidad en casa", price: "180000", currency: "COP" },
    sections: pasTypes,
    accent: "#0F766E",
    ...overrides,
  });

  it("versión 9 con el método PAS, el español neutro y las reglas de salud y finanzas", () => {
    expect(copywriter.promptVersion).toBe(13);
    for (const text of ["avatar", "agitation", "mechanism", "bigPromise", "por qué funciona cuando otras cosas fallan", "Español neutro latinoamericano", "celular", "un verbo de acción más el resultado", "cura", "ingresos", "no text, no letters, no logos, no watermark"]) {
      expect(copywriter.systemPrompt, text).toContain(text);
    }
  });

  it("el simulado trae el brief, una entrada por sección y prompts sin texto; check no pone pegas", () => {
    for (const type of ["DIGITAL", "PHYSICAL"] as const) {
      const i = input({ product: { name: "Producto", type, price: "180000", currency: "COP" } });
      const output = copywriter.mock(i);
      expect(output.brief.mechanism.name).toBeTruthy();
      expect(output.sections.map((s) => s.type)).toEqual(pasTypes);
      const proof = output.sections.find((s) => s.type === "SOCIAL_PROOF")!;
      expect(proof.imagePrompt).toBe("");
      expect(proof.items.every((t) => /^\[.+\]$/.test(t))).toBe(true);
      for (const s of output.sections.filter((x) => x.imagePrompt)) {
        expect(s.imagePrompt, s.type).toMatch(new RegExp(`${IMAGE_PROMPT_CLOSING} --ar \\d+:\\d+$`));
        expect(s.imagePrompt).toContain("#0f766e");
      }
      expect(output.sections.find((s) => s.type === "HERO")!.imagePrompt).toMatch(/--ar 16:9$/);
      expect(output.sections.find((s) => s.type === "MECHANISM")!.imagePrompt).toMatch(/--ar 1:1$/);
      expect(output.sections.find((s) => s.type === "FAQ")!.imagePrompt).toBe("");
      expect(copywriter.check!(output, i)).toEqual([]);
    }
    // Sin acento: paleta neutra.
    expect(copywriter.mock(input({ accent: null })).sections.find((s) => s.type === "HERO")!.imagePrompt).toContain("neutral palette");
    // Nunca redacta la urgencia, aunque se le pida.
    expect(copywriter.mock(input({ sections: ["HERO", "URGENCY"] })).sections.map((s) => s.type)).toEqual(["HERO"]);
  });

  it("check rechaza cada caso con un mensaje en español", () => {
    const i = input();
    const base = copywriter.mock(i);
    const withSection = (type: SectionType, patch: Record<string, unknown>) => ({
      ...base,
      sections: base.sections.map((s) => (s.type === type ? { ...s, ...patch } : s)),
    });
    const cases: [string, ReturnType<typeof withSection>, RegExp][] = [
      ["testimonio sin corchetes", withSection("SOCIAL_PROOF", { items: ["Me encantó el curso | Ana"] }), /prueba social solo admite marcadores/],
      ["prompt en la prueba social", withSection("SOCIAL_PROOF", { imagePrompt: `Happy customer, ${IMAGE_PROMPT_CLOSING} --ar 4:5` }), /prueba social no lleva prompt/],
      ["prompt sin el cierre", withSection("BENEFITS", { imagePrompt: "Happy woman drinking coffee --ar 4:5" }), /debe terminar en/],
      ["prompt con enlace", withSection("BENEFITS", { imagePrompt: `Coffee, see https://example.com, ${IMAGE_PROMPT_CLOSING} --ar 4:5` }), /no puede contener enlaces/],
      ["corchete en la portada", withSection("HERO", { title: "Tu café [mejor]" }), /corchetes fuera de la prueba social/],
      ["salud en beneficios", withSection("BENEFITS", { body: "Este café cura el dolor de cabeza." }), /curar o tratar/],
      ["finanzas en la portada", withSection("HERO", { body: "Ingresos garantizados desde el primer mes." }), /promete ingresos/],
      ["urgencia en la salida", { ...base, sections: [...base.sections, { ...base.sections[0]!, type: "URGENCY" as const }] }, /URGENCY/],
    ];
    for (const [name, output, pattern] of cases) {
      const problems = copywriter.check!(output, i);
      expect(problems.join(" "), name).toMatch(pattern);
    }
    // Sin falsos positivos habituales.
    expect(findSensitiveClaims(["Procura una molienda segura", "Se trata de un curso", "Aceptas el tratamiento de tus datos"])).toEqual([]);
    expect(findSensitiveClaims(["Gana $500 al mes con tu café"]).join(" ")).toMatch(/ingresos/);
    expect(imagePromptProblems("HERO", `Woman holding a sign that says "Hola", ${IMAGE_PROMPT_CLOSING} --ar 16:9`).join(" ")).toMatch(/comillas/);
  });

  it("normalize convierte citas inventadas en marcadores, quita su prompt y completa el cierre de los demás", () => {
    const i = input();
    const base = copywriter.mock(i);
    const invented = {
      ...base,
      sections: base.sections.map((s) => s.type === "SOCIAL_PROOF"
        ? { ...s, title: "Más de 500 clientes satisfechos", body: "Ana dice que es el mejor curso.", items: ["Me cambió la vida | Ana", "Excelente | Luis"], imagePrompt: "Smiling customers --ar 4:5" }
        : s.type === "BENEFITS" ? { ...s, imagePrompt: "Relaxed woman with coffee at home" } : s),
    };
    expect(copywriter.check!(invented, i).length).toBeGreaterThan(0);
    const fixed = copywriter.normalize!(invented, i);
    const proof = fixed.sections.find((s) => s.type === "SOCIAL_PROOF")!;
    expect(proof).toMatchObject({ title: SOCIAL_PROOF_PLACEHOLDER.title, body: SOCIAL_PROOF_PLACEHOLDER.body, items: [...SOCIAL_PROOF_PLACEHOLDER.items], imagePrompt: "" });
    expect(fixed.sections.find((s) => s.type === "BENEFITS")!.imagePrompt).toBe(`Relaxed woman with coffee at home, ${IMAGE_PROMPT_CLOSING} --ar 4:5`);
    expect(copywriter.check!(fixed, i)).toEqual([]);
    expect(withImageClosing("HERO", "")).toBe("");
  });

  it("los límites caben en el presupuesto del flujo (CA-20)", () => {
    const { limits } = copywriter;
    expect(limits.maxAttempts * limits.timeoutMs + 500).toBeLessThanOrEqual(280_000);
    expect(agentWorstCaseMs("copywriter")).toBe(2 * limits.timeoutMs + 500);
    expect(limits.maxOutputTokens).toBeGreaterThanOrEqual(7000);
  });
});

describe("diseñador v7 y revisor v3 (CA-21, CA-23)", () => {
  const designer = getAgent("page-designer");
  const reviewer = getAgent("claims-reviewer");
  const offer = { headline: "Lanzamiento", price: "180000", currency: "COP", bonuses: [] as string[], guarantee: null };
  const product = (type: "PHYSICAL" | "DIGITAL" | "SERVICE") => ({ name: "Producto", type, price: "180000", currency: "COP", sourcing: "OWN" });
  type Design = { template: string; sections: { type: SectionType; enabled: boolean }[]; design: Record<string, string>; rationale: string };

  it("elige venta-pas para digital y físico, nunca activa prueba social ni urgencia", () => {
    expect(designer.promptVersion).toBe(8);
    expect(designer.systemPrompt).toContain("venta-pas");
    const pick = (type: "PHYSICAL" | "DIGITAL" | "SERVICE") => designer.mock({ product: product(type), offer }) as Design;
    expect(pick("DIGITAL").template).toBe("venta-pas");
    expect(pick("PHYSICAL").template).toBe("venta-pas");
    expect(pick("SERVICE").template).toBe("venta-corta");
    const input = { product: product("DIGITAL"), offer };
    const mock = pick("DIGITAL");
    expect(mock.sections.filter((s) => ["SOCIAL_PROOF", "URGENCY"].includes(s.type)).every((s) => !s.enabled)).toBe(true);
    expect(designer.check!(mock, input)).toEqual([]);
    const forced = { ...mock, sections: mock.sections.map((s) => (s.type === "SOCIAL_PROOF" || s.type === "URGENCY" ? { ...s, enabled: true } : s)) };
    expect(designer.check!(forced, input).join(" ")).toMatch(/No actives la prueba social ni la urgencia/);
    const fixed = designer.normalize!(forced, input) as Design;
    expect(fixed.sections.filter((s) => s.type === "SOCIAL_PROOF" || s.type === "URGENCY").every((s) => !s.enabled)).toBe(true);
    expect(designer.check!(fixed, input)).toEqual([]);
  });

  it("el revisor cubre los tipos nuevos, avisa de salud y no señala los marcadores", () => {
    expect(reviewer.promptVersion).toBe(3);
    for (const t of NEW_TYPES) expect(reviewer.systemPrompt).toContain(t);
    const placeholders = templateSections(pageTemplate("venta-pas"), { inFunnel: false, isLastStep: true }).find((s) => s.type === "SOCIAL_PROOF")!.content;
    const warnings = deterministicReviewWarnings([
      { type: "BENEFITS", title: "Beneficios", body: "Este té cura el insomnio.", items: [], ctaLabel: null },
      { type: "SOCIAL_PROOF", title: placeholders.title, body: placeholders.body, items: placeholders.items, ctaLabel: null },
      { type: "FAQ", title: "Preguntas", body: "Respetamos el tratamiento de tus datos.", items: [], ctaLabel: null },
    ], offer);
    expect(warnings.map((w) => w.sectionType)).toEqual(["BENEFITS"]);
    expect(warnings[0]!.reason).toMatch(/curar o tratar/);
  });
});

describe("publicación de los tipos nuevos (CA-24)", () => {
  const base = [
    { type: "HERO" as const, enabled: true, content: content({ title: "Café en casa" }) },
    { type: "CTA" as const, enabled: true, content: content({ title: "Empieza", ctaLabel: "Quiero mi curso", ctaUrl: "https://example.com/pago" }) },
  ];
  const problems = (...extra: { type: SectionType; enabled: boolean; content: SectionContent }[]) => publishProblems({ sections: [...base, ...extra], offer: offerFacts }).join(" ");

  it("bloquea marcadores, texto de la IA y secciones vacías; permite texto real de una persona", () => {
    expect(problems()).toBe("");
    const proofPlaceholders = content({ title: SOCIAL_PROOF_PLACEHOLDER.title, body: SOCIAL_PROOF_PLACEHOLDER.body, items: [...SOCIAL_PROOF_PLACEHOLDER.items] });
    expect(problems({ type: "SOCIAL_PROOF", enabled: true, content: proofPlaceholders })).toMatch(/entre corchetes/);
    expect(problems({ type: "SOCIAL_PROOF", enabled: true, content: content({ title: "Opiniones", items: ["Muy bueno | Ana"], agentRunId: "run1" }) })).toMatch(/«Prueba social» la redactó la IA/);
    expect(problems({ type: "URGENCY", enabled: true, content: content({ title: "Cierra el viernes", agentRunId: "run1" }) })).toMatch(/«Urgencia» la redactó la IA/);
    expect(problems({ type: "AGITATION", enabled: true, content: content() })).toMatch(/«Agitación» está activa pero vacía/);
    expect(problems({ type: "MECHANISM", enabled: true, content: content() })).toMatch(/«Mecanismo único» está activa pero vacía/);
    // Desactivadas no cuentan.
    expect(problems({ type: "SOCIAL_PROOF", enabled: false, content: proofPlaceholders }, { type: "URGENCY", enabled: false, content: content({ body: URGENCY_NOTE }) })).toBe("");
    // Texto real de una persona: publica, incluida la palabra «testimonio» en la prueba social.
    const human = content({ title: "Testimonio de Ana", items: ["Me cambió las mañanas | Ana, Bogotá"] });
    expect(problems({ type: "SOCIAL_PROOF", enabled: true, content: human }, { type: "URGENCY", enabled: true, content: content({ title: "Inscripciones hasta el viernes 14", body: "Quedan 20 cupos." }) })).toBe("");
    // La misma frase en otra sección, con «garantía» sin registrar o copiada de otro producto sigue bloqueando.
    expect(problems({ type: "BENEFITS", enabled: true, content: content({ title: "Testimonio de Ana" }) })).toMatch(/testimonio/);
    expect(problems({ type: "SOCIAL_PROOF", enabled: true, content: content({ title: "Testimonio de Ana", body: "Con garantía total" }) })).toMatch(/garantía/);
    expect(problems({ type: "SOCIAL_PROOF", enabled: true, content: content({ title: "Testimonio de Ana", needsReview: true }) })).toMatch(/testimonio/);
  });
});

describe("servicio de páginas con «Venta PAS» (CA-10, CA-12, CA-18, CA-19)", () => {
  it("crea la página con la variante del producto y las secciones en orden", async () => {
    const { owner, page } = await setupPas("PHYSICAL");
    const detail = await getSalesPage(owner, page.id);
    expect(detail.sections.map((s) => s.type)).toEqual(PAS_ORDER);
    expect(detail.sections.find((s) => s.type === "FAQ")!.content.items.join(" ")).toMatch(/envío/);
  });

  it("redacta sin la urgencia (la desactiva con la nota), guarda la imagen sugerida y respeta la prueba social humana", async () => {
    const { owner, page } = await setupPas();
    await updatePageDesign(owner, page.id, { theme: "claro", font: "sans", width: "normal", accent: "#0F766E" });
    let detail = await getSalesPage(owner, page.id);
    const byType = (type: SectionType) => detail.sections.find((s) => s.type === type)!;
    // Una persona activa la urgencia (sin texto real) y escribe una prueba social real.
    await updateSection(owner, page.id, byType("URGENCY").id, { enabled: "true", title: byType("URGENCY").content.title ?? "", body: byType("URGENCY").content.body ?? "" });
    await updateSection(owner, page.id, byType("SOCIAL_PROOF").id, { enabled: "true", title: "Lo que dicen quienes ya lo usan", items: "Me cambió las mañanas | Ana" });

    const inputs: unknown[] = [];
    const result = await generateWithCopywriter(owner, page.id, { deps: { provider: spyProvider(inputs) } });
    expect(result.status).toBe("SUCCEEDED");
    expect(result.urgencyDisabled).toBe(true);
    const sent = inputs[0] as { sections: SectionType[]; accent: string | null };
    expect(sent.sections).not.toContain("URGENCY");
    expect(sent.sections).not.toContain("SOCIAL_PROOF");
    expect(sent.sections).toEqual(expect.arrayContaining(["HERO", "AGITATION", "MECHANISM", "FAQ"]));
    expect(sent.accent).toBe("#0f766e");

    detail = await getSalesPage(owner, page.id);
    expect(byType("URGENCY")).toMatchObject({ enabled: false, content: { body: URGENCY_NOTE, agentRunId: null } });
    expect(byType("SOCIAL_PROOF").content).toMatchObject({ title: "Lo que dicen quienes ya lo usan", items: ["Me cambió las mañanas | Ana"], agentRunId: null });
    expect(byType("HERO").content.imagePrompt).toMatch(/#0f766e.*no text, no letters, no logos, no watermark --ar 16:9$/);
    expect(byType("HERO").content.imageBrief).toBeTruthy();
    // Sección sin imagen: el prompt vacío se guarda como null.
    expect(byType("FAQ").content).toMatchObject({ imagePrompt: null, imageBrief: "Sin imagen: fondo liso de la marca." });
    const audit = await db.auditLog.findFirst({ where: { organizationId: owner.organizationId, action: "sales_page.generate" }, orderBy: { createdAt: "desc" } });
    expect(audit?.metadata).toMatchObject({ urgencyDisabled: true });

    // CA-12: guardar como persona conserva la imagen sugerida; duplicar la copia.
    const hero = byType("HERO");
    await updateSection(owner, page.id, hero.id, { enabled: "true", title: "Prepara café de especialidad en casa" });
    detail = await getSalesPage(owner, page.id);
    expect(byType("HERO").content).toMatchObject({ title: "Prepara café de especialidad en casa", agentRunId: null, imagePrompt: hero.content.imagePrompt, imageBrief: hero.content.imageBrief });
    const copy = await duplicateSection(owner, page.id, hero.id);
    expect(readContent(copy.content)).toMatchObject({ imagePrompt: hero.content.imagePrompt, imageBrief: hero.content.imageBrief });

    // Solo una persona escribe la prueba social o la urgencia.
    const system: TenantContext = { ...owner, actorType: "SYSTEM" };
    await expect(updateSection(system, page.id, byType("SOCIAL_PROOF").id, { enabled: "true", title: "Opiniones" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateSection(system, page.id, byType("URGENCY").id, { enabled: "true", title: "Urgencia" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("la página pública nunca recibe la imagen sugerida (CA-10)", async () => {
    const { owner, page } = await setupPas();
    const detail = await getSalesPage(owner, page.id);
    const text: Partial<Record<SectionType, Record<string, string>>> = {
      HERO: { title: "Prepara café de especialidad en casa", body: "Un curso práctico." },
      VALUE_PROPOSITION: { title: "¿Tu café sale amargo?", items: "Lo preparas a ojo\nNo sabes qué molienda usar" },
      AGITATION: { title: "Lo que cuesta seguir así", items: "Gastas en cafeterías" },
      MECHANISM: { title: "Método de las 3 variables", items: "Molienda\nAgua\nTiempo" },
      FEATURES: { title: "Todo lo que recibes", items: "10 lecciones en video" },
      BENEFITS: { title: "Lo que vas a conseguir", items: "Mejor café cada mañana" },
      PRICING: { title: "Precio", body: "Pago único de 180.000 COP." },
      FAQ: { title: "Preguntas frecuentes", items: "¿Cuándo accedo? | Al pagar." },
      CTA: { title: "Empieza hoy", ctaLabel: "Quiero mi curso", ctaUrl: "https://example.com/pago" },
    };
    for (const s of detail.sections) {
      const fields = text[s.type];
      if (fields) await updateSection(owner, page.id, s.id, { enabled: "true", ...fields });
    }
    // Material de trabajo con un texto centinela en todas las secciones.
    for (const s of detail.sections) {
      const current = readContent((await db.salesPageSection.findUniqueOrThrow({ where: { id: s.id } })).content);
      await db.salesPageSection.update({ where: { id: s.id }, data: { content: { ...current, imageBrief: "BRIEF-CENTINELA", imagePrompt: "PROMPT-CENTINELA" } } });
    }
    await db.organization.update({ where: { id: owner.organizationId }, data: { requireApprovalToPublish: false } });
    expect((await requestPublish(owner, page.id)).published).toBe(true);
    const org = await db.organization.findUniqueOrThrow({ where: { id: owner.organizationId }, select: { slug: true } });
    const published = await getPublishedPage(org.slug, page.slug);
    expect(published).not.toBeNull();
    expect(published!.sections.length).toBeGreaterThan(5);
    expect(published!.sections.every((s) => s.content.imagePrompt === null && s.content.imageBrief === null)).toBe(true);
    expect(JSON.stringify(published)).not.toContain("CENTINELA");
  });
});

describe("flujo completo con «Venta PAS» (CA-22)", () => {
  for (const type of ["DIGITAL", "PHYSICAL"] as const) {
    it(`producto ${type === "DIGITAL" ? "digital" : "físico"}: la página de venta usa venta-pas con prueba social y urgencia desactivadas`, async () => {
      const owner = await createTestTenant("OWNER", { soleOwnerMode: false });
      const product = await createProduct(owner, { name: "Producto PAS", type, currency: "COP", price: "200000", unitCost: "20000", benefits: "Preparar café en casa" });
      const offer = await createOffer(owner, { name: "Lanzamiento", productId: product.id, valueProposition: "Aprende", customerSegment: "Aficionados", price: "180000", currency: "COP" });
      const approval = await submitOfferForApproval(owner, offer.id);
      await decideApproval(owner, approval.id, { decision: "APPROVED" });
      const { flowId } = await startSalesPageFlow(owner, { productId: product.id });
      expect((await runSalesPageFlowStep(owner, flowId, signal())).status).toBe("SUCCEEDED");
      const flow = await getSalesPageFlow(owner, flowId);
      const page = await getSalesPage(owner, flow.salesPageId!);
      expect(page.sections.map((s) => s.type)).toEqual(PAS_ORDER);
      expect(page.sections.filter((s) => s.type === "SOCIAL_PROOF" || s.type === "URGENCY").every((s) => !s.enabled)).toBe(true);
      // Redactadas por la IA, con su imagen sugerida.
      const hero = page.sections.find((s) => s.type === "HERO")!;
      expect(hero.content.agentRunId).toBeTruthy();
      expect(hero.content.imagePrompt).toMatch(/--ar 16:9$/);
      expect(flow.steps[4]!.message).toMatch(/prueba social y la urgencia quedan pendientes/);
    });
  }
});

describe("defectos de la fase anterior (CA-27, CA-28)", () => {
  const noopHandler: DecisionHandler = async () => undefined;

  /** Solicitud con manejador contando las consultas SQL crudas (el `SELECT … FOR UPDATE`). */
  async function requestCounting(ctx: TenantContext) {
    let raw = 0;
    const approval = await db.$transaction((tx) => {
      const counting = new Proxy(tx, {
        get(target, prop, receiver) {
          if (prop === "$queryRaw") {
            const queryRaw = target.$queryRaw.bind(target) as (...args: unknown[]) => unknown;
            return (...args: unknown[]) => {
              raw += 1;
              return queryRaw(...args);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      return requestApproval(ctx, { entityType: "Test", entityId: randomUUID(), action: "ads.spend", summary: "Gasto de prueba", amount: "1000", currency: "COP" }, counting, { handler: noopHandler });
    });
    return { approval, raw };
  }

  it("con el modo apagado no bloquea la organización y la solicitud queda pendiente; con el modo activo sí bloquea", async () => {
    const off = await createTestTenant("OWNER", { soleOwnerMode: false, soleOwnerAutoSpend: true, soleOwnerSpendCapCop: "100000" });
    const pending = await requestCounting(off);
    expect(pending).toMatchObject({ raw: 0, approval: { status: "PENDING" } });

    const on = await createTestTenant("OWNER", { soleOwnerMode: true, soleOwnerAutoSpend: true, soleOwnerSpendCapCop: "100000" });
    const approved = await requestCounting(on);
    expect(approved.raw).toBe(1);
    expect(approved.approval.status).toBe("APPROVED");
  });

  it("la línea de estado de la tarjeta del modo dueño único no es una región viva", () => {
    const source = readFileSync("src/app/(app)/admin/sole-owner-card.tsx", "utf8");
    expect(source).not.toContain('role="status"');
  });
});

describe("defectos de la fase 2 (fase 3: CA-26 y CA-27)", () => {
  it("CA-26 (D1): la prueba social nunca conserva un título o un texto del modelo, aunque vaya entre corchetes", () => {
    const copywriter = AGENTS.copywriter;
    const i = copywriter.inputSchema.parse({
      product: { name: "Curso de café", type: "DIGITAL", price: "180000", currency: "COP" },
      offer: { headline: "Café en casa", price: "180000", currency: "COP" },
      sections: ["HERO", "SOCIAL_PROOF"],
    });
    const base = copywriter.mock(i);
    const bracketed = {
      ...base,
      sections: base.sections.map((s) => s.type === "SOCIAL_PROOF"
        ? { ...s, title: "[Lo que dicen]", body: "[Más de 500 alumnos felices con el método]", ctaLabel: "[Ver más]", imagePrompt: "Happy students, no text, no letters, no logos, no watermark --ar 4:5" }
        : s),
    };
    const proof = copywriter.normalize!(bracketed, i).sections.find((s) => s.type === "SOCIAL_PROOF")!;
    expect(proof.title).toBe(SOCIAL_PROOF_PLACEHOLDER.title);
    expect(proof.body).toBe(SOCIAL_PROOF_PLACEHOLDER.body);
    expect(proof.items).toEqual([...SOCIAL_PROOF_PLACEHOLDER.items]);
    expect(proof.ctaLabel).toBe("");
    expect(proof.imagePrompt).toBe("");
    expect(proof.imageBrief).toBe(SOCIAL_PROOF_PLACEHOLDER.imageBrief);
  });

  it("CA-27 (D2): los mensajes del diseñador se leen como prohibición, no como orden", () => {
    const designer = getAgent("page-designer");
    const offer = { headline: "Lanzamiento", price: "180000", currency: "COP", bonuses: [] as string[], guarantee: null };
    const input = { product: { name: "Producto", type: "DIGITAL", price: "180000", currency: "COP", sourcing: "OWN" }, offer };
    type Design = { template: string; sections: { type: SectionType; enabled: boolean }[] };
    const mock = designer.mock(input) as Design;
    const all = { ...mock, sections: mock.sections.map((s) => ({ ...s, enabled: true })) };
    const messages = designer.check!(all, input);
    expect(messages).toContain("No actives la prueba social ni la urgencia: solo las activa una persona con testimonios o una urgencia reales.");
    expect(messages.some((m) => /^Activa (la prueba social|una imagen|la garantía|los bonos)/.test(m))).toBe(false);
    const source = readFileSync("src/server/modules/agents/definitions/page-design.ts", "utf8");
    expect(source).not.toMatch(/"Activa (la prueba social|una imagen)/);
    for (const text of ["No actives la imagen ni el video:", "No actives la garantía: la oferta no registra ninguna.", "No actives los bonos: la oferta no registra complementos."]) {
      expect(source, text).toContain(text);
    }
  });
});
