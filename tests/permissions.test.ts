import { describe, expect, it } from "vitest";
import { assertAgentMayPerform, assertCan, can, type TenantContext } from "@/server/permissions";

const base: TenantContext = { organizationId: "org", userId: "u", role: "OWNER", actorType: "USER", correlationId: "c" };

describe("matriz de permisos", () => {
  it("VIEWER solo puede leer", () => {
    const ctx = { ...base, role: "VIEWER" as const };
    expect(can(ctx, "data:read")).toBe(true);
    expect(can(ctx, "data:write")).toBe(false);
    expect(can(ctx, "ai:run")).toBe(false);
    expect(() => assertCan(ctx, "data:write")).toThrow(/permiso/);
  });

  it("MEMBER no decide aprobaciones ni cambia configuración", () => {
    const ctx = { ...base, role: "MEMBER" as const };
    expect(can(ctx, "data:write")).toBe(true);
    expect(can(ctx, "approvals:decide")).toBe(false);
    expect(can(ctx, "settings:manage")).toBe(false);
  });

  it("ADMIN decide aprobaciones pero no gestiona miembros", () => {
    const ctx = { ...base, role: "ADMIN" as const };
    expect(can(ctx, "approvals:decide")).toBe(true);
    expect(can(ctx, "members:manage")).toBe(false);
  });

  it("un agente nunca decide aprobaciones aunque actúe en nombre de un OWNER", () => {
    const ctx = { ...base, actorType: "AGENT" as const };
    expect(can(ctx, "approvals:decide")).toBe(false);
    expect(can(ctx, "settings:manage")).toBe(false);
    expect(can(ctx, "data:read")).toBe(true);
  });

  it("un agente solo ejecuta acciones de nivel 1", () => {
    const agent = { ...base, actorType: "AGENT" as const };
    expect(() => assertAgentMayPerform(agent, "content.draft")).not.toThrow();
    expect(() => assertAgentMayPerform(agent, "content.publish")).toThrow(/nivel de riesgo 2/);
    expect(() => assertAgentMayPerform(agent, "ads.spend")).toThrow(/nivel de riesgo 3/);
    expect(() => assertAgentMayPerform(base, "ads.spend")).not.toThrow();
  });
});
