import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { AGENTS } from "@/server/modules/agents/registry";
import { getCampaign } from "@/server/modules/campaigns/service";
import { importCandidate } from "@/server/modules/catalog/service";
import { syncCatalog } from "@/server/modules/catalog/sync";
import {
  ACCESS_MARKER,
  cashOnDeliveryFor,
  followupChannels,
  messageCopyText,
  REFERRAL_MARKER,
  TRACKING_MARKER,
  type FollowupMessage,
} from "@/server/modules/followup-sequences/schema";
import { getLatestSequence, getSequence, insertFlowSequence, latestSequenceSummary } from "@/server/modules/followup-sequences/service";
import { createProduct, duplicateProduct, getProduct, updateProduct } from "@/server/modules/products/service";
import { agentWorstCaseMs } from "@/server/modules/sales-page-flow/budget";
import type { TenantContext } from "@/server/permissions";
import { addMember, createTestTenant } from "./helpers";

// Secuencia de seguimiento (fase 3 del embudo PAS): CA-8 a CA-15, CA-24, CA-25 y CA-30.

const agent = AGENTS["followup-sequence"];
const OFFER = { headline: "Café de especialidad en casa", price: "180000", currency: "COP" };
type ProductKind = "DIGITAL" | "PHYSICAL" | "SERVICE";

function inputFor(type: ProductKind, opts: { cod?: boolean; leadMin?: number | null; leadMax?: number | null; offer?: Record<string, unknown> } = {}) {
  const cod = cashOnDeliveryFor({ type, cashOnDelivery: opts.cod ?? false });
  const { allowed, preferred } = followupChannels({ type, cashOnDelivery: cod });
  return agent.inputSchema.parse({
    product: { name: "Café", type, price: "180000", currency: "COP", leadTimeMinDays: opts.leadMin ?? null, leadTimeMaxDays: opts.leadMax ?? null },
    offer: { ...OFFER, ...opts.offer },
    cashOnDelivery: cod,
    allowedChannels: allowed,
    preferredChannel: preferred,
  });
}

type Input = ReturnType<typeof inputFor>;
type Output = ReturnType<typeof agent.mock>;
const problems = (output: Output, input: Input) => agent.check!(output, input).join(" ");
const change = (input: Input, fn: (messages: FollowupMessage[]) => FollowupMessage[], estimates: Output["estimates"] = []) => {
  const mock = agent.mock(input);
  return { messages: fn(mock.messages.map((m) => ({ ...m }))), estimates };
};
const setBody = (position: number, body: string) => (ms: FollowupMessage[]) => ms.map((m) => (m.position === position ? { ...m, body } : m));

describe("agente followup-sequence: registro y esquema (CA-8)", () => {
  it("está en el catálogo, solo redacta borradores y requiere aprobación", () => {
    expect(agent.key).toBe("followup-sequence");
    expect(agent.allowedActions).toEqual(["content.draft"]);
    expect(agent.requiresApproval).toBe(true);
    expect(agentWorstCaseMs("followup-sequence")).toBeLessThanOrEqual(840_000);
  });

  it("la salida lleva exactamente 5 mensajes con propósito, canal, momento, día, asunto y cuerpo", () => {
    const input = inputFor("DIGITAL");
    const mock = agent.mock(input);
    expect(agent.outputSchema.safeParse(mock).success).toBe(true);
    for (const m of mock.messages) expect(Object.keys(m).sort()).toEqual(["body", "channel", "dayOffset", "position", "purpose", "subject", "timing"]);
    expect(agent.outputSchema.safeParse({ ...mock, messages: mock.messages.slice(0, 4) }).success).toBe(false);
    expect(agent.outputSchema.safeParse({ ...mock, messages: [...mock.messages, mock.messages[0]] }).success).toBe(false);
    expect(agent.outputSchema.safeParse({ ...mock, messages: mock.messages.map((m) => ({ ...m, channel: "SMS" })) }).success).toBe(false);
  });

  it("el prompt sigue la etapa 6 con las dos variantes, la contra entrega, los marcadores y la honestidad", () => {
    for (const text of ["DIGITAL o SERVICE", "PHYSICAL", "cashOnDelivery", ACCESS_MARKER, TRACKING_MARKER, REFERRAL_MARKER, "leadTimeMinDays", "estimates", "urgencia", "cura", "ingresos", "No incluyas enlaces", "WHATSAPP"]) {
      expect(agent.systemPrompt, text).toContain(text);
    }
  });
});

