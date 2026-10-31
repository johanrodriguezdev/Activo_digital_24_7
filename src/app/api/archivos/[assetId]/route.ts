import type { NextRequest } from "next/server";
import { AppError } from "@/server/errors";
import { getStoredProductImage, imageResponseHeaders } from "@/server/modules/products/images";
import { getTenantOrNull } from "@/server/tenancy";

// Entrega de archivos subidos (arquitectura §1.3). Solo miembros de la organización dueña; cualquier
// fallo responde 404 sin dar pistas. Las cabeceras impiden que el navegador interprete el archivo como
// otra cosa que una imagen (nosniff + CSP con sandbox).

function notFound() {
  return new Response("No encontrado.", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" },
  });
}

export async function GET(_request: NextRequest, ctx: RouteContext<"/api/archivos/[assetId]">) {
  const tenant = await getTenantOrNull();
  if (!tenant) return notFound();
  const { assetId } = await ctx.params;
  try {
    const file = await getStoredProductImage(tenant, assetId);
    return new Response(new Blob([file.body as Uint8Array<ArrayBuffer>]), { status: 200, headers: imageResponseHeaders(file.mime, file.downloadName, file.body.byteLength) });
  } catch (error) {
    // Los errores esperados (no existe, otra organización, sin permiso) no se registran.
    if (!(error instanceof AppError)) console.error("[archivos] error al servir un archivo", error);
    return notFound();
  }
}
