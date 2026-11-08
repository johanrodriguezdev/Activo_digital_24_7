import { describe, expect, it } from "vitest";
import { isDatabaseUnavailable } from "@/server/errors";
import { safeNext } from "@/app/(auth)/safe-next";

describe("isDatabaseUnavailable", () => {
  it("detecta la conexión rechazada en el error o en sus causas", () => {
    const refused = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5433"), { code: "ECONNREFUSED" });
    expect(isDatabaseUnavailable(refused)).toBe(true);
    expect(isDatabaseUnavailable(new Error("fallo de Prisma", { cause: refused }))).toBe(true);
    expect(isDatabaseUnavailable(new AggregateError([refused], "varios"))).toBe(true);
    expect(isDatabaseUnavailable(Object.assign(new Error("x"), { code: "P1001" }))).toBe(true);
  });

  it("no confunde otros errores con una base de datos caída", () => {
    expect(isDatabaseUnavailable(new Error("Email o contraseña incorrectos"))).toBe(false);
    expect(isDatabaseUnavailable(Object.assign(new Error("único"), { code: "P2002" }))).toBe(false);
    expect(isDatabaseUnavailable(null)).toBe(false);
    expect(isDatabaseUnavailable("ECONNREFUSED")).toBe(false);
  });

  it("no entra en bucle con causas circulares", () => {
    const a: Error & { cause?: unknown } = new Error("a");
    a.cause = a;
    expect(isDatabaseUnavailable(a)).toBe(false);
  });
});

describe("safeNext", () => {
  it("solo permite rutas internas", () => {
    expect(safeNext("/productos?q=1")).toBe("/productos?q=1");
    expect(safeNext("//example.com")).toBe("/dashboard");
    expect(safeNext("/\\example.com")).toBe("/dashboard");
    expect(safeNext("https://example.com")).toBe("/dashboard");
    expect(safeNext(undefined)).toBe("/dashboard");
    expect(safeNext(["/a"])).toBe("/dashboard");
  });
});
