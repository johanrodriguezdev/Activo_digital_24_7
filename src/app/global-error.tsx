"use client";

import "./globals.css";
import { ErrorScreen } from "@/components/error-screen";
import { figtree } from "./_fonts/figtree";

/** Error en el layout raíz: sustituye al documento completo, por eso define <html> y <body>. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="es" className="h-full antialiased">
      <body className="min-h-full font-sans">
        <title>Error · AI Revenue OS</title>
        <main className={`${figtree.variable} app-theme font-ui flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-12`}>
          <div className="w-full max-w-lg">
            <ErrorScreen error={error} retry={retry} />
          </div>
        </main>
      </body>
    </html>
  );
}
