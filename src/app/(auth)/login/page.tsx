import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, SubmitButton, TextField } from "@/components/form";
import { signInAction } from "../actions";
import { safeNext } from "../safe-next";
import { redirectIfSignedIn } from "../session-redirect";

export const metadata: Metadata = { title: "Iniciar sesión" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  await redirectIfSignedIn(safeNext(next));
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Iniciar sesión</h1>
      <p className="mb-6 mt-1 text-sm text-slate-600">Entra con el email y la contraseña de tu cuenta.</p>
      <ActionForm action={signInAction} className="flex flex-col gap-4">
        <input type="hidden" name="next" value={typeof next === "string" ? next : ""} />
        <TextField name="email" label="Email" type="email" autoComplete="email" required />
        <TextField name="password" label="Contraseña" type="password" autoComplete="current-password" required />
        <SubmitButton pendingText="Entrando…" className="mt-1 w-full py-2.5">Entrar</SubmitButton>
      </ActionForm>
      <p className="mt-6 text-center text-sm text-slate-600">
        ¿No tienes cuenta?{" "}
        <Link href="/registro" className="font-medium text-brand-700 hover:underline">Regístrate</Link>
      </p>
    </>
  );
}
