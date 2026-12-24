import { label } from "@/lib/labels";

// Traduce el resultado guardado de una tarea a recuentos y líneas legibles. Función pura, sin Prisma:
// la usan /tareas y la ficha del embudo. Acepta los formatos antiguos sin romper (notas como texto).

export type CopywriteNoteCode = "missing_approved_offer" | "policy";

/** Nota estructurada de `funnel.copywrite` por página omitida. */
export interface CopywriteNote {
  pageId: string;
  title: string;
  reason: string;
  code: CopywriteNoteCode;
}

export interface ResultLine {
  text: string;
  tone: "gray" | "yellow" | "red";
  /** Solo en notas estructuradas: permite a la pantalla añadir la acción que resuelve el problema. */
  code?: CopywriteNoteCode;
  pageId?: string;
}

export interface DescribedJobResult {
  counts: { label: string; value: number }[];
  lines: ResultLine[];
  /** Páginas o pasos hechos con IA simulada; `null` si el resultado no lo indica. */
  simulated: number | null;
  /** Solo en `sales-page.flow`. */
  flow?: { flowId: string; productId: string | null; status: string; statusLabel: string; simulated: boolean };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);

function copywriteNoteLine(note: unknown): ResultLine | null {
  if (typeof note === "string") return note.trim() ? { text: note.slice(0, 300), tone: "gray" } : null;
  if (!isRecord(note)) return null;
  const title = str(note.title) ?? "Página";
  const reason = str(note.reason) ?? "desconocido";
  const code = note.code === "missing_approved_offer" || note.code === "policy" ? note.code : undefined;
  return { text: `${title}: ${reason}`.slice(0, 400), tone: code ? "yellow" : "gray", code, pageId: str(note.pageId) ?? undefined };
}

function describeCopywrite(result: Record<string, unknown>): DescribedJobResult {
  // Un recuento ausente (formato antiguo o desconocido) se omite: nunca se inventa un 0.
  const counts = ([["Redactadas", result.done], ["Omitidas", result.skipped], ["Fallidas", result.failed], ["Con IA simulada", result.simulated]] as const)
    .flatMap(([text, value]) => (num(value) === null ? [] : [{ label: text, value: num(value)! }]));
  const notes = Array.isArray(result.notes) ? result.notes : [];
  return { counts, lines: notes.map(copywriteNoteLine).filter((l): l is ResultLine => l !== null), simulated: num(result.simulated) };
}

function describeFlow(result: Record<string, unknown>): DescribedJobResult | null {
  const flowId = str(result.flowId);
  const status = str(result.status);
  if (!flowId || !status) return null;
  const steps = Array.isArray(result.steps) ? result.steps.filter(isRecord) : [];
  const simulatedSteps = steps.filter((s) => s.simulated === true).length;
  const done = steps.filter((s) => s.status === "SUCCEEDED" || s.status === "SKIPPED").length;
  const notes = Array.isArray(result.notes) ? result.notes.filter((n): n is string => typeof n === "string" && n.trim() !== "") : [];
  return {
    counts: steps.length ? [{ label: "Pasos terminados", value: done }] : [],
    lines: notes.map((text) => ({ text: text.slice(0, 300), tone: status === "FAILED" ? "red" : "gray" })),
    simulated: steps.length ? simulatedSteps : null,
    flow: { flowId, productId: str(result.productId), status, statusLabel: label("salesPageFlowStatus", status), simulated: simulatedSteps > 0 },
  };
}

function describeQualify(result: Record<string, unknown>): DescribedJobResult {
  const counts = ([["Revisados", result.considered], ["Clasificados", result.qualified], ["Calientes", result.hot], ["Mensajes redactados", result.drafts], ["Fallidos", result.failed]] as const)
    .flatMap(([text, value]) => (num(value) === null ? [] : [{ label: text, value: num(value)! }]));
  const lines: ResultLine[] = num(result.considered) === 0 ? [{ text: "No había prospectos nuevos ni con actividad desde la última clasificación.", tone: "gray" }] : [];
  return { counts, lines, simulated: num(result.simulated) };
}

