import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, NotFoundError, PolicyError, ValidationError } from "@/server/errors";
import { integrationStatus } from "@/server/integrations/catalog";
import { listAuditLogs } from "@/server/modules/admin/audit-log";
import { deleteModelPricing, listModelPricing, saveModelPricing } from "@/server/modules/admin/pricing";
import {
  addMemberByEmail,
  changeMemberRole,
  getOrganization,
  removeMember,
  updateOrganizationSettings,
} from "@/server/modules/organizations/service";
import type { TenantContext } from "@/server/permissions";
import { addMember, createTestTenant } from "./helpers";

const settings = {
  name: "Tostadores del Sur",
  currency: "cop",
  timezone: "America/Bogota",
  aiMonthlyBudgetUsd: "10",
  aiMaxCostPerRunUsd: "0.05",
  aiRunsPerUserPerHour: "20",
  aiAlertThresholdPct: "80",
};

const pricing = { provider: "anthropic", model: "claude-test-model", inputPerMillionUsd: "1.5", outputPerMillionUsd: "7.25", verifiedAt: "2026-10-01", sourceUrl: "https://example.com/pricing" };

async function membershipOf(ctx: TenantContext, userId: string) {
  return db.membership.findFirstOrThrow({ where: { organizationId: ctx.organizationId, userId } });
}

