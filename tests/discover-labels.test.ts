import { describe, expect, it } from "vitest";
import { importCardDescription, marginUnknownReason } from "@/app/(app)/productos/descubrir/labels";

// Textos de Descubrir que dependen de los datos (D-2 y D-3 de QA).

describe("motivo del margen desconocido (D-2)", () => {
  it("nombra el dato que falta: precio, costo o supuestos, sin culpar a otro", () => {
    expect(marginUnknownReason(["precio sugerido"])).toBe("Falta el precio sugerido");
    expect(marginUnknownReason(["costo del proveedor"])).toBe("Falta el costo del proveedor");
    expect(marginUnknownReason(["precio sugerido", "costo del proveedor"])).toBe("Faltan el precio sugerido y el costo del proveedor");
    expect(marginUnknownReason(["envío"])).toBe("Falta el supuesto de envío");
    expect(marginUnknownReason(["envío", "tasa de devolución", "costo por devolución"])).toBe("Faltan los supuestos de envío, tasa de devolución y costo por devolución");
    expect(marginUnknownReason(["precio sugerido", "costo por devolución"])).toBe("Faltan el precio sugerido y el supuesto de costo por devolución");
  });

  it("si falta el precio no menciona los supuestos, y al revés", () => {
    expect(marginUnknownReason(["precio sugerido"])).not.toMatch(/supuesto|envío|devolución/);
    expect(marginUnknownReason(["tasa de devolución"])).not.toMatch(/precio|costo del proveedor/);
  });

  it("sin datos conocidos que falten, un motivo neutro", () => {
    expect(marginUnknownReason([])).toBe("No se pudo calcular el margen");
  });
});

describe("tarjeta de importación según el origen (D-3)", () => {
  it("un candidato simulado no dice que Dropi será el proveedor", () => {
    expect(importCardDescription("simulado")).not.toContain("Dropi");
    expect(importCardDescription("simulado")).toContain("Catálogo simulado");
    expect(importCardDescription("dropi")).toContain("Dropi como proveedor");
  });
});