describe("agente followup-sequence: simulado (CA-9)", () => {
  it.each([
    ["DIGITAL", false],
    ["SERVICE", false],
    ["PHYSICAL", false],
    ["PHYSICAL", true],
  ] as const)("%s (contra entrega: %s) pasa su propio check", (type, cod) => {
    const input = inputFor(type, { cod });
    const output = agent.mock(input);
    expect(output.messages).toHaveLength(5);
    expect(output.messages.every((m) => m.body.includes("(simulado)") && input.allowedChannels.includes(m.channel))).toBe(true);
    expect(agent.check!(output, input)).toEqual([]);
    expect(agent.check!(agent.normalize!(output, input), input)).toEqual([]);
    if (type === "PHYSICAL") {
      expect(output.messages.map((m) => m.purpose)).toEqual(["ORDER_CONFIRMATION", "SHIPPING", "DELIVERY", "REVIEW", "REFERRAL"]);
    } else {
      expect(output.messages.slice(0, 2).map((m) => m.purpose)).toEqual(["DELIVERY", "ACTIVATION"]);
      expect(output.messages[0]!.body).toContain(ACCESS_MARKER);
    }
    if (cod) expect(output.messages[0]).toMatchObject({ purpose: "ORDER_CONFIRMATION", channel: "WHATSAPP", subject: "" });
  });

  it("con plazos registrados, el simulado los cita tal cual y se aceptan", () => {
    const input = inputFor("PHYSICAL", { leadMin: 2, leadMax: 5 });
    const output = agent.mock(input);
    expect(output.messages[1]!.body).toContain("entre 2 y 5 días hábiles");
    expect(agent.check!(output, input)).toEqual([]);
  });
});

describe("agente followup-sequence: check rechaza (CA-10)", () => {
  const digital = inputFor("DIGITAL");
  const physical = inputFor("PHYSICAL");
  const cod = inputFor("PHYSICAL", { cod: true });

  it("4 o 6 mensajes", () => {
    expect(problems(change(digital, (ms) => ms.slice(0, 4)), digital)).toContain("exactamente 5 mensajes");
    expect(problems(change(digital, (ms) => [...ms, { ...ms[4]!, position: 6 }]), digital)).toContain("exactamente 5 mensajes");
  });

  it("un canal fuera de allowedChannels", () => {
    const onlyEmail = { ...digital, allowedChannels: ["EMAIL" as const], preferredChannel: "EMAIL" as const };
    const output = change(onlyEmail, (ms) => ms.map((m, i) => (i === 1 ? { ...m, channel: "WHATSAPP" as const, subject: "" } : m)));
    expect(problems(output, onlyEmail)).toContain("canal no permitido");
  });

  it("un email con asunto vacío", () => {
    expect(problems(change(digital, (ms) => ms.map((m, i) => (i === 0 ? { ...m, subject: "" } : m))), digital)).toContain("necesita un asunto");
  });

  it("un dayOffset decreciente", () => {
    expect(problems(change(digital, (ms) => ms.map((m, i) => (i === 3 ? { ...m, dayOffset: 2 } : m))), digital)).toContain("no pueden retroceder");
  });

  it("un orden físico distinto de confirmación, envío, entrega, reseña y recompra o referidos", () => {
    const swapped = change(physical, (ms) => [ms[1]!, ms[0]!, ...ms.slice(2)].map((m, i) => ({ ...m, position: i + 1, dayOffset: i === 0 ? 0 : m.dayOffset })));
    expect(problems(swapped, physical)).toContain("En un producto físico, los mensajes deben ser, en orden");
    const lastActivation = change(physical, (ms) => ms.map((m, i) => (i === 4 ? { ...m, purpose: "ACTIVATION" as const } : m)));
    expect(problems(lastActivation, physical)).toContain("En un producto físico");
  });

  it("una digital sin activación en los mensajes 1 y 2 o sin el marcador de acceso en el 1", () => {
    const noActivation = change(digital, (ms) => ms.map((m, i) => (i === 1 ? { ...m, purpose: "REVIEW" as const } : m)));
    expect(problems(noActivation, digital)).toContain("los mensajes 1 y 2 deben ser la entrega del acceso y la activación");
    expect(problems(change(digital, setBody(1, "Gracias por tu compra. Ya puedes entrar.")), digital)).toContain(`debe incluir el marcador ${ACCESS_MARKER}`);
  });

  it("con contra entrega, un mensaje 1 que no es la confirmación por WhatsApp", () => {
    const byEmail = change(cod, (ms) => ms.map((m, i) => (i === 0 ? { ...m, channel: "EMAIL" as const, subject: "Tu pedido" } : m)));
    expect(problems(byEmail, cod)).toContain("Con pago contra entrega, el mensaje 1 debe ser la confirmación del pedido por WhatsApp.");
    expect(problems(change(cod, setBody(1, "Hola, recibimos tu pedido.")), cod)).toContain("confirmen el pedido y la dirección");
  });

  it("el envío sin número de guía y una reseña redactada por la IA", () => {
    expect(problems(change(physical, setBody(2, "Tu pedido ya salió.")), physical)).toContain(TRACKING_MARKER);
    expect(problems(change(physical, setBody(4, "Ana dijo: «Me encantó». ¿Y a ti?")), physical)).toContain("no puede citar ni redactar una reseña");
  });
});

