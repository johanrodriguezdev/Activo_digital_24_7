"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isAPIError } from "better-auth/api";
import { auth, PASSWORD_MIN_LENGTH } from "@/server/auth";
import { formToObject, formValues, type ActionState } from "@/server/actions";
import { ValidationError } from "@/server/errors";

const signUpSchema = z.object({
  name: z.string({ error: "Escribe tu nombre." }).trim().min(2, "Escribe tu nombre.").max(80),
  email: z.email({ error: "Escribe un email válido." }).trim().toLowerCase().max(254),
  password: z
    .string({ error: `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.` })
    .min(PASSWORD_MIN_LENGTH, `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`)
    .max(128, "La contraseña es demasiado larga."),
});

const signInSchema = z.object({
  email: z.email({ error: "Escribe un email válido." }).trim().toLowerCase().max(254),
  password: z.string({ error: "Escribe tu contraseña." }).min(1, "Escribe tu contraseña.").max(128),
});

/** Solo se permiten redirecciones internas tras iniciar sesión (evita open redirect). */
function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/dashboard";
}

function invalid(formData: FormData, error: z.ZodError): ActionState {
  const err = ValidationError.fromZod(error);
  const values = formValues(formData);
  delete values.password; // la contraseña nunca se devuelve al cliente
  return { ok: false, message: err.message, fieldErrors: err.fieldErrors, values };
}

export async function signUpAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = signUpSchema.safeParse(formToObject(formData));
  if (!parsed.success) return invalid(formData, parsed.error);
  try {
    await auth.api.signUpEmail({ body: parsed.data, headers: await headers() });
  } catch (error) {
    const values = { name: parsed.data.name, email: parsed.data.email };
    if (isAPIError(error)) {
      const code = String((error.body as { code?: string } | undefined)?.code ?? "");
      const exists = code.startsWith("USER_ALREADY_EXISTS");
      const limited = error.statusCode === 429;
      return {
        ok: false,
        message: limited
          ? "Demasiados intentos. Espera un minuto."
          : exists
            ? "Ya existe una cuenta con ese email. Inicia sesión."
            : "No se pudo crear la cuenta. Revisa los datos.",
        values,
      };
    }
    console.error("[signup]", error);
    return { ok: false, message: "No se pudo crear la cuenta. Inténtalo de nuevo.", values };
  }
  redirect("/dashboard");
}

export async function signInAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = signInSchema.safeParse(formToObject(formData));
  if (!parsed.success) return invalid(formData, parsed.error);
  try {
    await auth.api.signInEmail({ body: parsed.data, headers: await headers() });
  } catch (error) {
    const values = { email: parsed.data.email };
    if (isAPIError(error)) {
      const limited = error.statusCode === 429;
      // Mensaje genérico: no revela si el email está registrado.
      return { ok: false, message: limited ? "Demasiados intentos. Espera un minuto." : "Email o contraseña incorrectos.", values };
    }
    console.error("[signin]", error);
    return { ok: false, message: "No se pudo iniciar sesión. Inténtalo de nuevo.", values };
  }
  redirect(safeNext(formData.get("next")));
}

export async function signOutAction(): Promise<void> {
  await auth.api.signOut({ headers: await headers() });
  redirect("/login");
}
