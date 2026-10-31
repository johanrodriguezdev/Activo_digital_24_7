"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { PolicyError } from "@/server/errors";
import { requireTenant } from "@/server/tenancy";
import {
  addCompetitor,
  addExperiment,
  addFinding,
  addSource,
  analyzeSourcesWithAgent,
  createResearch,
  deleteCompetitor,
  deleteFinding,
  deleteSource,
  recordExperimentResult,
  suggestExperimentsWithAgent,
  updateResearch,
} from "@/server/modules/research/service";

export async function createResearchAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let createdId: string | undefined;
  const state = await runAction(formData, async () => {
    createdId = (await createResearch(tenant, formToObject(formData))).id;
  });
  if (state?.ok && createdId) redirect(`/investigaciones/${createdId}`);
  return state;
}

export async function updateResearchAction(researchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateResearch(tenant, researchId, formToObject(formData));
    revalidatePath(`/investigaciones/${researchId}`);
    return "Investigación actualizada.";
  });
}

export async function addSourceAction(researchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await addSource(tenant, { ...formToObject(formData), researchId });
    revalidatePath(`/investigaciones/${researchId}`);
    return "Fuente registrada.";
  });
}

export async function deleteSourceAction(sourceId: string, researchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await deleteSource(tenant, sourceId);
    revalidatePath(`/investigaciones/${researchId}`);
    return "Fuente eliminada.";
  });
}

export async function addFindingAction(researchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await addFinding(tenant, { ...formToObject(formData), researchId });
    revalidatePath(`/investigaciones/${researchId}`);
    return "Hallazgo registrado.";
  });
}

export async function deleteFindingAction(findingId: string, researchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await deleteFinding(tenant, findingId);
    revalidatePath(`/investigaciones/${researchId}`);
    return "Hallazgo eliminado.";
  });
}

export async function addCompetitorAction(researchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await addCompetitor(tenant, { ...formToObject(formData), researchId });
    revalidatePath(`/investigaciones/${researchId}`);
    return "Competidor registrado.";
  });
}

export async function deleteCompetitorAction(competitorId: string, researchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await deleteCompetitor(tenant, competitorId);
    revalidatePath(`/investigaciones/${researchId}`);
    return "Competidor eliminado.";
  });
}

export async function addExperimentAction(researchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await addExperiment(tenant, { ...formToObject(formData), researchId });
    revalidatePath(`/investigaciones/${researchId}`);
    return "Experimento planificado.";
  });
}

export async function recordExperimentResultAction(experimentId: string, researchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await recordExperimentResult(tenant, experimentId, formToObject(formData));
    revalidatePath(`/investigaciones/${researchId}`);
    return "Resultado guardado.";
  });
}

function agentMessage(result: { status: string; simulated: boolean; error: string | null; saved: number }, what: string) {
  if (result.status !== "SUCCEEDED") throw new PolicyError(result.error ?? "El agente no pudo completar el análisis. Consulta el detalle en Agentes.");
  return `${result.saved} ${what} guardados${result.simulated ? " (simulados: contenido de ejemplo, no un análisis real)" : ""}. Revísalos antes de usarlos.`;
}

export async function analyzeSourcesAction(researchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const result = await analyzeSourcesWithAgent(tenant, researchId);
    revalidatePath(`/investigaciones/${researchId}`);
    return agentMessage(result, "hallazgos");
  });
}

export async function suggestExperimentsAction(researchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const result = await suggestExperimentsWithAgent(tenant, researchId);
    revalidatePath(`/investigaciones/${researchId}`);
    return agentMessage(result, "experimentos");
  });
}
