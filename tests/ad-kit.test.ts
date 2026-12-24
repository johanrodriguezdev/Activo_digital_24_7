import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGENTS } from "@/server/modules/agents/registry";
import { daysMentioned, findUrgency, markerProblems, normalizeForCompare, stripMarkers, URL_LIKE } from "@/server/modules/agents/honesty";
import { adCopyText, adKitOutputSchema, adRatioFor, HOOK_ANGLE_LABEL, readAdKit, type AdKit } from "@/server/modules/campaigns/ad-kit";
import { agentWorstCaseMs } from "@/server/modules/sales-page-flow/budget";
import { IMAGE_PROMPT_CLOSING, imagePromptProblems, ratioPromptProblems, withImageClosing, withRatioClosing } from "@/server/modules/sales-pages/image-prompts";

// Anuncio gancho (fase 3 del embudo PAS): CA-1 a CA-4 y las funciones puras de la tarjeta (CA-7).

const assistant = AGENTS["campaign-assistant"];
const OFFER = { headline: "Café de especialidad en casa", price: "180000", currency: "COP" };
const baseInput = { campaign: { name: "Lanzamiento café", objective: "Ventas", channel: "META" }, offer: OFFER, kinds: ["AD"] };
const inputFor = (type: "DIGITAL" | "PHYSICAL" | "SERVICE", extra: Record<string, unknown> = {}) =>
  assistant.inputSchema.parse({ ...baseInput, adKit: true, product: { name: "Café", type }, accent: "#0F766E", ...extra });

type Output = ReturnType<typeof assistant.mock>;
const kitOf = (o: Output) => o.adKit!;
/** Salida del simulado con el anuncio cambiado (sin normalizar: `check` se llama directamente). */
function withKit(type: "DIGITAL" | "PHYSICAL", change: (kit: AdKit) => AdKit): { output: Output; input: ReturnType<typeof inputFor> } {
  const input = inputFor(type);
  const mock = assistant.mock(input);
  return { output: { ...mock, adKit: change(kitOf(mock)) }, input };
}
const problemsOf = (type: "DIGITAL" | "PHYSICAL", change: (kit: AdKit) => AdKit) => {
  const { output, input } = withKit(type, change);
  return assistant.check!(output, input).join(" ");
};

describe("campaign-assistant v3: esquema y prompt (CA-1, CA-2)", () => {
  it("el anuncio gancho exige exactamente 3 hooks con los ángulos del enum", () => {
    const kit = kitOf(assistant.mock(inputFor("DIGITAL")));
    expect(adKitOutputSchema.safeParse(kit).success).toBe(true);
    expect(adKitOutputSchema.safeParse({ ...kit, hooks: kit.hooks.slice(0, 2) }).success).toBe(false);
    expect(adKitOutputSchema.safeParse({ ...kit, hooks: [...kit.hooks, kit.hooks[0]] }).success).toBe(false);
    expect(adKitOutputSchema.safeParse({ ...kit, hooks: kit.hooks.map((h, i) => (i === 0 ? { ...h, angle: "FEAR" } : h)) }).success).toBe(false);
    for (const field of ["format", "primaryText", "headline", "callToAction"] as const) {
      const rest = { ...kit } as Record<string, unknown>;
      delete rest[field];
      expect(adKitOutputSchema.safeParse(rest).success, field).toBe(false);
    }
  });

  it("sin adKit, el simulado es el de siempre y normalize elimina un bloque espurio", () => {
    const input = assistant.inputSchema.parse(baseInput);
    expect(input.adKit).toBe(false);
    const mock = assistant.mock(input);
    expect(mock).not.toHaveProperty("adKit");
    expect(mock.variants).toHaveLength(2);
    expect(assistant.check!(mock, input)).toEqual([]);
    const spurious = { ...mock, adKit: kitOf(assistant.mock(inputFor("DIGITAL"))) };
    expect(assistant.normalize!(spurious, input)).not.toHaveProperty("adKit");
  });

  it("promptVersion > 2 y el prompt cubre ángulos, formato, guion, prompt sin texto, proporciones y honestidad", () => {
    expect(assistant.promptVersion).toBeGreaterThan(2);
    for (const text of ["PAIN", "CURIOSITY_MECHANISM", "RESULT_IDENTITY", "IMAGE", "CAROUSEL", "SHORT_VIDEO", "3 segundos", "en inglés", "no text, no letters", "4:5", "9:16", "testimonios", "cifras", "urgencia", "curar", "ingresos", "nunca el producto exacto"]) {
      expect(assistant.systemPrompt, text).toContain(text);
    }
  });

  it("el peor caso cabe en un paso del flujo (CA-21)", () => {
    expect(agentWorstCaseMs("campaign-assistant")).toBe(240_500);
    expect(agentWorstCaseMs("campaign-assistant")).toBeLessThanOrEqual(840_000);
  });
});

