import type { NextRequest } from "next/server";
import { errorResponse } from "@/server/http";
import { exportProductsCsv } from "@/server/modules/products/export";
import { parseProductFilters } from "@/server/modules/products/service";
import { getTenantOrNull } from "@/server/tenancy";

// Exportación CSV del listado (arquitectura §1.6). GET con los mismos filtros que /productos.
// Es una lectura con efecto de auditoría: un sitio ajeno podría provocar la descarga, pero no leerla
// (no hay CORS); el único efecto sería un registro de auditoría de más. Se acepta y se documenta.

const NO_STORE = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

function plainText(message: string, status: number) {
  return new Response(message, { status, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });
}

export async function GET(request: NextRequest) {
  const tenant = await getTenantOrNull();
  if (!tenant) return plainText("Tu sesión ha caducado. Vuelve a iniciar sesión.", 401);
  try {
    // Solo el primer valor de cada parámetro, igual que el listado.
    const params: Record<string, string> = {};
    for (const [key, value] of request.nextUrl.searchParams) params[key] ??= value;
    const csv = await exportProductsCsv(tenant, parseProductFilters(params));
    return new Response(csv.body, {
      status: 200,
      headers: {
        ...NO_STORE,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${csv.filename}"`,
      },
    });
  } catch (error) {
    // Mismo código de estado que el resto de rutas, pero en texto: es una descarga, no una llamada JSON.
    const response = errorResponse(error);
    const { message } = (await response.json()) as { message?: string };
    return plainText(message ?? "No se pudo exportar.", response.status);
  }
}
