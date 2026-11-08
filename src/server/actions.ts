import "server-only";
import { randomUUID } from "node:crypto";
import { unstable_rethrow } from "next/navigation";
import { AppError, DATABASE_UNAVAILABLE_MESSAGE, isDatabaseUnavailable, PolicyError } from "./errors";

import type { ActionState } from "@/lib/action-state";

export type { ActionState };

export function formValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$ACTION")) values[key] = value;
  }
  return values;
}

/**
 * Convierte FormData en un objeto para validar con Zod: los campos vacíos pasan a undefined
 * y los campos repetidos (name="x" varias veces) se agrupan en arrays.
 */
export function formToObject(formData: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, raw] of formData.entries()) {
    if (key.startsWith("$ACTION") || typeof raw !== "string") continue;
    const value = raw.trim() === "" ? undefined : raw;
    if (key in out) {
      const prev = out[key];
      out[key] = Array.isArray(prev) ? [...prev, value] : [prev, value];
    } else {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Ejecuta la lógica de una Server Action y traduce los errores a un estado mostrable.
 * Los errores inesperados se registran con un identificador y no se exponen al usuario.
 * redirect()/notFound() de Next.js se propagan con normalidad.
 */
export async function runAction(
  formData: FormData | null,
  fn: () => Promise<string | void>,
): Promise<ActionState> {
  try {
    const message = await fn();
    return { ok: true, message: message ?? "Guardado." };
  } catch (error) {
    unstable_rethrow(error);
    const values = formData ? formValues(formData) : undefined;
    if (error instanceof AppError) {
      return { ok: false, message: error.message, fieldErrors: error.fieldErrors, values };
    }
    const errorId = randomUUID().slice(0, 8);
    console.error(`[action-error ${errorId}]`, error);
    if (isDatabaseUnavailable(error)) return { ok: false, message: DATABASE_UNAVAILABLE_MESSAGE, values };
    return { ok: false, message: `Ocurrió un error inesperado (ref. ${errorId}). Inténtalo de nuevo.`, values };
  }
}

/**
 * Datos de una acción en bloque de una lista: el botón de una fila envía `intent="accion:id"` (solo esa
 * fila); el de la barra envía `intent="accion"` con las casillas `ids` marcadas.
 */
export function bulkInput(formData: FormData) {
  const data = formToObject(formData);
  const [intent, single] = String(data.intent ?? "").split(":");
  return { intent, ids: single ? [single] : data.ids };
}

/**
 * Mensaje de una acción en bloque. Si no se aplicó a ninguno, es un error con los motivos.
 * `noun` es [singular, plural] y `verb` el participio en plural (p. ej. «eliminadas»).
 */
export function bulkMessage(result: { done: number; skipped: string[] }, noun: [string, string], verb: [string, string]) {
  const reasons = result.skipped.slice(0, 5).join(" ") + (result.skipped.length > 5 ? ` Y ${result.skipped.length - 5} más.` : "");
  if (result.done === 0) throw new PolicyError(reasons || "No se cambió ningún elemento.");
  const done = `${result.done} ${result.done === 1 ? `${noun[0]} ${verb[0]}` : `${noun[1]} ${verb[1]}`}.`;
  return result.skipped.length ? `${done} No se aplicó a ${result.skipped.length}: ${reasons}` : done;
}
