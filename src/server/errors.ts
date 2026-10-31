import { ZodError } from "zod";

/** Error de negocio con mensaje apto para mostrar al usuario (en español). */
export class AppError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export class NotFoundError extends AppError {
  constructor(entity = "El registro") {
    super(`${entity} no existe o no tienes acceso.`, "NOT_FOUND");
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "No tienes permiso para realizar esta acción.") {
    super(message, "FORBIDDEN");
  }
}

export class ValidationError extends AppError {
  constructor(message: string, fieldErrors?: Record<string, string[]>) {
    super(message, "VALIDATION", fieldErrors);
  }

  static fromZod(error: ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of error.issues) {
      const key = issue.path.join(".") || "_";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return new ValidationError("Revisa los campos marcados.", fieldErrors);
  }
}

/** Una regla de política (estado, nivel de riesgo, aprobación) impide la acción. */
export class PolicyError extends AppError {
  constructor(message: string) {
    super(message, "POLICY");
  }
}

export class LimitExceededError extends AppError {
  constructor(message: string) {
    super(message, "LIMIT_EXCEEDED");
  }
}

/** Valida con Zod y convierte el error a ValidationError. */
/**
 * Como `parseInput`, para formularios sin campos visibles (acciones en bloque de una lista): el error
 * lleva el primer motivo como mensaje, en lugar de marcar campos que no existen.
 */
export function parseListInput<T>(schema: { safeParse(data: unknown): { success: true; data: T } | { success: false; error: ZodError } }, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new ValidationError(result.error.issues[0]?.message ?? "Datos no válidos.");
  return result.data;
}

export function parseInput<T>(schema: { safeParse(data: unknown): { success: true; data: T } | { success: false; error: ZodError } }, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw ValidationError.fromZod(result.error);
  return result.data;
}
