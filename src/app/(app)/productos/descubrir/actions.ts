"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { bulkInput, formToObject, runAction, type ActionState } from "@/server/actions";
import { requireTenant } from "@/server/tenancy";
import { connectDropi, disconnectDropi, testDropiConnection } from "@/server/modules/catalog/connection";
import { discardCandidate, importCandidate } from "@/server/modules/catalog/service";
import { updateScoutSettings } from "@/server/modules/catalog/settings";
import { enqueueJob } from "@/server/modules/jobs/service";
import { PolicyError } from "@/server/errors";

// Acciones de Descubrir. Nunca usan Prisma: llaman a los servicios del módulo `catalog` o encolan tareas.

const LIST = "/productos/descubrir";
const SETTINGS = "/productos/descubrir/ajustes";

export async function syncCatalogAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const { deduplicated } = await enqueueJob(tenant, "dropi.catalog-sync", formToObject(formData));
    revalidatePath(LIST);
    revalidatePath("/tareas");
    return deduplicated ? "Ya hay una sincronización igual en curso. Espera a que termine." : "Sincronización en cola. Los candidatos aparecerán cuando termine.";
  });
}

/**
 * «Analizar con IA»: una fila envía `intent="analizar:<id>"`, la barra de lote los `ids` marcados y la
 * cabecera `onlyNew=true` (los nuevos más recientes). Solo encola: no necesita aprobación.
 */
export async function scoutCandidatesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(null, async () => {
    const data = formToObject(formData);
    let payload: Record<string, unknown>;
    if (data.onlyNew) payload = { onlyNew: "true", max: data.max ?? "10" };
    else {
      const raw = bulkInput(formData).ids;
      const ids = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((v): v is string => typeof v === "string");
      // La carga es una unión (ids o «los nuevos»): se da el motivo concreto en vez de un error genérico.
      if (ids.length === 0) throw new PolicyError("Elige al menos un candidato.");
      if (ids.length > 20) throw new PolicyError("Como máximo 20 candidatos por análisis.");
      payload = { candidateIds: ids };
    }
    const { deduplicated } = await enqueueJob(tenant, "dropi.scout-candidates", payload);
    revalidatePath(LIST);
    revalidatePath("/tareas");
    return deduplicated ? "Ese análisis ya está en cola." : "Análisis en cola. Actualiza en unos minutos para ver la puntuación.";
  });
}

export async function discardCandidateAction(candidateId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await discardCandidate(tenant, candidateId);
    revalidatePath(LIST);
    revalidatePath(`${LIST}/${candidateId}`);
    return "Candidato descartado.";
  });
}

export async function importCandidateAction(candidateId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  let productId: string | undefined;
  const state = await runAction(formData, async () => {
    productId = (await importCandidate(tenant, candidateId, { price: formToObject(formData).price })).productId;
    revalidatePath("/productos");
    revalidatePath(LIST);
    revalidatePath(`${LIST}/${candidateId}`);
    return "Producto creado en borrador.";
  });
  if (state?.ok && productId) redirect(`/productos/${productId}`);
  return state;
}

/**
 * Conectar Dropi. `runAction(null, …)`: con un error no se devuelven los valores enviados, para que el
 * token nunca vuelva al navegador (RN-6). Al servicio solo llegan `token` y `authHeader`.
 */
export async function connectDropiAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(null, async () => {
    const token = formData.get("token");
    const authHeader = formData.get("authHeader");
    await connectDropi(tenant, { token: typeof token === "string" ? token : undefined, authHeader: typeof authHeader === "string" && authHeader ? authHeader : undefined });
    revalidatePath(SETTINGS);
    revalidatePath(LIST);
    return "Dropi conectado. Pulsa «Probar conexión» para comprobar que el token funciona.";
  });
}

export async function testDropiAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const result = await testDropiConnection(tenant);
    revalidatePath(SETTINGS);
    revalidatePath(LIST);
    // Un fallo de configuración del servidor no se arregla con el token ni con la cabecera.
    if (!result.ok) throw new PolicyError(result.config ? result.message : `${result.message}. Comprueba el token o cambia la cabecera.`);
    return result.message;
  });
}

export async function disconnectDropiAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await disconnectDropi(tenant);
    revalidatePath(SETTINGS);
    revalidatePath(LIST);
    return "Dropi desconectado. El token cifrado se ha borrado.";
  });
}

export async function updateScoutSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    await updateScoutSettings(tenant, formToObject(formData));
    revalidatePath(SETTINGS);
    revalidatePath(LIST);
    return "Ajustes guardados.";
  });
}
