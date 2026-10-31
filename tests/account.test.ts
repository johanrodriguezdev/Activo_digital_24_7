import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { assertCanSwitchOrganization, getAccount, passwordSchema, updateProfile } from "@/server/modules/account/service";
import { greetingFor, workspaceOverview } from "@/server/modules/dashboard/service";
import { createTestTenant } from "./helpers";

describe("cuenta", () => {
  it("actualiza el nombre de la propia persona y lo audita", async () => {
    const ctx = await createTestTenant("VIEWER");
    await updateProfile(ctx, { name: "  Ana María Pérez  ", email: "otro@test.local" });
    const user = await db.user.findUniqueOrThrow({ where: { id: ctx.userId } });
    expect(user.name).toBe("Ana María Pérez");
    // El email no se cambia desde el perfil.
    expect(user.email).not.toBe("otro@test.local");
    const log = await db.auditLog.findFirst({ where: { organizationId: ctx.organizationId, action: "account.updateProfile" } });
    expect(log?.actorUserId).toBe(ctx.userId);
  });

  it("rechaza nombres vacíos y a los agentes", async () => {
    const ctx = await createTestTenant();
    await expect(updateProfile(ctx, { name: " " })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateProfile({ ...ctx, actorType: "AGENT" }, { name: "Agente" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("valida la contraseña nueva: longitud, confirmación y distinta de la actual", () => {
    const ok = passwordSchema.safeParse({ currentPassword: "Antigua-123456", newPassword: "Nueva-1234567", confirmPassword: "Nueva-1234567" });
    expect(ok.success).toBe(true);
    const short = passwordSchema.safeParse({ currentPassword: "x", newPassword: "corta", confirmPassword: "corta" });
    expect(short.success).toBe(false);
    const mismatch = passwordSchema.safeParse({ currentPassword: "x", newPassword: "Nueva-1234567", confirmPassword: "Otra-12345678" });
    expect(mismatch.error?.issues.map((i) => i.path.join("."))).toContain("confirmPassword");
    const same = passwordSchema.safeParse({ currentPassword: "Igual-1234567", newPassword: "Igual-1234567", confirmPassword: "Igual-1234567" });
    expect(same.error?.issues.map((i) => i.path.join("."))).toContain("newPassword");
  });

  it("solo permite cambiar a organizaciones de las que se es miembro", async () => {
    const ctx = await createTestTenant();
    const other = await createTestTenant();
    await assertCanSwitchOrganization(ctx, ctx.organizationId);
    await expect(assertCanSwitchOrganization(ctx, other.organizationId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(assertCanSwitchOrganization(ctx, randomUUID())).rejects.toBeInstanceOf(ForbiddenError);
    const account = await getAccount(ctx);
    expect(account.memberships.map((m) => m.organizationId)).toEqual([ctx.organizationId]);
  });
});

describe("cabecera del panel", () => {
  it("saluda según la hora", () => {
    expect(greetingFor(5)).toBe("Buenos días");
    expect(greetingFor(11)).toBe("Buenos días");
    expect(greetingFor(12)).toBe("Buenas tardes");
    expect(greetingFor(18)).toBe("Buenas tardes");
    expect(greetingFor(19)).toBe("Buenas noches");
    expect(greetingFor(2)).toBe("Buenas noches");
  });

  it("usa la zona horaria de la organización y el primer nombre", async () => {
    const ctx = await createTestTenant();
    await db.organization.update({ where: { id: ctx.organizationId }, data: { timezone: "America/Bogota" } });
    await db.user.update({ where: { id: ctx.userId }, data: { name: "Laura Gómez" } });
    // 13:00 UTC = 08:00 en Bogotá.
    const overview = await workspaceOverview(ctx, new Date("2026-10-20T13:00:00Z"));
    expect(overview.greeting).toBe("Buenos días");
    expect(overview.firstName).toBe("Laura");
    expect(overview.dateLabel).toMatch(/^Martes, 20 de octubre$/);
    expect(overview.settings.members).toBe(1);
    expect(overview.settings.hasPrivacyPolicy).toBe(false);
  });
});
