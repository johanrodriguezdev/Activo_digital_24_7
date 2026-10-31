"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Vuelve a pedir la página al servidor cada `intervalMs` mientras `active` sea true. No pinta nada:
 * el indicador visible lo pone la página. Con la pestaña oculta no refresca, y `router.refresh()`
 * conserva el foco, el desplazamiento y el estado del cliente.
 */
export function AutoRefresh({ active, intervalMs = 3000 }: { active: boolean; intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [active, intervalMs, router]);
  return null;
}