describe("administración", () => {
  it("guarda la configuración y respeta el valor de la casilla de aprobación", async () => {
    const owner = await createTestTenant();
    await updateOrganizationSettings(owner, { ...settings, requireApprovalToPublish: "false" });
    let org = await getOrganization(owner);
    expect(org.requireApprovalToPublish).toBe(false);
    expect(org.currency).toBe("COP");
    await updateOrganizationSettings(owner, { ...settings, requireApprovalToPublish: "true" });
    org = await getOrganization(owner);
    expect(org.requireApprovalToPublish).toBe(true);

    await expect(updateOrganizationSettings(owner, { ...settings, timezone: "Marte/Olympus" })).rejects.toBeInstanceOf(ValidationError);
    const member = await addMember(owner, "MEMBER");
    await expect(updateOrganizationSettings(member, settings)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("gestiona miembros y nunca deja la organización sin propietario", async () => {
    const owner = await createTestTenant();
    const other = await createTestTenant();
    const otherUser = await db.user.findUniqueOrThrow({ where: { id: other.userId } });

    await expect(addMemberByEmail(owner, { email: "nadie@test.local", role: "MEMBER" })).rejects.toBeInstanceOf(ValidationError);
    const membership = await addMemberByEmail(owner, { email: otherUser.email.toUpperCase(), role: "MEMBER" });
    await expect(addMemberByEmail(owner, { email: otherUser.email, role: "ADMIN" })).rejects.toBeInstanceOf(ValidationError);

    // Un administrador no gestiona miembros; un agente tampoco.
    const admin = await addMember(owner, "ADMIN");
    await expect(changeMemberRole(admin, membership.id, "OWNER")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(changeMemberRole({ ...owner, actorType: "AGENT" }, membership.id, "ADMIN")).rejects.toBeInstanceOf(ForbiddenError);

    // Último propietario: no puede degradarse ni retirarse.
    const ownMembership = await membershipOf(owner, owner.userId);
    await expect(changeMemberRole(owner, ownMembership.id, "ADMIN")).rejects.toBeInstanceOf(PolicyError);
    await expect(removeMember(owner, ownMembership.id)).rejects.toBeInstanceOf(PolicyError);

    // Con otro propietario sí.
    await changeMemberRole(owner, membership.id, "OWNER");
    await changeMemberRole(owner, ownMembership.id, "ADMIN");
    expect((await membershipOf(owner, owner.userId)).role).toBe("ADMIN");

    // Aislamiento: no se tocan membresías de otra organización.
    const foreign = await membershipOf(other, other.userId);
    const newOwner = { ...owner, userId: other.userId, role: "OWNER" as const, correlationId: randomUUID() };
    await expect(removeMember(newOwner, foreign.id)).rejects.toBeInstanceOf(NotFoundError);
    await removeMember(newOwner, ownMembership.id);
    expect(await db.membership.count({ where: { organizationId: owner.organizationId } })).toBe(2);

    const logs = await db.auditLog.findMany({ where: { organizationId: owner.organizationId, action: { startsWith: "member." } } });
    expect(logs.map((l) => l.action).sort()).toEqual(["member.add", "member.remove", "member.role", "member.role"]);
  });

  it("valida las tarifas: proveedor de pago, importes, fecha no futura y fuente https", async () => {
    const owner = await createTestTenant();
    await expect(saveModelPricing(owner, { ...pricing, provider: "mock" })).rejects.toBeInstanceOf(ValidationError);
    await expect(saveModelPricing(owner, { ...pricing, provider: "ollama" })).rejects.toBeInstanceOf(ValidationError);
    await expect(saveModelPricing(owner, { ...pricing, model: "modelo con espacios" })).rejects.toBeInstanceOf(ValidationError);
    await expect(saveModelPricing(owner, { ...pricing, inputPerMillionUsd: "-1" })).rejects.toBeInstanceOf(ValidationError);
    await expect(saveModelPricing(owner, { ...pricing, inputPerMillionUsd: "1e3" })).rejects.toBeInstanceOf(ValidationError);
    await expect(saveModelPricing(owner, { ...pricing, verifiedAt: "" })).rejects.toBeInstanceOf(ValidationError);
    await expect(saveModelPricing(owner, { ...pricing, verifiedAt: "2099-01-01" })).rejects.toBeInstanceOf(ValidationError);
    await expect(saveModelPricing(owner, { ...pricing, sourceUrl: "http://example.com" })).rejects.toBeInstanceOf(ValidationError);
    await expect(saveModelPricing(owner, { ...pricing, sourceUrl: "javascript:alert(1)" })).rejects.toBeInstanceOf(ValidationError);

    const member = await addMember(owner, "MEMBER");
    await expect(saveModelPricing(member, pricing)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveModelPricing({ ...owner, actorType: "AGENT" }, pricing)).rejects.toBeInstanceOf(ForbiddenError);

    const created = await saveModelPricing(owner, { ...pricing, sourceUrl: "" });
    expect(created.sourceUrl).toBeNull();
    const updated = await saveModelPricing(owner, { ...pricing, outputPerMillionUsd: "8" });
    expect(updated.id).toBe(created.id);
    expect(updated.outputPerMillionUsd.toString()).toBe("8");

    const { rows } = await listModelPricing(owner, new Date("2027-06-01"));
    expect(rows).toHaveLength(1);
    expect(rows[0].needsReview).toBe(true);
    expect((await listModelPricing(owner, new Date("2026-10-15"))).rows[0].needsReview).toBe(false);

    const other = await createTestTenant();
    await expect(deleteModelPricing(other, created.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await listModelPricing(other)).rows).toHaveLength(0);
    await deleteModelPricing(owner, created.id);

    const actions = (await db.auditLog.findMany({ where: { organizationId: owner.organizationId, entityType: "ModelPricing" }, orderBy: { createdAt: "asc" } })).map((l) => l.action);
    expect(actions).toEqual(["pricing.create", "pricing.update", "pricing.delete"]);
  });

  it("lista la auditoría solo de la organización, con filtros y paginación", async () => {
    const owner = await createTestTenant();
    const other = await createTestTenant();
    await saveModelPricing(other, pricing);
    for (let i = 0; i < 3; i++) await updateOrganizationSettings(owner, { ...settings, name: `Negocio ${i}` });
    await saveModelPricing(owner, pricing);

    const all = await listAuditLogs(owner);
    expect(all.entries.every((e) => e.organizationId === owner.organizationId)).toBe(true);
    expect(all.entries).toHaveLength(4);
    expect(all.users.get(owner.userId)).toBeTruthy();

    expect((await listAuditLogs(owner, { action: "pricing." })).entries).toHaveLength(1);
    expect((await listAuditLogs(owner, { entityType: "Organization", minRisk: "2" })).entries).toHaveLength(3);
    expect((await listAuditLogs(owner, { actorType: "AGENT" })).entries).toHaveLength(0);
    expect((await listAuditLogs(owner, { actorType: "NOPE" })).entries).toHaveLength(4);

    // Un cursor de otra organización se ignora.
    const foreignLog = await db.auditLog.findFirstOrThrow({ where: { organizationId: other.organizationId } });
    const withForeignCursor = await listAuditLogs(owner, { before: foreignLog.id });
    expect(withForeignCursor.entries).toHaveLength(4);
    const afterFirst = await listAuditLogs(owner, { before: all.entries[0].id });
    expect(afterFirst.entries.map((e) => e.id)).toEqual(all.entries.slice(1).map((e) => e.id));

    const member = await addMember(owner, "MEMBER");
    await expect(listAuditLogs(member)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("informa de la presencia de claves sin revelar su valor", async () => {
    const owner = await createTestTenant();
    const secret = "sk-test-no-debe-aparecer";
    const status = await integrationStatus(owner, { AI_DEFAULT_PROVIDER: "openai", OPENAI_API_KEY: secret });
    expect(status.ai.find((a) => a.provider === "openai")?.present).toBe(true);
    expect(status.ai.find((a) => a.provider === "anthropic")?.present).toBe(false);
    expect(status.selection.provider).toBe("mock");
    expect(JSON.stringify(status)).not.toContain(secret);

    const member = await addMember(owner, "MEMBER");
    await expect(integrationStatus(member)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