describe("agente followup-sequence: nada inventado (CA-11, CA-12)", () => {
  const digital = inputFor("DIGITAL");
  const physical = inputFor("PHYSICAL");

  it.each([
    ["una URL", "Entra en https://mitienda.com/acceso", "enlaces"],
    ["un dominio", "Entra en mitienda.co para ver tu pedido", "enlaces"],
    ["un testimonio", "Lee el testimonio de nuestros alumnos", "testimonio"],
    ["clientes satisfechos", "Tenemos miles de clientes satisfechos", "testimonio"],
    ["un descuento sin respaldo", "Te damos un descuento en tu próxima compra", "descuento"],
    ["una promesa de salud", "Este café cura el insomnio", "curar o tratar"],
    ["una promesa de ingresos", "Gana $500 al mes con lo que aprendes", "ingresos"],
    ["urgencia «solo hoy»", "Solo hoy puedes recomendarlo", "solo hoy"],
    ["urgencia «últimas unidades»", "Quedan últimas unidades", "últimas unidades"],
    ["un cupón", "Usa el cupón AMIGO para tu próxima compra", "cupones"],
    ["un corchete con cifras", "Tu pedido llega en [3 días]", "corchetes"],
  ])("rechaza %s", (_name, text, expected) => {
    expect(problems(change(digital, setBody(4, `${text}.`)), digital)).toContain(expected);
  });

  it("rechaza un plazo en días que el producto no registra y acepta los registrados o declarados", () => {
    const invented = change(physical, setBody(2, `Tu guía es ${TRACKING_MARKER}. Llega en 3 días.`));
    expect(problems(invented, physical)).toContain("plazos en días");
    // Escrito por la persona en la ficha del producto: no es inventado.
    expect(problems(invented, { ...physical, product: { ...physical.product, benefits: ["Entregamos en 3 días hábiles."] } })).not.toContain("plazos en días");
    const registered = inputFor("PHYSICAL", { leadMin: 3, leadMax: 6 });
    expect(agent.check!(change(registered, setBody(2, `Tu guía es ${TRACKING_MARKER}. Llega en 3 a 6 días.`)), registered)).toEqual([]);
    const declared = change(physical, setBody(2, `Tu guía es ${TRACKING_MARKER}. Llega en 3 a 7 días hábiles.`), [{ position: 2, value: "3 a 7 días hábiles", reason: "Plazo habitual de envío nacional." }]);
    expect(agent.check!(declared, physical)).toEqual([]);
    // El momento de envío («día 2») no cuenta como plazo.
    expect(agent.check!(change(physical, (ms) => ms.map((m, i) => (i === 1 ? { ...m, timing: "día 2", dayOffset: 2 } : m))), physical)).toEqual([]);
  });

  it("una garantía registrada en la oferta sí se puede mencionar", () => {
    const withGuarantee = inputFor("DIGITAL", { offer: { guarantee: "30 días de devolución" } });
    const text = "Recuerda que tienes la garantía registrada en tu compra.";
    expect(problems(change(digital, setBody(4, text)), digital)).toContain("garantía");
    expect(problems(change(withGuarantee, setBody(4, `${text} ${REFERRAL_MARKER}`)), withGuarantee)).not.toContain("garantía");
  });

  it("normalize vacía el asunto de WhatsApp, ordena y quita estimaciones no operativas", () => {
    const input = inputFor("PHYSICAL");
    const mock = agent.mock(input);
    const messy = {
      messages: [...mock.messages].reverse().map((m) => (m.channel === "WHATSAPP" ? { ...m, subject: "Asunto que sobra" } : m)),
      estimates: [{ position: 2, value: "3 a 7 días hábiles", reason: "Habitual" }, { position: 5, value: "10% de descuento", reason: "x" }],
    };
    const fixed = agent.normalize!(messy, input);
    expect(fixed.messages.map((m) => m.position)).toEqual([1, 2, 3, 4, 5]);
    expect(fixed.messages.filter((m) => m.channel === "WHATSAPP").every((m) => m.subject === "")).toBe(true);
    expect(fixed.estimates).toEqual([{ position: 2, value: "3 a 7 días hábiles", reason: "Habitual" }]);
  });
});

