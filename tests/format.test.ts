import { describe, expect, it } from "vitest";
import { formatMoney } from "@/lib/format";

describe("formatMoney", () => {
  it("un importe desconocido (null o ausente) se muestra «desconocido», nunca «$ 0»", () => {
    expect(formatMoney(null)).toBe("desconocido");
    expect(formatMoney(undefined)).toBe("desconocido");
    expect(formatMoney("0")).not.toBe("desconocido");
    expect(formatMoney("49900")).toContain("49.900");
  });
});
