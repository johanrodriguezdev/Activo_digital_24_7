import { after, NextResponse, type NextRequest } from "next/server";
import { EVENT, recordPublicEvent } from "@/server/modules/funnels/analytics";
import { getPublishedPage, NEXT_STEP_LINK, publicPagePath } from "@/server/modules/sales-pages/service";
import { readVisitor, searchParamsOf } from "../../../../visitor";

/**
 * Clic en un botón de una página pública: cuenta el clic y redirige al destino guardado en la sección.
 * El destino nunca viene de la URL (no es un redireccionador abierto).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ orgSlug: string; pageSlug: string; sectionId: string }> }) {
  const { orgSlug, pageSlug, sectionId } = await params;
  const page = await getPublishedPage(orgSlug, pageSlug);
  if (!page) return new NextResponse("Página no disponible", { status: 404 });
  const visitor = await readVisitor(searchParamsOf(request.nextUrl));
  const pagePath = `${publicPagePath(orgSlug, pageSlug)}${visitor.carry}`;
  const target = page.sections.find((s) => s.id === sectionId)?.content.ctaUrl ?? null;

  let destination: string;
  if (!target) destination = pagePath;
  // `nextStepPath` siempre es una página posterior publicada. Sin ella, la página no muestra el botón: solo un
  // enlace antiguo llega aquí, y se queda en la página (sin redirigir fuera ni a un destino de la URL).
  else if (target === NEXT_STEP_LINK) destination = page.nextStepPath ? `${page.nextStepPath}${visitor.carry}` : pagePath;
  else if (target.startsWith("#")) destination = `${pagePath}${target}`;
  else destination = target;

  if (visitor.track && target) {
    after(() => recordPublicEvent({ organizationId: page.organizationId, salesPageId: page.id, funnelId: page.funnelId, type: EVENT.click, origin: visitor.test ? "TEST" : "REAL", utm: visitor.utm, ip: visitor.ip }));
  }
  return NextResponse.redirect(new URL(destination, request.nextUrl.origin), 303);
}
