import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";
import { assertBodyLimit, assertSameOriginMutation, errorResponse, HttpError, jsonFromState, MAX_UPLOAD_REQUEST_BYTES } from "@/server/http";
import { placeLaunchPhotos } from "@/server/modules/command-center/service";
import { addProductImageUpload } from "@/server/modules/products/images";
import { hitRateLimit } from "@/server/rate-limit";
import { getTenantOrNull } from "@/server/tenancy";

// Subida de imágenes de producto (arquitectura §1.2): un Route Handler en lugar de una Server Action
// para no subir el límite global de cuerpo de las acciones. Next no protege estas rutas contra CSRF,
// así que las guardas van primero y en este orden.

export async function POST(request: NextRequest, ctx: RouteContext<"/api/productos/[id]/imagenes">) {
  try {
    assertSameOriginMutation(request);
    assertBodyLimit(request, MAX_UPLOAD_REQUEST_BYTES);
    const tenant = await getTenantOrNull();
    if (!tenant) throw new HttpError(401, "Tu sesión ha caducado. Vuelve a iniciar sesión.");
    const limit = await hitRateLimit({
      scope: "product.image.upload",
      subject: tenant.userId,
      limit: 60,
      windowSeconds: 3600,
      organizationId: tenant.organizationId,
    });
    if (!limit.allowed) throw new HttpError(429, "Has subido muchas imágenes en poco tiempo. Inténtalo más tarde.");

    const { id } = await ctx.params;
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return jsonFromState({ ok: false, message: "Elige una imagen.", fieldErrors: { file: ["Elige una imagen."] } }, 400);
    }
    const altText = formData.get("altText");
    // Sin runAction: los errores del servicio llegan a errorResponse, que conserva su código HTTP
    // (403 sin permiso, 404 si el producto no es de la organización).
    await addProductImageUpload(tenant, id, {
      bytes: new Uint8Array(await file.arrayBuffer()),
      fileName: file.name,
      altText: typeof altText === "string" ? altText : null,
    });
    const workflowId = formData.get("workflowId");
    if (typeof workflowId === "string" && workflowId) {
      await placeLaunchPhotos(tenant, workflowId);
      revalidatePath("/dashboard/command-center");
    }
    revalidatePath(`/productos/${id}`);
    revalidatePath("/productos");
    return jsonFromState({ ok: true, message: "Imagen añadida." });
  } catch (error) {
    return errorResponse(error);
  }
}
