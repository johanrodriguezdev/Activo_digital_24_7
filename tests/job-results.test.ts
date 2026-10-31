import { describe, expect, it } from "vitest";
import { describeJobResult } from "@/server/modules/jobs/results";

describe("resultados legibles de tareas", () => {
  it("redacción de embudo con notas estructuradas", () => {
    const described = describeJobResult("funnel.copywrite", {
      pages: 3, done: 2, skipped: 1, failed: 0, simulated: 2,
      notes: [{ pageId: "p1", title: "Venta", reason: "Falta una oferta aprobada.", code: "missing_approved_offer" }],
    });
    expect(described).toEqual({
      counts: [{ label: "Redactadas", value: 2 }, { label: "Omitidas", value: 1 }, { label: "Fallidas", value: 0 }, { label: "Con IA simulada", value: 2 }],
      lines: [{ text: "Venta: Falta una oferta aprobada.", tone: "yellow", code: "missing_approved_offer", pageId: "p1" }],
      simulated: 2,
    });
  });

  it("acepta las notas antiguas como texto y no inventa recuentos ausentes (CA-25)", () => {
    const described = describeJobResult("funnel.copywrite", { done: 1, notes: ["Venta: la página de venta necesita una oferta aprobada.", 42, null] });
    expect(described?.counts).toEqual([{ label: "Redactadas", value: 1 }]);
    expect(described?.lines).toEqual([{ text: "Venta: la página de venta necesita una oferta aprobada.", tone: "gray" }]);
    expect(described?.simulated).toBeNull();
  });

  it("flujo de página de venta, con enlace y simulación", () => {
    const described = describeJobResult("sales-page.flow", {
      flowId: "f1", productId: "p1", status: "FAILED",
      steps: [{ key: "offer", status: "SKIPPED", simulated: false }, { key: "design", status: "FAILED", simulated: true }],
      notes: ["El agente no pudo completar el paso."],
    });
    expect(described).toMatchObject({
      counts: [{ label: "Pasos terminados", value: 1 }],
      lines: [{ text: "El agente no pudo completar el paso.", tone: "red" }],
      flow: { flowId: "f1", productId: "p1", status: "FAILED", statusLabel: "Fallido", simulated: true },
    });
    // Sin productId (formato anterior): no hay enlace, pero se describe igual.
    expect(describeJobResult("sales-page.flow", { flowId: "f1", status: "SUCCEEDED" })?.flow?.productId).toBeNull();
  });

  it("devuelve null para otros tipos o resultados ilegibles", () => {
    expect(describeJobResult("crm.suggest-followups", { tasks: 1 })).toBeNull();
    expect(describeJobResult("funnel.copywrite", null)).toBeNull();
    expect(describeJobResult("sales-page.flow", { status: "SUCCEEDED" })).toBeNull();
  });
});
