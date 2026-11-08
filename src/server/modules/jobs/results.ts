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

/** Devuelve `null` para los tipos sin presentación propia (se sigue mostrando el JSON truncado). */
export function describeJobResult(type: string, result: unknown): DescribedJobResult | null {
  if (!isRecord(result)) return null;
  if (type === "funnel.copywrite") return describeCopywrite(result);
  if (type === "sales-page.flow") return describeFlow(result);
  if (type === "crm.qualify-leads") return describeQualify(result);
  return null;
}