describe("pago contra entrega efectivo y canales (CA-13)", () => {
  it("solo cuenta en productos físicos con el campo marcado, sin analizar textos", () => {
    expect(cashOnDeliveryFor({ type: "PHYSICAL", cashOnDelivery: true })).toBe(true);
    expect(cashOnDeliveryFor({ type: "PHYSICAL", cashOnDelivery: false })).toBe(false);
    expect(cashOnDeliveryFor({ type: "DIGITAL", cashOnDelivery: true })).toBe(false);
    expect(cashOnDeliveryFor({ type: "SERVICE", cashOnDelivery: true })).toBe(false);
    // Unas condiciones que dicen «Pago contra entrega» no cambian nada: la entrada del agente lo recibe del servicio.
    const input = inputFor("PHYSICAL", { cod: false, offer: { terms: "Pago contra entrega en todo el país." } });
    expect(input.cashOnDelivery).toBe(false);
    expect(agent.mock(input).messages[0]!.body).not.toMatch(/Pagas al recibirlo/);
  });

  it("canales de S-7, con WhatsApp siempre presente si hay contra entrega", () => {
    expect(followupChannels({ type: "PHYSICAL", cashOnDelivery: false })).toEqual({ allowed: ["WHATSAPP", "EMAIL"], preferred: "WHATSAPP" });
    expect(followupChannels({ type: "PHYSICAL", cashOnDelivery: true })).toEqual({ allowed: ["WHATSAPP", "EMAIL"], preferred: "WHATSAPP" });
    expect(followupChannels({ type: "DIGITAL", cashOnDelivery: false })).toEqual({ allowed: ["EMAIL", "WHATSAPP"], preferred: "EMAIL" });
    expect(followupChannels({ type: "SERVICE", cashOnDelivery: false })).toEqual({ allowed: ["EMAIL", "WHATSAPP"], preferred: "EMAIL" });
    expect(() => agent.inputSchema.parse({ ...inputFor("PHYSICAL", { cod: true }), allowedChannels: ["EMAIL"], preferredChannel: "EMAIL" })).toThrow();
  });

  it("«Copiar» copia asunto y cuerpo en email y solo el cuerpo en WhatsApp", () => {
    expect(messageCopyText({ channel: "EMAIL", subject: "Hola", body: "Cuerpo" })).toBe("Hola\n\nCuerpo");
    expect(messageCopyText({ channel: "WHATSAPP", subject: "", body: "Cuerpo" })).toBe("Cuerpo");
  });
});

async function physicalProduct(ctx: TenantContext, overrides: Record<string, string> = {}) {
  return createProduct(ctx, { name: "Organizador", type: "PHYSICAL", currency: "COP", price: "49900", unitCost: "12000", ...overrides });
}

