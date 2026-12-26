import type { NextRequest } from "next/server";
import { AppError } from "@/server/errors";
import { readMediaFile } from "@/server/modules/media/service";
import { getTenantOrNull } from "@/server/tenancy";

/** Imágenes y videos generados. Solo los ve la organización dueña; cualquier fallo responde 404 sin dar pistas. */
function notFound() {
  return new Response("No encontrado.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" } });
}

export async function GET(_request: NextRequest, ctx: RouteContext<"/api/media/[assetId]">) {
  const tenant = await getTenantOrNull();
  if (!tenant) return notFound();
  const { assetId } = await ctx.params;
  try {
    const file = await readMediaFile(tenant, assetId);
    return new Response(new Blob([file.body as Uint8Array<ArrayBuffer>]), {
      headers: {
        "Content-Type": file.mime, "Content-Length": String(file.body.byteLength), "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `inline; filename="${file.fileName}"`, "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; sandbox",
        "Cache-Control": "private, max-age=300", "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  } catch (error) {
    if (!(error instanceof AppError)) console.error("[media] error al servir un archivo", error);
    return notFound();
  }
}
