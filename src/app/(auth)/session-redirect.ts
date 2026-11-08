import "server-only";
import { redirect } from "next/navigation";
import { getSession } from "@/server/tenancy";

/** Si ya hay una sesión válida, el formulario de acceso no tiene sentido: lleva a la app. */
export async function redirectIfSignedIn(destination: string): Promise<void> {
  // Sin base de datos no se puede validar la sesión: se muestra el formulario, que explica el error al enviarlo.
  const session = await getSession().catch(() => null);
  if (session) redirect(destination);
}
