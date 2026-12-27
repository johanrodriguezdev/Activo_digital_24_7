import type { z } from "zod";
import type { RunnerDeps } from "@/server/modules/agents/runner";
import type { TenantContext } from "@/server/permissions";

/** Pasos del lanzamiento. `review` es siempre de una persona. */
export type StepKey = "research" | "copy" | "build" | "quality" | "media" | "tech" | "review";

/** Datos fijados por la persona al pulsar «Empezar». */
export interface LaunchInput {
  productId: string;
  productName: string;
  flowId: string;
}

export interface StepSource {
  input: LaunchInput;
  /** Salidas ya validadas de los pasos terminados. */
  outputs: Partial<Record<StepKey, unknown>>;
  /** Ajustes que pidió la persona, si esta es una revisión. */
  feedback: string | null;
  /** Salida de la revisión anterior de este mismo paso. */
  previous: unknown;
}

export interface StepRunContext {
  ctx: TenantContext;
  workflowId: string;
  stepId: string;
  signal: AbortSignal;
  /** Escribe una línea en el registro en vivo. */
  say: (message: string) => Promise<void>;
  deps?: RunnerDeps;
}

export type StepResult<O> =
  | { status: "COMPLETED"; output: O; simulated: boolean; summary: string }
  /** Depende de otra tarea o de una persona: el motor lo reanuda cuando termine. */
  | { status: "WAITING"; summary: string };

/** Contrato común de los agentes de paso: entrada y salida se validan con Zod en el motor. */
export interface StepAgent<I = unknown, O = unknown> {
  key: Exclude<StepKey, "review">;
  name: string;
  task: string;
  inputSchema: z.ZodType<I>;
  outputSchema: z.ZodType<O>;
  buildInput(source: StepSource): unknown;
  run(run: StepRunContext, input: I): Promise<StepResult<O>>;
}

export function defineStepAgent<I, O>(agent: StepAgent<I, O>): StepAgent {
  return agent as unknown as StepAgent;
}