describe("campaign-assistant v3: simulado (CA-3)", () => {
  it.each([["DIGITAL", "IMAGE", "4:5"], ["SERVICE", "IMAGE", "4:5"], ["PHYSICAL", "SHORT_VIDEO", "9:16"]] as const)("%s → %s con --ar %s y pasa su check", (type, format, ratio) => {
    const input = inputFor(type);
    const output = assistant.mock(input);
    const kit = kitOf(output);
    expect(kit.format).toBe(format);
    expect(new Set(kit.hooks.map((h) => h.angle))).toEqual(new Set(["PAIN", "CURIOSITY_MECHANISM", "RESULT_IDENTITY"]));
    expect(new Set(kit.hooks.map((h) => normalizeForCompare(h.hook))).size).toBe(3);
    for (const h of kit.hooks) {
      expect(h.hook).toContain("(simulado)");
      expect(h.imagePrompt.endsWith(`${IMAGE_PROMPT_CLOSING} --ar ${ratio}`)).toBe(true);
      expect(h.imagePrompt).toContain("color accents of #0f766e");
      expect(h.imageRatio).toBe(ratio);
      expect(Boolean(h.videoOpening)).toBe(format === "SHORT_VIDEO");
    }
    expect(assistant.check!(output, input)).toEqual([]);
    expect(assistant.check!(assistant.normalize!(output, input), input)).toEqual([]);
  });
});

