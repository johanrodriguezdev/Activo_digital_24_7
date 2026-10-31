import type { NextRequest } from "next/server";
import { AppError } from "@/server/errors";
import { getPublishedPageImage, imageResponseHeaders } from "@/server/modules/products/images";

// Imagen subida del producto que muestra una página publicada (sin sesión). Solo se sirve si la página
// está publicada y la usa; cualquier otro caso responde 404 sin pistas. Mismas cabeceras que /api/archivos.

function notFound() {
  return new Response("No encontrado.", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" },
  });
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ orgSlug: string; pageSlug: string; assetId: string }> }) {
  const { orgSlug, pageSlug, assetId } = await params;
  try {
    const file = await getPublishedPageImage(orgSlug, pageSlug, assetId);
    // Caché corta: si la página se despublica, la imagen deja de servirse en pocos minutos.
    const headers = imageResponseHeaders(file.mime, file.downloadName, file.body.byteLength, "public, max-age=300");
    return new Response(new Blob([file.body as Uint8Array<ArrayBuffer>]), { status: 200, headers });
  } catch (error) {
    if (!(error instanceof AppError)) console.error("[imagen pública] error al servir una imagen", error);
    return notFound();
  }
}
