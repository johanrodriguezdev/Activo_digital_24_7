import "server-only";
import { buildAgent } from "./agents/build";
import { copyAgent } from "./agents/copy";
import { mediaAgent } from "./agents/media";
import { qualityAgent } from "./agents/quality";
import { researchAgent } from "./agents/research";
import { techAgent } from "./agents/tech";
import type { StepAgent, StepKey } from "./types";

/** Agentes de paso, uno por archivo. */
export const STEP_AGENTS: Record<Exclude<StepKey, "review">, StepAgent> = { research: researchAgent, copy: copyAgent, build: buildAgent, quality: qualityAgent, media: mediaAgent, tech: techAgent };

export const REVIEW_STEP = { name: "Tu aprobación", task: "Revisas el resultado y decides si se publica" };

export function stepInfo(key: string): { name: string; task: string } {
  return key === "review" ? REVIEW_STEP : STEP_AGENTS[key as keyof typeof STEP_AGENTS] ?? { name: key, task: "" };
}
