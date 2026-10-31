"use server";

import { revalidatePath } from "next/cache";
import { formToObject, runAction, type ActionState } from "@/server/actions";
import { PolicyError } from "@/server/errors";
import { analyzeResults } from "@/server/modules/finance/analysis";
import { periodFromParams } from "@/server/pages";
import { requireTenant } from "@/server/tenancy";

export async function analyzeResultsAction(
  filters: { desde?: string; hasta?: string; origin?: string },
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await requireTenant();
  return runAction(formData, async () => {
    const period = await periodFromParams(tenant, { desde: filters.desde, hasta: filters.hasta }, { defaultToMonth: true });
    const label = period.fromYmd || period.toYmd ? `${period.fromYmd ?? "inicio"} a ${period.toYmd ?? "hoy"}` : "Todo el historial";
    const result = await analyzeResults(tenant, { from: period.from, to: period.to, label, origin: filters.origin }, formToObject(formData));
    revalidatePath("/analitica");
    if (result.status !== "SUCCEEDED") throw new PolicyError(result.error ?? "El agente no pudo completar el análisis. Consulta el detalle en Agentes.");
    return result.simulated ? "Análisis simulado listo: es un ejemplo, no una interpretación real." : "Análisis listo. Revísalo antes de tomar decisiones.";
  });
}
