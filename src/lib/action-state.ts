/** Resultado de una Server Action que muestran los formularios. */
export type ActionState = {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string[]>;
  /** Valores enviados, para no perder lo escrito cuando hay errores de validación. */
  values?: Record<string, string>;
} | null;
