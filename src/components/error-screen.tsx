"use client";

import { useEffect } from "react";
import { RotateCw, TriangleAlert } from "lucide-react";
import { Button, EmptyState, ICON_STROKE, LinkButton } from "@/components/ui";

/**
 * Pantalla de error en español para los límites de error de Next. En producción el mensaje real no
 * llega al navegador; solo `digest`, que se muestra como referencia para buscarlo en el registro del servidor.
 */
export function ErrorScreen({ error, retry, homeHref = "/dashboard" }: { error: unknown; retry: () => void; homeHref?: string }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  return (
    <EmptyState
      icon={TriangleAlert}
      title="Algo no ha funcionado"
      description={
        <>
          No se pudo cargar esta página. Puede ser un fallo pasajero o que la base de datos no esté en marcha. Vuelve a intentarlo en unos segundos.
          {digest ? <span className="mt-2 block text-xs text-slate-500">Referencia del error: <span className="font-mono">{digest}</span></span> : null}
        </>
      }
      action={
        <>
          <Button type="button" onClick={() => retry()}>
            <RotateCw className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
            Reintentar
          </Button>
          <LinkButton href={homeHref} variant="secondary">Ir al panel</LinkButton>
        </>
      }
    />
  );
}
