import type { StepKey } from "./types";

/** Flujo «Lanzar un producto». Los pasos cuyas dependencias terminan a la vez se ejecutan en paralelo. */
export const LAUNCH_WORKFLOW = "launch-product";
export const LAUNCH_VERSION = 2;
/** Conversación que todavía no se ha convertido en un lanzamiento. */
export const CHAT_WORKFLOW = "chat";

export const LAUNCH_STEPS: readonly { key: StepKey; dependsOn: readonly StepKey[] }[] = [
  { key: "research", dependsOn: [] },
  { key: "copy", dependsOn: ["research"] },
  { key: "build", dependsOn: ["research"] },
  { key: "quality", dependsOn: ["build"] },
  { key: "media", dependsOn: ["copy", "build"] },
  { key: "tech", dependsOn: ["quality"] },
  { key: "review", dependsOn: ["media", "tech"] },
];

/** Qué se rehace con cada tipo de ajuste. */
export const ADJUSTMENT_TARGETS = { PAGES: ["build"], VIDEO: ["copy"], ALL: ["copy", "build"] } as const satisfies Record<string, readonly StepKey[]>;
export type AdjustmentTarget = keyof typeof ADJUSTMENT_TARGETS;

/** Los pasos indicados y todos los que dependen de ellos, en el orden de la definición. */
export function withDependents(keys: readonly StepKey[]): StepKey[] {
  const affected = new Set<StepKey>(keys);
  for (const step of LAUNCH_STEPS) if (step.dependsOn.some((d) => affected.has(d))) affected.add(step.key);
  return LAUNCH_STEPS.filter((s) => affected.has(s.key)).map((s) => s.key);
}

export interface StepRow { key: string; revision: number; dependsOn: string[]; status: string }

/** Última revisión de cada paso. */
export function latestSteps<T extends StepRow>(steps: readonly T[]): Map<string, T> {
  const latest = new Map<string, T>();
  for (const step of steps) if ((latest.get(step.key)?.revision ?? 0) < step.revision) latest.set(step.key, step);
  return latest;
}

/** Pasos pendientes con todas sus dependencias terminadas: se pueden ejecutar ya, y a la vez. */
export function readySteps<T extends StepRow>(steps: readonly T[]): T[] {
  const latest = latestSteps(steps);
  return [...latest.values()].filter((s) => s.status === "PENDING" && s.dependsOn.every((key) => {
    const dependency = latest.get(key);
    return dependency?.status === "COMPLETED" || dependency?.status === "SKIPPED";
  }));
}