describe("campaign-assistant v3: check rechaza (CA-4)", () => {
  it("2 o 4 hooks", () => {
    expect(problemsOf("DIGITAL", (k) => ({ ...k, hooks: k.hooks.slice(0, 2) }))).toContain("exactamente 3 hooks");
    expect(problemsOf("DIGITAL", (k) => ({ ...k, hooks: [...k.hooks, { ...k.hooks[0]!, hook: "Otro gancho distinto" }] }))).toContain("exactamente 3 hooks");
  });

  it("un ángulo repetido", () => {
    expect(problemsOf("DIGITAL", (k) => ({ ...k, hooks: k.hooks.map((h, i) => (i === 2 ? { ...h, angle: "PAIN" as const } : h)) }))).toContain("ángulo distinto");
  });

  it("2 hooks con el mismo texto (sin espacios ni mayúsculas)", () => {
    expect(problemsOf("DIGITAL", (k) => ({ ...k, hooks: k.hooks.map((h, i) => (i === 1 ? { ...h, hook: `  ${k.hooks[0]!.hook.toUpperCase()} ` } : h)) }))).toContain("textos distintos");
  });

  it("un video sin guion de 3 segundos", () => {
    expect(problemsOf("PHYSICAL", (k) => ({ ...k, hooks: k.hooks.map((h, i) => (i === 0 ? { ...h, videoOpening: "" } : h)) }))).toContain("guion de los 3 primeros segundos");
  });

  it("un prompt sin el cierre sin texto", () => {
    expect(problemsOf("DIGITAL", (k) => ({ ...k, hooks: k.hooks.map((h, i) => (i === 0 ? { ...h, imagePrompt: "Woman at a desk, soft light --ar 4:5" } : h)) }))).toContain(`debe terminar en "${IMAGE_PROMPT_CLOSING} --ar 4:5"`);
  });

  it("--ar 4:5 en video y --ar 9:16 en imagen", () => {
    const swap = (from: string, to: string) => (k: AdKit) => ({ ...k, hooks: k.hooks.map((h) => ({ ...h, imagePrompt: h.imagePrompt.replace(`--ar ${from}`, `--ar ${to}`) })) });
    expect(problemsOf("PHYSICAL", swap("9:16", "4:5"))).toContain("debe usar la proporción --ar 9:16");
    expect(problemsOf("DIGITAL", swap("4:5", "9:16"))).toContain("debe usar la proporción --ar 4:5");
  });

  it("un prompt con URL o con comillas", () => {
    const prompt = (text: string) => (k: AdKit) => ({ ...k, hooks: k.hooks.map((h, i) => (i === 0 ? { ...h, imagePrompt: `${text}, ${IMAGE_PROMPT_CLOSING} --ar 4:5` } : h)) });
    expect(problemsOf("DIGITAL", prompt("Woman looking at https://example.com"))).toContain("no puede contener enlaces");
    expect(problemsOf("DIGITAL", prompt("Woman holding a sign that says \"Hola\""))).toContain("comillas");
  });

  it("una URL en los textos", () => {
    expect(problemsOf("DIGITAL", (k) => ({ ...k, primaryText: "Entra en tienda.com y descúbrelo" }))).toContain("enlaces");
  });

  it.each([
    ["testimonio", "Mira el testimonio de Ana", "testimonio"],
    ["descuento", "Ahora con descuento de lanzamiento", "descuento"],
    ["cura", "Este café cura el cansancio", "curar o tratar"],
    ["solo hoy", "Solo hoy: pruébalo", "solo hoy"],
  ])("un texto con «%s»", (_name, text, expected) => {
    expect(problemsOf("DIGITAL", (k) => ({ ...k, hooks: k.hooks.map((h, i) => (i === 0 ? { ...h, hook: text } : h)) }))).toContain(expected);
  });

  it("falta el anuncio cuando se pidió y normalize corrige proporción y guion fuera de video", () => {
    const input = inputFor("DIGITAL");
    const mock = assistant.mock(input);
    const { adKit: _omit, ...withoutKit } = mock;
    void _omit;
    expect(assistant.check!(withoutKit, input).join(" ")).toContain("Falta el anuncio gancho.");
    const wrong = { ...mock, adKit: { ...kitOf(mock), hooks: kitOf(mock).hooks.map((h) => ({ ...h, videoOpening: "Guion", imageRatio: "9:16" as const, imagePrompt: h.imagePrompt.replace("--ar 4:5", "--ar 9:16") })) } };
    expect(assistant.check!(wrong, input).join(" ")).toContain("Solo el video lleva guion");
    const fixed = assistant.normalize!(wrong, input);
    expect(fixed.adKit!.hooks.every((h) => h.videoOpening === "" && h.imageRatio === "4:5" && h.imagePrompt.endsWith("--ar 4:5"))).toBe(true);
    expect(assistant.check!(fixed, input)).toEqual([]);
  });
});

