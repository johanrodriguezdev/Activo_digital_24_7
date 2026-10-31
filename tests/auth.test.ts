import { describe, expect, it } from "vitest";
import { auth } from "@/server/auth";
import { db } from "@/server/db";

describe("autenticación", () => {
  const email = `auth-${Date.now()}@test.local`;
  const password = "contraseña-segura-123";

  it("registra un usuario, guarda la contraseña con hash y crea su organización como OWNER", async () => {
    const result = await auth.api.signUpEmail({ body: { email, password, name: "Ana Prueba" } });
    expect(result.user.email).toBe(email);

    const account = await db.account.findFirst({ where: { userId: result.user.id, providerId: "credential" } });
    expect(account?.password).toBeTruthy();
    expect(account?.password).not.toContain(password);

    const memberships = await db.membership.findMany({ where: { userId: result.user.id } });
    expect(memberships).toHaveLength(1);
    expect(memberships[0].role).toBe("OWNER");
  });

  it("inicia sesión con la contraseña correcta", async () => {
    const result = await auth.api.signInEmail({ body: { email, password } });
    expect(result.user.email).toBe(email);
    expect(result.token).toBeTruthy();
  });

  it("rechaza una contraseña incorrecta", async () => {
    await expect(auth.api.signInEmail({ body: { email, password: "otra-contraseña-mala" } })).rejects.toThrow();
  });

  it("rechaza contraseñas de menos de 10 caracteres", async () => {
    await expect(
      auth.api.signUpEmail({ body: { email: `corta-${Date.now()}@test.local`, password: "corta", name: "Corta" } }),
    ).rejects.toThrow();
  });

  it("no permite registrar dos veces el mismo email", async () => {
    await expect(auth.api.signUpEmail({ body: { email, password, name: "Duplicado" } })).rejects.toThrow();
  });
});
