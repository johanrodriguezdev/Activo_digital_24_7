import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, SubmitButton, TextField } from "@/components/form";
import { PASSWORD_MIN_LENGTH } from "@/server/auth";
import { signUpAction } from "../actions";
import { redirectIfSignedIn } from "../session-redirect";

export const metadata: Metadata = { title: "Crear cuenta" };

export default async function RegisterPage() {
  await redirectIfSignedIn("/dashboard");
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Crear cuenta</h1>
      <p className="mb-6 mt-1 text-sm text-slate-600">Se creará un espacio de trabajo para tu negocio, del que serás propietario.</p>
      <ActionForm action={signUpAction} className="flex flex-col gap-4">
        <TextField name="name" label="Nombre" autoComplete="name" required />
        <TextField name="email" label="Email" type="email" autoComplete="email" required />
        <TextField
          name="password"
          label="Contraseña"
          type="password"
          autoComplete="new-password"
          hint={`Mínimo ${PASSWORD_MIN_LENGTH} caracteres.`}
          required
        />
        <SubmitButton pendingText="Creando cuenta…" className="mt-1 w-full py-2.5">Crear cuenta</SubmitButton>
      </ActionForm>
      <p className="mt-6 text-center text-sm text-slate-600">
        ¿Ya tienes cuenta?{" "}
        <Link href="/login" className="font-medium text-brand-700 hover:underline">Inicia sesión</Link>
      </p>
    </>
  );
}
