import { SearchX } from "lucide-react";
import { EmptyState, LinkButton } from "@/components/ui";

/** Página 404 en español: sin ella, `notFound()` y las rutas inexistentes muestran la página por defecto de Next en inglés. */
export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-lg">
        <EmptyState
          icon={SearchX}
          title="Página no encontrada"
          description="La página que buscas no existe, se ha eliminado o no pertenece a tu organización."
          action={<LinkButton href="/dashboard">Ir al panel</LinkButton>}
        />
      </div>
    </main>
  );
}
