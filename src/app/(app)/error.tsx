"use client";

import { ErrorScreen } from "@/components/error-screen";

/** Error dentro de la app: se muestra en el área de contenido, con la navegación lateral disponible. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} />;
}
