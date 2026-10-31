import { describe, expect, it } from "vitest";
import { initials } from "@/lib/initials";

describe("initials", () => {
  it("usa la primera y la última palabra", () => {
    expect(initials("Ana María Pérez")).toBe("AP");
  });
  it("con una sola palabra toma dos letras", () => {
    expect(initials("Café")).toBe("CA");
  });
  it("ignora paréntesis y otros signos", () => {
    expect(initials("Café en Casa (demo)")).toBe("CD");
    expect(initials("Tienda - Norte")).toBe("TN");
  });
  it("devuelve «?» si no hay texto", () => {
    expect(initials("  ")).toBe("?");
  });
});