async function storedSequence(ctx: TenantContext, productId: string, opts: { cod?: boolean } = {}) {
  const input = inputFor("PHYSICAL", { cod: opts.cod });
  const output = agent.mock(input);
  return db.$transaction((tx) => insertFlowSequence(ctx, tx, { productId, offerId: null, flowId: null, productType: "PHYSICAL", cashOnDelivery: input.cashOnDelivery }, { runId: "run-prueba", simulated: true, output }));
}

describe("servicio de secuencias (CA-14, CA-24, CA-25)", () => {
  it("guarda la secuencia en borrador con su origen y la audita en la misma transacción", async () => {
    const owner = await createTestTenant();
    const product = await physicalProduct(owner, { cashOnDelivery: "true" });
    const { id } = await storedSequence(owner, product.id, { cod: true });
    const row = await db.followUpSequence.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ organizationId: owner.organizationId, productId: product.id, flowId: null, status: "DRAFT", agentRunId: "run-prueba", simulated: true, cashOnDelivery: true, productType: "PHYSICAL", createdById: owner.userId });
    const log = await db.auditLog.findFirstOrThrow({ where: { organizationId: owner.organizationId, action: "followup_sequence.create", entityId: id } });
    expect(log).toMatchObject({ riskLevel: 1, correlationId: owner.correlationId });
    expect(log.metadata).toMatchObject({ productId: product.id, simulated: true, cashOnDelivery: true, channels: expect.arrayContaining(["WHATSAPP"]) });

    const view = await getSequence(owner, id);
    expect(view.messages).toHaveLength(5);
    const latest = await getLatestSequence(owner, product.id);
    expect(latest).toMatchObject({ product: { id: product.id }, sequence: { id }, preferredChannel: "WHATSAPP" });
    expect(await latestSequenceSummary(owner, product.id)).toMatchObject({ id });
  });

  it("si la transacción se revierte no queda la secuencia ni su auditoría", async () => {
    const owner = await createTestTenant();
    const product = await physicalProduct(owner);
    const output = agent.mock(inputFor("PHYSICAL"));
    await expect(db.$transaction(async (tx) => {
      await insertFlowSequence(owner, tx, { productId: product.id, offerId: null, flowId: null, productType: "PHYSICAL", cashOnDelivery: false }, { runId: "r", simulated: true, output });
      throw new Error("revertir");
    })).rejects.toThrow("revertir");
    expect(await db.followUpSequence.count({ where: { organizationId: owner.organizationId } })).toBe(0);
    expect(await db.auditLog.count({ where: { organizationId: owner.organizationId, action: "followup_sequence.create" } })).toBe(0);
  });

  it("valida los mensajes al escribir y tolera un JSON dañado al leer", async () => {
    const owner = await createTestTenant();
    const product = await physicalProduct(owner);
    const output = agent.mock(inputFor("PHYSICAL"));
    await expect(db.$transaction((tx) => insertFlowSequence(owner, tx, { productId: product.id, offerId: null, flowId: null, productType: "PHYSICAL", cashOnDelivery: false }, { runId: "r", simulated: true, output: { ...output, messages: output.messages.slice(0, 4) } }))).rejects.toThrow();
    const broken = await db.followUpSequence.create({ data: { organizationId: owner.organizationId, productId: product.id, productType: "PHYSICAL", messages: [{ position: 1 }] } });
    const view = await getSequence(owner, broken.id);
    expect(view.messages).toBeNull();
    expect(view.estimates).toEqual([]);
  });

  it("otra organización obtiene «no encontrado» al leer la secuencia, la del producto o el anuncio gancho", async () => {
    const owner = await createTestTenant();
    const other = await createTestTenant();
    const product = await physicalProduct(owner);
    const { id } = await storedSequence(owner, product.id);
    await expect(getSequence(other, id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getLatestSequence(other, product.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await latestSequenceSummary(other, product.id)).toBeNull();
    const campaign = await db.campaign.create({
      data: { organizationId: owner.organizationId, name: "C", objective: "o", audience: "a", channel: "META", currency: "COP", utmSource: "facebook", utmMedium: "paid_social", utmCampaign: "c", adKit: { version: 1 } },
    });
    expect((await getCampaign(owner, campaign.id)).adKitView).toEqual({ status: "invalid" });
    await expect(getCampaign(other, campaign.id)).rejects.toBeInstanceOf(NotFoundError);
    // La pantalla usa getLatestSequence con orNotFound: el producto de otra organización da 404.
    const page = readFileSync("src/app/(app)/productos/[id]/seguimiento/page.tsx", "utf8");
    expect(page).toContain("orNotFound(getLatestSequence(tenant, id))");
    expect(page).not.toMatch(/from "@\/server\/db"/);
  });

  it("un lector puede leer pero no guardar una secuencia (permisos con assertCan)", async () => {
    const owner = await createTestTenant();
    const product = await physicalProduct(owner);
    const { id } = await storedSequence(owner, product.id);
    const viewer = await addMember(owner, "VIEWER");
    expect((await getSequence(viewer, id)).id).toBe(id);
    await expect(storedSequence(viewer, product.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("no hay código de envío nuevo (CA-22)", () => {
    for (const file of ["src/server/modules/followup-sequences/service.ts", "src/server/modules/agents/definitions/followup-sequence.ts", "src/server/modules/campaigns/ad-kit.ts"]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/requestApproval|"followup\.send"|"ads\.spend"/);
    }
  });
});

describe("pago contra entrega en el producto (CA-30)", () => {
  it("se guarda solo en productos físicos, se audita y el duplicado lo conserva", async () => {
    const owner = await createTestTenant();
    const physical = await physicalProduct(owner, { cashOnDelivery: "true" });
    expect(physical.cashOnDelivery).toBe(true);
    const create = await db.auditLog.findFirstOrThrow({ where: { entityId: physical.id, action: "product.create" } });
    expect(create.metadata).toMatchObject({ cashOnDelivery: true });
    // Una casilla marcada (oculta) en un producto digital o de servicio se guarda en false.
    const digital = await createProduct(owner, { name: "Curso", type: "DIGITAL", currency: "COP", price: "100000", cashOnDelivery: "true" });
    expect(digital.cashOnDelivery).toBe(false);
    const service = await createProduct(owner, { name: "Asesoría", type: "SERVICE", currency: "COP", price: "100000", cashOnDelivery: ["false", "true"] });
    expect(service.cashOnDelivery).toBe(false);
    // Sin la casilla, false; al cambiar a digital se borra la marca.
    expect((await physicalProduct(owner, { name: "Sin marca" })).cashOnDelivery).toBe(false);
    await updateProduct(owner, physical.id, { name: "Organizador", type: "DIGITAL", currency: "COP", price: "49900", cashOnDelivery: "true" });
    expect((await getProduct(owner, physical.id)).cashOnDelivery).toBe(false);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: physical.id, action: "product.update" } });
    expect(log.metadata).toMatchObject({ before: { cashOnDelivery: true }, after: { cashOnDelivery: false } });

    const marked = await physicalProduct(owner, { name: "Marcado", cashOnDelivery: "true" });
    const copy = await duplicateProduct(owner, marked.id);
    expect((await db.product.findUniqueOrThrow({ where: { id: copy.id } })).cashOnDelivery).toBe(true);
  });

  it("la casilla del formulario solo se ve en productos físicos", () => {
    const source = readFileSync("src/app/(app)/productos/product-form-view.tsx", "utf8");
    expect(source).toContain('<div className={type === "PHYSICAL" ? undefined : "hidden"}>');
    expect(source).toContain('name="cashOnDelivery"');
    expect(source).toContain('label="Pago contra entrega"');
    expect(source).toContain("Marca esta casilla si cobras al entregar. La secuencia de seguimiento empezará con una confirmación del pedido por WhatsApp.");
  });

  it("importar un candidato de Descubrir (simulado, Colombia) crea el producto con contra entrega", async () => {
    const owner = await createTestTenant();
    await syncCatalog(owner, { source: "simulado" }, { signal: new AbortController().signal, now: new Date() });
    const candidate = await db.catalogCandidate.findFirstOrThrow({ where: { organizationId: owner.organizationId, externalId: "sim-001" } });
    const { productId } = await importCandidate(owner, candidate.id, {});
    expect(await db.product.findUniqueOrThrow({ where: { id: productId } })).toMatchObject({ type: "PHYSICAL", currency: "COP", cashOnDelivery: true });
  });
});