function describeCatalogSync(result: Record<string, unknown>): DescribedJobResult {
  const counts = ([["Traídos", result.fetched], ["Nuevos", result.created], ["Actualizados", result.updated], ["Inválidos (omitidos)", result.skippedInvalid]] as const)
    .flatMap(([text, value]) => (num(value) === null ? [] : [{ label: text, value: num(value)! }]));
  const lines: ResultLine[] = result.source === "simulado" ? [{ text: "Catálogo simulado: los candidatos son datos de prueba (TEST).", tone: "yellow" }] : [];
  return { counts, lines, simulated: null };
}

/** Motivos de exclusión de la importación automática, en español. */
export const AUTO_IMPORT_SKIP_LABELS: Record<string, string> = {
  NO_GANADOR: "no es Ganador",
  BAJO_UMBRAL: "puntuación bajo el mínimo",
  MARGEN_DESCONOCIDO: "margen desconocido",
  MARGEN_NO_POSITIVO: "margen no positivo",
  RIESGO_ALTO: "tiene un riesgo alto",
  RIESGOS_ILEGIBLES: "riesgos ilegibles",
  ANALISIS_SIMULADO: "análisis con IA simulada de un candidato real",
  ESTADO: "ya no estaba analizado",
  TOPE: "superaba el máximo por ejecución",
  ERROR: "error al importar",
};

function describeScout(result: Record<string, unknown>): DescribedJobResult {
  const counts: DescribedJobResult["counts"] = ([["Analizados", result.analyzed], ["Fallidos", result.failed], ["Con IA simulada", result.simulated]] as const)
    .flatMap(([text, value]) => (num(value) === null ? [] : [{ label: text, value: num(value)! }]));
  const lines: ResultLine[] = [];
  if (result.stoppedByBudget === true) lines.push({ text: "Se detuvo por el presupuesto o el límite de ejecuciones de IA.", tone: "yellow" });
  const auto = isRecord(result.autoImport) ? result.autoImport : null;
  if (auto) {
    const imported = Array.isArray(auto.imported) ? auto.imported.length : 0;
    if (auto.mode === "paused") lines.push({ text: str(auto.notice) ?? "Importación automática en pausa.", tone: "yellow" });
    if (auto.mode === "on" || imported > 0) {
      counts.push({ label: "Importados automáticamente", value: imported });
      const skipped = isRecord(auto.skipped) ? Object.entries(auto.skipped).filter(([, v]) => num(v) !== null && num(v)! > 0) : [];
      const excluded = skipped.reduce((acc, [, v]) => acc + num(v)!, 0);
      if (excluded > 0) {
        const reasons = skipped.map(([key, v]) => `${AUTO_IMPORT_SKIP_LABELS[key] ?? key} (${num(v)})`).join(", ");
        lines.push({ text: `${excluded} excluidos de la importación automática: ${reasons}.`.slice(0, 400), tone: "gray" });
      }
      const flows = isRecord(auto.flows) ? auto.flows : null;
      const started = num(flows?.started) ?? 0;
      if (started > 0) lines.push({ text: `Se lanzaron ${started} ${started === 1 ? "flujo" : "flujos"} de «Crear embudo con IA» (todo en borrador).`, tone: "gray" });
      if ((num(flows?.failed) ?? 0) > 0) lines.push({ text: `${num(flows?.failed)} flujos no se pudieron lanzar.`, tone: "red" });
    }
  }
  return { counts, lines, simulated: num(result.simulated) };
}

/** Devuelve `null` para los tipos sin presentación propia (se sigue mostrando el JSON truncado). */
export function describeJobResult(type: string, result: unknown): DescribedJobResult | null {
  if (!isRecord(result)) return null;
  if (type === "funnel.copywrite") return describeCopywrite(result);
  if (type === "sales-page.flow") return describeFlow(result);
  if (type === "crm.qualify-leads") return describeQualify(result);
  if (type === "dropi.catalog-sync") return describeCatalogSync(result);
  if (type === "dropi.scout-candidates") return describeScout(result);
  return null;
}
