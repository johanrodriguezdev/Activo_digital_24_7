"use client";

import { ErrorScreen } from "@/components/error-screen";
import { figtree } from "./_fonts/figtree";

/** Error fuera de la app o en su propio layout (p. ej., sin base de datos al cargar la sesión). */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className={`${figtree.variable} app-theme font-ui flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-12`}>
      <div className="w-full max-w-lg">
        <ErrorScreen error={error} retry={retry} />
      </div>
    </main>
  );
}