describe("anuncio gancho: funciones puras (CA-7)", () => {
  const kit = kitOf(assistant.mock(inputFor("PHYSICAL")));

  it("adRatioFor, readAdKit y adCopyText", () => {
    expect(adRatioFor("SHORT_VIDEO")).toBe("9:16");
    expect(adRatioFor("IMAGE")).toBe("4:5");
    expect(adRatioFor("CAROUSEL")).toBe("4:5");
    expect(readAdKit(null)).toEqual({ status: "none" });
    expect(readAdKit({ version: 1, hooks: [] })).toEqual({ status: "invalid" });
    const stored = { version: 1, agentRunId: "run-1", simulated: true, ...kit };
    expect(readAdKit(stored)).toEqual({ status: "ok", kit: stored });
    const hook = kit.hooks[1]!;
    expect(adCopyText(kit, hook)).toBe(`${hook.hook}\n\n${kit.primaryText}\n\n${kit.headline}\n\n${kit.callToAction}`);
    expect(HOOK_ANGLE_LABEL).toEqual({ PAIN: "Dolor", CURIOSITY_MECHANISM: "Curiosidad o mecanismo", RESULT_IDENTITY: "Resultado o identidad" });
  });

  it("la tarjeta copia exactamente el prompt, avisa de que no se publica y solo muestra el guion en video", () => {
    const source = readFileSync("src/app/(app)/campanas/[id]/ad-kit-card.tsx", "utf8");
    expect(source).toContain("prompt={h.imagePrompt || null}");
    expect(source).toContain('label="Copiar texto"');
    expect(source).toContain("Borrador: la aplicación no publica anuncios. Cópialo en tu plataforma de anuncios.");
    expect(source).toContain('if (read.status === "none") return null;');
    expect(source).toContain("{video ? (");
    expect(source).not.toContain('role="status"');
    const suggested = readFileSync("src/app/(app)/paginas/[id]/suggested-image.tsx", "utf8");
    expect(suggested).toContain('<CopyButton text={prompt} label="Copiar prompt"');
  });
});

describe("ayudas genéricas de prompts y honestidad", () => {
  it("withRatioClosing reescribe la proporción y withImageClosing no cambia su salida", () => {
    expect(withRatioClosing("Woman at a desk", "9:16")).toBe(`Woman at a desk, ${IMAGE_PROMPT_CLOSING} --ar 9:16`);
    expect(withRatioClosing(`Woman at a desk, ${IMAGE_PROMPT_CLOSING} --ar 4:5`, "9:16")).toBe(`Woman at a desk, ${IMAGE_PROMPT_CLOSING} --ar 9:16`);
    expect(withRatioClosing("Woman at a desk --ar 1:1", "4:5")).toBe(`Woman at a desk, ${IMAGE_PROMPT_CLOSING} --ar 4:5`);
    expect(withRatioClosing("", "4:5")).toBe("");
    // Las secciones conservan su comportamiento: un cierre válido con otra proporción se respeta.
    expect(withImageClosing("HERO", `Scene, ${IMAGE_PROMPT_CLOSING} --ar 4:5`)).toBe(`Scene, ${IMAGE_PROMPT_CLOSING} --ar 4:5`);
    expect(withImageClosing("BENEFITS", "Scene")).toBe(`Scene, ${IMAGE_PROMPT_CLOSING} --ar 4:5`);
    expect(ratioPromptProblems(`Scene, ${IMAGE_PROMPT_CLOSING} --ar 9:16`, "9:16", "x")).toEqual([]);
    expect(ratioPromptProblems("", "9:16", "x")).toEqual(["Falta el prompt de imagen de «x»."]);
    // El patrón amplio de enlaces solo se usa en lo nuevo: los prompts de las páginas no cambian.
    expect(imagePromptProblems("HERO", `Coffee from tienda.com, ${IMAGE_PROMPT_CLOSING} --ar 16:9`)).toEqual([]);
    expect(URL_LIKE.test("tienda.com")).toBe(true);
  });

  it("urgencia, marcadores y plazos", () => {
    expect(findUrgency(["Últimas unidades disponibles"]).join(" ")).toContain("últimas unidades");
    expect(findUrgency(["Te escribimos hoy"])).toEqual([]);
    expect(stripMarkers("Tu guía es [número de guía].")).not.toContain("[");
    expect(markerProblems(["Llega en [3 días]"], "x")).toHaveLength(1);
    expect(markerProblems(["Tu guía es [número de guía]"], "x")).toEqual([]);
    expect(daysMentioned("Llega en 3 días")).toEqual([3]);
    expect(daysMentioned("de 2 a 5 días hábiles")).toEqual([2, 5]);
    expect(daysMentioned("entre 5-8 días")).toEqual([5, 8]);
    expect(daysMentioned("en dos días")).toEqual([2]);
    expect(daysMentioned("el día 2 te escribimos")).toEqual([]);
  });
});
