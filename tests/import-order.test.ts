import { expect, it, vi } from "vitest";

// Los módulos que encolan tareas y el catálogo se importan entre sí: cada uno debe poder cargarse primero.
it.each([
  ["medios", () => import("@/server/modules/media/service")],
  ["motor", () => import("@/server/modules/workflows/engine")],
  ["Centro de mando", () => import("@/server/modules/command-center/service")],
  ["catálogo de tareas", () => import("@/server/modules/jobs/registry")],
])("se puede cargar primero: %s", async (_name, load) => {
  vi.resetModules();
  await expect(load()).resolves.toBeDefined();
});
